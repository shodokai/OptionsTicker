import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeNewsItem } from '../lib/normalizer.js';
import { UnusualWhalesClient } from '../lib/uwClient.js';

test('normalizeNewsItem normalizes REST /api/news/headlines and WS news payloads', () => {
  const restItem = normalizeNewsItem({
    created_at: '2026-12-03T16:30:00.000Z',
    headline: 'Company XYZ Reports Better Than Expected Earnings',
    is_major: true,
    sentiment: 'positive',
    source: 'Business Wire',
    tags: ['earnings', 'tech'],
    tickers: ['$xyz', 'EXMP']
  }, 'uw:rest');

  assert.ok(restItem);
  assert.equal(restItem.headline, 'Company XYZ Reports Better Than Expected Earnings');
  assert.equal(restItem.isMajor, true);
  assert.equal(restItem.sentiment, 'positive');
  assert.equal(restItem.source, 'Business Wire');
  assert.deepEqual(restItem.tickers, ['XYZ', 'EXMP']);
  assert.deepEqual(restItem.tags, ['earnings', 'tech']);
  assert.equal(restItem.dateStr, '2026-12-03');

  const wsItem = normalizeNewsItem({
    headline: 'US Energy Secretary foresees many more LNG export deals signed',
    timestamp: '2026-12-03T21:40:56Z',
    source: 'social-media',
    tickers: [],
    is_trump_ts: true
  }, 'uw:ws');

  assert.ok(wsItem);
  assert.equal(wsItem.isTrumpTs, true);
  assert.equal(wsItem.source, 'social-media');
  assert.equal(wsItem.sentiment, 'neutral');
});

test('UnusualWhalesClient emits news events from WebSocket news channel and deduplicates', () => {
  const client = new UnusualWhalesClient();
  const received = [];
  client.on('news', (item) => received.push(item));

  const payload = [
    'news',
    {
      headline: 'NVDA announces next-gen AI architecture',
      timestamp: '2026-12-03T18:00:00Z',
      source: 'Reuters',
      tickers: ['NVDA'],
      is_trump_ts: false
    }
  ];

  client.handleWsMessage(Buffer.from(JSON.stringify(payload)));
  client.handleWsMessage(Buffer.from(JSON.stringify(payload))); // duplicate

  assert.equal(received.length, 1);
  assert.equal(received[0].tickers[0], 'NVDA');
  assert.equal(received[0].source, 'Reuters');
});
