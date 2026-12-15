#!/usr/bin/env node
// ============================================================================
// Live Verification Harness for Modules 1 & 2 on a Single Liquid Ticker
// Usage: node scripts/verify_modules_1_2.mjs [SYMBOL] [EXPIRY_INDEX]
// Example: node scripts/verify_modules_1_2.mjs NVDA 1
// ============================================================================

import { UnusualWhalesClient } from '../lib/uwClient.js';
import {
  DEFAULT_RATE_CURVE,
  fetchDailyTreasuryCurve,
  projectDividendSchedule
} from '../lib/pricing.js';
import {
  normalizeUnderlyingAnchor,
  normalizeOptionChainQuotes,
  classifyOpraTrade
} from '../lib/marketDataNorm.js';
import { runImpliedForwardAndExerciseEngine } from '../lib/impliedForward.js';

const sym = String(process.argv[2] || 'NVDA').trim().toUpperCase();
const expIdxArg = Number(process.argv[3] ?? 1);

async function main() {
  const apiKey = process.env.UW_API_KEY || '';
  if (!apiKey) {
    console.error('UW_API_KEY is not set in environment.');
    process.exit(1);
  }

  const client = new UnusualWhalesClient();
  client.setApiKey(apiKey);
  const nowMs = Date.now();

  try {
    const rateCurve = await fetchDailyTreasuryCurve().catch(() => DEFAULT_RATE_CURVE);
    const [snap, divRes, expRes] = await Promise.all([
      client.getStockSnapshot(sym, { forceRefresh: true }),
      client.getCompanyDividends(sym, { forceRefresh: true, priority: 'high' }),
      client.getOptionExpiries(sym, { light: true, priority: 'high' })
    ]);

    const dividends = projectDividendSchedule(divRes?.dividends || [], { nowMs });

    // Pick a liquid near-term expiry (default index 1 -> ~2-5 weeks out, avoids 0DTE noise)
    const expList = (expRes?.expiries || []).filter(e => e?.expiry && Number(e.dte) >= 5);
    const chosenExp = expList[Math.min(expIdxArg, Math.max(0, expList.length - 1))] || expRes?.expiries?.[0];
    if (!chosenExp) {
      throw new Error(`No option expiries returned for ${sym}`);
    }

    const chain = await client.getOptionChainExpiry(sym, chosenExp.expiry, { forceRefresh: true, priority: 'high' });

    // --- MODULE 1: Underlying Anchor + Option Quote Hygiene ---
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

    const normChain = normalizeOptionChainQuotes(chain.strikes || [], {
      spot: anchor.price,
      nowMs: Date.now()
    });

    // --- MODULE 2: Implied Forward Solver & American Exercise Engine ---
    const mod2 = runImpliedForwardAndExerciseEngine({
      normalizedStrikes: normChain.normalizedStrikes,
      spot: anchor.price,
      expiry: chosenExp.expiry,
      nowMs: Date.now(),
      rateCurve,
      dividends
    });

    // --- Optional Tape Classification Check (Recent Prints) ---
    let tapeSummary = null;
    try {
      const flowRes = await client.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/flow-recent`, { limit: 50 }, { priority: 'high' });
      const rawPrints = Array.isArray(flowRes?.data) ? flowRes.data : (Array.isArray(flowRes) ? flowRes : []);
      const byCat = {};
      for (const p of rawPrints) {
        const cls = classifyOpraTrade({
          tradeCode: p.trade_code || p.report_flags,
          tags: p.tags,
          price: p.price,
          bid: p.nbbo_bid,
          ask: p.nbbo_ask,
          side: p.side
        });
        byCat[cls.category] = (byCat[cls.category] || 0) + 1;
      }
      tapeSummary = { totalSampled: rawPrints.length, byCategory: byCat };
    } catch { /* optional */ }

    console.log(`\n================ MODULES 1 & 2 VERIFICATION: ${sym} ${chosenExp.expiry} (${chosenExp.dte} DTE) ================`);
    console.log('\n[Module 1] Underlying Anchor:');
    console.log({
      source: anchor.source,
      anchorPrice: Number(anchor.price?.toFixed(4)),
      mid: Number(anchor.mid?.toFixed(4)),
      micro: Number(anchor.micro?.toFixed(4)),
      valPrice: Number(anchor.valPrice?.toFixed(4)),
      bidAsk: `${anchor.bid} x ${anchor.ask} (${anchor.bidSize ?? '-'}x${anchor.askSize ?? '-'})`,
      spreadBps: anchor.spreadBps,
      quality: anchor.quality
    });

    console.log('\n[Module 1] Option Chain Quote Hygiene:');
    console.log(normChain.stats);

    if (tapeSummary) {
      console.log('\n[Module 1] Recent OPRA Tape Classification:');
      console.log(tapeSummary);
    }

    console.log('\n[Module 2] Implied Forward (F_T) & Residual Sanity Check:');
    console.log({
      spot: mod2.forward.spot,
      fTheo: mod2.forward.fTheo,
      fImpliedRaw: mod2.forward.fImpliedRaw,
      fImplied: mod2.forward.fImplied,
      residualDollar: mod2.forward.residualDollar,
      residualBps: mod2.forward.residualBps,
      impliedCarryDragPct: mod2.forward.impliedCarryDragPct,
      pvDividends: mod2.forward.pvDividends,
      rPct: Number((mod2.forward.r * 100).toFixed(2)),
      effDays: mod2.forward.effDays,
      pairsUsed: mod2.forward.pairsUsed,
      avgPairSpread: mod2.forward.avgPairSpread,
      pairDispersionDollar: mod2.forward.pairDispersionDollar,
      shockFlag: mod2.forward.shockFlag,
      shockMessage: mod2.forward.shockMessage
    });

    console.log('\n[Module 2] Tight ATM Parity Pairs Used:');
    console.table(mod2.forward.pairs.map(p => ({
      Strike: p.strike,
      C_Mid: p.callMid,
      P_Mid: p.putMid,
      TotSpd: p.totalSpread,
      C_EEP: p.callEep,
      P_EEP: p.putEep,
      F_Raw: p.fRaw,
      F_Clean: p.fPair
    })));

    console.log('\n[Module 2] Call vs. Put European-Equivalent IV Alignment (Core |k| <= 0.15):');
    console.log({
      corePairs: mod2.alignment.atmPairCount,
      allPairs: mod2.alignment.pairCount,
      meanAbsDiffVolPts: mod2.alignment.meanAbsDiffVolPts,
      medianAbsDiffVolPts: mod2.alignment.medianAbsDiffVolPts,
      maxAbsDiffVolPts: mod2.alignment.maxAbsDiffVolPts,
      naiveMeanAbsDiffVolPts: mod2.alignment.naiveMeanAbsDiffVolPts,
      bidAskChannelOverlapPct: mod2.alignment.overlapPct
    });

    const coreTable = mod2.alignment.pairs
      .filter(p => Math.abs(p.k) <= 0.15)
      .slice(0, 16)
      .map(p => ({
        Strike: p.strike,
        k: p.k,
        C_EEP: p.callEep,
        P_EEP: p.putEep,
        Call_EurIV: `${p.callEurIvPct.toFixed(2)}%`,
        Put_EurIV: `${p.putEurIvPct.toFixed(2)}%`,
        Diff_vPts: `${p.diffVolPts >= 0 ? '+' : ''}${p.diffVolPts.toFixed(2)}`,
        Naive_vPts: p.naiveDiffVolPts !== null ? `${p.naiveDiffVolPts >= 0 ? '+' : ''}${p.naiveDiffVolPts.toFixed(2)}` : '—',
        Overlap: p.insideOverlap ? 'YES' : 'NO'
      }));
    console.table(coreTable);
  } finally {
    client.destroy();
  }
}

main().catch(err => {
  console.error('Verification failed:', err);
  process.exit(1);
});
