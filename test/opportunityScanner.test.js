import test from 'node:test';
import assert from 'node:assert/strict';
import {
  roundCent,
  roundHalfCent,
  evaluateChainOpportunities,
  OpportunityBook
} from '../lib/opportunityScanner.js';

test('evaluateChainOpportunities detects >= $0.01 BUY/SELL outside-BBO edges with 2-decimal cent rounding and classifies cabinet/pinned/flow', () => {
  const nowMs = Date.parse('2026-12-08T16:00:00Z');
  const strikes = [
    {
      // BUY edge: AdjTh=1.44 vs Ask=1.35 => +0.09 BUY (CORE)
      // Put inside BBO: Bid=1.10, Ask=1.30, Theo=1.20 => ignored
      strike: 55,
      call: { bid: 1.20, ask: 1.35, theo: 1.442, theoIv: 48.2, theoDelta: 0.45, theoVega: 0.04, openInterest: 300, volume: 40 },
      put: { bid: 1.10, ask: 1.30, theo: 1.20, theoIv: 48.2, theoDelta: -0.55, theoVega: 0.04, openInterest: 200, volume: 20 }
    },
    {
      // Sub-penny edge (< $0.01 outside BBO): Theo=0.804 -> 0.80 vs Ask=0.80 => ignored
      // SELL edge on put: Bid=2.50, Theo=2.418 -> 2.42 => -0.08 SELL
      strike: 57.5,
      call: { bid: 0.65, ask: 0.80, theo: 0.804, theoIv: 48.0, theoDelta: 0.28, theoVega: 0.03, openInterest: 100, volume: 10 },
      put: { bid: 2.50, ask: 2.80, theo: 2.418, theoIv: 48.0, theoDelta: -0.72, theoVega: 0.03, openInterest: 150, volume: 15 }
    },
    {
      // Cabinet $0.05-bid far-OTM call: Bid=0.05, Ask=0.25, Theo=0.01 => SELL 0.04 flagged as CABINET
      strike: 75,
      call: { bid: 0.05, ask: 0.25, theo: 0.01, theoIv: 54.0, theoDelta: 0.02, theoVega: 0.005, openInterest: 64, volume: 1 },
      put: { bid: 20.50, ask: 20.40, theo: 20.45, theoIv: 54.0, theoDelta: -0.98, theoVega: 0.005 } // crossed -> ignored
    }
  ];

  const items = evaluateChainOpportunities({
    symbol: 'CYTK',
    expiry: '2026-12-18',
    strikes,
    spot: 54.35,
    snapshotAt: nowMs,
    surface: { manualPinned: false, fitCount: 2, confidencePct: 12, recentTrades: [] },
    nowMs
  });

  assert.equal(items.length, 3);
  const buy55 = items.find(i => i.strike === 55 && i.type === 'C');
  assert.ok(buy55);
  assert.equal(buy55.side, 'BUY');
  assert.equal(buy55.edge, 0.09); // cent rounded (1.442 -> 1.44 vs 1.35 = 0.09)
  assert.equal(buy55.adjTh, 1.44);
  assert.equal(buy55.isCabinet, false);
  assert.equal(buy55.category, 'CORE');

  const sell575 = items.find(i => i.strike === 57.5 && i.type === 'P');
  assert.ok(sell575);
  assert.equal(sell575.side, 'SELL');
  assert.equal(sell575.edge, 0.08);
  assert.equal(sell575.signedEdge, -0.08);
  assert.equal(sell575.isCabinet, false);

  const cab75 = items.find(i => i.strike === 75 && i.type === 'C');
  assert.ok(cab75);
  assert.equal(cab75.side, 'SELL');
  assert.equal(cab75.isCabinet, true);
  assert.equal(cab75.category, 'CABINET');

  // Unfitted placeholder surface (fitCount === 0, not manually pinned) emits ZERO opportunities
  const unfitted = evaluateChainOpportunities({
    symbol: 'BEAM',
    expiry: '2026-12-18',
    strikes,
    spot: 54.35,
    snapshotAt: nowMs,
    surface: { manualPinned: false, fitCount: 0, confidencePct: 0 },
    nowMs
  });
  assert.equal(unfitted.length, 0);

  // Verify manual AbsA lean shifts AdjTh and tags as PINNED/LEAN
  const withLean = evaluateChainOpportunities({
    symbol: 'CYTK',
    expiry: '2026-12-18',
    strikes,
    spot: 54.35,
    snapshotAt: nowMs,
    leans: { '2026-12-18:57.5:C': 0.05 }, // bumps 0.804 -> 0.854 -> 0.85 vs Ask 0.80 => +0.05 BUY!
    nowMs
  });
  const leaned575 = withLean.find(i => i.strike === 57.5 && i.type === 'C');
  assert.ok(leaned575);
  assert.equal(leaned575.side, 'BUY');
  assert.equal(leaned575.edge, 0.05);
  assert.equal(leaned575.category, 'PINNED');
  assert.ok(leaned575.tags.includes('LEAN'));
  assert.equal(roundCent(1.236), 1.24);
  assert.equal(roundHalfCent(1.233), 1.235);
});

test('OpportunityBook enforces quote-age, spot-drift guardrails, and auto-reverify double-check selection', () => {
  const book = new OpportunityBook();
  const t0 = Date.parse('2026-12-08T16:00:00Z');
  const strikes = [
    {
      strike: 100,
      call: { bid: 2.00, ask: 2.10, theo: 2.20, theoIv: 35.0, theoDelta: 0.50, theoVega: 0.12 }
    }
  ];

  book.updateFromChain({ symbol: 'NVDA', expiry: '2026-12-18', strikes, spot: 100.0, snapshotAt: t0 });

  // 1. Fresh (5s later, spot moved 0.1%) -> not stale, not due for reverify
  const snapFresh = book.getSnapshot({
    livePrices: { NVDA: 100.10 },
    maxAgeSec: 60,
    maxSpotDriftPct: 0.5,
    nowMs: t0 + 5000
  });
  assert.equal(snapFresh.items.length, 1);
  assert.equal(snapFresh.items[0].isStale, false);
  assert.equal(snapFresh.items[0].verified, false);
  assert.equal(snapFresh.freshCount, 1);
  assert.equal(book.getChainsNeedingReverify({ livePrices: { NVDA: 100.10 }, reverifyAgeSec: 40, reverifyDriftPct: 0.35, nowMs: t0 + 5000 }).length, 0);

  // 2. Spot jumped +1.2% -> flagged stale AND queued for immediate re-verify
  const snapDrifted = book.getSnapshot({
    livePrices: { NVDA: 101.20 },
    maxAgeSec: 60,
    maxSpotDriftPct: 0.5,
    nowMs: t0 + 10000
  });
  assert.equal(snapDrifted.items[0].isStale, true);
  assert.match(snapDrifted.items[0].staleReason, /spot moved/);
  assert.equal(snapDrifted.freshCount, 0);
  const due = book.getChainsNeedingReverify({ livePrices: { NVDA: 101.20 }, reverifyAgeSec: 40, reverifyDriftPct: 0.35, nowMs: t0 + 10000 });
  assert.equal(due.length, 1);
  assert.equal(due[0].symbol, 'NVDA');

  // 3. Double-check re-verify confirms edge -> marked verified: true and fresh again
  book.updateFromChain({ symbol: 'NVDA', expiry: '2026-12-18', strikes, spot: 101.20, snapshotAt: t0 + 11000, isReverify: true });
  const snapVer = book.getSnapshot({ livePrices: { NVDA: 101.20 }, maxAgeSec: 60, maxSpotDriftPct: 0.5, nowMs: t0 + 12000 });
  assert.equal(snapVer.items[0].verified, true);
  assert.equal(snapVer.items[0].isStale, false);

  // 4. Age > 60s -> flagged stale by age guardrail
  const snapAged = book.getSnapshot({
    livePrices: { NVDA: 101.20 },
    maxAgeSec: 60,
    maxSpotDriftPct: 0.5,
    nowMs: t0 + 85000
  });
  assert.equal(snapAged.items[0].isStale, true);
  assert.match(snapAged.items[0].staleReason, /age>60s/);

  // 5. setLeans immediately surfaces manually leaned $0.05-bid strike (CYTK DEC26 60C +0.50 lean) as PINNED (never hidden as cabinet)
  const cytkStrikes = [
    { strike: 60, call: { bid: 0.05, ask: 0.35, theo: 0.205, theoIv: 47.7, theoDelta: 0.10, theoVega: 0.02 } }
  ];
  book.updateFromChain({ symbol: 'CYTK', expiry: '2026-12-18', strikes: cytkStrikes, spot: 53.34, snapshotAt: t0 + 12000 });
  assert.equal(book.getSnapshot({ symbols: ['CYTK'], nowMs: t0 + 12000 }).items.length, 0);

  book.setLeans('CYTK', { '2026-12-18:60:C': 0.50 });
  const cytkSnap = book.getSnapshot({ symbols: ['CYTK'], livePrices: { CYTK: 53.34 }, nowMs: t0 + 12500 });
  assert.equal(cytkSnap.items.length, 1);
  assert.equal(cytkSnap.items[0].side, 'BUY');
  assert.equal(cytkSnap.items[0].edge, 0.36);
  assert.equal(cytkSnap.items[0].category, 'PINNED');
  assert.equal(cytkSnap.items[0].isCabinet, false);
  assert.equal(cytkSnap.freshCount, 1);

  // 6. excludeSymbols hides deselected tickers from getSnapshot AND skips them in getChainsNeedingReverify
  const exclSnap = book.getSnapshot({
    excludeSymbols: ['NVDA'],
    livePrices: { NVDA: 101.20, CYTK: 53.34 },
    nowMs: t0 + 13000
  });
  assert.equal(exclSnap.items.every(i => i.symbol !== 'NVDA'), true);
  assert.equal(exclSnap.items.some(i => i.symbol === 'CYTK'), true);

  const dueExcl = book.getChainsNeedingReverify({
    livePrices: { NVDA: 105.0, CYTK: 53.34 },
    reverifyAgeSec: 40,
    reverifyDriftPct: 0.35,
    excludeSymbols: new Set(['NVDA']),
    nowMs: t0 + 13000
  });
  assert.equal(dueExcl.some(d => d.symbol === 'NVDA'), false);
});
