import { bsPriceAndGreeks, impliedVolatility } from './pricing.js';
import { classifyOpraTrade } from './marketDataNorm.js';
import { computeAmericanEep } from './impliedForward.js';

// ============================================================================
// MODULE 5: Trade-Scoring & Auto-Fade Overlay
// ============================================================================
// Strictly separate from the Base Volatility Surface (Modules 3 & 4):
//   - Stored purely as an additive, exponentially decaying vol-point overlay
//     dSigma_flow(k, t) layered ON TOP of the Base Surface — never mutating
//     the Base Surface EMA parameters.
//   - Consumes Module 1's OPRA trade classifier (`classifyOpraTrade`) to reject
//     MLCT spreads, floor crosses, late/out-of-sequence, and cancelled prints.
//   - Strips American EEP to convert trade prices into clean European vol-point
//     residuals (sigma_trade - sigma_base), applies aggressor & toxicity weights,
//     and enforces a minimum dollar-vega notional threshold backed by a 5-second
//     rolling accumulator to catch clustered/swept small prints.
//   - Maps faded vol shifts smoothly between ATM vol vs. Put/Call Skew/Wing
//     based on trade |Delta| with zero opposite-wing bleed, decaying via
//     exp(-dt / tau).
// ============================================================================

const MIN_VOL = 0.02;
const MAX_VOL = 5.0;

export const DEFAULT_TRADE_FADE_CONFIG = Object.freeze({
  windowMs: 5000,               // 5-second rolling accumulator for clustered prints
  minVegaNotional: 250,         // Minimum dollar-vega per 1 vol pt to trigger a fade
  fullVegaNotional: 2500,       // Dollar-vega for full size multiplier (1.0)
  fadeGain: 0.45,               // Max fraction of vol residual absorbed by a full-size toxic sweep
  tauAtmSec: 45,                // Exponential decay time constant (sec) for ATM vol shift
  tauWingSec: 75,               // Exponential decay time constant (sec) for Put/Call wing shifts
  wingScaleK: 0.12,             // Spatial scale for smooth tanh(|k| / wingScaleK) wing profile
  atmDeltaCenter: 0.50,         // Peak ATM delta
  atmDeltaSigma: 0.18,          // Bell width for ATM vs Wing delta mapping
  maxResidualVol: 0.25,         // Cap single-print residual at +/- 25 vol pts
  maxAtmShiftVol: 0.12,         // Hard cap +/- 12 vol pts on total ATM fade
  maxWingShiftVol: 0.18,        // Hard cap +/- 18 vol pts on total Put/Call wing fade
  minActiveShiftVol: 0.0001,    // Prune decayed dust below 0.01 vol pts
  contractMultiplier: 100
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Compute smooth delta-based allocation between parallel ATM vol shift vs.
 * one-sided Put/Call Wing shift:
 *   - 50D ATM -> ~100% ATM, 0% Wing
 *   - 25D OTM -> ~38% ATM, 62% Wing
 *   - 10D OTM -> ~8% ATM, 92% Wing
 */
export function computeDeltaMappingWeights(absDelta, config = DEFAULT_TRADE_FADE_CONFIG) {
  const cfg = { ...DEFAULT_TRADE_FADE_CONFIG, ...(config || {}) };
  const d = clamp(Number(absDelta) || 0.5, 0.01, 0.99);
  const z = (d - cfg.atmDeltaCenter) / Math.max(0.05, cfg.atmDeltaSigma);
  const wAtm = clamp(Math.exp(-0.5 * z * z), 0.02, 1.0);
  const wWing = clamp(1.0 - wAtm, 0.0, 0.98);
  return { wAtm, wWing };
}

/**
 * Assign a trade to one of three 5-second rolling accumulator buckets.
 */
export function resolveTradeBucket(absDelta, k, isCall) {
  if (absDelta >= 0.35 && absDelta <= 0.65) return 'ATM';
  if (k < 0) return 'PUT_WING';
  if (k > 0) return 'CALL_WING';
  return isCall ? 'CALL_WING' : 'PUT_WING';
}

/**
 * Score a single option print against the Base Surface:
 *   1. Classify OPRA conditions (drop MLCT, floor crosses, late, cancelled)
 *   2. Strip American EEP & invert European-equivalent vol residual
 *   3. Compute dollar-vega notional, aggressor toxicity, and delta mapping
 */
export function scoreOptionTrade({
  trade = {},
  baseVolAtStrike,
  spot,
  forward,
  strike,
  isCall = true,
  tEff,
  tCal = tEff,
  r = 0,
  b = r,
  dividends = [],
  config = DEFAULT_TRADE_FADE_CONFIG
}) {
  const cfg = { ...DEFAULT_TRADE_FADE_CONFIG, ...(config || {}) };
  const opra = classifyOpraTrade(trade);

  const price = Number(trade.price ?? trade.last ?? trade.tradePrice);
  const size = Number(trade.size ?? trade.contracts ?? trade.volume ?? 0);
  const K = Number(strike ?? trade.strike);
  const F = Number(forward);
  const S = Number(spot) || F;
  const baseVol = Number(baseVolAtStrike);

  if (!opra.isLitSingleLeg || opra.toxicityWeight <= 0) {
    return {
      eligible: false,
      rejectReason: `opra_${String(opra.category || 'filtered').toLowerCase()}`,
      opra
    };
  }
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(size) || size <= 0) {
    return { eligible: false, rejectReason: 'invalid_price_or_size', opra };
  }
  if (!Number.isFinite(K) || K <= 0 || !Number.isFinite(F) || F <= 0 || !Number.isFinite(baseVol) || baseVol <= 0) {
    return { eligible: false, rejectReason: 'invalid_surface_inputs', opra };
  }

  const safeTEff = Math.max(1e-6, Number(tEff) || (30 / 252));
  const safeTCal = Math.max(0, Number(tCal) || safeTEff);

  // Strip American EEP at baseVol so trade IV is directly comparable to Module 2-4 European Base Surface
  const eepRes = computeAmericanEep({
    spot: S,
    strike: K,
    tEff: safeTEff,
    tCal: safeTCal,
    r,
    b,
    sigma: baseVol,
    isCall,
    dividends
  });
  const eep = eepRes.eep || 0;
  const tradeEurPrice = Math.max(1e-4, price - eep);

  const tradeEurIv = impliedVolatility({
    price: tradeEurPrice,
    spot: S,
    forward: F,
    strike: K,
    tEff: safeTEff,
    tCal: safeTCal,
    r,
    b: r,
    isCall,
    american: false
  });

  if (tradeEurIv === null || !Number.isFinite(tradeEurIv) || tradeEurIv < MIN_VOL || tradeEurIv > MAX_VOL) {
    return { eligible: false, rejectReason: 'iv_inversion_failed', opra, eep };
  }

  const rawResidualVol = tradeEurIv - baseVol;
  const residualVol = clamp(rawResidualVol, -cfg.maxResidualVol, cfg.maxResidualVol);

  // Evaluate Black-76 greeks at baseVol:
  // bs.vega is dPrice/dSigma per share = exact dollar vega per 1 vol pt per 100-share contract
  const bs = bsPriceAndGreeks({
    forward: F,
    strike: K,
    tEff: safeTEff,
    tCal: safeTCal,
    r,
    sigma: baseVol,
    isCall
  });
  const absDelta = Math.abs(bs.delta || 0);
  const vegaPerContract = Math.max(0, Number(bs.vega) || 0) * (cfg.contractMultiplier / 100);
  const vegaNotional = size * vegaPerContract;

  // Directional consistency check between aggressor side and vol residual sign:
  // Never flip the true sign of (tradeIv - baseVol), just damp toxicity if contradictory
  let toxicity = opra.toxicityWeight;
  const aggrDir = (opra.aggressorSide === 'ASK' || opra.aggressorSide === 'ABOVE_ASK')
    ? 1
    : ((opra.aggressorSide === 'BID' || opra.aggressorSide === 'BELOW_BID') ? -1 : 0);

  if (aggrDir !== 0 && residualVol !== 0 && Math.sign(residualVol) !== aggrDir) {
    toxicity *= 0.5;
  }

  const k = Math.log(K / F);
  const bucket = resolveTradeBucket(absDelta, k, isCall);
  const { wAtm, wWing } = computeDeltaMappingWeights(absDelta, cfg);

  return {
    eligible: true,
    rejectReason: null,
    opra,
    strike: K,
    side: isCall ? 'C' : 'P',
    k: Number(k.toFixed(5)),
    bucket,
    price,
    size,
    eep: Number(eep.toFixed(4)),
    baseVol: Number(baseVol.toFixed(6)),
    tradeEurIv: Number(tradeEurIv.toFixed(6)),
    residualVol: Number(residualVol.toFixed(6)),
    residualVolPts: Number((residualVol * 100).toFixed(3)),
    delta: Number((bs.delta || 0).toFixed(4)),
    absDelta: Number(absDelta.toFixed(4)),
    vegaPerContract: Number(vegaPerContract.toFixed(3)),
    vegaNotional: Number(vegaNotional.toFixed(2)),
    toxicity: Number(toxicity.toFixed(4)),
    wAtm: Number(wAtm.toFixed(4)),
    wWing: Number(wWing.toFixed(4))
  };
}

/**
 * Stateful, strictly separate Trade-Scoring & Auto-Fade Overlay per (symbol, expiry).
 * Maintains:
 *   - Decaying additive vol shifts: { atmShiftVol, putWingShiftVol, callWingShiftVol }
 *   - 5-second rolling vega-notional accumulators per bucket (ATM, PUT_WING, CALL_WING)
 */
export class TradeFadeOverlay {
  constructor({ symbol = '', expiry = '', config = {} } = {}) {
    this.symbol = String(symbol || '').toUpperCase();
    this.expiry = String(expiry || '');
    this.config = { ...DEFAULT_TRADE_FADE_CONFIG, ...(config || {}) };

    // Additive decaying vol-point state (decimal vol; 0.01 = 1.0 vol pt)
    this.atmShiftVol = 0;
    this.putWingShiftVol = 0;
    this.callWingShiftVol = 0;
    this.lastDecayMs = null;

    // 5-second rolling cluster accumulators by bucket
    this.accumulators = {
      ATM: [],
      PUT_WING: [],
      CALL_WING: []
    };

    // Telemetry counters
    this.totalPrintsSeen = 0;
    this.eligiblePrints = 0;
    this.filteredPrints = 0;
    this.fadesTriggered = 0;
    this.lastFadeAtMs = null;
    this.recentFades = [];
  }

  /**
   * Apply continuous exponential decay exp(-dt / tau) up to nowMs.
   */
  decay(nowMs = Date.now()) {
    const t = Number(nowMs);
    if (!Number.isFinite(t)) return;
    if (this.lastDecayMs === null) {
      this.lastDecayMs = t;
      return;
    }
    const dtSec = Math.max(0, (t - this.lastDecayMs) / 1000);
    if (dtSec <= 0) return;

    const atmFactor = Math.exp(-dtSec / Math.max(1, this.config.tauAtmSec));
    const wingFactor = Math.exp(-dtSec / Math.max(1, this.config.tauWingSec));

    this.atmShiftVol *= atmFactor;
    this.putWingShiftVol *= wingFactor;
    this.callWingShiftVol *= wingFactor;

    if (Math.abs(this.atmShiftVol) < this.config.minActiveShiftVol) this.atmShiftVol = 0;
    if (Math.abs(this.putWingShiftVol) < this.config.minActiveShiftVol) this.putWingShiftVol = 0;
    if (Math.abs(this.callWingShiftVol) < this.config.minActiveShiftVol) this.callWingShiftVol = 0;

    this.lastDecayMs = t;
  }

  /**
   * Prune prints older than `windowMs` (default 5s) from a bucket accumulator.
   */
  _pruneBucket(bucket, nowMs) {
    const cutoff = nowMs - this.config.windowMs;
    const arr = this.accumulators[bucket];
    if (!arr || arr.length === 0) return;
    let firstKeep = 0;
    while (firstKeep < arr.length && arr[firstKeep].tsMs < cutoff) firstKeep++;
    if (firstKeep > 0) arr.splice(0, firstKeep);
  }

  /**
   * Ingest a live option print, score it, accumulate in the 5-second rolling vega
   * window, and trigger a delta-mapped fade once minimum vega notional is crossed.
   */
  ingestTrade({
    trade = {},
    baseVolAtStrike,
    spot,
    forward,
    strike,
    isCall = true,
    tEff,
    tCal = tEff,
    r = 0,
    b = r,
    dividends = [],
    nowMs = Date.now()
  }) {
    this.totalPrintsSeen++;
    this.decay(nowMs);

    // Measure incremental residual against current (Base + active decayed Fade) vol so
    // sequential prints at the same IV converge toward the print level rather than overshooting.
    const K = Number(strike ?? trade.strike);
    const F = Number(forward);
    const curShift = (Number.isFinite(K) && K > 0 && Number.isFinite(F) && F > 0)
      ? this.getVolShiftAtK(Math.log(K / F), nowMs).shiftVol
      : 0;
    const effectiveRefVol = clamp((Number(baseVolAtStrike) || 0) + curShift, MIN_VOL, MAX_VOL);

    const scored = scoreOptionTrade({
      trade,
      baseVolAtStrike: effectiveRefVol,
      spot,
      forward,
      strike,
      isCall,
      tEff,
      tCal,
      r,
      b,
      dividends,
      config: this.config
    });

    if (!scored.eligible) {
      this.filteredPrints++;
      return {
        action: 'FILTERED',
        reason: scored.rejectReason,
        scored,
        state: this.getState(nowMs)
      };
    }

    this.eligiblePrints++;
    const bucket = scored.bucket;
    this._pruneBucket(bucket, nowMs);

    const sign = Math.sign(scored.residualVol);
    const entry = {
      tsMs: nowMs,
      signedVega: sign * scored.vegaNotional,
      absVega: scored.vegaNotional,
      residualVol: scored.residualVol,
      toxicity: scored.toxicity,
      absDelta: scored.absDelta,
      k: scored.k,
      wAtm: scored.wAtm,
      wWing: scored.wWing,
      strike: scored.strike,
      side: scored.side
    };
    this.accumulators[bucket].push(entry);

    // Evaluate net directional dollar-vega across the 5-second rolling cluster
    const arr = this.accumulators[bucket];
    let netSignedVega = 0;
    let grossVega = 0;
    for (const item of arr) {
      netSignedVega += item.signedVega;
      grossVega += item.absVega;
    }
    const netAbsVega = Math.abs(netSignedVega);

    if (netAbsVega < this.config.minVegaNotional) {
      return {
        action: 'ACCUMULATED',
        bucket,
        clusterPrints: arr.length,
        netVegaNotional: Number(netAbsVega.toFixed(2)),
        minVegaNotional: this.config.minVegaNotional,
        scored,
        state: this.getState(nowMs)
      };
    }

    // Threshold crossed! Aggregate vega-weighted cluster metrics & consume the cluster
    const netDir = Math.sign(netSignedVega);
    let alignedVegaSum = 0;
    let resNum = 0;
    let toxNum = 0;
    let wAtmNum = 0;
    let wWingNum = 0;
    let kNum = 0;

    for (const item of arr) {
      if (Math.sign(item.residualVol) !== netDir) continue;
      alignedVegaSum += item.absVega;
      resNum += item.absVega * item.residualVol;
      toxNum += item.absVega * item.toxicity;
      wAtmNum += item.absVega * item.wAtm;
      wWingNum += item.absVega * item.wWing;
      kNum += item.absVega * item.k;
    }

    const denom = Math.max(1e-6, alignedVegaSum);
    const avgResidualVol = resNum / denom;
    const avgToxicity = toxNum / denom;
    const avgWAtm = wAtmNum / denom;
    const avgWWing = wWingNum / denom;
    const avgK = kNum / denom;
    const clusterPrints = arr.length;

    // Clear consumed cluster entries so prints are never double-counted
    this.accumulators[bucket] = [];

    // Compute fade step scaled smoothly by sqrt(netAbsVega / fullVegaNotional)
    const sizeMult = clamp(Math.sqrt(netAbsVega / Math.max(1, this.config.fullVegaNotional)), 0.15, 1.0);
    const totalStepVol = this.config.fadeGain * avgToxicity * sizeMult * avgResidualVol;

    const dAtm = avgWAtm * totalStepVol;
    let dPutWing = 0;
    let dCallWing = 0;
    if (bucket === 'PUT_WING' || (bucket === 'ATM' && avgK < -0.01)) {
      dPutWing = avgWWing * totalStepVol;
    } else if (bucket === 'CALL_WING' || (bucket === 'ATM' && avgK > 0.01)) {
      dCallWing = avgWWing * totalStepVol;
    }

    this.atmShiftVol = clamp(this.atmShiftVol + dAtm, -this.config.maxAtmShiftVol, this.config.maxAtmShiftVol);
    this.putWingShiftVol = clamp(this.putWingShiftVol + dPutWing, -this.config.maxWingShiftVol, this.config.maxWingShiftVol);
    this.callWingShiftVol = clamp(this.callWingShiftVol + dCallWing, -this.config.maxWingShiftVol, this.config.maxWingShiftVol);

    this.fadesTriggered++;
    this.lastFadeAtMs = nowMs;

    const fadeEvent = {
      tsMs: nowMs,
      bucket,
      clusterPrints,
      netVegaNotional: Number(netAbsVega.toFixed(2)),
      grossVegaNotional: Number(grossVega.toFixed(2)),
      avgResidualVolPts: Number((avgResidualVol * 100).toFixed(2)),
      avgToxicity: Number(avgToxicity.toFixed(3)),
      sizeMult: Number(sizeMult.toFixed(3)),
      dAtmPts: Number((dAtm * 100).toFixed(3)),
      dPutWingPts: Number((dPutWing * 100).toFixed(3)),
      dCallWingPts: Number((dCallWing * 100).toFixed(3))
    };
    this.recentFades.push(fadeEvent);
    if (this.recentFades.length > 20) this.recentFades.shift();

    return {
      action: 'FADED',
      fadeEvent,
      scored,
      state: this.getState(nowMs)
    };
  }

  /**
   * Evaluate the additive decaying vol shift dSigma_flow(k, t) at log-moneyness k.
   * Uses smooth bounded tanh wings with exact 0 opposite-wing bleed.
   */
  getVolShiftAtK(k, nowMs = Date.now()) {
    this.decay(nowMs);
    const scale = Math.max(0.02, this.config.wingScaleK);
    const uPut = k < 0 ? Math.tanh(-k / scale) : 0;
    const uCall = k > 0 ? Math.tanh(k / scale) : 0;
    const shiftVol = this.atmShiftVol + this.putWingShiftVol * uPut + this.callWingShiftVol * uCall;

    return {
      k: Number(k.toFixed(5)),
      shiftVol: Number(shiftVol.toFixed(6)),
      shiftVolPts: Number((shiftVol * 100).toFixed(3)),
      atmShiftVol: Number(this.atmShiftVol.toFixed(6)),
      putWingShiftVol: Number(this.putWingShiftVol.toFixed(6)),
      callWingShiftVol: Number(this.callWingShiftVol.toFixed(6))
    };
  }

  /**
   * Combine Base Surface vol at strike K with the additive Trade-Fade Overlay
   * to produce Flow-Adjusted Implied Vol without modifying the Base Surface.
   */
  getFlowVolAtStrike({ strike, forward, baseVol, nowMs = Date.now() }) {
    const k = Math.log(Math.max(1e-6, Number(strike)) / Math.max(1e-6, Number(forward)));
    const sh = this.getVolShiftAtK(k, nowMs);
    const flowVol = clamp(Number(baseVol) + sh.shiftVol, MIN_VOL, MAX_VOL);
    return {
      strike: Number(strike),
      k: sh.k,
      baseVol: Number(Number(baseVol).toFixed(6)),
      shiftVol: sh.shiftVol,
      shiftVolPts: sh.shiftVolPts,
      flowVol: Number(flowVol.toFixed(6)),
      flowVolPct: Number((flowVol * 100).toFixed(2))
    };
  }

  reset() {
    this.atmShiftVol = 0;
    this.putWingShiftVol = 0;
    this.callWingShiftVol = 0;
    this.lastDecayMs = null;
    this.accumulators = { ATM: [], PUT_WING: [], CALL_WING: [] };
    this.recentFades = [];
  }

  getState(nowMs = Date.now()) {
    this.decay(nowMs);
    const isActive = (
      Math.abs(this.atmShiftVol) >= this.config.minActiveShiftVol ||
      Math.abs(this.putWingShiftVol) >= this.config.minActiveShiftVol ||
      Math.abs(this.callWingShiftVol) >= this.config.minActiveShiftVol
    );
    return {
      symbol: this.symbol,
      expiry: this.expiry,
      isActive,
      atmShiftVol: Number(this.atmShiftVol.toFixed(6)),
      atmShiftPts: Number((this.atmShiftVol * 100).toFixed(3)),
      putWingShiftVol: Number(this.putWingShiftVol.toFixed(6)),
      putWingShiftPts: Number((this.putWingShiftVol * 100).toFixed(3)),
      callWingShiftVol: Number(this.callWingShiftVol.toFixed(6)),
      callWingShiftPts: Number((this.callWingShiftVol * 100).toFixed(3)),
      tauAtmSec: this.config.tauAtmSec,
      tauWingSec: this.config.tauWingSec,
      totalPrintsSeen: this.totalPrintsSeen,
      eligiblePrints: this.eligiblePrints,
      filteredPrints: this.filteredPrints,
      fadesTriggered: this.fadesTriggered,
      lastFadeAtMs: this.lastFadeAtMs,
      pendingBuckets: {
        ATM: this.accumulators.ATM.length,
        PUT_WING: this.accumulators.PUT_WING.length,
        CALL_WING: this.accumulators.CALL_WING.length
      },
      recentFades: this.recentFades.slice(-5)
    };
  }
}
