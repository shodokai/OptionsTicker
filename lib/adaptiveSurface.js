import {
  sanitizeRawSviParams,
  evalTotalVariance,
  sviToJumpWings,
  checkStaticArbitrage
} from './baseVolSurface.js';

// ============================================================================
// MODULE 4: Adaptive Smoothing & Spot-Vol Backbone
// ============================================================================
// Sits directly downstream of Module 3 (Base Volatility Surface Fitter) and
// maintains the stable, continuously updated Base Market Surface per
// (symbol, expiry):
//
//   1. Adaptive EMA on 5-param SVI surface parameters (wMin, b, rho, m, s):
//      - Faster alpha for ATM variance level (wMin) vs. slower alpha for shape
//        (b, rho, m, s).
//      - Biotech-aware RELATIVE baseline tracking: compares current median
//        relative spread and valid quote count against THIS symbol/expiry's
//        own rolling baseline — so chronically wide biotechs (e.g. CYTK at
//        20-25% normal relSpread) still update cleanly, while sudden spread
//        blowouts or quote pulls drive alpha -> 0 and freeze the surface.
//   2. Spot-Vol Backbone (beta):
//      - On every underlying anchor tick between surface refits, adjusts ATM
//        vol instantaneously in < 0.01 ms:
//            dSigma_ATM = beta * atmSkew * ln(S_live / S_ref)
//        shifting total variance w(k) smoothly without re-running optimization
//        while preserving static no-arbitrage and exposing skew-adjusted delta.
// ============================================================================

const MIN_W = 1e-6;
const MIN_VOL = 0.02;
const MAX_VOL = 5.0;

export const DEFAULT_ADAPTIVE_CONFIG = Object.freeze({
  baseAlphaLevel: 0.35,         // ATM variance level EMA speed per refIntervalSec
  baseAlphaShape: 0.15,         // Skew & wing shape EMA speed per refIntervalSec
  baselineAlpha: 0.06,          // Slow EMA for ticker-specific spread/quote baselines
  refIntervalSec: 10.0,         // Reference snapshot interval for time-normalized alpha
  minDtSec: 0.5,                // Minimum dt clamp for time-scaling
  maxTimeMult: 3.0,             // Cap time-step acceleration after long pauses
  spreadToleranceRatio: 1.15,   // Up to +15% over ticker's own baseline = full speed
  spreadDecayPower: 2.2,        // How steeply alpha drops when spreads blow out
  quoteRetentionFloor: 0.85,    // >=85% of baseline valid quotes = full speed
  quotePullExponent: 3.0,       // Steepness of quote-pull freeze
  freezeThreshold: 0.08,        // Below this combined health multiplier, freeze (alpha=0)
  defaultBeta: 0.50,            // Spot-vol backbone beta in [0, 1] (0=sticky-delta, 1=sticky-strike)
  maxBackboneShiftVol: 0.25     // Safety cap (+/- 25 vol pts) between refits
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Compute adaptive EMA update speeds (alphaLevel, alphaShape) and freeze diagnostics
 * relative to the ticker's own historical spread and quote-count baseline.
 */
export function computeAdaptiveAlpha({
  chainStats = {},
  fitMetrics = {},
  arbOk = true,
  baseline = null,
  dtSec = DEFAULT_ADAPTIVE_CONFIG.refIntervalSec,
  config = DEFAULT_ADAPTIVE_CONFIG
}) {
  const cfg = { ...DEFAULT_ADAPTIVE_CONFIG, ...(config || {}) };

  if (!arbOk || !fitMetrics || (fitMetrics.quotesUsed || 0) === 0) {
    return {
      alphaLevel: 0,
      alphaShape: 0,
      health: 0,
      spreadFactor: 0,
      quotePullFactor: 0,
      fitQualityFactor: 0,
      spreadRatio: null,
      quoteRetention: null,
      isFrozen: true,
      freezeReason: !arbOk ? 'ARBITRAGE_FAILURE' : 'NO_VALID_QUOTES'
    };
  }

  const curRelSpread = Number.isFinite(Number(chainStats.medianRelSpread))
    ? Math.max(0.005, Number(chainStats.medianRelSpread))
    : null;
  const curValidQuotes = Number.isFinite(Number(chainStats.validQuotes))
    ? Math.max(0, Number(chainStats.validQuotes))
    : (fitMetrics.quotesUsed || 0);

  // 1) Relative Spread Expansion Factor (biotech-aware: uses THIS ticker's own baseline!)
  let spreadRatio = 1.0;
  let spreadFactor = 1.0;
  if (curRelSpread !== null && baseline && Number.isFinite(baseline.medianRelSpread) && baseline.medianRelSpread > 0) {
    spreadRatio = curRelSpread / Math.max(0.015, baseline.medianRelSpread);
    const excess = Math.max(0, spreadRatio - cfg.spreadToleranceRatio);
    spreadFactor = Math.exp(-cfg.spreadDecayPower * excess * excess);
  }

  // 2) Quote-Pull Factor (detects when MMs pull quotes across the chain)
  let quoteRetention = 1.0;
  let quotePullFactor = 1.0;
  if (baseline && Number.isFinite(baseline.validQuotes) && baseline.validQuotes >= 4) {
    quoteRetention = curValidQuotes / baseline.validQuotes;
    const normRet = clamp(quoteRetention / cfg.quoteRetentionFloor, 0, 1);
    quotePullFactor = Math.pow(normRet, cfg.quotePullExponent);
  }

  // 3) Fit Quality Factor (channel accuracy — does NOT penalize wide biotechs that fit inside channel)
  const insidePct = Number.isFinite(Number(fitMetrics.insideChannelPct))
    ? clamp(Number(fitMetrics.insideChannelPct) / 100, 0, 1)
    : 1.0;
  const outRmse = Number.isFinite(Number(fitMetrics.outsideRmseVolPts))
    ? Math.max(0, Number(fitMetrics.outsideRmseVolPts))
    : 0;
  const fitQualityFactor = clamp(
    (0.35 + 0.65 * insidePct) * Math.exp(-0.18 * outRmse),
    0.10,
    1.0
  );

  // Combined book health in [0, 1]
  const bookHealth = spreadFactor * quotePullFactor;
  const health = bookHealth * fitQualityFactor;

  if (bookHealth < cfg.freezeThreshold) {
    const freezeReason = spreadFactor <= quotePullFactor ? 'SPREAD_BLOWOUT' : 'QUOTES_PULLED';
    return {
      alphaLevel: 0,
      alphaShape: 0,
      health: Number(health.toFixed(4)),
      spreadFactor: Number(spreadFactor.toFixed(4)),
      quotePullFactor: Number(quotePullFactor.toFixed(4)),
      fitQualityFactor: Number(fitQualityFactor.toFixed(4)),
      spreadRatio: Number(spreadRatio.toFixed(3)),
      quoteRetention: Number(quoteRetention.toFixed(3)),
      isFrozen: true,
      freezeReason
    };
  }

  // Time-normalized base alpha so irregular REST intervals & fast OPRA ticks behave consistently
  const safeDt = Math.max(cfg.minDtSec, Number(dtSec) || cfg.refIntervalSec);
  const timeMult = clamp(safeDt / Math.max(0.5, cfg.refIntervalSec), 0.10, cfg.maxTimeMult);
  const timeAlphaLevel = 1 - Math.pow(1 - cfg.baseAlphaLevel, timeMult);
  const timeAlphaShape = 1 - Math.pow(1 - cfg.baseAlphaShape, timeMult);

  const alphaLevel = clamp(timeAlphaLevel * health, 0, 0.85);
  const alphaShape = clamp(timeAlphaShape * health, 0, 0.50);

  return {
    alphaLevel: Number(alphaLevel.toFixed(4)),
    alphaShape: Number(alphaShape.toFixed(4)),
    health: Number(health.toFixed(4)),
    spreadFactor: Number(spreadFactor.toFixed(4)),
    quotePullFactor: Number(quotePullFactor.toFixed(4)),
    fitQualityFactor: Number(fitQualityFactor.toFixed(4)),
    spreadRatio: Number(spreadRatio.toFixed(3)),
    quoteRetention: Number(quoteRetention.toFixed(3)),
    isFrozen: false,
    freezeReason: null
  };
}

/**
 * Blend two canonical 5-parameter SVI surfaces with separate level (ATM variance w0)
 * and shape (b, rho, m, s) speeds, guaranteeing exact ATM variance interpolation
 * and verifying static no-arbitrage.
 */
export function blendSviSurfaces({
  prevParams,
  newParams,
  alphaLevel,
  alphaShape,
  forward,
  tEff,
  tCal = tEff,
  r = 0
}) {
  const prevW0 = evalTotalVariance(prevParams, 0, tEff).w;
  const newW0 = evalTotalVariance(newParams, 0, tEff).w;
  const targetW0 = Math.max(MIN_W, (1 - alphaLevel) * prevW0 + alphaLevel * newW0);

  const b = (1 - alphaShape) * prevParams.b + alphaShape * newParams.b;
  const rho = clamp((1 - alphaShape) * prevParams.rho + alphaShape * newParams.rho, -0.985, 0.985);
  const m = (1 - alphaShape) * prevParams.m + alphaShape * newParams.m;
  const s = Math.max(0.015, (1 - alphaShape) * prevParams.s + alphaShape * newParams.s);

  // Solve for wMin such that blended surface hits exact targetW0 at k = 0
  const sqrt0 = Math.sqrt(m * m + s * s);
  const sqrtOneMinusRho2 = Math.sqrt(Math.max(1e-8, 1 - rho * rho));
  const a = targetW0 - b * (-rho * m + sqrt0);
  const wMin = Math.max(MIN_W, a + b * s * sqrtOneMinusRho2);

  let blended = sanitizeRawSviParams({ wMin, b, rho, m, s });
  let arb = checkStaticArbitrage({ params: blended, forward, tEff, tCal, r });

  // Safety fallback: if convex blend ever grazed a butterfly boundary, damp b gently while preserving targetW0
  let repairs = 0;
  while (!arb.ok && repairs < 8) {
    repairs++;
    const dampB = blended.b * 0.85;
    const dampS = Math.min(1.5, blended.s * 1.12);
    const sq0 = Math.sqrt(blended.m * blended.m + dampS * dampS);
    const sqR = Math.sqrt(Math.max(1e-8, 1 - blended.rho * blended.rho));
    const newA = targetW0 - dampB * (-blended.rho * blended.m + sq0);
    const newWMin = Math.max(MIN_W, newA + dampB * dampS * sqR);
    blended = sanitizeRawSviParams({ wMin: newWMin, b: dampB, rho: blended.rho, m: blended.m, s: dampS });
    arb = checkStaticArbitrage({ params: blended, forward, tEff, tCal, r });
  }

  return { params: blended, arb, repairs };
}

/**
 * Apply the Spot-Vol Backbone (beta) instantaneously on an underlying spot move
 * without re-running curve optimization:
 *   sigma_ATM(S_live) = sigma_ATM(S_ref) + beta * atmSkew * ln(S_live / S_ref)
 *
 * Returns shifted SVI parameters (preserving smile shape) plus skew-adjusted delta shift.
 */
export function applySpotVolBackbone({
  baseParams,
  refSpot,
  liveSpot,
  refForward,
  tEff,
  tCal = tEff,
  r = 0,
  pvDividends = 0,
  beta = DEFAULT_ADAPTIVE_CONFIG.defaultBeta,
  maxShiftVol = DEFAULT_ADAPTIVE_CONFIG.maxBackboneShiftVol
}) {
  const safeT = Math.max(1e-6, Number(tEff) || (30 / 252));
  const sRef = Number(refSpot);
  const sLive = Number(liveSpot);
  const safeBeta = clamp(Number.isFinite(Number(beta)) ? Number(beta) : DEFAULT_ADAPTIVE_CONFIG.defaultBeta, 0, 1.5);

  const refWings = sviToJumpWings(baseParams, safeT);
  if (!Number.isFinite(sRef) || sRef <= 0 || !Number.isFinite(sLive) || sLive <= 0) {
    return {
      params: { ...baseParams },
      wings: refWings,
      liveSpot: sRef || null,
      liveForward: refForward,
      logSpotMove: 0,
      atmVolShift: 0,
      atmVolShiftPts: 0,
      dSigmaDSpot: 0,
      beta: safeBeta
    };
  }

  const logSpotMove = Math.log(sLive / sRef);
  // Instantaneous forward move preserving carry & discrete dividends
  const dfInv = Math.exp(r * Math.max(0, Number(tCal) || safeT));
  const liveForward = Number.isFinite(Number(refForward)) && refForward > 0
    ? Math.max(1e-4, refForward + (sLive - sRef) * dfInv)
    : Math.max(1e-4, (sLive - pvDividends) * dfInv);

  // Backbone ATM vol shift: dSigma = beta * psi_ATM * ln(S_live / S_ref)
  // For negative equity skew (psi_ATM < 0): selloff (logSpotMove < 0) -> dSigma > 0 (vol lifts!)
  const rawShift = safeBeta * refWings.atmSkew * logSpotMove;
  const atmVolShift = clamp(rawShift, -maxShiftVol, maxShiftVol);
  const newAtmVol = clamp(refWings.atmVol + atmVolShift, MIN_VOL, MAX_VOL);
  const newW0 = newAtmVol * newAtmVol * safeT;
  const deltaW = newW0 - refWings.atmVar;

  const shiftedParams = sanitizeRawSviParams({
    wMin: Math.max(MIN_W, baseParams.wMin + deltaW),
    b: baseParams.b,
    rho: baseParams.rho,
    m: baseParams.m,
    s: baseParams.s
  });
  const shiftedWings = sviToJumpWings(shiftedParams, safeT);
  // Local backbone sensitivity d(sigma_ATM)/dS = (beta * atmSkew) / S_live
  // Used for shadow / skew-adjusted delta: Delta_skew = Delta_BS + Vega * dSigmaDSpot
  const dSigmaDSpot = (safeBeta * refWings.atmSkew) / sLive;

  return {
    params: shiftedParams,
    wings: shiftedWings,
    liveSpot: Number(sLive.toFixed(4)),
    liveForward: Number(liveForward.toFixed(4)),
    logSpotMove: Number(logSpotMove.toFixed(6)),
    atmVolShift: Number(atmVolShift.toFixed(6)),
    atmVolShiftPts: Number((atmVolShift * 100).toFixed(3)),
    dSigmaDSpot: Number(dSigmaDSpot.toFixed(6)),
    beta: safeBeta
  };
}

/**
 * Stateful Module 4 tracker for a single (symbol, expiry):
 *   - `ingestSurfaceFit(...)`: runs Adaptive EMA on Module 3 fits, freezing when spreads
 *     blow out or quotes get pulled relative to this ticker's own rolling baseline.
 *   - `onUnderlyingTick(...)`: applies Spot-Vol Backbone (beta) instantaneously on every
 *     stock tick between surface refits.
 *   - `evaluateAtStrike(K)` / `getState()`: exposes the live Base Market Surface for
 *     Modules 5 & 6.
 */
export class AdaptiveSurfaceTracker {
  constructor({
    symbol = '',
    expiry = '',
    beta = DEFAULT_ADAPTIVE_CONFIG.defaultBeta,
    config = {}
  } = {}) {
    this.symbol = String(symbol || '').toUpperCase();
    this.expiry = String(expiry || '');
    this.config = { ...DEFAULT_ADAPTIVE_CONFIG, ...(config || {}) };
    this.beta = clamp(Number.isFinite(Number(beta)) ? Number(beta) : this.config.defaultBeta, 0, 1.5);

    this.initialized = false;
    this.updateCount = 0;
    this.freezeCount = 0;
    this.lastFitAtMs = null;

    // Reference anchor at last accepted EMA update
    this.baseParams = null;
    this.baseWings = null;
    this.refSpot = null;
    this.refForward = null;
    this.tEff = null;
    this.tCal = null;
    this.r = 0;
    this.pvDividends = 0;

    // Live tick-adjusted state (baseParams shifted by Spot-Vol Backbone)
    this.liveSpot = null;
    this.liveForward = null;
    this.liveParams = null;
    this.liveWings = null;
    this.lastBackbone = null;

    // Ticker-specific rolling baseline (biotech-friendly relative health)
    this.baseline = {
      medianRelSpread: null,
      validQuotes: null,
      chainQuality: null,
      samples: 0
    };

    this.lastAdaptiveDiag = null;
  }

  setBeta(beta) {
    this.beta = clamp(Number(beta), 0, 1.5);
    if (this.initialized && this.liveSpot !== null) {
      this.onUnderlyingTick({ liveSpot: this.liveSpot });
    }
  }

  /**
   * Ingest a new Module 3 `fitBaseVolSurface` result + Module 1 `chainStats`.
   */
  ingestSurfaceFit({
    fit,
    chainStats = {},
    spot,
    forward = null,
    tEff = null,
    tCal = null,
    r = 0,
    pvDividends = 0,
    nowMs = Date.now()
  }) {
    const effForward = Number(forward ?? fit?.forward);
    const effTEff = Number(tEff ?? fit?.tEff);
    const effTCal = Number(tCal ?? effTEff);
    const effSpot = Number(spot);

    if (!fit || !fit.ok || !fit.params || !Number.isFinite(effForward) || !Number.isFinite(effTEff)) {
      this.freezeCount++;
      this.lastAdaptiveDiag = {
        alphaLevel: 0,
        alphaShape: 0,
        health: 0,
        isFrozen: true,
        freezeReason: 'INVALID_FIT'
      };
      return this.getState();
    }

    // First valid fit initializes the surface and seeds ticker-specific baseline
    if (!this.initialized) {
      this.baseParams = sanitizeRawSviParams(fit.params);
      this.tEff = effTEff;
      this.tCal = effTCal;
      this.r = Number(r) || 0;
      this.pvDividends = Number(pvDividends) || 0;
      this.refSpot = Number.isFinite(effSpot) && effSpot > 0 ? effSpot : effForward;
      this.refForward = effForward;
      this.baseWings = sviToJumpWings(this.baseParams, this.tEff);

      this.baseline = {
        medianRelSpread: Number.isFinite(Number(chainStats.medianRelSpread))
          ? Math.max(0.01, Number(chainStats.medianRelSpread))
          : 0.05,
        validQuotes: Number.isFinite(Number(chainStats.validQuotes))
          ? Math.max(1, Number(chainStats.validQuotes))
          : (fit.metrics?.quotesUsed || 1),
        chainQuality: Number.isFinite(Number(chainStats.chainQuality))
          ? Number(chainStats.chainQuality)
          : 0.5,
        samples: 1
      };

      this.initialized = true;
      this.updateCount = 1;
      this.lastFitAtMs = nowMs;
      this.lastAdaptiveDiag = {
        alphaLevel: 1.0,
        alphaShape: 1.0,
        health: 1.0,
        spreadFactor: 1.0,
        quotePullFactor: 1.0,
        fitQualityFactor: 1.0,
        spreadRatio: 1.0,
        quoteRetention: 1.0,
        isFrozen: false,
        freezeReason: null
      };

      this.onUnderlyingTick({ liveSpot: this.refSpot, nowMs });
      return this.getState();
    }

    const dtSec = this.lastFitAtMs !== null ? Math.max(0.1, (nowMs - this.lastFitAtMs) / 1000) : this.config.refIntervalSec;
    const diag = computeAdaptiveAlpha({
      chainStats,
      fitMetrics: fit.metrics,
      arbOk: Boolean(fit.arbitrage?.ok),
      baseline: this.baseline,
      dtSec,
      config: this.config
    });
    this.lastAdaptiveDiag = diag;

    if (diag.isFrozen) {
      this.freezeCount++;
      // Keep baseParams frozen! Still refresh live spot backbone if spot arrived.
      if (Number.isFinite(effSpot) && effSpot > 0) {
        this.onUnderlyingTick({ liveSpot: effSpot, nowMs });
      }
      return this.getState();
    }

    // Re-center previous surface to current spot via backbone BEFORE blending so EMA
    // doesn't lag behind an underlying move that happened between snapshots!
    let priorForBlend = this.baseParams;
    if (Number.isFinite(effSpot) && effSpot > 0 && this.refSpot > 0 && Math.abs(effSpot - this.refSpot) > 1e-6) {
      const shiftedPrior = applySpotVolBackbone({
        baseParams: this.baseParams,
        refSpot: this.refSpot,
        liveSpot: effSpot,
        refForward: this.refForward,
        tEff: effTEff,
        tCal: effTCal,
        r: Number(r) || this.r,
        pvDividends: Number(pvDividends) || this.pvDividends,
        beta: this.beta,
        maxShiftVol: this.config.maxBackboneShiftVol
      });
      priorForBlend = shiftedPrior.params;
    }

    const { params: blended } = blendSviSurfaces({
      prevParams: priorForBlend,
      newParams: sanitizeRawSviParams(fit.params),
      alphaLevel: diag.alphaLevel,
      alphaShape: diag.alphaShape,
      forward: effForward,
      tEff: effTEff,
      tCal: effTCal,
      r: Number(r) || this.r
    });

    this.baseParams = blended;
    this.tEff = effTEff;
    this.tCal = effTCal;
    this.r = Number(r) || this.r;
    this.pvDividends = Number(pvDividends) || this.pvDividends;
    this.refSpot = Number.isFinite(effSpot) && effSpot > 0 ? effSpot : this.refSpot;
    this.refForward = effForward;
    this.baseWings = sviToJumpWings(this.baseParams, this.tEff);
    this.updateCount++;
    this.lastFitAtMs = nowMs;

    // Update ticker-specific rolling baseline ONLY on healthy non-frozen updates
    if (diag.health >= 0.45) {
      const ba = this.baseline.samples < 5 ? 0.25 : this.config.baselineAlpha;
      if (Number.isFinite(Number(chainStats.medianRelSpread)) && Number(chainStats.medianRelSpread) > 0) {
        this.baseline.medianRelSpread = (1 - ba) * this.baseline.medianRelSpread + ba * Number(chainStats.medianRelSpread);
      }
      if (Number.isFinite(Number(chainStats.validQuotes)) && Number(chainStats.validQuotes) > 0) {
        this.baseline.validQuotes = (1 - ba) * this.baseline.validQuotes + ba * Number(chainStats.validQuotes);
      }
      if (Number.isFinite(Number(chainStats.chainQuality))) {
        this.baseline.chainQuality = (1 - ba) * this.baseline.chainQuality + ba * Number(chainStats.chainQuality);
      }
      this.baseline.samples++;
    }

    this.onUnderlyingTick({ liveSpot: this.refSpot, nowMs });
    return this.getState();
  }

  /**
   * Instantaneous underlying tick update (< 0.01 ms) via Spot-Vol Backbone (beta).
   */
  onUnderlyingTick({ liveSpot, nowMs = Date.now() }) {
    if (!this.initialized || !this.baseParams) return null;
    const S = Number(liveSpot);
    if (!Number.isFinite(S) || S <= 0) return this.getState();

    const bb = applySpotVolBackbone({
      baseParams: this.baseParams,
      refSpot: this.refSpot,
      liveSpot: S,
      refForward: this.refForward,
      tEff: this.tEff,
      tCal: this.tCal,
      r: this.r,
      pvDividends: this.pvDividends,
      beta: this.beta,
      maxShiftVol: this.config.maxBackboneShiftVol
    });

    this.liveSpot = bb.liveSpot;
    this.liveForward = bb.liveForward;
    this.liveParams = bb.params;
    this.liveWings = bb.wings;
    this.lastBackbone = { ...bb, tsMs: nowMs };
    return this.getState();
  }

  /**
   * Evaluate the live (backbone-adjusted) Base Market Surface at strike K.
   */
  evaluateAtStrike(K) {
    if (!this.initialized || !this.liveParams || !this.liveForward) return null;
    const k = Math.log(Math.max(1e-6, Number(K)) / Math.max(1e-6, this.liveForward));
    return evalTotalVariance(this.liveParams, k, this.tEff);
  }

  getState() {
    return {
      symbol: this.symbol,
      expiry: this.expiry,
      initialized: this.initialized,
      updateCount: this.updateCount,
      freezeCount: this.freezeCount,
      beta: this.beta,
      refSpot: this.refSpot,
      refForward: this.refForward,
      liveSpot: this.liveSpot,
      liveForward: this.liveForward,
      tEff: this.tEff,
      tCal: this.tCal,
      baseParams: this.baseParams,
      baseWings: this.baseWings,
      liveParams: this.liveParams,
      liveWings: this.liveWings,
      backbone: this.lastBackbone,
      adaptive: this.lastAdaptiveDiag,
      baseline: {
        medianRelSpread: this.baseline.medianRelSpread !== null ? Number(this.baseline.medianRelSpread.toFixed(4)) : null,
        validQuotes: this.baseline.validQuotes !== null ? Number(this.baseline.validQuotes.toFixed(1)) : null,
        samples: this.baseline.samples
      }
    };
  }
}
