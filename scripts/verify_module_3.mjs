#!/usr/bin/env node
// ============================================================================
// Live Verification Harness for Module 3 (Base Volatility Surface Fitter)
// Chains Module 1 -> Module 2 -> Module 3 across 3 expirations and verifies:
//   - Bid-Ask Channel Fit % & Outside-Channel RMSE
//   - 5-Parameter SVI-JW Wing Metrics
//   - Static No-Arbitrage (Gatheral butterfly g >= 0, vertical monotonicity, Lee bound)
//   - Multi-Expiry Calendar Variance Monotonicity
// Usage: node scripts/verify_module_3.mjs [SYMBOL]
// ============================================================================

import { UnusualWhalesClient } from '../lib/uwClient.js';
import {
  DEFAULT_RATE_CURVE,
  fetchDailyTreasuryCurve,
  projectDividendSchedule
} from '../lib/pricing.js';
import {
  normalizeUnderlyingAnchor,
  normalizeOptionChainQuotes
} from '../lib/marketDataNorm.js';
import { runImpliedForwardAndExerciseEngine } from '../lib/impliedForward.js';
import {
  fitBaseVolSurface,
  checkCalendarArbitrage
} from '../lib/baseVolSurface.js';

const sym = String(process.argv[2] || 'NVDA').trim().toUpperCase();

async function main() {
  const apiKey = process.env.UW_API_KEY || '';
  if (!apiKey) {
    console.error('UW_API_KEY is not set in environment.');
    process.exit(1);
  }

  const client = new UnusualWhalesClient();
  client.setApiKey(apiKey);
  const nowMs = Date.now();

  const rateCurve = await fetchDailyTreasuryCurve().catch(() => DEFAULT_RATE_CURVE);
  const [snap, divRes, expRes] = await Promise.all([
    client.getStockSnapshot(sym, { forceRefresh: true }),
    client.getCompanyDividends(sym, { forceRefresh: true, priority: 'high' }),
    client.getOptionExpiries(sym, { light: true, priority: 'high' })
  ]);

  const dividends = projectDividendSchedule(divRes?.dividends || [], { nowMs });
  const expList = (expRes?.expiries || []).filter(e => e?.expiry && Number(e.dte) >= 7);

  // Pick 3 spaced expiries (front ~2-3w, mid ~4-6w, back ~8-12w)
  const picks = [];
  const targets = [14, 35, 70];
  for (const targetDte of targets) {
    let best = null;
    let bestDist = Infinity;
    for (const e of expList) {
      if (picks.some(p => p.expiry === e.expiry)) continue;
      const d = Math.abs(Number(e.dte) - targetDte);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    if (best) picks.push(best);
  }
  picks.sort((a, b) => Number(a.dte) - Number(b.dte));

  const anchor = normalizeUnderlyingAnchor({
    symbol: sym,
    bid: snap.bid,
    ask: snap.ask,
    bidSize: snap.bidSize,
    askSize: snap.askSize,
    last: snap.last,
    quoteTimeMs: snap.quoteTime,
    nowMs: Date.now()
  });

  console.log(`\n================ MODULE 3 VERIFICATION: ${sym} (Spot Anchor ${anchor.price?.toFixed(4)}, ${anchor.source}) ================`);

  const fittedSurfaces = [];
  for (const expObj of picks) {
    const chain = await client.getOptionChainExpiry(sym, expObj.expiry, { forceRefresh: true, priority: 'high' });
    const normChain = normalizeOptionChainQuotes(chain.strikes || [], {
      spot: anchor.price,
      nowMs: Date.now()
    });
    const mod2 = runImpliedForwardAndExerciseEngine({
      normalizedStrikes: normChain.normalizedStrikes,
      spot: anchor.price,
      expiry: expObj.expiry,
      nowMs: Date.now(),
      rateCurve,
      dividends
    });

    const fit = fitBaseVolSurface({
      strikes: mod2.strikes,
      forward: mod2.forward.fImplied || mod2.forward.fTheo,
      tEff: mod2.forward.tEff,
      tCal: mod2.forward.tCal,
      r: mod2.forward.r,
      expiry: expObj.expiry
    });

    fittedSurfaces.push({ expObj, mod2, fit });
  }

  console.log('\n[Module 3] Multi-Expiry Fit & Static No-Arbitrage Summary:');
  console.table(fittedSurfaces.map(({ expObj, mod2, fit }) => ({
    Expiry: expObj.expiry,
    DTE: expObj.dte,
    F_imp: mod2.forward.fImplied ? Number(mod2.forward.fImplied.toFixed(2)) : null,
    Quotes: fit.metrics?.quotesUsed ?? 0,
    ATM_IV: fit.wings ? `${fit.wings.atmVolPct.toFixed(2)}%` : '—',
    Skew_10dn: fit.wings ? `${fit.wings.atmSkew10PctVolPts >= 0 ? '+' : ''}${fit.wings.atmSkew10PctVolPts.toFixed(2)}v` : '—',
    PutWing: fit.wings ? Number(fit.wings.putWing.toFixed(2)) : null,
    CallWing: fit.wings ? Number(fit.wings.callWing.toFixed(2)) : null,
    InChanPct: fit.metrics ? `${fit.metrics.insideChannelPct}%` : '—',
    OutRMSE_v: fit.metrics?.outsideRmseVolPts ?? null,
    MidRMSE_v: fit.metrics?.midRmseVolPts ?? null,
    ArbOK: fit.arbitrage?.ok ? 'PASS' : 'FAIL',
    MinG: fit.arbitrage?.minButterflyG ?? null,
    LeeMax: fit.arbitrage?.leeMaxSlope ?? null,
    FitMs: fit.fitMs
  })));

  const calCheck = checkCalendarArbitrage(fittedSurfaces.map(x => x.fit));
  console.log('[Module 3] Multi-Expiry Calendar Variance Monotonicity Check:');
  console.log(calCheck);

  // Print strike-by-strike channel fit for the primary (middle) expiry
  const primary = fittedSurfaces[Math.min(1, fittedSurfaces.length - 1)];
  if (primary?.fit?.ok) {
    const core = primary.fit.strikeDiagnostics.filter(d => Math.abs(d.k) <= 0.22);
    const slice = core.length > 20
      ? core.filter((_, idx) => idx % Math.ceil(core.length / 20) === 0 || Math.abs(core[idx].k) < 0.03)
      : core;
    console.log(`\n[Module 3] Strike-by-Strike Channel Fit (${sym} ${primary.expObj.expiry}, F=${primary.fit.forward.toFixed(2)}):`);
    console.table(slice.map(d => ({
      Strike: d.strike,
      Side: d.side,
      k: d.k,
      BidIV: `${d.bidIvPct.toFixed(2)}%`,
      MidIV: `${d.midIvPct.toFixed(2)}%`,
      AskIV: `${d.askIvPct.toFixed(2)}%`,
      FitIV: `${d.fitIvPct.toFixed(2)}%`,
      Out_vPts: d.outVolPts,
      Mid_vPts: d.midDiffVolPts,
      InChan: d.insideChannel ? 'YES' : 'OUT'
    })));
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
