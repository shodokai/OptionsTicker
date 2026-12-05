import pg from 'pg';

const { Pool } = pg;

let pool = null;
let dbEnabled = false;
let pendingPrints = [];
let pendingAlerts = [];
let flushTimer = null;
let flushing = false;

function resolveSslOption(connStr) {
  const s = String(connStr || '').toLowerCase();
  if (!s) return false;
  if (process.env.PGSSLMODE === 'disable') return false;
  if (s.includes('railway.internal') || s.includes('localhost') || s.includes('127.0.0.1')) {
    return false;
  }
  return { rejectUnauthorized: false };
}

export function isDbEnabled() {
  return dbEnabled;
}

export async function initDb() {
  const connStr = String(process.env.DATABASE_URL || '').trim();
  if (!connStr) {
    dbEnabled = false;
    return false;
  }

  try {
    pool = new Pool({
      connectionString: connStr,
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 8000,
      ssl: resolveSslOption(connStr)
    });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_config (
        id TEXT PRIMARY KEY,
        config JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS session_prints (
        id TEXT PRIMARY KEY,
        session_date TEXT NOT NULL,
        ts BIGINT NOT NULL,
        symbol TEXT NOT NULL,
        payload JSONB NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_session_prints_date_ts
        ON session_prints (session_date, ts DESC);

      CREATE TABLE IF NOT EXISTS session_alerts (
        id TEXT PRIMARY KEY,
        session_date TEXT NOT NULL,
        ts BIGINT NOT NULL,
        symbol TEXT NOT NULL,
        payload JSONB NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_session_alerts_date_ts
        ON session_alerts (session_date, ts DESC);
    `);

    dbEnabled = true;
    flushTimer = setInterval(() => {
      flushDbQueues().catch(() => {});
    }, 250);
    if (flushTimer.unref) flushTimer.unref();

    console.log('PostgreSQL persistence initialized (DATABASE_URL)');
    return true;
  } catch (err) {
    console.error('PostgreSQL init failed, falling back to local file persistence:', err.message);
    if (pool) {
      try { await pool.end(); } catch { /* ignore */ }
      pool = null;
    }
    dbEnabled = false;
    return false;
  }
}

export async function loadDbConfig() {
  if (!dbEnabled || !pool) return null;
  try {
    const res = await pool.query('SELECT config FROM app_config WHERE id = $1', ['default']);
    return res.rows[0]?.config || null;
  } catch (err) {
    console.error('PostgreSQL loadDbConfig error:', err.message);
    return null;
  }
}

export async function saveDbConfig(cfg) {
  if (!dbEnabled || !pool) return false;
  try {
    await pool.query(
      `INSERT INTO app_config (id, config, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_at = NOW()`,
      ['default', JSON.stringify(cfg)]
    );
    return true;
  } catch (err) {
    console.error('PostgreSQL saveDbConfig error:', err.message);
    return false;
  }
}

export function queueDbPrint(print, sessionDate) {
  if (!dbEnabled || !print || !print.id || !sessionDate) return;
  pendingPrints.push({
    id: String(print.id),
    sessionDate: String(sessionDate),
    ts: Number(print.timestamp) || Date.now(),
    symbol: String(print.symbol || ''),
    payload: print
  });
  if (pendingPrints.length >= 100) {
    flushDbQueues().catch(() => {});
  }
}

export function queueDbAlert(alert, sessionDate) {
  if (!dbEnabled || !alert || !alert.id || !sessionDate) return;
  pendingAlerts.push({
    id: String(alert.id),
    sessionDate: String(sessionDate),
    ts: Number(alert.timestamp) || Date.now(),
    symbol: String(alert.symbol || ''),
    payload: alert
  });
  if (pendingAlerts.length >= 25) {
    flushDbQueues().catch(() => {});
  }
}

async function insertBatch(table, rows) {
  if (!pool || rows.length === 0) return;
  const cols = [];
  const params = [];
  let idx = 1;
  for (const r of rows) {
    cols.push(`($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}::jsonb)`);
    params.push(r.id, r.sessionDate, r.ts, r.symbol, JSON.stringify(r.payload));
  }
  const sql = `
    INSERT INTO ${table} (id, session_date, ts, symbol, payload)
    VALUES ${cols.join(', ')}
    ON CONFLICT (id) DO NOTHING
  `;
  await pool.query(sql, params);
}

export async function flushDbQueues() {
  if (!dbEnabled || !pool || flushing) return;
  if (pendingPrints.length === 0 && pendingAlerts.length === 0) return;
  flushing = true;
  try {
    while (pendingPrints.length > 0) {
      const chunk = pendingPrints.splice(0, 100);
      await insertBatch('session_prints', chunk);
    }
    while (pendingAlerts.length > 0) {
      const chunk = pendingAlerts.splice(0, 50);
      await insertBatch('session_alerts', chunk);
    }
  } catch (err) {
    console.error('PostgreSQL flush error:', err.message);
  } finally {
    flushing = false;
  }
}

export async function loadDbPrints(sessionDate, limit = 100000) {
  if (!dbEnabled || !pool || !sessionDate) return [];
  try {
    const res = await pool.query(
      `SELECT payload FROM session_prints
       WHERE session_date = $1
       ORDER BY ts DESC
       LIMIT $2`,
      [String(sessionDate), limit]
    );
    return res.rows.map(r => r.payload).filter(Boolean);
  } catch (err) {
    console.error('PostgreSQL loadDbPrints error:', err.message);
    return [];
  }
}

export async function loadDbAlerts(sessionDate, limit = 500) {
  if (!dbEnabled || !pool || !sessionDate) return [];
  try {
    const res = await pool.query(
      `SELECT payload FROM session_alerts
       WHERE session_date = $1
       ORDER BY ts DESC
       LIMIT $2`,
      [String(sessionDate), limit]
    );
    return res.rows.map(r => r.payload).filter(Boolean);
  } catch (err) {
    console.error('PostgreSQL loadDbAlerts error:', err.message);
    return [];
  }
}

export async function clearDbSessionPrints(sessionDate) {
  if (!sessionDate) return;
  const target = String(sessionDate);
  pendingPrints = pendingPrints.filter(p => p.sessionDate !== target);
  if (!dbEnabled || !pool) return;
  try {
    await pool.query('DELETE FROM session_prints WHERE session_date = $1', [target]);
  } catch (err) {
    console.error('PostgreSQL clearDbSessionPrints error:', err.message);
  }
}

export async function cleanupDbSessions(activeSessionDate) {
  if (!activeSessionDate) return;
  const active = String(activeSessionDate);
  pendingPrints = pendingPrints.filter(p => p.sessionDate >= active);
  pendingAlerts = pendingAlerts.filter(a => a.sessionDate >= active);
  if (!dbEnabled || !pool) return;
  try {
    await pool.query('DELETE FROM session_prints WHERE session_date < $1', [active]);
    await pool.query('DELETE FROM session_alerts WHERE session_date < $1', [active]);
  } catch (err) {
    console.error('PostgreSQL cleanupDbSessions error:', err.message);
  }
}

export function _setPoolForTest(mockPool) {
  pool = mockPool;
  dbEnabled = Boolean(mockPool);
  pendingPrints = [];
  pendingAlerts = [];
}

export async function closeDb() {
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = null;
  }
  await flushDbQueues();
  if (pool) {
    try { await pool.end(); } catch { /* ignore */ }
    pool = null;
  }
  dbEnabled = false;
}
