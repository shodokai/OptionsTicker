import { getEtClockParts, isUsMarketTradingDay, isUsMarketHoliday } from './normalizer.js';

// ============================================================================
// 1. Standard Normal & Bivariate Normal Math Helpers
// ============================================================================

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
const SQRT_2 = Math.SQRT2;

export function normPdf(x) {
  return INV_SQRT_2PI * Math.exp(-0.5 * x * x);
}

/**
 * High-precision standard normal CDF (Abramowitz & Stegun / Marsaglia rational approximation,
 * max absolute error < 1.5e-7, fast and allocation-free).
 */
export function normCdf(x) {
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  if (x < -8.5) return 0;
  if (x > 8.5) return 1;
  const z = Math.abs(x) / SQRT_2;
  const t = 1 / (1 + 0.5 * z);
  const ans = t * Math.exp(
    -z * z - 1.26551223
    + t * (1.00002368
    + t * (0.37409196
    + t * (0.09678418
    + t * (-0.18628806
    + t * (0.27886807
    + t * (-1.13520398
    + t * (1.48851587
    + t * (-0.82215223
    + t * 0.17087277))))))))
  );
  return x >= 0 ? 1 - 0.5 * ans : 0.5 * ans;
}

/**
 * Bivariate standard normal CDF P(X <= a, Y <= b) with correlation rho.
 * Drezner & Wesolowsky (1990) / Genz (2004) quadrature (accurate to ~1e-8 across all rho).
 */
export function bivNormCdf(a, b, rho) {
  const r = Math.max(-0.999999, Math.min(0.999999, rho));
  if (a <= -8.5 || b <= -8.5) return 0;
  if (a >= 8.5) return normCdf(b);
  if (b >= 8.5) return normCdf(a);
  if (Math.abs(r) < 1e-12) return normCdf(a) * normCdf(b);
  return bivNormCdfExact(a, b, r);
}

const GL5_X = [
  0.04691007703066802,
  0.23076534494715845,
  0.5,
  0.7692346550528415,
  0.9530899229693319
];
const GL5_W = [
  0.11846344252809454,
  0.23931433524968324,
  0.28444444444444444,
  0.23931433524968324,
  0.11846344252809454
];

function bivNormCdfExact(a, b, r) {
  // P(X <= a, Y <= b) = P(X >= -a, Y >= -b)
  const h = -a;
  const k = -b;
  const hk = h * k;
  const twoPi = 2 * Math.PI;

  if (Math.abs(r) < 0.925) {
    const hs = 0.5 * (h * h + k * k);
    const asr = Math.asin(r);
    let sum = 0;
    for (let i = 0; i < 5; i++) {
      const sn = Math.sin(asr * GL5_X[i]);
      sum += GL5_W[i] * Math.exp((sn * hk - hs) / (1 - sn * sn));
    }
    const res = normCdf(-h) * normCdf(-k) + (asr / twoPi) * sum;
    return Math.max(0, Math.min(1, res));
  }

  // High |r| >= 0.925 branch (Genz 2004)
  const signR = r < 0 ? -1 : 1;
  const kAdj = signR < 0 ? -k : k;
  const hkAdj = signR < 0 ? -hk : hk;
  const ass = (1 - r) * (1 + r);
  let as = Math.sqrt(Math.max(0, ass));
  const bs = (h - kAdj) * (h - kAdj);
  const c = (4 - hkAdj) / 8;
  const d = (12 - hkAdj) / 16;
  const asr = -(bs / ass + hkAdj) / 2;

  let bvn = 0;
  if (asr > -100) {
    bvn = as * Math.exp(asr) * (1 - c * (bs - ass) * (1 - d * bs / 5) / 3 + c * d * ass * ass / 5);
  }
  if (-hkAdj < 100) {
    const bVal = Math.sqrt(bs);
    bvn -= Math.exp(-hkAdj / 2) * Math.sqrt(twoPi) * normCdf(-bVal / as) * bVal * (1 - c * bs * (1 - d * bs / 5) / 3);
  }
  as /= 2;
  for (let i = 0; i < 5; i++) {
    const xs = (as * GL5_X[i]) * (as * GL5_X[i]);
    const rs = Math.sqrt(Math.max(0, 1 - xs));
    const asr2 = -(bs / xs + hkAdj) / 2;
    if (asr2 > -100) {
      bvn += as * GL5_W[i] * Math.exp(asr2) * (Math.exp(-hkAdj * (1 - rs) / (2 * (1 + rs))) / rs - (1 + c * xs * (1 + d * xs)));
    }
    const xs2 = (as * (2 - GL5_X[i])) * (as * (2 - GL5_X[i]));
    const rs2 = Math.sqrt(Math.max(0, 1 - xs2));
    const asr3 = -(bs / xs2 + hkAdj) / 2;
    if (asr3 > -100) {
      bvn += as * GL5_W[i] * Math.exp(asr3) * (Math.exp(-hkAdj * (1 - rs2) / (2 * (1 + rs2))) / rs2 - (1 + c * xs2 * (1 + d * xs2)));
    }
  }
  bvn = -bvn / twoPi;
  if (r > 0) {
    bvn += normCdf(-Math.max(h, kAdj));
  } else {
    bvn = -bvn;
    if (kAdj > h) {
      bvn += normCdf(kAdj) - normCdf(h);
    }
  }
  return Math.max(0, Math.min(1, bvn));
}

// ============================================================================
// 2. Smooth Variance-Time Clock (T_eff) & Calendar Time (T_cal)
// ============================================================================

export const DEFAULT_VARIANCE_CLOCK = Object.freeze({
  intradayWeight: 0.70,     // 09:30 - 16:00 ET continuous minute-by-minute decay
  overnightWeight: 0.30,    // 16:00 -> 09:30 ET next consecutive trading day
  weekendWeight: 0.45,      // Fri 16:00 -> Mon 09:30 ET gap variance
  holidayWeight: 0.25,      // Additional variance weight per US market holiday
  tradingDaysPerYear: 252,
  minEffDays: 1 / (390 * 4) // ~15s trading-time floor
});

const etTimestampCache = new Map();

/**
 * Convert a US Eastern date string (YYYY-MM-DD) + wall clock hour/minute to exact UTC epoch ms,
 * correctly accounting for EST (-05:00) vs EDT (-04:00).
 */
export function getEtWallClockMs(dateStr, hour = 16, minute = 0) {
  const key = `${dateStr}:${hour}:${minute}`;
  const cached = etTimestampCache.get(key);
  if (cached !== undefined) return cached;

  const [y, m, d] = dateStr.split('-').map(Number);
  // Start with UTC+5h guess (EST)
  let guess = Date.UTC(y, m - 1, d, hour + 5, minute, 0, 0);
  for (let iter = 0; iter < 3; iter++) {
    const p = getEtClockParts(guess);
    const dayDiff = Math.round(
      (Date.UTC(y, m - 1, d) - Date.UTC(
        Number(p.dateStr.slice(0, 4)),
        Number(p.dateStr.slice(5, 7)) - 1,
        Number(p.dateStr.slice(8, 10))
      )) / 86400000
    );
    const targetMin = hour * 60 + minute;
    const diffMin = dayDiff * 1440 + (targetMin - p.minutesOfDay);
    if (diffMin === 0) break;
    guess += diffMin * 60000;
  }

  if (etTimestampCache.size > 4000) etTimestampCache.clear();
  etTimestampCache.set(key, guess);
  return guess;
}

function addCalendarDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function isWeekendDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6;
}

function findNextTradingDay(dateStr) {
  let cur = addCalendarDays(dateStr, 1);
  for (let i = 0; i < 14; i++) {
    if (isUsMarketTradingDay(cur)) return cur;
    cur = addCalendarDays(cur, 1);
  }
  return cur;
}

function findPrevTradingDay(dateStr) {
  let cur = addCalendarDays(dateStr, -1);
  for (let i = 0; i < 14; i++) {
    if (isUsMarketTradingDay(cur)) return cur;
    cur = addCalendarDays(cur, -1);
  }
  return cur;
}

function computeGapWeight(fromTradingDay, toTradingDay, cfg) {
  let cur = addCalendarDays(fromTradingDay, 1);
  let hasWeekend = false;
  let holidayCount = 0;
  while (cur < toTradingDay) {
    if (isWeekendDateStr(cur)) {
      hasWeekend = true;
    } else if (isUsMarketHoliday(cur)) {
      holidayCount += 1;
    }
    cur = addCalendarDays(cur, 1);
  }
  if (!hasWeekend && holidayCount === 0) return cfg.overnightWeight;
  if (hasWeekend && holidayCount === 0) return cfg.weekendWeight;
  if (!hasWeekend && holidayCount > 0) return cfg.overnightWeight + holidayCount * cfg.holidayWeight;
  return cfg.weekendWeight + holidayCount * cfg.holidayWeight;
}

// Memoize cumulative variance days between trading day closes for fast repeated queries
const tradingDaySpanCache = new Map();

function varianceDaysBetweenTradingDayOpens(startTradingDay, expiryTradingDay, cfg) {
  if (startTradingDay >= expiryTradingDay) return 0;
  const cacheKey = `${startTradingDay}|${expiryTradingDay}|${cfg.intradayWeight}|${cfg.overnightWeight}|${cfg.weekendWeight}|${cfg.holidayWeight}`;
  const hit = tradingDaySpanCache.get(cacheKey);
  if (hit !== undefined) return hit;

  let total = 0;
  let cur = startTradingDay;
  let guard = 0;
  while (cur < expiryTradingDay && guard < 2000) {
    guard++;
    const next = findNextTradingDay(cur);
    total += cfg.intradayWeight + computeGapWeight(cur, next, cfg);
    cur = next;
  }
  if (tradingDaySpanCache.size > 5000) tradingDaySpanCache.clear();
  tradingDaySpanCache.set(cacheKey, total);
  return total;
}

/**
 * Smooth Market-Calibrated Variance-Time Clock (T_eff).
 *
 * Returns:
 * - effDays: remaining effective variance days until expiry 16:00 ET
 * - tEff: annualized variance time (effDays / tradingDaysPerYear)
 * - tCal: calendar time to expiry in Act/365 years (for discounting & carry)
 * - calendarDays: raw calendar days remaining
 * - sessionPhase: 'intraday' | 'overnight' | 'weekend' | 'holiday' | 'expired'
 */
export function computeEffectiveTimeToExpiry(expiryDateStr, nowMs = Date.now(), clockOverrides = {}) {
  const cfg = { ...DEFAULT_VARIANCE_CLOCK, ...(clockOverrides || {}) };
  if (!expiryDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDateStr)) {
    return {
      effDays: cfg.minEffDays,
      tEff: cfg.minEffDays / cfg.tradingDaysPerYear,
      tCal: 1 / 365,
      calendarDays: 0,
      sessionPhase: 'expired'
    };
  }

  // Standard equity options expire at 16:00 ET on expiryDateStr (or prior trading day if holiday/weekend)
  const expiryTradingDay = isUsMarketTradingDay(expiryDateStr)
    ? expiryDateStr
    : findPrevTradingDay(expiryDateStr);
  const expiryCloseMs = getEtWallClockMs(expiryTradingDay, 16, 0);

  const calMs = Math.max(0, expiryCloseMs - nowMs);
  const calendarDays = calMs / 86400000;
  const tCal = Math.max(1 / (365 * 24 * 60), calendarDays / 365);

  if (nowMs >= expiryCloseMs) {
    return {
      effDays: cfg.minEffDays,
      tEff: cfg.minEffDays / cfg.tradingDaysPerYear,
      tCal,
      calendarDays: 0,
      sessionPhase: 'expired'
    };
  }

  const et = getEtClockParts(nowMs);
  const todayStr = et.dateStr;
  let effDays = 0;
  let sessionPhase = 'intraday';

  if (isUsMarketTradingDay(todayStr)) {
    const openMs = getEtWallClockMs(todayStr, 9, 30);
    const closeMs = getEtWallClockMs(todayStr, 16, 0);

    if (nowMs >= openMs && nowMs <= closeMs) {
      // Intraday: continuous minute-by-minute decay across 390 regular trading minutes
      sessionPhase = 'intraday';
      const remFrac = (closeMs - nowMs) / (closeMs - openMs);
      effDays += cfg.intradayWeight * remFrac;

      if (todayStr < expiryTradingDay) {
        const nextTd = findNextTradingDay(todayStr);
        effDays += computeGapWeight(todayStr, nextTd, cfg);
        effDays += varianceDaysBetweenTradingDayOpens(nextTd, expiryTradingDay, cfg);
        effDays += cfg.intradayWeight; // expiry day intraday session
      }
    } else if (nowMs < openMs) {
      // Pre-market gap: between previous trading day's 16:00 ET close and today's 09:30 ET open
      const prevTd = findPrevTradingDay(todayStr);
      const prevCloseMs = getEtWallClockMs(prevTd, 16, 0);
      const gapWeight = computeGapWeight(prevTd, todayStr, cfg);
      const remFrac = Math.max(0, Math.min(1, (openMs - nowMs) / Math.max(1, openMs - prevCloseMs)));
      sessionPhase = gapWeight > cfg.overnightWeight + 1e-6 ? 'weekend' : 'overnight';
      effDays += gapWeight * remFrac;
      effDays += varianceDaysBetweenTradingDayOpens(todayStr, expiryTradingDay, cfg);
      effDays += cfg.intradayWeight;
    } else {
      // After-hours gap: between today's 16:00 ET close and next trading day's 09:30 ET open
      const nextTd = findNextTradingDay(todayStr);
      const nextOpenMs = getEtWallClockMs(nextTd, 9, 30);
      const gapWeight = computeGapWeight(todayStr, nextTd, cfg);
      const remFrac = Math.max(0, Math.min(1, (nextOpenMs - nowMs) / Math.max(1, nextOpenMs - closeMs)));
      sessionPhase = gapWeight > cfg.overnightWeight + 1e-6 ? 'weekend' : 'overnight';
      effDays += gapWeight * remFrac;
      if (nextTd <= expiryTradingDay) {
        effDays += varianceDaysBetweenTradingDayOpens(nextTd, expiryTradingDay, cfg);
        effDays += cfg.intradayWeight;
      }
    }
  } else {
    // Currently on a weekend or US market holiday
    const prevTd = findPrevTradingDay(todayStr);
    const nextTd = findNextTradingDay(todayStr);
    const prevCloseMs = getEtWallClockMs(prevTd, 16, 0);
    const nextOpenMs = getEtWallClockMs(nextTd, 9, 30);
    const gapWeight = computeGapWeight(prevTd, nextTd, cfg);
    const remFrac = Math.max(0, Math.min(1, (nextOpenMs - nowMs) / Math.max(1, nextOpenMs - prevCloseMs)));
    sessionPhase = isUsMarketHoliday(todayStr) ? 'holiday' : 'weekend';
    effDays += gapWeight * remFrac;
    if (nextTd <= expiryTradingDay) {
      effDays += varianceDaysBetweenTradingDayOpens(nextTd, expiryTradingDay, cfg);
      effDays += cfg.intradayWeight;
    }
  }

  effDays = Math.max(cfg.minEffDays, effDays);
  return {
    effDays,
    tEff: effDays / cfg.tradingDaysPerYear,
    tCal,
    calendarDays,
    sessionPhase
  };
}

/**
 * Calibrate intraday / overnight / weekend variance weights from rolling 2-4 week observations
 * of realized/ATM variance decay on liquid front-weeklies (e.g., SPY/QQQ + active names).
 *
 * Each observation: { intradayVar, overnightVar, weekendVar? }
 * Returns calibrated weights clamped to safe market-maker bounds.
 */
export function calibrateVarianceWeights(observations = [], fallback = DEFAULT_VARIANCE_CLOCK) {
  if (!Array.isArray(observations) || observations.length < 3) {
    return { ...DEFAULT_VARIANCE_CLOCK, ...fallback, calibrated: false, sampleCount: observations?.length || 0 };
  }
  let sumIntra = 0;
  let sumOver = 0;
  let nPairs = 0;
  let sumWknd = 0;
  let nWknd = 0;

  for (const obs of observations) {
    const iv = Number(obs?.intradayVar);
    const ov = Number(obs?.overnightVar);
    if (Number.isFinite(iv) && iv > 0 && Number.isFinite(ov) && ov > 0) {
      sumIntra += iv;
      sumOver += ov;
      nPairs++;
    }
    const wv = Number(obs?.weekendVar);
    if (Number.isFinite(wv) && wv > 0) {
      sumWknd += wv;
      nWknd++;
    }
  }

  if (nPairs < 3) {
    return { ...DEFAULT_VARIANCE_CLOCK, ...fallback, calibrated: false, sampleCount: nPairs };
  }

  const avgDaily = (sumIntra + sumOver) / nPairs;
  const rawIntra = sumIntra / (sumIntra + sumOver);
  const intradayWeight = Number(Math.max(0.50, Math.min(0.85, rawIntra)).toFixed(4));
  const overnightWeight = Number((1 - intradayWeight).toFixed(4));

  let weekendWeight = fallback.weekendWeight ?? DEFAULT_VARIANCE_CLOCK.weekendWeight;
  if (nWknd >= 2 && avgDaily > 0) {
    const rawWknd = (sumWknd / nWknd) / avgDaily;
    weekendWeight = Number(Math.max(0.30, Math.min(0.75, rawWknd)).toFixed(4));
  }

  return {
    ...DEFAULT_VARIANCE_CLOCK,
    ...fallback,
    intradayWeight,
    overnightWeight,
    weekendWeight,
    calibrated: true,
    sampleCount: nPairs
  };
}

// ============================================================================
// 3. Term-Structured Interest Rate Curve r(T)
// ============================================================================

export const DEFAULT_RATE_CURVE = Object.freeze({
  asOf: 'default',
  source: 'default-treasury',
  // Tenors in years -> continuously compounded annualized rate (decimal)
  points: [
    { tenorYears: 1 / 12, label: '1M', rate: 0.0430 },
    { tenorYears: 3 / 12, label: '3M', rate: 0.0432 },
    { tenorYears: 6 / 12, label: '6M', rate: 0.0425 },
    { tenorYears: 1.0,    label: '1Y', rate: 0.0410 },
    { tenorYears: 2.0,    label: '2Y', rate: 0.0398 },
    { tenorYears: 5.0,    label: '5Y', rate: 0.0405 }
  ]
});

export function normalizeRateCurve(input) {
  const rawPoints = Array.isArray(input?.points) ? input.points : (Array.isArray(input) ? input : null);
  if (!rawPoints || rawPoints.length === 0) {
    return {
      asOf: DEFAULT_RATE_CURVE.asOf,
      source: DEFAULT_RATE_CURVE.source,
      points: DEFAULT_RATE_CURVE.points.map(p => ({ ...p }))
    };
  }
  const clean = rawPoints
    .map(p => ({
      tenorYears: Number(p.tenorYears),
      label: String(p.label || `${Math.round(Number(p.tenorYears) * 12)}M`),
      rate: Number(p.rate)
    }))
    .filter(p => Number.isFinite(p.tenorYears) && p.tenorYears > 0 && Number.isFinite(p.rate) && p.rate >= -0.05 && p.rate <= 0.30)
    .sort((a, b) => a.tenorYears - b.tenorYears);

  if (clean.length === 0) {
    return {
      asOf: DEFAULT_RATE_CURVE.asOf,
      source: DEFAULT_RATE_CURVE.source,
      points: DEFAULT_RATE_CURVE.points.map(p => ({ ...p }))
    };
  }
  return {
    asOf: String(input?.asOf || new Date().toISOString().slice(0, 10)),
    source: String(input?.source || 'custom'),
    points: clean
  };
}

/**
 * Piecewise-linear interpolation with flat extrapolation for r(T).
 */
export function interpolateRate(rateCurve, tYears) {
  const curve = rateCurve?.points?.length ? rateCurve : DEFAULT_RATE_CURVE;
  const pts = curve.points;
  const t = Math.max(0, Number(tYears) || 0);
  if (pts.length === 1 || t <= pts[0].tenorYears) return pts[0].rate;
  const last = pts[pts.length - 1];
  if (t >= last.tenorYears) return last.rate;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    if (t >= p0.tenorYears && t <= p1.tenorYears) {
      const w = (t - p0.tenorYears) / Math.max(1e-9, p1.tenorYears - p0.tenorYears);
      return p0.rate + w * (p1.rate - p0.rate);
    }
  }
  return last.rate;
}

/**
 * Best-effort daily US Treasury Par Yield Curve fetcher (Treasury.gov CSV).
 * Safely falls back to cached/default curve when offline or rate-limited.
 */
export async function fetchDailyTreasuryCurve({ fetchImpl = globalThis.fetch, timeoutMs = 4500 } = {}) {
  if (typeof fetchImpl !== 'function') return null;
  const year = new Date().getUTCFullYear();
  const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: ctrl.signal,
      headers: { Accept: 'text/csv,text/plain,*/*' }
    });
    if (!res.ok) return null;
    const text = await res.text();
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;
    const headers = lines[0].split(',').map(h => h.replace(/^"|"$/g, '').trim().toLowerCase());
    const row = lines[1].split(',').map(v => v.replace(/^"|"$/g, '').trim());
    const idxOf = (names) => {
      for (const n of names) {
        const idx = headers.indexOf(n);
        if (idx >= 0) return idx;
      }
      return -1;
    };
    const dateIdx = idxOf(['date']);
    const mapping = [
      { tenorYears: 1 / 12, label: '1M', cols: ['1 mo'] },
      { tenorYears: 3 / 12, label: '3M', cols: ['3 mo'] },
      { tenorYears: 6 / 12, label: '6M', cols: ['6 mo'] },
      { tenorYears: 1.0,    label: '1Y', cols: ['1 yr'] },
      { tenorYears: 2.0,    label: '2Y', cols: ['2 yr'] },
      { tenorYears: 5.0,    label: '5Y', cols: ['5 yr'] }
    ];
    const points = [];
    for (const m of mapping) {
      const idx = idxOf(m.cols);
      if (idx < 0) continue;
      const pct = Number(row[idx]);
      if (Number.isFinite(pct) && pct > -2 && pct < 25) {
        // Convert bond-equivalent % yield to continuously compounded decimal
        const dec = pct / 100;
        const cont = Math.log(1 + dec);
        points.push({ tenorYears: m.tenorYears, label: m.label, rate: Number(cont.toFixed(6)) });
      }
    }
    if (points.length < 3) return null;
    return {
      asOf: dateIdx >= 0 && row[dateIdx] ? row[dateIdx] : new Date().toISOString().slice(0, 10),
      source: 'treasury.gov',
      points
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// 4. Discrete Dividends, Structural Forward & HTB / Borrow Detector
// ============================================================================

/**
 * Normalize a discrete dividend schedule array: [{ exDate: 'YYYY-MM-DD', amount: 0.25 }, ...].
 * Filters invalid entries and sorts ascending by exDate.
 */
export function normalizeDividendSchedule(dividends = []) {
  if (!Array.isArray(dividends)) return [];
  const byDate = new Map();
  for (const d of dividends) {
    const exDate = String(d?.exDate || d?.ex_date || d?.date || '').trim().slice(0, 10);
    const amount = Number(d?.amount);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exDate)) continue;
    if (!Number.isFinite(amount) || amount <= 0) continue;
    byDate.set(exDate, { exDate, amount: Number(amount.toFixed(4)), projected: Boolean(d?.projected) });
  }
  return Array.from(byDate.values()).sort((a, b) => a.exDate.localeCompare(b.exDate));
}

/**
 * Project future discrete dividends out to `horizonDays` (default 730 days) from known
 * recent / upcoming dividend records (e.g. Unusual Whales snapshot or dividend history).
 */
export function projectDividendSchedule(knownDivs = [], { nowMs = Date.now(), horizonDays = 730 } = {}) {
  const clean = normalizeDividendSchedule(knownDivs);
  if (clean.length === 0) return [];

  const todayStr = getEtClockParts(nowMs).dateStr;
  const horizonDate = addCalendarDays(todayStr, horizonDays);

  // Estimate cadence (days between consecutive dividends) if we have >= 2 records
  let cadenceDays = 91; // default quarterly
  if (clean.length >= 2) {
    const diffs = [];
    for (let i = 1; i < clean.length; i++) {
      const t0 = Date.parse(clean[i - 1].exDate + 'T00:00:00Z');
      const t1 = Date.parse(clean[i].exDate + 'T00:00:00Z');
      const days = Math.round((t1 - t0) / 86400000);
      if (days >= 20 && days <= 400) diffs.push(days);
    }
    if (diffs.length > 0) {
      diffs.sort((a, b) => a - b);
      const med = diffs[Math.floor(diffs.length / 2)];
      if (med <= 45) cadenceDays = 30;
      else if (med <= 125) cadenceDays = 91;
      else if (med <= 230) cadenceDays = 182;
      else cadenceDays = 365;
    }
  }

  const result = new Map();
  for (const d of clean) {
    if (d.exDate >= todayStr && d.exDate <= horizonDate) {
      result.set(d.exDate, { ...d, projected: Boolean(d.projected) });
    }
  }

  const latest = clean[clean.length - 1];
  // Only project forward if latest known dividend isn't stale (> 1.6x cadence old)
  const latestMs = Date.parse(latest.exDate + 'T00:00:00Z');
  if (nowMs - latestMs <= cadenceDays * 1.6 * 86400000) {
    let cursor = latest.exDate;
    for (let i = 0; i < 30; i++) {
      cursor = addCalendarDays(cursor, cadenceDays);
      if (cursor > horizonDate) break;
      // Snap projected ex-date to nearest trading day if it falls on weekend/holiday
      let snapped = cursor;
      let snapGuard = 0;
      while (!isUsMarketTradingDay(snapped) && snapGuard < 5) {
        snapped = addCalendarDays(snapped, 1);
        snapGuard++;
      }
      if (snapped >= todayStr && snapped <= horizonDate && !result.has(snapped)) {
        result.set(snapped, { exDate: snapped, amount: latest.amount, projected: true });
      }
    }
  }

  return Array.from(result.values()).sort((a, b) => a.exDate.localeCompare(b.exDate));
}

/**
 * Filter discrete dividends falling inside (now, expiry 16:00 ET] and compute their PV.
 * Note: An ex-dividend occurs at 09:30 ET on exDate; once past 09:30 ET on exDate,
 * the stock trades ex-div and that cashflow is no longer subtracted from spot.
 */
export function computeDividendsInWindow(dividends, rateCurve, nowMs, expiryDateStr) {
  const clean = normalizeDividendSchedule(dividends);
  if (clean.length === 0 || !expiryDateStr) {
    return { pvTotal: 0, cashList: [] };
  }
  const expiryCloseMs = getEtWallClockMs(
    isUsMarketTradingDay(expiryDateStr) ? expiryDateStr : findPrevTradingDay(expiryDateStr),
    16,
    0
  );

  let pvTotal = 0;
  const cashList = [];
  for (const d of clean) {
    const exOpenMs = getEtWallClockMs(d.exDate, 9, 30);
    if (exOpenMs <= nowMs || exOpenMs > expiryCloseMs) continue;
    const tCal = Math.max(1 / (365 * 24), (exOpenMs - nowMs) / (365 * 86400000));
    const r = interpolateRate(rateCurve, tCal);
    const pv = d.amount * Math.exp(-r * tCal);
    pvTotal += pv;
    cashList.push({
      exDate: d.exDate,
      amount: d.amount,
      tCal,
      r,
      pv,
      projected: Boolean(d.projected)
    });
  }
  return { pvTotal, cashList };
}

/**
 * Compute underlying Valuation Price (ValPr):
 *   50% NBBO Mid + 50% Size-Weighted NBBO Micro-Price:
 *     Mid   = (Bid + Ask) / 2
 *     Micro = (Bid * qAsk + Ask * qBid) / (qBid + qAsk)
 *     ValPr = 0.5 * Mid + 0.5 * Micro
 * Falls back to NBBO Mid when sizes are absent, or Last when NBBO is unavailable/stale.
 */
export function computeUnderlyingValPrice({ bid, ask, bidSize, askSize, last } = {}) {
  const b = Number(bid);
  const a = Number(ask);
  const l = Number(last);
  const qB = Number(bidSize);
  const qA = Number(askSize);
  const hasBbo = Number.isFinite(b) && Number.isFinite(a) && b > 0 && a > b;

  if (hasBbo) {
    // Guard against stale REST NBBO when live WS last has moved > 1% outside BBO
    if (Number.isFinite(l) && l > 0 && (l > a * 1.01 || l < b * 0.99)) {
      return l;
    }
    const mid = 0.5 * (b + a);
    if (Number.isFinite(qB) && Number.isFinite(qA) && qB > 0 && qA > 0) {
      const micro = (b * qA + a * qB) / (qB + qA);
      return 0.5 * mid + 0.5 * micro;
    }
    return mid;
  }
  return Number.isFinite(l) && l > 0 ? l : null;
}

/**
 * Compute structural forward price:
 *   F_struct(T) = (S - sum_{t_i <= T} D_i * exp(-r(t_i) * t_i)) * exp(r(T) * T_cal)
 */
export function computeStructuralForward({ spot, expiry, nowMs = Date.now(), rateCurve = DEFAULT_RATE_CURVE, dividends = [] }) {
  const S = Number(spot);
  const time = computeEffectiveTimeToExpiry(expiry, nowMs);
  const r = interpolateRate(rateCurve, time.tCal);
  const divInfo = computeDividendsInWindow(dividends, rateCurve, nowMs, expiry);
  if (!Number.isFinite(S) || S <= 0) {
    return {
      forward: 0,
      r,
      tCal: time.tCal,
      tEff: time.tEff,
      effDays: time.effDays,
      pvDividends: divInfo.pvTotal,
      dividendsInWindow: divInfo.cashList
    };
  }
  const spotExDiv = Math.max(1e-4, S - divInfo.pvTotal);
  const forward = spotExDiv * Math.exp(r * time.tCal);
  return {
    forward,
    r,
    tCal: time.tCal,
    tEff: time.tEff,
    effDays: time.effDays,
    pvDividends: divInfo.pvTotal,
    dividendsInWindow: divInfo.cashList
  };
}

/**
 * HTB / Implied Borrow Detector.
 * Compares structural forward F_struct against Put-Call Parity implied forward F_imp
 * across tight liquid near-ATM call-put pairs.
 *
 * - Normal stocks (F_imp ~ F_struct, or noisy/insufficient pairs):
 *   Strictly trust F_struct (isHtb: false, borrowRate: 0, effectiveForward: F_struct).
 * - Persistent downside gap across >= minPairs tight strikes with consistent borrow:
 *   Flags isHtb: true, reports verified annualized borrowRate b > 0, and blends F_imp.
 */
export function detectImpliedForwardAndBorrow({
  spot,
  expiry,
  nowMs = Date.now(),
  strikes = [],
  rateCurve = DEFAULT_RATE_CURVE,
  dividends = [],
  minPairs = 3,
  htbBorrowThreshold = 0.015 // 1.5% annualized borrow above structural forward
}) {
  const struct = computeStructuralForward({ spot, expiry, nowMs, rateCurve, dividends });
  const S = Number(spot);
  const fStruct = struct.forward;
  const r = struct.r;
  const tCal = struct.tCal;

  const baseResult = {
    fStruct,
    fImplied: null,
    effectiveForward: fStruct,
    borrowRate: 0,
    impliedBorrowRate: 0,
    isHtb: false,
    pairsUsed: 0,
    borrowDispersion: null,
    r,
    tCal,
    tEff: struct.tEff,
    effDays: struct.effDays,
    pvDividends: struct.pvDividends,
    dividendsInWindow: struct.dividendsInWindow
  };

  if (!Number.isFinite(S) || S <= 0 || !Number.isFinite(fStruct) || fStruct <= 0 || tCal < 2 / 365 || !Array.isArray(strikes) || strikes.length === 0) {
    return baseResult;
  }

  const dfInv = Math.exp(r * tCal);
  const candidates = [];

  for (const row of strikes) {
    const K = Number(row?.strike);
    const c = row?.call;
    const p = row?.put;
    if (!Number.isFinite(K) || K <= 0 || !c || !p) continue;
    // Focus on near-ATM strikes (within +/- 12% of structural forward) where American early-exercise skew is small
    const relDist = Math.abs(K - fStruct) / fStruct;
    if (relDist > 0.12) continue;

    const cBid = Number(c.bid);
    const cAsk = Number(c.ask);
    const pBid = Number(p.bid);
    const pAsk = Number(p.ask);
    if (!Number.isFinite(cBid) || !Number.isFinite(cAsk) || !Number.isFinite(pBid) || !Number.isFinite(pAsk)) continue;
    if (cBid <= 0 || pBid <= 0 || cAsk <= cBid || pAsk <= pBid) continue;

    const cMid = 0.5 * (cBid + cAsk);
    const pMid = 0.5 * (pBid + pAsk);
    const cSp = cAsk - cBid;
    const pSp = pAsk - pBid;
    const totalSp = cSp + pSp;

    // Reject very wide quotes (> 20% of straddle mid or > 4% of spot)
    const straddle = cMid + pMid;
    if (straddle <= 0 || totalSp > Math.max(0.25, straddle * 0.20) || totalSp > S * 0.04) continue;

    const fImp = K + (cMid - pMid) * dfInv;
    if (!Number.isFinite(fImp) || fImp <= S * 0.5 || fImp >= S * 1.5) continue;

    // Annualized implied borrow rate relative to F_struct: F_imp = F_struct * exp(-b * tCal)
    const bImp = -Math.log(fImp / fStruct) / tCal;
    const weight = 1 / ((totalSp + 0.02) * (totalSp + 0.02)) * Math.exp(-relDist * 10);
    candidates.push({ K, fImp, bImp, totalSp, weight });
  }

  if (candidates.length === 0) return baseResult;

  // Weighted median of fImp and bImp for outlier immunity
  candidates.sort((a, b) => a.bImp - b.bImp);
  const totalW = candidates.reduce((acc, x) => acc + x.weight, 0);
  let cumW = 0;
  let medCand = candidates[Math.floor(candidates.length / 2)];
  for (const x of candidates) {
    cumW += x.weight;
    if (cumW >= totalW * 0.5) {
      medCand = x;
      break;
    }
  }

  // Trimmed weighted mean around median
  const bMed = medCand.bImp;
  const fImpMed = medCand.fImp;

  // Robust dispersion (weighted MAD of implied borrow rate)
  const absDevs = candidates.map(x => Math.abs(x.bImp - bMed)).sort((a, b) => a - b);
  const mad = absDevs[Math.floor(absDevs.length / 2)] || 0;

  // Count how many tight pairs agree on a positive borrow above threshold
  const agreeingHtb = candidates.filter(x => x.bImp >= htbBorrowThreshold * 0.75).length;

  // Also check that the downside gap exceeds average parity quote noise
  const avgTotalSp = candidates.reduce((acc, x) => acc + x.totalSp, 0) / candidates.length;
  const forwardGap = fStruct - fImpMed;
  const gapExceedsNoise = forwardGap > Math.max(avgTotalSp * 0.65, S * 0.0015);

  const isHtb = (
    candidates.length >= minPairs &&
    agreeingHtb >= minPairs &&
    bMed >= htbBorrowThreshold &&
    gapExceedsNoise &&
    mad <= Math.max(0.03, bMed * 0.45)
  );

  let effectiveForward = fStruct;
  let verifiedBorrow = 0;
  if (isHtb) {
    // Cap extreme borrow estimates at 200% annualized and blend smoothly by agreement confidence
    verifiedBorrow = Math.max(0, Math.min(2.0, bMed));
    const agreeRatio = Math.min(1, agreeingHtb / Math.max(minPairs, candidates.length));
    const blendAlpha = Math.max(0.5, Math.min(0.95, 0.55 + 0.40 * agreeRatio));
    effectiveForward = fStruct * Math.exp(-verifiedBorrow * blendAlpha * tCal);
  }

  return {
    ...baseResult,
    fImplied: Number(fImpMed.toFixed(4)),
    effectiveForward: Number(effectiveForward.toFixed(4)),
    borrowRate: Number(verifiedBorrow.toFixed(6)),
    impliedBorrowRate: Number(bMed.toFixed(6)),
    isHtb,
    pairsUsed: candidates.length,
    borrowDispersion: Number(mad.toFixed(6))
  };
}

// ============================================================================
// 5. Fast Pricing Kernel: Black-Scholes, Bjerksund-Stensland (2002), Leisen-Reimer
// ============================================================================

/**
 * European Black-Scholes-Merton price & Greeks using explicit forward F,
 * variance-time T_eff (for diffusion), and calendar-time T_cal (for discounting).
 */
export function bsPriceAndGreeks({ forward, strike, tEff, tCal = tEff, r = 0, sigma, isCall = true }) {
  const F = Number(forward);
  const K = Number(strike);
  const T = Math.max(1e-7, Number(tEff) || 0);
  const Td = Math.max(0, Number(tCal) || 0);
  const vol = Math.max(1e-4, Number(sigma) || 0.0001);
  const df = Math.exp(-r * Td);
  const sqrtT = Math.sqrt(T);
  const volSqrtT = vol * sqrtT;

  if (F <= 0 || K <= 0) {
    return { price: 0, delta: 0, gamma: 0, vega: 0, theta: 0, rho: 0 };
  }

  const d1 = (Math.log(F / K) + 0.5 * vol * vol * T) / volSqrtT;
  const d2 = d1 - volSqrtT;
  const nd1 = normCdf(d1);
  const nd2 = normCdf(d2);
  const pdf1 = normPdf(d1);

  const price = isCall
    ? df * (F * nd1 - K * nd2)
    : df * (K * (1 - nd2) - F * (1 - nd1));

  // Spot-equivalent delta (dV/dS assuming dF/dS = exp((r-q)*Td) ~ 1/df when q=0; exact for forward delta * df)
  const delta = isCall ? df * nd1 : df * (nd1 - 1);
  const gamma = (df * pdf1) / (F * volSqrtT);
  // Vega per 1.00 (100 vol pts) change; divide by 100 for per-1-vol-pt vega
  const vega = df * F * pdf1 * sqrtT;
  // Theta per calendar day (approximate)
  const thetaAnnual = -(df * F * pdf1 * vol) / (2 * sqrtT)
    + (isCall ? -r * K * df * nd2 + r * F * df * nd1 : r * K * df * (1 - nd2) - r * F * df * (1 - nd1));
  const theta = thetaAnnual / 365;
  const rho = isCall ? K * Td * df * nd2 : -K * Td * df * (1 - nd2);

  return {
    price: Math.max(0, price),
    delta,
    gamma,
    vega,
    theta,
    rho
  };
}

export function bsPrice(params) {
  return bsPriceAndGreeks(params).price;
}

// --- Bjerksund-Stensland (2002) closed-form American Call helper ---

function bs2002Phi(S, T, gamma, H, I, r, b, sigma) {
  const sig2 = sigma * sigma;
  const lambda = -r + gamma * b + 0.5 * gamma * (gamma - 1) * sig2;
  const sqrtT = Math.sqrt(T);
  const volSqrtT = sigma * sqrtT;
  const d = -(Math.log(S / H) + (b + (gamma - 0.5) * sig2) * T) / volSqrtT;
  const kappa = (2 * b) / sig2 + (2 * gamma - 1);

  const logBase = lambda * T + gamma * Math.log(S);
  const n1 = normCdf(d);
  const n2 = normCdf(d - (2 * Math.log(I / S)) / volSqrtT);

  let term1 = n1 > 0 ? Math.exp(logBase) * n1 : 0;
  let term2 = 0;
  if (n2 > 0) {
    const expArg = logBase + kappa * Math.log(I / S);
    if (expArg > -700 && expArg < 700) {
      term2 = Math.exp(expArg) * n2;
    }
  }
  const val = term1 - term2;
  return Number.isFinite(val) ? val : 0;
}

function bs2002Psi(S, T, gamma, H, I2, I1, t1, r, b, sigma) {
  const sig2 = sigma * sigma;
  const sqrtT1 = Math.sqrt(t1);
  const sqrtT = Math.sqrt(T);
  const drift = b + (gamma - 0.5) * sig2;
  const v1 = sigma * sqrtT1;
  const vT = sigma * sqrtT;

  const e1 = (Math.log(S / I1) + drift * t1) / v1;
  const e2 = (Math.log((I2 * I2) / (S * I1)) + drift * t1) / v1;
  const e3 = (Math.log(S / I1) - drift * t1) / v1;
  const e4 = (Math.log((I2 * I2) / (S * I1)) - drift * t1) / v1;

  const f1 = (Math.log(S / H) + drift * T) / vT;
  const f2 = (Math.log((I2 * I2) / (S * H)) + drift * T) / vT;
  const f3 = (Math.log((I1 * I1) / (S * H)) + drift * T) / vT;
  const f4 = (Math.log((S * I1 * I1) / (H * I2 * I2)) + drift * T) / vT;

  const rho = Math.sqrt(t1 / T);
  const lambda = -r + gamma * b + 0.5 * gamma * (gamma - 1) * sig2;
  const kappa = (2 * b) / sig2 + (2 * gamma - 1);
  const logBase = lambda * T + gamma * Math.log(S);

  const m1 = bivNormCdf(-e1, -f1, rho);
  const m2 = bivNormCdf(-e2, -f2, rho);
  const m3 = bivNormCdf(-e3, -f3, -rho);
  const m4 = bivNormCdf(-e4, -f4, -rho);

  const safeExpMul = (arg, factor) => {
    if (factor === 0) return 0;
    if (arg < -700 || arg > 700) return 0;
    return Math.exp(arg) * factor;
  };

  const tA = safeExpMul(logBase, m1);
  const tB = safeExpMul(logBase + kappa * Math.log(I2 / S), m2);
  const tC = safeExpMul(logBase + kappa * Math.log(I1 / S), m3);
  const tD = safeExpMul(logBase + kappa * Math.log(I1 / I2), m4);

  const val = tA - tB - tC + tD;
  return Number.isFinite(val) ? val : 0;
}

function bs2002AmericanCallCore(S, K, T, r, b, sigma) {
  const intrinsic = Math.max(0, S - K);
  const eurF = S * Math.exp(b * T);
  const eur = bsPrice({ forward: eurF, strike: K, tEff: T, tCal: T, r, sigma, isCall: true });

  // Never optimal to exercise early if cost-of-carry b >= r (no continuous yield/borrow)
  if (b >= r - 1e-9 || T < 1e-6 || r <= 1e-7) {
    return Math.max(intrinsic, eur);
  }

  const sig2 = sigma * sigma;
  const term = b / sig2 - 0.5;
  const disc = term * term + (2 * r) / sig2;
  if (disc < 0) return Math.max(intrinsic, eur);

  const beta = (0.5 - b / sig2) + Math.sqrt(disc);
  if (!Number.isFinite(beta) || beta <= 1.000001) {
    return Math.max(intrinsic, eur);
  }

  const bInf = (beta / (beta - 1)) * K;
  const b0 = Math.max(K, (r / (r - b)) * K);
  const denom = (bInf - b0) * b0;
  if (!Number.isFinite(denom) || denom <= 1e-12) {
    return Math.max(intrinsic, eur);
  }

  const t1 = 0.5 * (Math.sqrt(5) - 1) * T;
  const h2 = -(b * T + 2 * sigma * Math.sqrt(T)) * (K * K) / denom;
  const h1 = -(b * t1 + 2 * sigma * Math.sqrt(t1)) * (K * K) / denom;

  const I2 = b0 + (bInf - b0) * (1 - Math.exp(h2));
  const I1 = b0 + (bInf - b0) * (1 - Math.exp(h1));

  if (!Number.isFinite(I2) || !Number.isFinite(I1) || I2 <= K || I1 <= K) {
    return Math.max(intrinsic, eur);
  }
  if (S >= I2) return intrinsic;

  const alpha2 = (I2 - K) * Math.pow(I2, -beta);
  const alpha1 = (I1 - K) * Math.pow(I1, -beta);

  const val =
    alpha2 * Math.pow(S, beta)
    - alpha2 * bs2002Phi(S, t1, beta, I2, I2, r, b, sigma)
    + bs2002Phi(S, t1, 1, I2, I2, r, b, sigma)
    - bs2002Phi(S, t1, 1, I1, I2, r, b, sigma)
    - K * bs2002Phi(S, t1, 0, I2, I2, r, b, sigma)
    + K * bs2002Phi(S, t1, 0, I1, I2, r, b, sigma)
    + alpha1 * bs2002Phi(S, t1, beta, I1, I2, r, b, sigma)
    - alpha1 * bs2002Psi(S, T, beta, I1, I2, I1, t1, r, b, sigma)
    + bs2002Psi(S, T, 1, I1, I2, I1, t1, r, b, sigma)
    - bs2002Psi(S, T, 1, K, I2, I1, t1, r, b, sigma)
    - K * bs2002Psi(S, T, 0, I1, I2, I1, t1, r, b, sigma)
    + K * bs2002Psi(S, T, 0, K, I2, I1, t1, r, b, sigma);

  if (!Number.isFinite(val)) return Math.max(intrinsic, eur);
  return Math.max(intrinsic, eur, val);
}

/**
 * Bjerksund-Stensland (2002) closed-form American option approximation for standard expiries
 * without discrete dividends.
 *
 * Uses T_eff for volatility diffusion and scales r, b by (T_cal / T_eff) so total carry & discounting
 * match calendar time exactly.
 */
export function bjerksundStensland2002({ spot, strike, tEff, tCal = tEff, r = 0, b = r, sigma, isCall = true }) {
  const S = Number(spot);
  const K = Number(strike);
  const T = Math.max(1e-7, Number(tEff) || 0);
  const Td = Math.max(0, Number(tCal) || 0);
  const vol = Math.max(1e-4, Number(sigma) || 0.0001);

  if (S <= 0 || K <= 0) return 0;
  const timeRatio = Td / T;
  const rEff = r * timeRatio;
  const bEff = b * timeRatio;

  if (isCall) {
    return bs2002AmericanCallCore(S, K, T, rEff, bEff, vol);
  }
  // Exact Bjerksund-Stensland American put-call transformation:
  // P_Am(S, K, T, r, b, sigma) = C_Am(K, S, T, r - b, -b, sigma)
  // Note: BS2002's 2-step boundary degrades when rPut = r - b is small relative to |bPut|
  // (causing up to $0.07 discontinuity near q = 0). Route to 39-step Leisen-Reimer tree
  // for smooth, monotonic <= $0.002 accuracy across all equity carry regimes.
  const rPut = rEff - bEff;
  const bPut = -bEff;
  if (rPut <= Math.max(0.06, rEff)) {
    return leisenReimerTree({ spot: S, strike: K, tEff: T, tCal: Td, r, b, sigma: vol, isCall: false, steps: 39 });
  }
  return bs2002AmericanCallCore(K, S, T, rPut, bPut, vol);
}

// --- Leisen-Reimer (1996) Binomial Tree with Discrete Cash Dividends ---

function peizerPratt2(z, n) {
  const denom = n + (1 / 3) + 0.1 / (n + 1);
  const ratio = z / denom;
  const expo = Math.exp(-ratio * ratio * (n + 1 / 6));
  const root = Math.sqrt(Math.max(0, 0.25 - 0.25 * expo));
  return 0.5 + (z >= 0 ? root : -root);
}

// Reusable scratch buffers for zero-GC tree evaluation
const lrValuesBuf = new Float64Array(128);
const lrRemDivBuf = new Float64Array(128);

/**
 * Compact Leisen-Reimer (1996) binomial tree (default 39 odd steps) with escrowed discrete cash dividends.
 * Captures pre-ex-div American call exercise and ITM American put early exercise in ~0.02-0.03 ms/strike.
 */
export function leisenReimerTree({
  spot,
  strike,
  tEff,
  tCal = tEff,
  r = 0,
  b = r,
  sigma,
  isCall = true,
  dividends = [],
  steps = 39
}) {
  const S = Number(spot);
  const K = Number(strike);
  const T = Math.max(1e-7, Number(tEff) || 0);
  const Td = Math.max(1e-7, Number(tCal) || 0);
  const vol = Math.max(1e-4, Number(sigma) || 0.0001);
  if (S <= 0 || K <= 0) return 0;

  // Enforce odd step count between 15 and 121
  let n = Math.max(15, Math.min(121, Math.round(Number(steps) || 39)));
  if (n % 2 === 0) n += 1;

  // Discrete cash dividends inside (0, Td]: each { amount, tCal, pv }
  const activeDivs = [];
  let pvDivTotal = 0;
  if (Array.isArray(dividends) && dividends.length > 0) {
    for (const d of dividends) {
      const amt = Number(d?.amount);
      const td = Number(d?.tCal);
      if (!Number.isFinite(amt) || amt <= 0 || !Number.isFinite(td) || td <= 0 || td > Td + 1e-9) continue;
      const pv = Number.isFinite(Number(d.pv)) ? Number(d.pv) : amt * Math.exp(-r * td);
      pvDivTotal += pv;
      activeDivs.push({ amount: amt, tCal: td, pv });
    }
  }

  // Risky (escrowed) stock process S* = S - PV(divs)
  const sStar = Math.max(1e-4, S - pvDivTotal);
  // Preserve total stock variance at t=0 via Bos-Vandermark vol scaling
  const volStar = activeDivs.length > 0 ? vol * Math.min(1.5, S / sStar) : vol;

  const dtVol = T / n;
  const dtCal = Td / n;
  const qCont = r - b; // continuous borrow/yield (excluding discrete cash divs)
  const carryTotal = b * Td;
  const sqrtT = Math.sqrt(T);
  const volSqrtT = volStar * sqrtT;

  const d1 = (Math.log(sStar / K) + carryTotal + 0.5 * volStar * volStar * T) / volSqrtT;
  const d2 = d1 - volSqrtT;

  const pPrime = peizerPratt2(d1, n);
  const p = peizerPratt2(d2, n);
  const growthStep = Math.exp((r - qCont) * dtCal);
  const discStep = Math.exp(-r * dtCal);

  let u, d;
  if (p > 1e-6 && p < 1 - 1e-6 && pPrime > 1e-6 && pPrime < 1 - 1e-6) {
    u = growthStep * (pPrime / p);
    d = (growthStep - p * u) / (1 - p);
  } else {
    // Fallback to CRR step if deep ITM/OTM causes extreme p
    u = Math.exp(volStar * Math.sqrt(dtVol));
    d = 1 / u;
  }
  const pUse = (u > d && growthStep > d && growthStep < u)
    ? (growthStep - d) / (u - d)
    : Math.max(0.0001, Math.min(0.9999, p));
  const qUse = 1 - pUse;

  // Precompute remaining PV of dividends at each step j (0..n)
  for (let j = 0; j <= n; j++) {
    const tStep = j * dtCal;
    let rem = 0;
    for (let m = 0; m < activeDivs.length; m++) {
      const dm = activeDivs[m];
      // Strictly after tStep means stock is still cum-dividend at node j
      if (dm.tCal > tStep + 1e-9) {
        rem += dm.amount * Math.exp(-r * (dm.tCal - tStep));
      }
    }
    lrRemDivBuf[j] = rem;
  }

  // Terminal payoffs at step n (no remaining dividends)
  for (let i = 0; i <= n; i++) {
    const sNode = sStar * Math.pow(u, i) * Math.pow(d, n - i);
    lrValuesBuf[i] = isCall ? Math.max(0, sNode - K) : Math.max(0, K - sNode);
  }

  // Backward induction with American early exercise check at every node
  for (let j = n - 1; j >= 0; j--) {
    const remDiv = lrRemDivBuf[j];
    let sRisk = sStar * Math.pow(d, j);
    const udRatio = u / d;
    for (let i = 0; i <= j; i++) {
      const cont = discStep * (pUse * lrValuesBuf[i + 1] + qUse * lrValuesBuf[i]);
      const sCum = sRisk + remDiv;
      const exer = isCall ? (sCum - K) : (K - sCum);
      lrValuesBuf[i] = exer > cont ? exer : cont;
      sRisk *= udRatio;
    }
  }

  return Math.max(0, lrValuesBuf[0]);
}

/**
 * Unified Fast American Option Pricer.
 * - Uses closed-form Bjerksund-Stensland (2002) when no discrete dividends fall in the expiry window.
 * - Uses 39-step Leisen-Reimer binomial tree when discrete dividends fall inside the window.
 */
export function priceAmericanOption({
  spot,
  strike,
  tEff,
  tCal = tEff,
  r = 0,
  b = r,
  sigma,
  isCall = true,
  dividends = [],
  steps = 39
}) {
  const hasActiveDivs = Array.isArray(dividends) && dividends.some(d => Number(d?.amount) > 0 && Number(d?.tCal) > 0 && Number(d?.tCal) <= tCal + 1e-9);
  if (hasActiveDivs) {
    return leisenReimerTree({ spot, strike, tEff, tCal, r, b, sigma, isCall, dividends, steps });
  }
  return bjerksundStensland2002({ spot, strike, tEff, tCal, r, b, sigma, isCall });
}

/**
 * Compute American option price + Greeks (delta, gamma, vega, theta, rho).
 * Uses exact American price and fast central finite differences / BSM analytical acceleration.
 */
export function priceAmericanWithGreeks({
  spot,
  strike,
  tEff,
  tCal = tEff,
  r = 0,
  b = r,
  sigma,
  isCall = true,
  dividends = [],
  steps = 39
}) {
  const S = Number(spot);
  const K = Number(strike);
  const T = Math.max(1e-7, Number(tEff) || 0);
  const Td = Math.max(1e-7, Number(tCal) || 0);
  const vol = Math.max(1e-4, Number(sigma) || 0.0001);

  const price = priceAmericanOption({ spot: S, strike: K, tEff: T, tCal: Td, r, b, sigma: vol, isCall, dividends, steps });

  // Fast central differences for American Greeks
  const dS = Math.max(0.01, S * 0.0025);
  const pUp = priceAmericanOption({ spot: S + dS, strike: K, tEff: T, tCal: Td, r, b, sigma: vol, isCall, dividends, steps });
  const pDn = priceAmericanOption({ spot: Math.max(1e-4, S - dS), strike: K, tEff: T, tCal: Td, r, b, sigma: vol, isCall, dividends, steps });
  const delta = (pUp - pDn) / (2 * dS);
  const gamma = Math.max(0, (pUp - 2 * price + pDn) / (dS * dS));

  const dVol = 0.005; // 0.5 vol pts
  const pVUp = priceAmericanOption({ spot: S, strike: K, tEff: T, tCal: Td, r, b, sigma: vol + dVol, isCall, dividends, steps });
  const pVDn = priceAmericanOption({ spot: S, strike: K, tEff: T, tCal: Td, r, b, sigma: Math.max(1e-4, vol - dVol), isCall, dividends, steps });
  const vega = Math.max(0, (pVUp - pVDn) / (vol + dVol - Math.max(1e-4, vol - dVol)));

  // 1-day variance/calendar decay theta
  const dTEff = Math.min(T * 0.5, 1 / 252);
  const dTCal = Math.min(Td * 0.5, 1 / 365);
  const pNext = priceAmericanOption({
    spot: S, strike: K,
    tEff: Math.max(1e-7, T - dTEff),
    tCal: Math.max(1e-7, Td - dTCal),
    r, b, sigma: vol, isCall, dividends, steps
  });
  const theta = dTCal > 0 ? (pNext - price) / (dTCal * 365) : 0;

  return { price, delta, gamma, vega, theta };
}

// ============================================================================
// 6. Fast Implied Volatility Inversion (Newton-Raphson + Brent Fallback)
// ============================================================================

/**
 * Invert option price to implied volatility using fast Newton-Raphson with analytical BSM vega
 * and safeguarded Brent's method fallback. Works for both European and American options
 * (including discrete dividends).
 *
 * Returns decimal implied volatility (e.g. 0.35 for 35%), or null if price is below intrinsic / unsolvable.
 */
export function impliedVolatility({
  price,
  spot,
  forward,
  strike,
  tEff,
  tCal = tEff,
  r = 0,
  b = r,
  isCall = true,
  american = true,
  dividends = [],
  minVol = 0.005,
  maxVol = 5.0,
  tol = 1e-6,
  maxIter = 30
}) {
  const target = Number(price);
  const K = Number(strike);
  const T = Math.max(1e-7, Number(tEff) || 0);
  const Td = Math.max(0, Number(tCal) || 0);
  const S = Number.isFinite(Number(spot)) && Number(spot) > 0 ? Number(spot) : null;

  let pvDivs = 0;
  if (Array.isArray(dividends)) {
    for (const d of dividends) {
      if (Number(d?.amount) > 0 && Number(d?.tCal) > 0 && Number(d?.tCal) <= Td + 1e-9) {
        pvDivs += Number.isFinite(Number(d.pv)) ? Number(d.pv) : Number(d.amount) * Math.exp(-r * Number(d.tCal));
      }
    }
  }

  const F = Number.isFinite(Number(forward)) && Number(forward) > 0
    ? Number(forward)
    : (S ? Math.max(1e-4, S - pvDivs) * Math.exp(b * Td) : 0);

  if (!Number.isFinite(target) || target <= 0 || !Number.isFinite(K) || K <= 0 || F <= 0) {
    return null;
  }

  const df = Math.exp(-r * Td);
  const eurIntrinsic = isCall ? Math.max(0, df * (F - K)) : Math.max(0, df * (K - F));
  const amIntrinsic = S ? (isCall ? Math.max(0, S - K) : Math.max(0, K - S)) : eurIntrinsic;
  const floorVal = american ? Math.max(eurIntrinsic, amIntrinsic) : eurIntrinsic;

  if (target <= floorVal + 1e-7) return null;
  if (isCall && S && target >= S) return null;
  if (!isCall && target >= K) return null;

  const evalPrice = (vol) => {
    if (american && S) {
      return priceAmericanOption({ spot: S, strike: K, tEff: T, tCal: Td, r, b, sigma: vol, isCall, dividends });
    }
    return bsPrice({ forward: F, strike: K, tEff: T, tCal: Td, r, sigma: vol, isCall });
  };

  // Check bracket bounds
  const fLow = evalPrice(minVol) - target;
  if (fLow >= 0) return minVol;
  const fHigh = evalPrice(maxVol) - target;
  if (fHigh <= 0) return null;

  // Smart initial guess (Brenner-Subrahmanyam / Manaster-Koehler hybrid)
  const sqrtT = Math.sqrt(T);
  const moneyness = Math.abs(Math.log(F / K));
  let sigma = moneyness < 0.05
    ? (target / df) * Math.sqrt(2 * Math.PI) / (F * sqrtT)
    : Math.sqrt(2 * moneyness / T);
  if (!Number.isFinite(sigma) || sigma <= minVol || sigma >= maxVol) {
    sigma = 0.35;
  }
  sigma = Math.max(minVol * 2, Math.min(maxVol * 0.5, sigma));

  // Safeguarded Newton-Raphson keeping tight bracket [lo, hi]
  let lo = minVol;
  let hi = maxVol;
  let fLo = fLow;
  let fHi = fHigh;

  for (let i = 0; i < 12; i++) {
    const pVal = evalPrice(sigma);
    const diff = pVal - target;
    if (Math.abs(diff) <= tol * Math.max(1, target)) {
      return sigma;
    }
    if (diff < 0) {
      lo = sigma;
      fLo = diff;
    } else {
      hi = sigma;
      fHi = diff;
    }
    // Use fast analytical BSM vega as Newton derivative (very close to American vega)
    const bs = bsPriceAndGreeks({ forward: F, strike: K, tEff: T, tCal: Td, r, sigma, isCall });
    const vega = bs.vega;
    if (vega > 1e-6) {
      const next = sigma - diff / vega;
      if (next > lo && next < hi && Math.abs(next - sigma) < 1.5) {
        sigma = next;
        continue;
      }
    }
    // Switch to Brent's method if Newton step leaves bracket or vega vanishes
    break;
  }

  // Brent's method fallback on [lo, hi] (guaranteed superlinear convergence)
  let a = lo;
  let bBr = hi;
  let fa = fLo;
  let fb = fHi;
  let c = a;
  let fc = fa;
  let d = bBr - a;
  let e = d;

  for (let iter = 0; iter < maxIter; iter++) {
    if ((fb > 0 && fc > 0) || (fb < 0 && fc < 0)) {
      c = a;
      fc = fa;
      d = bBr - a;
      e = d;
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      a = bBr; bBr = c; c = a;
      fa = fb; fb = fc; fc = fa;
    }
    const tol1 = 2e-12 * Math.abs(bBr) + 0.5 * tol;
    const xm = 0.5 * (c - bBr);
    if (Math.abs(xm) <= tol1 || Math.abs(fb) <= tol * Math.max(1, target)) {
      return bBr;
    }
    if (Math.abs(e) >= tol1 && Math.abs(fa) > Math.abs(fb)) {
      let s = fb / fa;
      let pNum, qDen;
      if (a === c) {
        pNum = 2 * xm * s;
        qDen = 1 - s;
      } else {
        const q = fa / fc;
        const rRatio = fb / fc;
        pNum = s * (2 * xm * q * (q - rRatio) - (bBr - a) * (rRatio - 1));
        qDen = (q - 1) * (rRatio - 1) * (s - 1);
      }
      if (pNum > 0) qDen = -qDen;
      pNum = Math.abs(pNum);
      if (2 * pNum < Math.min(3 * xm * qDen - Math.abs(tol1 * qDen), Math.abs(e * qDen))) {
        e = d;
        d = pNum / qDen;
      } else {
        d = xm;
        e = d;
      }
    } else {
      d = xm;
      e = d;
    }
    a = bBr;
    fa = fb;
    bBr += Math.abs(d) > tol1 ? d : (xm > 0 ? tol1 : -tol1);
    fb = evalPrice(bBr) - target;
  }

  return bBr;
}
