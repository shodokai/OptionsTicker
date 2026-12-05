import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_USERS_FILE = path.join(__dirname, '..', 'data', 'users.json');

let pool = null;
let dbEnabled = false;
let pendingPrints = [];
let pendingAlerts = [];
let flushTimer = null;
let flushing = false;
const localSessions = new Map();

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
        user_id TEXT NOT NULL DEFAULT 'default',
        session_date TEXT NOT NULL,
        ts BIGINT NOT NULL,
        symbol TEXT NOT NULL,
        payload JSONB NOT NULL
      );

      ALTER TABLE session_prints ADD COLUMN IF NOT EXISTS user_id TEXT NOT NULL DEFAULT 'default';

      CREATE INDEX IF NOT EXISTS idx_session_prints_date_ts
        ON session_prints (session_date, ts DESC);

      CREATE INDEX IF NOT EXISTS idx_session_prints_user_date_ts
        ON session_prints (user_id, session_date, ts DESC);

      CREATE TABLE IF NOT EXISTS session_alerts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL DEFAULT 'default',
        session_date TEXT NOT NULL,
        ts BIGINT NOT NULL,
        symbol TEXT NOT NULL,
        payload JSONB NOT NULL
      );

      ALTER TABLE session_alerts ADD COLUMN IF NOT EXISTS user_id TEXT NOT NULL DEFAULT 'default';

      CREATE INDEX IF NOT EXISTS idx_session_alerts_date_ts
        ON session_alerts (session_date, ts DESC);

      CREATE INDEX IF NOT EXISTS idx_session_alerts_user_date_ts
        ON session_alerts (user_id, session_date, ts DESC);

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS user_sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at BIGINT NOT NULL
      );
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

export async function loadDbConfig(userId = 'default') {
  if (!dbEnabled || !pool) return null;
  try {
    const res = await pool.query('SELECT config FROM app_config WHERE id = $1', [String(userId)]);
    return res.rows[0]?.config || null;
  } catch (err) {
    console.error('PostgreSQL loadDbConfig error:', err.message);
    return null;
  }
}

export async function loadAllDbConfigs() {
  if (!dbEnabled || !pool) return [];
  try {
    const res = await pool.query('SELECT id, config FROM app_config');
    return res.rows;
  } catch (err) {
    console.error('PostgreSQL loadAllDbConfigs error:', err.message);
    return [];
  }
}

export async function saveDbConfig(cfg, userId = 'default') {
  if (!dbEnabled || !pool) return false;
  try {
    await pool.query(
      `INSERT INTO app_config (id, config, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_at = NOW()`,
      [String(userId), JSON.stringify(cfg)]
    );
    return true;
  } catch (err) {
    console.error('PostgreSQL saveDbConfig error:', err.message);
    return false;
  }
}

export function queueDbPrint(print, sessionDate, userId = 'default') {
  if (!dbEnabled || !print || !print.id || !sessionDate) return;
  const uid = String(userId || 'default');
  const rowId = uid === 'default' ? String(print.id) : `${uid}:${print.id}`;
  pendingPrints.push({
    id: rowId,
    userId: uid,
    sessionDate: String(sessionDate),
    ts: Number(print.timestamp) || Date.now(),
    symbol: String(print.symbol || ''),
    payload: print
  });
  if (pendingPrints.length >= 100) {
    flushDbQueues().catch(() => {});
  }
}

export function queueDbAlert(alert, sessionDate, userId = 'default') {
  if (!dbEnabled || !alert || !alert.id || !sessionDate) return;
  const uid = String(userId || 'default');
  const rowId = uid === 'default' ? String(alert.id) : `${uid}:${alert.id}`;
  pendingAlerts.push({
    id: rowId,
    userId: uid,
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
    cols.push(`($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}::jsonb)`);
    params.push(r.id, r.userId || 'default', r.sessionDate, r.ts, r.symbol, JSON.stringify(r.payload));
  }
  const sql = `
    INSERT INTO ${table} (id, user_id, session_date, ts, symbol, payload)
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

export async function loadDbPrints(sessionDate, limit = 100000, userId = 'default') {
  if (!dbEnabled || !pool || !sessionDate) return [];
  try {
    const res = await pool.query(
      `SELECT payload FROM session_prints
       WHERE session_date = $1 AND user_id = $2
       ORDER BY ts DESC
       LIMIT $3`,
      [String(sessionDate), String(userId), limit]
    );
    return res.rows.map(r => r.payload).filter(Boolean);
  } catch (err) {
    console.error('PostgreSQL loadDbPrints error:', err.message);
    return [];
  }
}

export async function loadDbAlerts(sessionDate, limit = 500, userId = 'default') {
  if (!dbEnabled || !pool || !sessionDate) return [];
  try {
    const res = await pool.query(
      `SELECT payload FROM session_alerts
       WHERE session_date = $1 AND user_id = $2
       ORDER BY ts DESC
       LIMIT $3`,
      [String(sessionDate), String(userId), limit]
    );
    return res.rows.map(r => r.payload).filter(Boolean);
  } catch (err) {
    console.error('PostgreSQL loadDbAlerts error:', err.message);
    return [];
  }
}

export async function clearDbSessionPrints(sessionDate, userId = 'default') {
  if (!sessionDate) return;
  const target = String(sessionDate);
  const uid = String(userId);
  pendingPrints = pendingPrints.filter(p => !(p.sessionDate === target && p.userId === uid));
  if (!dbEnabled || !pool) return;
  try {
    await pool.query('DELETE FROM session_prints WHERE session_date = $1 AND user_id = $2', [target, uid]);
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
  localSessions.clear();
}

function readLocalUsers() {
  try {
    if (!fs.existsSync(LOCAL_USERS_FILE)) return [];
    const arr = JSON.parse(fs.readFileSync(LOCAL_USERS_FILE, 'utf8'));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeLocalUsers(users) {
  try {
    fs.mkdirSync(path.dirname(LOCAL_USERS_FILE), { recursive: true });
    fs.writeFileSync(LOCAL_USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save users.json:', err.message);
  }
}

export async function getUsersCount() {
  if (dbEnabled && pool) {
    const res = await pool.query('SELECT COUNT(*)::int AS cnt FROM users');
    return Number(res.rows[0]?.cnt || 0);
  }
  return readLocalUsers().length;
}

export async function listUsers() {
  if (dbEnabled && pool) {
    const res = await pool.query('SELECT id, username, display_name AS "displayName" FROM users ORDER BY created_at ASC');
    return res.rows;
  }
  return readLocalUsers().map(u => ({ id: u.id, username: u.username, displayName: u.displayName }));
}

export async function findUserByUsername(username) {
  const uname = String(username || '').trim().toLowerCase();
  if (!uname) return null;
  if (dbEnabled && pool) {
    const res = await pool.query(
      'SELECT id, username, display_name AS "displayName", password_hash AS "passwordHash" FROM users WHERE username = $1',
      [uname]
    );
    return res.rows[0] || null;
  }
  return readLocalUsers().find(u => u.username === uname) || null;
}

export async function createUser({ id, username, displayName, passwordHash, maxUsers = 3 }) {
  const uname = String(username || '').trim().toLowerCase();
  if (dbEnabled && pool) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('LOCK TABLE users IN EXCLUSIVE MODE');
      const cntRes = await client.query('SELECT COUNT(*)::int AS cnt FROM users');
      if (Number(cntRes.rows[0]?.cnt || 0) >= maxUsers) {
        const err = new Error(`Account limit reached (${maxUsers}/${maxUsers} users registered).`);
        err.code = 'MAX_USERS_REACHED';
        throw err;
      }
      const dupRes = await client.query('SELECT id FROM users WHERE username = $1', [uname]);
      if (dupRes.rows.length > 0) {
        const err = new Error('Username is already taken.');
        err.code = 'USERNAME_TAKEN';
        throw err;
      }
      await client.query(
        'INSERT INTO users (id, username, display_name, password_hash) VALUES ($1, $2, $3, $4)',
        [id, uname, displayName || uname, passwordHash]
      );
      await client.query('COMMIT');
      return { id, username: uname, displayName: displayName || uname };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  const users = readLocalUsers();
  if (users.length >= maxUsers) {
    const err = new Error(`Account limit reached (${maxUsers}/${maxUsers} users registered).`);
    err.code = 'MAX_USERS_REACHED';
    throw err;
  }
  if (users.some(u => u.username === uname)) {
    const err = new Error('Username is already taken.');
    err.code = 'USERNAME_TAKEN';
    throw err;
  }
  const user = { id, username: uname, displayName: displayName || uname, passwordHash, createdAt: Date.now() };
  users.push(user);
  writeLocalUsers(users);
  return { id: user.id, username: user.username, displayName: user.displayName };
}

export async function createUserSession({ token, userId, expiresAt }) {
  if (dbEnabled && pool) {
    await pool.query(
      'INSERT INTO user_sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
      [token, userId, expiresAt]
    );
    return;
  }
  localSessions.set(token, { userId, expiresAt });
}

export async function findUserBySessionToken(token) {
  if (!token) return null;
  const now = Date.now();
  if (dbEnabled && pool) {
    const res = await pool.query(
      `SELECT u.id, u.username, u.display_name AS "displayName", s.expires_at AS "expiresAt"
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = $1`,
      [token]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (Number(row.expiresAt) <= now) {
      await pool.query('DELETE FROM user_sessions WHERE token = $1', [token]).catch(() => {});
      return null;
    }
    return { id: row.id, username: row.username, displayName: row.displayName };
  }
  const sess = localSessions.get(token);
  if (!sess) return null;
  if (sess.expiresAt <= now) {
    localSessions.delete(token);
    return null;
  }
  const u = readLocalUsers().find(x => x.id === sess.userId);
  return u ? { id: u.id, username: u.username, displayName: u.displayName } : null;
}

export async function deleteUserSession(token) {
  if (!token) return;
  if (dbEnabled && pool) {
    await pool.query('DELETE FROM user_sessions WHERE token = $1', [token]).catch(() => {});
    return;
  }
  localSessions.delete(token);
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
