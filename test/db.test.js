import test from 'node:test';
import assert from 'node:assert/strict';
import {
  _setPoolForTest,
  isDbEnabled,
  saveDbConfig,
  loadDbConfig,
  queueDbPrint,
  queueDbAlert,
  flushDbQueues,
  loadDbPrints,
  loadDbAlerts,
  clearDbSessionPrints,
  cleanupDbSessions
} from '../lib/db.js';

test('db persistence batches inserts, loads config/prints/alerts, and cleans up old sessions', async () => {
  const queries = [];
  const mockPool = {
    async query(sql, params = []) {
      queries.push({ sql: sql.trim(), params });
      if (sql.includes('SELECT config FROM app_config')) {
        return { rows: [{ config: { defaultVolume: 25, scope: 'watchlist' } }] };
      }
      if (sql.includes('SELECT payload FROM session_prints')) {
        return { rows: [{ payload: { id: 'p1', symbol: 'NVTS', timestamp: 2000 } }] };
      }
      if (sql.includes('SELECT payload FROM session_alerts')) {
        return { rows: [{ payload: { id: 'a1', symbol: 'NVTS', timestamp: 2000 } }] };
      }
      return { rows: [] };
    },
    async end() {}
  };

  _setPoolForTest(mockPool);
  try {
    assert.equal(isDbEnabled(), true);

    await saveDbConfig({ defaultVolume: 25 });
    const cfg = await loadDbConfig();
    assert.equal(cfg.defaultVolume, 25);

    // Queue prints/alerts from current and stale sessions
    queueDbPrint({ id: 'p-old', symbol: 'AAPL', timestamp: 1000 }, '2026-12-04');
    queueDbPrint({ id: 'p-new', symbol: 'NVTS', timestamp: 2000 }, '2026-12-05');
    queueDbAlert({ id: 'a-old', symbol: 'AAPL', timestamp: 1000 }, '2026-12-04');
    queueDbAlert({ id: 'a-new', symbol: 'NVTS', timestamp: 2000 }, '2026-12-05');

    // Cleanup before flush should drop stale queued items too
    await cleanupDbSessions('2026-12-05');
    await flushDbQueues();

    const printInsert = queries.find(q => q.sql.includes('INSERT INTO session_prints'));
    assert.ok(printInsert, 'Expected batch print insert');
    assert.equal(printInsert.params.includes('p-new'), true);
    assert.equal(printInsert.params.includes('p-old'), false);

    const alertInsert = queries.find(q => q.sql.includes('INSERT INTO session_alerts'));
    assert.ok(alertInsert, 'Expected batch alert insert');
    assert.equal(alertInsert.params.includes('a-new'), true);
    assert.equal(alertInsert.params.includes('a-old'), false);

    const loadedPrints = await loadDbPrints('2026-12-05');
    assert.equal(loadedPrints.length, 1);
    assert.equal(loadedPrints[0].id, 'p1');

    const loadedAlerts = await loadDbAlerts('2026-12-05');
    assert.equal(loadedAlerts.length, 1);
    assert.equal(loadedAlerts[0].id, 'a1');

    await clearDbSessionPrints('2026-12-05');
    const clearQuery = queries.find(q => q.sql.includes('DELETE FROM session_prints WHERE session_date = $1'));
    assert.ok(clearQuery, 'Expected clearDbSessionPrints DELETE query');
  } finally {
    _setPoolForTest(null);
  }
});
