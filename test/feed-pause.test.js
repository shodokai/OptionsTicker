import test from 'node:test';
import assert from 'node:assert/strict';
import { UnusualWhalesClient } from '../lib/uwClient.js';

test('UnusualWhalesClient pause and resume toggles connection and drops incoming messages when paused', () => {
  const client = new UnusualWhalesClient();
  client.configure({
    mode: 'ws',
    symbols: ['NVTS']
  });

  assert.equal(client.paused, false);

  client.pause();
  assert.equal(client.paused, true);
  assert.equal(client.status, 'paused');
  assert.equal(client.getStatus().status, 'paused');
  assert.equal(client.getStatus().paused, true);

  const received = [];
  client.on('print', p => received.push(p));

  // Sending message while paused should be dropped
  client.handleWsMessage(Buffer.from(JSON.stringify([
    'option_trades:NVTS',
    {
      id: 'test_paused_drop',
      ticker: 'NVTS',
      strike: 10,
      type: 'call',
      size: 50,
      price: 1.2,
      underlying_price: 10,
      created_at: new Date().toISOString()
    }
  ])));

  assert.equal(received.length, 0, 'Should not process incoming prints when paused');

  client.resume();
  assert.equal(client.paused, false);
});
