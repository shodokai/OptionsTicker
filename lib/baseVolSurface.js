import { bsPrice } from './pricing.js';

// ============================================================================
// MODULE 3: Base Volatility Surface Fitter
// ============================================================================
// Fits a smooth, arbitrage-free 5-parameter wing model (SVI-JW / Raw SVI in
// log-moneyness k = ln(K / F_T) and total variance w = sigma^2 * T_eff)
// strictly to Module 2's clean European-equivalent bid/ask IV channels.
//
// Key properties:
//   1. Parameterized in (wMin, b, rho, m, s) with a = wMin - b*s*sqrt(1-rho^2),
//      which guarantees w(k) >= wMin > 0 for all k in (-inf, +inf) and satisfies
//      Lee's moment formula b*(1 + |rho|) < 2 by construction.
//   2. Exposes intuitive 5-parameter Jump-Wings (SVI-JW) trader metrics:
//      { atmVol, atmSkew, putWing, callWing, minVol }.
//   3. Uses a Bid-Ask Channel Objective: ZERO penalty inside [bidIv, askIv],
//      quadratic penalty outside weighted by Vega / (VolSpread + eps)^2, plus
//      a tiny mid-centering tie-breaker inside wide spreads.
//   4. Enforces static no-arbitrage guardrails: Gatheral butterfly density
//      g(k) >= 0, discrete vertical call/put spread monotonicity, discrete
//      butterfly convexity, and multi-expiry calendar variance monotonicity.
// ============================================================================

const MIN_W = 1e-6;
const MAX_VOL = 5.0;
const MIN_VOL = 0.02;
const MAX_LEE_SLOPE = 1.92; // strictly below Roger Lee's 2.0 upper bound

export const DEFAULT_BASE_SURFACE_CONFIG = Object.freeze({
  atmDualSideBand: 0.03,     // |k| <= 0.03 uses both Call & Put; outside uses OTM side
  minQuotesRequired: 3,      // minimum valid quotes to fit full 5-param surface
  spreadFloorVol: 0.005,     // 0.5 vol pt floor in Vega / (VolSpread + eps)^2
  midTieBreaker: 0.015,      // tiny centering weight inside bid-ask channel (1.5%)
  butterflyPenalty: 25.0,    // heavy hinge penalty for g(k) < safetyMargin
  butterflySafetyMargin: 0.005,
  gridPoints: 51,            // dense k-grid for Gatheral g(k) & vertical checks
  maxIterations: 220,
  cabinetAskCeilingWeight: 0.02, // optional upper-bound-only ceiling for cabinet wings
  maxAbsK: 1.5               // ignore extreme deep-wing quotes beyond |k| > 1.5
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Convert safe optimizer parameters { wMin, b, rho, m, s } into canonical
 * Raw SVI parameters { a, b, rho, m, s, wMin }.
 */
export function sanitizeRawSviParams(raw = {}) {
  const wMin = clamp(Number.isFinite(Number(raw.wMin)) ? Number(raw.wMin) : 0.005, MIN_W, 25.0);
  const rho = clamp(Number.isFinite(Number(raw.rho)) ? Number(raw.rho) : -0.45, -0.985, 0.985);
  const maxB = MAX_LEE_SLOPE / (1 + Math.abs(rho));
  const b = clamp(Number.isFinite(Number(raw.b)) ? Number(raw.b) : 0.08, 0.0, maxB);
  const m = clamp(Number.isFinite(Number(raw.m)) ? Number(raw.m) : 0.0, -1.25, 1.25);
  const s = clamp(Number.isFinite(Number(raw.s)) ? Number(raw.s) : 0.15, 0.015, 2.0);
  const sqrtOneMinusRho2 = Math.sqrt(Math.max(1e-8, 1 - rho * rho));
  const a = wMin - b * s * sqrtOneMinusRho2;
  return { a, b, rho, m, s, wMin };
}

/**
 * Evaluate total variance w(k), first derivative w'(k), second derivative w''(k),
 * implied volatility sigma(k), and Gatheral butterfly density g(k) at log-moneyness k.
 */
export function evalTotalVariance(params, k, tEff = null) {
  const { a, b, rho, m, s } = params;
  const d = k - m;
  const R = Math.sqrt(d * d + s * s);
  const w = Math.max(MIN_W, a + b * (rho * d + R));
  const wp = b * (rho + d / R);
  const wpp = (b * s * s) / (R * R * R);

  // Gatheral (2014) local-vol / butterfly density condition: g(k) >= 0 <=> no butterfly arb
  const term1 = 1 - (k * wp) / (2 * w);
  const term2 = (wp * wp / 4) * (1 / w + 0.25);
  const g = term1 * term1 - term2 + 0.5 * wpp;

  const sigma = (Number.isFinite(tEff) && tEff > 0)
    ? clamp(Math.sqrt(w / tEff), MIN_VOL, MAX_VOL)
    : null;

  return { k, w, wp, wpp, g, sigma };
}

/**
 * Convert canonical 5-parameter Raw SVI into trader-intuitive SVI Jump-Wings (SVI-JW)
 * parameters for a given effective variance time tEff:
 *   - atmVol:   ATM Black-76 implied vol at k = 0
 *   - atmSkew:  d(sigma)/dk at k = 0 (vol per unit log-moneyness; e.g. -0.35 means +3.5v for -10% move)
 *   - putWing:  normalized left-wing variance slope b*(1 - rho)/sqrt(w0)
 *   - callWing: normalized right-wing variance slope b*(1 + rho)/sqrt(w0)
 *   - minVol:   minimum implied vol along the smile
 */
export function sviToJumpWings(params, tEff) {
  const safeT = Math.max(1e-6, Number(tEff) || (30 / 252));
  const at0 = evalTotalVariance(params, 0, safeT);
  const w0 = at0.w;
  const sqrtW0 = Math.sqrt(w0);
  const atmVol = Math.sqrt(w0 / safeT);
  const atmSkew = at0.wp / (2 * Math.sqrt(w0 * safeT));
  const atmCurv = (at0.wpp * w0 - 0.5 * at0.wp * at0.wp) / (2 * Math.pow(w0, 1.5) * Math.sqrt(safeT));
  const putWing = (params.b * (1 - params.rho)) / sqrtW0;
  const callWing = (params.b * (1 + params.rho)) / sqrtW0;
  const minVol = Math.sqrt(Math.max(MIN_W, params.wMin) / safeT);

  return {
    atmVol,
    atmVolPct: Number((atmVol * 100).toFixed(3)),
    atmVar: w0,
    atmSkew,
    atmSkew10PctVolPts: Number((atmSkew * -0.10 * 100).toFixed(3)), // vol-pt move for -10% spot/strike
    atmCurv,
    putWing,
    callWing,
    minVol,
    minVolPct: Number((minVol * 100).toFixed(3)),
    leeLeftSlope: params.b * (1 - params.rho),
    leeRightSlope: params.b * (1 + params.rho)
  };
}

/**
 * Select clean European bid-ask IV channel quotes from Module 2's EEP-stripped chain.
 * Uses OTM side for |k| > atmDualSideBand (cleanest Vega/spread) and both sides near ATM.
 */
export function selectSurfaceChannelQuotes(strippedStrikes = [], {
  tEff,
  atmDualSideBand = DEFAULT_BASE_SURFACE_CONFIG.atmDualSideBand,
  spreadFloorVol = DEFAULT_BASE_SURFACE_CONFIG.spreadFloorVol,
  maxAbsK = DEFAULT_BASE_SURFACE_CONFIG.maxAbsK
} = {}) {
  const coreQuotes = [];
  const cabinetCeilings = [];

  for (const row of strippedStrikes || []) {
    const K = Number(row?.strike);
    const k = Number(row?.logMoneyness);
    if (!Number.isFinite(K) || K <= 0 || !Number.isFinite(k) || Math.abs(k) > maxAbsK) continue;

    const wantCall = k >= -atmDualSideBand;
    const wantPut = k <= atmDualSideBand;

    const candidates = [];
    if (wantCall && row.call) candidates.push({ side: 'C', q: row.call, isPrimary: k >= 0 });
    if (wantPut && row.put) candidates.push({ side: 'P', q: row.put, isPrimary: k <= 0 });

    const isLegUsable = (q) => Boolean(q && q.valid !== false && Number.isFinite(Number(q.eurIv)));

    // Fallback to ITM side ONLY near ATM (|k| <= 0.06); never substitute deep-ITM
    // options (huge intrinsic noise / huge vol spread) when OTM wing is zero-bid.
    if (Math.abs(k) <= 0.06 && (candidates.length === 0 || candidates.every(c => !isLegUsable(c.q)))) {
      if (!wantCall && isLegUsable(row.call)) {
        candidates.push({ side: 'C', q: row.call, isPrimary: false });
      }
      if (!wantPut && isLegUsable(row.put)) {
        candidates.push({ side: 'P', q: row.put, isPrimary: false });
      }
    }

    for (const { side, q } of candidates) {
      if (!isLegUsable(q)) continue;
      const midIv = Number(q.eurIv);
      if (!Number.isFinite(midIv) || midIv < MIN_VOL || midIv > MAX_VOL) continue;

      const rawBidIv = Number.isFinite(Number(q.eurBidIv)) ? Number(q.eurBidIv) : Math.max(MIN_VOL, midIv - 0.02);
      const rawAskIv = Number.isFinite(Number(q.eurAskIv)) ? Number(q.eurAskIv) : Math.min(MAX_VOL, midIv + 0.02);
      const bidIv = clamp(Math.min(rawBidIv, midIv), MIN_VOL, MAX_VOL);
      const askIv = clamp(Math.max(rawAskIv, midIv), bidIv, MAX_VOL);
      const volSpread = Math.max(0.001, askIv - bidIv);
      const vega = Math.max(1e-5, Number(q.vega ?? q.eurVega) || 0.01);
      const qualityWeight = clamp(Number(q.qualityWeight) || 0.5, 0.05, 1.0);

      // Weight = (Vega / (VolSpread + eps)^2) * qualityWeight
      const denom = volSpread + spreadFloorVol;
      const rawWeight = (vega / (denom * denom)) * qualityWeight;

      const entry = {
        strike: K,
        side,
        k,
        bidIv,
        midIv,
        askIv,
        volSpread,
        wBid: bidIv * bidIv * tEff,
        wMid: midIv * midIv * tEff,
        wAsk: askIv * askIv * tEff,
        vega,
        qualityWeight,
        weight: rawWeight,
        isCabinet: Boolean(q.isCabinet)
      };

      if (q.isCabinet) {
        cabinetCeilings.push(entry);
      } else {
        coreQuotes.push(entry);
      }
    }
  }

  // Sort by log-moneyness for clean diagnostics
  coreQuotes.sort((a, b) => a.k - b.k || (a.side < b.side ? -1 : 1));
  cabinetCeilings.sort((a, b) => a.k - b.k);

  return { coreQuotes, cabinetCeilings };
}

/**
 * Evaluate static no-arbitrage checks on a fitted surface:
 *   1. Lee Moment asymptotic slope bound: b*(1 + |rho|) < 2
 *   2. Gatheral butterfly density g(k) >= 0 across dense k-grid
 *   3. Vertical call spread monotonicity: -DF <= dC/dK <= 0 across strike grid
 *   4. Discrete butterfly convexity on European call prices across strike grid
 */
export function checkStaticArbitrage({
  params,
  forward,
  tEff,
  tCal = tEff,
  r = 0,
  kMin = -0.50,
  kMax = 0.50,
  gridPoints = DEFAULT_BASE_SURFACE_CONFIG.gridPoints
}) {
  const F = Math.max(1e-4, Number(forward) || 100);
  const safeTEff = Math.max(1e-6, Number(tEff) || (30 / 252));
  const safeTCal = Math.max(0, Number(tCal) || safeTEff);
  const df = Math.exp(-r * safeTCal);

  const loK = Math.min(kMin - 0.10, -0.45);
  const hiK = Math.max(kMax + 0.10, 0.45);
  const n = Math.max(21, gridPoints);

  let minG = Infinity;
  let minGK = 0;
  let butterflyViolations = 0;
  const grid = [];

  for (let i = 0; i < n; i++) {
    const k = loK + ((hiK - loK) * i) / (n - 1);
    const ev = evalTotalVariance(params, k, safeTEff);
    if (ev.g < minG) {
      minG = ev.g;
      minGK = k;
    }
    if (ev.g < -1e-6) butterflyViolations++;

    const K = F * Math.exp(k);
    const callPx = bsPrice({
      spot: F * df,
      strike: K,
      tEff: safeTEff,
      tCal: safeTCal,
      r,
      b: r,
      sigma: ev.sigma,
      isCall: true
    });
    grid.push({ k, K, w: ev.w, sigma: ev.sigma, g: ev.g, callPx });
  }

  let verticalViolations = 0;
  let worstVerticalViolation = 0;
  let discreteButterflyViolations = 0;
  let worstDiscreteButterfly = 0;

  const slopes = [];
  for (let i = 0; i < grid.length - 1; i++) {
    const dK = grid[i + 1].K - grid[i].K;
    const dC = grid[i + 1].callPx - grid[i].callPx;
    const slope = dC / dK;
    slopes.push(slope);

    // Must satisfy -df <= dC/dK <= 0
    const hiViol = Math.max(0, slope - 1e-6);
    const loViol = Math.max(0, (-df - slope) - 1e-6);
    if (hiViol > 0 || loViol > 0) {
      verticalViolations++;
      worstVerticalViolation = Math.max(worstVerticalViolation, hiViol, loViol);
    }
  }

  for (let i = 0; i < slopes.length - 1; i++) {
    // Call price must be convex in K => slope(i+1) >= slope(i)
    const convDiff = slopes[i + 1] - slopes[i];
    if (convDiff < -1e-5) {
      discreteButterflyViolations++;
      worstDiscreteButterfly = Math.min(worstDiscreteButterfly, convDiff);
    }
  }

  const leeMaxSlope = params.b * (1 + Math.abs(params.rho));
  const leeOk = leeMaxSlope < 2.0 - 1e-6;
  const butterflyOk = butterflyViolations === 0 && discreteButterflyViolations === 0;
  const verticalOk = verticalViolations === 0;

  return {
    ok: leeOk && butterflyOk && verticalOk,
    leeOk,
    leeMaxSlope: Number(leeMaxSlope.toFixed(4)),
    butterflyOk,
    minButterflyG: Number(minG.toFixed(6)),
    minButterflyK: Number(minGK.toFixed(4)),
    butterflyViolations,
    discreteButterflyViolations,
    worstDiscreteButterfly: Number(worstDiscreteButterfly.toFixed(6)),
    verticalOk,
    verticalViolations,
    worstVerticalViolation: Number(worstVerticalViolation.toFixed(6))
  };
}

/**
 * Check calendar spread no-arbitrage across multiple expiries sorted by tEff:
 * total variance w(k, T2) must be >= w(k, T1) for T2 > T1 at every k.
 */
export function checkCalendarArbitrage(expirySurfaces = [], {
  kMin = -0.35,
  kMax = 0.35,
  gridPoints = 29,
  tolerance = 1e-5
} = {}) {
  const valid = (expirySurfaces || [])
    .filter(s => s && s.params && Number.isFinite(Number(s.tEff)) && Number(s.tEff) > 0)
    .sort((a, b) => Number(a.tEff) - Number(b.tEff));

  const violations = [];
  for (let idx = 0; idx < valid.length - 1; idx++) {
    const near = valid[idx];
    const far = valid[idx + 1];
    let worstGap = 0;
    let worstK = 0;

    for (let i = 0; i < gridPoints; i++) {
      const k = kMin + ((kMax - kMin) * i) / (gridPoints - 1);
      const wNear = evalTotalVariance(near.params, k).w;
      const wFar = evalTotalVariance(far.params, k).w;
      const gap = wFar - wNear;
      if (gap < worstGap) {
        worstGap = gap;
        worstK = k;
      }
    }

    if (worstGap < -tolerance) {
      violations.push({
        nearExpiry: near.expiry || `T=${near.tEff.toFixed(4)}`,
        farExpiry: far.expiry || `T=${far.tEff.toFixed(4)}`,
        worstK: Number(worstK.toFixed(4)),
        worstVarianceGap: Number(worstGap.toFixed(6))
      });
    }
  }

  return {
    ok: violations.length === 0,
    expiriesChecked: valid.length,
    violations
  };
}

/**
 * Term-Structure Skew Decay Rule (with Event-Vol Exception):
 * In log-moneyness k, ATM skew |d(sigma)/dk| decays roughly as T^(-0.4..0.5) as maturity
 * increases — farther expiries should NOT have steeper skew than nearer liquid expiries
 * unless a genuine catalyst/event sits in the farther window (detected via an elevated
 * ATM vol bump or forward ATM vol spike).
 *
 * When a farther expiry violates the rule without an event bump, gently damps its wing
 * slope `b` while preserving its exact ATM variance w(0) and verifying no-arbitrage.
 */
export function enforceTermStructureSkew(expiryFits = [], {
  eventAtmBumpVol = 0.04,       // +4 vol pts ATM jump signals an event in the farther expiry
  eventFwdVolRatio = 1.25,      // or forward ATM vol > 1.25x nearer ATM vol
  skewAllowanceRatio = 1.10,    // small noise tolerance over near skew
  decayExponent = 0.35          // gentle decay floor (T_near / T_far)^0.35
} = {}) {
  const valid = (expiryFits || [])
    .filter(f => f && f.ok && f.params && f.wings && Number.isFinite(Number(f.tEff)))
    .sort((a, b) => Number(a.tEff) - Number(b.tEff));

  const surfaces = valid.map(f => ({ ...f, params: { ...f.params }, wings: { ...f.wings } }));
  const adjustments = [];
  const eventExpiries = [];

  for (let i = 1; i < surfaces.length; i++) {
    const near = surfaces[i - 1];
    const far = surfaces[i];
    const dt = far.tEff - near.tEff;
    if (dt <= 1e-4) continue;

    // 1) Detect genuine event-vol bump in the farther expiry
    const dAtmVol = far.wings.atmVol - near.wings.atmVol;
    const dVar = Math.max(0, far.wings.atmVar - near.wings.atmVar);
    const fwdAtmVol = Math.sqrt(dVar / dt);
    const hasEventBump = (dAtmVol >= eventAtmBumpVol) || (fwdAtmVol >= near.wings.atmVol * eventFwdVolRatio);

    if (hasEventBump) {
      eventExpiries.push({
        expiry: far.expiry,
        nearExpiry: near.expiry,
        atmVolBumpPct: Number((dAtmVol * 100).toFixed(2)),
        fwdAtmVolPct: Number((fwdAtmVol * 100).toFixed(2))
      });
      continue;
    }

    // 2) Skip if nearer expiry is ultra-short (< 7d) or completely flat (no reliable skew anchor)
    if (near.tEff < 6 / 252 || Math.abs(near.wings.atmSkew) < 0.03) continue;

    const decayFactor = Math.min(1.0, Math.pow(near.tEff / far.tEff, decayExponent));
    const maxAllowedAbsSkew = Math.abs(near.wings.atmSkew) * Math.max(0.55, decayFactor) * skewAllowanceRatio;
    const farAbsSkew = Math.abs(far.wings.atmSkew);

    if (farAbsSkew > maxAllowedAbsSkew && far.params.b > 1e-4) {
      const scale = clamp(maxAllowedAbsSkew / farAbsSkew, 0.25, 0.98);
      const targetW0 = far.wings.atmVar;
      const newB = far.params.b * scale;
      const { rho, m, s } = far.params;
      const sqrtTerm0 = Math.sqrt(m * m + s * s);
      const sqrtOneMinusRho2 = Math.sqrt(Math.max(1e-8, 1 - rho * rho));
      // Solve for new wMin that preserves exact ATM total variance w(0) = targetW0
      const newA = targetW0 - newB * (-rho * m + sqrtTerm0);
      const newWMin = Math.max(MIN_W, newA + newB * s * sqrtOneMinusRho2);
      const candidateParams = sanitizeRawSviParams({ wMin: newWMin, b: newB, rho, m, s });
      const arb = checkStaticArbitrage({
        params: candidateParams,
        forward: far.forward,
        tEff: far.tEff,
        r: 0
      });

      if (arb.ok) {
        const prevSkew = far.wings.atmSkew10PctVolPts;
        far.params = candidateParams;
        far.wings = sviToJumpWings(candidateParams, far.tEff);
        far.arbitrage = arb;
        far.evalAtStrike = (K) => evalTotalVariance(candidateParams, Math.log(Math.max(1e-6, Number(K)) / Math.max(1e-6, far.forward)), far.tEff);
        far.evalAtK = (k) => evalTotalVariance(candidateParams, k, far.tEff);
        adjustments.push({
          expiry: far.expiry,
          nearExpiry: near.expiry,
          scale: Number(scale.toFixed(3)),
          prevSkew10dnVolPts: prevSkew,
          newSkew10dnVolPts: far.wings.atmSkew10PctVolPts
        });
      }
    }
  }

  return { surfaces, adjustments, eventExpiries };
}

/**
 * Evaluate the Bid-Ask Channel Objective + Arbitrage Guardrail Penalty for candidate
 * 5-parameter wing model `params`.
 */
export function evaluateChannelObjective({
  params,
  coreQuotes,
  cabinetCeilings = [],
  tEff,
  arbGridK = [],
  config = DEFAULT_BASE_SURFACE_CONFIG,
  priorParams = null
}) {
  let wSum = 0;
  let wMidSum = 0;
  let channelLoss = 0;
  let midLoss = 0;
  let spreadSum = 0;

  for (let i = 0; i < coreQuotes.length; i++) {
    const q = coreQuotes[i];
    const ev = evalTotalVariance(params, q.k, tEff);
    const sig = ev.sigma;

    let outErr = 0;
    if (sig < q.bidIv) outErr = q.bidIv - sig;
    else if (sig > q.askIv) outErr = sig - q.askIv;

    const midErr = sig - q.midIv;
    const wt = q.weight;
    // Wide quotes (e.g. 0.45 x 2.95 biotech call with 50v spread) have heavily biased arithmetic mids;
    // decay mid-centering tie-breaker sharply with volSpread so wide quotes act purely as bid-ask fences.
    const wideDecay = 1 / (1 + Math.pow(q.volSpread / 0.12, 2));
    const wtMid = wt * wideDecay;
    wSum += wt;
    wMidSum += wtMid;
    spreadSum += q.volSpread;
    channelLoss += wt * outErr * outErr;
    midLoss += wtMid * midErr * midErr;
  }

  const normDenom = Math.max(1e-9, wSum);
  channelLoss /= normDenom;
  // Scale midLoss by average tightness (wMidSum / normDenom) so a chain of all-wide quotes
  // has near-zero midpoint pull and lets the parsimony / term-structure prior dominate inside the channel.
  const midTightnessFactor = wMidSum / normDenom;
  midLoss = (wMidSum > 1e-9 ? (midLoss / wMidSum) : 0) * midTightnessFactor;

  // Optional ask-ceiling-only protection for cabinet wings (never penalize below ask)
  let cabPenalty = 0;
  if (cabinetCeilings.length > 0 && config.cabinetAskCeilingWeight > 0) {
    for (let i = 0; i < cabinetCeilings.length; i++) {
      const q = cabinetCeilings[i];
      const sig = evalTotalVariance(params, q.k, tEff).sigma;
      if (sig > q.askIv) {
        const over = sig - q.askIv;
        cabPenalty += over * over;
      }
    }
    cabPenalty = (cabPenalty / cabinetCeilings.length) * config.cabinetAskCeilingWeight;
  }

  // Gatheral butterfly density guardrail penalty: penalize g(k) < safetyMargin
  let arbPenalty = 0;
  const margin = config.butterflySafetyMargin;
  for (let i = 0; i < arbGridK.length; i++) {
    const g = evalTotalVariance(params, arbGridK[i], tEff).g;
    if (g < margin) {
      const viol = margin - g;
      arbPenalty += viol * viol;
    }
  }
  arbPenalty *= config.butterflyPenalty;

  // Structural & wing-parsimony regularization:
  // When bid-ask channels are wide (avgVolSpread > 0.12), prefer the flattest / smoothest curve
  // inside the channel rather than inventing phantom upside call skew from wide defensive asks.
  let regPenalty = 0;
  const avgVolSpread = coreQuotes.length > 0 ? (spreadSum / coreQuotes.length) : 0;
  if (avgVolSpread > 0.12) {
    const wideness = Math.min(4.0, (avgVolSpread - 0.12) / 0.15);
    // Penalize excess wing slope energy b^2 and especially positive upside call wing b*(1+rho)
    const rightWing = params.b * (1 + params.rho);
    regPenalty += wideness * (0.004 * params.b * params.b + 0.008 * rightWing * rightWing);
  }
  if (Math.abs(params.m) > 0.45) {
    const dm = Math.abs(params.m) - 0.45;
    regPenalty += 0.002 * dm * dm;
  }
  if (params.s > 0.85) {
    const ds = params.s - 0.85;
    regPenalty += 0.001 * ds * ds;
  }
  const leeSlope = params.b * (1 + Math.abs(params.rho));
  if (leeSlope > 1.75) {
    const dl = leeSlope - 1.75;
    regPenalty += 0.05 * dl * dl;
  }

  // Very mild prior anchor when priorParams provided (prevents flat-channel drift)
  if (priorParams && (coreQuotes.length < 6 || avgVolSpread > 0.20)) {
    const dM = params.m - priorParams.m;
    const dRho = params.rho - priorParams.rho;
    const dB = params.b - priorParams.b;
    regPenalty += 2e-4 * (dM * dM + dRho * dRho + dB * dB);
  }

  const totalLoss = channelLoss + config.midTieBreaker * midLoss + cabPenalty + arbPenalty + regPenalty;
  return {
    totalLoss,
    channelLoss,
    midLoss,
    cabPenalty,
    arbPenalty,
    regPenalty
  };
}

/**
 * Nelder-Mead simplex optimizer over 5D box-bounded vector x = [wMin, b, rho, m, s].
 * Fast, derivative-free, immune to piecewise-flat channel zero-gradient plateaus.
 */
function nelderMead5D(evalVec, x0, stepSizes, { maxIterations = 220, tol = 1e-10 } = {}) {
  const n = 5;
  const simplex = [x0.slice()];
  for (let i = 0; i < n; i++) {
    const v = x0.slice();
    v[i] += stepSizes[i];
    simplex.push(v);
  }
  const fVals = simplex.map(evalVec);

  const alpha = 1.0;
  const gamma = 2.0;
  const rhoC = 0.5;
  const sigmaS = 0.5;

  const order = [0, 1, 2, 3, 4, 5];

  for (let iter = 0; iter < maxIterations; iter++) {
    order.sort((i, j) => fVals[i] - fVals[j]);
    const bestIdx = order[0];
    const secondWorstIdx = order[n - 1];
    const worstIdx = order[n];

    if (fVals[worstIdx] - fVals[bestIdx] < tol) break;

    // Centroid of best n points
    const centroid = [0, 0, 0, 0, 0];
    for (let k = 0; k < n; k++) {
      const pt = simplex[order[k]];
      for (let j = 0; j < n; j++) centroid[j] += pt[j];
    }
    for (let j = 0; j < n; j++) centroid[j] /= n;

    // Reflection
    const worst = simplex[worstIdx];
    const xr = new Array(n);
    for (let j = 0; j < n; j++) xr[j] = centroid[j] + alpha * (centroid[j] - worst[j]);
    const fr = evalVec(xr);

    if (fr < fVals[secondWorstIdx] && fr >= fVals[bestIdx]) {
      simplex[worstIdx] = xr;
      fVals[worstIdx] = fr;
      continue;
    }

    if (fr < fVals[bestIdx]) {
      // Expansion
      const xe = new Array(n);
      for (let j = 0; j < n; j++) xe[j] = centroid[j] + gamma * (xr[j] - centroid[j]);
      const fe = evalVec(xe);
      if (fe < fr) {
        simplex[worstIdx] = xe;
        fVals[worstIdx] = fe;
      } else {
        simplex[worstIdx] = xr;
        fVals[worstIdx] = fr;
      }
      continue;
    }

    // Contraction
    const xc = new Array(n);
    if (fr < fVals[worstIdx]) {
      for (let j = 0; j < n; j++) xc[j] = centroid[j] + rhoC * (xr[j] - centroid[j]);
    } else {
      for (let j = 0; j < n; j++) xc[j] = centroid[j] + rhoC * (worst[j] - centroid[j]);
    }
    const fc = evalVec(xc);
    if (fc < Math.min(fr, fVals[worstIdx])) {
      simplex[worstIdx] = xc;
      fVals[worstIdx] = fc;
      continue;
    }

    // Shrink toward best
    const best = simplex[bestIdx];
    for (let k = 1; k <= n; k++) {
      const idx = order[k];
      const pt = simplex[idx];
      for (let j = 0; j < n; j++) pt[j] = best[j] + sigmaS * (pt[j] - best[j]);
      fVals[idx] = evalVec(pt);
    }
  }

  order.sort((i, j) => fVals[i] - fVals[j]);
  return { x: simplex[order[0]], f: fVals[order[0]] };
}

function vecToParams(x) {
  return sanitizeRawSviParams({
    wMin: x[0],
    b: x[1],
    rho: x[2],
    m: x[3],
    s: x[4]
  });
}

function paramsToVec(p) {
  return [p.wMin, p.b, p.rho, p.m, p.s];
}

/**
 * Deterministic multi-start seeds anchored around empirical ATM variance & skew.
 */
function buildInitialSeeds(coreQuotes, tEff, priorParams = null) {
  // Empirical ATM variance from nearest quotes
  const sortedByAtm = coreQuotes.slice().sort((a, b) => Math.abs(a.k) - Math.abs(b.k));
  const atmSample = sortedByAtm.slice(0, Math.min(4, sortedByAtm.length));
  let atmW = 0;
  let atmWt = 0;
  for (const q of atmSample) {
    atmW += q.wMid * q.weight;
    atmWt += q.weight;
  }
  atmW = atmWt > 0 ? (atmW / atmWt) : (0.30 * 0.30 * tEff);
  atmW = clamp(atmW, MIN_W * 10, 10.0);

  // Empirical slope sign from left vs right quotes
  const leftQ = coreQuotes.filter(q => q.k < -0.02);
  const rightQ = coreQuotes.filter(q => q.k > 0.02);
  let roughSlope = -0.15 * atmW;
  if (leftQ.length > 0 && rightQ.length > 0) {
    const l = leftQ[Math.floor(leftQ.length / 2)];
    const r = rightQ[Math.floor(rightQ.length / 2)];
    roughSlope = (r.wMid - l.wMid) / Math.max(0.04, r.k - l.k);
  }
  const kSpan = Math.max(0.12, (coreQuotes[coreQuotes.length - 1]?.k || 0.1) - (coreQuotes[0]?.k || -0.1));
  const baseS = clamp(kSpan * 0.35, 0.06, 0.40);
  const baseB = clamp(Math.abs(roughSlope) * 1.15 + 0.15 * atmW, 0.005, 0.85);
  const estRho = roughSlope < 0 ? -0.60 : (roughSlope > 0.01 ? 0.35 : -0.20);

  const seeds = [
    sanitizeRawSviParams({ wMin: atmW * 0.92, b: baseB, rho: estRho, m: roughSlope < 0 ? 0.03 : -0.02, s: baseS }),
    sanitizeRawSviParams({ wMin: atmW * 0.96, b: baseB * 0.65, rho: -0.35, m: 0.0, s: baseS * 1.25 }),
    sanitizeRawSviParams({ wMin: atmW * 0.88, b: baseB * 1.35, rho: -0.75, m: 0.06, s: Math.max(0.05, baseS * 0.75) })
  ];

  if (priorParams && Number.isFinite(Number(priorParams.wMin))) {
    seeds.unshift(sanitizeRawSviParams(priorParams));
  }
  return seeds;
}

/**
 * Fit Module 3's Base Volatility Surface (5-parameter Wing / SVI-JW model) to a
 * single expiration's Module 2 EEP-stripped chain.
 */
export function fitBaseVolSurface({
  strippedStrikes,
  strikes,
  forward,
  tEff,
  tCal = tEff,
  r = 0,
  expiry = null,
  priorParams = null,
  config = {}
}) {
  const tStart = performance.now();
  const cfg = { ...DEFAULT_BASE_SURFACE_CONFIG, ...(config || {}) };
  const safeTEff = Math.max(1e-6, Number(tEff) || (30 / 252));
  const safeTCal = Math.max(0, Number(tCal) || safeTEff);
  const F = Number(forward);
  const inputStrikes = strippedStrikes || strikes || [];

  const { coreQuotes, cabinetCeilings } = selectSurfaceChannelQuotes(inputStrikes, {
    tEff: safeTEff,
    atmDualSideBand: cfg.atmDualSideBand,
    spreadFloorVol: cfg.spreadFloorVol,
    maxAbsK: cfg.maxAbsK
  });

  if (coreQuotes.length === 0) {
    return {
      ok: false,
      reason: 'no_valid_quotes',
      expiry,
      forward: F,
      tEff: safeTEff,
      quotesUsed: 0,
      fitMs: Number((performance.now() - tStart).toFixed(3))
    };
  }

  const kMin = coreQuotes[0].k;
  const kMax = coreQuotes[coreQuotes.length - 1].k;
  const arbLo = Math.min(kMin - 0.12, -0.45);
  const arbHi = Math.max(kMax + 0.12, 0.45);
  const arbGridK = [];
  for (let i = 0; i < cfg.gridPoints; i++) {
    arbGridK.push(arbLo + ((arbHi - arbLo) * i) / (cfg.gridPoints - 1));
  }

  // Fallback for ultra-thin chains (< minQuotesRequired): flat arbitrage-free vol surface
  if (coreQuotes.length < cfg.minQuotesRequired) {
    let wSum = 0;
    let ivSum = 0;
    for (const q of coreQuotes) {
      wSum += q.weight;
      ivSum += q.midIv * q.weight;
    }
    const flatIv = clamp(ivSum / Math.max(1e-9, wSum), MIN_VOL, MAX_VOL);
    const flatParams = sanitizeRawSviParams({
      wMin: flatIv * flatIv * safeTEff,
      b: 0.0,
      rho: 0.0,
      m: 0.0,
      s: 0.20
    });
    const arb = checkStaticArbitrage({ params: flatParams, forward: F, tEff: safeTEff, tCal: safeTCal, r, kMin, kMax, gridPoints: cfg.gridPoints });
    const wings = sviToJumpWings(flatParams, safeTEff);
    return buildFitResult({
      params: flatParams,
      wings,
      arb,
      coreQuotes,
      cabinetCeilings,
      tEff: safeTEff,
      forward: F,
      expiry,
      cfg,
      arbGridK,
      tStart,
      mode: 'flat_fallback'
    });
  }

  const evalVec = (x) => {
    const p = vecToParams(x);
    return evaluateChannelObjective({
      params: p,
      coreQuotes,
      cabinetCeilings,
      tEff: safeTEff,
      arbGridK,
      config: cfg,
      priorParams
    }).totalLoss;
  };

  const seeds = buildInitialSeeds(coreQuotes, safeTEff, priorParams);
  let best = { x: paramsToVec(seeds[0]), f: Infinity };

  for (let sIdx = 0; sIdx < seeds.length; sIdx++) {
    const seedVec = paramsToVec(seeds[sIdx]);
    const steps = [
      Math.max(1e-4, seedVec[0] * 0.18),
      Math.max(0.004, seedVec[1] * 0.35),
      0.18,
      0.06,
      Math.max(0.03, seedVec[4] * 0.30)
    ];
    const res = nelderMead5D(evalVec, seedVec, steps, {
      maxIterations: sIdx === 0 ? cfg.maxIterations : Math.round(cfg.maxIterations * 0.75)
    });
    if (res.f < best.f) best = res;
  }

  // Quick polish pass from best point with tightened simplex
  const polishSteps = [
    Math.max(1e-5, best.x[0] * 0.04),
    Math.max(0.001, best.x[1] * 0.10),
    0.05,
    0.015,
    Math.max(0.008, best.x[4] * 0.08)
  ];
  const polished = nelderMead5D(evalVec, best.x, polishSteps, { maxIterations: 90, tol: 1e-12 });
  if (polished.f < best.f) best = polished;

  let params = vecToParams(best.x);
  let arb = checkStaticArbitrage({ params, forward: F, tEff: safeTEff, tCal: safeTCal, r, kMin, kMax, gridPoints: cfg.gridPoints });

  // Hard arbitrage safety repair: if any residual butterfly/vertical violation remains,
  // gently damp b and widen s until static arbitrage is strictly cleared.
  let repairSteps = 0;
  while (!arb.ok && repairSteps < 12) {
    repairSteps++;
    params = sanitizeRawSviParams({
      wMin: params.wMin,
      b: params.b * 0.85,
      rho: params.rho * 0.94,
      m: params.m * 0.90,
      s: Math.min(1.5, params.s * 1.15)
    });
    arb = checkStaticArbitrage({ params, forward: F, tEff: safeTEff, tCal: safeTCal, r, kMin, kMax, gridPoints: cfg.gridPoints });
  }

  const wings = sviToJumpWings(params, safeTEff);
  return buildFitResult({
    params,
    wings,
    arb,
    coreQuotes,
    cabinetCeilings,
    tEff: safeTEff,
    forward: F,
    expiry,
    cfg,
    arbGridK,
    tStart,
    mode: repairSteps > 0 ? 'channel_repaired' : 'channel_fit',
    repairSteps
  });
}

function buildFitResult({
  params,
  wings,
  arb,
  coreQuotes,
  cabinetCeilings,
  tEff,
  forward,
  expiry,
  cfg,
  arbGridK,
  tStart,
  mode,
  repairSteps = 0
}) {
  const obj = evaluateChannelObjective({
    params,
    coreQuotes,
    cabinetCeilings,
    tEff,
    arbGridK,
    config: cfg
  });

  let insideCount = 0;
  let sqOutSum = 0;
  let sqMidSum = 0;
  let maxOutVolPts = 0;
  const strikeDiagnostics = [];

  for (const q of coreQuotes) {
    const ev = evalTotalVariance(params, q.k, tEff);
    const fitIv = ev.sigma;
    let outVol = 0;
    if (fitIv < q.bidIv) outVol = fitIv - q.bidIv;
    else if (fitIv > q.askIv) outVol = fitIv - q.askIv;

    const inside = Math.abs(outVol) <= 1e-4;
    if (inside) insideCount++;
    sqOutSum += outVol * outVol;
    const midDiff = fitIv - q.midIv;
    sqMidSum += midDiff * midDiff;
    maxOutVolPts = Math.max(maxOutVolPts, Math.abs(outVol) * 100);

    strikeDiagnostics.push({
      strike: q.strike,
      side: q.side,
      k: Number(q.k.toFixed(4)),
      bidIvPct: Number((q.bidIv * 100).toFixed(2)),
      midIvPct: Number((q.midIv * 100).toFixed(2)),
      askIvPct: Number((q.askIv * 100).toFixed(2)),
      fitIvPct: Number((fitIv * 100).toFixed(2)),
      outVolPts: Number((outVol * 100).toFixed(2)),
      midDiffVolPts: Number((midDiff * 100).toFixed(2)),
      insideChannel: inside,
      weight: Number(q.weight.toFixed(2))
    });
  }

  const n = coreQuotes.length;
  const insideChannelPct = Number(((insideCount / Math.max(1, n)) * 100).toFixed(1));
  const outsideRmseVolPts = Number((Math.sqrt(sqOutSum / Math.max(1, n)) * 100).toFixed(3));
  const midRmseVolPts = Number((Math.sqrt(sqMidSum / Math.max(1, n)) * 100).toFixed(3));

  return {
    ok: true,
    mode,
    repairSteps,
    expiry,
    forward: Number(forward.toFixed(4)),
    tEff: Number(tEff.toFixed(6)),
    params,
    wings,
    arbitrage: arb,
    objective: {
      totalLoss: Number(obj.totalLoss.toExponential(4)),
      channelLoss: Number(obj.channelLoss.toExponential(4)),
      midLoss: Number(obj.midLoss.toExponential(4)),
      arbPenalty: Number(obj.arbPenalty.toExponential(4))
    },
    metrics: {
      quotesUsed: n,
      cabinetCeilingsUsed: cabinetCeilings.length,
      insideChannelCount: insideCount,
      insideChannelPct,
      outsideRmseVolPts,
      maxOutsideVolPts: Number(maxOutVolPts.toFixed(3)),
      midRmseVolPts
    },
    strikeDiagnostics,
    fitMs: Number((performance.now() - tStart).toFixed(3)),
    /**
     * Convenience evaluator for any strike K (returns European implied vol & total variance).
     */
    evalAtStrike(K) {
      const k = Math.log(Math.max(1e-6, Number(K)) / Math.max(1e-6, forward));
      return evalTotalVariance(params, k, tEff);
    },
    evalAtK(k) {
      return evalTotalVariance(params, k, tEff);
    }
  };
}
