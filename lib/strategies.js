import { getActiveSessionDate } from './normalizer.js';

export const STRATEGY_SCHEDULE_ET = ['10:00', '12:30', '15:30'];
export const NEW_ENTRY_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

export const STRATEGY_DEFS = [
  {
    id: 'deep-contango-25d',
    name: 'Deep Contango — Hedged 25d Call',
    shortName: 'Deep Contango 25d',
    badge: 'Core Workhorse',
    summary: 'Rallying ETB stocks ($20–$300, >500 avg opt vol, IV30 ≤ 70%, ≥55d to ER) above 50-DMA with negative spot–vol correlation, clean ex-ER Deep Contango (IV30/IV90 ≤ 0.88 + IV30% ≤ 15%) or Extreme Contango (≤ 0.80, highlighted EXTREME, IV30% ≤ 35%), and cheap/flat 25d call wing (25dC ≤ ATM). Hedge light (−20d to −25d).',
    filters: {
      minPrice: 20,
      maxPrice: 300,
      minAvgOptVol: 500,
      minIv30: 0.12,
      maxIv30: 0.70,
      minDaysToEr: 55
    }
  },
  {
    id: 'neg-rate-coiled',
    name: 'Negative-Rebate Coiled Squeeze',
    shortName: 'Neg-Rate Squeeze',
    badge: 'Convex Tail',
    summary: 'Hard-to-borrow stocks ($10–$300, ≥500 avg opt vol, IV30 ≤ 85%, ex-ER) with negative rebate (<0% borrow rebate), trending above 50-DMA, compressed IV or contango, and flat/cheap 25d call wing. Express unhedged (defined-risk calls — never short-stock hedge negative rebate).',
    filters: {
      minPrice: 10,
      maxPrice: 300,
      minAvgOptVol: 500,
      minIv30: 0.15,
      maxIv30: 0.85,
      minDaysToEr: 20
    }
  }
];

export const STRATEGY_MAP = new Map(STRATEGY_DEFS.map(s => [s.id, s]));

/**
 * Calibrated Deep Contango — Hedged 25d Call score (max 12 pts).
 * Backtest factor attribution showed IV30/IV90 contango is the #1 driver
 * (Extreme <= 0.80: 16.99 PF; Deep 0.80–0.88: 6.16 PF), followed by 25dC-ATM
 * wing discount at entry and compressed vol regime guardrails.
 */
export function scoreDeepContango({
  termRatio,
  callSkewPts,
  cheapCallWing,
  iv30,
  ivPct1y,
  bottomHv,
  near52w,
  callDom,
  oiUp,
  termLift
} = {}) {
  let score = 0;
  // 1. Contango depth (up to +4)
  if (Number.isFinite(termRatio)) {
    if (termRatio <= 0.80) score += 4;
    else if (termRatio <= 0.85) score += 3;
    else if (termRatio <= 0.88) score += 2;
  }
  // 2. 25d call wing discount vs ATM (up to +3)
  if (Number.isFinite(callSkewPts)) {
    if (callSkewPts <= -3.0) score += 3;
    else if (callSkewPts <= -1.5) score += 2;
    else if (cheapCallWing || callSkewPts <= 0.5) score += 1;
  } else if (cheapCallWing) {
    score += 1;
  }
  // 3. Vol regime & consistency (up to +3)
  if (Number.isFinite(ivPct1y) && ivPct1y <= 0.15) score += 1;
  if (bottomHv) score += 1;
  if (Number.isFinite(iv30) && iv30 < 0.35) score += 1;
  // 4. Setup / flow confirmation (up to +2)
  if (near52w) score += 1;
  if (callDom || oiUp || termLift) score += 1;
  return score;
}

function mean(arr) {
  if (!arr.length) return NaN;
  let s = 0;
  for (const x of arr) s += x;
  return s / arr.length;
}

function std(arr) {
  if (arr.length < 2) return NaN;
  const m = mean(arr);
  let s = 0;
  for (const x of arr) s += (x - m) * (x - m);
  return Math.sqrt(s / (arr.length - 1));
}

function pearson(xs, ys) {
  const n = xs.length;
  if (n < 4) return NaN;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  return denom > 1e-12 ? num / denom : NaN;
}

function pctRank(val, arr) {
  if (!arr.length || !Number.isFinite(val)) return NaN;
  let c = 0;
  for (const x of arr) if (x <= val) c++;
  return c / arr.length;
}

/**
 * Return current ET weekday (0=Sun..6=Sat), date string YYYY-MM-DD, and HH:MM string.
 */
export function getEtClockParts(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(d);
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  const hh = map.hour === '24' ? '00' : map.hour;
  return {
    weekday: map.weekday, // Mon..Sun
    dateStr: `${map.year}-${map.month}-${map.day}`,
    hhmm: `${hh}:${map.minute}`,
    isWeekday: !['Sat', 'Sun'].includes(map.weekday)
  };
}

/**
 * Given current ET clock and a set of already-executed slot keys (`YYYY-MM-DD@HH:MM`),
 * return a due scheduled slot key if one should run now, or null.
 */
export function getDueScheduledSlot(nowMs = Date.now(), ranSlots = new Set(), slots = STRATEGY_SCHEDULE_ET) {
  const { dateStr, hhmm, isWeekday } = getEtClockParts(nowMs);
  if (!isWeekday) return null;
  // Verify dateStr matches active trading session date (skips US market holidays)
  const activeSession = getActiveSessionDate(nowMs);
  if (activeSession !== dateStr) return null;

  const [curH, curM] = hhmm.split(':').map(Number);
  const curMin = curH * 60 + curM;

  for (const slot of slots) {
    const [sh, sm] = slot.split(':').map(Number);
    const slotMin = sh * 60 + sm;
    // Fire within a 15-minute window after scheduled time so minor timer jitter doesn't skip it
    if (curMin >= slotMin && curMin < slotMin + 15) {
      const key = `${dateStr}@${slot}`;
      if (!ranSlots.has(key)) return key;
    }
  }
  return null;
}

/**
 * Compare newly scanned candidates against persisted `seenMap` (ticker -> lastAlertedAtMs)
 * and return `{ newAlerts, updatedSeenMap, markedRows }`.
 * On the very first run (`isBaseline = true`), populates `seenMap` without firing alert spam.
 */
export function diffNewStrategyEntries(candidates, seenMap = {}, nowMs = Date.now(), { isBaseline = false, cooldownMs = NEW_ENTRY_COOLDOWN_MS } = {}) {
  const nextSeen = { ...(seenMap || {}) };
  const newAlerts = [];
  const markedRows = [];

  for (const row of candidates) {
    const sym = row.ticker;
    const prevTs = Number(nextSeen[sym]) || 0;
    const isFresh = !prevTs || (nowMs - prevTs) >= cooldownMs;
    if (isFresh) {
      nextSeen[sym] = isBaseline ? (nowMs - 13 * 3600 * 1000) : nowMs;
      if (!isBaseline) {
        newAlerts.push(row);
      }
    }
    // Keep "NEW" badge visible for rows added within the last 12 hours (unless baseline)
    const isNewBadge = !isBaseline && (isFresh || (nowMs - prevTs) < 12 * 3600 * 1000);
    markedRows.push({
      ...row,
      isNew: isNewBadge,
      firstSeenAt: isFresh ? nowMs : prevTs
    });
  }

  // Prune stale entries older than 14 days to keep persisted config compact
  const pruneBefore = nowMs - 14 * 24 * 60 * 60 * 1000;
  for (const [k, ts] of Object.entries(nextSeen)) {
    if (!Number.isFinite(ts) || ts < pruneBefore) delete nextSeen[k];
  }

  return { newAlerts, updatedSeenMap: nextSeen, markedRows };
}

/**
 * Pure Pass-0 in-memory filter on raw UW `/api/screener/stocks` rows.
 */
export function prefilterScreenerForStrategies(allRows, nowMs = Date.now()) {
  const deepContangoPre = [];
  const negRatePre = [];

  for (const r of allRows) {
    if (!r || !r.ticker) continue;
    if (r.issue_type !== 'Common Stock' && r.issue_type !== 'ADR') continue;
    if (r.has_options === false) continue;

    const px = Number(r.close);
    const avgOpt = (Number(r.avg_30_day_call_volume) || 0) + (Number(r.avg_30_day_put_volume) || 0);
    const iv30 = Number(r.iv30d);
    const iv90 = Number(r.volatility_90);
    const ivPct = Number(r.iv_percentile_1y);
    const term = (iv30 > 0 && iv90 > 0) ? iv30 / iv90 : NaN;
    const nextErDays = r.next_earnings_date
      ? (Date.parse(r.next_earnings_date) - nowMs) / 86400000
      : 999;

    if (!Number.isFinite(px) || !Number.isFinite(iv30) || avgOpt < 500) continue;

    // Strategy 1: Deep Contango — Hedged 25d Call (require >=55d to ER to avoid 31-55d earnings-kink contango)
    const cleanEr1 = !Number.isFinite(nextErDays) || nextErDays >= 55 || nextErDays < 0;
    if (px > 20 && px < 300 && iv30 >= 0.12 && iv30 <= 0.70 && cleanEr1) {
      if ((Number.isFinite(term) && term <= 0.90) || (!Number.isFinite(term) && Number.isFinite(ivPct) && ivPct <= 22)) {
        deepContangoPre.push(r);
      }
    }

    // Strategy 2: Negative-Rebate Coiled Squeeze
    const cleanEr2 = !Number.isFinite(nextErDays) || nextErDays > 20 || nextErDays < 0;
    if (px >= 10 && px <= 300 && iv30 >= 0.15 && iv30 <= 0.85 && cleanEr2) {
      if ((Number.isFinite(ivPct) && ivPct <= 40) || (Number.isFinite(term) && term <= 0.96)) {
        negRatePre.push(r);
      }
    }
  }

  return { deepContangoPre, negRatePre };
}

/**
 * Shared zero-waste waterfall strategy engine backed by an UnusualWhalesClient instance.
 */
export class StrategyEngine {
  constructor(uwClient) {
    this.uwClient = uwClient;
    this.screenerCache = { at: 0, rows: [] };
    // Daily history cache: keyed by `${sessionDate}:${ticker}`
    this.dailyHistoryCache = new Map();
    this.dailyCacheDate = '';
    this.inFlight = new Map();
  }

  async _uwGet(endpoint, params = {}) {
    return this.uwClient.fetchUwJsonSafe(endpoint, params, { priority: 'low' });
  }

  /**
   * Pass 0: Pull broad market-wide screener across 6 complementary sort dimensions (shared cache, 5m TTL).
   */
  async fetchBroadScreener(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.screenerCache.rows.length > 0 && (now - this.screenerCache.at) < 300000) {
      return this.screenerCache.rows;
    }

    const queries = [
      { limit: 500, order: 'total_option_volume', order_direction: 'desc' },
      { limit: 500, order: 'iv_percentile_1y', order_direction: 'asc', min_total_option_volume: 500 },
      { limit: 500, order: 'short_int', order_direction: 'desc', min_total_option_volume: 500 },
      { limit: 500, order: 'call_volume', order_direction: 'desc' },
      { limit: 500, order: 'marketcap', order_direction: 'desc' },
      { limit: 500, order: 'iv30d', order_direction: 'asc', min_total_option_volume: 500 }
    ];

    const uniq = new Map();
    for (let i = 0; i < queries.length; i += 2) {
      const batch = queries.slice(i, i + 2);
      const settled = await Promise.all(batch.map(q => this._uwGet('/api/screener/stocks', q)));
      for (const res of settled) {
        const rows = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
        for (const r of rows) if (r && r.ticker) uniq.set(r.ticker, r);
      }
    }

    const rows = Array.from(uniq.values());
    if (rows.length > 0) {
      this.screenerCache = { at: now, rows };
    }
    return rows;
  }

  /**
   * Pass 1: Daily-cached 1Y IV30/IV90/50-DMA/30d-corr + 30d options flow metrics for a single ticker.
   */
  async getDailyMetrics(ticker, sessionDate) {
    if (this.dailyCacheDate !== sessionDate) {
      this.dailyHistoryCache.clear();
      this.dailyCacheDate = sessionDate;
    }
    const cacheKey = `${sessionDate}:${ticker}`;
    if (this.dailyHistoryCache.has(cacheKey)) {
      return this.dailyHistoryCache.get(cacheKey);
    }

    const enc = encodeURIComponent(ticker);
    const [r30Res, r90Res, rOptRes] = await Promise.all([
      this._uwGet(`/api/stock/${enc}/volatility/realized`, { timeframe: '2Y', days: 21 }),
      this._uwGet(`/api/stock/${enc}/volatility/realized`, { timeframe: '2Y', days: 63 }),
      this._uwGet(`/api/stock/${enc}/options-volume`, { limit: 30 })
    ]);

    const r30 = Array.isArray(r30Res?.data) ? r30Res.data : (Array.isArray(r30Res) ? r30Res : []);
    const r90 = Array.isArray(r90Res?.data) ? r90Res.data : (Array.isArray(r90Res) ? r90Res : []);
    const rOpt = Array.isArray(rOptRes?.data) ? rOptRes.data : (Array.isArray(rOptRes) ? rOptRes : []);

    const byDate = new Map();
    for (const r of r30) {
      const px = Number(r?.price);
      const iv = Number(r?.implied_volatility);
      if (r?.date && Number.isFinite(px) && px > 0 && Number.isFinite(iv) && iv > 0) {
        byDate.set(r.date, { date: r.date, close: px, iv30: iv });
      }
    }
    const dates = Array.from(byDate.keys()).sort();
    if (dates.length < 60) {
      this.dailyHistoryCache.set(cacheKey, null);
      return null;
    }

    const iv90Map = new Map();
    for (const r of r90) {
      const iv = Number(r?.implied_volatility);
      if (r?.date && Number.isFinite(iv) && iv > 0) iv90Map.set(r.date, iv);
    }
    const optMap = new Map();
    for (const r of rOpt) {
      if (r?.date) {
        optMap.set(r.date, {
          cVol: Number(r.call_volume) || 0,
          pVol: Number(r.put_volume) || 0,
          netCPrem: Number(r.net_call_premium) || 0,
          cOi: Number(r.call_open_interest) || 0
        });
      }
    }

    const rows = dates.map(d => ({ ...byDate.get(d), iv90: iv90Map.get(d) || null, opt: optMap.get(d) || null }));
    const n = rows.length;
    const i = n - 1;
    const cur = rows[i];

    const logRet = new Array(n).fill(NaN);
    const dIv = new Array(n).fill(NaN);
    const hv20 = new Array(n).fill(NaN);
    for (let k = 1; k < n; k++) {
      logRet[k] = Math.log(rows[k].close / rows[k - 1].close);
      dIv[k] = rows[k].iv30 - rows[k - 1].iv30;
      if (k >= 20) {
        const sl = [];
        for (let j = k - 19; j <= k; j++) if (Number.isFinite(logRet[j])) sl.push(logRet[j]);
        if (sl.length >= 18) hv20[k] = std(sl) * Math.sqrt(252);
      }
    }

    let sma50 = 0;
    for (let k = i - 49; k <= i; k++) sma50 += rows[k].close;
    sma50 /= 50;

    let sma20 = 0;
    let max20 = 0;
    for (let k = i - 19; k <= i; k++) {
      sma20 += rows[k].close;
      if (rows[k].close > max20) max20 = rows[k].close;
    }
    sma20 /= 20;

    const start252 = Math.max(0, i - 251);
    const hvHist = [];
    const ivHist = [];
    let max252 = 0;
    for (let k = start252; k <= i; k++) {
      if (Number.isFinite(hv20[k])) hvHist.push(hv20[k]);
      ivHist.push(rows[k].iv30);
      if (rows[k].close > max252) max252 = rows[k].close;
    }

    const r30Arr = [];
    const dv30Arr = [];
    for (let k = Math.max(1, i - 29); k <= i; k++) {
      if (Number.isFinite(logRet[k]) && Number.isFinite(dIv[k])) {
        r30Arr.push(logRet[k]);
        dv30Arr.push(dIv[k]);
      }
    }

    const corrSv30 = pearson(r30Arr, dv30Arr);
    const ivPct1y = pctRank(cur.iv30, ivHist);
    const ivInHvPct = hvHist.length >= 40 ? pctRank(cur.iv30, hvHist) : NaN;
    const termRatio = cur.iv90 ? cur.iv30 / cur.iv90 : NaN;
    const prevTerm = rows[i - 5]?.iv90 ? rows[i - 5].iv30 / rows[i - 5].iv90 : NaN;
    const termLift5d = (Number.isFinite(termRatio) && Number.isFinite(prevTerm)) ? termRatio - prevTerm : NaN;

    let callShare3d = NaN;
    let netCallPrem3d = NaN;
    let callOiChg5 = NaN;
    if (rows[i].opt && rows[i - 1]?.opt && rows[i - 2]?.opt) {
      const c3 = rows[i].opt.cVol + rows[i - 1].opt.cVol + rows[i - 2].opt.cVol;
      const p3 = rows[i].opt.pVol + rows[i - 1].opt.pVol + rows[i - 2].opt.pVol;
      if (c3 + p3 > 0) callShare3d = c3 / (c3 + p3);
      netCallPrem3d = rows[i].opt.netCPrem + rows[i - 1].opt.netCPrem + rows[i - 2].opt.netCPrem;
    }
    if (rows[i].opt?.cOi > 0 && rows[i - 5]?.opt?.cOi > 100) {
      callOiChg5 = rows[i].opt.cOi / rows[i - 5].opt.cOi - 1;
    }

    const metrics = {
      date: cur.date,
      close: cur.close,
      iv30: cur.iv30,
      iv90: cur.iv90,
      hv20: hv20[i],
      sma50,
      sma20,
      above50: cur.close > sma50,
      above20: cur.close > sma20,
      ret20: cur.close / rows[i - 20].close - 1,
      pctFromHigh: max252 > 0 ? cur.close / max252 - 1 : NaN,
      pctFrom20dHi: max20 > 0 ? cur.close / max20 - 1 : NaN,
      corrSv30,
      ivPct1y,
      ivInHvPct,
      termRatio,
      termLift5d,
      callShare3d,
      netCallPrem3d,
      callOiChg5
    };

    this.dailyHistoryCache.set(cacheKey, metrics);
    return metrics;
  }

  /**
   * Pass 2 (Negative-Rebate only): Pull borrow fee, rebate rate, and 7d fee trend.
   */
  async getBorrowInfo(ticker) {
    const res = await this._uwGet(`/api/shorts/${encodeURIComponent(ticker)}/data`);
    const rows = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
    if (!rows.length) return null;
    rows.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
    const latest = rows[0];
    const feeRate = Number(latest.fee_rate);
    const rebateRate = Number(latest.rebate_rate);
    const avail = Number(latest.short_shares_available);
    if (!Number.isFinite(feeRate) || !Number.isFinite(rebateRate)) return null;

    const latestMs = Date.parse(latest.timestamp || '') || Date.now();
    let prevFee = NaN;
    for (const r of rows) {
      const dDays = (latestMs - (Date.parse(r.timestamp || '') || 0)) / 86400000;
      if (dDays >= 7) {
        prevFee = Number(r.fee_rate);
        break;
      }
    }
    return {
      feeRate,
      rebateRate,
      avail: Number.isFinite(avail) ? avail : null,
      feeChg7d: Number.isFinite(prevFee) ? Number((feeRate - prevFee).toFixed(2)) : null,
      negRate: rebateRate < 0
    };
  }

  /**
   * Pass 3 (Finalists only): Live pre-earnings (or 30-65 DTE) 25-delta call strike,
   * NBBO market (bid x ask), 25d call IV, and skew vs ATM.
   * Uses /option-contracts (single call for both Greeks + NBBO) with /greeks fallback.
   */
  async getLive25dSkew(ticker, nextEr, nowMs = Date.now()) {
    const enc = encodeURIComponent(ticker);
    const expRes = await this._uwGet(`/api/stock/${enc}/expiry-breakdown`);
    const expsRaw = Array.isArray(expRes?.data) ? expRes.data : (Array.isArray(expRes) ? expRes : []);
    const exps = expsRaw.map(x => x?.expires || x?.expiry).filter(Boolean).sort();
    if (!exps.length) return null;

    const erMs = nextEr && nextEr !== 'N/A' ? Date.parse(nextEr) : Infinity;
    let bestPre = null, bestPreD = 999;
    let bestAny = null, bestAnyD = 999;
    for (const e of exps) {
      const eMs = Date.parse(e);
      const dte = (eMs - nowMs) / 86400000;
      if (dte >= 25 && dte <= 70) {
        if (eMs < erMs && Math.abs(dte - 42) < bestPreD) { bestPreD = Math.abs(dte - 42); bestPre = e; }
        if (Math.abs(dte - 50) < bestAnyD) { bestAnyD = Math.abs(dte - 50); bestAny = e; }
      }
    }
    const expiry = bestPre || bestAny;
    if (!expiry) return null;

    let atmC = null;
    let d25C = null;

    // Try /option-contracts first (contains NBBO bid/ask + delta + IV in one call)
    const cRes = await this._uwGet(`/api/stock/${enc}/option-contracts`, { expiry, limit: 500 });
    const cRows = Array.isArray(cRes?.data) ? cRes.data : (Array.isArray(cRes) ? cRes : []);
    for (const r of cRows) {
      const osi = String(r?.option_symbol || '');
      const m = osi.match(/(\d{6})([CP])(\d{8})$/);
      if (!m || m[2] !== 'C') continue;
      const strike = Number(m[3]) / 1000;
      const cd = Number(r.delta);
      const civ = Number(r.implied_volatility);
      if (!Number.isFinite(cd) || !Number.isFinite(civ) || civ <= 0) continue;
      const bid = Number(r.nbbo_bid);
      const ask = Number(r.nbbo_ask);
      const item = {
        d: cd,
        iv: civ,
        k: strike,
        osi,
        bid: Number.isFinite(bid) && bid >= 0 ? bid : null,
        ask: Number.isFinite(ask) && ask > 0 ? ask : null,
        vol: Number(r.volume) || 0,
        oi: Number(r.open_interest) || 0
      };
      if (!atmC || Math.abs(cd - 0.50) < Math.abs(atmC.d - 0.50)) atmC = item;
      if (!d25C || Math.abs(cd - 0.25) < Math.abs(d25C.d - 0.25)) d25C = item;
    }

    // Fallback to /greeks if /option-contracts didn't provide delta/IV
    if (!atmC || !d25C) {
      const gRes = await this._uwGet(`/api/stock/${enc}/greeks`, { expiry });
      const gRows = Array.isArray(gRes?.data) ? gRes.data : (Array.isArray(gRes) ? gRes : []);
      for (const r of gRows) {
        const cd = Number(r.call_delta);
        const civ = Number(r.call_volatility);
        if (Number.isFinite(cd) && Number.isFinite(civ) && civ > 0) {
          const item = { d: cd, iv: civ, k: Number(r.strike), osi: r.call_option_symbol || null, bid: null, ask: null, vol: 0, oi: 0 };
          if (!atmC || Math.abs(cd - 0.50) < Math.abs(atmC.d - 0.50)) atmC = item;
          if (!d25C || Math.abs(cd - 0.25) < Math.abs(d25C.d - 0.25)) d25C = item;
        }
      }
    }

    if (!atmC || !d25C) return null;

    const callSkewPts = Number(((d25C.iv - atmC.iv) * 100).toFixed(1));
    const mid = (d25C.bid != null && d25C.ask != null) ? Number(((d25C.bid + d25C.ask) / 2).toFixed(2)) : null;
    const spreadPct = (mid && mid > 0 && d25C.bid != null && d25C.ask != null)
      ? Number((((d25C.ask - d25C.bid) / mid) * 100).toFixed(1))
      : null;

    return {
      expiry,
      dte: Math.round((Date.parse(expiry) - nowMs) / 86400000),
      preErExp: Date.parse(expiry) < erMs,
      atmK: atmC.k,
      atmIV: Number((atmC.iv * 100).toFixed(1)),
      c25Symbol: d25C.osi || null,
      c25K: d25C.k,
      c25Delta: Number(d25C.d.toFixed(2)),
      c25IV: Number((d25C.iv * 100).toFixed(1)),
      c25Bid: d25C.bid != null ? Number(d25C.bid.toFixed(2)) : null,
      c25Ask: d25C.ask != null ? Number(d25C.ask.toFixed(2)) : null,
      c25Mid: mid,
      c25SpreadPct: spreadPct,
      c25Vol: d25C.vol,
      c25Oi: d25C.oi,
      callSkewPts,
      cheapCallWing: callSkewPts <= 0.5
    };
  }

  /**
   * Run one or both strategies using the shared zero-waste waterfall.
   * @param {'deep-contango-25d'|'neg-rate-coiled'|'all'} strategyId
   */
  async runStrategies(strategyId = 'all', { forceRefresh = false } = {}) {
    const key = strategyId || 'all';
    if (this.inFlight.has(key)) return this.inFlight.get(key);

    const job = this._runStrategiesImpl(key, { forceRefresh }).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, job);
    return job;
  }

  async _runStrategiesImpl(strategyId, { forceRefresh = false } = {}) {
    const t0 = Date.now();
    const nowMs = Date.now();
    const sessionDate = getActiveSessionDate(nowMs);
    const runDeep = strategyId === 'all' || strategyId === 'deep-contango-25d';
    const runNeg = strategyId === 'all' || strategyId === 'neg-rate-coiled';

    // Pass 0: Shared screener
    const allScreener = await this.fetchBroadScreener(forceRefresh);
    const { deepContangoPre, negRatePre } = prefilterScreenerForStrategies(allScreener, nowMs);

    const results = {};

    // Helper for small-concurrency mapping (uwClient itself caps at 2 concurrent REST calls)
    async function mapBatched(items, fn, concurrency = 2) {
      const out = [];
      let i = 0;
      async function worker() {
        while (i < items.length) {
          const item = items[i++];
          const r = await fn(item);
          if (r) out.push(r);
        }
      }
      await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => worker()));
      return out;
    }

    // ---- STRATEGY 1: Deep Contango — Hedged 25d Call ----
    if (runDeep) {
      const stage1 = await mapBatched(deepContangoPre, async (meta) => {
        const m = await this.getDailyMetrics(meta.ticker, sessionDate);
        if (!m) return null;
        if (m.close <= 20 || m.close >= 300 || m.iv30 < 0.12 || m.iv30 > 0.70) return null;
        if (!m.above50 || m.ret20 < 0.02) return null;
        if (!Number.isFinite(m.corrSv30) || m.corrSv30 > -0.15) return null;

        const deepContango = Number.isFinite(m.termRatio) && m.termRatio <= 0.88;
        const extremeContango = Number.isFinite(m.termRatio) && m.termRatio <= 0.80;
        if (!deepContango) return null;
        // Clean ex-ER backtest: Deep (0.80-0.88) needs IV30% <= 15% (2.35 PF); Extreme (<= 0.80) works up to 35% (3.37 PF)
        const maxIvPct = extremeContango ? 0.35 : 0.15;
        const maxHvPct = extremeContango ? 0.40 : 0.25;
        const ivRegimeOk = Number.isFinite(m.ivPct1y)
          ? m.ivPct1y <= maxIvPct
          : (Number.isFinite(m.ivInHvPct) && m.ivInHvPct <= maxHvPct);
        if (!ivRegimeOk) return null;

        const bottomIv = Number.isFinite(m.ivPct1y) && m.ivPct1y <= 0.15;
        const bottomHv = Number.isFinite(m.ivInHvPct) && m.ivInHvPct <= 0.25;
        const near52w = Number.isFinite(m.pctFromHigh) && m.pctFromHigh >= -0.04;
        const callDom = Number.isFinite(m.callShare3d) && m.callShare3d >= 0.68 && m.netCallPrem3d > 0;
        const oiUp = Number.isFinite(m.callOiChg5) && m.callOiChg5 >= 0.08;
        const termLift = Number.isFinite(m.termLift5d) && m.termLift5d >= 0.015;
        const avgOptVol = Math.round((Number(meta.avg_30_day_call_volume) || 0) + (Number(meta.avg_30_day_put_volume) || 0));

        return {
          ticker: meta.ticker,
          sector: meta.sector || '',
          close: Number(m.close.toFixed(2)),
          avgOptVol,
          ret20Pct: Number((m.ret20 * 100).toFixed(1)),
          iv30Pct: Number((m.iv30 * 100).toFixed(1)),
          hv20Pct: Number.isFinite(m.hv20) ? Number((m.hv20 * 100).toFixed(1)) : null,
          ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : null,
          ivInHvPct: Number.isFinite(m.ivInHvPct) ? Math.round(m.ivInHvPct * 100) : null,
          termRatio: Number.isFinite(m.termRatio) ? Number(m.termRatio.toFixed(2)) : null,
          corrSv30: Number(m.corrSv30.toFixed(2)),
          nextEr: meta.next_earnings_date || 'N/A',
          deepContango,
          extremeContango,
          bottomIv,
          near52w,
          callDom,
          oiUp,
          termLift,
          bottomHv
        };
      });

      // Pass 3: Live 25d skew ONLY for Stage 1 finalists
      const enriched = await mapBatched(stage1, async (c) => {
        const skew = await this.getLive25dSkew(c.ticker, c.nextEr, nowMs);
        // Require cheap/flat call wing when skew data is available
        if (skew && !skew.cheapCallWing) return null;

        const score = scoreDeepContango({
          termRatio: c.termRatio,
          callSkewPts: skew?.callSkewPts,
          cheapCallWing: skew?.cheapCallWing,
          iv30: c.iv30Pct / 100,
          ivPct1y: c.ivPct1y != null ? c.ivPct1y / 100 : null,
          bottomHv: c.bottomHv,
          near52w: c.near52w,
          callDom: c.callDom,
          oiUp: c.oiUp,
          termLift: c.termLift
        });

        const recHedge = (c.extremeContango || c.near52w) ? '-20d/-25d' : '-20d';
        const profile = c.extremeContango ? 'Extreme Contango' : 'Deep Contango';
        const flags = [
          c.extremeContango ? 'EXTREME' : '',
          c.deepContango ? 'CONTANGO' : '',
          skew?.cheapCallWing ? 'CHEAP_WING' : '',
          c.near52w ? '52W_HI' : '',
          c.callDom ? 'CALL_DOM' : '',
          c.oiUp ? 'OI_UP' : '',
          c.termLift ? 'TERM_LIFT' : ''
        ].filter(Boolean);

        return {
          ...c,
          expiry: skew?.expiry || null,
          dte: skew?.dte ?? null,
          preErExp: skew ? skew.preErExp : true,
          atmIV: skew?.atmIV ?? null,
          c25Symbol: skew?.c25Symbol ?? null,
          c25K: skew?.c25K ?? null,
          c25Delta: skew?.c25Delta ?? null,
          c25IV: skew?.c25IV ?? null,
          c25Bid: skew?.c25Bid ?? null,
          c25Ask: skew?.c25Ask ?? null,
          c25Mid: skew?.c25Mid ?? null,
          c25SpreadPct: skew?.c25SpreadPct ?? null,
          c25Vol: skew?.c25Vol ?? null,
          c25Oi: skew?.c25Oi ?? null,
          callSkewPts: skew?.callSkewPts ?? null,
          recHedge,
          profile,
          flags,
          score
        };
      });

      enriched.sort((a, b) =>
        (b.score - a.score) ||
        ((a.termRatio ?? 99) - (b.termRatio ?? 99)) ||
        ((a.callSkewPts ?? 99) - (b.callSkewPts ?? 99)) ||
        (b.avgOptVol - a.avgOptVol)
      );
      results['deep-contango-25d'] = {
        id: 'deep-contango-25d',
        ranAt: Date.now(),
        durationMs: Date.now() - t0,
        funnel: {
          screenerTotal: allScreener.length,
          pass0Pre: deepContangoPre.length,
          pass1TrendVol: stage1.length,
          finalCount: enriched.length
        },
        rows: enriched
      };
    }

    // ---- STRATEGY 2: Negative-Rebate Coiled Squeeze ----
    if (runNeg) {
      const tNeg = Date.now();
      // Pass 1 FIRST (shared daily cache!): drop everything below 50-DMA before calling /shorts/data!
      const trendPass = await mapBatched(negRatePre, async (meta) => {
        const m = await this.getDailyMetrics(meta.ticker, sessionDate);
        if (!m) return null;
        if (m.close < 10 || m.close > 300 || m.iv30 < 0.15 || m.iv30 > 0.85) return null;
        if (!m.above50) return null;
        const contango = Number.isFinite(m.termRatio) && m.termRatio <= 0.95;
        const lowIv = Number.isFinite(m.ivPct1y) && m.ivPct1y <= 0.35;
        if (!contango && !lowIv) return null;
        return { meta, m, contango, lowIv };
      });

      // Pass 2: Check borrow rate ONLY on stocks already above 50-DMA with compressed IV / contango!
      const negPass = await mapBatched(trendPass, async ({ meta, m, contango, lowIv }) => {
        const borrow = await this.getBorrowInfo(meta.ticker);
        if (!borrow || !borrow.negRate) return null;
        const avgOptVol = Math.round((Number(meta.avg_30_day_call_volume) || 0) + (Number(meta.avg_30_day_put_volume) || 0));
        return {
          ticker: meta.ticker,
          sector: meta.sector || '',
          close: Number(m.close.toFixed(2)),
          avgOptVol,
          feeRate: Number(borrow.feeRate.toFixed(1)),
          rebateRate: Number(borrow.rebateRate.toFixed(1)),
          feeChg7d: borrow.feeChg7d,
          avail: borrow.avail,
          ret20Pct: Number((m.ret20 * 100).toFixed(1)),
          iv30Pct: Number((m.iv30 * 100).toFixed(1)),
          ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : null,
          termRatio: Number.isFinite(m.termRatio) ? Number(m.termRatio.toFixed(2)) : null,
          pctFrom20dHi: Number.isFinite(m.pctFrom20dHi) ? Number((m.pctFrom20dHi * 100).toFixed(1)) : null,
          nextEr: meta.next_earnings_date || 'N/A',
          contango,
          lowIv
        };
      });

      // Pass 3: Live 25d skew ONLY for strict negative-rebate finalists
      const enrichedNeg = await mapBatched(negPass, async (c) => {
        const skew = await this.getLive25dSkew(c.ticker, c.nextEr, nowMs);
        let score = 3; // negRate + above50
        if (c.feeRate >= 10) score += 2;
        if (c.feeChg7d != null && c.feeChg7d >= 1.0) score += 1;
        if (c.contango) score += 2;
        if (c.lowIv) score += 1;
        if (skew && skew.callSkewPts <= 1.0) score += 2;
        if (c.pctFrom20dHi != null && c.pctFrom20dHi >= -5) score += 1;

        const flags = [
          'NEG_REBATE',
          (c.feeChg7d != null && c.feeChg7d >= 1.0) ? 'FEE_RISING' : '',
          c.contango ? 'CONTANGO' : '',
          c.lowIv ? 'LOW_IV' : '',
          (skew && skew.callSkewPts <= 1.0) ? 'FLAT_WING' : ''
        ].filter(Boolean);

        return {
          ...c,
          expiry: skew?.expiry || null,
          dte: skew?.dte ?? null,
          preErExp: skew ? skew.preErExp : true,
          atmIV: skew?.atmIV ?? null,
          c25Symbol: skew?.c25Symbol ?? null,
          c25K: skew?.c25K ?? null,
          c25Delta: skew?.c25Delta ?? null,
          c25IV: skew?.c25IV ?? null,
          c25Bid: skew?.c25Bid ?? null,
          c25Ask: skew?.c25Ask ?? null,
          c25Mid: skew?.c25Mid ?? null,
          c25SpreadPct: skew?.c25SpreadPct ?? null,
          c25Vol: skew?.c25Vol ?? null,
          c25Oi: skew?.c25Oi ?? null,
          callSkewPts: skew?.callSkewPts ?? null,
          recHedge: 'Unhedged Call',
          profile: 'Neg-Rate Squeeze',
          flags,
          score
        };
      });

      enrichedNeg.sort((a, b) => (b.score - a.score) || (b.feeRate - a.feeRate));
      results['neg-rate-coiled'] = {
        id: 'neg-rate-coiled',
        ranAt: Date.now(),
        durationMs: Date.now() - tNeg,
        funnel: {
          screenerTotal: allScreener.length,
          pass0Pre: negRatePre.length,
          pass1TrendVol: trendPass.length,
          pass2NegRebate: negPass.length,
          finalCount: enrichedNeg.length
        },
        rows: enrichedNeg
      };
    }

    return results;
  }

  /**
   * Lightweight single-ticker live refresh: re-fetches live quote, live IV30/IV90,
   * live 25d call skew (and borrow rate for neg-rate-coiled) and re-validates all strategy rules.
   * Returns `{ stillValid: true, row }` or `{ stillValid: false, reasons: string[] }`.
   */
  async refreshSingleTicker(strategyId, ticker, existingRow = null) {
    const sym = String(ticker || '').trim().toUpperCase();
    if (!sym || !STRATEGY_MAP.has(strategyId)) {
      throw new Error('Invalid strategyId or ticker');
    }

    const nowMs = Date.now();
    const sessionDate = getActiveSessionDate(nowMs);
    const enc = encodeURIComponent(sym);

    // Pull live stock state + interpolated IV in parallel with cached daily metrics + live 25d skew
    const [stateRes, interpRes, m, skew, borrow] = await Promise.all([
      this._uwGet(`/api/stock/${enc}/stock-state`),
      this._uwGet(`/api/stock/${enc}/interpolated-iv`),
      this.getDailyMetrics(sym, sessionDate),
      this.getLive25dSkew(sym, existingRow?.nextEr || 'N/A', nowMs),
      strategyId === 'neg-rate-coiled' ? this.getBorrowInfo(sym) : Promise.resolve(null)
    ]);

    if (!m) {
      return { stillValid: false, reasons: ['Insufficient volatility history'] };
    }

    // Resolve freshest live price
    const stateObj = stateRes?.data || stateRes || {};
    const livePxRaw = Number(stateObj.close ?? stateObj.price ?? stateObj.last);
    const liveClose = Number.isFinite(livePxRaw) && livePxRaw > 0 ? livePxRaw : m.close;

    // Resolve freshest live IV30 & IV90 from interpolated-iv if available
    const interpRows = Array.isArray(interpRes?.data) ? interpRes.data : (Array.isArray(interpRes) ? interpRes : []);
    let liveIv30 = m.iv30;
    let liveIv90 = m.iv90;
    for (const r of interpRows) {
      const d = Number(r?.days);
      const v = Number(r?.volatility);
      if (Number.isFinite(v) && v > 0) {
        if (d === 30) liveIv30 = v;
        if (d === 90) liveIv90 = v;
      }
    }

    const liveTermRatio = (liveIv30 > 0 && liveIv90 > 0) ? liveIv30 / liveIv90 : m.termRatio;
    const above50 = liveClose > m.sma50;
    const reasons = [];

    if (strategyId === 'deep-contango-25d') {
      if (liveClose <= 20 || liveClose >= 300) reasons.push(`Price $${liveClose.toFixed(2)} outside $20–$300`);
      if (liveIv30 < 0.12 || liveIv30 > 0.70) reasons.push(`IV30 ${(liveIv30 * 100).toFixed(1)}% outside 12%–70%`);
      if (!above50) reasons.push(`Below 50-DMA ($${m.sma50.toFixed(2)})`);
      if (!Number.isFinite(m.corrSv30) || m.corrSv30 > -0.15) reasons.push(`30d spot–vol corr (${m.corrSv30?.toFixed(2)}) no longer negative`);
      if (existingRow?.nextEr && existingRow.nextEr !== 'N/A') {
        const erDays = (Date.parse(existingRow.nextEr) - nowMs) / 86400000;
        if (Number.isFinite(erDays) && erDays >= 0 && erDays < 55) {
          reasons.push(`Earnings in ${Math.round(erDays)}d (<55d ex-ER window)`);
        }
      }
      const deepContango = Number.isFinite(liveTermRatio) && liveTermRatio <= 0.88;
      const extremeContango = Number.isFinite(liveTermRatio) && liveTermRatio <= 0.80;
      if (!deepContango) {
        reasons.push(`No longer in deep contango (IV30/90=${liveTermRatio?.toFixed(2) ?? 'N/A'} > 0.88)`);
      }
      const maxIvPct = extremeContango ? 0.35 : 0.15;
      const maxHvPct = extremeContango ? 0.40 : 0.25;
      const ivRegimeOk = Number.isFinite(m.ivPct1y)
        ? m.ivPct1y <= maxIvPct
        : (Number.isFinite(m.ivInHvPct) && m.ivInHvPct <= maxHvPct);
      if (!ivRegimeOk) {
        reasons.push(`IV30 percentile (${m.ivPct1y != null ? Math.round(m.ivPct1y * 100) + '%' : 'N/A'}) above ${Math.round(maxIvPct * 100)}%`);
      }
      if (skew && !skew.cheapCallWing) {
        reasons.push(`25d call wing bid up (+${skew.callSkewPts.toFixed(1)} pts over ATM)`);
      }

      if (reasons.length > 0) return { stillValid: false, reasons };

      const bottomHv = Number.isFinite(m.ivInHvPct) && m.ivInHvPct <= 0.25;
      const near52w = existingRow?.near52w ?? (Number.isFinite(m.pctFromHigh) && m.pctFromHigh >= -0.04);
      const callDom = existingRow?.callDom ?? (Number.isFinite(m.callShare3d) && m.callShare3d >= 0.68 && m.netCallPrem3d > 0);
      const oiUp = existingRow?.oiUp ?? (Number.isFinite(m.callOiChg5) && m.callOiChg5 >= 0.08);
      const termLift = existingRow?.termLift ?? (Number.isFinite(m.termLift5d) && m.termLift5d >= 0.015);

      const score = scoreDeepContango({
        termRatio: liveTermRatio,
        callSkewPts: skew?.callSkewPts,
        cheapCallWing: skew?.cheapCallWing,
        iv30: liveIv30,
        ivPct1y: m.ivPct1y,
        bottomHv,
        near52w,
        callDom,
        oiUp,
        termLift
      });

      const updated = {
        ...(existingRow || {}),
        ticker: sym,
        close: Number(liveClose.toFixed(2)),
        iv30Pct: Number((liveIv30 * 100).toFixed(1)),
        ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : (existingRow?.ivPct1y ?? null),
        termRatio: Number.isFinite(liveTermRatio) ? Number(liveTermRatio.toFixed(2)) : null,
        expiry: skew?.expiry ?? existingRow?.expiry ?? null,
        dte: skew?.dte ?? existingRow?.dte ?? null,
        preErExp: skew ? skew.preErExp : (existingRow?.preErExp ?? true),
        atmIV: skew?.atmIV ?? existingRow?.atmIV ?? null,
        c25Symbol: skew?.c25Symbol ?? existingRow?.c25Symbol ?? null,
        c25K: skew?.c25K ?? existingRow?.c25K ?? null,
        c25Delta: skew?.c25Delta ?? existingRow?.c25Delta ?? null,
        c25IV: skew?.c25IV ?? existingRow?.c25IV ?? null,
        c25Bid: skew?.c25Bid ?? existingRow?.c25Bid ?? null,
        c25Ask: skew?.c25Ask ?? existingRow?.c25Ask ?? null,
        c25Mid: skew?.c25Mid ?? existingRow?.c25Mid ?? null,
        c25SpreadPct: skew?.c25SpreadPct ?? existingRow?.c25SpreadPct ?? null,
        c25Vol: skew?.c25Vol ?? existingRow?.c25Vol ?? null,
        c25Oi: skew?.c25Oi ?? existingRow?.c25Oi ?? null,
        callSkewPts: skew?.callSkewPts ?? existingRow?.callSkewPts ?? null,
        deepContango,
        extremeContango,
        recHedge: (extremeContango || near52w) ? '-20d/-25d' : '-20d',
        profile: extremeContango ? 'Extreme Contango' : 'Deep Contango',
        score,
        refreshedAt: nowMs
      };
      return { stillValid: true, row: updated };
    }

    // Strategy 2: neg-rate-coiled
    if (liveClose < 10 || liveClose > 300) reasons.push(`Price $${liveClose.toFixed(2)} outside $10–$300`);
    if (liveIv30 < 0.15 || liveIv30 > 0.85) reasons.push(`IV30 ${(liveIv30 * 100).toFixed(1)}% outside 15%–85%`);
    if (!above50) reasons.push(`Below 50-DMA ($${m.sma50.toFixed(2)})`);
    if (!borrow || !borrow.negRate) {
      reasons.push(`Rebate no longer negative (${borrow ? borrow.rebateRate.toFixed(1) + '%' : 'N/A'})`);
    }
    const contango = Number.isFinite(liveTermRatio) && liveTermRatio <= 0.95;
    const lowIv = Number.isFinite(m.ivPct1y) && m.ivPct1y <= 0.35;
    if (!contango && !lowIv) {
      reasons.push(`No longer in contango or low IV (IV30/90=${liveTermRatio?.toFixed(2)})`);
    }

    if (reasons.length > 0) return { stillValid: false, reasons };

    let score = 3;
    if (borrow.feeRate >= 10) score += 2;
    if (borrow.feeChg7d != null && borrow.feeChg7d >= 1.0) score += 1;
    if (contango) score += 2;
    if (lowIv) score += 1;
    if (skew && skew.callSkewPts <= 1.0) score += 2;
    if (existingRow?.pctFrom20dHi != null && existingRow.pctFrom20dHi >= -5) score += 1;

    const updated = {
      ...(existingRow || {}),
      ticker: sym,
      close: Number(liveClose.toFixed(2)),
      feeRate: Number(borrow.feeRate.toFixed(1)),
      rebateRate: Number(borrow.rebateRate.toFixed(1)),
      feeChg7d: borrow.feeChg7d,
      avail: borrow.avail,
      iv30Pct: Number((liveIv30 * 100).toFixed(1)),
      termRatio: Number.isFinite(liveTermRatio) ? Number(liveTermRatio.toFixed(2)) : null,
      expiry: skew?.expiry ?? existingRow?.expiry ?? null,
      dte: skew?.dte ?? existingRow?.dte ?? null,
      preErExp: skew ? skew.preErExp : (existingRow?.preErExp ?? true),
      atmIV: skew?.atmIV ?? existingRow?.atmIV ?? null,
      c25Symbol: skew?.c25Symbol ?? existingRow?.c25Symbol ?? null,
      c25K: skew?.c25K ?? existingRow?.c25K ?? null,
      c25Delta: skew?.c25Delta ?? existingRow?.c25Delta ?? null,
      c25IV: skew?.c25IV ?? existingRow?.c25IV ?? null,
      c25Bid: skew?.c25Bid ?? existingRow?.c25Bid ?? null,
      c25Ask: skew?.c25Ask ?? existingRow?.c25Ask ?? null,
      c25Mid: skew?.c25Mid ?? existingRow?.c25Mid ?? null,
      c25SpreadPct: skew?.c25SpreadPct ?? existingRow?.c25SpreadPct ?? null,
      c25Vol: skew?.c25Vol ?? existingRow?.c25Vol ?? null,
      c25Oi: skew?.c25Oi ?? existingRow?.c25Oi ?? null,
      callSkewPts: skew?.callSkewPts ?? existingRow?.callSkewPts ?? null,
      contango,
      lowIv,
      score,
      refreshedAt: nowMs
    };
    return { stillValid: true, row: updated };
  }
}
