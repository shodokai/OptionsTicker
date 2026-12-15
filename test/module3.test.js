import test from 'node:test';
import assert from 'node:assert/strict';
import { priceAmericanOption, computeEffectiveTimeToExpiry } from '../lib/pricing.js';
import { normalizeUnderlyingAnchor, normalizeOptionChainQuotes } from '../lib/marketDataNorm.js';
import { runImpliedForwardAndExerciseEngine } from '../lib/impliedForward.js';
import {
  sanitizeRawSviParams,
  evalTotalVariance,
  sviToJumpWings,
  checkStaticArbitrage,
  checkCalendarArbitrage,
  fitBaseVolSurface
} from '../lib/baseVolSurface.js';

function runPipelineM123({ strikes, spot = 100, expiry, nowMs, rateCurve }) {
  const anchor = normalizeUnderlyingAnchor({
    bid: spot - 0.01,
    ask: spot + 0.01,
    bidSize: 100,
    askSize: 100,
    last: spot,
    tsMs: nowMs,
    nowMs
  });
  const norm = normalizeOptionChainQuotes(strikes, { nowMs });
  const m2 = runImpliedForwardAndExerciseEngine({
    normalizedStrikes: norm.normalizedStrikes,
    spot: anchor.price,
    expiry,
    nowMs,
    rateCurve
  });
  const fit = fitBaseVolSurface({
    strikes: m2.strikes,
    forward: m2.forward.fImplied,
    tEff: m2.forward.tEff,
    tCal: m2.forward.tCal,
    r: m2.forward.r,
    expiry
  });
  return { anchor, norm, m2, fit };
}

function buildSyntheticAmericanChain({
  spot = 100,
  expiry = '2026-06-19',
  nowMs = Date.parse('2026-03-19T14:30:00Z'),
  r = 0.045,
  tEff = 63 / 252,
  tCal = 92 / 365,
  trueParams,
  strikes = [75, 80, 85, 90, 95, 97.5, 100, 102.5, 105, 110, 115, 120, 125],
  relSpread = 0.02,
  minSpread = 0.04,
  overrides = {}
}) {
  const F = spot * Math.exp(r * tCal);
  return strikes.map(K => {
    const k = Math.log(K / F);
    const ev = evalTotalVariance(trueParams, k, tEff);
    const sig = ev.sigma;

    const cMid = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: sig, isCall: true });
    const pMid = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: sig, isCall: false });

    const cSpd = Math.max(minSpread, cMid * relSpread);
    const pSpd = Math.max(minSpread, pMid * relSpread);

    const row = {
      strike: K,
      call: {
        bid: Math.max(0.01, Number((cMid - cSpd / 2).toFixed(3))),
        ask: Number((cMid + cSpd / 2).toFixed(3)),
        bidSize: 50,
        askSize: 50,
        tsMs: nowMs
      },
      put: {
        bid: Math.max(0.01, Number((pMid - pSpd / 2).toFixed(3))),
        ask: Number((pMid + pSpd / 2).toFixed(3)),
        bidSize: 50,
        askSize: 50,
        tsMs: nowMs
      }
    };

    if (overrides[K]) {
      if (overrides[K].call) row.call = { ...row.call, ...overrides[K].call };
      if (overrides[K].put) row.put = { ...row.put, ...overrides[K].put };
    }
    return row;
  });
}

test('Module 3: end-to-end M1->M2->M3 accurately recovers synthetic 5-param equity wing smile with 100% channel fit and 0 arbitrage', () => {
  const nowMs = Date.parse('2026-03-19T14:30:00Z');
  const expiry = '2026-06-19';
  const rateCurve = { points: [{ tenorYears: 0.25, rate: 0.045 }, { tenorYears: 1.0, rate: 0.045 }] };

  // Realistic equity smile: ~34% ATM, strong put skew, gentle call wing
  const trueParams = sanitizeRawSviParams({
    wMin: 0.025,
    b: 0.14,
    rho: -0.68,
    m: 0.04,
    s: 0.16
  });

  const { tEff, tCal } = computeEffectiveTimeToExpiry(expiry, nowMs);
  const strikes = buildSyntheticAmericanChain({
    spot: 100,
    expiry,
    nowMs,
    r: 0.045,
    tEff,
    tCal,
    trueParams
  });

  const { fit } = runPipelineM123({ strikes, spot: 100, expiry, nowMs, rateCurve });

  assert.equal(fit.ok, true);
  assert.equal(fit.metrics.insideChannelPct, 100);
  assert.equal(fit.metrics.outsideRmseVolPts, 0);
  assert.ok(fit.metrics.midRmseVolPts < 0.25, `Expected mid RMSE < 0.25 vol pts, got ${fit.metrics.midRmseVolPts}`);
  assert.equal(fit.arbitrage.ok, true);
  assert.equal(fit.arbitrage.butterflyOk, true);
  assert.equal(fit.arbitrage.verticalOk, true);
  assert.equal(fit.arbitrage.leeOk, true);

  const trueWings = sviToJumpWings(trueParams, tEff);
  assert.ok(Math.abs(fit.wings.atmVolPct - trueWings.atmVolPct) < 0.20,
    `ATM vol mismatch: fit ${fit.wings.atmVolPct}% vs true ${trueWings.atmVolPct}%`);
  assert.ok(fit.wings.atmSkew < 0, 'Equity smile must have negative ATM skew');
  assert.ok(fit.wings.putWing > fit.wings.callWing, 'Put wing slope should exceed call wing slope');
  assert.ok(fit.fitMs < 50, `Expected fast fit, took ${fit.fitMs} ms`);
});

test('Module 3: Bid-Ask Channel Objective ignores wide noisy mid distortion when tight quotes anchor the smile', () => {
  const nowMs = Date.parse('2026-03-19T14:30:00Z');
  const expiry = '2026-06-19';
  const rateCurve = { points: [{ tenorYears: 0.25, rate: 0.045 }, { tenorYears: 1.0, rate: 0.045 }] };
  const trueParams = sanitizeRawSviParams({ wMin: 0.022, b: 0.11, rho: -0.55, m: 0.02, s: 0.18 });

  const { tEff, tCal } = computeEffectiveTimeToExpiry(expiry, nowMs);

  // Give 115 Call a wide (but Module 1 valid) spread whose mid is inflated well above true (~1.20 -> 1.70)
  const strikes = buildSyntheticAmericanChain({
    spot: 100,
    expiry,
    nowMs,
    r: 0.045,
    tEff,
    tCal,
    trueParams,
    relSpread: 0.015,
    minSpread: 0.03,
    overrides: {
      115: { call: { bid: 1.10, ask: 1.90 } } // relSpread ~53% (< M1 60% cap), mid 1.50 inflated vs true
    }
  });

  const { fit } = runPipelineM123({ strikes, spot: 100, expiry, nowMs, rateCurve });

  assert.equal(fit.ok, true);
  assert.equal(fit.arbitrage.ok, true);
  // True ATM vol must stay anchored within 0.25 vol pts despite the wide 115C distortion
  const trueAtm = sviToJumpWings(trueParams, tEff).atmVolPct;
  assert.ok(Math.abs(fit.wings.atmVolPct - trueAtm) < 0.25,
    `Wide 115C pulled ATM vol: got ${fit.wings.atmVolPct}% vs true ${trueAtm}%`);
  // Fitted vol at 115 should sit comfortably inside [bidIv, askIv] and stay anchored to true curve rather than chasing displaced mid
  const diag115 = fit.strikeDiagnostics.find(d => d.strike === 115 && d.side === 'C');
  assert.ok(diag115, '115C diagnostic should exist');
  assert.equal(diag115.insideChannel, true);
  const true115IvPct = evalTotalVariance(trueParams, diag115.k, tEff).sigma * 100;
  assert.ok(Math.abs(diag115.midIvPct - true115IvPct) > 1.0,
    `Test setup: wide 115C mid (${diag115.midIvPct}%) should be displaced from true (${true115IvPct.toFixed(2)}%)`);
  assert.ok(Math.abs(diag115.fitIvPct - true115IvPct) < 0.35,
    `Fit should recover true 115C vol (${true115IvPct.toFixed(2)}%) rather than chasing wide mid (${diag115.midIvPct}%), got ${diag115.fitIvPct}%`);
});

test('Module 3: No-arbitrage guardrail enforces butterfly convexity (g >= 0) and vertical monotonicity even on spiked quotes', () => {
  const nowMs = Date.parse('2026-03-19T14:30:00Z');
  const expiry = '2026-06-19';
  const rateCurve = { points: [{ tenorYears: 0.25, rate: 0.045 }, { tenorYears: 1.0, rate: 0.045 }] };
  const trueParams = sanitizeRawSviParams({ wMin: 0.020, b: 0.12, rho: -0.60, m: 0.02, s: 0.15 });

  const { tEff, tCal } = computeEffectiveTimeToExpiry(expiry, nowMs);

  // Inject an extreme arbitrageable butterfly kink at K=90 (put priced absurdly cheap relative to 85 & 95)
  const strikes = buildSyntheticAmericanChain({
    spot: 100,
    expiry,
    nowMs,
    r: 0.045,
    tEff,
    tCal,
    trueParams,
    overrides: {
      90: { put: { bid: 0.80, ask: 0.90 } }
    }
  });

  const { fit } = runPipelineM123({ strikes, spot: 100, expiry, nowMs, rateCurve });

  assert.equal(fit.ok, true);
  assert.equal(fit.arbitrage.ok, true, `Expected arbitrage-free surface, got ${JSON.stringify(fit.arbitrage)}`);
  assert.ok(fit.arbitrage.minButterflyG >= 0, `minButterflyG must be >= 0, got ${fit.arbitrage.minButterflyG}`);
  assert.equal(fit.arbitrage.verticalViolations, 0);
  assert.equal(fit.arbitrage.discreteButterflyViolations, 0);
  assert.ok(fit.arbitrage.leeMaxSlope < 2.0);
});

test('Module 3: Calendar arbitrage checker passes valid term structure and detects variance inversion', () => {
  const near = {
    expiry: '2026-04-17',
    tEff: 21 / 252,
    params: sanitizeRawSviParams({ wMin: 0.010, b: 0.06, rho: -0.5, m: 0.01, s: 0.14 })
  };
  const farValid = {
    expiry: '2026-06-19',
    tEff: 63 / 252,
    params: sanitizeRawSviParams({ wMin: 0.025, b: 0.10, rho: -0.5, m: 0.01, s: 0.18 })
  };
  const farInverted = {
    expiry: '2026-06-19',
    tEff: 63 / 252,
    params: sanitizeRawSviParams({ wMin: 0.007, b: 0.04, rho: -0.5, m: 0.01, s: 0.18 })
  };

  const okRes = checkCalendarArbitrage([near, farValid]);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.violations.length, 0);

  const badRes = checkCalendarArbitrage([near, farInverted]);
  assert.equal(badRes.ok, false);
  assert.equal(badRes.violations.length, 1);
  assert.ok(badRes.violations[0].worstVarianceGap < 0);
});

test('Module 3: Static arbitrage checker independently detects artificially broken high-slope SVI parameters', () => {
  // Artificially construct a near-kink parameter set with tiny s & steep b to verify checker catches butterfly arb
  const broken = { a: 0.002, b: 0.90, rho: -0.95, m: 0.0, s: 0.003, wMin: 0.002 + 0.90 * 0.003 * Math.sqrt(1 - 0.95 * 0.95) };
  const arb = checkStaticArbitrage({ params: broken, forward: 100, tEff: 0.10, tCal: 0.10, r: 0.04 });
  assert.equal(arb.ok, false);
  assert.equal(arb.butterflyOk, false);
  assert.ok(arb.minButterflyG < 0);
});
