import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseOsiSymbol,
  normalizeOptionTrade,
  normalizeFlowAlert,
  normalizeWatchlistsState,
  getEffectiveRule,
  evaluatePrint,
  formatTimeMs,
  formatDateIso
} from '../lib/normalizer.js';

test('parseOsiSymbol parses standard and fractional strike OSI chains', () => {
  assert.deepEqual(parseOsiSymbol('DIA241018C00415000'), {
    root: 'DIA',
    expiry: '2024-10-18',
    type: 'CALL',
    strike: 415
  });

  assert.deepEqual(parseOsiSymbol('GOOGL241011P00172500'), {
    root: 'GOOGL',
    expiry: '2024-10-11',
    type: 'PUT',
    strike: 172.5
  });
});

test('normalizeOptionTrade parses official UW option_trades WebSocket payload and all extended fields', () => {
  const sample = {
    id: 'a4dc6020-0611-4c23-b0bc-99944c7348ab',
    underlying_symbol: 'NVDA',
    executed_at: 1726670167412,
    nbbo_bid: '3.20',
    nbbo_ask: '3.35',
    ewma_nbbo_bid: '3.21',
    ewma_nbbo_ask: '3.34',
    size: 275,
    price: '3.35',
    option_symbol: 'NVDA241011C00124000',
    report_flags: ['intermarket_sweep'],
    tags: ['ask_side', 'bullish'],
    expiry: '2024-10-11',
    option_type: 'call',
    open_interest: 120,
    strike: '124.0000000000',
    premium: '92125.00',
    volume: 640,
    ask_vol: 390,
    bid_vol: 180,
    mid_vol: 50,
    multi_vol: 15,
    stock_multi_vol: 5,
    no_side_vol: 0,
    underlying_price: '124.85',
    implied_volatility: '0.523',
    delta: '0.512',
    gamma: '0.021',
    theta: '-0.085',
    vega: '0.112',
    rho: '0.015',
    theo: '3.28',
    trade_code: 'slan,isoi',
    exchange: 'XCBO',
    canceled: false
  };

  const norm = normalizeOptionTrade(sample, 'uw:option_trades');
  assert.equal(norm.symbol, 'NVDA');
  assert.equal(norm.type, 'CALL');
  assert.equal(norm.strike, 124);
  assert.equal(norm.size, 275);
  assert.equal(norm.dailyVol, 640);
  assert.equal(norm.oi, 120);
  assert.equal(norm.premium, 92125);
  assert.equal(norm.askPrem, 92125);
  assert.equal(norm.bidPrem, 0);
  assert.equal(norm.side, 'ASK');
  assert.equal(norm.exec, 'SWEEP');
  assert.equal(norm.hasSweep, true);
  assert.equal(norm.canceled, false);
  assert.equal(norm.isOpening, true);
  assert.equal(norm.ivPct, 52.3);
  assert.equal(norm.ewmaBid, 3.21);
  assert.equal(norm.ewmaAsk, 3.34);
  assert.equal(norm.mid, 3.28);
  assert.equal(norm.theo, 3.28);
  assert.equal(norm.greeks.theo, 3.28);
  assert.equal(norm.spread, 0.15);
  assert.equal(norm.greeks.delta, 0.512);
  assert.equal(norm.netDelta, Math.round(275 * 100 * 0.512));
  assert.equal(norm.sideVols.stockMulti, 5);
  assert.equal(norm.sideVols.noSide, 0);
  assert.deepEqual(norm.reportFlags, ['intermarket_sweep']);
  assert.equal(typeof norm.otmPct, 'number');
  assert.match(norm.dateStr, /^\d{4}-\d{2}-\d{2}$/);
});

test('normalizeFlowAlert parses official UW flow-alerts WebSocket payload using OSI fallback', () => {
  const sample = {
    id: '29ed5829-e4ce-4934-876b-51985d2f9b70',
    rule_name: 'RepeatedHitsDescendingFill',
    ticker: 'DIA',
    option_chain: 'DIA241018C00415000',
    underlying_price: 415.981,
    volume: 106,
    total_size: 50,
    total_premium: 36466,
    total_ask_side_prem: 36466,
    total_bid_side_prem: 0,
    executed_at: 1726670212748,
    price: 7.3,
    bid: '7.15',
    ask: '7.3',
    has_sweep: true,
    has_floor: false,
    has_multileg: false,
    open_interest: 575,
    all_opening_trades: false,
    iv: 0.2543,
    delta: 0.4821,
    exchanges: ['XCBO', 'MPRL']
  };

  const norm = normalizeFlowAlert(sample, 'uw:flow-alerts');
  assert.equal(norm.symbol, 'DIA');
  assert.equal(norm.type, 'CALL');
  assert.equal(norm.strike, 415);
  assert.equal(norm.expiryIso, '2024-10-18');
  assert.equal(norm.size, 50);
  assert.equal(norm.dailyVol, 106);
  assert.equal(norm.side, 'ASK');
  assert.equal(norm.exec, 'SWEEP');
  assert.equal(norm.alertRule, 'RepeatedHitsDescendingFill');
  assert.equal(norm.ruleName, 'RepeatedHitsDescendingFill');
  assert.equal(norm.isRepeatedHit, true);
  assert.equal(norm.rhType, 'descending');
  assert.equal(norm.ivPct, 25.43);
  assert.equal(norm.exchange, 'CBOE/PEARL');
  assert.equal(norm.condition, 'IntermarketSweep');
  assert.match(norm.optionLabel, /^DIA Oct18'\d{2} 415\.00 C$/);
  assert.match(norm.timeStr, /^\d{2}:\d{2}:\d{2}\.\d{3}$/);
});

test('per-symbol volume overrides govern filtering in watchlist and symbol scopes', () => {
  const config = {
    defaultVolume: 100,
    volumeBasis: 'size',
    scope: 'watchlist',
    focusedSymbol: '',
    portfolio: [
      { symbol: 'SPY', volumeOverride: 500, enabled: true },
      { symbol: 'AAPL', volumeOverride: null, enabled: true },
      { symbol: 'PLTR', volumeOverride: 0, enabled: true },
      { symbol: 'META', volumeOverride: null, enabled: false }
    ]
  };

  assert.deepEqual(getEffectiveRule('SPY', config), { threshold: 500, isOverride: true, inPortfolio: true, enabled: true });
  assert.deepEqual(getEffectiveRule('AAPL', config), { threshold: 100, isOverride: false, inPortfolio: true, enabled: true });
  assert.deepEqual(getEffectiveRule('PLTR', config), { threshold: 0, isOverride: true, inPortfolio: true, enabled: true });

  // SPY print of 350 fails SPY's 500 override even though it exceeds global default 100
  const spyPrint = { symbol: 'SPY', type: 'CALL', size: 350, dailyVol: 1200, premium: 50000, exec: 'BLOCK', isOpening: false };
  assert.equal(evaluatePrint(spyPrint, config, { scope: 'watchlist' }).visible, false);
  assert.equal(evaluatePrint(spyPrint, config, { scope: 'watchlist', showDimmed: true }).visible, true);
  assert.equal(evaluatePrint(spyPrint, config, { scope: 'watchlist', showDimmed: true }).passesVolume, false);

  // Switching volumeBasis to 'volume' lets SPY's 1200 dailyVol pass >= 500
  assert.equal(evaluatePrint(spyPrint, { ...config, volumeBasis: 'volume' }, { scope: 'watchlist' }).passesVolume, true);

  // PLTR print of 5 passes PLTR's explicit 0 override despite global default 100
  const pltrPrint = { symbol: 'PLTR', type: 'PUT', size: 5, dailyVol: 20, premium: 500, exec: 'SINGLE', isOpening: false };
  assert.equal(evaluatePrint(pltrPrint, config, { scope: 'watchlist' }).passesVolume, true);

  // Muted portfolio symbol is hidden in watchlist scope
  const metaPrint = { symbol: 'META', type: 'CALL', size: 1000, dailyVol: 2000, premium: 500000, exec: 'SWEEP', isOpening: true };
  assert.equal(evaluatePrint(metaPrint, config, { scope: 'watchlist' }).visible, false);

  // Small individual fill tagged as a Repeated Hit bypasses Min Qty so sliced sweeps always display on tape
  const smallRhPrint = {
    symbol: 'AAPL',
    type: 'CALL',
    size: 4,
    dailyVol: 112,
    premium: 9600,
    exec: 'SWEEP',
    isOpening: false,
    rh: { alertId: 'rh-1', rhType: 'ascending', totalSize: 112, tradeCount: 25 }
  };
  assert.equal(evaluatePrint(smallRhPrint, config, { scope: 'watchlist' }).visible, true);
  assert.equal(evaluatePrint(smallRhPrint, config, { scope: 'watchlist' }).passesVolume, true);

  // Non-watchlist symbol is hidden in watchlist scope, but visible when typed in SYMBOL scope
  const amdPrint = { symbol: 'AMD', type: 'CALL', size: 150, dailyVol: 400, premium: 30000, exec: 'BLOCK', isOpening: false };
  assert.equal(evaluatePrint(amdPrint, config, { scope: 'watchlist' }).visible, false);
  assert.equal(evaluatePrint(amdPrint, config, { scope: 'symbol', focusedSymbol: 'AMD' }).visible, true);
  assert.equal(evaluatePrint(pltrPrint, config, { scope: 'symbol', focusedSymbol: 'AMD' }).visible, false);
});

test('normalizeWatchlistsState migrates legacy portfolio as unnamed and switches active named watchlists', () => {
  const migrated = normalizeWatchlistsState({
    fallbackPortfolio: [{ symbol: 'nvda', volumeOverride: 250, enabled: true }]
  });
  assert.equal(migrated.watchlists.length, 1);
  assert.equal(migrated.watchlists[0].name, '');
  assert.equal(migrated.portfolio[0].symbol, 'NVDA');

  const multi = normalizeWatchlistsState({
    watchlists: [
      { id: 'wl_core', name: 'Core Tech', symbols: [{ symbol: 'NVDA', volumeOverride: 250, enabled: true }] },
      { id: 'wl_semi', name: 'Semiconductors', symbols: [{ symbol: 'AMD', volumeOverride: 150, enabled: true }, { symbol: 'AVGO', volumeOverride: null, enabled: true }] }
    ],
    activeWatchlistId: 'wl_semi'
  });
  assert.equal(multi.watchlists.length, 2);
  assert.equal(multi.activeWatchlistId, 'wl_semi');
  assert.deepEqual(multi.portfolio.map(s => s.symbol), ['AMD', 'AVGO']);
});

test('normalizeOptionTrade formats timestamps in America/New_York and maps REST /api/option-trades fields', () => {
  // 2026-11-27 14:30:01.538Z == 09:30:01.538 EST (market open)
  const restSample = {
    id: 'rest-trade-1',
    underlying_symbol: 'HELP',
    option_chain_id: 'HELP261218C00014000',
    executed_at: '2026-11-27T14:30:01.538Z',
    size: 40,
    price: '1.15',
    premium: '4600.00',
    nbbo_bid: '1.05',
    nbbo_ask: '1.15',
    nbbo_bid_size: 12,
    nbbo_ask_size: 8,
    upstream_condition_detail: 'auto',
    exchange: 'XBXO',
    tags: ['ask_side'],
    full_name: 'HELP CORP',
    sector: 'Healthcare',
    industry_type: 'Digital Health',
    marketcap: '1250000000',
    next_earnings_date: '2027-02-15',
    er_time: 'postmarket',
    issue_type: 'Common Stock'
  };

  const norm = normalizeOptionTrade(restSample, 'uw:option_trades');
  assert.equal(norm.timeStr, '09:30:01.538');
  assert.equal(norm.dateStr, '2026-11-27');
  assert.equal(formatTimeMs(norm.timestamp), '09:30:01.538');
  assert.equal(formatDateIso(norm.timestamp), '2026-11-27');
  assert.equal(norm.optionChain, 'HELP261218C00014000');
  assert.equal(norm.type, 'CALL');
  assert.equal(norm.strike, 14);
  assert.equal(norm.exchange, 'BXO');
  assert.equal(norm.condition, 'AutoExecution');
  assert.equal(norm.nbboBidSize, 12);
  assert.equal(norm.nbboAskSize, 8);
  assert.equal(norm.fullName, 'HELP CORP');
  assert.equal(norm.industry, 'Digital Health');
  assert.equal(norm.marketcap, 1250000000);
});

test('normalizeOptionTrade and normalizeFlowAlert correctly resolve UW theo and fallback to mid, never traded price', () => {
  // Case 1: Explicit raw.theo distinct from traded price
  const t1 = normalizeOptionTrade({
    id: 't1',
    underlying_symbol: 'AAPL',
    price: 4.50,
    nbbo_bid: '4.10',
    nbbo_ask: '4.30',
    theo: '4.22'
  });
  assert.equal(t1.price, 4.50);
  assert.equal(t1.theo, 4.22);
  assert.equal(t1.greeks.theo, 4.22);

  // Case 2: raw.theoretical_price alias from REST or structs
  const t2 = normalizeOptionTrade({
    id: 't2',
    underlying_symbol: 'AAPL',
    price: 4.50,
    nbbo_bid: '4.10',
    nbbo_ask: '4.30',
    theoretical_price: '4.18'
  });
  assert.equal(t2.theo, 4.18);
  assert.equal(t2.greeks.theo, 4.18);

  // Case 3: Flow alert with size_weighted_theo
  const fa = normalizeFlowAlert({
    id: 'fa1',
    ticker: 'AAPL',
    price: 5.00,
    bid: '4.80',
    ask: '5.00',
    size_weighted_theo: '4.88'
  });
  assert.equal(fa.theo, 4.88);
  assert.equal(fa.greeks.theo, 4.88);

  // Case 4: No explicit theo provided upstream -> fallback to NBBO mid (4.20), NEVER traded fill price (4.50)
  const t4 = normalizeOptionTrade({
    id: 't4',
    underlying_symbol: 'AAPL',
    price: 4.50,
    nbbo_bid: '4.10',
    nbbo_ask: '4.30'
  });
  assert.equal(t4.mid, 4.20);
  assert.equal(t4.theo, 4.20);
  assert.notEqual(t4.theo, t4.price);
  assert.equal(t4.greeks.theo, 4.20);

  // Case 5: Upstream sends raw theo equal to traded fill price -> fall back to NBBO mid (4.20)
  const t5 = normalizeOptionTrade({
    id: 't5',
    underlying_symbol: 'AAPL',
    price: 4.50,
    nbbo_bid: '4.10',
    nbbo_ask: '4.30',
    theo: '4.50'
  });
  assert.equal(t5.theo, 4.20);
  assert.equal(t5.greeks.theo, 4.20);
});

test('Repeated Hits clusters generate millisecond prints, proper rule labels, and cross-reference trade_ids', async () => {
  const { FlowSimulator } = await import('../lib/simulator.js');
  const sim = new FlowSimulator();

  const config = {
    scope: 'watchlist',
    portfolio: [{ symbol: 'NVDA', volumeOverride: null, enabled: true }]
  };

  const cluster = sim.generateRepeatedHitsCluster(config);
  assert.ok(cluster.prints.length >= 3, 'cluster should have at least 3 prints');
  assert.ok(cluster.alert, 'cluster should have a flow alert');
  assert.ok(cluster.alert.tradeIds.length === cluster.prints.length, 'alert tradeIds should match prints count');
  assert.equal(cluster.alert.isRepeatedHit, true);
  assert.ok(['ascending', 'descending', 'neutral'].includes(cluster.alert.rhType));

  // Verify all prints in cluster share the same symbol, optionChain, and are within 100ms
  const firstTs = cluster.prints[0].timestamp;
  for (const p of cluster.prints) {
    assert.equal(p.symbol, cluster.alert.symbol);
    assert.equal(p.optionChain, cluster.alert.optionChain);
    assert.ok(Math.abs(p.timestamp - firstTs) <= 100);
    assert.ok(cluster.alert.tradeIds.includes(p.id));
  }
});



