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
