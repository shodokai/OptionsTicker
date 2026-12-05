import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getActiveSessionDate,
  isOptionsMarketOpen,
  isEquityExtendedHours,
  isRegularEquityMarketOpen,
  sanitizeMoveAlertsConfig,
  getEtSessionEndMs,
  getEtClockParts
} from '../lib/normalizer.js';
import { UnusualWhalesClient } from '../lib/uwClient.js';

test('getEtSessionEndMs resolves 16:20 ET in both EST and EDT', () => {
  const estEnd = getEtSessionEndMs('2025-12-05');
  assert.equal(getEtClockParts(estEnd).minutesOfDay, 16 * 60 + 20);
  const edtEnd = getEtSessionEndMs('2025-07-03');
  assert.equal(getEtClockParts(edtEnd).minutesOfDay, 16 * 60 + 20);
});

test('getActiveSessionDate keeps Friday session through weekend until Monday 09:25 ET', () => {
  // Friday Dec 5, 2025 16:30 ET (21:30 UTC)
  assert.equal(getActiveSessionDate(Date.parse('2025-12-05T21:30:00Z')), '2025-12-05');
  // Saturday Dec 6, 2025 14:00 ET (19:00 UTC)
  assert.equal(getActiveSessionDate(Date.parse('2025-12-06T19:00:00Z')), '2025-12-05');
  // Sunday Dec 7, 2025 20:00 ET (Dec 8 01:00 UTC)
  assert.equal(getActiveSessionDate(Date.parse('2025-12-08T01:00:00Z')), '2025-12-05');
  // Monday Dec 8, 2025 09:24 ET (14:24 UTC) -> still Friday
  assert.equal(getActiveSessionDate(Date.parse('2025-12-08T14:24:00Z')), '2025-12-05');
  // Monday Dec 8, 2025 09:25 ET (14:25 UTC) -> rolls to Monday
  assert.equal(getActiveSessionDate(Date.parse('2025-12-08T14:25:00Z')), '2025-12-08');
  // Tuesday Dec 9, 2025 08:00 ET (13:00 UTC) -> still Monday
  assert.equal(getActiveSessionDate(Date.parse('2025-12-09T13:00:00Z')), '2025-12-08');
});

test('getActiveSessionDate skips US market holidays', () => {
  // MLK Day Monday 2026-01-19 at 11:00 ET (16:00 UTC) -> stays Friday 2026-01-16
  assert.equal(getActiveSessionDate(Date.parse('2026-01-19T16:00:00Z')), '2026-01-16');
  // Tuesday 2026-01-20 09:25 ET (14:25 UTC) -> rolls to Tuesday
  assert.equal(getActiveSessionDate(Date.parse('2026-01-20T14:25:00Z')), '2026-01-20');
});

test('isOptionsMarketOpen detects regular trading hours accurately', () => {
  // Monday 10:00 ET (15:00 UTC) -> open
  assert.equal(isOptionsMarketOpen(Date.parse('2025-12-08T15:00:00Z')), true);
  // Monday 09:25 ET (14:25 UTC) -> closed
  assert.equal(isOptionsMarketOpen(Date.parse('2025-12-08T14:25:00Z')), false);
  // Monday 17:00 ET (22:00 UTC) -> closed
  assert.equal(isOptionsMarketOpen(Date.parse('2025-12-08T22:00:00Z')), false);
  // Saturday -> closed
  assert.equal(isOptionsMarketOpen(Date.parse('2025-12-06T16:00:00Z')), false);
});

test('isEquityExtendedHours detects pre-market and after-hours accurately', () => {
  // Monday 07:30 ET (12:30 UTC) -> pre-market
  assert.equal(isEquityExtendedHours(Date.parse('2025-12-08T12:30:00Z')), true);
  // Monday 10:00 ET (15:00 UTC) -> regular hours, not extended
  assert.equal(isEquityExtendedHours(Date.parse('2025-12-08T15:00:00Z')), false);
  // Monday 17:30 ET (22:30 UTC) -> after-hours
  assert.equal(isEquityExtendedHours(Date.parse('2025-12-08T22:30:00Z')), true);
  // Saturday -> closed
  assert.equal(isEquityExtendedHours(Date.parse('2025-12-06T15:00:00Z')), false);
});

test('isRegularEquityMarketOpen and sanitizeMoveAlertsConfig enforce defaults and market hours', () => {
  assert.equal(isRegularEquityMarketOpen(Date.parse('2025-12-08T15:00:00Z')), true); // 10:00 ET
  assert.equal(isRegularEquityMarketOpen(Date.parse('2025-12-08T14:29:00Z')), false); // 09:29 ET
  assert.equal(isRegularEquityMarketOpen(Date.parse('2025-12-08T21:05:00Z')), false); // 16:05 ET

  const def = sanitizeMoveAlertsConfig(null);
  assert.equal(def.enabled, false);
  assert.equal(def.pushSchedule, 'extended');
  assert.equal(def.items.length, 1);
  assert.equal(def.items[0].id, 'fast-mover-10m');
  assert.equal(def.items[0].enabled, true);
  assert.equal(def.items[0].pctThreshold, 3);
  assert.equal(def.items[0].dollarThreshold, 0.5);
  assert.equal(def.items[0].minVolume, 5000);
  assert.equal(def.items[0].windowMinutes, 10);

  const custom = sanitizeMoveAlertsConfig({
    enabled: false,
    pushSchedule: 'all',
    items: [{ id: 'fast-mover-10m', name: 'Ripper', enabled: false, pctThreshold: 5, dollarThreshold: 1.25, minVolume: 10000, windowMinutes: 15 }],
    overrides: {
      nvda: { enabled: true, pctThreshold: 6, dollarThreshold: 2.5, minVolume: 25000 },
      aapl: { enabled: null, pctThreshold: null, dollarThreshold: null, minVolume: null }
    }
  });
  assert.equal(custom.enabled, false);
  assert.equal(custom.pushSchedule, 'all');
  assert.equal(custom.items[0].name, 'Ripper');
  assert.equal(custom.items[0].enabled, false);
  assert.equal(custom.items[0].pctThreshold, 5);
  assert.equal(custom.items[0].dollarThreshold, 1.25);
  assert.equal(custom.items[0].minVolume, 10000);
  assert.equal(custom.items[0].windowMinutes, 15);
  assert.deepEqual(custom.overrides.NVDA, { enabled: true, pctThreshold: 6, dollarThreshold: 2.5, minVolume: 25000 });
  assert.equal(custom.overrides.AAPL, undefined);
});

test('UnusualWhalesClient caps concurrent REST requests at 2, prioritizes high over low, and retries 429', async () => {
  const client = new UnusualWhalesClient();
  client.apiKey = 'test-key';

  let inFlight = 0;
  let maxInFlight = 0;
  let attemptsForRetry = 0;
  const order = [];
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const u = String(url);
    order.push(u.split('?')[0].split('/').pop());

    await new Promise(r => setTimeout(r, 15));
    inFlight--;

    if (u.includes('retry-me') && attemptsForRetry === 0) {
      attemptsForRetry++;
      return new Response('concurrent_limit_exceeded', {
        status: 429,
        headers: { 'retry-after': '0.02' }
      });
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  try {
    const p1 = client.fetchUwJson('/api/a', {}, { priority: 'normal' });
    const p2 = client.fetchUwJson('/api/b', {}, { priority: 'normal' });
    const pLow = client.fetchUwJson('/api/low-news', {}, { priority: 'low' });
    const pHigh = client.fetchUwJson('/api/high-opt', {}, { priority: 'high' });
    const pRetry = client.fetchUwJson('/api/retry-me', {}, { priority: 'high', maxRetries: 2 });

    const results = await Promise.all([p1, p2, pLow, pHigh, pRetry]);
    assert.equal(results.every(r => r && r.ok === true), true);
    assert.ok(maxInFlight <= 2, `Expected maxInFlight <= 2, got ${maxInFlight}`);
    assert.ok(order.indexOf('high-opt') < order.indexOf('low-news'), `Expected high-opt before low-news in ${order.join(',')}`);
  } finally {
    globalThis.fetch = origFetch;
    clearInterval(client.metricsTimer);
  }
});
