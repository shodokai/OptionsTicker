import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RATE_CURVE,
  getEtWallClockMs,
  computeStructuralForward,
  priceAmericanOption
} from '../lib/pricing.js';
import {
  DEFAULT_SKEW_PARAMS,
  normalizedMoneyness,
  evaluateSkewVol,
  evaluateSkewShape,
  fitSkewFromChain,
  ExpirySkewState,
  TheoSurfaceManager
} from '../lib/skewModel.js';

function buildSyntheticChain({ spot, expiry, nowMs, params, spread = 0.06, strikeStep = 2.5, countEachSide = 8 }) {
  const struct = computeStructuralForward({ spot, expiry, nowMs, rateCurve: DEFAULT_RATE_CURVE, dividends: [] });
  const { forward, r, tEff, tCal } = struct;
  const center = Math.round(spot / strikeStep) * strikeStep;
  const strikes = [];
  for (let i = -countEachSide; i <= countEachSide; i++) {
    const K = Number((center + i * strikeStep).toFixed(2));
    if (K <= 0) continue;
    const x = normalizedMoneyness(K, forward, params.atmVol, tEff);
    const vol = evaluateSkewVol(x, params);
    const cMid = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: vol, isCall: true });
    const pMid = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: vol, isCall: false });
    const sp = Math.max(0.02, spread);
    strikes.push({
      strike: K,
      call: {
        bid: Math.max(0.02, Number((cMid - sp / 2).toFixed(3))),
        mid: Number(cMid.toFixed(3)),
        ask: Number((cMid + sp / 2).toFixed(3)),
        iv: Number((vol * 100).toFixed(2)),
        volume: 100
      },
      put: {
        bid: Math.max(0.02, Number((pMid - sp / 2).toFixed(3))),
        mid: Number(pMid.toFixed(3)),
        ask: Number((pMid + sp / 2).toFixed(3)),
        iv: Number((vol * 100).toFixed(2)),
        volume: 100
      }
    });
  }
  return { strikes, struct };
}

test('Decoupled tapered-wing skew surface has exact 0 opposite-wing distortion, C1 smoothness, and bounded caps', () => {
  const base = {
    ...DEFAULT_SKEW_PARAMS,
    atmVol: 0.30,
    dnSkew: 0.05,
    dnCurv: 0.015,
    dnCutoff: -2.0,
    dnCap: 0.35,
    upSkew: -0.02,
    upCurv: 0.010,
    upCutoff: 2.0,
    upCap: 0.30
  };

  // Exact decoupling: modifying put wing (dnSkew/dnCurv) causes exact 0.0 distortion for all x >= 0
  const bumpedPut = { ...base, dnSkew: 0.14, dnCurv: 0.04 };
  for (const x of [0, 0.25, 0.75, 1.5, 2.5, 4.0]) {
    assert.equal(evaluateSkewVol(x, bumpedPut), evaluateSkewVol(x, base), `Put change leaked to call side at x=${x}`);
  }
  assert.ok(evaluateSkewVol(-1.0, bumpedPut) > evaluateSkewVol(-1.0, base) + 0.08);

  // Exact decoupling: modifying call wing causes exact 0.0 distortion for all x <= 0
  const bumpedCall = { ...base, upSkew: 0.09, upCurv: 0.03 };
  for (const x of [0, -0.25, -0.75, -1.5, -2.5, -4.0]) {
    assert.equal(evaluateSkewVol(x, bumpedCall), evaluateSkewVol(x, base), `Call change leaked to put side at x=${x}`);
  }

  // C^1 continuity at put cutoff x = -2.0
  const eps = 1e-4;
  const vLeft = evaluateSkewShape(-2.0 - eps, base);
  const vAt = evaluateSkewShape(-2.0, base);
  const vRight = evaluateSkewShape(-2.0 + eps, base);
  assert.ok(Math.abs(vLeft - vAt) < 1e-4 && Math.abs(vRight - vAt) < 1e-4, 'Value continuous at cutoff');
  const slopeLeft = (vAt - vLeft) / eps;
  const slopeRight = (vRight - vAt) / eps;
  assert.ok(Math.abs(slopeLeft - slopeRight) < 1e-3, `Slope continuous at cutoff: ${slopeLeft} vs ${slopeRight}`);

  // Wing cap bounds far wings cleanly (never blows up at x = -10 or +10)
  const farPutVol = evaluateSkewVol(-10, base);
  assert.ok(farPutVol <= base.atmVol + base.dnCap + 0.02, `Far put vol ${farPutVol} exceeded cap`);
  assert.ok(farPutVol > evaluateSkewVol(-2.0, base));
});

test('Market chain fitter recovers synthetic skew accurately and ignores zero-bid / crossed / wide quotes', () => {
  const nowMs = getEtWallClockMs('2026-12-07', 11, 0);
  const expiry = '2027-01-15';
  const spot = 100;
  const trueParams = {
    ...DEFAULT_SKEW_PARAMS,
    atmVol: 0.34,
    dnSkew: 0.055,
    dnCurv: 0.012,
    upSkew: -0.018,
    upCurv: 0.009
  };

  const { strikes, struct } = buildSyntheticChain({ spot, expiry, nowMs, params: trueParams, spread: 0.04 });

  // Inject bad quotes: zero-bid on one strike, crossed quote on another
  strikes[1].put.bid = 0;
  strikes[1].put.ask = 0.20;
  strikes[strikes.length - 2].call.bid = 0.50;
  strikes[strikes.length - 2].call.ask = 0.40; // crossed!

  const fit = fitSkewFromChain({
    strikes,
    spot,
    forward: struct.forward,
    tEff: struct.tEff,
    tCal: struct.tCal,
    r: struct.r,
    b: struct.r,
    nowMs
  });

  assert.equal(fit.ok, true);
  assert.ok(fit.metrics.r2 > 0.96, `Expected R^2 > 0.96, got ${fit.metrics.r2}`);
  assert.ok(Math.abs(fit.params.atmVol - trueParams.atmVol) < 0.004, `ATM vol error: ${fit.params.atmVol} vs ${trueParams.atmVol}`);
  assert.ok(Math.abs(fit.params.dnSkew - trueParams.dnSkew) < 0.012, `dnSkew error: ${fit.params.dnSkew} vs ${trueParams.dnSkew}`);
  assert.ok(Math.abs(fit.params.upSkew - trueParams.upSkew) < 0.012, `upSkew error: ${fit.params.upSkew} vs ${trueParams.upSkew}`);
});

test('5-10 Fit Recency x Quality EWMA smooths single noisy snapshot flicker while tracking ATM level faster', () => {
  const nowMs = getEtWallClockMs('2026-12-07', 11, 0);
  const expiry = '2027-01-15';
  const spot = 100;
  const st = new ExpirySkewState('AAPL', expiry);

  const stableParams = { ...DEFAULT_SKEW_PARAMS, atmVol: 0.28, dnSkew: 0.045, dnCurv: 0.01, upSkew: -0.015, upCurv: 0.008 };
  for (let i = 0; i < 6; i++) {
    const { strikes } = buildSyntheticChain({ spot, expiry, nowMs: nowMs + i * 30000, params: stableParams, spread: 0.04 });
    st.ingestChainSnapshot({ strikes, spot, nowMs: nowMs + i * 30000 });
  }
  const stableDnSkew = st.marketAnchor.dnSkew;

  // Inject 1 wide/noisy snapshot with crazy put skew jump
  const noisyParams = { ...stableParams, atmVol: 0.31, dnSkew: 0.14 };
  const { strikes: noisyStrikes } = buildSyntheticChain({ spot, expiry, nowMs: nowMs + 7 * 30000, params: noisyParams, spread: 0.90 });
  st.ingestChainSnapshot({ strikes: noisyStrikes, spot, nowMs: nowMs + 7 * 30000 });

  // Relative shape should barely budge on 1 wide noisy snapshot!
  assert.ok(
    Math.abs(st.marketAnchor.dnSkew - stableDnSkew) < 0.015,
    `Shape should resist single noisy flicker: before=${stableDnSkew}, after=${st.marketAnchor.dnSkew}`
  );
  // Book stability should register the dispersion
  assert.ok(st.bookStability < 0.95);
});

test('Spot-Vol Slide lifts ATM vol on selloffs, softens on rallies, and stays sticky-delta when beta=0', () => {
  const nowMs = getEtWallClockMs('2026-12-07', 11, 0);
  const expiry = '2027-01-15';
  const st = new ExpirySkewState('SPY', expiry);
  const params = { ...DEFAULT_SKEW_PARAMS, atmVol: 0.22, spotVolBeta: 0.50, dnSkew: 0.06, upSkew: -0.02 };
  const { strikes } = buildSyntheticChain({ spot: 500, expiry, nowMs, params, strikeStep: 5 });
  st.ingestChainSnapshot({ strikes, spot: 500, nowMs });

  const atmBefore = st.modelParams.atmVol;
  // 2% selloff -> ATM vol lifts
  st.onSpotTick(490, nowMs + 1000);
  const atmAfterDrop = st.modelParams.atmVol;
  assert.ok(atmAfterDrop > atmBefore + 0.002, `Selloff should lift ATM vol: ${atmBefore} -> ${atmAfterDrop}`);

  // Rally back up -> ATM vol softens
  st.onSpotTick(505, nowMs + 2000);
  const atmAfterRally = st.modelParams.atmVol;
  assert.ok(atmAfterRally < atmAfterDrop, `Rally should soften ATM vol: ${atmAfterDrop} -> ${atmAfterRally}`);

  // Sticky-delta (beta = 0) -> exact 0 change in ATM vol on spot tick
  st.modelParams.spotVolBeta = 0;
  const atmSticky = st.modelParams.atmVol;
  st.onSpotTick(495, nowMs + 3000);
  assert.equal(st.modelParams.atmVol, atmSticky);
});

test('Pure 10-snapshot market-fit engine tracks rolling 10-fit anchor directly with no trade repricing and respects manual Exp pins', () => {
  const nowMs = getEtWallClockMs('2026-12-07', 11, 0);
  const expiry = '2027-01-15';
  const spot = 100;
  const st = new ExpirySkewState('NVDA', expiry);
  const mgr = new TheoSurfaceManager();

  // Confirm legacy direct trade-repricing APIs stay stripped out (Module 5 lives in a separate decaying overlay)
  assert.equal(typeof st.applyCleanTrade, 'undefined');
  assert.equal(typeof st.applyTermStructureSpillover, 'undefined');
  assert.equal(typeof mgr.onOptionTrade, 'function');

  // Feed 12 snapshots -> fitHistory caps cleanly at 10 and modelParams equals marketAnchor directly
  for (let i = 0; i < 12; i++) {
    const params = { ...DEFAULT_SKEW_PARAMS, atmVol: 0.36 + i * 0.002, dnSkew: 0.04, upSkew: -0.01 };
    const { strikes } = buildSyntheticChain({ spot, expiry, nowMs: nowMs + i * 10000, params, spread: 0.06 });
    st.ingestChainSnapshot({ strikes, spot, nowMs: nowMs + i * 10000 });
  }
  assert.equal(st.fitHistory.length, 10, 'fitHistory must cap at 10 snapshots');
  assert.deepEqual(st.modelParams, st.marketAnchor, 'Unpinned live modelParams must match 10-snapshot marketAnchor directly');

  // Verify Module 5 trade overlay NEVER mutates base marketAnchor or modelParams
  const anchorBefore = { ...st.marketAnchor };
  const modelBefore = { ...st.modelParams };
  st.ingestTradePrint({ strike: 100, type: 'C', price: 7.50, size: 200, bid: 7.40, ask: 7.50, conditionCode: 'ISOI' }, nowMs + 125000);
  assert.deepEqual(st.marketAnchor, anchorBefore, 'Module 5 trade overlay must never mutate base marketAnchor');
  assert.deepEqual(st.modelParams, modelBefore, 'Module 5 trade overlay must never mutate base modelParams');

  const v = st.getBlendedVol(100, nowMs + 130000);
  assert.equal(v.volBlended, v.volMarket, 'Blended vol must equal 10-snapshot marketAnchor when unpinned');
  assert.equal(v.confidence, 0);

  // Manual Exp override pins pricing across subsequent snapshots until resetManualParams()
  st.applyManualParams({ atmVolPct: 45.0 }, nowMs + 140000);
  assert.equal(st.manualPinned, true);
  const { strikes: nextStrikes } = buildSyntheticChain({
    spot, expiry, nowMs: nowMs + 150000, params: { ...DEFAULT_SKEW_PARAMS, atmVol: 0.35 }, spread: 0.06
  });
  st.ingestChainSnapshot({ strikes: nextStrikes, spot, nowMs: nowMs + 150000 });
  assert.equal(st.modelParams.atmVol, 0.45, 'Manual Exp pin must hold across snapshots');
  assert.equal(st.getBlendedVol(100, nowMs + 150000).confidence, 1);

  st.resetManualParams();
  assert.equal(st.manualPinned, false);
  assert.deepEqual(st.modelParams, st.marketAnchor, 'resetManualParams must revert directly to 10-snapshot marketAnchor');
});

test('Two-zone fitter protects core strikes (62.5/65/67.5) from 0.05x0.15 cabinet wing (75C) and preserves C^1 tail decoupling', () => {
  const nowMs = getEtWallClockMs('2026-12-08', 11, 0);
  const expiry = '2026-12-18'; // ~10 DTE (CYTK-style biotech)
  const spot = 60.0;
  const trueCore = {
    ...DEFAULT_SKEW_PARAMS,
    atmVol: 0.58,
    dnSkew: 0.045,
    dnCurv: 0.006,
    dnCutoff: -1.5,
    upSkew: -0.015,
    upCurv: 0.004,
    upCutoff: 1.5,
    dnTail: 0,
    upTail: 0
  };

  // Exact zero core bleed when upTail jumps +0.55 vol pts
  const withBigTail = { ...trueCore, upTail: 0.55 };
  for (const x of [-2.0, -1.0, 0, 0.35, 0.70, 1.0, 1.5]) {
    assert.equal(evaluateSkewVol(x, withBigTail), evaluateSkewVol(x, trueCore), `upTail leaked into core at x=${x}`);
  }
  assert.ok(evaluateSkewVol(2.2, withBigTail) > evaluateSkewVol(2.2, trueCore) + 0.10, 'upTail lifts outer wing beyond cutoff');
  // C^1 continuity across upCutoff = 1.5 with nonzero upTail
  const eps = 1e-4;
  const sL = (evaluateSkewShape(1.5, withBigTail) - evaluateSkewShape(1.5 - eps, withBigTail)) / eps;
  const sR = (evaluateSkewShape(1.5 + eps, withBigTail) - evaluateSkewShape(1.5, withBigTail)) / eps;
  assert.ok(Math.abs(sL - sR) < 1e-3, `C^1 slope mismatch at upCutoff with upTail: ${sL} vs ${sR}`);

  // Build realistic CYTK chain with liquid core strikes (52.5..67.5) + cabinet 0.05x0.15 wings at 75 and 80
  const struct = computeStructuralForward({ spot, expiry, nowMs, rateCurve: DEFAULT_RATE_CURVE, dividends: [] });
  const { forward, r, tEff, tCal } = struct;
  const strikeList = [52.5, 55, 57.5, 60, 62.5, 65, 67.5, 70, 75, 80];
  const strikes = strikeList.map(K => {
    const x = normalizedMoneyness(K, forward, trueCore.atmVol, tEff);
    const vol = evaluateSkewVol(x, trueCore);
    const cPx = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: vol, isCall: true });
    const pPx = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: vol, isCall: false });
    const sp = K >= 75 ? 0.10 : (K >= 67.5 ? 0.15 : 0.20);
    const cBid = K >= 75 ? 0.05 : Math.max(0.05, Number((cPx - sp / 2).toFixed(2)));
    const cAsk = K >= 75 ? 0.15 : Number((cPx + sp / 2).toFixed(2));
    return {
      strike: K,
      call: { bid: cBid, mid: Number(((cBid + cAsk) / 2).toFixed(3)), ask: cAsk, volume: 100 },
      put: {
        bid: Math.max(0.05, Number((pPx - 0.10).toFixed(2))),
        mid: Number(pPx.toFixed(3)),
        ask: Number((pPx + 0.10).toFixed(2)),
        volume: 100
      }
    };
  });

  const fit = fitSkewFromChain({ strikes, spot, forward, tEff, tCal, r, b: r, nowMs });
  assert.equal(fit.ok, true);

  // Verify 62.5, 65, 67.5 calls are NOT pushed above their asks by the 75C 0.05x0.15 cabinet quote!
  for (const K of [62.5, 65, 67.5]) {
    const row = strikes.find(s => s.strike === K);
    const x = normalizedMoneyness(K, forward, fit.params.atmVol, tEff);
    const fitVol = evaluateSkewVol(x, fit.params);
    const theo = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: fitVol, isCall: true });
    assert.ok(
      theo <= row.call.ask + 0.005 && theo >= row.call.bid - 0.005,
      `Strike ${K}C theo=${theo.toFixed(3)} violated market [${row.call.bid}, ${row.call.ask}]`
    );
  }
});

test('Thin-book chain with only 2 core strikes never dumps cabinet wings (0.05x0.25/0.35) into core fit or violates their asks', () => {
  const nowMs = getEtWallClockMs('2026-12-08', 11, 0);
  const expiry = '2026-12-18';
  const spot = 54.36;
  const forward = 54.42;
  const tEff = 8.67 / 252;
  const tCal = 10 / 365;
  const r = 0.043;

  // Exact live CYTK DEC26 scenario where only 2 non-cabinet core strikes exist (55P + 57.5C)
  // while 62.5C, 65C, 67.5C, 75C are all cabinet 0.05-bid quotes and 70C is 0.00 x 0.15
  const strikes = [
    { strike: 50, call: { bid: 3.70, ask: 6.40 }, put: { bid: 0.20, ask: 0.70 } },
    { strike: 52.5, call: { bid: 2.10, ask: 4.50 }, put: { bid: 0.20, ask: 1.90 } }, // wide -> rejected
    { strike: 55, call: { bid: 1.25, ask: 3.40 }, put: { bid: 1.95, ask: 2.50 } },
    { strike: 57.5, call: { bid: 0.60, ask: 0.90 }, put: { bid: 3.50, ask: 4.60 } },
    { strike: 60, call: { bid: 0.15, ask: 0.55 }, put: { bid: 4.50, ask: 7.00 } },
    { strike: 62.5, call: { bid: 0.05, ask: 0.35 }, put: { bid: 6.90, ask: 9.50 } },
    { strike: 65, call: { bid: 0.05, ask: 0.25 }, put: { bid: 9.30, ask: 12.00 } },
    { strike: 67.5, call: { bid: 0.05, ask: 0.25 }, put: { bid: 11.80, ask: 14.50 } },
    { strike: 70, call: { bid: 0.00, ask: 0.15 }, put: { bid: 14.30, ask: 17.10 } },
    { strike: 75, call: { bid: 0.05, ask: 0.30 }, put: { bid: 19.10, ask: 22.70 } }
  ];

  const fit = fitSkewFromChain({ strikes, spot, forward, tEff, tCal, r, b: r, nowMs });
  assert.equal(fit.ok, true);
  assert.ok(fit.params.upSkew < 0.03, `Cabinet wings should not blow up upSkew: ${fit.params.upSkew}`);

  // Every call from 57.5 through 75 must stay <= its Ask!
  for (const K of [57.5, 60, 62.5, 65, 67.5, 70, 75]) {
    const row = strikes.find(s => s.strike === K);
    const x = normalizedMoneyness(K, forward, fit.params.atmVol, tEff);
    const vol = evaluateSkewVol(x, fit.params);
    const theo = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: vol, isCall: true });
    assert.ok(
      theo <= row.call.ask + 0.005,
      `Thin-book strike ${K}C theo=${theo.toFixed(3)} exceeded Ask=${row.call.ask} (vol=${(vol * 100).toFixed(1)}%)`
    );
  }
});


