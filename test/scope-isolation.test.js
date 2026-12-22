import test from 'node:test';
import assert from 'node:assert/strict';
import { UnusualWhalesClient } from '../lib/uwClient.js';
import { FlowSimulator } from '../lib/simulator.js';

test('UnusualWhalesClient channel subscriptions strictly isolate to active desired symbols without flow-alerts', () => {
  const client = new UnusualWhalesClient();
  client.configure({
    mode: 'ws',
    wsChannelMode: 'option_trades',
    symbols: ['NVTS', 'POET']
  });

  const channels = client.computeDesiredChannels();
  assert.equal(channels.has('price'), true);
  assert.equal(channels.has('news'), true);
  assert.equal(channels.has('option_trades:NVTS'), true);
  assert.equal(channels.has('option_trades:POET'), true);
  assert.equal(channels.has('flow-alerts'), false, 'Should not subscribe to market-wide flow-alerts');
  assert.equal(channels.size, 4);
});

test('UnusualWhalesClient ignores off-sheet prints when symbols list is set', () => {
  const client = new UnusualWhalesClient();
  client.configure({
    mode: 'ws',
    wsChannelMode: 'option_trades',
    symbols: ['NVTS']
  });

  const received = [];
  client.on('print', p => received.push(p));

  // Simulated WS message on option_trades for SPY (off-sheet)
  client.handleWsMessage(Buffer.from(JSON.stringify([
    'option_trades:SPY',
    {
      id: 'test_spy_1',
      ticker: 'SPY',
      strike: 500,
      type: 'call',
      size: 100,
      price: 2.5,
      underlying_price: 500,
      created_at: new Date().toISOString()
    }
  ])));

  // Simulated WS message on option_trades for NVTS (on-sheet)
  client.handleWsMessage(Buffer.from(JSON.stringify([
    'option_trades:NVTS',
    {
      id: 'test_nvts_1',
      ticker: 'NVTS',
      strike: 10,
      type: 'call',
      size: 50,
      price: 1.2,
      underlying_price: 10,
      created_at: new Date().toISOString()
    }
  ])));

  assert.equal(received.length, 1);
  assert.equal(received[0].symbol, 'NVTS');
});

test('FlowSimulator in symbol scope strictly generates prints for focused symbol only', () => {
  const sim = new FlowSimulator();
  const config = {
    scope: 'symbol',
    focusedSymbol: 'POET',
    portfolio: [{ symbol: 'AAPL', enabled: true }, { symbol: 'NVTS', enabled: true }]
  };

  for (let i = 0; i < 20; i++) {
    const p = sim.generatePrint(config);
    assert.equal(p.symbol, 'POET', `Expected POET in symbol scope, got ${p.symbol}`);
  }
});

test('UnusualWhalesClient joins live Options Chain WS channels only while watched and leaves immediately when cleared', () => {
  const client = new UnusualWhalesClient();
  client.configure({
    mode: 'ws',
    wsChannelMode: 'option_trades',
    symbols: ['NVTS']
  });

  // 1. Not watching any Options tab -> no greeks/term/contract_screener channels
  let ch = client.computeDesiredChannels();
  assert.equal(ch.has('greeks:SPY'), false);
  assert.equal(ch.has('iv_term_structure:SPY'), false);
  assert.equal(ch.has('contract_screener'), false);
  assert.equal(ch.has('option_trades:SPY'), false);

  // 2. Open Options tab for SPY -> joins live channels
  client.setOptionsWatchSymbols(['SPY']);
  ch = client.computeDesiredChannels();
  assert.equal(ch.has('greeks:SPY'), true);
  assert.equal(ch.has('iv_term_structure:SPY'), true);
  assert.equal(ch.has('option_trades:SPY'), true);
  assert.equal(ch.has('contract_screener'), true);

  // 3. Incoming greeks, contract_screener, iv_term_structure, and option_trades emit options-quote/term
  //    WITHOUT polluting main watchlist flow prints for non-watchlist SPY!
  const quotes = [];
  const terms = [];
  const prints = [];
  client.on('options-quote', q => quotes.push(q));
  client.on('options-term', t => terms.push(t));
  client.on('print', p => prints.push(p));

  client.handleWsMessage(Buffer.from(JSON.stringify([
    'greeks:SPY',
    { option_symbol: 'SPY270115C00600000', ticker: 'SPY', expiry: '2027-01-15', strike: '600', option_type: 'call', volatility: 0.185, delta: 0.5123, gamma: 0.012 }
  ])));
  client.handleWsMessage(Buffer.from(JSON.stringify([
    'iv_term_structure:SPY',
    { ticker: 'SPY', expiry: '2027-01-15', volatility: 0.184, implied_move: 12.5, implied_move_perc: 0.021 }
  ])));
  client.handleWsMessage(Buffer.from(JSON.stringify([
    'contract_screener',
    { option_symbol: 'SPY270115C00600000', bid: '14.20', ask: '14.35', close: '14.28', volume: 1250, open_interest: 5400, prev_oi: 5100 }
  ])));
  client.handleWsMessage(Buffer.from(JSON.stringify([
    'contract_screener',
    { option_symbol: 'AAPL270115C00250000', bid: '5.10', ask: '5.20', volume: 500 } // unwatched -> ignored
  ])));
  client.handleWsMessage(Buffer.from(JSON.stringify([
    'option_trades:SPY',
    { id: 'spy_tr_1', underlying_symbol: 'SPY', option_symbol: 'SPY270115C00600000', nbbo_bid: '14.25', nbbo_ask: '14.40', price: '14.35', size: 10, created_at: new Date().toISOString() }
  ])));

  assert.equal(quotes.length, 3);
  assert.equal(quotes[0].iv, 18.5);
  assert.equal(quotes[0].delta, 0.5123);
  assert.equal(quotes[1].bid, 14.2);
  assert.equal(quotes[1].ask, 14.35);
  assert.equal(quotes[1].oiChg, 300);
  assert.equal(quotes[2].last, 14.35);
  assert.equal(quotes[2].tradeSize, 10);
  assert.equal(terms.length, 1);
  assert.equal(terms[0].atmIv, 18.4);
  assert.equal(prints.length, 0, 'Non-watchlist Options tab symbol must not pollute main flow tape');

  // 4. Leave Options tab -> immediately drops all live Options Chain channels
  client.setOptionsWatchSymbols([]);
  ch = client.computeDesiredChannels();
  assert.equal(ch.has('greeks:SPY'), false);
  assert.equal(ch.has('iv_term_structure:SPY'), false);
  assert.equal(ch.has('option_trades:SPY'), false);
  assert.equal(ch.has('contract_screener'), false);
  assert.equal(ch.has('option_trades:NVTS'), true);
});

