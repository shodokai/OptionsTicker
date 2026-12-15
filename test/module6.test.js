import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { priceAmericanOption, computeEffectiveTimeToExpiry } from '../lib/pricing.js';
import {
  computeExecutionCost,
  computeContractTheoStack,
  InstitutionalPricingEngine
} from '../lib/theoStack.js';
import {
  runMarkoutBacktest,
  runParameterSweep
} from '../lib/markoutBacktester.js';
import {
  TickRecorder,
  loadNdjsonEvents
} from '../lib/tickRecorder.js';

function makeChainAtVol({ spot = 100, expiry = '2027-01-15', nowMs, r = 0.04, baseVol = 0.40, skewSlope = -0.15, spread = 0.08 }) {
  const { tEff, tCal } = computeEffectiveTimeToExpiry(expiry, nowMs);
  const F = spot * Math.exp(r * tCal);
  const strikes = [85, 90, 95, 97.5, 100, 102.5, 105, 110, 115];
  return strikes.map(K => {
    const k = Math.log(K / F);
    const sig = Math.max(0.08, baseVol + skewSlope * k + 0.15 * k * k);
    const c = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: sig, isCall: true });
    const p = priceAmericanOption({ spot, strike: K, tEff, tCal, r, b: r, sigma: sig, isCall: false });
    return {
      strike: K,
      call: { bid: Math.max(0.02, Number((c - spread / 2).toFixed(3))), ask: Number((c + spread / 2).toFixed(3)), bidSize: 40, askSize: 40 },
      put: { bid: Math.max(0.02, Number((p - spread / 2).toFixed(3))), ask: Number((p + spread / 2).toFixed(3)), bidSize: 40, askSize: 40 }
    };
  });
}

test('Module 6: Theo Output Stack produces 4 distinct numbers (Market Theo, Flow-Adj Theo, Reservation Value, Execution Cost) + biotech short-tail reserve', () => {
  const tEff = 30 / 252;
  const tCal = 30 / 365;
  const r = 0.04;
  const F = 100 * Math.exp(r * tCal);

  // 1) ATM Call with +2.5v flow fade, long portfolio vega (+$4000 -> shifts reservation down), and $0.10 wide stock
  const atm = computeContractTheoStack({
    strike: 100,
    isCall: true,
    spot: 100,
    forward: F,
    tEff,
    tCal,
    r,
    b: r,
    baseVol: 0.40,
    flowVol: 0.425,
    dSigmaDSpot: -0.002,
    underlyingAnchor: { price: 100, spread: 0.10, bidSize: 200, askSize: 200 },
    optionQuote: { bid: 5.20, ask: 5.40 },
    inventory: { netVegaDollars: 4000, netDeltaShares: 0 },
    contracts: 10
  });

  assert.ok(atm.flowAdjustedTheo > atm.marketTheo, `Flow Theo (${atm.flowAdjustedTheo}) must exceed Market Theo (${atm.marketTheo})`);
  assert.ok(atm.reservationValue < atm.flowAdjustedTheo, `Long vega inventory must lean Reservation (${atm.reservationValue}) below Flow Theo (${atm.flowAdjustedTheo})`);
  assert.ok(atm.executionCost > 0.02 && atm.executionCost < 0.12, `Expected realistic hedge Execution Cost on $0.10 stock spread, got ${atm.executionCost}`);
  assert.ok(atm.skewDelta < atm.delta, 'Negative dSigmaDSpot must lower call shadow delta below BS delta');
  assert.ok(atm.netBuyEdge < (atm.reservationValueRaw - 5.40), 'Net buy edge must subtract hedge execution cost');

  // 2) Biotech far OTM wing (145C, ~2D): Market Theo stays honest (~$0.02), while shortTailMinAskReserve lifts Reservation Ask
  const wing = computeContractTheoStack({
    strike: 145,
    isCall: true,
    spot: 100,
    forward: F,
    tEff,
    tCal,
    r,
    b: r,
    baseVol: 0.40,
    flowVol: 0.40,
    underlyingAnchor: { price: 100, spread: 0.10, bidSize: 200, askSize: 200 },
    config: { shortTailDeltaCutoff: 0.12, shortTailMinAskReserve: 0.10 }
  });
  assert.ok(wing.marketTheo <= 0.05, `Wing Market Theo must stay honest, got ${wing.marketTheo}`);
  assert.ok(wing.shortTailReserve > 0.06, `Low-delta biotech wing must carry short-tail ask reserve, got ${wing.shortTailReserve}`);
  assert.ok(wing.reservationAsk >= wing.reservationValue + 0.06,
    `Reservation Ask (${wing.reservationAsk}) must protect against nickel sales while Market Theo stays ${wing.marketTheo}`);

  // 3) Execution cost scales up cleanly when underlying spread widens (wide biotech vs tight mega-cap)
  const tightExec = computeExecutionCost({ absDelta: 0.50, underlyingAnchor: { price: 100, spread: 0.02, bidSize: 1000, askSize: 1000 }, contracts: 10 });
  const wideExec = computeExecutionCost({ absDelta: 0.50, underlyingAnchor: { price: 100, spread: 0.20, bidSize: 100, askSize: 100 }, contracts: 10 });
  assert.ok(wideExec.executionCost > tightExec.executionCost * 6,
    `Wide biotech hedge cost (${wideExec.executionCost}) should be much larger than tight mega-cap (${tightExec.executionCost})`);
});

test('Module 6: Tick-Replay Markout Backtester evaluates 1s/5s/30s/2m hedged markouts and Parameter Sweep ranks Auto-Fade above unfaded quoting during a toxic sweep storm', () => {
  const t0 = Date.parse('2026-12-15T15:00:00Z');
  const expiry = '2027-01-15';
  const rateCurve = { points: [{ tenorYears: 0.25, rate: 0.04 }, { tenorYears: 1.0, rate: 0.04 }] };
  const { tEff, tCal } = computeEffectiveTimeToExpiry(expiry, t0);

  // Construct a realistic toxic sweep storm timeline spanning 3 minutes:
  //   t = 0s:   Initial chain at spot 100, vol 40%
  //   t = 2s..5s: Informed buyer sweeps 100C four times (100 lots each) lifting prices around 44%-44.6% vol!
  //   t = 10s..150s: Market reprices to true new regime (vol 48%, spot rallies to 101.5)
  const events = [];
  events.push({ tsMs: t0, type: 'ul', bid: 99.98, ask: 100.02, bidSize: 300, askSize: 300, last: 100 });
  events.push({ tsMs: t0 + 100, type: 'chain', spot: 100, strikes: makeChainAtVol({ spot: 100, expiry, nowMs: t0 + 100, baseVol: 0.40 }) });

  const pxAt = (spot, vol) => priceAmericanOption({ spot, strike: 100, tEff, tCal, r: 0.04, b: 0.04, sigma: vol, isCall: true });

  // 4 aggressive ISOI sweeps at t=2s, 3s, 4s, 5s lifting 100C well above base 40%
  const sweepVols = [0.440, 0.442, 0.444, 0.446];
  sweepVols.forEach((sv, idx) => {
    const p = Number(pxAt(100, sv).toFixed(2));
    events.push({
      tsMs: t0 + (2 + idx) * 1000,
      type: 'trade',
      strike: 100,
      isCall: true,
      price: p,
      size: 100,
      bid: Number((p - 0.06).toFixed(2)),
      ask: p,
      conditionCode: 'ISOI'
    });
  });

  // Market reprices higher after the toxic sweeps (1s, 5s, 30s, 2m horizons all covered!)
  const repricings = [
    { dtSec: 6, spot: 100.3, vol: 0.46 },
    { dtSec: 12, spot: 100.6, vol: 0.475 },
    { dtSec: 36, spot: 101.2, vol: 0.485 },
    { dtSec: 130, spot: 101.5, vol: 0.49 }
  ];
  for (const r of repricings) {
    const ts = t0 + r.dtSec * 1000;
    events.push({ tsMs: ts, type: 'ul', bid: r.spot - 0.02, ask: r.spot + 0.02, bidSize: 300, askSize: 300, last: r.spot });
    events.push({ tsMs: ts + 50, type: 'chain', spot: r.spot, strikes: makeChainAtVol({ spot: r.spot, expiry, nowMs: ts + 50, baseVol: r.vol }) });
  }

  // Run Parameter Sweep comparing Unfaded Base Surface vs Auto-Fade Overlay (with realistic $0.10 quote half-edge)
  const sweep = runParameterSweep({
    symbol: 'CYTK',
    expiry,
    events,
    rateCurve,
    rankHorizon: '30s',
    quoteHalfEdge: 0.10,
    candidates: [
      { label: 'NoFade_BaseOnly', useFlowTheoForQuotes: false, beta: 0.5 },
      { label: 'AutoFade_Active', useFlowTheoForQuotes: true, beta: 0.5, fadeConfig: { minVegaNotional: 200, fullVegaNotional: 1000, fadeGain: 0.90, tauAtmSec: 60 } }
    ]
  });

  const noFade = sweep.ranked.find(r => r.label === 'NoFade_BaseOnly');
  const withFade = sweep.ranked.find(r => r.label === 'AutoFade_Active');

  assert.ok(noFade && withFade);
  // All 4 horizons (1s, 5s, 30s, 2m) must be populated on NoFade
  for (const h of ['1s', '5s', '30s', '2m']) {
    assert.ok(noFade.byHorizon[h].evaluatedFills > 0, `Expected evaluated fills at horizon ${h}`);
  }
  // Unfaded quoting gets run over on all 4 sweeps (heavily negative 30s & 2m hedged P&L)
  assert.equal(noFade.fillsCount, 4);
  assert.ok(noFade.byHorizon['30s'].totalDollarPnl < -1000,
    `Unfaded quoting should suffer heavy adverse selection on toxic sweeps, got $${noFade.byHorizon['30s'].totalDollarPnl}`);
  // Auto-Fade protects against subsequent sweeps -> fewer bad fills & dramatically better 30s hedged P&L!
  assert.ok(withFade.fadesTriggered >= 1, 'Auto-Fade should trigger on toxic ISOI sweeps');
  assert.ok(withFade.fillsCount < noFade.fillsCount,
    `Auto-Fade should step out of subsequent toxic sweeps (fills ${withFade.fillsCount} vs ${noFade.fillsCount})`);
  assert.ok(withFade.totalDollarPnl > noFade.totalDollarPnl + 500,
    `Auto-Fade 30s hedged P&L ($${withFade.totalDollarPnl}) must beat unfaded ($${noFade.totalDollarPnl})`);
  assert.equal(sweep.best.label, 'AutoFade_Active');
});

test('Module 6: TickRecorder writes NDJSON session files that load and replay cleanly through runMarkoutBacktest', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-ticks-'));
  try {
    const rec = new TickRecorder({ baseDir: tmpDir, enabled: true, minUlIntervalMs: 0, minChainIntervalMs: 0 });
    const t0 = Date.parse('2026-12-15T15:30:00Z');
    const expiry = '2027-01-15';

    rec.recordUnderlying('CYTK', { bid: 50.55, ask: 50.65, bidSize: 200, askSize: 200, last: 50.60, tsMs: t0 });
    rec.recordChain('CYTK', expiry, { spot: 50.60, strikes: makeChainAtVol({ spot: 50.60, expiry, nowMs: t0 + 100, baseVol: 0.55 }), tsMs: t0 + 100 });
    rec.recordTrade('CYTK', { expiry, strike: 50, isCall: true, price: 4.50, size: 50, bid: 4.30, ask: 4.50, conditionCode: 'ISOI', tsMs: t0 + 2000 });
    rec.recordUnderlying('CYTK', { bid: 50.75, ask: 50.85, bidSize: 200, askSize: 200, last: 50.80, tsMs: t0 + 40000 });
    rec.recordChain('CYTK', expiry, { spot: 50.80, strikes: makeChainAtVol({ spot: 50.80, expiry, nowMs: t0 + 40100, baseVol: 0.58 }), tsMs: t0 + 40100 });

    const ndjsonPath = path.join(tmpDir, '2026-12-15', 'CYTK.ndjson');
    assert.equal(fs.existsSync(ndjsonPath), true);

    const loaded = loadNdjsonEvents(ndjsonPath, { expiry });
    assert.equal(loaded.length, 5);

    const replay = runMarkoutBacktest({ symbol: 'CYTK', expiry, events: loaded, fillMode: 'all_prints' });
    assert.equal(replay.stats.totalEvents, 5);
    assert.equal(replay.stats.chainCount, 2);
    assert.equal(replay.stats.tradeCount, 1);
    assert.ok(replay.byHorizon['30s'].evaluatedFills === 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
