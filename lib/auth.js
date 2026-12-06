import crypto from 'node:crypto';

export const MAX_USERS = Math.max(1, Number(process.env.MAX_USERS || 4) || 4);
export const SESSION_COOKIE_NAME = 'ot_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function sanitizeUsername(raw) {
  const s = String(raw || '').trim();
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(s)) return '';
  return s.toLowerCase();
}

export function sanitizeEmail(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s.length > 120) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return '';
  return s;
}

export function deriveUsernameFromEmail(email) {
  const clean = sanitizeEmail(email);
  if (!clean) return '';
  const local = clean.split('@')[0].replace(/[^a-z0-9_.-]/g, '_').replace(/^[._-]+|[._-]+$/g, '');
  const base = (local || 'user').slice(0, 24);
  return base.length >= 3 ? base : `${base}user`.slice(0, 8);
}

export function generateVerificationCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export async function sendAuthEmail({ to, subject, text, html }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.EMAIL_FROM || 'Options Ticker <onboarding@resend.dev>').trim();
  if (!apiKey) {
    console.log(`[AUTH EMAIL - RESEND_API_KEY not set] To: ${to} | Subject: ${subject} | ${text}`);
    return { sent: false, fallback: true };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from, to: [to], subject, text, html })
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Email delivery failed (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }
  return { sent: true, fallback: false };
}

export function hashPassword(password) {
  const pwd = String(password || '');
  if (pwd.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pwd, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const pwd = String(password || '');
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(pwd, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function parseCookies(cookieHeader) {
  const out = {};
  const raw = String(cookieHeader || '');
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
    }
  }
  return out;
}

export function buildSessionCookie(token, { secure = false, maxAgeSec = Math.floor(SESSION_TTL_MS / 1000) } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie({ secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
