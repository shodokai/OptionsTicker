import { bsPriceAndGreeks, priceAmericanOption, DEFAULT_RATE_CURVE } from './pricing.js';
import { normalizeUnderlyingAnchor, normalizeOptionChainQuotes } from './marketDataNorm.js';
import { runImpliedForwardAndExerciseEngine } from './impliedForward.js';
import { fitBaseVolSurface } from './baseVolSurface.js';
import { AdaptiveSurfaceTracker } from './adaptiveSurface.js';
import { TradeFadeOverlay } from './tradeFadeOverlay.js';

// ============================================================================
// MODULE 6 (Part A): 4-Number Theo Output Stack & Unified Pricing Orchestrator
// ============================================================================
// Produces four distinct, transparent institutional numbers per option contract:
//   1. Market Theo        : Pure quote-surface fair value (Modules 1-4)
//   2. Flow-Adjusted Theo : Market Theo + decaying Trade-Fade Overlay (Module 5)
//   3. Reservation Value  : Flow-Adjusted Theo shifted by inventory risk skew,
//                           manual AbsA lean, and biotech short-tail reserve
//   4. Execution Cost     : Estimated underlying delta-hedge slippage (half-spread
//                           + square-root market impact from Module 1 NBBO)
//
// Also exports `InstitutionalPricingEngine` chaining Modules 1 -> 2 -> 3 -> 4 -> 5 -> 6
// in a single vendor-agnostic orchestrator ready for live quoting or replay.
// ============================================================================

export const DEFAULT_THEO_STACK_CONFIG = Object.freeze({
  // Inventory risk skew coefficients (dollars of theo shift per unit of risk)
  vegaSkewPerDollar: 0.00015,     // -$0.015 shift on a $10-vega option per +$1000 long net vega
  deltaSkewPerShare: 0.00002,     // -$0.01 shift on a 50D option per +1000 long unhedged shares
  maxInventorySkewDollar: 0.50,   // Safety cap on automated inventory lean
  // Biotech / low-delta short-tail reserve (applied to reservationAsk only so Theo stays honest!)
  shortTailDeltaCutoff: 0.12,     // Apply short-tail ask reserve when |Delta| <= 12D
  shortTailMinAskReserve: 0.00,   // Set e.g. 0.05-0.10 on biotech names to prevent nickel wing sales
  // Underlying delta-hedge execution cost model
  hedgeImpactCoeff: 0.35,         // Square-root impact coefficient in half-spreads
  defaultTopOfBookShares: 200,    // Fallback depth if vendor omits NBBO sizes
  hedgeFeePerShare: 0.003,        // Exchange/clearing fee per hedged share (~$0.003)
  defaultHedgeContracts: 10,      // Reference trade size (contracts) for hedge slippage estimate
  useShadowDeltaForHedge: true    // Use backbone skew-adjusted delta when hedging
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function roundCent(v) {
  return Math.round(Number(v) * 100) / 100;
}

/**
 * Estimate underlying delta-hedge execution cost per option share ($/share).
 * Uses Module 1's underlying anchor NBBO spread & depth:
 *   costPerShare = |delta| * (halfSpread + impactCoeff * halfSpread * sqrt(hedgeShares / depth) + fee)
 */
export function computeExecutionCost({
  absDelta,
  underlyingAnchor = {},
  contracts = DEFAULT_THEO_STACK_CONFIG.defaultHedgeContracts,
  config = DEFAULT_THEO_STACK_CONFIG
}) {
  const cfg = { ...DEFAULT_THEO_STACK_CONFIG, ...(config || {}) };
  const d = clamp(Math.abs(Number(absDelta) || 0), 0, 1);
  if (d <= 1e-6) {
    return {
      executionCost: 0,
      halfSpread: 0,
      impactPerShare: 0,
      hedgeShares: 0
    };
  }

  const ulSpread = Number.isFinite(Number(underlyingAnchor?.spread)) && Number(underlyingAnchor.spread) >= 0
    ? Number(underlyingAnchor.spread)
    : (Number.isFinite(Number(underlyingAnchor?.price)) ? Math.max(0.01, Number(underlyingAnchor.price) * 0.0004) : 0.02);

  const halfSpread = 0.5 * ulSpread;
  const bidSz = Number(underlyingAnchor?.bidSize);
  const askSz = Number(underlyingAnchor?.askSize);
  const topDepthShares = (Number.isFinite(bidSz) && bidSz > 0 && Number.isFinite(askSz) && askSz > 0)
    ? Math.max(100, 0.5 * (bidSz + askSz))
    : cfg.defaultTopOfBookShares;

  const hedgeShares = Math.max(1, d * Math.max(1, Number(contracts) || 1) * 100);
  const impactPerShare = cfg.hedgeImpactCoeff * halfSpread * Math.sqrt(hedgeShares / topDepthShares);
  const totalUlSlippagePerShare = halfSpread + impactPerShare + cfg.hedgeFeePerShare;
  const executionCost = d * totalUlSlippagePerShare;

  return {
    executionCost: Number(executionCost.toFixed(4)),
    executionCostCent: roundCent(executionCost),
    halfSpread: Number(halfSpread.toFixed(4)),
    impactPerShare: Number(impactPerShare.toFixed(4)),
    hedgeShares: Math.round(hedgeShares)
  };
}

/**
 * Compute all 4 institutional numbers for a single option contract:
 *   1. marketTheo
 *   2. flowAdjustedTheo
 *   3. reservationValue (+ asymmetric reservationBid / reservationAsk)
 *   4. executionCost (+ netBuyEdge / netSellEdge against live option BBO)
 */
export function computeContractTheoStack({
  strike,
  isCall = true,
  spot,
  forward,
  tEff,
  tCal = tEff,
  r = 0,
  b = r,
  dividends = [],
  baseVol,
  flowVol = null,
  dSigmaDSpot = 0,
  underlyingAnchor = {},
  optionQuote = null,
  inventory = {},
  manualLean = 0,
  contracts = DEFAULT_THEO_STACK_CONFIG.defaultHedgeContracts,
  config = DEFAULT_THEO_STACK_CONFIG
}) {
  const cfg = { ...DEFAULT_THEO_STACK_CONFIG, ...(config || {}) };
  const K = Number(strike);
  const S = Number(spot);
  const F = Number(forward) || S;
  const safeBaseVol = clamp(Number(baseVol) || 0.30, 0.02, 5.0);
  const safeFlowVol = clamp(Number.isFinite(Number(flowVol)) ? Number(flowVol) : safeBaseVol, 0.02, 5.0);

  // 1) Market Theo (strictly Base Surface, Modules 1-4)
  const marketTheoRaw = priceAmericanOption({
    spot: S,
    strike: K,
    tEff,
    tCal,
    r,
    b,
    sigma: safeBaseVol,
    isCall,
    dividends
  });
  const greeks = bsPriceAndGreeks({
    forward: F,
    strike: K,
    tEff,
    tCal,
    r,
    sigma: safeBaseVol,
    isCall
  });
  const bsDelta = Number(greeks.delta) || 0;
  // Note: greeks.vega is dPrice/dSigma per share; dSigmaDSpot is dSigma/dS -> product is delta shift
  const shadowDeltaShift = (Number(greeks.vega) || 0) * (Number(dSigmaDSpot) || 0);
  const skewDelta = clamp(bsDelta + shadowDeltaShift, isCall ? 0 : -1, isCall ? 1 : 0);

  // 2) Flow-Adjusted Theo (Market Theo + Module 5 Auto-Fade Overlay)
  const flowAdjustedTheoRaw = Math.abs(safeFlowVol - safeBaseVol) < 1e-6
    ? marketTheoRaw
    : priceAmericanOption({
      spot: S,
      strike: K,
      tEff,
      tCal,
      r,
      b,
      sigma: safeFlowVol,
      isCall,
      dividends
    });

  // 3) Reservation Value (Flow-Adjusted Theo + Inventory Risk Skew + Manual Lean + Short-Tail Reserve)
  const netVegaDollars = Number(inventory?.netVegaDollars || 0); // >0 = long vega
  const netDeltaShares = Number(inventory?.netDeltaShares || 0); // >0 = long delta
  const contractVega = Math.max(0, Number(greeks.vega) || 0);    // $/volpt per contract
  const vegaLean = -cfg.vegaSkewPerDollar * netVegaDollars * (contractVega / 100);
  const deltaLean = -cfg.deltaSkewPerShare * netDeltaShares * bsDelta;
  const autoInvLean = clamp(vegaLean + deltaLean, -cfg.maxInventorySkewDollar, cfg.maxInventorySkewDollar);
  const totalLean = autoInvLean + (Number(manualLean) || 0);

  const reservationValueRaw = Math.max(0, flowAdjustedTheoRaw + totalLean);

  // Short-tail reserve only lifts Reservation Ask on low-delta wings (never inflates Market/Flow Theo!)
  const absDelta = Math.abs(bsDelta);
  const shortTailReserve = (cfg.shortTailMinAskReserve > 0 && absDelta <= cfg.shortTailDeltaCutoff)
    ? cfg.shortTailMinAskReserve * (1 - absDelta / Math.max(0.01, cfg.shortTailDeltaCutoff))
    : 0;

  // 4) Execution Cost (underlying delta-hedge slippage)
  const hedgeDelta = cfg.useShadowDeltaForHedge ? Math.abs(skewDelta) : absDelta;
  const exec = computeExecutionCost({
    absDelta: hedgeDelta,
    underlyingAnchor,
    contracts,
    config: cfg
  });

  const reservationBidRaw = Math.max(0, reservationValueRaw - exec.executionCost);
  const reservationAskRaw = Math.max(0, reservationValueRaw + exec.executionCost + shortTailReserve);

  const marketTheo = roundCent(marketTheoRaw);
  const flowAdjustedTheo = roundCent(flowAdjustedTheoRaw);
  const reservationValue = roundCent(reservationValueRaw);

  // Net actionable edge against live option BBO after subtracting hedge Execution Cost
  const optBid = Number(optionQuote?.bid);
  const optAsk = Number(optionQuote?.ask);
  const hasBbo = Number.isFinite(optBid) && Number.isFinite(optAsk) && optAsk > 0;
  const rawBuyEdge = hasBbo ? Number((reservationValueRaw - optAsk).toFixed(4)) : null;
  const rawSellEdge = (hasBbo && optBid > 0) ? Number((optBid - reservationValueRaw).toFixed(4)) : null;
  const netBuyEdge = rawBuyEdge !== null ? Number((rawBuyEdge - exec.executionCost).toFixed(4)) : null;
  const netSellEdge = rawSellEdge !== null ? Number((rawSellEdge - exec.executionCost - shortTailReserve).toFixed(4)) : null;

  return {
    strike: K,
    side: isCall ? 'C' : 'P',
    // The 4 core outputs
    marketTheo,
    flowAdjustedTheo,
    reservationValue,
    executionCost: exec.executionCost,
    // High-precision internals & asymmetric reservation quotes
    marketTheoRaw: Number(marketTheoRaw.toFixed(4)),
    flowAdjustedTheoRaw: Number(flowAdjustedTheoRaw.toFixed(4)),
    reservationValueRaw: Number(reservationValueRaw.toFixed(4)),
    reservationBid: roundCent(reservationBidRaw),
    reservationAsk: roundCent(reservationAskRaw),
    // Vol & flow diagnostics
    marketIvPct: Number((safeBaseVol * 100).toFixed(2)),
    flowIvPct: Number((safeFlowVol * 100).toFixed(2)),
    flowShiftVolPts: Number(((safeFlowVol - safeBaseVol) * 100).toFixed(3)),
    flowDeltaDollar: Number((flowAdjustedTheoRaw - marketTheoRaw).toFixed(4)),
    // Inventory & tail reserve diagnostics
    autoInventoryLean: Number(autoInvLean.toFixed(4)),
    manualLean: Number((Number(manualLean) || 0).toFixed(4)),
    shortTailReserve: Number(shortTailReserve.toFixed(4)),
    // Greeks & hedge breakdown
    delta: Number(bsDelta.toFixed(4)),
    skewDelta: Number(skewDelta.toFixed(4)),
    gamma: Number((greeks.gamma || 0).toFixed(5)),
    vega: Number(contractVega.toFixed(3)),
    theta: Number((greeks.theta || 0).toFixed(4)),
    hedgeSlippage: exec,
    // Net executable edge vs live BBO
    netBuyEdge,
    netSellEdge
  };
}

/**
 * Full End-to-End Orchestrator for a single (symbol, expiry) chaining:
 *   Module 1 (marketDataNorm) -> Module 2 (impliedForward) -> Module 3 (baseVolSurface)
 *   -> Module 4 (adaptiveSurface) -> Module 5 (tradeFadeOverlay) -> Module 6 (theoStack)
 */
export class InstitutionalPricingEngine {
  constructor({
    symbol = '',
    expiry = '',
    beta = 0.50,
    rateCurve = DEFAULT_RATE_CURVE,
    dividends = [],
    adaptiveConfig = {},
    fadeConfig = {},
    stackConfig = {}
  } = {}) {
    this.symbol = String(symbol || '').toUpperCase();
    this.expiry = String(expiry || '');
    this.rateCurve = rateCurve;
    this.dividends = dividends;
    this.stackConfig = { ...DEFAULT_THEO_STACK_CONFIG, ...(stackConfig || {}) };

    this.tracker = new AdaptiveSurfaceTracker({
      symbol: this.symbol,
      expiry: this.expiry,
      beta,
      config: adaptiveConfig
    });
    this.overlay = new TradeFadeOverlay({
      symbol: this.symbol,
      expiry: this.expiry,
      config: fadeConfig
    });

    this.lastAnchor = null;
    this.lastChainStats = null;
    this.lastForward = null;
    this.lastFit = null;
  }

  onUnderlyingQuote(quote, nowMs = Date.now()) {
    const anchor = normalizeUnderlyingAnchor({
      symbol: this.symbol,
      ...quote,
      nowMs
    });
    if (anchor.price && anchor.price > 0) {
      this.lastAnchor = anchor;
      if (this.tracker.initialized) {
        this.tracker.onUnderlyingTick({ liveSpot: anchor.price, nowMs });
      }
    }
    return anchor;
  }

  onChainSnapshot({ strikes = [], spot = null, rateCurve = null, dividends = null, nowMs = Date.now() }) {
    if (rateCurve) this.rateCurve = rateCurve;
    if (dividends) this.dividends = dividends;

    const S = Number(spot) || this.lastAnchor?.price;
    if (!Number.isFinite(S) || S <= 0) return null;

    if (!this.lastAnchor) {
      this.lastAnchor = normalizeUnderlyingAnchor({ symbol: this.symbol, last: S, nowMs });
    }

    const norm = normalizeOptionChainQuotes(strikes, { spot: S, nowMs });
    this.lastChainStats = norm.stats;

    const m2 = runImpliedForwardAndExerciseEngine({
      normalizedStrikes: norm.normalizedStrikes,
      spot: S,
      expiry: this.expiry,
      nowMs,
      rateCurve: this.rateCurve,
      dividends: this.dividends
    });
    this.lastForward = m2.forward;

    const effFwd = m2.forward.fImplied || m2.forward.fTheo;
    const fit = fitBaseVolSurface({
      strikes: m2.strikes,
      forward: effFwd,
      tEff: m2.forward.tEff,
      tCal: m2.forward.tCal,
      r: m2.forward.r,
      expiry: this.expiry,
      priorParams: this.tracker.baseParams
    });
    this.lastFit = fit;

    const state = this.tracker.ingestSurfaceFit({
      fit,
      chainStats: norm.stats,
      spot: S,
      forward: effFwd,
      tEff: m2.forward.tEff,
      tCal: m2.forward.tCal,
      r: m2.forward.r,
      pvDividends: m2.forward.pvDividends || 0,
      nowMs
    });

    return { norm, m2, fit, state };
  }

  onOptionTrade({ trade = {}, strike, isCall = true, nowMs = Date.now() }) {
    if (!this.tracker.initialized) return null;
    const st = this.tracker.getState();
    const K = Number(strike ?? trade.strike);
    const ev = this.tracker.evaluateAtStrike(K);
    if (!ev || !ev.sigma) return null;

    return this.overlay.ingestTrade({
      trade,
      baseVolAtStrike: ev.sigma,
      spot: st.liveSpot,
      forward: st.liveForward,
      strike: K,
      isCall,
      tEff: st.tEff,
      tCal: st.tCal,
      r: this.lastForward?.r || 0,
      b: this.lastForward?.bEff ?? (this.lastForward?.r || 0),
      dividends: this.lastForward?.dividendsInWindow || [],
      nowMs
    });
  }

  priceContract({ strike, isCall = true, optionQuote = null, inventory = {}, manualLean = 0, contracts = 10, nowMs = Date.now() }) {
    if (!this.tracker.initialized) return null;
    const st = this.tracker.getState();
    const ev = this.tracker.evaluateAtStrike(strike);
    if (!ev || !ev.sigma) return null;

    const flow = this.overlay.getFlowVolAtStrike({
      strike,
      forward: st.liveForward,
      baseVol: ev.sigma,
      nowMs
    });

    return computeContractTheoStack({
      strike,
      isCall,
      spot: st.liveSpot,
      forward: st.liveForward,
      tEff: st.tEff,
      tCal: st.tCal,
      r: this.lastForward?.r || 0,
      b: this.lastForward?.bEff ?? (this.lastForward?.r || 0),
      dividends: this.lastForward?.dividendsInWindow || [],
      baseVol: ev.sigma,
      flowVol: flow.flowVol,
      dSigmaDSpot: st.backbone?.dSigmaDSpot || 0,
      underlyingAnchor: this.lastAnchor || {},
      optionQuote,
      inventory,
      manualLean,
      contracts,
      config: this.stackConfig
    });
  }
}
