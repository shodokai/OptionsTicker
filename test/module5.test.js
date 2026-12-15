import test from 'node:test';
import assert from 'node:assert/strict';
import { priceAmericanOption } from '../lib/pricing.js';
import {
  computeDeltaMappingWeights,
  scoreOptionTrade,
  TradeFadeOverlay
} from '../lib/tradeFadeOverlay.js';

const COMMON = {
  spot: 100,
  forward: 100 * Math.exp(0.04 * (30 / 365)),
  tEff: 30 / 252,
  tCal: 30 / 365,
  r: 0.04,
  b: 0.04,
  baseVol: 0.35
};

function tradePxAtVol(strike, isCall, sigma) {
  return priceAmericanOption({
    spot: COMMON.spot,
    strike,
    tEff: COMMON.tEff,
    tCal: COMMON.tCal,
    r: COMMON.r,
    b: COMMON.b,
    sigma,
    isCall
  });
}

test('Module 5: OPRA filter rejects MLCT, floor cross, late, and cancelled prints while scoring lit sweeps highest', () => {
  const strike = 100;
  const richPx = tradePxAtVol(strike, true, 0.40); // +5 vol pts above base 35%
  const baseArgs = {
    baseVolAtStrike: COMMON.baseVol,
    spot: COMMON.spot,
    forward: COMMON.forward,
    strike,
    isCall: true,
    tEff: COMMON.tEff,
    tCal: COMMON.tCal,
    r: COMMON.r,
    b: COMMON.b
  };

  for (const badCode of ['MLCT', 'SLFT', 'LATE', 'CANC']) {
    const res = scoreOptionTrade({
      ...baseArgs,
      trade: { price: richPx, size: 200, bid: richPx - 0.10, ask: richPx, conditionCode: badCode }
    });
    assert.equal(res.eligible, false, `Expected ${badCode} to be rejected`);
  }

  const sweep = scoreOptionTrade({
    ...baseArgs,
    trade: { price: richPx, size: 100, bid: richPx - 0.10, ask: richPx, conditionCode: 'ISOI' }
  });
  const regular = scoreOptionTrade({
    ...baseArgs,
    trade: { price: richPx, size: 100, bid: richPx - 0.10, ask: richPx, conditionCode: 'AUTO' }
  });

  assert.equal(sweep.eligible, true);
  assert.equal(regular.eligible, true);
  assert.ok(sweep.toxicity > regular.toxicity, `Sweep toxicity (${sweep.toxicity}) should exceed regular (${regular.toxicity})`);
  assert.ok(Math.abs(sweep.residualVolPts - 5.0) < 0.15, `Expected ~+5.0v residual, got ${sweep.residualVolPts}v`);
});

test('Module 5: Minimum dollar-vega notional & 5-second rolling cluster accumulator ignore isolated noise and fire on clustered sweeps', () => {
  const overlay = new TradeFadeOverlay({
    symbol: 'NVDA',
    expiry: '2027-01-22',
    config: { minVegaNotional: 250, fullVegaNotional: 2500, windowMs: 5000 }
  });

  const t0 = 1_700_000_000_000;
  const richPx = tradePxAtVol(100, true, 0.39); // +4v above base 35%; vega ~ $13.70/contract
  const baseCall = {
    baseVolAtStrike: COMMON.baseVol,
    spot: COMMON.spot,
    forward: COMMON.forward,
    strike: 100,
    isCall: true,
    tEff: COMMON.tEff,
    tCal: COMMON.tCal,
    r: COMMON.r,
    b: COMMON.b
  };

  // Single 5-lot print (~$68.5 vega < $250) -> ACCUMULATED, zero fade!
  const r1 = overlay.ingestTrade({
    ...baseCall,
    trade: { price: richPx, size: 5, bid: richPx - 0.05, ask: richPx, conditionCode: 'ISOI' },
    nowMs: t0
  });
  assert.equal(r1.action, 'ACCUMULATED');
  assert.equal(r1.state.isActive, false);
  assert.equal(r1.state.atmShiftPts, 0);

  // Wait 6 seconds (> 5s window): first print expires, another 5-lot still does NOT trigger fade!
  const r2 = overlay.ingestTrade({
    ...baseCall,
    trade: { price: richPx, size: 5, bid: richPx - 0.05, ask: richPx, conditionCode: 'ISOI' },
    nowMs: t0 + 6000
  });
  assert.equal(r2.action, 'ACCUMULATED');
  assert.equal(r2.clusterPrints, 1, 'Expired print >5s old must have been pruned');
  assert.equal(r2.state.atmShiftPts, 0);

  // Now send 3 more 5-lot prints within 2 seconds (total 20 contracts * $13.7 = ~$274 >= $250) -> FADED!
  overlay.ingestTrade({
    ...baseCall,
    trade: { price: richPx, size: 5, bid: richPx - 0.05, ask: richPx, conditionCode: 'ISOI' },
    nowMs: t0 + 7000
  });
  overlay.ingestTrade({
    ...baseCall,
    trade: { price: richPx, size: 5, bid: richPx - 0.05, ask: richPx, conditionCode: 'ISOI' },
    nowMs: t0 + 7500
  });
  const rTrigger = overlay.ingestTrade({
    ...baseCall,
    trade: { price: richPx, size: 5, bid: richPx - 0.05, ask: richPx, conditionCode: 'ISOI' },
    nowMs: t0 + 8000
  });
  assert.equal(rTrigger.action, 'FADED');
  assert.equal(rTrigger.fadeEvent.clusterPrints, 4);
  assert.ok(rTrigger.state.isActive, 'Overlay should be active after cluster crosses vega notional threshold');
  assert.ok(rTrigger.state.atmShiftPts > 0.2, `Expected positive ATM fade, got ${rTrigger.state.atmShiftPts}v`);
  assert.equal(rTrigger.state.pendingBuckets.ATM, 0, 'Consumed cluster must be cleared to prevent double counting');
});

test('Module 5: Delta mapping routes ATM sweeps to ATM vol and OTM put sweeps to Put Wing with exact 0 opposite-wing bleed', () => {
  const mAtm = computeDeltaMappingWeights(0.50);
  const mWing = computeDeltaMappingWeights(0.15);
  assert.ok(mAtm.wAtm > 0.99 && mAtm.wWing < 0.01);
  assert.ok(mWing.wWing > 0.80 && mWing.wAtm < 0.20);

  const overlay = new TradeFadeOverlay({
    symbol: 'CYTK',
    expiry: '2027-01-15',
    config: { minVegaNotional: 200, fullVegaNotional: 1000 }
  });
  const t0 = 1_700_000_000_000;

  // 85 Put (~15D OTM put) swept +6 vol pts above base 35%
  const putRichPx = tradePxAtVol(85, false, 0.41);
  const res = overlay.ingestTrade({
    trade: { price: putRichPx, size: 150, bid: putRichPx - 0.05, ask: putRichPx, conditionCode: 'ISOI' },
    baseVolAtStrike: COMMON.baseVol,
    spot: COMMON.spot,
    forward: COMMON.forward,
    strike: 85,
    isCall: false,
    tEff: COMMON.tEff,
    tCal: COMMON.tCal,
    r: COMMON.r,
    b: COMMON.b,
    nowMs: t0
  });

  assert.equal(res.action, 'FADED');
  assert.equal(res.fadeEvent.bucket, 'PUT_WING');
  assert.ok(res.state.putWingShiftPts > res.state.atmShiftPts * 3,
    `OTM put sweep should map predominantly to Put Wing (${res.state.putWingShiftPts}v vs ATM ${res.state.atmShiftPts}v)`);
  assert.equal(res.state.callWingShiftPts, 0, 'Put wing sweep must have exact 0 bleed to Call Wing');

  // Verify additive shift at put strike vs call strike
  const shift85 = overlay.getFlowVolAtStrike({ strike: 85, forward: COMMON.forward, baseVol: 0.35, nowMs: t0 });
  const shift115 = overlay.getFlowVolAtStrike({ strike: 115, forward: COMMON.forward, baseVol: 0.35, nowMs: t0 });
  assert.ok(shift85.shiftVolPts > shift115.shiftVolPts + 0.5,
    `Put strike shift (${shift85.shiftVolPts}v) should significantly exceed upside call strike shift (${shift115.shiftVolPts}v)`);
  assert.equal(shift115.shiftVolPts, res.state.atmShiftPts,
    'Upside strike shift should equal pure ATM shift only (exact 0 wing bleed)');
});

test('Module 5: Exponential decay exp(-dt / tau) smoothly returns Flow-Adjusted Vol back to Base Surface', () => {
  const overlay = new TradeFadeOverlay({
    symbol: 'AAPL',
    expiry: '2027-01-22',
    config: { minVegaNotional: 100, fullVegaNotional: 1000, tauAtmSec: 40, tauWingSec: 80 }
  });
  const t0 = 1_700_000_000_000;
  const richPx = tradePxAtVol(100, true, 0.42); // +7v sweep at ATM

  const r0 = overlay.ingestTrade({
    trade: { price: richPx, size: 100, bid: richPx - 0.05, ask: richPx, conditionCode: 'ISOI' },
    baseVolAtStrike: COMMON.baseVol,
    spot: COMMON.spot,
    forward: COMMON.forward,
    strike: 100,
    isCall: true,
    tEff: COMMON.tEff,
    tCal: COMMON.tCal,
    r: COMMON.r,
    b: COMMON.b,
    nowMs: t0
  });
  assert.equal(r0.action, 'FADED');
  const peakAtm = r0.state.atmShiftVol;
  assert.ok(peakAtm > 0.01);

  // After exactly 1 tau (40s), shift must be peak / e (~36.79%)
  const st1Tau = overlay.getState(t0 + 40_000);
  const ratio = st1Tau.atmShiftVol / peakAtm;
  assert.ok(Math.abs(ratio - Math.exp(-1)) < 0.005, `Expected 1/e decay (~0.3679), got ${ratio.toFixed(4)}`);

  // After 10 tau (400s), shift prunes cleanly back to exact 0
  const stDone = overlay.getState(t0 + 400_000);
  assert.equal(stDone.isActive, false);
  assert.equal(stDone.atmShiftVol, 0);
  const flowEnd = overlay.getFlowVolAtStrike({ strike: 100, forward: COMMON.forward, baseVol: 0.35, nowMs: t0 + 400_000 });
  assert.equal(flowEnd.flowVol, 0.35);
});
