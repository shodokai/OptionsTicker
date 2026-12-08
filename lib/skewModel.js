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
  dividends = []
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
    if (relSpread > 0.65 && spread > 0.35) return null;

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
      && ivSpread <= 0.45;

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
    const isCall = K >= F;
    const side = isCall ? row.call : row.put;
    if (!side) continue;
    const ask = Number(side.ask);
    const bid = Number(side.bid);
    if (!Number.isFinite(ask) || ask <= 0) continue;
    const hasBid = Number.isFinite(bid) && bid > 0;
    if (hasBid && ask <= bid) continue;
    // Zero-bid offers are only trustworthy as cheap outer-wing ceilings (e.g. 0.00 x 0.15 far OTM);
    // ignore zero-bid quotes with large asks or stale low asks in the core.
    if (!hasBid && ask > 0.35) continue;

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
    ceilings.push({ strike: K, isCall, hasBid, bid: hasBid ? bid : 0, ask, askIv });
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
  nowMs = Date.now()
}) {
  const prior = sanitizeSkewParams(priorParams);
  const F = Number(forward) || Number(spot);
  const points = extractLiquidChainPoints({ strikes, spot, forward: F, tEff, tCal, r, b, dividends });
  const askCeilings = extractAskCeilings({ strikes, spot, forward: F, tEff, tCal, r, b, dividends });

  if (points.length === 0) {
    return {
      ok: false,
      params: sanitizeSkewParams({ ...prior }),
      points,
      metrics: {
        validStrikes: 0,
        coreStrikes: 0,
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
  for (const pt of activeCorePts) {
    const focusW = pt.weight * Math.exp(-0.08 * pt.x * pt.x);
    sumCoreW += focusW;
  }
  const wScale = sumCoreW > 0 ? (activeCorePts.length / sumCoreW) : 1;

  // Scale neutral slope/curv & wing caps proportionally on low-vol / buyout-pin names (e.g. 5% ATM vol)
  // so a 5%-vol stock never inherits a +3.5 vol pt/sigma slope or +45 vol pt wing cap!
  const volScale = clamp(atmSeed / 0.25, 0.15, 1.0);
  const effDnCap = Math.min(prior.dnCap, Math.max(0.08, atmSeed * 1.6));
  const effUpCap = Math.min(prior.upCap, Math.max(0.08, atmSeed * 1.6));
  const thetaPrior = [
    atmSeed,
    0.75 * (prior.dnSkew * volScale) + 0.25 * (DEFAULT_SKEW_PARAMS.dnSkew * volScale),
    0.55 * (prior.dnCurv * volScale) + 0.45 * (DEFAULT_SKEW_PARAMS.dnCurv * volScale),
    0.75 * (prior.upSkew * volScale) + 0.25 * (DEFAULT_SKEW_PARAMS.upSkew * volScale),
    0.55 * (prior.upCurv * volScale) + 0.45 * (DEFAULT_SKEW_PARAMS.upCurv * volScale)
  ];
  // Stronger regularization on slope/curvature when core has few liquid strikes (1-3)
  const sparseMult = activeCorePts.length <= 2 ? 2.5 : (activeCorePts.length <= 3 ? 1.5 : 1.0);
  const lambda = [1e-4, 0.40 * sparseMult, 1.8 * sparseMult, 0.40 * sparseMult, 1.8 * sparseMult];

  let coreParams = sanitizeSkewParams({
    ...prior,
    atmVol: atmSeed,
    dnCap: effDnCap,
    upCap: effUpCap,
    dnTail: 0,
    upTail: 0
  });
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
      const wBase = pt.weight * Math.exp(-0.08 * x * x) * wScale;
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
          const wHinge = wBase * 14.0;
          for (let i = 0; i < 5; i++) {
            rhs[i] += wHinge * phi[i] * hingeTarget;
            for (let j = i; j < 5; j++) {
              A[i][j] += wHinge * phi[i] * phi[j];
            }
          }
        }
      }
    }

    // One-sided Ask-Ceiling enforcement across all two-sided OTM strikes (core, wide, cabinet):
    // If the curve ever tries to price ABOVE a real executable ask, push it back below askIv.
    // Never pulls upward when pred <= askIv. (Zero-bid offers only cap Stage 2 outer tail.)
    if (iter > 0) {
      for (const ceil of askCeilings) {
        if (!ceil.hasBid) continue;
        const x = ceil.x;
        if (Math.abs(x) > 4.0) continue;
        const pred = evaluateSkewVol(x, coreParams);
        if (pred > ceil.askIv) {
          anyViolation = true;
          const ud = x < 0 ? Math.min(dnCutAbs, -x) : 0;
          const uu = x > 0 ? Math.min(upCutAbs, x) : 0;
          const phi = [1, ud, ud * ud, uu, uu * uu];
          const wCeil = 10.0 * Math.exp(-0.12 * x * x);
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
    maxHistory = 10,
    maxConfidence = 0.88,
    flowHalfLifeMs = 180000,   // 3 minutes
    deltaLeadHalfLifeMs = 8000 // 8 seconds
  } = {}) {
    this.symbol = symbol;
    this.expiry = expiry;
    this.maxHistory = maxHistory;
    this.maxConfidence = maxConfidence;
    this.flowHalfLifeMs = flowHalfLifeMs;
    this.deltaLeadHalfLifeMs = deltaLeadHalfLifeMs;

    // Slow Loop (Market-Implied Anchor)
    this.fitHistory = []; // Array of { params, metrics, fittedAt, spot }
    this.latestMarketFit = null;
    this.latestMarketPoints = [];
    this.marketAnchor = sanitizeSkewParams(DEFAULT_SKEW_PARAMS);
    this.bookStability = 0.80;
    this.lastSnapshotAt = 0;
    this.lastSnapshotSpot = null;

    // Fast Loop (Our Live Model)
    this.modelParams = sanitizeSkewParams(DEFAULT_SKEW_PARAMS);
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

    // Decaying micro-forward lead (deltaF) from high-delta sweeps
    this.microForwardLead = 0;
    this.microForwardUpdatedAt = 0;

    // Flow signal & conflict tracking for Confidence Score (c)
    this.flowEnergy = 0;
    this.flowDirection = 0; // signed EWMA of trade vol residual direction
    this.flowConflict = 0;  // 0 = directional, 1 = noisy two-way whipsaw
    this.wingFlowEnergy = 0;
    this.lastFlowAt = 0;

    // Recent clean trades plotted on visualizer (last 25)
    this.recentTrades = [];
  }

  _decayMicroForward(nowMs) {
    if (this.microForwardLead === 0 || !this.microForwardUpdatedAt) return 0;
    const dt = Math.max(0, nowMs - this.microForwardUpdatedAt);
    if (dt === 0) return this.microForwardLead;
    const decay = Math.pow(0.5, dt / this.deltaLeadHalfLifeMs);
    this.microForwardLead *= decay;
    if (Math.abs(this.microForwardLead) < 1e-5) this.microForwardLead = 0;
    this.microForwardUpdatedAt = nowMs;
    return this.microForwardLead;
  }

  _decayFlowState(nowMs) {
    if (!this.lastFlowAt) return;
    const dt = Math.max(0, nowMs - this.lastFlowAt);
    if (dt <= 0) return;
    const decay = Math.pow(0.5, dt / this.flowHalfLifeMs);
    this.flowEnergy *= decay;
    this.wingFlowEnergy *= decay;
    this.flowDirection *= decay;
    this.flowConflict *= Math.pow(0.5, dt / (this.flowHalfLifeMs * 0.6));
    if (this.flowEnergy < 1e-4) this.flowEnergy = 0;
    if (this.wingFlowEnergy < 1e-4) this.wingFlowEnergy = 0;
    this.lastFlowAt = nowMs;
  }

  getLiveForward(nowMs = Date.now()) {
    const base = this.effectiveForward || this.fStruct || this.spot || 0;
    return Math.max(1e-4, base + this._decayMicroForward(nowMs));
  }

  /**
   * Slow Loop update: ingest a chain snapshot, run HTB borrow detection, fit tapered-wing curve,
   * update 5-10 fit recency x quality EWMA anchor, and pull live model softly toward anchor.
   */
  ingestChainSnapshot({
    strikes = [],
    spot,
    nowMs = Date.now(),
    rateCurve = DEFAULT_RATE_CURVE,
    dividends = [],
    clockOverrides = {}
  }) {
    const S = Number(spot) || this.spot;
    if (!Number.isFinite(S) || S <= 0) return null;
    this.spot = S;

    const htbInfo = detectImpliedForwardAndBorrow({
      spot: S,
      expiry: this.expiry,
      nowMs,
      strikes,
      rateCurve,
      dividends
    });

    const time = computeEffectiveTimeToExpiry(this.expiry, nowMs, clockOverrides);
    this.r = htbInfo.r;
    this.tCal = time.tCal;
    this.tEff = time.tEff;
    this.effDays = time.effDays;
    this.fStruct = htbInfo.fStruct;
    this.fImplied = htbInfo.fImplied;
    this.effectiveForward = htbInfo.effectiveForward;
    this.borrowRate = htbInfo.borrowRate;
    this.isHtb = htbInfo.isHtb;
    this.htbPairsUsed = htbInfo.pairsUsed;
    this.pvDividends = htbInfo.pvDividends;
    this.dividendsInWindow = htbInfo.dividendsInWindow;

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
      nowMs
    });

    this.latestMarketFit = fit;
    this.latestMarketPoints = fit.points;
    this.lastSnapshotAt = nowMs;
    this.lastSnapshotSpot = S;

    if (fit.ok) {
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

      // Seed or softly re-anchor our live model on fresh snapshot
      if (this.fitHistory.length === 1) {
        this.modelParams = sanitizeSkewParams({ ...this.marketAnchor });
      } else {
        // Pull model gently toward stabilized market anchor (stronger when flow is quiet)
        this._decayFlowState(nowMs);
        const pull = clamp(0.45 * fit.metrics.quality * (1 - Math.min(0.7, this.flowEnergy)), 0.08, 0.55);
        this.modelParams = sanitizeSkewParams({
          ...this.modelParams,
          atmVol: this.modelParams.atmVol * (1 - pull) + this.marketAnchor.atmVol * pull,
          dnSkew: this.modelParams.dnSkew * (1 - pull * 0.85) + this.marketAnchor.dnSkew * (pull * 0.85),
          dnCurv: this.modelParams.dnCurv * (1 - pull * 0.85) + this.marketAnchor.dnCurv * (pull * 0.85),
          dnTail: this.modelParams.dnTail * (1 - pull * 0.65) + this.marketAnchor.dnTail * (pull * 0.65),
          upSkew: this.modelParams.upSkew * (1 - pull * 0.85) + this.marketAnchor.upSkew * (pull * 0.85),
          upCurv: this.modelParams.upCurv * (1 - pull * 0.85) + this.marketAnchor.upCurv * (pull * 0.85),
          upTail: this.modelParams.upTail * (1 - pull * 0.65) + this.marketAnchor.upTail * (pull * 0.65)
        });
      }
    }

    return fit;
  }

  /**
   * Compute 5-10 Fit Recency x Quality EWMA:
   * - Relative Shape (dnSkew, dnCurv, dnTail, upSkew, upCurv, upTail): slow recency decay over full 5-10 fits.
   * - Market ATM Level (atmVol): faster recency decay (2-3 fits, accelerating on high-quality tight fits).
   * - Book Stability: derived from variance across the rolling buffer.
   */
  _recomputeMarketAnchor() {
    const n = this.fitHistory.length;
    if (n === 0) return;

    const latestQ = this.fitHistory[n - 1].metrics.quality;
    // Faster decay for ATM level (0.30 when latest is ultra-tight, 0.50 normally)
    const atmDecay = latestQ > 0.78 ? 0.30 : 0.48;
    // Slower decay for relative shape so single-snapshot flicker never distorts wings
    const shapeDecay = 0.80;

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
      const q = Math.max(0.05, entry.metrics.quality || 0.2);

      const wAtm = Math.pow(atmDecay, ageIdx) * q;
      atmW += wAtm;
      atmSum += wAtm * entry.params.atmVol;

      const wShape = Math.pow(shapeDecay, ageIdx) * q;
      shapeW += wShape;
      dnSkewSum += wShape * entry.params.dnSkew;
      dnCurvSum += wShape * entry.params.dnCurv;
      dnTailSum += wShape * (entry.params.dnTail || 0);
      upSkewSum += wShape * entry.params.upSkew;
      upCurvSum += wShape * entry.params.upCurv;
      upTailSum += wShape * (entry.params.upTail || 0);
    }

    const base = this.fitHistory[n - 1].params;
    this.marketAnchor = sanitizeSkewParams({
      ...base,
      atmVol: atmW > 0 ? atmSum / atmW : base.atmVol,
      dnSkew: shapeW > 0 ? dnSkewSum / shapeW : base.dnSkew,
      dnCurv: shapeW > 0 ? dnCurvSum / shapeW : base.dnCurv,
      dnTail: shapeW > 0 ? dnTailSum / shapeW : (base.dnTail || 0),
      upSkew: shapeW > 0 ? upSkewSum / shapeW : base.upSkew,
      upCurv: shapeW > 0 ? upCurvSum / shapeW : base.upCurv,
      upTail: shapeW > 0 ? upTailSum / shapeW : (base.upTail || 0)
    });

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
   * - Cancels stale micro-forward lead as real stock prints catch up.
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

    // Real stock print arrived: decay/absorb micro-forward lead
    if (prevSpot !== null && prevSpot > 0 && S !== prevSpot) {
      const spotMove = S - prevSpot;
      if (this.microForwardLead !== 0) {
        if (Math.sign(spotMove) === Math.sign(this.microForwardLead)) {
          // Stock caught up in the predicted direction
          const remaining = Math.abs(this.microForwardLead) - Math.abs(spotMove);
          this.microForwardLead = remaining > 0 ? Math.sign(this.microForwardLead) * remaining : 0;
        } else {
          this.microForwardLead *= 0.4;
        }
        this.microForwardUpdatedAt = nowMs;
      }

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
   * Compute dynamic Confidence Score c in [0, maxConfidence] with transparent factor breakdown.
   */
  computeConfidence(nowMs = Date.now()) {
    this._decayFlowState(nowMs);

    if (!this.lastSnapshotAt) {
      return {
        c: 0.5,
        cAtm: 0.5,
        cWing: 0.4,
        breakdown: { staleness: 0.5, spotMove: 0, flowSignal: 0, bookNoise: 0, freshPull: 0 }
      };
    }

    const ageSec = Math.max(0, (nowMs - this.lastSnapshotAt) / 1000);
    // 1. Snapshot staleness: 0 at t=0, rises smoothly toward 0.38 over ~3 min
    const staleness = 0.38 * (1 - Math.exp(-ageSec / 120));

    // 2. Spot displacement since snapshot (in sigma-units)
    let spotMove = 0;
    if (this.spot > 0 && this.lastSnapshotSpot > 0) {
      const logMove = Math.abs(Math.log(this.spot / this.lastSnapshotSpot));
      const sigmaMove = logMove / Math.max(0.01, this.modelParams.atmVol * Math.sqrt(Math.max(1 / 252, this.tEff)));
      spotMove = 0.32 * (1 - Math.exp(-sigmaMove * 2.2));
    }

    // 3. Fresh directional flow (penalized by conflicting/noisy prints)
    const directionality = clamp(1 - this.flowConflict * 0.75, 0.15, 1.0);
    const flowSignal = 0.42 * (1 - Math.exp(-this.flowEnergy * 1.4)) * directionality;

    // 4. Book quality / noise (wide spreads or unstable 5-10 fit history pushes c UP)
    const latestMetrics = this.latestMarketFit?.metrics;
    const tightness = latestMetrics ? latestMetrics.tightnessScore : 0.6;
    const bookNoise = clamp((1 - this.bookStability) * 0.22 + (1 - tightness) * 0.16, 0, 0.30);

    // Fresh tight stable snapshot pulls c DOWN toward market EWMA
    const freshness = Math.exp(-ageSec / 45);
    const freshPull = freshness * tightness * this.bookStability * 0.22;

    const cAtm = clamp(staleness + spotMove + flowSignal + bookNoise - freshPull, 0, this.maxConfidence);

    // Wings lean slightly more on the 5-10 fit market anchor unless fresh wing flow arrives
    const wingBoost = 0.28 * (1 - Math.exp(-this.wingFlowEnergy * 1.6)) * directionality;
    const cWing = clamp(cAtm * 0.72 + wingBoost, 0, this.maxConfidence);

    return {
      c: Number(cAtm.toFixed(4)),
      cAtm: Number(cAtm.toFixed(4)),
      cWing: Number(cWing.toFixed(4)),
      breakdown: {
        staleness: Number(staleness.toFixed(4)),
        spotMove: Number(spotMove.toFixed(4)),
        flowSignal: Number(flowSignal.toFixed(4)),
        bookNoise: Number(bookNoise.toFixed(4)),
        freshPull: Number(freshPull.toFixed(4))
      }
    };
  }

  /**
   * Apply manual parameter overrides from the Expiration Parameters (Exp) window.
   * Pins blended pricing to modelParams until resetManualParams() is called.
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
   * Clear manual parameter pin and revert modelParams to the stabilized market anchor.
   */
  resetManualParams() {
    this.manualPinned = false;
    this.manualUpdatedAt = 0;
    if (this.fitHistory.length > 0) {
      this.modelParams = sanitizeSkewParams({ ...this.marketAnchor });
    }
  }

  /**
   * Evaluate blended live implied vol at strike K:
   *   sigma_final(K) = (1 - c) * sigma_mkt(K) + c * sigma_model(K)
   * When manualPinned is active (user applied overrides in Exp window), cLocal = 1.0
   * so user parameters directly drive Theo while Market Fit stays visible for reference.
   */
  getBlendedVol(strike, nowMs = Date.now()) {
    const F = this.getLiveForward(nowMs);
    const conf = this.computeConfidence(nowMs);

    const xMkt = normalizedMoneyness(strike, F, this.marketAnchor.atmVol, this.tEff);
    const xMod = normalizedMoneyness(strike, F, this.modelParams.atmVol, this.tEff);

    const volMarket = evaluateSkewVol(xMkt, this.marketAnchor);
    const volModel = evaluateSkewVol(xMod, this.modelParams);

    const wingMix = 1 - Math.exp(-0.5 * xMod * xMod);
    const cLocal = this.manualPinned ? 1.0 : (conf.cAtm * (1 - wingMix) + conf.cWing * wingMix);

    const volBlended = clamp((1 - cLocal) * volMarket + cLocal * volModel, MIN_VOL, MAX_VOL);
    return {
      strike,
      x: xMod,
      volMarket,
      volModel,
      volBlended,
      confidence: cLocal
    };
  }

  /**
   * Price an option at strike K using blended live vol & American pricer.
   */
  priceStrike(strike, isCall = true, nowMs = Date.now()) {
    const S = this.spot || this.effectiveForward;
    if (!S || S <= 0) return null;
    const lead = this._decayMicroForward(nowMs);
    const effSpot = Math.max(1e-4, S + lead);
    const volInfo = this.getBlendedVol(strike, nowMs);
    const bCarry = this.r - this.borrowRate;
    const price = priceAmericanOption({
      spot: effSpot,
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
      forward: this.getLiveForward(nowMs),
      strike,
      tEff: this.tEff,
      tCal: this.tCal,
      r: this.r,
      sigma: volInfo.volBlended,
      isCall
    });
    return {
      price,
      delta: bs.delta,
      gamma: bs.gamma,
      vega: bs.vega,
      theta: bs.theta,
      rho: bs.rho,
      ...volInfo
    };
  }

  /**
   * Fast Loop: Flow-Aware Two-Zone Trade Updater + Edge Sink (epsilon).
   * - Core prints (|x| <= cutoff) update ATM vol (Gaussian-localized, no base-vol floor) and core skew/curv.
   * - Far-OTM jump-gap sweeps (|x| > cutoff, e.g. 500x Dec 75C @ 0.20) route almost entirely into the
   *   decoupled outer jump-tail (upTail / dnTail), with only a tiny informational nudge to core skew and
   *   practically zero pollution to ATM base vol.
   */
  applyCleanTrade(trade, nowMs = Date.now(), { qRef = 100 } = {}) {
    if (!isCleanSingleLegTrade(trade)) return null;
    const strike = Number(trade.strike);
    const tradePrice = Number(trade.price);
    const size = Math.max(1, Number(trade.size) || 1);
    const isCall = String(trade.type || trade.optionType || '').toUpperCase().startsWith('C');

    if (!Number.isFinite(strike) || strike <= 0 || !Number.isFinite(tradePrice) || tradePrice <= 0) {
      return null;
    }

    const spot = Number(trade.spot) || this.spot;
    if (!Number.isFinite(spot) || spot <= 0) return null;
    if (this.spot === null) {
      this.onSpotTick(spot, nowMs);
    }

    this._decayFlowState(nowMs);
    const leadBefore = this._decayMicroForward(nowMs);
    const effSpot = Math.max(1e-4, this.spot + leadBefore);
    const liveF = this.getLiveForward(nowMs);
    const bCarry = this.r - this.borrowRate;

    // Evaluate pre-trade model & blended theo
    const pre = this.priceStrike(strike, isCall, nowMs);
    if (!pre) return null;
    const preModelVol = evaluateSkewVolAtStrike(strike, liveF, this.tEff, this.modelParams);

    // Invert trade price to implied volatility
    const sigmaTrade = impliedVolatility({
      price: tradePrice,
      spot: effSpot,
      forward: liveF,
      strike,
      tEff: this.tEff,
      tCal: this.tCal,
      r: this.r,
      b: bCarry,
      isCall,
      american: true,
      dividends: this.dividendsInWindow
    });
    if (sigmaTrade === null || !Number.isFinite(sigmaTrade)) return null;

    const rawVolResid = sigmaTrade - preModelVol;
    const blendedVolResid = sigmaTrade - pre.volBlended;
    const edgeDollar = tradePrice - pre.price; // >0 printed rich over blended theo; <0 printed cheap
    const volEdgePts = blendedVolResid * 100;

    // 1. Aggressor cleanliness & relative size / dollar-vega scaling
    const aggClean = getAggressorCleanliness(trade);
    const relSize = Math.min(1, Math.sqrt(size / Math.max(10, qRef)));
    const dollarVega = size * Math.max(0.005, pre.vega);
    const vegaRef = Math.max(10, qRef) * Math.max(0.05, this.spot * 0.08 * Math.sqrt(Math.max(1 / 252, this.tEff)));
    const vegaScale = Math.min(1, Math.sqrt(dollarVega / Math.max(1, vegaRef)));

    // 2. Edge Sink (epsilon): absorb half-spread so normal two-way flow doesn't whipsaw Theo
    const bid = Number(trade.bid);
    const ask = Number(trade.ask);
    const halfSpreadDollar = (Number.isFinite(bid) && Number.isFinite(ask) && ask > bid)
      ? 0.5 * (ask - bid)
      : Math.max(0.015, pre.price * 0.015);
    const vegaSafe = Math.max(0.02, pre.vega);
    const halfSpreadVol = halfSpreadDollar / vegaSafe;

    // Sweeps with strong size pierce the deadband; small mid prints are absorbed by the Edge Sink
    const deadband = halfSpreadVol * clamp(0.95 - 0.55 * aggClean * relSize, 0.15, 0.95);
    const absResid = Math.abs(rawVolResid);
    const residSign = rawVolResid >= 0 ? 1 : -1;
    const excessVol = Math.max(0, absResid - deadband);
    const effectiveResid = residSign * excessVol;
    const edgeSinkAbsorbedVol = rawVolResid - effectiveResid;

    // Impact gain in [0, 0.45]
    const baseGain = 0.34 * aggClean * (0.55 * relSize + 0.45 * vegaScale);
    const x = pre.x;
    const absDelta = Math.abs(pre.delta);
    const deltaSq = absDelta * absDelta;

    let dForwardLead = 0;
    let dAtmVol = 0;
    let dDnSkew = 0;
    let dDnCurv = 0;
    let dDnTail = 0;
    let dUpSkew = 0;
    let dUpCurv = 0;
    let dUpTail = 0;

    if (Math.abs(effectiveResid) > 1e-6) {
      // Bucket 1: Delta Impact (weighted by |Delta|^2 -> ~0 on 15D wings, strong on 50D-70D sweeps)
      const deltaWeight = deltaSq;
      const signedPriceExcess = (isCall ? 1 : -1) * residSign * (excessVol * vegaSafe);
      if (deltaWeight > 0.08) {
        const rawLead = (signedPriceExcess / Math.max(0.15, absDelta)) * deltaWeight * (0.45 * aggClean * relSize);
        const maxLead = this.spot * 0.004;
        dForwardLead = clamp(rawLead, -maxLead * 0.5, maxLead * 0.5);
        this.microForwardLead = clamp(this.microForwardLead + dForwardLead, -maxLead, maxLead);
        this.microForwardUpdatedAt = nowMs;
      }

      // Residual vol after allocating fraction to delta lead
      const volShare = Math.max(0.25, 1 - 0.65 * deltaSq);
      const cutAbs = x < 0 ? Math.abs(this.modelParams.dnCutoff) : Math.abs(this.modelParams.upCutoff);
      const absX = Math.abs(x);
      const isTailZone = absX > cutAbs;
      const bellW = Math.exp(-0.65 * x * x);

      if (!isTailZone) {
        // CORE ZONE (|x| <= cutoff): localized ATM base vol + one-sided core skew/curv
        const volSignal = clamp(effectiveResid * baseGain * volShare, -0.022, 0.022);
        dAtmVol = clamp(volSignal * bellW, -0.018, 0.018);
        this.modelParams.atmVol = clamp(this.modelParams.atmVol + dAtmVol, MIN_VOL, MAX_VOL);

        const wingSignal = volSignal * (1 - 0.55 * bellW);
        if (x < -0.15) {
          const u = Math.min(Math.abs(this.modelParams.dnCutoff), -x);
          const skewW = u / (1 + u * u);
          const curvW = u > 0.75 ? ((u - 0.5) / (2.5 + u * u)) : 0;
          dDnSkew = clamp(wingSignal * skewW * 1.15, -0.020, 0.020);
          dDnCurv = clamp(wingSignal * curvW * 0.45, -0.008, 0.008);
          this.modelParams.dnSkew = clamp(this.modelParams.dnSkew + dDnSkew, -0.35, 0.50);
          this.modelParams.dnCurv = clamp(this.modelParams.dnCurv + dDnCurv, -0.04, 0.18);
        } else if (x > 0.15) {
          const u = Math.min(Math.abs(this.modelParams.upCutoff), x);
          const skewW = u / (1 + u * u);
          const curvW = u > 0.75 ? ((u - 0.5) / (2.5 + u * u)) : 0;
          dUpSkew = clamp(wingSignal * skewW * 1.15, -0.020, 0.020);
          dUpCurv = clamp(wingSignal * curvW * 0.45, -0.008, 0.008);
          this.modelParams.upSkew = clamp(this.modelParams.upSkew + dUpSkew, -0.35, 0.50);
          this.modelParams.upCurv = clamp(this.modelParams.upCurv + dUpCurv, -0.04, 0.18);
        }
      } else {
        // OUTER TAIL / JUMP-GAP ZONE (|x| > cutoff):
        // E.g. 500 lots of Dec 75C paid @ 0.20 -> route almost all jump repricing into upTail/dnTail,
        // give core skew only a tiny informational nudge, and shield ATM base vol from jump pollution.
        const du = absX - cutAbs;
        const tailDecay = Math.exp(-0.75 * du);
        const g = Math.max(0.18, tailBasis(du));
        // Tail gain leans more on relative contract size & aggressor cleanliness since far-OTM vega is tiny
        const tailGain = 0.36 * aggClean * (0.78 * relSize + 0.22 * vegaScale);
        const coreLeakSignal = clamp(effectiveResid * baseGain * volShare, -0.022, 0.022);

        // Shield ATM base vol: <2% leakage on far-tail jumps
        dAtmVol = clamp(coreLeakSignal * bellW * 0.20 * tailDecay, -0.003, 0.003);
        this.modelParams.atmVol = clamp(this.modelParams.atmVol + dAtmVol, MIN_VOL, MAX_VOL);

        // Primary move goes into decoupled outer tail lift:
        // Scale by 1/g so dTail * g matches the intended vol move right at the traded tail strike
        const dTailRaw = (effectiveResid * tailGain * volShare * 0.90) / Math.max(0.20, g);
        const dTail = clamp(dTailRaw, -0.35, 0.35);
        // Gentle informational nudge to core skew/curv (barely nudges 62.5/65/67.5)
        const coreNudge = coreLeakSignal * 0.18 * tailDecay;

        if (x < 0) {
          dDnTail = dTail;
          dDnSkew = clamp(coreNudge * 0.35, -0.004, 0.004);
          dDnCurv = clamp(coreNudge * 0.25, -0.002, 0.002);
          this.modelParams.dnTail = clamp((this.modelParams.dnTail || 0) + dDnTail, -0.25, 1.50);
          this.modelParams.dnSkew = clamp(this.modelParams.dnSkew + dDnSkew, -0.35, 0.50);
          this.modelParams.dnCurv = clamp(this.modelParams.dnCurv + dDnCurv, -0.04, 0.18);
        } else {
          dUpTail = dTail;
          dUpSkew = clamp(coreNudge * 0.35, -0.004, 0.004);
          dUpCurv = clamp(coreNudge * 0.25, -0.002, 0.002);
          this.modelParams.upTail = clamp((this.modelParams.upTail || 0) + dUpTail, -0.25, 1.50);
          this.modelParams.upSkew = clamp(this.modelParams.upSkew + dUpSkew, -0.35, 0.50);
          this.modelParams.upCurv = clamp(this.modelParams.upCurv + dUpCurv, -0.04, 0.18);
        }
      }
    }

    // Update Confidence flow accumulators (directional vs conflicting flow)
    const energyAdd = aggClean * relSize * (Math.abs(effectiveResid) > 1e-6 ? 0.55 : 0.12);
    if (this.flowEnergy > 0.05 && Math.sign(this.flowDirection) !== 0 && Math.sign(rawVolResid) !== Math.sign(this.flowDirection)) {
      this.flowConflict = clamp(this.flowConflict * 0.75 + 0.35 * relSize, 0, 1);
    } else if (Math.abs(effectiveResid) > 1e-6) {
      this.flowConflict = clamp(this.flowConflict * 0.85, 0, 1);
    }
    this.flowEnergy = clamp(this.flowEnergy + energyAdd, 0, 3.0);
    this.flowDirection = this.flowDirection * 0.7 + residSign * energyAdd;
    if (Math.abs(x) > 0.5 && Math.abs(effectiveResid) > 1e-6) {
      this.wingFlowEnergy = clamp(this.wingFlowEnergy + energyAdd, 0, 3.0);
    }
    this.lastFlowAt = nowMs;

    const record = {
      timestamp: nowMs,
      strike,
      isCall,
      size,
      price: tradePrice,
      side: trade.side || 'MID',
      isSweep: Boolean(trade.isSweep),
      x: Number(x.toFixed(3)),
      sigmaTrade: Number(sigmaTrade.toFixed(5)),
      theoBefore: Number(pre.price.toFixed(4)),
      volBefore: Number(pre.volBlended.toFixed(5)),
      edgeDollar: Number(edgeDollar.toFixed(4)),
      volEdgePts: Number(volEdgePts.toFixed(2)),
      edgeSinkAbsorbedPts: Number((edgeSinkAbsorbedVol * 100).toFixed(2)),
      updates: {
        dForwardLead: Number(dForwardLead.toFixed(4)),
        dAtmVol: Number(dAtmVol.toFixed(5)),
        dDnSkew: Number(dDnSkew.toFixed(5)),
        dDnCurv: Number(dDnCurv.toFixed(5)),
        dDnTail: Number(dDnTail.toFixed(5)),
        dUpSkew: Number(dUpSkew.toFixed(5)),
        dUpCurv: Number(dUpCurv.toFixed(5)),
        dUpTail: Number(dUpTail.toFixed(5))
      }
    };

    this.recentTrades.push(record);
    if (this.recentTrades.length > 25) this.recentTrades.shift();
    return record;
  }

  /**
   * Apply damped sqrt(T) spillover from a trade in a neighboring expiry of the same symbol.
   */
  applyTermStructureSpillover(sourceUpdate, sourceTEff, nowMs = Date.now()) {
    if (!sourceUpdate || !Number.isFinite(sourceTEff) || sourceTEff <= 0 || this.tEff <= 0) return 0;
    const dAtmSrc = Number(sourceUpdate.updates?.dAtmVol || 0);
    const dDnTailSrc = Number(sourceUpdate.updates?.dDnTail || 0);
    const dUpTailSrc = Number(sourceUpdate.updates?.dUpTail || 0);
    if (Math.abs(dAtmSrc) < 1e-6 && Math.abs(dDnTailSrc) < 1e-6 && Math.abs(dUpTailSrc) < 1e-6) return 0;

    // sqrt(T_src / T_target) with log-distance damping so 0DTE noise doesn't move LEAPS
    const ratio = Math.sqrt(sourceTEff / this.tEff);
    const logDist = Math.abs(Math.log(this.tEff / sourceTEff));
    const spillFactor = 0.45 * Math.min(1.0, ratio) * Math.exp(-0.85 * logDist);
    const dAtm = clamp(dAtmSrc * spillFactor, -0.008, 0.008);

    if (Math.abs(dAtm) >= 1e-6) {
      this.modelParams.atmVol = clamp(this.modelParams.atmVol + dAtm, MIN_VOL, MAX_VOL);
    }
    // Lightly propagate one-sided skew & tail spillover (strictly preserving wing decoupling & base vol)
    const dDn = clamp((sourceUpdate.updates?.dDnSkew || 0) * spillFactor * 0.5, -0.005, 0.005);
    const dUp = clamp((sourceUpdate.updates?.dUpSkew || 0) * spillFactor * 0.5, -0.005, 0.005);
    const dDnT = clamp(dDnTailSrc * spillFactor * 0.45, -0.04, 0.04);
    const dUpT = clamp(dUpTailSrc * spillFactor * 0.45, -0.04, 0.04);
    if (dDn !== 0) this.modelParams.dnSkew = clamp(this.modelParams.dnSkew + dDn, -0.35, 0.50);
    if (dUp !== 0) this.modelParams.upSkew = clamp(this.modelParams.upSkew + dUp, -0.35, 0.50);
    if (dDnT !== 0) this.modelParams.dnTail = clamp((this.modelParams.dnTail || 0) + dDnT, -0.25, 1.50);
    if (dUpT !== 0) this.modelParams.upTail = clamp((this.modelParams.upTail || 0) + dUpT, -0.25, 1.50);

    // Slight confidence nudge for coherent cross-term flow
    this._decayFlowState(nowMs);
    this.flowEnergy = clamp(this.flowEnergy + Math.abs(spillFactor) * 0.18, 0, 3.0);
    if (Math.abs(dDnT) > 1e-5 || Math.abs(dUpT) > 1e-5) {
      this.wingFlowEnergy = clamp(this.wingFlowEnergy + Math.abs(spillFactor) * 0.22, 0, 3.0);
    }
    this.lastFlowAt = nowMs;
    return dAtm;
  }

  /**
   * Serialize full snapshot for API / Skew Curve Visualizer UI.
   */
  toVisualizerPayload(nowMs = Date.now(), { gridPoints = 61 } = {}) {
    const F = this.getLiveForward(nowMs);
    const S = this.spot || F;
    const conf = this.computeConfidence(nowMs);
    const bCarry = this.r - this.borrowRate;

    // Build smooth curve grid spanning observed strikes or [-3.0, +3.0] sigma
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
        spot: Math.max(1e-4, S + this.microForwardLead),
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

    return {
      symbol: this.symbol,
      expiry: this.expiry,
      spot: S ? Number(S.toFixed(2)) : null,
      fStruct: this.fStruct ? Number(this.fStruct.toFixed(2)) : null,
      fImplied: this.fImplied ? Number(this.fImplied.toFixed(2)) : null,
      effectiveForward: F ? Number(F.toFixed(2)) : null,
      microForwardLead: Number(this.microForwardLead.toFixed(4)),
      isHtb: this.isHtb,
      borrowRatePct: Number((this.borrowRate * 100).toFixed(2)),
      htbPairsUsed: this.htbPairsUsed,
      ratePct: Number((this.r * 100).toFixed(2)),
      effDays: Number(this.effDays.toFixed(2)),
      tEff: Number(this.tEff.toFixed(5)),
      tCal: Number(this.tCal.toFixed(5)),
      pvDividends: Number(this.pvDividends.toFixed(4)),
      dividendsInWindow: this.dividendsInWindow,
      confidence: conf.c,
      confidencePct: Math.round(conf.c * 100),
      confidenceAtmPct: Math.round(conf.cAtm * 100),
      confidenceWingPct: Math.round(conf.cWing * 100),
      confidenceBreakdown: conf.breakdown,
      bookStability: Number(this.bookStability.toFixed(3)),
      fitCount: this.fitHistory.length,
      fitQuality: this.latestMarketFit?.metrics?.quality ?? null,
      fitR2: this.latestMarketFit?.metrics?.r2 ?? null,
      lastSnapshotAt: this.lastSnapshotAt || null,
      manualPinned: Boolean(this.manualPinned),
      marketParams: this.marketAnchor,
      modelParams: this.modelParams,
      curve,
      marketPoints,
      recentTrades: this.recentTrades.slice(-15).map(t => ({
        timestamp: t.timestamp,
        strike: t.strike,
        x: t.x,
        isCall: t.isCall,
        size: t.size,
        price: t.price,
        iv: Number((t.sigmaTrade * 100).toFixed(2)),
        edgeDollar: t.edgeDollar,
        volEdgePts: t.volEdgePts,
        isSweep: t.isSweep,
        side: t.side
      })),
      updatedAt: nowMs
    };
  }
}

// ============================================================================
// 4. Trade Hygiene Helpers
// ============================================================================

const DIRTY_TAG_RE = /(multi[-_\s]?leg|combo|spread|straddle|strangle|condor|butterfly|late|out[-_\s]?of[-_\s]?seq|cancel|cross|floor|slft)/i;

export function isCleanSingleLegTrade(trade) {
  if (!trade || typeof trade !== 'object') return false;
  if (trade.isMultiLeg || trade.is_multileg || trade.multiLeg) return false;
  if (trade.isLate || trade.canceled) return false;
  if (Array.isArray(trade.tags)) {
    for (const tag of trade.tags) {
      if (DIRTY_TAG_RE.test(String(tag || ''))) return false;
    }
  }
  const cond = String(trade.reportFlags || trade.condition || trade.tradeCondition || '');
  if (cond && DIRTY_TAG_RE.test(cond)) return false;
  const price = Number(trade.price);
  const strike = Number(trade.strike);
  const size = Number(trade.size);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(strike) || strike <= 0 || !Number.isFinite(size) || size <= 0) {
    return false;
  }
  return true;
}

export function getAggressorCleanliness(trade) {
  const side = String(trade.side || '').toUpperCase();
  const isSweep = Boolean(trade.isSweep || (Array.isArray(trade.tags) && trade.tags.some(t => /sweep/i.test(String(t)))));
  const isAggressiveSide = side === 'ASK' || side === 'ABOVE_ASK' || side === 'BID' || side === 'BELOW_BID';
  if (isSweep && isAggressiveSide) return 1.0;
  if (side === 'ABOVE_ASK' || side === 'BELOW_BID') return 0.95;
  if (isSweep) return 0.85;
  if (side === 'ASK' || side === 'BID') return 0.75;
  return 0.35; // mid or unknown print
}

// ============================================================================
// 5. Multi-Symbol / Multi-Expiry TheoSurfaceManager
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

    const fit = st.ingestChainSnapshot({
      strikes,
      spot: useSpot,
      nowMs,
      rateCurve: this.rateCurve,
      dividends: activeDivs,
      clockOverrides: this.clockOverrides
    });

    return { state: st, fit };
  }

  /**
   * Enrich a chain's strikes array with live blended Theo (`theo`), Blended Live IV (`theoIv`),
   * and model Greeks without mutating original quote fields.
   */
  enrichChainStrikes(symbol, expiry, strikes = [], nowMs = Date.now()) {
    const st = this.getExpiryState(symbol, expiry);
    if (!st || !Array.isArray(strikes) || !st.spot) return strikes;

    return strikes.map(row => {
      const K = Number(row.strike);
      if (!Number.isFinite(K) || K <= 0) return row;
      const callRes = row.call ? st.priceStrike(K, true, nowMs) : null;
      const putRes = row.put ? st.priceStrike(K, false, nowMs) : null;
      return {
        ...row,
        call: row.call && callRes
          ? {
              ...row.call,
              theo: Number(callRes.price.toFixed(4)),
              theoIv: Number((callRes.volBlended * 100).toFixed(2)),
              theoDelta: Number(callRes.delta.toFixed(4)),
              theoGamma: Number(callRes.gamma.toFixed(4)),
              theoTheta: Number(callRes.theta.toFixed(4)),
              theoVega: Number((callRes.vega / 100).toFixed(4)),
              theoRho: Number((callRes.rho / 100).toFixed(4))
            }
          : row.call,
        put: row.put && putRes
          ? {
              ...row.put,
              theo: Number(putRes.price.toFixed(4)),
              theoIv: Number((putRes.volBlended * 100).toFixed(2)),
              theoDelta: Number(putRes.delta.toFixed(4)),
              theoGamma: Number(putRes.gamma.toFixed(4)),
              theoTheta: Number(putRes.theta.toFixed(4)),
              theoVega: Number((putRes.vega / 100).toFixed(4)),
              theoRho: Number((putRes.rho / 100).toFixed(4))
            }
          : row.put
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

    const priced = {};
    for (const rawK of strikeNumbers) {
      const K = Number(rawK);
      if (!Number.isFinite(K) || K <= 0) continue;
      const c = st.priceStrike(K, true, nowMs);
      const p = st.priceStrike(K, false, nowMs);
      priced[K] = {
        call: c ? {
          theo: Number(c.price.toFixed(4)),
          theoIv: Number((c.volBlended * 100).toFixed(2)),
          theoDelta: Number(c.delta.toFixed(4)),
          theoGamma: Number(c.gamma.toFixed(4)),
          theoTheta: Number(c.theta.toFixed(4)),
          theoVega: Number((c.vega / 100).toFixed(4)),
          theoRho: Number((c.rho / 100).toFixed(4))
        } : null,
        put: p ? {
          theo: Number(p.price.toFixed(4)),
          theoIv: Number((p.volBlended * 100).toFixed(2)),
          theoDelta: Number(p.delta.toFixed(4)),
          theoGamma: Number(p.gamma.toFixed(4)),
          theoTheta: Number(p.theta.toFixed(4)),
          theoVega: Number((p.vega / 100).toFixed(4)),
          theoRho: Number((p.rho / 100).toFixed(4))
        } : null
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

  /**
   * Fast Loop: Ingest live clean single-leg option print -> update target expiry surface
   * + damped sqrt(T) spillover into neighboring expiries of the same symbol.
   */
  onOptionTrade(trade, nowMs = Date.now()) {
    if (!trade || !trade.symbol || !trade.expiry) return null;
    const sym = String(trade.symbol).trim().toUpperCase();
    const exp = String(trade.expiry).trim();
    const expMap = this.surfaces.get(sym);
    if (!expMap) return null;
    const st = expMap.get(exp);
    if (!st || !st.lastSnapshotAt) return null;

    const qRef = this.qRefBySymbol.get(sym) || 100;
    const res = st.applyCleanTrade(trade, nowMs, { qRef });
    if (!res) return null;

    // Bucket 4: Damped sqrt(T) Term-Structure Spillover into neighboring expiries
    for (const [otherExp, otherSt] of expMap.entries()) {
      if (otherExp === exp) continue;
      otherSt.applyTermStructureSpillover(res, st.tEff, nowMs);
    }

    return res;
  }

  getVisualizerPayload(symbol, expiry, nowMs = Date.now()) {
    const st = this.getExpiryState(symbol, expiry);
    if (!st) return null;
    return st.toVisualizerPayload(nowMs);
  }
}
