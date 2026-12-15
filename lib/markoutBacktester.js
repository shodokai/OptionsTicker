import { DEFAULT_RATE_CURVE } from './pricing.js';
import { classifyOpraTrade } from './marketDataNorm.js';
import { InstitutionalPricingEngine } from './theoStack.js';

// ============================================================================
// MODULE 6 (Part B): Historical Tick-Replay Hedged Markout Backtester
// ============================================================================
// Replays chronological tick/snapshot/trade streams (recorded NDJSON or vendor
// historical OPRA/Databento feeds) through the full Modules 1 -> 6 stack and
// evaluates DELTA-HEDGED MARKOUTS at 1s, 5s, 30s, and 2m to tune:
//   - Adaptive EMA speeds (baseAlphaLevel, baseAlphaShape)
//   - Spot-Vol Backbone (beta)
//   - Auto-Fade decay rates (tauAtmSec, tauWingSec), fadeGain & minVegaNotional
// against real hedged P&L rather than static curve fit error.
// ============================================================================

export const MARKOUT_HORIZONS = Object.freeze([
  { label: '1s', ms: 1_000 },
  { label: '5s', ms: 5_000 },
  { label: '30s', ms: 30_000 },
  { label: '2m', ms: 120_000 }
]);

function contractKey(strike, isCall) {
  return `${Number(strike)}_${isCall ? 'C' : 'P'}`;
}

/**
 * Binary search for the latest timeline entry with tsMs <= targetTsMs.
 */
function findLastAtOrBefore(arr, targetTsMs) {
  if (!arr || arr.length === 0) return null;
  let lo = 0;
  let hi = arr.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].tsMs <= targetTsMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? arr[ans] : null;
}

/**
 * Compute summary statistics for an array of markout records at a given horizon.
 */
function summarizeHorizon(fills, label) {
  const vals = [];
  const unhedgedVals = [];
  let totalDollarPnl = 0;
  let totalContracts = 0;
  let wins = 0;
  let adverseCount = 0;

  for (const f of fills) {
    const m = f.markouts[label];
    if (!m) continue;
    vals.push(m.hedgedPerShare);
    unhedgedVals.push(m.unhedgedPerShare);
    totalDollarPnl += m.hedgedDollarPnl;
    totalContracts += f.size;
    if (m.hedgedPerShare > 0) wins++;
    if (m.hedgedPerShare < 0) adverseCount++;
  }

  const n = vals.length;
  if (n === 0) {
    return {
      horizon: label,
      evaluatedFills: 0,
      totalContracts: 0,
      totalDollarPnl: 0,
      meanHedgedPerShare: null,
      meanUnhedgedPerShare: null,
      winRatePct: null,
      adverseSelectionPct: null,
      sharpeProxy: null
    };
  }

  const meanH = vals.reduce((a, b) => a + b, 0) / n;
  const meanU = unhedgedVals.reduce((a, b) => a + b, 0) / n;
  let varSum = 0;
  for (const v of vals) varSum += (v - meanH) * (v - meanH);
  const stdH = Math.sqrt(varSum / Math.max(1, n));
  const sharpeProxy = stdH > 1e-6 ? (meanH / stdH) : (meanH > 0 ? 99 : (meanH < 0 ? -99 : 0));

  return {
    horizon: label,
    evaluatedFills: n,
    totalContracts,
    totalDollarPnl: Number(totalDollarPnl.toFixed(2)),
    meanHedgedPerShare: Number(meanH.toFixed(4)),
    meanUnhedgedPerShare: Number(meanU.toFixed(4)),
    winRatePct: Number(((wins / n) * 100).toFixed(1)),
    adverseSelectionPct: Number(((adverseCount / n) * 100).toFixed(1)),
    sharpeProxy: Number(sharpeProxy.toFixed(3))
  };
}

/**
 * Replay a chronological array of normalized market events (`ul`, `chain`, `trade`)
 * through the full Modules 1 -> 6 stack and evaluate delta-hedged markouts at
 * 1s, 5s, 30s, and 2m.
 *
 * Event schemas:
 *   - { tsMs, type: 'ul', bid, ask, bidSize, askSize, last }
 *   - { tsMs, type: 'chain', strikes: [...] }
 *   - { tsMs, type: 'trade', strike, isCall, price, size, bid, ask, conditionCode, tags }
 */
export function runMarkoutBacktest({
  symbol = 'TEST',
  expiry = '2027-01-15',
  events = [],
  rateCurve = DEFAULT_RATE_CURVE,
  dividends = [],
  beta = 0.50,
  adaptiveConfig = {},
  fadeConfig = {},
  stackConfig = {},
  fillMode = 'passive_fill',      // 'passive_fill' | 'all_prints'
  useFlowTheoForQuotes = true,    // toggle false to compare Base Surface vs Flow-Adjusted
  quoteHalfEdge = 0.00,           // optional extra edge margin beyond Reservation Bid/Ask
  horizons = MARKOUT_HORIZONS
} = {}) {
  const sorted = (events || [])
    .filter(e => e && Number.isFinite(Number(e.tsMs)))
    .slice()
    .sort((a, b) => Number(a.tsMs) - Number(b.tsMs));

  const engine = new InstitutionalPricingEngine({
    symbol,
    expiry,
    beta,
    rateCurve,
    dividends,
    adaptiveConfig,
    fadeConfig,
    stackConfig
  });

  // Historical mark-to-market timelines collected during replay for exact horizon lookup
  const ulTimeline = [];             // [{ tsMs, spot }]
  const contractMidTimeline = new Map(); // key -> [{ tsMs, mid, bid, ask }]
  const chainRefSnapshots = [];      // [{ tsMs, engineStateSnapshot }] for theo fallback
  const fills = [];

  const recordContractMid = (tsMs, strike, isCall, bid, ask) => {
    const b = Number(bid);
    const a = Number(ask);
    if (!Number.isFinite(b) || !Number.isFinite(a) || b <= 0 || a <= b) return;
    const key = contractKey(strike, isCall);
    if (!contractMidTimeline.has(key)) contractMidTimeline.set(key, []);
    contractMidTimeline.get(key).push({ tsMs, mid: 0.5 * (b + a), bid: b, ask: a });
  };

  let chainCount = 0;
  let ulCount = 0;
  let tradeCount = 0;
  let fadesTriggered = 0;

  for (const ev of sorted) {
    const tsMs = Number(ev.tsMs);

    if (ev.type === 'ul') {
      ulCount++;
      const anchor = engine.onUnderlyingQuote(ev, tsMs);
      if (anchor?.price > 0) {
        ulTimeline.push({ tsMs, spot: anchor.price });
      }
      continue;
    }

    if (ev.type === 'chain') {
      chainCount++;
      const spot = Number(ev.spot) || engine.lastAnchor?.price;
      if (Number.isFinite(spot) && spot > 0) {
        if (ulTimeline.length === 0 || ulTimeline[ulTimeline.length - 1].tsMs < tsMs) {
          ulTimeline.push({ tsMs, spot });
        }
        engine.onChainSnapshot({
          strikes: ev.strikes || [],
          spot,
          rateCurve: ev.rateCurve || rateCurve,
          dividends: ev.dividends || dividends,
          nowMs: tsMs
        });
        for (const row of (ev.strikes || [])) {
          if (row.call) recordContractMid(tsMs, row.strike, true, row.call.bid, row.call.ask);
          if (row.put) recordContractMid(tsMs, row.strike, false, row.put.bid, row.put.ask);
        }
        if (engine.tracker.initialized) {
          chainRefSnapshots.push({
            tsMs,
            spot,
            forward: engine.tracker.liveForward,
            tEff: engine.tracker.tEff,
            tCal: engine.tracker.tCal
          });
        }
      }
      continue;
    }

    if (ev.type === 'trade') {
      tradeCount++;
      const K = Number(ev.strike);
      const isCall = ev.isCall !== false && String(ev.side || 'C').toUpperCase() !== 'P';
      const tradePx = Number(ev.price);
      const size = Math.max(1, Number(ev.size) || 1);

      // Record trade NBBO mid if supplied
      if (ev.bid && ev.ask) {
        recordContractMid(tsMs, K, isCall, ev.bid, ev.ask);
      }

      if (!engine.tracker.initialized || !Number.isFinite(K) || !Number.isFinite(tradePx) || tradePx <= 0) {
        continue;
      }

      // 1) Evaluate our PRE-TRADE quote stack BEFORE ingesting this print into Module 5
      const preStack = engine.priceContract({
        strike: K,
        isCall,
        optionQuote: (ev.bid && ev.ask) ? { bid: ev.bid, ask: ev.ask } : null,
        contracts: size,
        nowMs: tsMs
      });

      if (preStack) {
        const refVal = useFlowTheoForQuotes ? preStack.reservationValueRaw : preStack.marketTheoRaw;
        const execCost = preStack.executionCost;
        const ourBid = Math.max(0, refVal - execCost - quoteHalfEdge);
        const ourAsk = Math.max(0, refVal + execCost + preStack.shortTailReserve + quoteHalfEdge);

        let fillDir = 0; // +1 = we buy (hit on our bid), -1 = we sell (lifted on our ask)
        if (fillMode === 'passive_fill') {
          const opra = classifyOpraTrade(ev);
          const isBuyerSweep = opra.aggressorSide === 'ASK' || opra.aggressorSide === 'ABOVE_ASK';
          const isSellerHit = opra.aggressorSide === 'BID' || opra.aggressorSide === 'BELOW_BID';
          if (isBuyerSweep) {
            if (tradePx >= ourAsk) fillDir = -1;
          } else if (isSellerHit) {
            if (tradePx <= ourBid) fillDir = +1;
          } else {
            if (tradePx >= ourAsk) fillDir = -1;
            else if (tradePx <= ourBid) fillDir = +1;
          }
        } else if (fillMode === 'all_prints') {
          fillDir = tradePx >= refVal ? -1 : +1;
        }

        if (fillDir !== 0) {
          const hedgeDelta = engine.stackConfig.useShadowDeltaForHedge ? preStack.skewDelta : preStack.delta;
          fills.push({
            tsMs,
            strike: K,
            isCall,
            side: isCall ? 'C' : 'P',
            dir: fillDir,
            action: fillDir > 0 ? 'BUY' : 'SELL',
            fillPrice: tradePx,
            size,
            entrySpot: engine.tracker.liveSpot,
            entryDelta: hedgeDelta,
            entryExecCost: execCost,
            entryMarketTheo: preStack.marketTheoRaw,
            entryFlowTheo: preStack.flowAdjustedTheoRaw,
            entryFlowShiftPts: preStack.flowShiftVolPts,
            markouts: {}
          });
        }
      }

      // 2) Feed the print into Module 5's Trade-Scoring & Auto-Fade Overlay
      const fadeRes = engine.onOptionTrade({
        trade: ev,
        strike: K,
        isCall,
        nowMs: tsMs
      });
      if (fadeRes?.action === 'FADED') fadesTriggered++;
    }
  }

  // Evaluate future delta-hedged markouts at every requested horizon (1s, 5s, 30s, 2m)
  const maxEventTs = sorted.length > 0 ? Number(sorted[sorted.length - 1].tsMs) : 0;

  for (const f of fills) {
    const cKey = contractKey(f.strike, f.isCall);
    const midArr = contractMidTimeline.get(cKey) || [];

    for (const h of horizons) {
      const targetTs = f.tsMs + h.ms;
      if (targetTs > maxEventTs) continue;

      const futUl = findLastAtOrBefore(ulTimeline, targetTs);
      const futMidObj = findLastAtOrBefore(midArr, targetTs);
      if (!futUl || !futMidObj) continue;

      const futureOptPx = futMidObj.mid;
      const futureSpot = futUl.spot;

      const unhedgedPerShare = f.dir * (futureOptPx - f.fillPrice);
      const hedgePnlPerShare = -f.dir * f.entryDelta * (futureSpot - f.entrySpot);
      const hedgedPerShare = unhedgedPerShare + hedgePnlPerShare - f.entryExecCost;
      const hedgedDollarPnl = hedgedPerShare * f.size * 100;

      f.markouts[h.label] = {
        targetTs,
        futureSpot: Number(futureSpot.toFixed(4)),
        futureOptPx: Number(futureOptPx.toFixed(4)),
        unhedgedPerShare: Number(unhedgedPerShare.toFixed(4)),
        hedgePnlPerShare: Number(hedgePnlPerShare.toFixed(4)),
        hedgedPerShare: Number(hedgedPerShare.toFixed(4)),
        hedgedDollarPnl: Number(hedgedDollarPnl.toFixed(2))
      };
    }
  }

  const byHorizon = {};
  for (const h of horizons) {
    byHorizon[h.label] = summarizeHorizon(fills, h.label);
  }

  return {
    symbol,
    expiry,
    config: { beta, useFlowTheoForQuotes, fillMode, adaptiveConfig, fadeConfig, stackConfig },
    stats: {
      totalEvents: sorted.length,
      ulCount,
      chainCount,
      tradeCount,
      fadesTriggered,
      fillsCount: fills.length,
      surfaceFreezeCount: engine.tracker.freezeCount
    },
    byHorizon,
    fills
  };
}

/**
 * Run a parameter grid sweep across candidate { beta, adaptiveConfig, fadeConfig }
 * configurations and rank them by real delta-hedged P&L at the target horizon (default '30s').
 */
export function runParameterSweep({
  symbol = 'TEST',
  expiry = '2027-01-15',
  events = [],
  candidates = [],
  rankHorizon = '30s',
  rateCurve = DEFAULT_RATE_CURVE,
  dividends = [],
  fillMode = 'passive_fill',
  quoteHalfEdge = 0.00
} = {}) {
  const results = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const run = runMarkoutBacktest({
      symbol,
      expiry,
      events,
      rateCurve,
      dividends,
      beta: c.beta ?? 0.5,
      adaptiveConfig: c.adaptiveConfig || {},
      fadeConfig: c.fadeConfig || {},
      stackConfig: c.stackConfig || {},
      useFlowTheoForQuotes: c.useFlowTheoForQuotes !== false,
      fillMode,
      quoteHalfEdge: c.quoteHalfEdge ?? quoteHalfEdge
    });
    const metric = run.byHorizon[rankHorizon] || {};
    results.push({
      label: c.label || `candidate_${i + 1}`,
      candidate: c,
      fillsCount: run.stats.fillsCount,
      fadesTriggered: run.stats.fadesTriggered,
      rankHorizon,
      totalDollarPnl: metric.totalDollarPnl ?? 0,
      meanHedgedPerShare: metric.meanHedgedPerShare ?? null,
      adverseSelectionPct: metric.adverseSelectionPct ?? null,
      sharpeProxy: metric.sharpeProxy ?? null,
      byHorizon: run.byHorizon
    });
  }

  results.sort((a, b) => (b.totalDollarPnl - a.totalDollarPnl));
  return {
    symbol,
    expiry,
    rankHorizon,
    best: results[0] || null,
    ranked: results
  };
}
