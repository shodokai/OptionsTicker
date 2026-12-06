import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_USERS,
  sanitizeUsername,
  sanitizeEmail,
  deriveUsernameFromEmail,
  generateVerificationCode,
  hashPassword,
  verifyPassword,
  parseCookies,
  buildSessionCookie,
  clearSessionCookie
} from '../lib/auth.js';
import {
  _setPoolForTest,
  getUsersCount,
  createUser,
  findUserByUsername,
  createUserSession,
  findUserBySessionToken,
  deleteUserSession
} from '../lib/db.js';

test('auth helpers hash, verify, sanitize usernames/emails, and manage session cookies', () => {
  assert.equal(MAX_USERS, 4);
  assert.equal(sanitizeUsername('  Trader_One  '), 'trader_one');
  assert.equal(sanitizeUsername('ab'), '');
  assert.equal(sanitizeUsername('bad user!'), '');
  assert.equal(sanitizeEmail(' Trader@Example.com '), 'trader@example.com');
  assert.equal(sanitizeEmail('not-an-email'), '');
  assert.equal(deriveUsernameFromEmail('Trader.One+test@Example.com'), 'trader.one_test');
  assert.match(generateVerificationCode(), /^\d{6}$/);

  assert.throws(() => hashPassword('short7'), /8 characters/);
  const hash = hashPassword('supersecret');
  assert.equal(verifyPassword('supersecret', hash), true);
  assert.equal(verifyPassword('wrongpass', hash), false);
  assert.equal(verifyPassword('supersecret', 'badhash'), false);

  const cookieStr = buildSessionCookie('tok123', { secure: true, maxAgeSec: 600 });
  assert.ok(cookieStr.includes('ot_session=tok123'));
  assert.ok(cookieStr.includes('HttpOnly'));
  assert.ok(cookieStr.includes('Secure'));

  const parsed = parseCookies('foo=bar; ot_session=tok123');
  assert.equal(parsed.ot_session, 'tok123');

  const cleared = clearSessionCookie({ secure: true });
  assert.ok(cleared.includes('Max-Age=0'));
});

test('db user registration enforces 4-user cap and manages sessions', async () => {
  const users = [];
  const sessions = new Map();

  const mockPool = {
    async connect() {
      return {
        async query(sql, params = []) {
          if (sql.includes('SELECT COUNT(*)::int AS cnt FROM users')) {
            return { rows: [{ cnt: users.length }] };
          }
          if (sql.includes('SELECT id FROM users WHERE username')) {
            const found = users.find(u => u.username === params[0]);
            return { rows: found ? [{ id: found.id }] : [] };
          }
          if (sql.includes('INSERT INTO users')) {
            users.push({
              id: params[0],
              username: params[1],
              displayName: params[2],
              passwordHash: params[3]
            });
            return { rows: [] };
          }
          return { rows: [] };
        },
        release() {}
      };
    },
    async query(sql, params = []) {
      if (sql.includes('SELECT COUNT(*)::int AS cnt FROM users')) {
        return { rows: [{ cnt: users.length }] };
      }
      if (sql.includes('FROM users WHERE username')) {
        const found = users.find(u => u.username === params[0]);
        return { rows: found ? [found] : [] };
      }
      if (sql.includes('INSERT INTO user_sessions')) {
        sessions.set(params[0], { userId: params[1], expiresAt: params[2] });
        return { rows: [] };
      }
      if (sql.includes('FROM user_sessions s')) {
        const s = sessions.get(params[0]);
        if (!s) return { rows: [] };
        const u = users.find(x => x.id === s.userId);
        return { rows: u ? [{ id: u.id, username: u.username, displayName: u.displayName, expiresAt: s.expiresAt }] : [] };
      }
      if (sql.includes('DELETE FROM user_sessions')) {
        sessions.delete(params[0]);
        return { rows: [] };
      }
      return { rows: [] };
    },
    async end() {}
  };

  _setPoolForTest(mockPool);
  try {
    for (let i = 1; i <= 4; i++) {
      await createUser({
        id: `u${i}`,
        username: `user${i}`,
        displayName: `User ${i}`,
        passwordHash: hashPassword('password123'),
        maxUsers: 4
      });
    }
    assert.equal(await getUsersCount(), 4);

    await assert.rejects(
      () => createUser({
        id: 'u5',
        username: 'user5',
        displayName: 'User 5',
        passwordHash: hashPassword('password123'),
        maxUsers: 4
      }),
      (err) => err.code === 'MAX_USERS_REACHED'
    );

    const found = await findUserByUsername('user1');
    assert.equal(found.username, 'user1');

    await createUserSession({ token: 't1', userId: 'u1', expiresAt: Date.now() + 60000 });
    const sessUser = await findUserBySessionToken('t1');
    assert.equal(sessUser.username, 'user1');

    await deleteUserSession('t1');
    assert.equal(await findUserBySessionToken('t1'), null);
  } finally {
    _setPoolForTest(null);
  }
});
