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
        email TEXT,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        email_verified BOOLEAN NOT NULL DEFAULT FALSE,
        verify_code TEXT,
        verify_expires BIGINT,
        reset_code TEXT,
        reset_expires BIGINT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS verify_code TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS verify_expires BIGINT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_code TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_expires BIGINT;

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
      `SELECT id, username, email, display_name AS "displayName", password_hash AS "passwordHash",
              email_verified AS "emailVerified", verify_code AS "verifyCode", verify_expires AS "verifyExpires",
              reset_code AS "resetCode", reset_expires AS "resetExpires"
       FROM users WHERE username = $1`,
      [uname]
    );
    return res.rows[0] || null;
  }
  return readLocalUsers().find(u => u.username === uname) || null;
}

export async function findUserByEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return null;
  if (dbEnabled && pool) {
    const res = await pool.query(
      `SELECT id, username, email, display_name AS "displayName", password_hash AS "passwordHash",
              email_verified AS "emailVerified", verify_code AS "verifyCode", verify_expires AS "verifyExpires",
              reset_code AS "resetCode", reset_expires AS "resetExpires"
       FROM users WHERE LOWER(email) = $1`,
      [clean]
    );
    return res.rows[0] || null;
  }
  return readLocalUsers().find(u => String(u.email || '').toLowerCase() === clean) || null;
}

export async function findUserById(id) {
  const uid = String(id || '').trim();
  if (!uid) return null;
  if (dbEnabled && pool) {
    const res = await pool.query(
      `SELECT id, username, email, display_name AS "displayName", password_hash AS "passwordHash",
              email_verified AS "emailVerified"
       FROM users WHERE id = $1`,
      [uid]
    );
    return res.rows[0] || null;
  }
  return readLocalUsers().find(u => u.id === uid) || null;
}

export async function createUser({
  id,
  username,
  email = '',
  displayName,
  passwordHash,
  emailVerified = false,
  verifyCode = null,
  verifyExpires = null,
  maxUsers = 3
}) {
  const uname = String(username || '').trim().toLowerCase();
  const cleanEmail = String(email || '').trim().toLowerCase();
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
      if (cleanEmail) {
        const dupEmail = await client.query('SELECT id FROM users WHERE LOWER(email) = $1', [cleanEmail]);
        if (dupEmail.rows.length > 0) {
          const err = new Error('Email is already registered.');
          err.code = 'EMAIL_TAKEN';
          throw err;
        }
      }
      await client.query(
        `INSERT INTO users (id, username, email, display_name, password_hash, email_verified, verify_code, verify_expires)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, uname, cleanEmail || null, displayName || uname, passwordHash, Boolean(emailVerified), verifyCode, verifyExpires]
      );
      await client.query('COMMIT');
      return { id, username: uname, email: cleanEmail, displayName: displayName || uname, emailVerified: Boolean(emailVerified) };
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
  if (cleanEmail && users.some(u => String(u.email || '').toLowerCase() === cleanEmail)) {
    const err = new Error('Email is already registered.');
    err.code = 'EMAIL_TAKEN';
    throw err;
  }
  const user = {
    id,
    username: uname,
    email: cleanEmail,
    displayName: displayName || uname,
    passwordHash,
    emailVerified: Boolean(emailVerified),
    verifyCode,
    verifyExpires,
    resetCode: null,
    resetExpires: null,
    createdAt: Date.now()
  };
  users.push(user);
  writeLocalUsers(users);
  return { id: user.id, username: user.username, email: user.email, displayName: user.displayName, emailVerified: user.emailVerified };
}

export async function setUserVerifyCode(userId, code, expiresAt) {
  if (dbEnabled && pool) {
    await pool.query('UPDATE users SET verify_code = $1, verify_expires = $2 WHERE id = $3', [code, expiresAt, userId]);
    return;
  }
  const users = readLocalUsers();
  const u = users.find(x => x.id === userId);
  if (u) { u.verifyCode = code; u.verifyExpires = expiresAt; writeLocalUsers(users); }
}

export async function markUserEmailVerified(userId) {
  if (dbEnabled && pool) {
    await pool.query('UPDATE users SET email_verified = TRUE, verify_code = NULL, verify_expires = NULL WHERE id = $1', [userId]);
    return;
  }
  const users = readLocalUsers();
  const u = users.find(x => x.id === userId);
  if (u) { u.emailVerified = true; u.verifyCode = null; u.verifyExpires = null; writeLocalUsers(users); }
}

export async function setUserResetCode(userId, code, expiresAt) {
  if (dbEnabled && pool) {
    await pool.query('UPDATE users SET reset_code = $1, reset_expires = $2 WHERE id = $3', [code, expiresAt, userId]);
    return;
  }
  const users = readLocalUsers();
  const u = users.find(x => x.id === userId);
  if (u) { u.resetCode = code; u.resetExpires = expiresAt; writeLocalUsers(users); }
}

export async function updateUserPassword(userId, passwordHash) {
  if (dbEnabled && pool) {
    await pool.query(
      'UPDATE users SET password_hash = $1, reset_code = NULL, reset_expires = NULL WHERE id = $2',
      [passwordHash, userId]
    );
    return;
  }
  const users = readLocalUsers();
  const u = users.find(x => x.id === userId);
  if (u) { u.passwordHash = passwordHash; u.resetCode = null; u.resetExpires = null; writeLocalUsers(users); }
}

export async function updateUserEmail(userId, email, emailVerified = true) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (dbEnabled && pool) {
    const dup = await pool.query('SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2', [cleanEmail, userId]);
    if (dup.rows.length > 0) {
      const err = new Error('Email is already registered to another user.');
      err.code = 'EMAIL_TAKEN';
      throw err;
    }
    await pool.query(
      'UPDATE users SET email = $1, email_verified = $2, verify_code = NULL, verify_expires = NULL WHERE id = $3',
      [cleanEmail, Boolean(emailVerified), userId]
    );
    return;
  }
  const users = readLocalUsers();
  if (users.some(x => x.id !== userId && String(x.email || '').toLowerCase() === cleanEmail)) {
    const err = new Error('Email is already registered to another user.');
    err.code = 'EMAIL_TAKEN';
    throw err;
  }
  const u = users.find(x => x.id === userId);
  if (u) {
    u.email = cleanEmail;
    u.emailVerified = Boolean(emailVerified);
    u.verifyCode = null;
    u.verifyExpires = null;
    writeLocalUsers(users);
  }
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
      `SELECT u.id, u.username, u.email, u.display_name AS "displayName", u.email_verified AS "emailVerified", s.expires_at AS "expiresAt"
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
    return { id: row.id, username: row.username, email: row.email || '', displayName: row.displayName, emailVerified: Boolean(row.emailVerified) };
  }
  const sess = localSessions.get(token);
  if (!sess) return null;
  if (sess.expiresAt <= now) {
    localSessions.delete(token);
    return null;
  }
  const u = readLocalUsers().find(x => x.id === sess.userId);
  return u ? { id: u.id, username: u.username, email: u.email || '', displayName: u.displayName, emailVerified: Boolean(u.emailVerified) } : null;
}

export async function deleteUserSession(token) {
  if (!token) return;
  if (dbEnabled && pool) {
    await pool.query('DELETE FROM user_sessions WHERE token = $1', [token]).catch(() => {});
    return;
  }
  localSessions.delete(token);
}

const LOCAL_PUSH_FILE = path.join(__dirname, '..', 'data', 'push-subscriptions.json');
const LOCAL_SETTINGS_FILE = path.join(__dirname, '..', 'data', 'app-settings.json');

function readLocalJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeLocalJson(filePath, data) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch {}
}

export async function ensurePushTable() {
  if (!dbEnabled || !pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      subscription JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions (user_id);
  `);
}

export async function loadOrCreateAppSetting(key, createFn) {
  if (dbEnabled && pool) {
    try {
      const res = await pool.query('SELECT config FROM app_config WHERE id = $1 LIMIT 1', [String(key)]);
      if (res.rows[0]?.config) return res.rows[0].config;
      const val = await createFn();
      await pool.query(
        `INSERT INTO app_config (id, config, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING`,
        [String(key), JSON.stringify(val)]
      );
      const again = await pool.query('SELECT config FROM app_config WHERE id = $1 LIMIT 1', [String(key)]);
      return again.rows[0]?.config || val;
    } catch {
      return await createFn();
    }
  }
  const all = readLocalJson(LOCAL_SETTINGS_FILE, {});
  if (all[key]) return all[key];
  const val = await createFn();
  all[key] = val;
  writeLocalJson(LOCAL_SETTINGS_FILE, all);
  return val;
}

export async function savePushSubscription(userId, subscription) {
  const uid = String(userId || 'default');
  const endpoint = String(subscription?.endpoint || '').trim();
  if (!endpoint) return false;
  if (dbEnabled && pool) {
    await ensurePushTable();
    await pool.query(
      `INSERT INTO push_subscriptions (endpoint, user_id, subscription, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (endpoint) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         subscription = EXCLUDED.subscription,
         updated_at = NOW()`,
      [endpoint, uid, JSON.stringify(subscription)]
    );
    return true;
  }
  const all = readLocalJson(LOCAL_PUSH_FILE, {});
  const list = Array.isArray(all[uid]) ? all[uid] : [];
  const filtered = list.filter(s => s && s.endpoint !== endpoint);
  filtered.push(subscription);
  all[uid] = filtered;
  writeLocalJson(LOCAL_PUSH_FILE, all);
  return true;
}

export async function deletePushSubscription(userId, endpoint) {
  const uid = String(userId || 'default');
  const ep = String(endpoint || '').trim();
  if (!ep) return;
  if (dbEnabled && pool) {
    await ensurePushTable();
    await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [ep, uid]).catch(() => {});
    return;
  }
  const all = readLocalJson(LOCAL_PUSH_FILE, {});
  if (Array.isArray(all[uid])) {
    all[uid] = all[uid].filter(s => s && s.endpoint !== ep);
    writeLocalJson(LOCAL_PUSH_FILE, all);
  }
}

export async function listPushSubscriptions(userId) {
  const uid = String(userId || 'default');
  if (dbEnabled && pool) {
    await ensurePushTable();
    const res = await pool.query('SELECT subscription FROM push_subscriptions WHERE user_id = $1', [uid]);
    return res.rows.map(r => r.subscription).filter(Boolean);
  }
  const all = readLocalJson(LOCAL_PUSH_FILE, {});
  return Array.isArray(all[uid]) ? all[uid] : [];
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
