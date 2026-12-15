import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeRawSviParams,
  sviToJumpWings,
  checkStaticArbitrage
} from '../lib/baseVolSurface.js';
import {
  computeAdaptiveAlpha,
  applySpotVolBackbone,
  AdaptiveSurfaceTracker
} from '../lib/adaptiveSurface.js';

function makeFit({ atmVol = 0.40, b = 0.10, rho = -0.60, m = 0.02, s = 0.16, tEff = 30 / 252, forward = 100, quotesUsed = 30, insideChannelPct = 100, outsideRmseVolPts = 0 }) {
  const targetW0 = atmVol * atmVol * tEff;
  const sqrt0 = Math.sqrt(m * m + s * s);
  const sqrtR = Math.sqrt(Math.max(1e-8, 1 - rho * rho));
  const a = targetW0 - b * (-rho * m + sqrt0);
  const wMin = Math.max(1e-5, a + b * s * sqrtR);
  const params = sanitizeRawSviParams({ wMin, b, rho, m, s });
  return {
    ok: true,
    expiry: '2027-01-15',
    forward,
    tEff,
    params,
    wings: sviToJumpWings(params, tEff),
    arbitrage: checkStaticArbitrage({ params, forward, tEff, r: 0.04 }),
    metrics: { quotesUsed, insideChannelPct, outsideRmseVolPts }
  };
}

test('Module 4: Biotech-aware Adaptive EMA updates chronically wide tickers normally but freezes (alpha=0) on sudden spread blowout', () => {
  const tracker = new AdaptiveSurfaceTracker({ symbol: 'CYTK', expiry: '2027-01-15', beta: 0.5 });
  const t0 = Date.parse('2026-12-15T15:00:00Z');

  // Seed chronically wide biotech at 24% normal medianRelSpread and 60% ATM vol
  const fit0 = makeFit({ atmVol: 0.60, b: 0.06, rho: -0.35, forward: 50.8, quotesUsed: 24 });
  tracker.ingestSurfaceFit({
    fit: fit0,
    chainStats: { medianRelSpread: 0.24, validQuotes: 24, chainQuality: 0.42 },
    spot: 50.6,
    nowMs: t0
  });

  // Step 1: Normal chronically wide update (still 25% relSpread) with real +3v vol move -> MUST update smoothly!
  const fit1 = makeFit({ atmVol: 0.63, b: 0.06, rho: -0.35, forward: 50.8, quotesUsed: 24 });
  const st1 = tracker.ingestSurfaceFit({
    fit: fit1,
    chainStats: { medianRelSpread: 0.25, validQuotes: 24, chainQuality: 0.41 },
    spot: 50.6,
    nowMs: t0 + 10_000
  });
  assert.equal(st1.adaptive.isFrozen, false);
  assert.ok(st1.adaptive.alphaLevel > 0.25, `Chronically wide biotech should still update cleanly, got alphaLevel=${st1.adaptive.alphaLevel}`);
  assert.ok(st1.baseWings.atmVolPct > 60.8 && st1.baseWings.atmVolPct < 62.5,
    `Expected smooth EMA move between 60% and 63%, got ${st1.baseWings.atmVolPct}%`);

  const preBlowoutAtm = st1.baseWings.atmVolPct;

  // Step 2: Sudden spread blowout (25% -> 85%, spreadRatio ~3.5x) with garbage 88% vol spike -> MUST freeze (alpha = 0)!
  const fitBlowout = makeFit({ atmVol: 0.88, b: 0.25, rho: 0.50, forward: 50.8, quotesUsed: 20 });
  const st2 = tracker.ingestSurfaceFit({
    fit: fitBlowout,
    chainStats: { medianRelSpread: 0.85, validQuotes: 20, chainQuality: 0.10 },
    spot: 50.6,
    nowMs: t0 + 20_000
  });
  assert.equal(st2.adaptive.isFrozen, true);
  assert.equal(st2.adaptive.freezeReason, 'SPREAD_BLOWOUT');
  assert.equal(st2.adaptive.alphaLevel, 0);
  assert.equal(st2.adaptive.alphaShape, 0);
  assert.equal(st2.baseWings.atmVolPct, preBlowoutAtm, 'Frozen surface must remain completely untouched');
});

test('Module 4: Adaptive EMA freezes (alpha=0) when market makers pull quotes across the chain', () => {
  const tracker = new AdaptiveSurfaceTracker({ symbol: 'NVDA', expiry: '2027-01-22' });
  const t0 = Date.parse('2026-12-15T15:00:00Z');

  tracker.ingestSurfaceFit({
    fit: makeFit({ atmVol: 0.55, forward: 123, quotesUsed: 48 }),
    chainStats: { medianRelSpread: 0.04, validQuotes: 48, chainQuality: 0.82 },
    spot: 122.5,
    nowMs: t0
  });

  const beforeAtm = tracker.getState().baseWings.atmVolPct;

  // Market makers pull 75% of quotes (48 -> 12) right before news
  const stPulled = tracker.ingestSurfaceFit({
    fit: makeFit({ atmVol: 0.72, forward: 123, quotesUsed: 12 }),
    chainStats: { medianRelSpread: 0.045, validQuotes: 12, chainQuality: 0.75 },
    spot: 122.5,
    nowMs: t0 + 10_000
  });

  assert.equal(stPulled.adaptive.isFrozen, true);
  assert.equal(stPulled.adaptive.freezeReason, 'QUOTES_PULLED');
  assert.equal(stPulled.adaptive.alphaLevel, 0);
  assert.equal(stPulled.baseWings.atmVolPct, beforeAtm);
});

test('Module 4: Split EMA speed tracks ATM vol level faster than wing shape while preserving static no-arbitrage', () => {
  const tracker = new AdaptiveSurfaceTracker({ symbol: 'AAPL', expiry: '2027-01-22' });
  const t0 = Date.parse('2026-12-15T15:00:00Z');

  const fit0 = makeFit({ atmVol: 0.25, b: 0.06, rho: -0.50, forward: 332, quotesUsed: 30 });
  tracker.ingestSurfaceFit({
    fit: fit0,
    chainStats: { medianRelSpread: 0.05, validQuotes: 30, chainQuality: 0.80 },
    spot: 330,
    nowMs: t0
  });

  const fitShift = makeFit({ atmVol: 0.35, b: 0.14, rho: -0.75, forward: 332, quotesUsed: 30 });
  const st = tracker.ingestSurfaceFit({
    fit: fitShift,
    chainStats: { medianRelSpread: 0.05, validQuotes: 30, chainQuality: 0.80 },
    spot: 330,
    nowMs: t0 + 10_000
  });

  assert.ok(st.adaptive.alphaLevel > st.adaptive.alphaShape * 1.8,
    `Level speed (${st.adaptive.alphaLevel}) must be meaningfully faster than shape speed (${st.adaptive.alphaShape})`);

  // Verify fractional progress of ATM variance vs b
  const levelFrac = (st.baseWings.atmVar - fit0.wings.atmVar) / (fitShift.wings.atmVar - fit0.wings.atmVar);
  const shapeFrac = (st.baseParams.b - fit0.params.b) / (fitShift.params.b - fit0.params.b);
  assert.ok(levelFrac > shapeFrac + 0.12, `Expected levelFrac (${levelFrac.toFixed(3)}) > shapeFrac (${shapeFrac.toFixed(3)})`);

  const arb = checkStaticArbitrage({ params: st.baseParams, forward: 332, tEff: st.tEff, r: 0.04 });
  assert.equal(arb.ok, true);
});

test('Module 4: Spot-Vol Backbone (beta) lifts ATM vol on selloffs, softens on rallies, honors sticky-delta (beta=0) and sticky-strike (beta=1)', () => {
  const fit0 = makeFit({ atmVol: 0.30, b: 0.10, rho: -0.70, m: 0.01, s: 0.15, forward: 100.5, tEff: 30 / 252 });
  assert.ok(fit0.wings.atmSkew < -0.10, 'Test requires negative equity skew');

  // 1) beta = 0.5 hybrid: -3% selloff lifts ATM vol, +3% rally softens ATM vol
  const selloff = applySpotVolBackbone({
    baseParams: fit0.params,
    refSpot: 100,
    liveSpot: 97,
    refForward: 100.5,
    tEff: fit0.tEff,
    beta: 0.5
  });
  const rally = applySpotVolBackbone({
    baseParams: fit0.params,
    refSpot: 100,
    liveSpot: 103,
    refForward: 100.5,
    tEff: fit0.tEff,
    beta: 0.5
  });
  assert.ok(selloff.atmVolShiftPts > 0.3, `Selloff must lift ATM vol, got ${selloff.atmVolShiftPts}v`);
  assert.ok(rally.atmVolShiftPts < -0.3, `Rally must soften ATM vol, got ${rally.atmVolShiftPts}v`);
  assert.ok(selloff.dSigmaDSpot < 0, 'Negative equity skew implies dSigma/dS < 0 for shadow delta');

  // 2) beta = 0 (Sticky-Delta): ATM vol at k=0 stays exact 0 shift on spot moves
  const stickyDelta = applySpotVolBackbone({
    baseParams: fit0.params,
    refSpot: 100,
    liveSpot: 95,
    refForward: 100.5,
    tEff: fit0.tEff,
    beta: 0
  });
  assert.equal(stickyDelta.atmVolShiftPts, 0);
  assert.equal(stickyDelta.dSigmaDSpot, 0);

  // 3) beta = 1 (Sticky-Strike): fixed-strike vol at K = 100.5 stays nearly invariant on a -1% tick
  const tracker = new AdaptiveSurfaceTracker({ symbol: 'SPY', expiry: '2027-01-15', beta: 1.0 });
  tracker.ingestSurfaceFit({
    fit: fit0,
    chainStats: { medianRelSpread: 0.02, validQuotes: 40, chainQuality: 0.90 },
    spot: 100,
    nowMs: 1_000_000
  });
  const volAt100Before = tracker.evaluateAtStrike(100.5).sigma;
  const tStart = performance.now();
  tracker.onUnderlyingTick({ liveSpot: 99.0, nowMs: 1_000_100 });
  const tickMs = performance.now() - tStart;
  const volAt100After = tracker.evaluateAtStrike(100.5).sigma;

  assert.ok(Math.abs(volAt100After - volAt100Before) < 0.0025,
    `Sticky-strike (beta=1) should keep K=100.5 vol nearly invariant: before ${(volAt100Before * 100).toFixed(2)}% vs after ${(volAt100After * 100).toFixed(2)}%`);
  assert.ok(tickMs < 2.0, `Backbone tick should be instantaneous (< 2ms), took ${tickMs.toFixed(3)}ms`);
});
