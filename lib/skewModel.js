import {
  DEFAULT_RATE_CURVE,
  DEFAULT_VARIANCE_CLOCK,
  normalizeRateCurve,
  normalizeDividendSchedule,
  computeEffectiveTimeToExpiry,
  computeStructuralForward,
  detectImpliedForwardAndBorrow,
  bsPriceAndGreeks,
  priceAmericanOption,
  impliedVolatility
} from './pricing.js';
import { normalizeOptionChainQuotes, normalizeUnderlyingAnchor } from './marketDataNorm.js';
import { solveImpliedForward } from './impliedForward.js';
import { TradeFadeOverlay } from './tradeFadeOverlay.js';
import { computeExecutionCost } from './theoStack.js';

// ============================================================================
// 1. Decoupled Tapered-Wing Skew Surface
// ============================================================================

export const DEFAULT_SKEW_PARAMS = Object.freeze({
  atmVol: 0.30,
  spotVolBeta: 0.50,
  // Put side (x < 0): core quadratic up to dnCutoff, decoupled jump-tail beyond dnCutoff
  dnSkew: 0.035,
  dnCurv: 0.008,
  dnCutoff: -1.5,
  dnCap: 0.45,
  dnTail: 0.0,
  // Call side (x > 0): core quadratic up to upCutoff, decoupled jump-tail beyond upCutoff
  upSkew: -0.015,
  upCurv: 0.008,
  upCutoff: 1.5,
  upCap: 0.40,
  upTail: 0.0
});

const MIN_VOL = 0.02;
const MAX_VOL = 5.0;
const TAIL_RAMP_SCALE = 0.85;

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function sanitizeSkewParams(raw = {}) {
  const p = { ...DEFAULT_SKEW_PARAMS, ...(raw || {}) };
  return {
    atmVol: clamp(Number(p.atmVol) || DEFAULT_SKEW_PARAMS.atmVol, MIN_VOL, MAX_VOL),
    spotVolBeta: clamp(Number.isFinite(Number(p.spotVolBeta)) ? Number(p.spotVolBeta) : DEFAULT_SKEW_PARAMS.spotVolBeta, 0, 1),
    dnSkew: clamp(Number.isFinite(Number(p.dnSkew)) ? Number(p.dnSkew) : DEFAULT_SKEW_PARAMS.dnSkew, -0.35, 0.50),
    dnCurv: clamp(Number.isFinite(Number(p.dnCurv)) ? Number(p.dnCurv) : DEFAULT_SKEW_PARAMS.dnCurv, -0.04, 0.18),
    dnCutoff: clamp(Number.isFinite(Number(p.dnCutoff)) ? Number(p.dnCutoff) : DEFAULT_SKEW_PARAMS.dnCutoff, -4.5, -0.75),
    dnCap: clamp(Number.isFinite(Number(p.dnCap)) ? Number(p.dnCap) : DEFAULT_SKEW_PARAMS.dnCap, 0.05, 2.50),
    dnTail: clamp(Number.isFinite(Number(p.dnTail)) ? Number(p.dnTail) : DEFAULT_SKEW_PARAMS.dnTail, -0.60, 1.50),
    upSkew: clamp(Number.isFinite(Number(p.upSkew)) ? Number(p.upSkew) : DEFAULT_SKEW_PARAMS.upSkew, -0.35, 0.50),
    upCurv: clamp(Number.isFinite(Number(p.upCurv)) ? Number(p.upCurv) : DEFAULT_SKEW_PARAMS.upCurv, -0.04, 0.18),
    upCutoff: clamp(Number.isFinite(Number(p.upCutoff)) ? Number(p.upCutoff) : DEFAULT_SKEW_PARAMS.upCutoff, 0.75, 4.5),
    upCap: clamp(Number.isFinite(Number(p.upCap)) ? Number(p.upCap) : DEFAULT_SKEW_PARAMS.upCap, 0.05, 2.50),
    upTail: clamp(Number.isFinite(Number(p.upTail)) ? Number(p.upTail) : DEFAULT_SKEW_PARAMS.upTail, -0.60, 1.50)
  };
}

/**
 * Normalized log-moneyness (standard deviations from forward):
 *   x = ln(K / F) / (sigma_0 * sqrt(T_eff))
 */
export function normalizedMoneyness(strike, forward, atmVol, tEff) {
  const K = Number(strike);
  const F = Number(forward);
  const vol = Math.max(MIN_VOL, Number(atmVol) || 0.30);
  const T = Math.max(1e-7, Number(tEff) || 1 / 252);
  if (!Number.isFinite(K) || K <= 0 || !Number.isFinite(F) || F <= 0) return 0;
  return Math.log(K / F) / (vol * Math.sqrt(T));
}

/**
 * Smooth outer-tail basis function g(du) = tanh(du / TAIL_RAMP_SCALE)^2 for du > 0.
 * Exact 0 value AND exact 0 first derivative at du = 0 (strictly decoupled from core u <= cutoff).
 */
function tailBasis(du) {
  if (du <= 0) return 0;
  const th = Math.tanh(du / TAIL_RAMP_SCALE);
  return th * th;
}

/**
 * Evaluate one-sided C^1-smooth two-zone wing delta vol:
 *   - Core zone (0 <= u <= c): skew*u + curv*u^2 (0% bleed from outer tail)
 *   - Outer tail zone (u > c): C^1 tapered continuation + decoupled jump-tail lift tail*tanh((u-c)/1.15)^2
 */
function evaluateWingDelta(u, skew, curv, cutoffAbs, cap, atmVol, tail = 0) {
  if (u <= 0) return 0;
  const c = Math.max(0.5, cutoffAbs);
  if (u <= c) {
    return skew * u + curv * u * u;
  }

  // Value and slope at cutoff u = c (guarantees C^1 continuity)
  const v0 = skew * c + curv * c * c;
  const m0 = skew + 2 * curv * c;
  const du = u - c;

  let baseDelta = v0;
  if (m0 > 0) {
    // Smoothly saturate toward wing cap (or gentle plateau if v0 already reached cap)
    const headroom = v0 < cap ? Math.max(0.015, cap - v0) : 0.015;
    baseDelta = v0 + headroom * Math.tanh((m0 * du) / headroom);
  } else if (m0 < 0) {
    // Smoothly floor downward-sloping wings above safe minimum vol
    const floorRel = Math.max(MIN_VOL, atmVol * 0.25) - atmVol;
    const room = v0 > floorRel ? Math.max(0.015, v0 - floorRel) : 0.015;
    baseDelta = v0 - room * Math.tanh((Math.abs(m0) * du) / room);
  }

  const tailLift = (Number.isFinite(tail) && tail !== 0) ? (tail * tailBasis(du)) : 0;
  return baseDelta + tailLift;
}

/**
 * Evaluate relative shape delta sigma_shape(x).
 * Put wing (x < 0) depends strictly on dn* params; call wing (x > 0) strictly on up* params.
 */
export function evaluateSkewShape(x, params) {
  const p = params || DEFAULT_SKEW_PARAMS;
  if (!Number.isFinite(x) || x === 0) return 0;
  if (x < 0) {
    return evaluateWingDelta(-x, p.dnSkew, p.dnCurv, Math.abs(p.dnCutoff), p.dnCap, p.atmVol, p.dnTail || 0);
  }
  return evaluateWingDelta(x, p.upSkew, p.upCurv, Math.abs(p.upCutoff), p.upCap, p.atmVol, p.upTail || 0);
}

/**
 * Evaluate full implied volatility sigma(x) = atmVol + delta_sigma_shape(x).
 */
export function evaluateSkewVol(x, params) {
  const p = params || DEFAULT_SKEW_PARAMS;
  const val = p.atmVol + evaluateSkewShape(x, p);
  return clamp(val, MIN_VOL, MAX_VOL);
}

/**
 * Evaluate full implied volatility directly at a strike K.
 */
export function evaluateSkewVolAtStrike(strike, forward, tEff, params) {
  const p = params || DEFAULT_SKEW_PARAMS;
  const x = normalizedMoneyness(strike, forward, p.atmVol, tEff);
  return evaluateSkewVol(x, p);
}

// ============================================================================
// 2. Slow Loop — Weighted Least Squares Chain Fitter
// ============================================================================

/**
 * Solve small dense N x N linear system A x = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const piv = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / piv;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) sum -= M[i][j] * x[j];
    x[i] = sum / M[i][i];
  }
  return x.every(Number.isFinite) ? x : null;
}

/**
 * Extract clean liquid OTM/ATM implied vol observations from a chain snapshot.
 * Weights in VOL-SPREAD space (1 / (askIV - bidIV + 0.01)^2, ~ vega^2 / dollarSpread^2),
 * and classifies liquid Core strikes vs Cabinet/Tail quotes (e.g. 0.05 x 0.15 far OTM calls).
 */
export function extractLiquidChainPoints({
  strikes = [],
  spot,
  forward,
  tEff,
  tCal,
  r = 0,
  b = r,
  dividends = [],
  maxRelSpread = 0.65,
  maxCoreIvSpread = 0.45
}) {
  const F = Number(forward) || Number(spot);
  const S = Number(spot) || F;
  if (!Number.isFinite(F) || F <= 0 || !Array.isArray(strikes) || strikes.length === 0) {
    return [];
  }

  const points = [];
  const evalSide = (side, strike, isCall) => {
    if (!side) return null;
    const bid = Number(side.bid);
    const ask = Number(side.ask);
    if (!Number.isFinite(bid) || !Number.isFinite(ask)) return null;
    // Ignore zero-bid and crossed/locked quotes
    if (bid <= 0 || ask <= bid) return null;
    const mid = 0.5 * (bid + ask);
    const spread = ask - bid;
    const relSpread = spread / Math.max(0.05, mid);
    // Reject extremely wide/stale quotes
    if (relSpread > maxRelSpread && spread > 0.35) return null;

    let iv = impliedVolatility({
      price: mid,
      spot: S,
      forward: F,
      strike,
      tEff,
      tCal,
      r,
      b,
      isCall,
      american: true,
      dividends
    });

    // Fallback to feed IV only if mid price was right at intrinsic/numerical edge
    if (iv === null) {
      const rawIv = Number(side.iv);
      if (Number.isFinite(rawIv) && rawIv > 2 && rawIv < 450) {
        iv = rawIv / 100;
      }
    }
    if (iv === null || !Number.isFinite(iv) || iv < MIN_VOL || iv > 4.0) return null;

    // Bid/Ask IV band for vol-spread weighting, BBO hinge, and visual error bars
    const bidIvRaw = impliedVolatility({ price: bid, spot: S, forward: F, strike, tEff, tCal, r, b, isCall, american: true, dividends });
    const askIvRaw = impliedVolatility({ price: ask, spot: S, forward: F, strike, tEff, tCal, r, b, isCall, american: true, dividends });
    const bs = bsPriceAndGreeks({ forward: F, strike, tEff, tCal, r, sigma: iv, isCall });
    const absDelta = Math.abs(bs.delta || 0);
    const vega = Math.max(1e-4, Number(bs.vega) || 1e-4);

    // Vol-space spread: askIV - bidIV (~ dollarSpread / vega).
    // Note: bs.vega in pricing.js is dollar change per 1.00 (100 vol pts) move in sigma.
    const approxIvSpread = spread / Math.max(0.005, vega);
    const bidIv = bidIvRaw !== null ? bidIvRaw : Math.max(MIN_VOL, iv - 0.5 * approxIvSpread);
    const askIv = askIvRaw !== null ? askIvRaw : Math.min(MAX_VOL, iv + 0.5 * approxIvSpread);
    const ivSpread = Math.max(0.002, (askIv > bidIv) ? (askIv - bidIv) : approxIvSpread);

    // Reject completely uninformative >180 vol-pt wide quotes
    if (ivSpread > 1.80) return null;

    // Weight in VOL-SPREAD space: low-vega 0.05 x 0.15 lotto wings have huge ivSpread -> tiny weight,
    // while meatier 20D-50D strikes have tight ivSpread -> strong weight.
    const weight = clamp(1 / ((ivSpread + 0.01) * (ivSpread + 0.01)), 0.05, 5000);

    // Cabinet / short-tail-floor quote detection (e.g. 0.05 x 0.15 far OTM biotech call):
    // Nobody sells short-tail risk for $0.05; arithmetic mid ($0.10) is systematically biased rich.
    const isCabinet = (bid <= 0.10 && relSpread >= 0.50) || (bid <= 0.05 && spread >= 0.05);
    // Core liquid tradeable strikes (roughly 8D-92D, real two-sided bid, reasonable vol width)
    const isCore = !isCabinet
      && absDelta >= 0.08
      && bid >= 0.15
      && !(bid < 0.25 && relSpread > 0.55)
      && ivSpread <= maxCoreIvSpread;

    return {
      strike,
      side: isCall ? 'call' : 'put',
      bid,
      mid,
      ask,
      spread,
      relSpread,
      iv,
      bidIv,
      askIv,
      ivSpread,
      absDelta,
      vega,
      isCabinet,
      isCore,
      weight
    };
  };

  for (const row of strikes) {
    const K = Number(row?.strike);
    if (!Number.isFinite(K) || K <= 0) continue;

    const relFromF = (K - F) / F;
    // OTM puts for K < F, OTM calls for K > F, vol-spread-weighted blend right near ATM
    if (Math.abs(relFromF) <= 0.025) {
      const cPt = evalSide(row.call, K, true);
      const pPt = evalSide(row.put, K, false);
      if (cPt && pPt) {
        const wTot = cPt.weight + pPt.weight;
        points.push({
          strike: K,
          side: 'atm',
          bid: (cPt.bid + pPt.bid) / 2,
          mid: (cPt.mid + pPt.mid) / 2,
          ask: (cPt.ask + pPt.ask) / 2,
          spread: (cPt.spread * cPt.weight + pPt.spread * pPt.weight) / wTot,
          relSpread: (cPt.relSpread * cPt.weight + pPt.relSpread * pPt.weight) / wTot,
          iv: (cPt.iv * cPt.weight + pPt.iv * pPt.weight) / wTot,
          bidIv: Math.max(Math.min(cPt.bidIv, pPt.bidIv), (cPt.bidIv * cPt.weight + pPt.bidIv * pPt.weight) / wTot),
          askIv: Math.min(Math.max(cPt.askIv, pPt.askIv), (cPt.askIv * cPt.weight + pPt.askIv * pPt.weight) / wTot),
          ivSpread: (cPt.ivSpread * cPt.weight + pPt.ivSpread * pPt.weight) / wTot,
          absDelta: (cPt.absDelta + pPt.absDelta) / 2,
          vega: (cPt.vega + pPt.vega) / 2,
          isCabinet: cPt.isCabinet && pPt.isCabinet,
          isCore: cPt.isCore || pPt.isCore,
          weight: wTot * 0.65
        });
      } else if (cPt) {
        points.push(cPt);
      } else if (pPt) {
        points.push(pPt);
      }
    } else if (K < F) {
      const pPt = evalSide(row.put, K, false);
      if (pPt) points.push(pPt);
    } else {
      const cPt = evalSide(row.call, K, true);
      if (cPt) points.push(cPt);
    }
  }

  return points.sort((a, b) => a.strike - b.strike);
}

/**
 * Extract one-sided Ask-Ceiling constraints across ALL OTM strikes with a real ask > 0
 * (including cabinet quotes like 0.05x0.25 and zero-bid quotes like 0.00x0.15).
 * An executable offer is a hard upper bound on fair vol even when bid=0 or mid is biased rich,
 * and it NEVER pulls the curve upward when theo is already below the ask.
 */
function extractAskCeilings({
  strikes = [],
  spot,
  forward,
  tEff,
  tCal,
  r = 0,
  b = r,
  dividends = []
}) {
  const F = Number(forward) || Number(spot);
  const S = Number(spot) || F;
  if (!Number.isFinite(F) || F <= 0 || !Array.isArray(strikes)) return [];
  const ceilings = [];
  for (const row of strikes) {
    const K = Number(row?.strike);
    if (!Number.isFinite(K) || K <= 0) continue;
    const isNearAtm = Math.abs(K - F) / F <= 0.12;
    const sidesToCheck = isNearAtm
      ? [{ isCall: true, side: row.call }, { isCall: false, side: row.put }]
      : [{ isCall: K >= F, side: K >= F ? row.call : row.put }];

    let bestForStrike = null;
    for (const { isCall, side } of sidesToCheck) {
      if (!side) continue;
      const ask = Number(side.ask);
      const bid = Number(side.bid);
      if (!Number.isFinite(ask) || ask <= 0) continue;
      const hasBid = Number.isFinite(bid) && bid > 0;
      if (hasBid && ask <= bid) continue;

      const askIv = impliedVolatility({
        price: ask,
        spot: S,
        forward: F,
        strike: K,
        tEff,
        tCal,
        r,
        b,
        isCall,
        american: true,
        dividends
      });
      if (askIv === null || !Number.isFinite(askIv) || askIv < MIN_VOL || askIv > 3.5) continue;
      if (!bestForStrike || askIv < bestForStrike.askIv) {
        bestForStrike = { strike: K, isCall, hasBid, bid: hasBid ? bid : 0, ask, askIv };
      }
    }
    if (bestForStrike) ceilings.push(bestForStrike);
  }
  return ceilings;
}

/**
 * Fit the two-zone decoupled skew surface to a live option chain snapshot:
 *   Stage 1 (Core Fit): Fit [atmVol, dnSkew, dnCurv, upSkew, upCurv] strictly from non-cabinet Core
 *     strikes weighted in VOL-SPREAD space, with IRLS BBO No-Violation Hinge AND one-sided Ask-Ceiling
 *     constraints across all offered strikes (including cabinet & zero-bid offers).
 *     Cabinet midpoints are NEVER dumped into Stage 1 even when <3 core strikes are present.
 *   Stage 2 (Outer Tail Fit): Fit [dnTail, upTail] strictly beyond dnCutoff / upCutoff (0% bleed
 *     into core), with cabinet-quote protection and Ask-Ceiling enforcement.
 */
export function fitSkewFromChain({
  strikes = [],
  spot,
  forward,
  tEff,
  tCal = tEff,
  r = 0,
  b = r,
  dividends = [],
  priorParams = DEFAULT_SKEW_PARAMS,
  termPrior = null,
  nowMs = Date.now()
}) {
  const prior = sanitizeSkewParams(priorParams);
  const F = Number(forward) || Number(spot);
  let points = extractLiquidChainPoints({ strikes, spot, forward: F, tEff, tCal, r, b, dividends });
  let usedWideFallback = false;
  // Wide-book fallback (e.g. wide biotech expiries like CYTK Jan where ATM markets are $2.50-$3.50 wide):
  // If strict spread hygiene leaves fewer than 3 non-cabinet strikes, relax spread thresholds so
  // tighter OTM markets (e.g. 0.40 x 0.90 on 60C) are included rather than letting 1 wide ATM quote hijack the fit.
  const strictNonCabCount = points.filter(pt => !pt.isCabinet).length;
  if (strictNonCabCount < 3) {
    const widePoints = extractLiquidChainPoints({
      strikes,
      spot,
      forward: F,
      tEff,
      tCal,
      r,
      b,
      dividends,
      maxRelSpread: 1.75,
      maxCoreIvSpread: 1.25
    });
    if (widePoints.filter(pt => !pt.isCabinet).length > strictNonCabCount) {
      points = widePoints;
      usedWideFallback = true;
    }
  }
  const askCeilings = extractAskCeilings({ strikes, spot, forward: F, tEff, tCal, r, b, dividends });

  if (points.length === 0) {
    if (termPrior && Number.isFinite(termPrior.atmVol)) {
      const volScale0 = clamp(termPrior.atmVol / 0.25, 0.15, 1.0);
      const inheritedShape = sanitizeSkewParams({
        ...prior,
        atmVol: termPrior.atmVol,
        dnSkew: Number.isFinite(termPrior.dnSkew) ? clamp(termPrior.dnSkew, -0.02, 0.12) : (0.02 * volScale0),
        dnCurv: Number.isFinite(termPrior.dnCurv) ? clamp(termPrior.dnCurv, -0.02, 0.04) : (0.004 * volScale0),
        upSkew: Number.isFinite(termPrior.upSkew) ? clamp(termPrior.upSkew, -0.08, 0.02) : (-0.008 * volScale0),
        upCurv: Number.isFinite(termPrior.upCurv) ? clamp(termPrior.upCurv, -0.02, 0.04) : (0.002 * volScale0),
        dnCap: Math.min(prior.dnCap, Math.max(0.08, termPrior.atmVol * 1.6)),
        upCap: Math.min(prior.upCap, Math.max(0.08, termPrior.atmVol * 1.6)),
        dnTail: 0,
        upTail: 0
      });
      let channelCeil = Infinity;
      for (const ceil of askCeilings) {
        const cx = normalizedMoneyness(ceil.strike, F, inheritedShape.atmVol, tEff);
        if (Math.abs(cx) > 1.35) continue;
        if (!ceil.hasBid && ceil.ask <= 0.05) continue;
        const shapeDelta = evaluateSkewShape(cx, inheritedShape);
        channelCeil = Math.min(channelCeil, ceil.askIv - shapeDelta);
      }
      let channelAtm = inheritedShape.atmVol;
      if (Number.isFinite(channelCeil) && channelAtm > channelCeil) {
        channelAtm = Math.max(MIN_VOL, channelCeil - 0.004);
      }
      return {
        ok: true,
        params: sanitizeSkewParams({ ...inheritedShape, atmVol: clamp(channelAtm, MIN_VOL, MAX_VOL) }),
        points,
        metrics: {
          validStrikes: 0,
          coreStrikes: 0,
          tightCoreCount: 0,
          isWideBook: true,
          usedTermPrior: termPrior.source || 'term_prior',
          bboViolations: 0,
          r2: 0.5,
          rmse: 0,
          avgSpread: 1,
          avgRelSpread: 1,
          tightnessScore: 0.2,
          quality: 0.15
        },
        fittedAt: nowMs
      };
    }
    return {
      ok: false,
      params: sanitizeSkewParams({ ...prior }),
      points,
      metrics: {
        validStrikes: 0,
        coreStrikes: 0,
        tightCoreCount: 0,
        isWideBook: true,
        usedTermPrior: null,
        bboViolations: 0,
        r2: 0.25,
        rmse: 0,
        avgSpread: 1,
        avgRelSpread: 1,
        tightnessScore: 0.2,
        quality: 0.05
      },
      fittedAt: nowMs
    };
  }

  // Select liquid non-cabinet Core strikes for Stage 1.
  // CRITICAL: NEVER dump cabinet quotes (e.g. 0.05x0.35 / 0.05x0.25 / 0.05x0.30) into Stage 1
  // just because a thin chain has only 1 or 2 liquid core strikes!
  let corePoints = points.filter(pt => pt.isCore);
  if (corePoints.length < 3) {
    const relaxedNonCab = points.filter(pt => !pt.isCabinet && pt.absDelta >= 0.05);
    if (relaxedNonCab.length > corePoints.length) corePoints = relaxedNonCab;
  }
  const hasNonCabinetCore = corePoints.length > 0;
  if (!hasNonCabinetCore) {
    // Ultra-low-priced penny underlying where literally every strike is <= $0.10:
    // Use closest strikes near forward only, and rely on Ask-Ceiling constraints.
    corePoints = [...points]
      .sort((a, b) => Math.abs(a.strike - F) - Math.abs(b.strike - F))
      .slice(0, Math.min(3, points.length));
  }

  // Pass 1: Initial ATM vol estimate from closest core strikes to F
  let initAtmNum = 0;
  let initAtmDen = 0;
  for (const pt of corePoints) {
    const dist = Math.abs(Math.log(pt.strike / F));
    const nearW = pt.weight * Math.exp(-dist * 18);
    initAtmNum += nearW * pt.iv;
    initAtmDen += nearW;
  }
  const atmSeed = initAtmDen > 0 ? clamp(initAtmNum / initAtmDen, MIN_VOL, MAX_VOL) : prior.atmVol;

  const dnCutAbs = Math.abs(prior.dnCutoff);
  const upCutAbs = Math.abs(prior.upCutoff);
  const coreMaxPutX = Math.max(dnCutAbs + 0.35, 1.85);
  const coreMaxCallX = Math.max(upCutAbs + 0.35, 1.85);

  for (const pt of points) {
    pt.x = normalizedMoneyness(pt.strike, F, atmSeed, tEff);
  }
  for (const c of askCeilings) {
    c.x = normalizedMoneyness(c.strike, F, atmSeed, tEff);
  }

  // Stage 1: Core 5-parameter Vol-Spread Weighted Ridge + IRLS BBO Hinge + Ask-Ceiling Constraints
  const stage1Pts = corePoints.filter(pt => (pt.x < 0 ? (-pt.x <= coreMaxPutX) : (pt.x <= coreMaxCallX)));
  const activeCorePts = stage1Pts.length > 0 ? stage1Pts : corePoints;

  let sumCoreW = 0;
  let sumCoreIvSpd = 0;
  for (const pt of activeCorePts) {
    const focusW = pt.weight * Math.exp(-0.08 * pt.x * pt.x);
    sumCoreW += focusW;
    sumCoreIvSpd += pt.ivSpread || 0;
  }
  const wScale = sumCoreW > 0 ? (activeCorePts.length / sumCoreW) : 1;
  const avgCoreIvSpread = activeCorePts.length > 0 ? (sumCoreIvSpd / activeCorePts.length) : 0;
  const tightCorePts = activeCorePts.filter(pt => !pt.isCabinet && (pt.ivSpread || 0) <= 0.25);
  const tightCoreCount = tightCorePts.length;
  const isWideBook = usedWideFallback || avgCoreIvSpread > 0.32;
  const isUninformativeWideBook = tightCoreCount < 2 && (isWideBook || avgCoreIvSpread > 0.30);

  // Scale neutral slope/curv & wing caps proportionally on low-vol / buyout-pin names (e.g. 5% ATM vol)
  // so a 5%-vol stock never inherits a +3.5 vol pt/sigma slope or +45 vol pt wing cap!
  const refAtmForScale = (isUninformativeWideBook && termPrior && Number.isFinite(termPrior.atmVol))
    ? termPrior.atmVol
    : atmSeed;
  const volScale = clamp(refAtmForScale / 0.25, 0.15, 1.0);
  const effDnCap = Math.min(prior.dnCap, Math.max(0.08, refAtmForScale * 1.6));
  const effUpCap = Math.min(prior.upCap, Math.max(0.08, refAtmForScale * 1.6));

  let coreParams = sanitizeSkewParams({
    ...prior,
    atmVol: refAtmForScale,
    dnCap: effDnCap,
    upCap: effUpCap,
    dnTail: 0,
    upTail: 0
  });
  let usedTermPrior = null;

  if (isUninformativeWideBook && termPrior && Number.isFinite(termPrior.atmVol)) {
    // Wide/uninformative book (e.g. CYTK DEC26 with 140v-wide 47.5C 0.85x3.60):
    // Do NOT fit ATM vol to the biased arithmetic midpoint of a wide ask.
    // Instead: inherit ATM vol & skew shape from the nearest liquid expiry (or IV30),
    // and treat this expiry's own BBO strictly as a zero-penalty feasibility channel [floor, ceil].
    usedTermPrior = termPrior.source || 'term_prior';
    const inheritedShape = sanitizeSkewParams({
      ...prior,
      atmVol: termPrior.atmVol,
      dnSkew: Number.isFinite(termPrior.dnSkew) ? clamp(termPrior.dnSkew, -0.02, 0.12) : clamp(0.5 * prior.dnSkew * volScale, -0.01, 0.03),
      dnCurv: Number.isFinite(termPrior.dnCurv) ? clamp(termPrior.dnCurv, -0.02, 0.04) : (0.004 * volScale),
      upSkew: Number.isFinite(termPrior.upSkew) ? clamp(termPrior.upSkew, -0.08, 0.02) : clamp(Math.min(0, prior.upSkew * volScale), -0.025, 0.0),
      upCurv: Number.isFinite(termPrior.upCurv) ? clamp(termPrior.upCurv, -0.02, 0.04) : (0.002 * volScale),
      dnCap: effDnCap,
      upCap: effUpCap,
      dnTail: 0,
      upTail: 0
    });

    // Recompute normalized moneyness around the anchor ATM vol
    for (const pt of points) {
      pt.x = normalizedMoneyness(pt.strike, F, inheritedShape.atmVol, tEff);
    }
    for (const c of askCeilings) {
      c.x = normalizedMoneyness(c.strike, F, inheritedShape.atmVol, tEff);
    }

    // Compute live near-ATM BBO feasibility channel [channelFloor, channelCeil] for ATM vol
    let channelFloor = -Infinity;
    let channelCeil = Infinity;
    for (const pt of points) {
      if (pt.isCabinet || Math.abs(pt.x) > 1.35) continue;
      const shapeDelta = evaluateSkewShape(pt.x, inheritedShape);
      if (Number.isFinite(pt.bidIv) && pt.bid >= 0.10) {
        channelFloor = Math.max(channelFloor, pt.bidIv - shapeDelta);
      }
      if (Number.isFinite(pt.askIv) && pt.ask > 0) {
        channelCeil = Math.min(channelCeil, pt.askIv - shapeDelta);
      }
    }
    for (const ceil of askCeilings) {
      if (Math.abs(ceil.x) > 1.35) continue;
      if (!ceil.hasBid && ceil.ask <= 0.05) continue;
      const shapeDelta = evaluateSkewShape(ceil.x, inheritedShape);
      channelCeil = Math.min(channelCeil, ceil.askIv - shapeDelta);
    }

    let channelAtm = inheritedShape.atmVol;
    if (Number.isFinite(channelFloor) && channelAtm < channelFloor) {
      channelAtm = channelFloor + 0.004;
    }
    if (Number.isFinite(channelCeil) && channelAtm > channelCeil) {
      channelAtm = Math.max(MIN_VOL, channelCeil - 0.004);
    }

    coreParams = sanitizeSkewParams({
      ...inheritedShape,
      atmVol: clamp(channelAtm, MIN_VOL, MAX_VOL)
    });
  } else {
    // On wide books without a termPrior, anchor upside skew/curv conservatively near flat so we solve
    // cleanly for ATM vol without hallucinating phantom call skew on penny wings.
    const thetaPrior = isWideBook
      ? [
        atmSeed,
        clamp(0.5 * prior.dnSkew * volScale, -0.01, 0.03),
        0.004 * volScale,
        clamp(Math.min(0, prior.upSkew * volScale), -0.025, 0.0),
        0.002 * volScale
      ]
      : [
        atmSeed,
        0.75 * (prior.dnSkew * volScale) + 0.25 * (DEFAULT_SKEW_PARAMS.dnSkew * volScale),
        0.55 * (prior.dnCurv * volScale) + 0.45 * (DEFAULT_SKEW_PARAMS.dnCurv * volScale),
        0.75 * (prior.upSkew * volScale) + 0.25 * (DEFAULT_SKEW_PARAMS.upSkew * volScale),
        0.55 * (prior.upCurv * volScale) + 0.45 * (DEFAULT_SKEW_PARAMS.upCurv * volScale)
      ];
    // Stronger regularization on slope/curvature when core has few liquid strikes (1-3) or wide book
    const sparseMult = activeCorePts.length <= 2 ? 2.5 : (activeCorePts.length <= 3 ? 1.5 : 1.0);
    const wideShapeMult = isWideBook ? 18.0 : 1.0;
    const lambda = [
      1e-4,
      0.40 * sparseMult * wideShapeMult,
      1.8 * sparseMult * wideShapeMult,
      0.40 * sparseMult * wideShapeMult,
      1.8 * sparseMult * wideShapeMult
    ];

    const IRLS_ITERS = 5;
    for (let iter = 0; iter < IRLS_ITERS; iter++) {
      const A = Array.from({ length: 5 }, (_, i) => {
        const row = new Array(5).fill(0);
        row[i] = lambda[i];
        return row;
      });
      const rhs = thetaPrior.map((v, i) => lambda[i] * v);

      let anyViolation = false;
      for (const pt of activeCorePts) {
        const x = pt.x;
        // Asymmetric wide-quote de-biasing: decay inside-BBO midpoint pull sharply when ivSpread > 15v
        // (and drop to near-zero above 40v when tighter strikes exist), while preserving full BBO hinge.
        const wideMidDecay = pt.ivSpread > 0.40 && tightCoreCount > 0
          ? 0.01
          : (pt.ivSpread > 0.15 ? (1 / (1 + Math.pow(pt.ivSpread / 0.15, 2))) : 1.0);
        const focusDecay = isWideBook ? 0.35 : 0.08;
        const wNoDecay = pt.weight * Math.exp(-focusDecay * x * x) * wScale;
        const wBase = wNoDecay * wideMidDecay;
        const ud = x < 0 ? Math.min(dnCutAbs, -x) : 0;
        const uu = x > 0 ? Math.min(upCutAbs, x) : 0;
        const phi = [1, ud, ud * ud, uu, uu * uu];

        // Standard light centering pull toward mid IV
        for (let i = 0; i < 5; i++) {
          rhs[i] += wBase * phi[i] * pt.iv;
          for (let j = i; j < 5; j++) {
            A[i][j] += wBase * phi[i] * phi[j];
          }
        }

        // On iterations 1..4, apply heavy BBO No-Violation Hinge if predicted IV stepped outside [bidIv, askIv]
        if (iter > 0 && Number.isFinite(pt.bidIv) && Number.isFinite(pt.askIv) && pt.askIv > pt.bidIv) {
          const pred = evaluateSkewVol(x, coreParams);
          let hingeTarget = null;
          if (pred > pt.askIv) {
            hingeTarget = pt.askIv - Math.min(0.004, 0.15 * pt.ivSpread);
          } else if (pred < pt.bidIv) {
            hingeTarget = pt.bidIv + Math.min(0.004, 0.15 * pt.ivSpread);
          }
          if (hingeTarget !== null) {
            anyViolation = true;
            const wHinge = wNoDecay * 14.0;
            for (let i = 0; i < 5; i++) {
              rhs[i] += wHinge * phi[i] * hingeTarget;
              for (let j = i; j < 5; j++) {
                A[i][j] += wHinge * phi[i] * phi[j];
              }
            }
          }
        }
      }

      // One-sided Ask-Ceiling enforcement across executable offers (two-sided + real zero-bid offers):
      // If the curve ever tries to price ABOVE a real executable ask (e.g. 47.5P 0x0.90 or 50P 0.50x2.35),
      // push it back below askIv. Never pulls upward when pred <= askIv.
      if (iter > 0) {
        for (const ceil of askCeilings) {
          const x = ceil.x;
          if (Math.abs(x) > 4.0) continue;
          // On tight liquid chains (>= 3 two-sided core strikes), ignore stray zero-bid quotes in Stage 1
          // (they are handled by Stage 2 outer-tail capping). On wide/sparse books (e.g. CYTK DEC26),
          // real zero-bid offers within |x| <= 2.5 (like 47.5P 0x0.90) act as essential vol ceilings.
          if (!ceil.hasBid && (!(isWideBook || activeCorePts.length < 3) || Math.abs(x) > 2.5 || (ceil.ask <= 0.05 && Math.abs(x) > 1.8))) continue;
          const pred = evaluateSkewVol(x, coreParams);
          if (pred > ceil.askIv) {
            anyViolation = true;
            const ud = x < 0 ? Math.min(dnCutAbs, -x) : 0;
            const uu = x > 0 ? Math.min(upCutAbs, x) : 0;
            const phi = [1, ud, ud * ud, uu, uu * uu];
            const wCeil = 18.0 * Math.exp(-0.10 * x * x);
            const target = Math.max(MIN_VOL, ceil.askIv - 0.005);
            for (let i = 0; i < 5; i++) {
              rhs[i] += wCeil * phi[i] * target;
              for (let j = i; j < 5; j++) {
                A[i][j] += wCeil * phi[i] * phi[j];
              }
            }
          }
        }
      }

      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < i; j++) A[i][j] = A[j][i];
      }

      const sol = solveLinearSystem(A, rhs);
      if (!sol) break;
      coreParams = sanitizeSkewParams({
        ...prior,
        atmVol: sol[0],
        dnSkew: sol[1],
        dnCurv: sol[2],
        upSkew: sol[3],
        upCurv: sol[4],
        dnCap: effDnCap,
        upCap: effUpCap,
        dnTail: 0,
        upTail: 0
      });
      if (iter > 0 && !anyViolation) break;
    }

    // Hard near-ATM ask-ceiling clamp on wide/sparse books (e.g. CYTK DEC26 with 1 wide ATM quote):
    // Ensure the fitted surface never prices above real near-ATM executable offers (like 47.5P 0x0.90 or 50P 0.50x2.35).
    if (isWideBook || activeCorePts.length < 3) {
      let maxNearExcess = 0;
      for (const ceil of askCeilings) {
        if (Math.abs(ceil.x) > 1.35) continue;
        if (!ceil.hasBid && ceil.ask <= 0.05) continue;
        const pred = evaluateSkewVol(ceil.x, coreParams);
        if (pred > ceil.askIv) {
          maxNearExcess = Math.max(maxNearExcess, pred - ceil.askIv);
        }
      }
      if (maxNearExcess > 0) {
        coreParams = sanitizeSkewParams({
          ...coreParams,
          atmVol: Math.max(MIN_VOL, coreParams.atmVol - maxNearExcess - 0.004)
        });
      }
    }
  }

  // Recompute normalized moneyness with fitted ATM vol for Stage 2 & goodness metrics
  for (const pt of points) {
    pt.x = normalizedMoneyness(pt.strike, F, coreParams.atmVol, tEff);
  }
  for (const c of askCeilings) {
    c.x = normalizedMoneyness(c.strike, F, coreParams.atmVol, tEff);
  }

  // Stage 2: Decoupled Outer-Tail Fit (dnTail beyond dnCutoff, upTail beyond upCutoff)
  // Exact 0% bleed into core strikes (|x| <= cutoff) because tailBasis(du) = 0 and tailBasis'(0) = 0.
  const fitTailSide = (isCallSide) => {
    const cutAbs = isCallSide ? upCutAbs : dnCutAbs;
    const priorTail = isCallSide ? prior.upTail : prior.dnTail;
    const lambdaTail = 1.5;
    let num = lambdaTail * priorTail * 0.7;
    let den = lambdaTail;

    for (const pt of points) {
      const u = isCallSide ? pt.x : -pt.x;
      if (u <= cutAbs || u > 12.0) continue;
      const g = tailBasis(u - cutAbs);
      if (g < 0.03) continue;

      const basePred = evaluateSkewVol(pt.x, coreParams);
      if (pt.isCabinet) {
        // Cabinet/risk-floor quote (e.g. 0.05 x 0.25):
        // NEVER pull upward toward cabinet mid; only push down if basePred exceeds askIv.
        if (basePred > pt.askIv) {
          const wCab = 1.5;
          num += wCab * g * (pt.askIv - basePred);
          den += wCab * g * g;
        }
        continue;
      }

      // Genuine liquid outer-wing strike (tighter two-sided market beyond cutoff)
      const wTail = clamp(pt.weight * wScale * 0.65, 0.05, 8.0);
      const resid = clamp(pt.iv - basePred, -0.25, 1.40);
      num += wTail * g * resid;
      den += wTail * g * g;
    }

    let tailVal = den > 0 ? (num / den) : priorTail;

    // Enforce one-sided Ask-Ceiling cap on outer tail out to 15 sigma (handles low-vol/buyout pins like INSM)
    for (const ceil of askCeilings) {
      if (ceil.isCall !== isCallSide) continue;
      const u = isCallSide ? ceil.x : -ceil.x;
      if (u <= cutAbs || u > 15.0) continue;
      const g = tailBasis(u - cutAbs);
      if (g < 0.05) continue;
      const basePred = evaluateSkewVol(ceil.x, coreParams);
      const maxAllowedTail = (ceil.askIv - basePred) / g;
      if (tailVal > maxAllowedTail) {
        tailVal = Math.max(-0.60, maxAllowedTail);
      }
    }

    return tailVal;
  };

  const dnTail = fitTailSide(false);
  const upTail = fitTailSide(true);

  const fittedParams = sanitizeSkewParams({
    ...coreParams,
    dnTail,
    upTail
  });

  // Evaluate fit goodness (weighted R^2, RMSE, tightness) on liquid core strikes so cabinet tails
  // don't artificially poison quality metrics
  let yMeanNum = 0;
  let yMeanDen = 0;
  let spreadSum = 0;
  let relSpreadSum = 0;
  for (const pt of activeCorePts) {
    yMeanNum += pt.weight * pt.iv;
    yMeanDen += pt.weight;
    spreadSum += pt.spread;
    relSpreadSum += pt.relSpread;
  }
  const yMean = yMeanDen > 0 ? yMeanNum / yMeanDen : fittedParams.atmVol;

  let ssRes = 0;
  let ssTot = 0;
  let bboViolations = 0;
  for (const pt of activeCorePts) {
    const pred = evaluateSkewVol(pt.x, fittedParams);
    const err = pt.iv - pred;
    ssRes += pt.weight * err * err;
    ssTot += pt.weight * (pt.iv - yMean) * (pt.iv - yMean);
    if (pred > pt.askIv + 0.002 || pred < pt.bidIv - 0.002) bboViolations++;
  }
  const rmse = yMeanDen > 0 ? Math.sqrt(ssRes / yMeanDen) : 0;
  const r2 = ssTot > 1e-8 ? clamp(1 - ssRes / ssTot, 0, 1) : (rmse < 0.01 ? 0.95 : 0.5);
  const avgSpread = spreadSum / activeCorePts.length;
  const avgRelSpread = relSpreadSum / activeCorePts.length;

  // Tightness score in [0.1, 1.0]: tight chains (~2-5% relSpread) score near 1.0
  const tightnessScore = clamp(Math.exp(-avgRelSpread * 3.5), 0.1, 1.0);
  const strikeCoverage = clamp(activeCorePts.length / 8, 0.35, 1.0);
  const quality = clamp(tightnessScore * (0.25 + 0.75 * r2) * strikeCoverage, 0.05, 1.0);

  return {
    ok: true,
    params: fittedParams,
    points,
    metrics: {
      validStrikes: points.length,
      coreStrikes: activeCorePts.length,
      tightCoreCount,
      isWideBook,
      usedTermPrior,
      bboViolations,
      r2: Number(r2.toFixed(4)),
      rmse: Number(rmse.toFixed(5)),
      avgSpread: Number(avgSpread.toFixed(4)),
      avgRelSpread: Number(avgRelSpread.toFixed(4)),
      tightnessScore: Number(tightnessScore.toFixed(4)),
      quality: Number(quality.toFixed(4))
    },
    fittedAt: nowMs
  };
}

// ============================================================================
// 3. Per-(Symbol, Expiry) Real-Time Skew & Confidence State
// ============================================================================

export class ExpirySkewState {
  constructor(symbol, expiry, {
    maxHistory = 10
  } = {}) {
    this.symbol = symbol;
    this.expiry = expiry;
    this.maxHistory = maxHistory;

    // 10-Snapshot Market-Implied Anchor
    this.fitHistory = []; // Array of up to 10 { params, metrics, fittedAt, spot }
    this.latestMarketFit = null;
    this.latestMarketPoints = [];
    this.marketAnchor = sanitizeSkewParams(DEFAULT_SKEW_PARAMS);
    this.bookStability = 0.80;
    this.lastSnapshotAt = 0;
    this.lastSnapshotSpot = null;

    // Active Live Surface (tracks 10-snapshot marketAnchor unless manually pinned in Exp panel;
    // between snapshots carries live spot-vol slide when spotVolBeta > 0)
    this.modelParams = sanitizeSkewParams(DEFAULT_SKEW_PARAMS);
    this.manualPinned = false;
    this.manualUpdatedAt = 0;
    this.spot = null;
    this.fStruct = null;
    this.fImplied = null;
    this.effectiveForward = null;
    this.borrowRate = 0;
    this.isHtb = false;
    this.htbPairsUsed = 0;
    this.r = 0.043;
    this.tCal = 30 / 365;
    this.tEff = 21 / 252;
    this.effDays = 21;
    this.pvDividends = 0;
    this.dividendsInWindow = [];
    this.fwdDiag = null;
    this.underlyingAnchor = null;
    // Module 5: Strictly separate additive decaying Trade-Fade Overlay (never mutates Base Surface!)
    this.tradeOverlay = new TradeFadeOverlay({ symbol: this.symbol, expiry: this.expiry });
  }

  setUnderlyingAnchor(anchor) {
    if (anchor && typeof anchor === 'object') {
      this.underlyingAnchor = anchor;
    }
  }

  /**
   * Feed a live single-leg option print strictly into Module 5's separate decaying TradeFadeOverlay.
   * NEVER mutates `marketAnchor` or `modelParams`. Returns true if a fade triggered.
   */
  ingestTradePrint(print = {}, nowMs = Date.now()) {
    const S = this.spot || this.effectiveForward;
    const F = this.getLiveForward(nowMs);
    const K = Number(print?.strike);
    if (!S || !F || !Number.isFinite(K) || K <= 0 || this.fitHistory.length === 0) return false;

    const isCall = print.isCall !== undefined
      ? Boolean(print.isCall)
      : String(print.type || print.optionType || print.option_type || 'C').toUpperCase().startsWith('C');
    const baseVol = this.getBlendedVol(K, nowMs).volBlended;
    const bCarry = this.r - this.borrowRate;
    const res = this.tradeOverlay.ingestTrade({
      trade: print,
      baseVolAtStrike: baseVol,
      spot: S,
      forward: F,
      strike: K,
      isCall,
      tEff: this.tEff,
      tCal: this.tCal,
      r: this.r,
      b: bCarry,
      dividends: this.dividendsInWindow,
      nowMs
    });
    return res?.action === 'FADED';
  }

  getLiveForward() {
    const base = this.effectiveForward || this.fStruct || this.spot || 0;
    return Math.max(1e-4, base);
  }

  /**
   * Ingest a chain snapshot, run HTB borrow detection, fit tapered-wing curve,
   * update the 10-snapshot recency x quality EWMA anchor, and sync live pricing directly
   * to the stabilized market anchor (unless manually pinned in the Exp panel).
   */
  ingestChainSnapshot({
    strikes = [],
    spot,
    nowMs = Date.now(),
    rateCurve = DEFAULT_RATE_CURVE,
    dividends = [],
    clockOverrides = {},
    termPrior = null
  }) {
    const S = Number(spot) || this.spot;
    if (!Number.isFinite(S) || S <= 0) return null;
    this.spot = S;
    this.lastStrikes = strikes;

    const htbInfo = detectImpliedForwardAndBorrow({
      spot: S,
      expiry: this.expiry,
      nowMs,
      strikes,
      rateCurve,
      dividends
    });

    // Module 1 + Module 2 EEP-stripped implied forward diagnostics
    let fwdDiag = null;
    try {
      const norm = normalizeOptionChainQuotes(strikes, { nowMs });
      fwdDiag = solveImpliedForward({
        normalizedStrikes: norm.normalizedStrikes,
        spot: S,
        expiry: this.expiry,
        nowMs,
        rateCurve,
        dividends,
        clockOverrides
      });
    } catch {
      fwdDiag = null;
    }

    const time = computeEffectiveTimeToExpiry(this.expiry, nowMs, clockOverrides);
    this.r = htbInfo.r;
    this.tCal = time.tCal;
    this.tEff = time.tEff;
    this.effDays = time.effDays;
    this.fStruct = htbInfo.fStruct;
    this.fImplied = (fwdDiag?.ok && Number.isFinite(fwdDiag.fImplied)) ? fwdDiag.fImplied : htbInfo.fImplied;
    this.effectiveForward = htbInfo.effectiveForward;
    this.borrowRate = htbInfo.borrowRate;
    this.isHtb = htbInfo.isHtb;
    this.htbPairsUsed = htbInfo.pairsUsed;
    this.pvDividends = htbInfo.pvDividends;
    this.dividendsInWindow = htbInfo.dividendsInWindow;
    this.fwdDiag = fwdDiag;

    const bCarry = this.r - this.borrowRate;
    const fit = fitSkewFromChain({
      strikes,
      spot: S,
      forward: this.effectiveForward,
      tEff: this.tEff,
      tCal: this.tCal,
      r: this.r,
      b: bCarry,
      dividends: this.dividendsInWindow,
      priorParams: this.fitHistory.length > 0 ? this.marketAnchor : DEFAULT_SKEW_PARAMS,
      termPrior,
      nowMs
    });

    const prevUsedPrior = this.latestMarketFit?.metrics?.usedTermPrior || null;
    this.latestMarketFit = fit;
    this.latestMarketPoints = fit.points;
    this.lastSnapshotAt = nowMs;
    this.lastSnapshotSpot = S;

    if (fit.ok) {
      // If a wide/sparse expiry just gained a real cross-expiry neighbor prior (e.g. JAN27 loaded after DEC26),
      // clear un-anchored wide-book history so the stale wide-book spike does not drag the anchor.
      if (fit.metrics?.usedTermPrior && fit.metrics.usedTermPrior !== prevUsedPrior && (!prevUsedPrior || prevUsedPrior === 'iv30')) {
        this.fitHistory = [];
      }
      this.fitHistory.push({
        params: fit.params,
        metrics: fit.metrics,
        fittedAt: nowMs,
        spot: S
      });
      if (this.fitHistory.length > this.maxHistory) {
        this.fitHistory.shift();
      }
      this._recomputeMarketAnchor();

      // Pure 10-snapshot market-fit pricing: sync modelParams directly to marketAnchor
      // unless the user has explicitly pinned manual overrides in the Exp panel.
      if (!this.manualPinned) {
        this.modelParams = sanitizeSkewParams({ ...this.marketAnchor });
      }
    }

    return fit;
  }

  /**
   * Compute 10-Fit Recency x Quality EWMA:
   * - Relative Shape (dnSkew, dnCurv, dnTail, upSkew, upCurv, upTail): slow recency decay over up to 10 fits.
   * - Market ATM Level (atmVol): faster recency decay (2-3 fits, accelerating on high-quality tight fits).
   * - Book Stability: derived from variance across the rolling buffer.
   */
  _recomputeMarketAnchor() {
    const n = this.fitHistory.length;
    if (n === 0) return;

    const latest = this.fitHistory[n - 1];
    const latestQ = Math.max(0.05, latest.metrics.quality || 0.2);
    const latestAt = latest.fittedAt || Date.now();
    // Faster decay for ATM level (0.30 when latest is ultra-tight, 0.48 normally)
    const atmDecay = latestQ > 0.78 ? 0.30 : 0.48;
    // Slower decay for relative shape so single-snapshot flicker never distorts wings
    const shapeDecay = 0.80;
    // Cap older entries' quality weight relative to latest fit so stale tight snapshots
    // cannot drown out a live wider market during a vol regime shift (e.g. 54% -> 75%).
    const maxHistQ = Math.max(0.20, latestQ * 2.5);

    let atmW = 0;
    let atmSum = 0;
    let shapeW = 0;
    let dnSkewSum = 0;
    let dnCurvSum = 0;
    let dnTailSum = 0;
    let upSkewSum = 0;
    let upCurvSum = 0;
    let upTailSum = 0;

    for (let i = 0; i < n; i++) {
      const entry = this.fitHistory[i];
      const ageIdx = (n - 1) - i; // 0 = newest
      const ageSec = Math.max(0, (latestAt - (entry.fittedAt || latestAt)) / 1000);
      const rawQ = Math.max(0.05, entry.metrics.quality || 0.2);
      const q = ageIdx === 0 ? rawQ : Math.min(rawQ, maxHistQ);

      // Wall-clock recency decay ensures fits from 15-60m ago fade out even when few snapshots arrived
      const timeDecayAtm = Math.exp(-ageSec / 180);
      const timeDecayShape = Math.exp(-ageSec / 600);

      const wAtm = Math.pow(atmDecay, ageIdx) * timeDecayAtm * q;
      atmW += wAtm;
      atmSum += wAtm * entry.params.atmVol;

      const wShape = Math.pow(shapeDecay, ageIdx) * timeDecayShape * q;
      shapeW += wShape;
      dnSkewSum += wShape * entry.params.dnSkew;
      dnCurvSum += wShape * entry.params.dnCurv;
      dnTailSum += wShape * (entry.params.dnTail || 0);
      upSkewSum += wShape * entry.params.upSkew;
      upCurvSum += wShape * entry.params.upCurv;
      upTailSum += wShape * (entry.params.upTail || 0);
    }

    const base = latest.params;
    let anchor = sanitizeSkewParams({
      ...base,
      atmVol: atmW > 0 ? atmSum / atmW : base.atmVol,
      dnSkew: shapeW > 0 ? dnSkewSum / shapeW : base.dnSkew,
      dnCurv: shapeW > 0 ? dnCurvSum / shapeW : base.dnCurv,
      dnTail: shapeW > 0 ? dnTailSum / shapeW : (base.dnTail || 0),
      upSkew: shapeW > 0 ? upSkewSum / shapeW : base.upSkew,
      upCurv: shapeW > 0 ? upCurvSum / shapeW : base.upCurv,
      upTail: shapeW > 0 ? upTailSum / shapeW : (base.upTail || 0)
    });

    // Live BBO Channel Guard:
    // If historical EWMA lags behind a live vol move and puts the curve below bidIv (or above askIv)
    // across near-ATM live non-cabinet quotes, pull anchor.atmVol back inside the live BBO channel.
    const livePts = Array.isArray(this.latestMarketPoints)
      ? this.latestMarketPoints.filter(pt => !pt.isCabinet && Number.isFinite(pt.bidIv) && Number.isFinite(pt.askIv) && pt.askIv > pt.bidIv && Math.abs(pt.x) <= 1.35)
      : [];
    if (livePts.length >= 2) {
      let belowBidCount = 0;
      let aboveAskCount = 0;
      let maxShortfall = 0;
      let maxExcess = 0;
      for (const pt of livePts) {
        const pred = evaluateSkewVol(pt.x, anchor);
        if (pred < pt.bidIv) {
          belowBidCount += 1;
          maxShortfall = Math.max(maxShortfall, pt.bidIv - pred);
        } else if (pred > pt.askIv) {
          aboveAskCount += 1;
          maxExcess = Math.max(maxExcess, pred - pt.askIv);
        }
      }
      if (belowBidCount >= 2 && aboveAskCount === 0 && base.atmVol > anchor.atmVol) {
        const lifted = Math.min(base.atmVol, anchor.atmVol + maxShortfall + 0.005);
        anchor = sanitizeSkewParams({ ...anchor, atmVol: lifted });
      } else if (aboveAskCount >= 2 && belowBidCount === 0 && base.atmVol < anchor.atmVol) {
        const lowered = Math.max(base.atmVol, anchor.atmVol - maxExcess - 0.005);
        anchor = sanitizeSkewParams({ ...anchor, atmVol: lowered });
      }
    }

    this.marketAnchor = anchor;

    // Book stability from dispersion of ATM vol & skew across rolling history
    if (n >= 2) {
      const meanAtm = this.fitHistory.reduce((s, e) => s + e.params.atmVol, 0) / n;
      const varAtm = this.fitHistory.reduce((s, e) => s + (e.params.atmVol - meanAtm) ** 2, 0) / n;
      const stdAtm = Math.sqrt(varAtm);

      const meanDn = this.fitHistory.reduce((s, e) => s + e.params.dnSkew, 0) / n;
      const stdDn = Math.sqrt(this.fitHistory.reduce((s, e) => s + (e.params.dnSkew - meanDn) ** 2, 0) / n);

      const dispersion = stdAtm * 18 + stdDn * 12;
      this.bookStability = clamp(Math.exp(-dispersion), 0.15, 0.98);
    } else {
      this.bookStability = clamp(0.45 + 0.50 * latestQ, 0.25, 0.95);
    }
  }

  /**
   * Instantaneous spot tick update:
   * - Updates structural & effective forward.
   * - Applies spot-vol slide (spotVolBeta in [0, 1]) so selloffs lift ATM vol & rallies soften it.
   */
  onSpotTick(newSpot, nowMs = Date.now(), { rateCurve = DEFAULT_RATE_CURVE, dividends = [], clockOverrides = {} } = {}) {
    const S = Number(newSpot);
    if (!Number.isFinite(S) || S <= 0) return false;
    const prevSpot = this.spot;

    const struct = computeStructuralForward({ spot: S, expiry: this.expiry, nowMs, rateCurve, dividends });
    const time = computeEffectiveTimeToExpiry(this.expiry, nowMs, clockOverrides);
    this.spot = S;
    this.r = struct.r;
    this.tCal = time.tCal;
    this.tEff = time.tEff;
    this.effDays = time.effDays;
    this.fStruct = struct.forward;
    this.pvDividends = struct.pvDividends;
    this.dividendsInWindow = struct.dividendsInWindow;
    this.effectiveForward = this.isHtb && this.borrowRate > 0
      ? struct.forward * Math.exp(-this.borrowRate * this.tCal)
      : struct.forward;

    if (prevSpot !== null && prevSpot > 0 && S !== prevSpot) {
      // Spot-Vol Slide:
      // beta = 0 (sticky-delta -> 0 ATM vol move)
      // beta = 1 (sticky-strike -> ATM vol moves along skew slope)
      const beta = this.modelParams.spotVolBeta;
      if (beta > 0) {
        const logRet = Math.log(S / prevSpot);
        const denom = Math.max(0.015, this.modelParams.atmVol * Math.sqrt(Math.max(1e-5, this.tEff)));
        const dxSpot = logRet / denom;
        // Equity put skew dnSkew > 0 means lower strike -> higher vol.
        // Selloff (dxSpot < 0) moves ATM into put side => dAtm = -beta * dnSkew * dxSpot > 0!
        // Rally (dxSpot > 0) moves ATM into call side => dAtm = beta * upSkew * dxSpot (negative when upSkew < 0).
        const localSlope = dxSpot < 0
          ? this.modelParams.dnSkew
          : (-this.modelParams.upSkew);
        const dAtm = clamp(-beta * localSlope * dxSpot, -0.03, 0.03);
        this.modelParams.atmVol = clamp(this.modelParams.atmVol + dAtm, MIN_VOL, MAX_VOL);
      }
    }
    return true;
  }

  /**
   * Apply manual parameter overrides from the Expiration Parameters (Exp) window.
   * Pins live pricing to modelParams until resetManualParams() is called.
   */
  applyManualParams(overrides = {}, nowMs = Date.now()) {
    if (!overrides || typeof overrides !== 'object') return false;
    const next = { ...this.modelParams };
    const mapField = (key, scale = 1) => {
      if (overrides[key] !== undefined && overrides[key] !== null && overrides[key] !== '' && Number.isFinite(Number(overrides[key]))) {
        next[key] = Number(overrides[key]) * scale;
      }
    };
    if (overrides.atmVolPct !== undefined && Number.isFinite(Number(overrides.atmVolPct))) {
      next.atmVol = Number(overrides.atmVolPct) / 100;
    } else {
      mapField('atmVol', 1);
    }
    mapField('spotVolBeta', 1);
    mapField('dnSkew', 1);
    mapField('dnCurv', 1);
    mapField('dnCutoff', 1);
    mapField('dnCap', 1);
    mapField('dnTail', 1);
    mapField('upSkew', 1);
    mapField('upCurv', 1);
    mapField('upCutoff', 1);
    mapField('upCap', 1);
    mapField('upTail', 1);
    this.modelParams = sanitizeSkewParams(next);
    this.manualPinned = true;
    this.manualUpdatedAt = nowMs;
    return true;
  }

  /**
   * Clear manual parameter pin and revert modelParams to the stabilized 10-snapshot market anchor.
   */
  resetManualParams() {
    this.manualPinned = false;
    this.manualUpdatedAt = 0;
    if (this.fitHistory.length > 0) {
      this.modelParams = sanitizeSkewParams({ ...this.marketAnchor });
    }
  }

  /**
   * Evaluate live implied vol at strike K purely from the 10-snapshot market-fit anchor
   * (with live spot-vol slide between snapshots, or explicit manual Exp overrides when pinned).
   */
  getBlendedVol(strike, nowMs = Date.now()) {
    const F = this.getLiveForward(nowMs);
    const xMkt = normalizedMoneyness(strike, F, this.marketAnchor.atmVol, this.tEff);
    const xMod = normalizedMoneyness(strike, F, this.modelParams.atmVol, this.tEff);

    const volMarket = evaluateSkewVol(xMkt, this.marketAnchor);
    const volModel = evaluateSkewVol(xMod, this.modelParams);
    const volBlended = clamp(volModel, MIN_VOL, MAX_VOL);

    return {
      strike,
      x: xMod,
      volMarket,
      volModel,
      volBlended,
      confidence: this.manualPinned ? 1.0 : 0.0
    };
  }

  /**
   * Price an option at strike K using the 10-snapshot market-fit vol & American pricer.
   */
  priceStrike(strike, isCall = true, nowMs = Date.now()) {
    const S = this.spot || this.effectiveForward;
    if (!S || S <= 0) return null;
    const F = this.getLiveForward(nowMs);
    const volInfo = this.getBlendedVol(strike, nowMs);
    const bCarry = this.r - this.borrowRate;
    const price = priceAmericanOption({
      spot: S,
      strike,
      tEff: this.tEff,
      tCal: this.tCal,
      r: this.r,
      b: bCarry,
      sigma: volInfo.volBlended,
      isCall,
      dividends: this.dividendsInWindow
    });
    const bs = bsPriceAndGreeks({
      forward: F,
      strike,
      tEff: this.tEff,
      tCal: this.tCal,
      r: this.r,
      sigma: volInfo.volBlended,
      isCall
    });

    // Module 5: Flow-Adjusted Theo (strictly additive decaying overlay; zero extra CPU when idle)
    const flow = this.tradeOverlay.getFlowVolAtStrike({
      strike,
      forward: F,
      baseVol: volInfo.volBlended,
      nowMs
    });
    const flowPrice = Math.abs(flow.shiftVol) > 1e-5
      ? priceAmericanOption({
        spot: S,
        strike,
        tEff: this.tEff,
        tCal: this.tCal,
        r: this.r,
        b: bCarry,
        sigma: flow.flowVol,
        isCall,
        dividends: this.dividendsInWindow
      })
      : price;

    // Module 6: Underlying delta-hedge execution cost per option share
    const anchor = this.underlyingAnchor || { price: S };
    const exec = computeExecutionCost({
      absDelta: Math.abs(bs.delta || 0),
      underlyingAnchor: anchor
    });

    return {
      price,
      marketTheo: price,
      flowPrice,
      flowVol: flow.flowVol,
      flowShiftVolPts: flow.shiftVolPts,
      execCost: exec.executionCost,
      delta: bs.delta,
      gamma: bs.gamma,
      vega: bs.vega,
      theta: bs.theta,
      rho: bs.rho,
      ...volInfo
    };
  }

  /**
   * Serialize full snapshot for API / Skew Curve Visualizer UI.
   */
  toVisualizerPayload(nowMs = Date.now(), { gridPoints = 61 } = {}) {
    const F = this.getLiveForward(nowMs);
    const S = this.spot || F;
    const bCarry = this.r - this.borrowRate;

    // Build smooth curve grid spanning observed strikes or [-2.8, +2.8] sigma
    let minK = F * Math.exp(-2.8 * this.modelParams.atmVol * Math.sqrt(Math.max(1 / 252, this.tEff)));
    let maxK = F * Math.exp(2.8 * this.modelParams.atmVol * Math.sqrt(Math.max(1 / 252, this.tEff)));
    if (this.latestMarketPoints.length >= 2) {
      const firstK = this.latestMarketPoints[0].strike;
      const lastK = this.latestMarketPoints[this.latestMarketPoints.length - 1].strike;
      minK = Math.max(F * 0.25, Math.min(minK, firstK * 0.98));
      maxK = Math.min(F * 2.5, Math.max(maxK, lastK * 1.02));
    }

    const curve = [];
    const nPts = Math.max(21, Math.min(121, gridPoints));
    for (let i = 0; i < nPts; i++) {
      const strike = minK + (maxK - minK) * (i / (nPts - 1));
      const v = this.getBlendedVol(strike, nowMs);
      const isCall = strike >= F;
      const theoPx = priceAmericanOption({
        spot: S,
        strike,
        tEff: this.tEff,
        tCal: this.tCal,
        r: this.r,
        b: bCarry,
        sigma: v.volBlended,
        isCall,
        dividends: this.dividendsInWindow
      });
      curve.push({
        strike: Number(strike.toFixed(2)),
        x: Number(v.x.toFixed(3)),
        marketIv: Number((v.volMarket * 100).toFixed(2)),
        modelIv: Number((v.volModel * 100).toFixed(2)),
        blendedIv: Number((v.volBlended * 100).toFixed(2)),
        theoPrice: Number(theoPx.toFixed(2)),
        otmSide: isCall ? 'C' : 'P'
      });
    }

    const marketPoints = this.latestMarketPoints.map(pt => ({
      strike: pt.strike,
      x: Number(normalizedMoneyness(pt.strike, F, this.modelParams.atmVol, this.tEff).toFixed(3)),
      side: pt.side,
      iv: Number((pt.iv * 100).toFixed(2)),
      bidIv: Number((pt.bidIv * 100).toFixed(2)),
      askIv: Number((pt.askIv * 100).toFixed(2)),
      mid: Number(pt.mid.toFixed(2)),
      spread: Number(pt.spread.toFixed(2))
    }));

    const fwdBasisDollar = (F && S) ? Number((F - S).toFixed(4)) : null;
    const fwdBasisPct = (F && S && S > 0) ? Number((((F - S) / S) * 100).toFixed(3)) : null;
    const fd = this.fwdDiag;
    const fwdResidualDollar = (fd?.ok && Number.isFinite(fd.residualDollar))
      ? Number(fd.residualDollar.toFixed(4))
      : ((this.fImplied && this.fStruct) ? Number((this.fImplied - this.fStruct).toFixed(4)) : null);
    const fwdResidualBps = (fd?.ok && Number.isFinite(fd.residualBps))
      ? Number(fd.residualBps.toFixed(2))
      : ((fwdResidualDollar !== null && this.fStruct > 0) ? Number(((fwdResidualDollar / this.fStruct) * 10000).toFixed(2)) : null);

    return {
      symbol: this.symbol,
      expiry: this.expiry,
      spot: S ? Number(S.toFixed(2)) : null,
      fStruct: this.fStruct ? Number(this.fStruct.toFixed(2)) : null,
      fImplied: this.fImplied ? Number(this.fImplied.toFixed(2)) : null,
      effectiveForward: F ? Number(F.toFixed(2)) : null,
      fwdBasisDollar,
      fwdBasisPct,
      fwdResidualDollar,
      fwdResidualBps,
      fwdImpliedCarryDragPct: (fd?.ok && Number.isFinite(fd.impliedCarryDragPct)) ? Number(fd.impliedCarryDragPct.toFixed(2)) : null,
      fwdPairsUsed: fd?.pairsUsed ?? this.htbPairsUsed ?? 0,
      fwdPairDispersion: (fd?.ok && Number.isFinite(fd.pairDispersionDollar)) ? Number(fd.pairDispersionDollar.toFixed(4)) : null,
      fwdShockFlag: fd?.shockFlag || null,
      fwdShockMessage: fd?.shockMessage || null,
      isHtb: this.isHtb,
      borrowRatePct: Number((this.borrowRate * 100).toFixed(2)),
      htbPairsUsed: this.htbPairsUsed,
      ratePct: Number((this.r * 100).toFixed(2)),
      effDays: Number(this.effDays.toFixed(2)),
      tEff: Number(this.tEff.toFixed(5)),
      tCal: Number(this.tCal.toFixed(5)),
      pvDividends: Number(this.pvDividends.toFixed(4)),
      dividendsInWindow: this.dividendsInWindow,
      confidence: this.manualPinned ? 1 : 0,
      confidencePct: this.manualPinned ? 100 : 0,
      bookStability: Number(this.bookStability.toFixed(3)),
      fitCount: this.fitHistory.length,
      maxHistory: this.maxHistory,
      fitQuality: this.latestMarketFit?.metrics?.quality ?? null,
      fitR2: this.latestMarketFit?.metrics?.r2 ?? null,
      lastSnapshotAt: this.lastSnapshotAt || null,
      manualPinned: Boolean(this.manualPinned),
      flowOverlay: this.tradeOverlay.getState(nowMs),
      marketParams: this.marketAnchor,
      modelParams: this.modelParams,
      curve,
      marketPoints,
      recentTrades: [],
      updatedAt: nowMs
    };
  }
}

// ============================================================================
// 4. Multi-Symbol / Multi-Expiry TheoSurfaceManager
// ============================================================================

export class TheoSurfaceManager {
  constructor({ rateCurve = DEFAULT_RATE_CURVE, clockOverrides = {}, maxSymbols = 80 } = {}) {
    this.rateCurve = normalizeRateCurve(rateCurve);
    this.clockOverrides = { ...DEFAULT_VARIANCE_CLOCK, ...(clockOverrides || {}) };
    this.maxSymbols = maxSymbols;
    this.surfaces = new Map(); // symbol -> Map(expiry -> ExpirySkewState)
    this.dividendsBySymbol = new Map(); // symbol -> [{ exDate, amount, projected }]
    this.qRefBySymbol = new Map(); // symbol -> liquidity Q_ref
    this.lastSpotBySymbol = new Map(); // symbol -> spot
    this.lastAnchorBySymbol = new Map(); // symbol -> Module 1 normalized underlying anchor
    this.volAnchorBySymbol = new Map(); // symbol -> IV30 decimal fallback anchor
  }

  setVolAnchor(symbol, ivVal) {
    const sym = String(symbol || '').trim().toUpperCase();
    const raw = Number(ivVal);
    if (!sym || !Number.isFinite(raw) || raw <= 0) return;
    const dec = raw > 3.0 ? (raw / 100) : raw;
    if (dec >= MIN_VOL && dec <= MAX_VOL) {
      this.volAnchorBySymbol.set(sym, dec);
    }
  }

  _getTermStructurePrior(symbol, targetExpiry, nowMs = Date.now()) {
    const sym = String(symbol || '').trim().toUpperCase();
    const expMap = this.surfaces.get(sym);
    const targetTime = computeEffectiveTimeToExpiry(targetExpiry, nowMs, this.clockOverrides);
    const targetDays = targetTime.effDays || 0;

    let bestNeighbor = null;
    let bestScore = Infinity;
    if (expMap) {
      for (const [otherExp, otherSt] of expMap.entries()) {
        if (otherExp === targetExpiry) continue;
        if (!otherSt || otherSt.fitHistory.length === 0) continue;
        const m = otherSt.latestMarketFit?.metrics;
        if (!m || m.usedTermPrior) continue;
        if ((m.tightCoreCount || 0) < 2) continue;
        const atm = otherSt.marketAnchor?.atmVol;
        if (!Number.isFinite(atm) || atm < MIN_VOL || atm > MAX_VOL) continue;
        const dayDist = Math.abs((otherSt.effDays || 0) - targetDays);
        const score = dayDist / Math.max(0.25, m.quality || 0.25);
        if (score < bestScore) {
          bestScore = score;
          bestNeighbor = {
            atmVol: atm,
            dnSkew: otherSt.marketAnchor.dnSkew,
            dnCurv: otherSt.marketAnchor.dnCurv,
            upSkew: otherSt.marketAnchor.upSkew,
            upCurv: otherSt.marketAnchor.upCurv,
            source: `neighbor:${otherExp}`
          };
        }
      }
    }
    if (bestNeighbor) return bestNeighbor;

    const iv30 = this.volAnchorBySymbol.get(sym);
    if (Number.isFinite(iv30) && iv30 >= MIN_VOL && iv30 <= MAX_VOL) {
      return {
        atmVol: iv30,
        dnSkew: 0.02,
        dnCurv: 0.005,
        upSkew: -0.008,
        upCurv: 0.003,
        source: 'iv30'
      };
    }
    return null;
  }

  onUnderlyingQuote(symbol, quote = {}, nowMs = Date.now()) {
    const sym = String(symbol || '').trim().toUpperCase();
    if (!sym) return null;
    const anchor = normalizeUnderlyingAnchor({ symbol: sym, ...quote, nowMs });
    if (anchor.price && anchor.price > 0) {
      this.lastAnchorBySymbol.set(sym, anchor);
      this.lastSpotBySymbol.set(sym, anchor.price);
      const expMap = this.surfaces.get(sym);
      if (expMap) {
        for (const st of expMap.values()) {
          st.setUnderlyingAnchor(anchor);
        }
      }
    }
    return anchor;
  }

  /**
   * Route a live option print strictly into Module 5's separate decaying TradeFadeOverlay.
   * Returns true if any expiry triggered a fade.
   */
  onOptionTrade(print = {}, nowMs = Date.now()) {
    const sym = String(print?.symbol || print?.underlying_symbol || '').trim().toUpperCase();
    const exp = String(print?.expiry || print?.expiration || '').trim();
    if (!sym || !exp) return false;
    const st = this.getExpiryState(sym, exp);
    if (!st) return false;
    return st.ingestTradePrint(print, nowMs);
  }

  setRateCurve(curve) {
    this.rateCurve = normalizeRateCurve(curve);
  }

  getRateCurve() {
    return this.rateCurve;
  }

  setClockOverrides(overrides) {
    this.clockOverrides = { ...this.clockOverrides, ...(overrides || {}) };
  }

  setDividends(symbol, dividends) {
    const sym = String(symbol || '').trim().toUpperCase();
    if (!sym) return;
    this.dividendsBySymbol.set(sym, normalizeDividendSchedule(dividends));
  }

  getDividends(symbol) {
    const sym = String(symbol || '').trim().toUpperCase();
    return this.dividendsBySymbol.get(sym) || [];
  }

  setLiquidityRef(symbol, qRef) {
    const sym = String(symbol || '').trim().toUpperCase();
    if (sym && Number.isFinite(Number(qRef)) && Number(qRef) > 0) {
      this.qRefBySymbol.set(sym, Number(qRef));
    }
  }

  _ensureExpiry(symbol, expiry) {
    const sym = String(symbol || '').trim().toUpperCase();
    const exp = String(expiry || '').trim();
    if (!sym || !/^\d{4}-\d{2}-\d{2}$/.test(exp)) return null;
    if (!this.surfaces.has(sym)) {
      if (this.surfaces.size >= this.maxSymbols) {
        const oldestKey = this.surfaces.keys().next().value;
        this.surfaces.delete(oldestKey);
      }
      this.surfaces.set(sym, new Map());
    }
    const expMap = this.surfaces.get(sym);
    if (!expMap.has(exp)) {
      expMap.set(exp, new ExpirySkewState(sym, exp));
    }
    return expMap.get(exp);
  }

  getExpiryState(symbol, expiry) {
    const sym = String(symbol || '').trim().toUpperCase();
    return this.surfaces.get(sym)?.get(String(expiry || '').trim()) || null;
  }

  listExpiries(symbol) {
    const sym = String(symbol || '').trim().toUpperCase();
    const expMap = this.surfaces.get(sym);
    return expMap ? Array.from(expMap.keys()).sort() : [];
  }

  /**
   * Slow Loop: Ingest a chain snapshot for (symbol, expiry), anchor the skew curve,
   * and return enriched strikes with live blended model Theo & IV.
   */
  onChainSnapshot({ symbol, expiry, strikes = [], spot, dividends, nowMs = Date.now() }) {
    const sym = String(symbol || '').trim().toUpperCase();
    const st = this._ensureExpiry(sym, expiry);
    if (!st) return null;

    if (Array.isArray(dividends)) {
      this.setDividends(sym, dividends);
    }
    const activeDivs = this.getDividends(sym);
    const useSpot = Number(spot) || this.lastSpotBySymbol.get(sym);
    if (!Number.isFinite(useSpot) || useSpot <= 0) return null;
    this.lastSpotBySymbol.set(sym, useSpot);

    // Estimate per-symbol Q_ref from chain volume if not explicitly set
    if (!this.qRefBySymbol.has(sym) && Array.isArray(strikes) && strikes.length > 0) {
      let totalVol = 0;
      for (const s of strikes) {
        totalVol += (Number(s.call?.volume) || 0) + (Number(s.put?.volume) || 0);
      }
      if (totalVol > 0) {
        this.qRefBySymbol.set(sym, clamp(Math.round(Math.sqrt(totalVol) * 2.5), 25, 1500));
      }
    }

    const savedAnchor = this.lastAnchorBySymbol.get(sym);
    if (savedAnchor) st.setUnderlyingAnchor(savedAnchor);

    const termPrior = this._getTermStructurePrior(sym, expiry, nowMs);
    const fit = st.ingestChainSnapshot({
      strikes,
      spot: useSpot,
      nowMs,
      rateCurve: this.rateCurve,
      dividends: activeDivs,
      clockOverrides: this.clockOverrides,
      termPrior
    });

    // If this expiry produced a genuinely liquid fit, immediately re-anchor any wide/sparse
    // sibling expiry on the same symbol (e.g. DEC26 loaded before JAN27) so its ATM & skew snap cleanly.
    if (fit?.ok && !fit.metrics?.usedTermPrior && (fit.metrics?.tightCoreCount || 0) >= 2) {
      const expMap = this.surfaces.get(sym);
      if (expMap) {
        for (const [otherExp, otherSt] of expMap.entries()) {
          if (otherExp === expiry || !otherSt || otherSt.manualPinned) continue;
          const om = otherSt.latestMarketFit?.metrics;
          if (om && om.isWideBook && (om.tightCoreCount || 0) < 2 && Array.isArray(otherSt.lastStrikes) && otherSt.lastStrikes.length > 0) {
            const sibPrior = this._getTermStructurePrior(sym, otherExp, nowMs);
            if (sibPrior && sibPrior.source !== om.usedTermPrior) {
              otherSt.ingestChainSnapshot({
                strikes: otherSt.lastStrikes,
                spot: otherSt.spot || useSpot,
                nowMs,
                rateCurve: this.rateCurve,
                dividends: activeDivs,
                clockOverrides: this.clockOverrides,
                termPrior: sibPrior
              });
            }
          }
        }
      }
    }

    return { state: st, fit };
  }

  /**
   * Enrich a chain's strikes array with live Market Theo, Flow-Adjusted Theo (Module 5),
   * Hedge Execution Cost (Module 6), IV, and model Greeks without mutating original quote fields.
   */
  enrichChainStrikes(symbol, expiry, strikes = [], nowMs = Date.now()) {
    const st = this.getExpiryState(symbol, expiry);
    if (!st || !Array.isArray(strikes) || !st.spot) return strikes;

    const attachSide = (orig, res) => ({
      ...orig,
      theo: Number(res.price.toFixed(4)),
      marketTheo: Number(res.marketTheo.toFixed(4)),
      flowTheo: Number(res.flowPrice.toFixed(4)),
      flowIv: Number((res.flowVol * 100).toFixed(2)),
      flowShiftVolPts: Number(res.flowShiftVolPts.toFixed(3)),
      execCost: Number(res.execCost.toFixed(4)),
      theoIv: Number((res.volBlended * 100).toFixed(2)),
      theoDelta: Number(res.delta.toFixed(4)),
      theoGamma: Number(res.gamma.toFixed(4)),
      theoTheta: Number(res.theta.toFixed(4)),
      theoVega: Number((res.vega / 100).toFixed(4)),
      theoRho: Number((res.rho / 100).toFixed(4))
    });

    return strikes.map(row => {
      const K = Number(row.strike);
      if (!Number.isFinite(K) || K <= 0) return row;
      const callRes = row.call ? st.priceStrike(K, true, nowMs) : null;
      const putRes = row.put ? st.priceStrike(K, false, nowMs) : null;
      return {
        ...row,
        call: row.call && callRes ? attachSide(row.call, callRes) : row.call,
        put: row.put && putRes ? attachSide(row.put, putRes) : row.put
      };
    });
  }

  /**
   * Apply manual parameter overrides from the Expiration Parameters (Exp) window.
   */
  setExpiryParams(symbol, expiry, overrides = {}, nowMs = Date.now()) {
    const st = this.getExpiryState(symbol, expiry);
    if (!st) return null;
    st.applyManualParams(overrides, nowMs);
    return st.toVisualizerPayload(nowMs);
  }

  /**
   * Reset manual overrides for one expiry (or all expiries of a symbol if expiry is omitted).
   */
  resetExpiryParams(symbol, expiry = null, nowMs = Date.now()) {
    const sym = String(symbol || '').trim().toUpperCase();
    const expMap = this.surfaces.get(sym);
    if (!expMap) return {};
    const out = {};
    for (const [exp, st] of expMap.entries()) {
      if (expiry && exp !== expiry) continue;
      st.resetManualParams();
      out[exp] = st.toVisualizerPayload(nowMs);
    }
    return out;
  }

  /**
   * Reprice an array of strike numbers for (symbol, expiry) under current surface & optional spot override.
   */
  repriceStrikeNumbers(symbol, expiry, strikeNumbers = [], { spotOverride = null, nowMs = Date.now() } = {}) {
    const sym = String(symbol || '').trim().toUpperCase();
    const st = this.getExpiryState(sym, expiry);
    if (!st) return null;

    if (Number.isFinite(Number(spotOverride)) && Number(spotOverride) > 0) {
      st.onSpotTick(Number(spotOverride), nowMs, {
        rateCurve: this.rateCurve,
        dividends: this.getDividends(sym),
        clockOverrides: this.clockOverrides
      });
    } else if (st.spot) {
      // Refresh forward/rates/dividends even if spot didn't change
      st.onSpotTick(st.spot, nowMs, {
        rateCurve: this.rateCurve,
        dividends: this.getDividends(sym),
        clockOverrides: this.clockOverrides
      });
    }

    const fmtSide = (res) => ({
      theo: Number(res.price.toFixed(4)),
      marketTheo: Number(res.marketTheo.toFixed(4)),
      flowTheo: Number(res.flowPrice.toFixed(4)),
      flowIv: Number((res.flowVol * 100).toFixed(2)),
      flowShiftVolPts: Number(res.flowShiftVolPts.toFixed(3)),
      execCost: Number(res.execCost.toFixed(4)),
      theoIv: Number((res.volBlended * 100).toFixed(2)),
      theoDelta: Number(res.delta.toFixed(4)),
      theoGamma: Number(res.gamma.toFixed(4)),
      theoTheta: Number(res.theta.toFixed(4)),
      theoVega: Number((res.vega / 100).toFixed(4)),
      theoRho: Number((res.rho / 100).toFixed(4))
    });

    const priced = {};
    for (const rawK of strikeNumbers) {
      const K = Number(rawK);
      if (!Number.isFinite(K) || K <= 0) continue;
      const c = st.priceStrike(K, true, nowMs);
      const p = st.priceStrike(K, false, nowMs);
      priced[K] = {
        call: c ? fmtSide(c) : null,
        put: p ? fmtSide(p) : null
      };
    }

    return {
      surface: st.toVisualizerPayload(nowMs),
      priced
    };
  }

  /**
   * Fast Loop: Propagate live stock price tick to all tracked expiries for `symbol`.
   */
  onSpotTick(symbol, spot, nowMs = Date.now()) {
    const sym = String(symbol || '').trim().toUpperCase();
    const S = Number(spot);
    if (!sym || !Number.isFinite(S) || S <= 0) return false;
    this.lastSpotBySymbol.set(sym, S);
    const expMap = this.surfaces.get(sym);
    if (!expMap || expMap.size === 0) return false;

    const divs = this.getDividends(sym);
    for (const st of expMap.values()) {
      st.onSpotTick(S, nowMs, {
        rateCurve: this.rateCurve,
        dividends: divs,
        clockOverrides: this.clockOverrides
      });
    }
    return true;
  }

  getVisualizerPayload(symbol, expiry, nowMs = Date.now()) {
    const st = this.getExpiryState(symbol, expiry);
    if (!st) return null;
    return st.toVisualizerPayload(nowMs);
  }
}
