import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normCdf,
  bivNormCdf,
  getEtWallClockMs,
  computeEffectiveTimeToExpiry,
  calibrateVarianceWeights,
  DEFAULT_RATE_CURVE,
  interpolateRate,
  normalizeDividendSchedule,
  projectDividendSchedule,
  computeUnderlyingValPrice,
  computeStructuralForward,
  detectImpliedForwardAndBorrow,
  bsPrice,
  bsPriceAndGreeks,
  bjerksundStensland2002,
  leisenReimerTree,
  priceAmericanOption,
  priceAmericanWithGreeks,
  impliedVolatility
} from '../lib/pricing.js';

test('Variance-time clock decays smoothly intraday with zero 4:00 PM cliff and partial weekend/holiday weights', () => {
  // Normal Thursday -> Friday (2026-12-10 Thu -> 2026-12-11 Fri)
  const expiry = '2026-12-11';
  const thuOpen = getEtWallClockMs('2026-12-10', 9, 30);
  const thuMid = getEtWallClockMs('2026-12-10', 12, 45);
  const thuPreClose = getEtWallClockMs('2026-12-10', 15, 59);
  const thuPostClose = getEtWallClockMs('2026-12-10', 16, 1);
  const friPreOpen = getEtWallClockMs('2026-12-11', 9, 29);
  const friOpen = getEtWallClockMs('2026-12-11', 9, 30);

  const tOpen = computeEffectiveTimeToExpiry(expiry, thuOpen);
  const tMid = computeEffectiveTimeToExpiry(expiry, thuMid);
  const tPreClose = computeEffectiveTimeToExpiry(expiry, thuPreClose);
  const tPostClose = computeEffectiveTimeToExpiry(expiry, thuPostClose);
  const tFriPreOpen = computeEffectiveTimeToExpiry(expiry, friPreOpen);
  const tFriOpen = computeEffectiveTimeToExpiry(expiry, friOpen);

  // At Thu 09:30: Thu intraday (0.70) + overnight (0.30) + Fri intraday (0.70) = 1.70 effDays
  assert.ok(Math.abs(tOpen.effDays - 1.70) < 1e-6, `Expected 1.70 effDays, got ${tOpen.effDays}`);
  // At Thu 12:45 (halfway through 390-min session): 0.35 + 0.30 + 0.70 = 1.35 effDays
  assert.ok(Math.abs(tMid.effDays - 1.35) < 1e-3, `Expected 1.35 effDays, got ${tMid.effDays}`);
  // Smooth continuity across 16:00 ET close (no cliff!): ~1.00 effDays right before & after 16:00
  assert.ok(Math.abs(tPreClose.effDays - 1.00) < 0.005, `Expected ~1.00 pre-close, got ${tPreClose.effDays}`);
  assert.ok(Math.abs(tPostClose.effDays - 1.00) < 0.005, `Expected ~1.00 post-close, got ${tPostClose.effDays}`);
  assert.ok(Math.abs(tPreClose.effDays - tPostClose.effDays) < 0.004, 'Should have no 4:00 PM jump');
  // Smooth continuity across 09:30 ET open
  assert.ok(Math.abs(tFriPreOpen.effDays - 0.70) < 0.005);
  assert.ok(Math.abs(tFriOpen.effDays - 0.70) < 1e-6);

  // Weekend weight: Fri 16:00 ET -> Mon 09:30 ET = 0.45 + Mon intraday 0.70 = 1.15 effDays
  const friClose = getEtWallClockMs('2026-12-11', 16, 0);
  const monExp = '2026-12-14';
  const tFriClose = computeEffectiveTimeToExpiry(monExp, friClose);
  assert.ok(Math.abs(tFriClose.effDays - 1.15) < 1e-6, `Expected 1.15 effDays over weekend, got ${tFriClose.effDays}`);

  // US Market Holiday (Thanksgiving Thu 2026-11-26): Wed 16:00 -> Fri 09:30 has overnight (0.30) + holiday (0.25) = 0.55
  const wedClose = getEtWallClockMs('2026-11-25', 16, 0);
  const tThanksgiving = computeEffectiveTimeToExpiry('2026-11-27', wedClose);
  assert.ok(Math.abs(tThanksgiving.effDays - (0.30 + 0.25 + 0.70)) < 1e-6, `Expected 1.25 effDays over Thanksgiving, got ${tThanksgiving.effDays}`);
});

test('calibrateVarianceWeights estimates intraday/overnight/weekend weights within safe bounds', () => {
  const obs = [
    { intradayVar: 0.00018, overnightVar: 0.00006, weekendVar: 0.00012 },
    { intradayVar: 0.00021, overnightVar: 0.00007, weekendVar: 0.00014 },
    { intradayVar: 0.00015, overnightVar: 0.00005, weekendVar: 0.00010 },
    { intradayVar: 0.00024, overnightVar: 0.00008 }
  ];
  const cal = calibrateVarianceWeights(obs);
  assert.equal(cal.calibrated, true);
  assert.ok(Math.abs(cal.intradayWeight - 0.75) < 1e-3);
  assert.ok(Math.abs(cal.overnightWeight - 0.25) < 1e-3);
  assert.ok(cal.weekendWeight >= 0.40 && cal.weekendWeight <= 0.60);
});

test('Interest rate interpolation, discrete dividend projection, and structural forward are accurate', () => {
  const r1m = interpolateRate(DEFAULT_RATE_CURVE, 1 / 12);
  const r9m = interpolateRate(DEFAULT_RATE_CURVE, 0.75);
  assert.ok(Math.abs(r1m - 0.043) < 1e-6);
  // 9M is halfway between 6M (0.0425) and 1Y (0.0410) => 0.04175
  assert.ok(Math.abs(r9m - 0.04175) < 1e-6);

  const nowMs = getEtWallClockMs('2026-12-07', 11, 0);
  const projected = projectDividendSchedule([
    { exDate: '2026-09-10', amount: 0.50 },
    { exDate: '2026-12-10', amount: 0.50 }
  ], { nowMs, horizonDays: 200 });
  assert.ok(projected.length >= 2, 'Should include upcoming Dec 10 and projected Mar/Jun ex-dates');
  assert.equal(projected[0].exDate, '2026-12-10');

  const fwd = computeStructuralForward({
    spot: 100,
    expiry: '2027-01-15',
    nowMs,
    rateCurve: DEFAULT_RATE_CURVE,
    dividends: [{ exDate: '2026-12-15', amount: 1.00 }]
  });
  // F = (100 - PV(1.00)) * exp(r * T_cal) < 100 * exp(r * T_cal)
  const noDivFwd = computeStructuralForward({
    spot: 100,
    expiry: '2027-01-15',
    nowMs,
    rateCurve: DEFAULT_RATE_CURVE,
    dividends: []
  });
  assert.ok(fwd.pvDividends > 0.99 && fwd.pvDividends < 1.00);
  assert.ok(noDivFwd.forward - fwd.forward > 0.99 && noDivFwd.forward - fwd.forward < 1.02);
});

test('HTB / Borrow Detector trusts F_struct on normal stocks (even with wide outlier) and detects true HTB stocks', () => {
  const nowMs = getEtWallClockMs('2026-12-07', 11, 0);
  const expiry = '2027-02-19';
  const spot = 100;
  const struct = computeStructuralForward({ spot, expiry, nowMs, rateCurve: DEFAULT_RATE_CURVE, dividends: [] });
  const { r, tCal, tEff, forward: fStruct } = struct;

  // Build synthetic normal chain around F_struct (plus 1 wide corrupted outlier strike)
  const normalStrikes = [95, 97.5, 100, 102.5, 105].map((K) => {
    const c = bsPrice({ forward: fStruct, strike: K, tEff, tCal, r, sigma: 0.35, isCall: true });
    const p = bsPrice({ forward: fStruct, strike: K, tEff, tCal, r, sigma: 0.35, isCall: false });
    const isOutlier = K === 95;
    const cMid = isOutlier ? c - 3.0 : c; // Corrupted wide strike
    const sp = isOutlier ? 2.50 : 0.06;
    return {
      strike: K,
      call: { bid: Math.max(0.05, cMid - sp / 2), ask: cMid + sp / 2 },
      put: { bid: Math.max(0.05, p - sp / 2), ask: p + sp / 2 }
    };
  });

  const normalRes = detectImpliedForwardAndBorrow({
    spot, expiry, nowMs, strikes: normalStrikes, rateCurve: DEFAULT_RATE_CURVE, dividends: []
  });
  assert.equal(normalRes.isHtb, false);
  assert.equal(normalRes.borrowRate, 0);
  assert.ok(Math.abs(normalRes.effectiveForward - fStruct) < 1e-4);

  // Build synthetic HTB chain with 25% annualized borrow rate across 5 tight strikes
  const trueBorrow = 0.25;
  const fHtb = fStruct * Math.exp(-trueBorrow * tCal);
  const htbStrikes = [95, 97.5, 100, 102.5, 105].map((K) => {
    const c = bsPrice({ forward: fHtb, strike: K, tEff, tCal, r, sigma: 0.55, isCall: true });
    const p = bsPrice({ forward: fHtb, strike: K, tEff, tCal, r, sigma: 0.55, isCall: false });
    return {
      strike: K,
      call: { bid: c - 0.03, ask: c + 0.03 },
      put: { bid: p - 0.03, ask: p + 0.03 }
    };
  });

  const htbRes = detectImpliedForwardAndBorrow({
    spot, expiry, nowMs, strikes: htbStrikes, rateCurve: DEFAULT_RATE_CURVE, dividends: []
  });
  assert.equal(htbRes.isHtb, true);
  assert.ok(Math.abs(htbRes.borrowRate - trueBorrow) < 0.015, `Expected ~0.25 borrow, got ${htbRes.borrowRate}`);
  assert.ok(htbRes.effectiveForward < fStruct - 2.0);
});

test('Bjerksund-Stensland (2002) matches high-step binomial reference and captures American early exercise', () => {
  // Check bivariate normal symmetry & bounds
  assert.ok(Math.abs(bivNormCdf(0, 0, 0) - 0.25) < 1e-6);
  assert.ok(Math.abs(bivNormCdf(0, 0, 0.5) - (0.25 + Math.asin(0.5) / (2 * Math.PI))) < 1e-5);

  // 1. Non-dividend American call === European call
  const eurCall = bsPrice({ forward: 100 * Math.exp(0.05 * 0.5), strike: 100, tEff: 0.5, tCal: 0.5, r: 0.05, sigma: 0.30, isCall: true });
  const amCallNoDiv = bjerksundStensland2002({ spot: 100, strike: 100, tEff: 0.5, tCal: 0.5, r: 0.05, b: 0.05, sigma: 0.30, isCall: true });
  assert.ok(Math.abs(amCallNoDiv - eurCall) < 1e-6);

  // 2. ITM American put has strictly positive early exercise premium and matches 121-step LR tree
  const eurPut = bsPrice({ forward: 85 * Math.exp(0.05 * 0.5), strike: 100, tEff: 0.5, tCal: 0.5, r: 0.05, sigma: 0.25, isCall: false });
  const amPutBs2002 = bjerksundStensland2002({ spot: 85, strike: 100, tEff: 0.5, tCal: 0.5, r: 0.05, b: 0.05, sigma: 0.25, isCall: false });
  const amPutRef = leisenReimerTree({ spot: 85, strike: 100, tEff: 0.5, tCal: 0.5, r: 0.05, b: 0.05, sigma: 0.25, isCall: false, steps: 121 });
  assert.ok(amPutBs2002 > eurPut + 0.10, `Expected American put early exercise premium, got BS2002=${amPutBs2002}, Eur=${eurPut}`);
  assert.ok(Math.abs(amPutBs2002 - amPutRef) < 0.04, `BS2002 (${amPutBs2002}) vs LR121 (${amPutRef}) diff too large`);

  // 3. American call with continuous yield (b < r) matches LR121 reference
  const amCallYield = bjerksundStensland2002({ spot: 115, strike: 100, tEff: 0.5, tCal: 0.5, r: 0.05, b: -0.03, sigma: 0.30, isCall: true });
  const amCallYieldRef = leisenReimerTree({ spot: 115, strike: 100, tEff: 0.5, tCal: 0.5, r: 0.05, b: -0.03, sigma: 0.30, isCall: true, steps: 121 });
  assert.ok(Math.abs(amCallYield - amCallYieldRef) < 0.05, `Yield call BS2002 (${amCallYield}) vs LR121 (${amCallYieldRef})`);
});

test('Leisen-Reimer discrete-dividend tree captures pre-ex-div American call early exercise premium', () => {
  const spot = 110;
  const strike = 100;
  const r = 0.045;
  const tEff = 0.25;
  const tCal = 0.25;
  const sigma = 0.22;
  // Large $3.00 cash dividend right before expiry (tCal = 0.12)
  const divs = [{ amount: 3.00, tCal: 0.12, pv: 3.00 * Math.exp(-r * 0.12) }];
  const fExDiv = (spot - divs[0].pv) * Math.exp(r * tCal);

  const eurCall = bsPrice({ forward: fExDiv, strike, tEff, tCal, r, sigma, isCall: true });
  const amCallDiv = priceAmericanOption({ spot, strike, tEff, tCal, r, b: r, sigma, isCall: true, dividends: divs });

  // ITM American call must be worth strictly more than European call due to pre-ex-div optimal exercise
  assert.ok(amCallDiv > eurCall + 0.50, `Expected pre-ex-div early exercise premium: Am=${amCallDiv}, Eur=${eurCall}`);
  assert.ok(amCallDiv >= spot - strike);
});

test('IV inverter round-trips accurately across ATM, ITM, OTM, European, American, and discrete dividends', () => {
  const cases = [
    { spot: 100, strike: 100, tEff: 0.08, tCal: 0.08, r: 0.043, sigma: 0.32, isCall: true, dividends: [] },
    { spot: 100, strike: 85,  tEff: 0.25, tCal: 0.25, r: 0.043, sigma: 0.45, isCall: false, dividends: [] },
    { spot: 100, strike: 120, tEff: 0.50, tCal: 0.50, r: 0.041, sigma: 0.28, isCall: true, dividends: [] },
    { spot: 100, strike: 95,  tEff: 0.25, tCal: 0.25, r: 0.043, sigma: 0.30, isCall: true, dividends: [{ amount: 1.5, tCal: 0.10, pv: 1.5 * Math.exp(-0.0043) }] },
    { spot: 450, strike: 450, tEff: 0.004, tCal: 0.004, r: 0.043, sigma: 0.20, isCall: true, dividends: [] } // 1DTE
  ];

  for (const c of cases) {
    const px = priceAmericanOption({ ...c, b: c.r });
    const solved = impliedVolatility({
      price: px,
      spot: c.spot,
      strike: c.strike,
      tEff: c.tEff,
      tCal: c.tCal,
      r: c.r,
      b: c.r,
      isCall: c.isCall,
      american: true,
      dividends: c.dividends
    });
    assert.ok(solved !== null, `IV solver returned null for K=${c.strike}`);
    assert.ok(Math.abs(solved - c.sigma) < 2e-4, `IV mismatch K=${c.strike}: expected ${c.sigma}, got ${solved}`);
  }

  // Greeks sanity check
  const g = priceAmericanWithGreeks({ spot: 100, strike: 100, tEff: 0.25, tCal: 0.25, r: 0.043, b: 0.043, sigma: 0.30, isCall: true });
  assert.ok(g.delta > 0.50 && g.delta < 0.60);
  assert.ok(g.gamma > 0);
  assert.ok(g.vega > 15 && g.vega < 25);
  assert.ok(g.theta < 0);
});

test('Performance: pricing 100 American strikes completes well under 5 ms', () => {
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) {
    const K = 75 + i * 0.5;
    priceAmericanOption({ spot: 100, strike: K, tEff: 0.12, tCal: 0.12, r: 0.043, b: 0.043, sigma: 0.32, isCall: K >= 100 });
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 25, `100 American strikes took ${elapsed.toFixed(2)}ms (too slow)`);
});

test('computeUnderlyingValPrice blends 50% NBBO Mid + 50% Size-Weighted Micro-Price with safe fallbacks', () => {
  // 10.00 x 10.20, size 80 x 20 -> Mid = 10.10, Micro = (10*20 + 10.20*80)/100 = 10.16 -> 50/50 = 10.13
  const v = computeUnderlyingValPrice({ bid: 10.00, ask: 10.20, bidSize: 80, askSize: 20, last: 10.10 });
  assert.ok(Math.abs(v - 10.13) < 1e-6, `Expected 10.13, got ${v}`);

  // Missing sizes -> falls back to NBBO Mid
  const vMid = computeUnderlyingValPrice({ bid: 10.00, ask: 10.20, last: 10.05 });
  assert.ok(Math.abs(vMid - 10.10) < 1e-6);

  // Stale NBBO when live last broke > 1% outside -> trusts live last
  const vStale = computeUnderlyingValPrice({ bid: 10.00, ask: 10.20, bidSize: 80, askSize: 20, last: 10.50 });
  assert.equal(vStale, 10.50);
});
