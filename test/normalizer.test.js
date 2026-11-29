import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseOsiSymbol,
  normalizeOptionTrade,
  normalizeFlowAlert,
  getEffectiveRule,
  evaluatePrint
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

test('normalizeOptionTrade parses official UW option_trades WebSocket payload', () => {
  const sample = {
    id: 'a4dc6020-0611-4c23-b0bc-99944c7348ab',
    underlying_symbol: 'NVDA',
    executed_at: 1726670167412,
    nbbo_bid: '3.20',
    nbbo_ask: '3.35',
    size: 275,
    price: '3.35',
    option_symbol: 'NVDA241011C00124000',
    report_flags: [],
    tags: ['ask_side', 'bullish'],
    expiry: '2024-10-11',
    option_type: 'call',
    open_interest: 120,
    strike: '124.0000000000',
    premium: '92125.00',
    volume: 640,
    underlying_price: '124.85',
    implied_volatility: '0.523',
    delta: '0.512',
    gamma: '0.021',
    theta: '-0.085',
    vega: '0.112',
    rho: '0.015',
    theo: '3.28',
    trade_code: 'slan,isoi',
    exchange: 'XCBO'
  };

  const norm = normalizeOptionTrade(sample, 'uw:option_trades');
  assert.equal(norm.symbol, 'NVDA');
  assert.equal(norm.type, 'CALL');
  assert.equal(norm.strike, 124);
  assert.equal(norm.size, 275);
  assert.equal(norm.dailyVol, 640);
  assert.equal(norm.oi, 120);
  assert.equal(norm.premium, 92125);
  assert.equal(norm.side, 'ASK');
  assert.equal(norm.exec, 'SWEEP');
  assert.equal(norm.isOpening, true);
  assert.equal(norm.ivPct, 52.3);
  assert.equal(norm.greeks.delta, 0.512);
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
  assert.equal(norm.ivPct, 25.43);
  assert.equal(norm.exchange, 'CBOE/PEARL');
  assert.equal(norm.condition, 'IntermarketSweep');
  assert.match(norm.optionLabel, /^DIA Oct18'\d{2} 415\.00 C$/);
  assert.match(norm.timeStr, /^\d{2}:\d{2}:\d{2}\.\d{3}$/);
});

test('per-symbol volume overrides govern filtering while null inherits global default (and 0 is a valid override)', () => {
  const config = {
    defaultVolume: 100,
    volumeBasis: 'size',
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
  assert.equal(evaluatePrint(spyPrint, config, { scope: 'portfolio' }).visible, false);
  assert.equal(evaluatePrint(spyPrint, config, { scope: 'portfolio', showDimmed: true }).visible, true);
  assert.equal(evaluatePrint(spyPrint, config, { scope: 'portfolio', showDimmed: true }).passesVolume, false);

  // Switching volumeBasis to 'volume' lets SPY's 1200 dailyVol pass >= 500
  assert.equal(evaluatePrint(spyPrint, { ...config, volumeBasis: 'volume' }, { scope: 'portfolio' }).passesVolume, true);

  // PLTR print of 5 passes PLTR's explicit 0 override despite global default 100
  const pltrPrint = { symbol: 'PLTR', type: 'PUT', size: 5, dailyVol: 20, premium: 500, exec: 'SINGLE', isOpening: false };
  assert.equal(evaluatePrint(pltrPrint, config, { scope: 'portfolio' }).passesVolume, true);

  // Muted portfolio symbol is hidden
  const metaPrint = { symbol: 'META', type: 'CALL', size: 1000, dailyVol: 2000, premium: 500000, exec: 'SWEEP', isOpening: true };
  assert.equal(evaluatePrint(metaPrint, config, { scope: 'portfolio' }).visible, false);

  // Non-portfolio symbol hidden in portfolio scope, shown in all scope if passing default
  const amdPrint = { symbol: 'AMD', type: 'CALL', size: 150, dailyVol: 400, premium: 30000, exec: 'BLOCK', isOpening: false };
  assert.equal(evaluatePrint(amdPrint, config, { scope: 'portfolio' }).visible, false);
  assert.equal(evaluatePrint(amdPrint, config, { scope: 'all' }).visible, true);
});
