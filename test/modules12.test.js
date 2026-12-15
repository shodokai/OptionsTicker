import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeUnderlyingAnchor,
  normalizeOptionQuote,
  normalizeOptionChainQuotes,
  classifyOpraTrade
} from '../lib/marketDataNorm.js';
import {
  solveImpliedForward,
  stripAmericanExerciseChain,
  runImpliedForwardAndExerciseEngine
} from '../lib/impliedForward.js';
import {
  DEFAULT_RATE_CURVE,
  getEtWallClockMs,
  computeStructuralForward,
  priceAmericanOption
} from '../lib/pricing.js';

function buildAmericanTestChain({
  spot,
  expiry,
  nowMs,
  r = 0.045,
  borrowRate = 0,
  dividends = [],
  baseVol = 0.35,
  skewSlope = -0.15,
  strikeStep = 5,
  countEachSide = 6,
  spread = 0.06
}) {
  const rateCurve = {
    points: [
      { tenorYears: 0.08, rate: r },
      { tenorYears: 1.0, rate: r },
      { tenorYears: 2.0, rate: r }
    ]
  };
  const struct = computeStructuralForward({ spot, expiry, nowMs, rateCurve, dividends });
  const { tEff, tCal, dividendsInWindow } = struct;
  const b = r - borrowRate;
  const center = Math.round(spot / strikeStep) * strikeStep;
  const strikes = [];
  for (let i = -countEachSide; i <= countEachSide; i++) {
    const K = center + i * strikeStep;
    if (K <= 0) continue;
    const k = Math.log(K / struct.forward);
    const sigma = Math.max(0.08, baseVol + skewSlope * k + 0.25 * k * k);
    const cPx = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b, sigma, isCall: true, dividends: dividendsInWindow });
    const pPx = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b, sigma, isCall: false, dividends: dividendsInWindow });
    const halfSp = spread / 2;
    strikes.push({
      strike: K,
      call: {
        bid: Math.max(0.05, Number((cPx - halfSp).toFixed(4))),
        ask: Number((cPx + halfSp).toFixed(4)),
        bidSize: 50,
        askSize: 50,
        quoteTimeMs: nowMs - 500
      },
      put: {
        bid: Math.max(0.05, Number((pPx - halfSp).toFixed(4))),
        ask: Number((pPx + halfSp).toFixed(4)),
        bidSize: 50,
        askSize: 50,
        quoteTimeMs: nowMs - 500
      }
    });
  }
  return { strikes, rateCurve, struct };
}

test('Module 1: normalizeUnderlyingAnchor computes size-weighted micro-price, future override, and guards stale/crossed quotes', () => {
  const nowMs = Date.parse('2026-12-15T15:00:00Z');

  // Heavy bid size pulls micro-price toward ask
  const a1 = normalizeUnderlyingAnchor({
    symbol: 'nvda',
    bid: 140.00,
    ask: 140.10,
    bidSize: 900,
    askSize: 100,
    last: 140.05,
    quoteTimeMs: nowMs - 500,
    nowMs
  });
  assert.equal(a1.symbol, 'NVDA');
  assert.equal(a1.source, 'micro');
  assert.ok(Math.abs(a1.micro - 140.09) < 1e-6);
  assert.ok(Math.abs(a1.mid - 140.05) < 1e-6);
  assert.ok(Math.abs(a1.valPrice - 140.07) < 1e-6);
  assert.equal(a1.price, a1.micro);
  assert.equal(a1.isStale, false);
  assert.equal(a1.isCrossed, false);
  assert.ok(a1.quality > 0.85);

  // Explicit front-month future override takes precedence
  const aFut = normalizeUnderlyingAnchor({
    symbol: 'SPX',
    bid: 6000,
    ask: 6002,
    futurePrice: 6045.25,
    nowMs
  });
  assert.equal(aFut.source, 'future');
  assert.equal(aFut.price, 6045.25);

  // Crossed NBBO falls back to Last cleanly
  const aCross = normalizeUnderlyingAnchor({
    symbol: 'NVDA',
    bid: 140.20,
    ask: 140.00,
    last: 140.12,
    nowMs
  });
  assert.equal(aCross.isCrossed, true);
  assert.equal(aCross.source, 'last');
  assert.equal(aCross.price, 140.12);

  // Stale NBBO (> maxQuoteAgeMs) falls back to live Last
  const aStale = normalizeUnderlyingAnchor({
    symbol: 'NVDA',
    bid: 140.00,
    ask: 140.10,
    last: 140.08,
    quoteTimeMs: nowMs - 30000,
    maxQuoteAgeMs: 15000,
    nowMs
  });
  assert.equal(aStale.isStale, true);
  assert.equal(aStale.source, 'last_nbbo_stale');
  assert.equal(aStale.price, 140.08);
});

test('Module 1: normalizeOptionChainQuotes filters crossed/locked/zero-bid/stale/wide quotes and assigns quality weights', () => {
  const nowMs = Date.parse('2026-12-15T15:00:00Z');
  const rawStrikes = [
    {
      strike: 100,
      call: { bid: 3.10, ask: 3.20, bidSize: 120, askSize: 100, quoteTimeMs: nowMs - 1000 },
      put: { bid: 2.90, ask: 3.00, bidSize: 80, askSize: 90, quoteTimeMs: nowMs - 1000 }
    },
    {
      strike: 105,
      call: { bid: 1.50, ask: 1.40 }, // crossed
      put: { bid: 6.00, ask: 6.00 }   // locked
    },
    {
      strike: 110,
      call: { bid: 0.00, ask: 0.15 }, // zero_bid
      put: { bid: 10.00, ask: 10.20, quoteTimeMs: nowMs - 200000 } // stale_quote
    },
    {
      strike: 120,
      call: { bid: 0.05, ask: 0.15, quoteTimeMs: nowMs - 1000 }, // valid cabinet (low qualityWeight)
      put: { bid: 15.00, ask: 28.00, quoteTimeMs: nowMs - 1000 } // wide_spread (> 8% spot)
    }
  ];

  const { normalizedStrikes, stats } = normalizeOptionChainQuotes(rawStrikes, { spot: 100, nowMs, maxQuoteAgeMs: 90000 });
  assert.equal(stats.totalStrikes, 4);
  assert.equal(stats.validQuotes, 3);
  assert.equal(stats.validPairs, 1);
  assert.equal(stats.cabinetQuotes, 1);
  assert.equal(stats.rejectedByReason.crossed, 1);
  assert.equal(stats.rejectedByReason.locked, 1);
  assert.equal(stats.rejectedByReason.zero_bid, 1);
  assert.equal(stats.rejectedByReason.stale_quote, 1);
  assert.equal(stats.rejectedByReason.wide_spread, 1);

  const tightCall = normalizedStrikes[0].call;
  const cabCall = normalizedStrikes[3].call;
  assert.equal(tightCall.isValid, true);
  assert.equal(tightCall.isCabinet, false);
  assert.equal(cabCall.isValid, true);
  assert.equal(cabCall.isCabinet, true);
  assert.ok(tightCall.qualityWeight > cabCall.qualityWeight * 4, 'Tight liquid quote must far outweigh cabinet quote');
  assert.ok(normalizeOptionQuote(null).rejectReason === 'missing');
});

test('Module 1: classifyOpraTrade cleanly separates lit sweeps, lit singles, MLCT, floor crosses, late, and cancelled prints', () => {
  const sweep = classifyOpraTrade({ tradeCode: 'ISOI', price: 2.55, bid: 2.40, ask: 2.50, size: 150 });
  assert.equal(sweep.category, 'LIT_SWEEP');
  assert.equal(sweep.isLitSingleLeg, true);
  assert.equal(sweep.isSweep, true);
  assert.equal(sweep.aggressorSide, 'ABOVE_ASK');
  assert.equal(sweep.toxicityWeight, 1.0);

  const single = classifyOpraTrade({ tradeCode: 'AUTO', price: 2.50, bid: 2.40, ask: 2.50, size: 25 });
  assert.equal(single.category, 'LIT_SINGLE');
  assert.equal(single.isLitSingleLeg, true);
  assert.equal(single.aggressorSide, 'ASK');

  const mlct = classifyOpraTrade({ tradeCode: 'MLCT', price: 2.50, bid: 2.40, ask: 2.50, size: 400 });
  assert.equal(mlct.category, 'MLCT');
  assert.equal(mlct.isLitSingleLeg, false);
  assert.equal(mlct.isMultiLeg, true);
  assert.equal(mlct.toxicityWeight, 0);

  const floor = classifyOpraTrade({ tradeCode: 'SLFT', price: 2.50, bid: 2.40, ask: 2.50, size: 500 });
  assert.equal(floor.category, 'FLOOR_CROSS');
  assert.equal(floor.isLitSingleLeg, false);
  assert.equal(floor.isFloorOrCross, true);
  assert.equal(floor.toxicityWeight, 0);

  const late = classifyOpraTrade({ tradeCode: 'LATE', price: 2.50, bid: 2.40, ask: 2.50, size: 50 });
  assert.equal(late.category, 'LATE_OR_NONSTANDARD');
  assert.equal(late.isLitSingleLeg, false);
  assert.equal(late.isLateOrOutOfSeq, true);

  const canc = classifyOpraTrade({ tradeCode: 'CANC', price: 2.50, size: 50 });
  assert.equal(canc.category, 'CANCELLED');
  assert.equal(canc.isLitSingleLeg, false);
  assert.equal(canc.isCancelled, true);

  // Multi-leg tag even when tradeCode is missing
  const taggedCombo = classifyOpraTrade({ tags: ['sweep', 'multi_leg_combo'], price: 2.55, bid: 2.40, ask: 2.50 });
  assert.equal(taggedCombo.category, 'MLCT');
  assert.equal(taggedCombo.isLitSingleLeg, false);
});

test('Module 2: Implied Forward solver strips American put EEP on longer-dated high-rate chains and aligns Call/Put IVs', () => {
  const nowMs = getEtWallClockMs('2026-12-15', 11, 0);
  const expiry = '2027-06-18'; // ~6 months out -> meaningful American put early exercise premium!
  const spot = 150.0;
  const r = 0.05;

  const { strikes, rateCurve, struct } = buildAmericanTestChain({
    spot,
    expiry,
    nowMs,
    r,
    borrowRate: 0,
    dividends: [],
    baseVol: 0.34,
    skewSlope: -0.18,
    strikeStep: 5,
    countEachSide: 6,
    spread: 0.06
  });

  const norm = normalizeOptionChainQuotes(strikes, { spot, nowMs });
  const res = runImpliedForwardAndExerciseEngine({
    normalizedStrikes: norm.normalizedStrikes,
    spot,
    expiry,
    nowMs,
    rateCurve,
    dividends: []
  });

  assert.equal(res.forward.ok, true);
  assert.equal(res.forward.pairsUsed, 5);
  assert.equal(res.forward.shockFlag, 'OK');
  // EEP-corrected F_imp must recover true structural forward much more accurately than raw unstripped parity!
  const rawErr = Math.abs(res.forward.fImpliedRaw - struct.forward);
  const corrErr = Math.abs(res.forward.fImplied - struct.forward);
  assert.ok(corrErr < 0.03, `Expected EEP-corrected F_imp within $0.03 of F_theo (${struct.forward.toFixed(3)}), got ${res.forward.fImplied.toFixed(3)} (err=${corrErr.toFixed(4)})`);
  assert.ok(corrErr < rawErr, `EEP correction should beat raw parity: corrErr=${corrErr.toFixed(4)} vs rawErr=${rawErr.toFixed(4)}`);

  // Call and Put European-equivalent IVs must align tightly across all core strikes!
  assert.ok(res.alignment.atmPairCount >= 5);
  assert.ok(
    res.alignment.meanAbsDiffVolPts < 0.08,
    `Call vs Put Eur IV mean diff should be < 0.08 vol pts, got ${res.alignment.meanAbsDiffVolPts}`
  );
  assert.equal(res.alignment.overlapPct, 100);
});

test('Module 2: Handles discrete pre-ex-div American call EEP and flags HTB borrow shock in F_imp - F_theo residual', () => {
  const nowMs = getEtWallClockMs('2026-12-15', 11, 0);
  const expiry = '2027-03-19';
  const spot = 100.0;
  const r = 0.045;
  const divs = [{ exDate: '2027-01-15', amount: 3.50 }];

  // Case A: Known $3.50 dividend -> EEP-corrected F_imp recovers F_theo and aligns Call/Put IVs
  const divChain = buildAmericanTestChain({
    spot, expiry, nowMs, r, borrowRate: 0, dividends: divs, baseVol: 0.36, strikeStep: 5, countEachSide: 5, spread: 0.04
  });
  const normDiv = normalizeOptionChainQuotes(divChain.strikes, { spot, nowMs });
  const divRes = runImpliedForwardAndExerciseEngine({
    normalizedStrikes: normDiv.normalizedStrikes,
    spot, expiry, nowMs, rateCurve: divChain.rateCurve, dividends: divs
  });
  assert.equal(divRes.forward.ok, true);
  assert.equal(divRes.forward.shockFlag, 'OK');
  assert.ok(Math.abs(divRes.forward.residualDollar) < 0.05, `Expected small div residual, got ${divRes.forward.residualDollar}`);
  assert.ok(divRes.alignment.meanAbsDiffVolPts < 0.15, `Call/Put IV alignment failed on discrete div chain: ${divRes.alignment.meanAbsDiffVolPts}`);

  // Case B: Hidden 18% HTB borrow rate (not in F_theo) -> F_imp - F_theo flags BORROW_OR_DIV_SHOCK AND Call/Put IVs STILL align!
  const htbChain = buildAmericanTestChain({
    spot, expiry, nowMs, r, borrowRate: 0.18, dividends: [], baseVol: 0.55, strikeStep: 5, countEachSide: 5, spread: 0.06
  });
  const normHtb = normalizeOptionChainQuotes(htbChain.strikes, { spot, nowMs });
  const htbRes = runImpliedForwardAndExerciseEngine({
    normalizedStrikes: normHtb.normalizedStrikes,
    spot, expiry, nowMs, rateCurve: htbChain.rateCurve, dividends: []
  });
  assert.equal(htbRes.forward.ok, true);
  assert.equal(htbRes.forward.shockFlag, 'BORROW_OR_DIV_SHOCK');
  assert.ok(htbRes.forward.residualDollar < -3.0, `Expected large negative residual for 18% HTB, got ${htbRes.forward.residualDollar}`);
  assert.ok(htbRes.forward.impliedCarryDragPct > 15 && htbRes.forward.impliedCarryDragPct < 21);
  assert.ok(
    htbRes.alignment.meanAbsDiffVolPts < 0.15,
    `Call/Put IVs must still align cleanly under HTB using solved F_imp (got ${htbRes.alignment.meanAbsDiffVolPts} vs naive ${htbRes.alignment.naiveMeanAbsDiffVolPts})`
  );
  assert.ok(htbRes.alignment.naiveMeanAbsDiffVolPts > 5.0, 'Naive structural-forward IVs should show huge Call/Put mismatch under HTB');
});
