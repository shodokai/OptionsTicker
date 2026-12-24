import { getActiveSessionDate, isStandardMonthlyExpiry, getHolidayVolMultiplier } from './normalizer.js';

export const STRATEGY_SCHEDULE_ET = ['09:45', '12:00', '14:30'];
export const NEW_ENTRY_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

function extractHolidayAdjIv(interpRes, sessionDate, fallbackIv30, fallbackIv90) {
  const h30 = getHolidayVolMultiplier(sessionDate, 30);
  const h90 = getHolidayVolMultiplier(sessionDate, 90);
  let liveIv30 = fallbackIv30;
  let liveIv90 = fallbackIv90;
  const rows = Array.isArray(interpRes?.data) ? interpRes.data : (Array.isArray(interpRes) ? interpRes : []);
  for (const r of rows) {
    const d = Number(r?.days);
    const v = Number(r?.volatility);
    if (Number.isFinite(v) && v > 0) {
      if (d === 30) liveIv30 = v * h30.mult;
      else if (d === 90) liveIv90 = v * h90.mult;
    }
  }
  return { liveIv30, liveIv90, h30, h90 };
}

/**
 * Execution & liquidity gate shared across all 4 strategies:
 * - 25d Calls (Strategies #1 & #2): OI >= 200, NBBO spread <= 30%, bid >= $0.15
 * - ATM Straddles (Strategies #3 & #4): Combined OI >= 200, NBBO spread <= 8%
 * Returns null if liquid/valid, or a human-readable rejection reason string.
 */
export function checkOptionLiquidity({ bid = null, spreadPct = null, oi = null, isStraddle = false } = {}) {
  const maxSpread = isStraddle ? 8.0 : 30.0;
  const minOi = 200;
  if (!isStraddle && bid != null && Number.isFinite(bid) && bid < 0.15) {
    return `25d call bid too low ($${bid.toFixed(2)} < $0.15)`;
  }
  if (spreadPct != null && Number.isFinite(spreadPct) && spreadPct > maxSpread) {
    return `${isStraddle ? 'Straddle' : '25d call'} spread too wide (${spreadPct.toFixed(1)}% > ${maxSpread}%)`;
  }
  if (oi != null && Number.isFinite(oi) && oi < minOi) {
    return `${isStraddle ? 'Straddle' : 'Strike'} OI too thin (${oi} < ${minOi})`;
  }
  return null;
}

/**
 * Verifies whether an option chain quotes in $0.01 Penny Interval increments (Penny Pilot)
 * rather than $0.05 nickel increments. Required for all sub-$20 ($7–$20) stocks so we never
 * enter nickel-wide low-priced option traps.
 */
export function isPennyIncrementChain(optionRows = []) {
  if (!Array.isArray(optionRows) || optionRows.length === 0) return false;
  let nonNickelCount = 0;
  for (const r of optionRows) {
    const bid = Number(r?.nbbo_bid ?? r?.bid);
    const ask = Number(r?.nbbo_ask ?? r?.ask);
    for (const px of [bid, ask]) {
      if (Number.isFinite(px) && px > 0 && px < 3.0) {
        const cents = Math.round(px * 100);
        if (cents % 5 !== 0) {
          nonNickelCount++;
          if (nonNickelCount >= 2) return true;
        }
      }
    }
  }
  return false;
}

const NON_FDA_HEALTHCARE_TICKERS = new Set([
  'CI', 'CLOV', 'CNC', 'CVS', 'ELV', 'HCA', 'HUM', 'MCK', 'COR', 'CAH', 'OSCR', 'SGRY', 'TDOC', 'UNH', 'WRBY'
]);

/**
 * Flags Biotech / Pharma / Drug / MedTech / Medical Device names (or Healthcare names
 * with blank industry_type, e.g. INSM) so FDA binary-event stocks are stripped from
 * live strategy scans and flagged in single-ticker X-Ray.
 */
export function isBiotechIndustry(sector = '', industry = '', ticker = '') {
  const sym = String(ticker || '').trim().toUpperCase();
  if (sym && NON_FDA_HEALTHCARE_TICKERS.has(sym)) return false;
  const ind = String(industry || '').trim().toLowerCase();
  const sec = String(sector || '').trim().toLowerCase();
  if (/health\s*care\s*plan|managed\s*care|health\s*info|care\s*facilit|pharmaceutic.*retail|drug\s*store/.test(ind)) return false;
  if (/biotech|pharma|drug|therapeut|biolog|medical\s*(device|instrument|equipment|suppl|tech)|medtech|diagnostic|surgical|life\s*science/.test(ind)) return true;
  if (!ind && sec.includes('health')) return true;
  return false;
}

export const STRATEGY_DEFS = [
  {
    id: 'deep-contango-25d',
    name: 'Deep Contango — Hedged 25d Call',
    shortName: 'Deep Contango 25d',
    badge: 'Core Workhorse',
    summary: 'Ex-Bio/MedTech rallying ETB stocks ($7–$300, penny-quoted if <$20, ≥500 avg opt vol, IV30 ≤ 70%, ≥55d to ER) above 50-DMA with negative spot–vol correlation, clean ex-ER Deep Contango (IV30/IV90 ≤ 0.88 + IV30% ≤ 15%) or Extreme Contango (≤ 0.80, highlighted EXTREME, IV30% ≤ 35%), and cheap/flat 25d call wing (25dC ≤ ATM). Static −20d hedge, hold ~25d.',
    filters: {
      minPrice: 7,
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
    summary: 'Ex-Bio/MedTech hard-to-borrow stocks ($7–$300, penny-quoted if <$20, ≥500 avg opt vol, IV30 ≤ 85%, ex-ER) with negative rebate (<0% borrow rebate), trending above 50-DMA, compressed IV or contango, and flat/cheap 25d call wing. Express unhedged (defined-risk calls — never short-stock hedge negative rebate).',
    filters: {
      minPrice: 7,
      maxPrice: 300,
      minAvgOptVol: 500,
      minIv30: 0.15,
      maxIv30: 0.85,
      minDaysToEr: 20
    }
  },
  {
    id: 'pre-er-straddle',
    name: 'Pre-ER Free-Gamma Straddle',
    shortName: 'Pre-ER Straddle',
    badge: 'Free Gamma',
    summary: 'Ex-Bio/MedTech liquid stocks ($7–$500, penny-quoted if <$20, ≥1,000 avg opt vol, 14–55d to ER, ex pre-announcements) where the post-ER ATM straddle is cheap vs. historical 2-day earnings variance & compressed base vol (PF ≥ 4 zones; PF 5+ highlighted FREE GAMMA). EOD MOC Δ-hedge, +40–50% TP or T−1 ER.',
    filters: {
      minPrice: 7,
      maxPrice: 500,
      minAvgOptVol: 1000,
      minIv30: 0.12,
      maxIv30: 0.85,
      minDaysToEr: 14,
      maxDaysToEr: 55
    }
  },
  {
    id: 'intraday-vol-iv30',
    name: 'Intraday Vol / IV30 Dislocation',
    shortName: 'Intraday Vol/IV30',
    badge: 'Gamma Dislocation',
    summary: 'Ex-Bio/MedTech liquid stocks (≥$7, penny-quoted if <$20, ≥1,000 avg opt vol, ≥55d ex-ER) where 20-day trimmed Parkinson intraday High–Low vol (dropping 2 largest days) runs ≥0.95× IV30 while front vol is cheap (IV30/IV90 ≤ 0.92 or 1Y IV30% ≤ 25%). Express via ~30-DTE ATM Straddle (21–45 DTE, daily Δ-hedge, +25% TP or 15d).',
    filters: {
      minPrice: 7,
      maxPrice: 1000,
      minAvgOptVol: 1000,
      minIv30: 0.12,
      maxIv30: 1.20,
      minDaysToEr: 55
    }
  },
  {
    id: 'cheap-time-spread',
    name: 'Cheap Time Spreads (M1/M2 & M2/M3)',
    shortName: 'Cheap Time Spread',
    badge: 'Calendar Edge',
    summary: 'Ex-Bio/MedTech zero-dividend liquid $7–$300 stocks (penny-quoted if <$20, ≥1,000 avg opt vol, leg OI ≥ 200) with cheap primary-monthly ATM calendars (M1/M2 < 33% or M2/M3 < 16% of back leg), tagged by setup & backtested PF: ER-in-Back (M1/M2 PF 4.9, M2/M3 PF 10.3) and Ex-ER Low Base Vol (Back IV ≤ 1.15× 1Y Base; M1/M2 PF 3.4, M2/M3 PF 12.0). Trade unhedged.',
    filters: {
      minPrice: 7,
      maxPrice: 300,
      minAvgOptVol: 1000,
      minIv30: 0.12,
      maxIv30: 1.00
    }
  },
  {
    id: 'pre-er-calendar',
    name: 'Pre-ER Earnings Calendar (Forward Vol)',
    shortName: 'Pre-ER Calendar',
    badge: 'ER Forward Vol',
    summary: 'Ex-Bio/MedTech zero-dividend $7–$300 stocks (penny-quoted if <$20, ≥1,000 avg opt vol, leg OI ≥ 200) selling the pre-ER monthly and buying the post-ER monthly when forward variance (2d ER + base) is cheap (<0.90× history): M1/M2 with ER 1–10d after M1 (Cal <33% PF 11.9 gold) and M2/M3 Double Cheap (Cal <16%, Base ≤1.00× PF 9.9 gold). Trade unhedged.',
    filters: {
      minPrice: 7,
      maxPrice: 300,
      minAvgOptVol: 1000,
      minIv30: 0.12,
      maxIv30: 1.00,
      minDaysToEr: 15,
      maxDaysToEr: 95
    }
  },
  {
    id: 'vol-spike-calendar',
    name: 'Vol-Spike Backwardation Calendar (Hi-Vol)',
    shortName: 'Vol-Spike Calendar',
    badge: 'Hi-Vol Calendar',
    summary: 'High-Vol regime engine: Ex-Bio/MedTech zero-dividend $7–$300 stocks (penny-quoted if <$20, ≥1,000 avg opt vol, leg OI ≥ 200, >25d to ER, >5d post-ER) hit by an acute 3-day vol spike (ΔIV30 ≥ +8 pts, IV30 ≥ 1.30× 1Y med) and deep backwardation (IV30/IV90 ≥ 1.20). Buy M1/M2 ATM Call Calendar (2% / $25k max, unhedged, +35% TP or 7 trading days; 6.14 PF standalone / 18.0 PF in Core-5).',
    filters: {
      minPrice: 7,
      maxPrice: 300,
      minAvgOptVol: 1000,
      minIv30: 0.15,
      maxIv30: 1.50,
      minDaysToEr: 25
    }
  },
  {
    id: 'macro-panic-put-credit',
    name: 'Macro-Panic Put Credit Spread (Hi-Vol)',
    shortName: 'Macro-Panic Put',
    badge: 'Hi-Vol Credit',
    summary: 'Macro High-Vol engine (ONLY active when SPY IV30 ≥ 18%): Ex-Bio/MedTech $7–$300 stocks (penny-quoted if <$20, ≥1,000 avg opt vol, >25d to ER) washed out −10%+ in 10d with IV% ≥ 75% and backwardation (IV30/IV90 ≥ 1.05). Sell 21-DTE 30Δ/15Δ Put Credit Spread (defined risk, ¼ size: 0.5% / $10k max risk, lower priority than calendars, +40% TP or 10d; 3.45 PF, 88.5% Win).',
    filters: {
      minPrice: 7,
      maxPrice: 300,
      minAvgOptVol: 1000,
      minIv30: 0.20,
      maxIv30: 1.50,
      minDaysToEr: 25
    }
  }
];

export const STRATEGY_MAP = new Map(STRATEGY_DEFS.map(s => [s.id, s]));

/**
 * Classify today's volatility wake-up on a Deep Contango candidate (Strategy #1).
 * 3Y backtest (562 stocks, n=1,714, static -20d hedge, 20d hold):
 * - Baseline Deep Contango (<=0.88): 5.85 PF, 63.5% Win, +20.7% Med
 * - Regular Deep (0.80–0.88) + Active Today (|1d| >= 1.25σ): 10.29 PF, 70.9% Win, +24.6% Med
 * - Extreme Contango (<=0.80): 18.53 PF, 81.5% Win, +52.4% Med
 * - Extreme Contango + Active Today (|1d| >= 1.25σ): 26.89 PF (58.63 PF on >=1.25x intraday), 84.0% Win, +66.1% Med
 */
export function classifyDeepContangoVolToday({
  price,
  prevClose,
  iv30,
  dayHigh = null,
  dayLow = null,
  extremeContango = false
} = {}) {
  const validPx = Number.isFinite(price) && price > 0;
  const validPrev = Number.isFinite(prevClose) && prevClose > 0;
  const validIv = Number.isFinite(iv30) && iv30 > 0;
  const dailySigma = validIv ? iv30 / Math.sqrt(252) : NaN;
  const ret1d = (validPx && validPrev) ? (price / prevClose - 1) : NaN;
  const todaySigmaSigned = (Number.isFinite(ret1d) && Number.isFinite(dailySigma) && dailySigma > 0)
    ? ret1d / dailySigma
    : NaN;
  const todaySigma = Number.isFinite(todaySigmaSigned) ? Math.abs(todaySigmaSigned) : NaN;

  let todayParkRatio = NaN;
  if (Number.isFinite(dayHigh) && Number.isFinite(dayLow) && dayHigh >= dayLow && dayLow > 0 && validIv) {
    const park1d = (Math.log(dayHigh / dayLow) / (2 * Math.sqrt(Math.LN2))) * Math.sqrt(252);
    todayParkRatio = park1d / iv30;
  }

  const hotIntraday = Number.isFinite(todayParkRatio) && todayParkRatio >= 1.40;
  const bigMoveToday = Number.isFinite(todaySigma) && todaySigma >= 1.10;
  const strongMoveToday = Number.isFinite(todaySigma) && todaySigma >= 1.25;
  const activeToday = bigMoveToday || hotIntraday;

  let dcTag = 'DEEP';
  let pfNum = 5.0;
  let pfLabel = 'PF 5.0';
  if (extremeContango && activeToday) {
    dcTag = 'EXT + ACTIVE';
    if (Number.isFinite(todayParkRatio) && todayParkRatio >= 1.25) {
      pfNum = 58.6;
      pfLabel = 'PF 58.6';
    } else if (strongMoveToday || hotIntraday) {
      pfNum = 26.9;
      pfLabel = 'PF 26.9';
    } else {
      pfNum = 18.0;
      pfLabel = 'PF 18.0';
    }
  } else if (extremeContango) {
    dcTag = 'EXTREME';
    pfNum = 18.5;
    pfLabel = 'PF 18.5';
  } else if (activeToday) {
    dcTag = 'ACTIVE TODAY';
    if (strongMoveToday || hotIntraday) {
      pfNum = 10.3;
      pfLabel = 'PF 10.3';
    } else {
      pfNum = 9.0;
      pfLabel = 'PF 9.0';
    }
  }

  return {
    ret1dPct: Number.isFinite(ret1d) ? Number((ret1d * 100).toFixed(2)) : null,
    todaySigma: Number.isFinite(todaySigma) ? Number(todaySigma.toFixed(2)) : null,
    todaySigmaSigned: Number.isFinite(todaySigmaSigned) ? Number(todaySigmaSigned.toFixed(2)) : null,
    todayParkRatio: Number.isFinite(todayParkRatio) ? Number(todayParkRatio.toFixed(2)) : null,
    activeToday,
    dcTag,
    pfNum,
    pfLabel
  };
}

/**
 * Calibrated Deep Contango — Hedged 25d Call score (core max 12 pts, +2/+3 bonus for Active Today vol wake-up).
 * Backtest factor attribution showed IV30/IV90 contango is the #1 driver
 * (Extreme <= 0.80: 18.53 PF; Deep 0.80–0.88: 5.00 PF), and a >= 1.25σ move or >= 1.40x intraday vol today
 * roughly doubles PF across both tiers (10.29 PF in Deep, 26.89–58.63 PF in Extreme).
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
  termLift,
  activeToday = false,
  todaySigma = null,
  todayParkRatio = null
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
  // 5. Today vol wake-up bonus (+2 for >=1.25σ or >=1.40x intraday, +3 for >=1.75σ/x)
  if (activeToday) {
    const veryHot = (Number.isFinite(todaySigma) && todaySigma >= 1.75)
      || (Number.isFinite(todayParkRatio) && todayParkRatio >= 1.75);
    score += veryHot ? 3 : 2;
  }
  return score;
}

function medianVal(arr) {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Detect recent pre-announcement / buyout / IV-collapse signature over the last `lookbackDays` trading days.
 * Triggers on: (1) single-day |return| >= 10% AND IV30 drop <= -15%, OR (2) single-day IV30 drop <= -25%.
 */
export function detectPreAnnouncement(history, lookbackDays = 10) {
  if (!Array.isArray(history) || history.length < 2) return null;
  const start = Math.max(1, history.length - lookbackDays);
  for (let t = start; t < history.length; t++) {
    const prev = history[t - 1];
    const cur = history[t];
    if (!prev || !cur || prev.close <= 0 || prev.iv30 <= 0) continue;
    const pxChg = Math.abs(cur.close / prev.close - 1);
    const ivChg = cur.iv30 / prev.iv30 - 1;
    if (pxChg >= 0.10 && ivChg <= -0.15) {
      return { date: cur.date, pxChg, ivChg, reason: 'gap+volCrush' };
    }
    if (ivChg <= -0.25) {
      return { date: cur.date, pxChg, ivChg, reason: 'ivCollapse' };
    }
  }
  return null;
}

/**
 * Decompose last 4-8 completed earnings quarters into 2-day implied earnings variance
 * (t-1 vs t+2 variance subtraction) and post-ER base vol.
 */
export function decomposeHistoricalEarnings(history, earningsDates) {
  if (!Array.isArray(history) || history.length < 40 || !Array.isArray(earningsDates) || !earningsDates.length) {
    return null;
  }
  const n = history.length;
  const minDate = history[5].date;
  const maxDate = history[n - 3].date;
  const sortedEr = [...new Set(earningsDates)]
    .filter(d => typeof d === 'string' && d >= minDate && d <= maxDate)
    .sort();

  const records = [];
  let p = 0;
  for (const erDate of sortedEr) {
    while (p < n && history[p].date < erDate) p++;
    const preIdx = p - 1;
    const postIdx = Math.min(n - 1, p + 1);
    if (preIdx < 1 || postIdx <= preIdx || postIdx >= n) continue;
    const calGap = (Date.parse(erDate) - Date.parse(history[preIdx].date)) / 86400000;
    if (!Number.isFinite(calGap) || calGap > 5 || calGap < 0) continue;

    const ivPre = history[preIdx].iv30;
    const ivPost = history[postIdx].iv30;
    const varEvent = Math.max(0, (ivPre * ivPre - ivPost * ivPost) * (30 / 365));
    const realMove = Math.abs(history[postIdx].close / history[preIdx].close - 1);
    if (varEvent > 0.0001 && Number.isFinite(ivPost) && ivPost > 0) {
      records.push({ erDate, varEvent, ivPost, realMove });
    }
  }

  const recent = records.slice(-8);
  if (recent.length < 4) return null;

  const estVarEvent = medianVal(recent.map(r => r.varEvent));
  const histBaseVol = medianVal(recent.map(r => r.ivPost));
  const medRealErMovePct = medianVal(recent.map(r => r.realMove)) * 100;
  const histErMovePct = 0.79788456 * Math.sqrt(estVarEvent) * 100;
  const realizedVsImplied = histErMovePct > 0 ? medRealErMovePct / histErMovePct : NaN;

  return {
    quartersUsed: recent.length,
    estVarEvent,
    histErMovePct,
    histBaseVol,
    medRealErMovePct,
    realizedVsImplied
  };
}

/**
 * Pre-ER Free-Gamma Straddle v2 qualifying gate (holiday-adjusted IV, EOD Δ-hedge + +25% TP, net -3% slip):
 * - Base Carry/Base core:
 *     E40 (30-55d): Carry <= 1.15 OR (Carry <= 1.20 && Base/Hist <= 1.00)
 *     E20 (14-29d): Carry <= 1.00 OR (Carry <= 1.15 && Base/Hist <= 1.00) OR (Carry <= 1.40 && Base/Hist <= 0.90)
 * - v2 Quality Overlay (pushes every bracket >71% Win, >=10.7 PF, <=-1.6% Max DD):
 *     Pullback Free-Gamma (Carry <= 1.05 && Below 50-DMA) OR
 *     (BaseVol <= 50% AND (Carry <= 1.05 OR Below 50-DMA OR 1Y IV% <= 30%))
 */
export function isPreErQualifying({ daysToEr, carryRatio, baseRatio, baseVol = null, above50 = null, ivPct1y = null } = {}) {
  if (!Number.isFinite(daysToEr) || !Number.isFinite(carryRatio)) return false;
  if (daysToEr < 14 || daysToEr > 55) return false;
  let coreOk = false;
  if (daysToEr >= 30) {
    coreOk = carryRatio <= 1.15 || (carryRatio <= 1.20 && Number.isFinite(baseRatio) && baseRatio <= 1.00);
  } else {
    coreOk = carryRatio <= 1.00 ||
      (carryRatio <= 1.15 && Number.isFinite(baseRatio) && baseRatio <= 1.00) ||
      (carryRatio <= 1.40 && Number.isFinite(baseRatio) && baseRatio <= 0.90);
  }
  if (!coreOk) return false;

  // Apply v2 overlay whenever baseVol / trend / IV rank context is provided
  if (Number.isFinite(baseVol) || above50 !== null || Number.isFinite(ivPct1y)) {
    const isPullback = above50 === false;
    const isLowIv = Number.isFinite(ivPct1y) && ivPct1y <= 0.30;
    if (carryRatio <= 1.05 && isPullback) return true;
    if (Number.isFinite(baseVol) && baseVol > 0.50) return false;
    return carryRatio <= 1.05 || isPullback || isLowIv;
  }
  return true;
}

/**
 * Classify a qualifying Pre-ER Free-Gamma Straddle v2 setup into its exact backtested PF tier.
 */
export function classifyPreErTier({ daysToEr, carryRatio, baseRatio, baseVol = null, above50 = null, ivPct1y = null } = {}) {
  if (!isPreErQualifying({ daysToEr, carryRatio, baseRatio, baseVol, above50, ivPct1y })) return null;
  const isPullback = above50 === false;
  const isCalm = Number.isFinite(baseVol) && baseVol <= 0.45;
  if (carryRatio <= 1.00 && isPullback) {
    return { tier: 'Pullback Free-Gamma', pfNum: 31.2, pfLabel: 'PF 31.2 (Pullback)', winRatePct: 87.8, medRoiLabel: '+29.4% Med', sampleN: 41, maxDdLabel: '−0.6% DD', elite: true };
  }
  if (carryRatio <= 1.00 && isCalm) {
    return { tier: 'Calm Free-Gamma', pfNum: 18.0, pfLabel: 'PF 18.0 (Calm)', winRatePct: 77.9, medRoiLabel: '+26.4% Med', sampleN: 68, maxDdLabel: '−0.6% DD', elite: true };
  }
  if (carryRatio <= 1.05 && isPullback) {
    return { tier: 'Pullback Low-Carry', pfNum: 16.3, pfLabel: 'PF 16.3 (Pullback)', winRatePct: 79.4, medRoiLabel: '+26.0% Med', sampleN: 68, maxDdLabel: '−1.0% DD', elite: true };
  }
  if (carryRatio <= 1.05 && isCalm) {
    return { tier: 'Calm Low-Carry', pfNum: 13.9, pfLabel: 'PF 13.9 (Calm)', winRatePct: 73.4, medRoiLabel: '+22.1% Med', sampleN: 109, maxDdLabel: '−0.8% DD', elite: true };
  }
  return { tier: 'Core v2 Free-Gamma', pfNum: 10.9, pfLabel: 'PF 10.9 (Core v2)', winRatePct: 71.5, medRoiLabel: '+10.4% Med', sampleN: 144, maxDdLabel: '−1.6% DD', elite: false };
}

/**
 * Elite v2 highlight tier (PF 13.9–31.2, 73.4%–87.8% Win, −0.6% to −1.0% DD):
 * - Pullback (Below 50-DMA) or Calm BaseVol (<=45%) with Carry <= 1.05
 */
export function isPreErElitePf5({ daysToEr, carryRatio, baseRatio, baseVol = null, above50 = null } = {}) {
  if (!Number.isFinite(daysToEr) || !Number.isFinite(carryRatio)) return false;
  if (carryRatio <= 1.05 && (above50 === false || (Number.isFinite(baseVol) && baseVol <= 0.45))) return true;
  if (carryRatio <= 1.00 && (!Number.isFinite(baseVol) || baseVol <= 0.50)) return true;
  return false;
}

/**
 * Pre-ER Free-Gamma Straddle v2 score (max 12 pts).
 */
export function scorePreErStraddle({ daysToEr, carryRatio, baseRatio, baseVol = null, above50 = null, realizedVsImplied, spreadPct } = {}) {
  let score = 0;
  // 1. CarryRatio depth (up to +4)
  if (Number.isFinite(carryRatio)) {
    if (carryRatio <= 0.95) score += 4;
    else if (carryRatio <= 1.00) score += 3;
    else if (carryRatio <= 1.05) score += 2;
    else if (carryRatio <= 1.15) score += 1;
  }
  // 2. Pullback (Below 50-DMA) & Calm BaseVol <= 45% / BaseRatio compression (up to +4)
  let regimePts = 0;
  if (above50 === false) regimePts += 2;
  if (Number.isFinite(baseVol) && baseVol <= 0.45) regimePts += 2;
  else if (Number.isFinite(baseRatio) && baseRatio <= 0.90) regimePts += 2;
  else if (Number.isFinite(baseRatio) && baseRatio <= 1.00) regimePts += 1;
  score += Math.min(4, regimePts);
  // 3. Lead-time window (up to +2)
  if (Number.isFinite(daysToEr)) {
    if (daysToEr >= 30 && daysToEr <= 55) score += 2;
    else if (daysToEr >= 18 && daysToEr < 30) score += 1;
  }
  // 4. Realized ER move confirmation (+1)
  if (Number.isFinite(realizedVsImplied) && realizedVsImplied >= 0.75) score += 1;
  // 5. Tight live straddle spread (+1)
  if (Number.isFinite(spreadPct) && spreadPct <= 3.5) score += 1;
  return score;
}

/**
 * Compute 20-day trimmed Parkinson intraday High-Low volatility AND 10-day acceleration ratio:
 * - Deduplicates UW /ohlc/1d multi-session bars by picking the max-volume row per date
 * - TrimPark20: last 20 completed trading days, drops 2 largest daily variances, averages remaining 18
 * - Park10: last 10 completed trading days; volAccel = (Park10 / TrimPark20) >= 1.00 (81.1% Win, 7.7-8.2 PF)
 */
export function computeParkinsonStats(rawOhlcRows, { excludeDate = '' } = {}) {
  if (!Array.isArray(rawOhlcRows) || rawOhlcRows.length < 20) return null;
  const bestByDate = new Map();
  for (const r of rawOhlcRows) {
    const d = Array.isArray(r) ? String(r[0] || '').slice(0, 10) : String(r?.date || r?.start_time || '').slice(0, 10);
    if (!d || (excludeDate && d >= excludeDate)) continue;
    const h = Number(Array.isArray(r) ? r[2] : r?.high);
    const l = Number(Array.isArray(r) ? r[3] : r?.low);
    const v = Number(Array.isArray(r) ? r[5] : r?.volume) || 0;
    if (!(h > 0) || !(l > 0) || h < l || h / l >= 2.5) continue;
    const prev = bestByDate.get(d);
    if (!prev || v > prev.v) bestByDate.set(d, { d, h, l, v });
  }
  const daily = [...bestByDate.values()].sort((a, b) => a.d.localeCompare(b.d));
  if (daily.length < 20) return null;
  const last20 = daily.slice(-20);
  const FOUR_LN2 = 4 * Math.LN2;
  const dailyVars = last20.map(bar => {
    const lnHL = Math.log(bar.h / bar.l);
    return (lnHL * lnHL / FOUR_LN2) * 252;
  });
  const sorted20 = [...dailyVars].sort((a, b) => a - b);
  const trimPark20 = Math.sqrt(mean(sorted20.slice(0, 18)));
  const park10 = Math.sqrt(mean(dailyVars.slice(-10)));
  const park5 = Math.sqrt(mean(dailyVars.slice(-5)));
  const park10Ratio = trimPark20 > 0 ? park10 / trimPark20 : NaN;
  const park5Ratio = trimPark20 > 0 ? park5 / trimPark20 : NaN;
  const volAccel10 = Number.isFinite(park10Ratio) && park10Ratio >= 1.00;
  const volAccel5 = Number.isFinite(park5Ratio) && park5Ratio >= 1.05;
  return {
    trimPark20,
    park10,
    park5,
    park10Ratio,
    park5Ratio,
    volAccel10,
    volAccel5,
    volAccel: volAccel10 || volAccel5
  };
}

/**
 * Compute 20-day trimmed Parkinson intraday High-Low annualized volatility (numeric shorthand).
 */
export function computeTrimmedParkinson20(rawOhlcRows, { excludeDate = '' } = {}) {
  const stats = computeParkinsonStats(rawOhlcRows, { excludeDate });
  return stats ? stats.trimPark20 : NaN;
}

/**
 * Intraday Vol / IV30 Dislocation v2 qualifying gate (holiday-adjusted, 30-DTE straddle, +25% TP / 15d hold):
 * - Sweet-spot ratio: TrimPark20 / IV30 in [0.85, 1.15) (avoids post-blowoff >=1.15x mean-reversion trap)
 * - Strict AND cheap-vol gate: 1Y IV30% <= 20% AND (IV30/IV90 <= 0.85 OR (IV30/IV90 <= 0.88 && IV30 <= 50%))
 * Backtest (net -3% slip): 10.7–10.8 PF, 77.6–80.0% Win, +22.5–22.8% Med ROI, -1.0% Max DD (n=49–50).
 */
export function isIntradayVolQualifying({ parkIvRatio, termRatio, ivPct1y, iv30 = null } = {}) {
  if (!Number.isFinite(parkIvRatio) || parkIvRatio < 0.85 || parkIvRatio >= 1.15) return false;
  if (!Number.isFinite(ivPct1y) || ivPct1y > 0.20) return false;
  if (!Number.isFinite(termRatio)) return false;
  if (termRatio <= 0.85) return true;
  if (termRatio <= 0.88 && (!Number.isFinite(iv30) || iv30 <= 0.50)) return true;
  return false;
}

/**
 * Elite PF 11+ highlight tier (Intraday Vol v2):
 * - TrimPark20 / IV30 >= 0.90 (< 1.15) && IV30/IV90 <= 0.85 && 1Y IV30% <= 20% -> 11.82 PF, 79.4% Win, -0.6% DD (n=34)
 * - Pullback/Below-50DMA super-tier: !above50 && Park/IV >= 0.85 && Term <= 0.88 && IV% <= 20% -> 60.8 PF, 87.5% Win, -0.2% DD (n=16)
 */
export function isIntradayVolElitePf10({ parkIvRatio, termRatio, ivPct1y = 0.20, above50 = true } = {}) {
  if (!Number.isFinite(parkIvRatio) || parkIvRatio < 0.85 || parkIvRatio >= 1.15) return false;
  if (!Number.isFinite(termRatio) || !Number.isFinite(ivPct1y) || ivPct1y > 0.20) return false;
  if (parkIvRatio >= 0.90 && termRatio <= 0.85) return true;
  if (above50 === false && termRatio <= 0.88) return true;
  return false;
}

/**
 * Intraday Vol / IV30 Dislocation v2 score (core max 12 pts + +1 VOL ACCEL bonus = 13 pts max).
 */
export function scoreIntradayVol({ parkIvRatio, termRatio, ivPct1y, iv30 = null, above50 = true, spreadPct, volAccel = false, volAccel5 = false, volAccel10 = false } = {}) {
  let score = 0;
  // 1. Trimmed Parkinson / IV30 sweet-spot dislocation (up to +4)
  if (Number.isFinite(parkIvRatio) && parkIvRatio < 1.15) {
    if (parkIvRatio >= 0.95) score += 4;
    else if (parkIvRatio >= 0.90) score += 3;
    else if (parkIvRatio >= 0.85) score += 2;
  }
  // 2. Term structure contango depth (up to +4)
  if (Number.isFinite(termRatio)) {
    if (termRatio <= 0.82) score += 4;
    else if (termRatio <= 0.85) score += 3;
    else if (termRatio <= 0.88) score += 2;
  }
  // 3. 1Y IV30 percentile compression (up to +2)
  if (Number.isFinite(ivPct1y)) {
    if (ivPct1y <= 0.15) score += 2;
    else if (ivPct1y <= 0.20) score += 1;
  }
  // 4. Regime bonus: Below 50-DMA pullback or moderate IV30 <= 50% (up to +1)
  if (above50 === false || (Number.isFinite(iv30) && iv30 <= 0.50)) score += 1;
  // 5. Tight live ATM straddle spread (up to +1)
  if (Number.isFinite(spreadPct) && spreadPct <= 4.0) score += 1;
  // 6. Accelerating 5d (>=1.05x) and/or 10d (>=1.00x) intraday vol bonus (+1 single, +2 both)
  if (volAccel5 && volAccel10) score += 2;
  else if (volAccel || volAccel5 || volAccel10) score += 1;
  return score;
}

/**
 * Classify a Cheap Time Spread v2 candidate into its backtested winning tier
 * (excluding ER-in-Front traps) with exact display tag, PF, Win%, Med ROI, Max DD, and exit plan.
 */
export function classifyTimeSpread({
  pairType,
  calPctOfBack,
  erPosition,
  backVsBase = null,
  hvIvRatio = null,
  iv30 = null,
  absRet20 = null
} = {}) {
  if (!Number.isFinite(calPctOfBack) || calPctOfBack <= 0) return null;
  if (erPosition === 'erInFront') return null; // Trap on M1/M2 (0.79-0.82 PF) & event risk

  const lowBase = Number.isFinite(backVsBase) && backVsBase <= 1.00;
  const okBase = Number.isFinite(backVsBase) && backVsBase <= 1.15;
  const isQuiet = Number.isFinite(hvIvRatio) && hvIvRatio <= 0.85;
  const isCalm = Number.isFinite(iv30) && iv30 <= 0.45 && Number.isFinite(absRet20) && absRet20 <= 0.08;

  if (pairType === 'M2/M3') {
    if (calPctOfBack >= 16.0) return null;
    if (erPosition === 'erInBack') {
      if (calPctOfBack < 13.5) {
        return {
          tsType: 'm23-er-back-ultra',
          tsTag: 'M2/M3 ER-Back <13.5%',
          pfLabel: 'PF 41.9',
          pfNum: 41.9,
          winRatePct: 91.7,
          medRoiLabel: '+69.3% Med',
          maxDdLabel: '−1.9% DD',
          sampleN: 72,
          elite: true,
          exitPlan: 'Unhedged · +35% TP / 15d'
        };
      }
      return {
        tsType: 'm23-er-back',
        tsTag: 'M2/M3 ER-Back',
        pfLabel: 'PF 11.8',
        pfNum: 11.8,
        winRatePct: 86.3,
        medRoiLabel: '+31.2% Med',
        maxDdLabel: '−3.2% DD',
        sampleN: 451,
        elite: true,
        exitPlan: 'Unhedged · Exit 15d'
      };
    }
    if (erPosition === 'exEr' && okBase) {
      if (calPctOfBack < 13.5) {
        return {
          tsType: 'm23-exer-ultra',
          tsTag: 'M2/M3 Ex-ER <13.5%',
          pfLabel: 'PF 45.0+',
          pfNum: 45.0,
          winRatePct: 97.8,
          medRoiLabel: '+71.7% Med',
          maxDdLabel: '−0.1% DD',
          sampleN: 45,
          elite: true,
          exitPlan: 'Unhedged · +35% TP / 15d'
        };
      }
      if (isQuiet) {
        return {
          tsType: 'm23-exer-quiet',
          tsTag: 'M2/M3 Ex-ER Quiet',
          pfLabel: 'PF 20.7',
          pfNum: 20.7,
          winRatePct: 91.3,
          medRoiLabel: '+37.5% Med',
          maxDdLabel: '−1.1% DD',
          sampleN: 80,
          elite: true,
          exitPlan: 'Unhedged · Exit 15d'
        };
      }
      return {
        tsType: lowBase ? 'm23-exer-lowbase' : 'm23-exer-base',
        tsTag: lowBase ? 'M2/M3 Ex-ER LowBase' : 'M2/M3 Ex-ER',
        pfLabel: lowBase ? 'PF 11.7' : 'PF 11.1',
        pfNum: lowBase ? 11.7 : 11.1,
        winRatePct: lowBase ? 82.6 : 84.3,
        medRoiLabel: lowBase ? '+33.8% Med' : '+31.6% Med',
        maxDdLabel: '−1.7% DD',
        sampleN: lowBase ? 121 : 254,
        elite: true,
        exitPlan: 'Unhedged · Exit 15d'
      };
    }
    return null;
  }

  if (pairType === 'M1/M2') {
    if (calPctOfBack >= 33.0) return null;
    if (erPosition === 'erInBack') {
      if (calPctOfBack < 28.0 && isQuiet) {
        return {
          tsType: 'm12-er-back-ultra-quiet',
          tsTag: 'M1/M2 ER-Back <28% Quiet',
          pfLabel: 'PF 16.4',
          pfNum: 16.4,
          winRatePct: 87.0,
          medRoiLabel: '+52.0% Med',
          maxDdLabel: '−0.9% DD',
          sampleN: 23,
          elite: true,
          exitPlan: 'Unhedged · +35% TP / 5–7d pre-M1'
        };
      }
      if (calPctOfBack < 28.0) {
        return {
          tsType: 'm12-er-back-ultra',
          tsTag: 'M1/M2 ER-Back <28%',
          pfLabel: 'PF 8.4',
          pfNum: 8.4,
          winRatePct: 78.8,
          medRoiLabel: '+52.0% Med',
          maxDdLabel: '−1.8% DD',
          sampleN: 33,
          elite: true,
          exitPlan: 'Unhedged · +35% TP / 5–7d pre-M1'
        };
      }
      if (isCalm) {
        return {
          tsType: 'm12-er-back-calm',
          tsTag: 'M1/M2 ER-Back Calm',
          pfLabel: 'PF 6.0',
          pfNum: 6.0,
          winRatePct: 78.8,
          medRoiLabel: '+39.3% Med',
          maxDdLabel: '−2.5% DD',
          sampleN: 326,
          elite: true,
          exitPlan: 'Unhedged · +35% TP / 5–7d pre-M1'
        };
      }
      return {
        tsType: 'm12-er-back',
        tsTag: 'M1/M2 ER-Back',
        pfLabel: 'PF 4.9',
        pfNum: 4.9,
        winRatePct: 74.9,
        medRoiLabel: '+33.1% Med',
        maxDdLabel: '−3.6% DD',
        sampleN: 1339,
        elite: false,
        exitPlan: 'Unhedged · Exit 5–7d pre-M1'
      };
    }
    if (erPosition === 'exEr' && okBase) {
      if (calPctOfBack < 28.0) {
        return {
          tsType: 'm12-exer-ultra',
          tsTag: 'M1/M2 Ex-ER <28%',
          pfLabel: 'PF 10.9',
          pfNum: 10.9,
          winRatePct: 87.5,
          medRoiLabel: '+62.6% Med',
          maxDdLabel: '−1.2% DD',
          sampleN: 16,
          elite: true,
          exitPlan: 'Unhedged · +35% TP / 5–7d pre-M1'
        };
      }
      return {
        tsType: lowBase ? 'm12-exer-lowbase' : 'm12-exer-base',
        tsTag: lowBase ? 'M1/M2 Ex-ER LowBase' : 'M1/M2 Ex-ER',
        pfLabel: 'PF 3.9',
        pfNum: 3.9,
        winRatePct: 76.6,
        medRoiLabel: '+32.3% Med',
        maxDdLabel: '−4.9% DD',
        sampleN: 128,
        elite: false,
        exitPlan: 'Unhedged · Exit 5–7d pre-M1'
      };
    }
    return null;
  }

  return null;
}

/**
 * Cheap Time Spread score (max 12 pts).
 */
export function scoreTimeSpread({ pairType, calPctOfBack, pfNum, backVsBase, maxLegSpreadPct } = {}) {
  let score = 0;
  // 1. Cheapness relative to back-month leg (up to +4)
  if (pairType === 'M2/M3') {
    if (calPctOfBack < 13.5) score += 4;
    else if (calPctOfBack <= 14.5) score += 3;
    else if (calPctOfBack <= 15.2) score += 2;
    else score += 1;
  } else {
    if (calPctOfBack < 28.0) score += 4;
    else if (calPctOfBack <= 30.0) score += 3;
    else if (calPctOfBack <= 31.5) score += 2;
    else score += 1;
  }
  // 2. Backtested PF tier (up to +3)
  if (pfNum >= 10) score += 3;
  else if (pfNum >= 6.0) score += 2;
  else if (pfNum >= 3.5) score += 1;
  // 3. Back-leg vs 1Y Base Vol (up to +3)
  if (Number.isFinite(backVsBase)) {
    if (backVsBase <= 0.95) score += 3;
    else if (backVsBase <= 1.05) score += 2;
    else if (backVsBase <= 1.15) score += 1;
  }
  // 4. Tight leg NBBO spreads (up to +2)
  if (Number.isFinite(maxLegSpreadPct)) {
    if (maxLegSpreadPct <= 10.0) score += 2;
    else if (maxLegSpreadPct <= 18.0) score += 1;
  }
  return score;
}

/**
 * Strategy #6: Pre-ER Earnings Calendar (Forward Vol) classification.
 * Backtest across 495 stocks (3Y, causal ER decomposition, ex pre-announcements, unhedged, -5% slip):
 *  - M1/M2 ER 1-10d after M1 + FwdVol < 0.90x + Cal < 33%    -> n=201, 86.6% win, +50.9% med, 11.87 PF, -1.69% DD (GOLD)
 *  - M2/M3 ER in M3 + FwdVol < 0.90x + Base <= 1.00x + <16%  -> n=24,  79.2% win, +53.2% med,  9.88 PF, -1.88% DD (GOLD)
 *  - M1/M2 ER 1-10d after M1 + FwdVol < 0.90x + Cal 33-42%   -> n=943, 76.8% win, +28.4% med,  3.98 PF, -6.89% DD
 *  - M1/M2 ER > 10d after M1 drops sharply (ER 21-35d = 0.53 PF loser) -> excluded!
 */
export function classifyPreErCalendar({ pairType, calPctOfBack, erPosition, erAfterFront, fwdVolRatio, baseVolRatio } = {}) {
  if (erPosition !== 'erInBack') return null;
  if (!Number.isFinite(calPctOfBack) || calPctOfBack <= 0) return null;
  if (!Number.isFinite(fwdVolRatio) || fwdVolRatio >= 0.90) return null;

  if (pairType === 'M1/M2') {
    if (!Number.isFinite(erAfterFront) || erAfterFront < 1 || erAfterFront > 10) return null;
    if (calPctOfBack < 33.0) {
      return {
        calType: 'm12-er10-cheap',
        calTag: 'M1/M2 ER 1-10d',
        pfLabel: 'PF 11.9',
        pfNum: 11.9,
        elite: true,
        exitPlan: 'Unhedged · Exit 5-7d pre-M1'
      };
    }
    if (calPctOfBack < 42.0) {
      return {
        calType: 'm12-er10-mid',
        calTag: 'M1/M2 ER 1-10d MidCal',
        pfLabel: 'PF 4.0',
        pfNum: 4.0,
        elite: false,
        exitPlan: 'Unhedged · Exit 5-7d pre-M1'
      };
    }
    return null;
  }

  if (pairType === 'M2/M3') {
    if (calPctOfBack < 16.0 && Number.isFinite(baseVolRatio) && baseVolRatio <= 1.00) {
      return {
        calType: 'm23-er-doublecheap',
        calTag: 'M2/M3 DoubleCheap',
        pfLabel: 'PF 9.9',
        pfNum: 9.9,
        elite: true,
        exitPlan: 'Unhedged · Exit 15d pre-ER'
      };
    }
    return null;
  }

  return null;
}

/**
 * Pre-ER Earnings Calendar score (max 12 pts).
 */
export function scorePreErCalendar({ pairType, calPctOfBack, pfNum, fwdVolRatio, baseVolRatio, maxLegSpreadPct } = {}) {
  let score = 0;
  // 1. Forward Vol cheapness vs historical ER+base (up to +4)
  if (Number.isFinite(fwdVolRatio)) {
    if (fwdVolRatio <= 0.72) score += 4;
    else if (fwdVolRatio <= 0.80) score += 3;
    else if (fwdVolRatio <= 0.86) score += 2;
    else score += 1;
  }
  // 2. Backtested PF tier (up to +3)
  if (pfNum >= 9.5) score += 3;
  else if (pfNum >= 4.0) score += 2;
  else score += 1;
  // 3. Calendar cheapness & front-leg carry (up to +3)
  if (pairType === 'M2/M3') {
    if (calPctOfBack <= 12.5) score += 3;
    else if (calPctOfBack <= 14.5) score += 2;
    else score += 1;
  } else {
    if (calPctOfBack < 33.0) score += 2;
    else if (calPctOfBack < 38.0) score += 1;
    // On M1/M2 ER 1-10d, selling elevated front vol (Base > 1.00x) boosted PF to 6.53!
    if (Number.isFinite(baseVolRatio) && baseVolRatio >= 1.00) score += 1;
  }
  // 4. Tight leg NBBO spreads (up to +2)
  if (Number.isFinite(maxLegSpreadPct)) {
    if (maxLegSpreadPct <= 10.0) score += 2;
    else if (maxLegSpreadPct <= 18.0) score += 1;
  }
  return score;
}

/**
 * Cross-strategy Unified Trade Rank (0–100) using a 40 / 25 / 20 / 15 weighting:
 * - Profit Factor: 40 pts (log-scaled up to PF 25+)
 * - Timing & Capital Velocity: 25 pts (15 pts hold speed + 10 pts active trigger/wake-up)
 * - Win Rate & Consistency: 20 pts (40% -> 0 pts, 85%+ -> 20 pts)
 * - Downside & Live Execution: 15 pts (10 pts hedge/DD profile - 3 BIO penalty + 5 pts live NBBO spread)
 * Plus ±4 pts within-tier live quality tie-breaker, clamped to [0, 100].
 */
export function computeUnifiedRank(strategyId, row = {}) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : NaN);

  let pf = 2.0;
  let pfLabel = 'PF 2.0';
  let winRatePct = 50.0;
  let medRoiLabel = '+15%';
  let sampleN = null;
  let maxDdLabel = '−6.0%';
  let avgLossLabel = '−30% Avg Loser';
  let exitRule = 'Exit ~20d';
  let sizingLabel = 'Full size';
  let holdPts = 8;
  let holdDaysLabel = '20–25d';
  let triggerPts = 3;
  let timingLabel = 'Coiled baseline';
  let downsideBase = 7;
  let downsideLabel = 'Defined risk';
  let spreadPct = num(row.c25SpreadPct);
  let spreadType = 'call';
  let isBioPenalty = false;
  let qualityAdj = 0;

  if (strategyId === 'deep-contango-25d') {
    const ext = Boolean(row.extremeContango) || (num(row.termRatio) <= 0.80);
    const act = Boolean(row.activeToday);
    const sig = num(row.todaySigma);
    const park = num(row.todayParkRatio);
    const strong = (Number.isFinite(sig) && sig >= 1.25) || (Number.isFinite(park) && park >= 1.40);
    const hotIntraday = Number.isFinite(park) && park >= 1.25;
    pf = num(row.pfNum);
    if (!Number.isFinite(pf)) {
      if (ext && act) pf = hotIntraday ? 58.6 : (strong ? 26.9 : 18.0);
      else if (ext) pf = 18.5;
      else if (act) pf = strong ? 10.3 : 9.0;
      else pf = 5.0;
    }
    pfLabel = row.pfLabel || `PF ${pf.toFixed(1)}`;
    if (ext && act) {
      winRatePct = hotIntraday ? 87.5 : (strong ? 84.0 : 83.6);
      medRoiLabel = hotIntraday ? '+76.8% Med' : (strong ? '+66.1% Med' : '+51.7% Med');
      sampleN = hotIntraday ? 16 : (strong ? 25 : 67);
      maxDdLabel = hotIntraday ? '−3.5% DD' : '−4.5% DD';
      avgLossLabel = '−38% Avg Loser';
    } else if (ext) {
      winRatePct = 81.5;
      medRoiLabel = '+52.4% Med';
      sampleN = 254;
      maxDdLabel = '−5.5% DD';
      avgLossLabel = '−38% Avg Loser';
    } else if (act) {
      winRatePct = strong ? 70.9 : 68.1;
      medRoiLabel = strong ? '+24.6% Med' : '+22.6% Med';
      sampleN = strong ? 278 : 361;
      maxDdLabel = strong ? '−6.5% DD' : '−7.0% DD';
      avgLossLabel = '−41% Avg Loser';
    } else {
      winRatePct = 60.4;
      medRoiLabel = '+15.5% Med';
      sampleN = 1460;
      maxDdLabel = '−7.9% DD';
      avgLossLabel = '−41% Avg Loser';
    }

    holdPts = 12;
    holdDaysLabel = '~25 trading days';
    exitRule = 'Static −20d · No TP/SL · Close ~5–7 DTE (ex-ER)';
    sizingLabel = 'Full size';
    if (act) {
      triggerPts = strong ? 10 : 7;
      timingLabel = strong ? '⚡ Active Today (≥1.25σ)' : '⚡ Active Today (≥1.10σ)';
    } else {
      triggerPts = 3;
      timingLabel = 'Coiled (quiet today)';
    }
    downsideBase = 8;
    downsideLabel = `Static ${row.recHedge || '-20d'} hedge`;
    spreadType = 'call';
    const skew = num(row.callSkewPts);
    if (Number.isFinite(skew)) {
      if (skew <= -2.5) qualityAdj += 3;
      else if (skew <= -1.0) qualityAdj += 1;
      else if (skew > 0) qualityAdj -= 1;
    }
    if (Number.isFinite(num(row.ivPct1y)) && num(row.ivPct1y) <= 10) qualityAdj += 1;
  } else if (strategyId === 'pre-er-calendar') {
    pf = Number.isFinite(num(row.pfNum)) ? num(row.pfNum) : 4.0;
    pfLabel = row.pfLabel || `PF ${pf.toFixed(1)}`;
    const isM12 = row.pairType === 'M1/M2';
    if (pf >= 11) {
      winRatePct = 86.6; medRoiLabel = '+50.9% Med'; sampleN = 201; maxDdLabel = '−1.7% DD'; avgLossLabel = '−30% Avg Loser';
    } else if (pf >= 9) {
      winRatePct = 79.2; medRoiLabel = '+53.2% Med'; sampleN = 24; maxDdLabel = '−1.9% DD'; avgLossLabel = '−30% Avg Loser';
    } else {
      winRatePct = 76.8; medRoiLabel = '+28.4% Med'; sampleN = 943; maxDdLabel = '−6.9% DD'; avgLossLabel = '−30% Avg Loser';
    }
    holdPts = isM12 ? 15 : 10;
    holdDaysLabel = isM12 ? '10–18d' : '20–28d';
    exitRule = isM12 ? 'Exit 1d pre-M1 expiry' : 'Exit 15d pre-ER';
    triggerPts = isM12 ? 8 : 5;
    timingLabel = isM12 ? `ER +${row.erAfterFront ?? '?'}d after M1` : 'M2/M3 DoubleCheap';
    isBioPenalty = Boolean(row.isBiotech);
    downsideBase = 9 - (isBioPenalty ? 3 : 0);
    downsideLabel = isBioPenalty ? 'Unhedged Cal (−3 ⚠ BIO)' : 'Unhedged Calendar';
    sizingLabel = isBioPenalty ? '½ size (⚠ BIO)' : 'Full size';
    spreadPct = Number.isFinite(num(row.maxLegSpreadPct)) ? num(row.maxLegSpreadPct) : num(row.c25SpreadPct);
    spreadType = 'cal';
    const fwd = num(row.fwdVolRatio);
    if (Number.isFinite(fwd)) {
      if (fwd <= 0.72) qualityAdj += 2;
      else if (fwd <= 0.80) qualityAdj += 1;
    }
    if (Number.isFinite(num(row.minOi)) && num(row.minOi) >= 1000) qualityAdj += 1;
  } else if (strategyId === 'cheap-time-spread') {
    pf = Number.isFinite(num(row.pfNum)) ? num(row.pfNum) : 4.9;
    pfLabel = row.pfLabel || `PF ${pf.toFixed(1)}`;
    const isM12 = row.pairType === 'M1/M2';
    winRatePct = Number.isFinite(num(row.winRatePct)) ? num(row.winRatePct) : (pf >= 10 ? 84.3 : (pf >= 6 ? 78.8 : 74.9));
    medRoiLabel = row.medRoiLabel || (pf >= 20 ? '+69.3% Med' : (pf >= 10 ? '+33.8% Med' : '+33.1% Med'));
    sampleN = Number.isFinite(num(row.sampleN)) ? num(row.sampleN) : (pf >= 10 ? 121 : 326);
    maxDdLabel = row.maxDdLabel || (pf >= 10 ? '−1.7% DD' : (pf >= 6 ? '−2.5% DD' : '−3.6% DD'));
    avgLossLabel = row.avgLossLabel || (isM12 ? (pf >= 10 ? '−27% Avg Loser' : '−30% Avg Loser') : (pf >= 44 ? '−7% Avg Loser' : '−23% Avg Loser'));
    holdPts = isM12 ? 12 : 9;
    holdDaysLabel = isM12 ? '12–18d' : '15–22d';
    exitRule = row.exitPlan || (isM12 ? 'Unhedged · +35% TP / 5–7d pre-M1' : 'Unhedged · Exit 15d');
    triggerPts = pf >= 15 ? 7 : (pf >= 10 ? 5 : 4);
    timingLabel = row.tsTag || 'Cheap Calendar';
    isBioPenalty = Boolean(row.isBiotech);
    downsideBase = 9 - (isBioPenalty ? 3 : 0);
    downsideLabel = isBioPenalty ? 'Unhedged Cal (−3 ⚠ BIO)' : 'Unhedged Calendar';
    sizingLabel = isBioPenalty ? '½ size (⚠ BIO)' : 'Full size';
    spreadPct = Number.isFinite(num(row.maxLegSpreadPct)) ? num(row.maxLegSpreadPct) : num(row.c25SpreadPct);
    spreadType = 'cal';
    const bvb = num(row.backVsBase);
    if (Number.isFinite(bvb) && bvb <= 0.88) qualityAdj += 2;
    if (Number.isFinite(num(row.minOi)) && num(row.minOi) >= 1000) qualityAdj += 1;
  } else if (strategyId === 'vol-spike-calendar') {
    const cheapCal = Number.isFinite(num(row.calPctOfBack)) && num(row.calPctOfBack) < 28;
    pf = Number.isFinite(num(row.pfNum)) ? num(row.pfNum) : (cheapCal ? 26.8 : 6.1);
    pfLabel = row.pfLabel || (cheapCal ? 'PF 26.8 (Elite Spike)' : 'PF 6.1 (Hi-Vol Spike)');
    winRatePct = Number.isFinite(num(row.winRatePct)) ? num(row.winRatePct) : (cheapCal ? 87.1 : 74.0);
    medRoiLabel = row.medRoiLabel || (cheapCal ? '+28.4% Med' : '+16.0% Med');
    sampleN = Number.isFinite(num(row.sampleN)) ? num(row.sampleN) : (cheapCal ? 85 : 400);
    maxDdLabel = row.maxDdLabel || (cheapCal ? '−3.8% DD' : '−15.4% DD');
    avgLossLabel = row.avgLossLabel || '−19% Avg Loser';
    holdPts = 15;
    holdDaysLabel = '7d (+35% TP)';
    exitRule = 'Unhedged M1/M2 Cal · +35% TP or 7 trading days';
    triggerPts = cheapCal ? 9 : 8;
    timingLabel = `⚡ 3d +${Number.isFinite(num(row.dIv3Pts)) ? num(row.dIv3Pts).toFixed(0) : '8+'}v · Back ${Number.isFinite(num(row.termRatio)) ? num(row.termRatio).toFixed(2) : '≥1.20'}`;
    isBioPenalty = Boolean(row.isBiotech);
    downsideBase = 9 - (isBioPenalty ? 3 : 0);
    downsideLabel = 'Unhedged Hi-Vol Cal';
    sizingLabel = 'Full size (2% / $25k max)';
    spreadPct = Number.isFinite(num(row.maxLegSpreadPct)) ? num(row.maxLegSpreadPct) : num(row.c25SpreadPct);
    spreadType = 'cal';
    if (Number.isFinite(num(row.termRatio)) && num(row.termRatio) >= 1.25) qualityAdj += 2;
    if (Number.isFinite(num(row.minOi)) && num(row.minOi) >= 1000) qualityAdj += 1;
  } else if (strategyId === 'macro-panic-put-credit') {
    pf = Number.isFinite(num(row.pfNum)) ? num(row.pfNum) : 3.5;
    pfLabel = row.pfLabel || 'PF 3.5 (Macro Panic)';
    winRatePct = Number.isFinite(num(row.winRatePct)) ? num(row.winRatePct) : 88.5;
    medRoiLabel = row.medRoiLabel || '+18.7% Med';
    sampleN = Number.isFinite(num(row.sampleN)) ? num(row.sampleN) : 522;
    maxDdLabel = row.maxDdLabel || '−16.8% DD (¼ sz)';
    avgLossLabel = row.avgLossLabel || '−48% Avg Loser';
    holdPts = 14;
    holdDaysLabel = '6–10d (+40% TP)';
    exitRule = '21-DTE 30Δ/15Δ Put Credit · +40% TP or 10d';
    triggerPts = 6;
    timingLabel = `SPY IV≥18% · 10d ${Number.isFinite(num(row.ret10Pct)) ? num(row.ret10Pct).toFixed(0) : '≤−10'}%`;
    isBioPenalty = Boolean(row.isBiotech);
    // Keep #8 ranked below 2% calendars so 0.5% short-gamma spreads never crowd out calendars on the same ticker
    downsideBase = 5 - (isBioPenalty ? 3 : 0);
    downsideLabel = 'Defined-Risk Short Put (¼ sz)';
    sizingLabel = '¼ size (0.5% / $10k max risk)';
    spreadPct = Number.isFinite(num(row.maxLegSpreadPct)) ? num(row.maxLegSpreadPct) : num(row.c25SpreadPct);
    spreadType = 'cal';
    if (Number.isFinite(num(row.ret10Pct)) && num(row.ret10Pct) <= -15) qualityAdj += 1;
    if (Number.isFinite(num(row.termRatio)) && num(row.termRatio) >= 1.15) qualityAdj += 1;
  } else if (strategyId === 'pre-er-straddle') {
    const carry = num(row.carryRatio);
    const baseVolDec = Number.isFinite(num(row.liveBaseVolPct)) ? num(row.liveBaseVolPct) / 100 : null;
    const isPullback = row.above50 === false;
    const isCalm = Number.isFinite(baseVolDec) && baseVolDec <= 0.45;
    if (Number.isFinite(num(row.pfNum))) {
      pf = num(row.pfNum);
      pfLabel = row.pfLabel || `PF ${pf.toFixed(1)}`;
      winRatePct = Number.isFinite(num(row.winRatePct)) ? num(row.winRatePct) : 71.5;
      medRoiLabel = row.medRoiLabel || '+10.4% Med';
      sampleN = Number.isFinite(num(row.sampleN)) ? num(row.sampleN) : 144;
      maxDdLabel = row.maxDdLabel || '−1.6% DD';
      avgLossLabel = row.avgLossLabel || (pf >= 25 ? '−19% Avg Loser' : '−12% Avg Loser');
    } else if (Number.isFinite(carry) && carry <= 1.00 && isPullback) {
      pf = 31.2; pfLabel = 'PF 31.2 (Pullback)'; winRatePct = 87.8; medRoiLabel = '+29.4% Med'; sampleN = 41; maxDdLabel = '−0.6% DD'; avgLossLabel = '−19% Avg Loser';
    } else if (Number.isFinite(carry) && carry <= 1.00 && isCalm) {
      pf = 18.0; pfLabel = 'PF 18.0 (Calm)'; winRatePct = 77.9; medRoiLabel = '+26.4% Med'; sampleN = 68; maxDdLabel = '−0.6% DD'; avgLossLabel = '−13% Avg Loser';
    } else if (Number.isFinite(carry) && carry <= 1.05 && isPullback) {
      pf = 16.3; pfLabel = 'PF 16.3 (Pullback)'; winRatePct = 79.4; medRoiLabel = '+26.0% Med'; sampleN = 68; maxDdLabel = '−1.0% DD'; avgLossLabel = '−14% Avg Loser';
    } else if ((Number.isFinite(carry) && carry <= 1.05 && isCalm) || Boolean(row.elitePf5)) {
      pf = 13.9; pfLabel = 'PF 13.9 (Calm)'; winRatePct = 73.4; medRoiLabel = '+22.1% Med'; sampleN = 109; maxDdLabel = '−0.8% DD'; avgLossLabel = '−10% Avg Loser';
    } else {
      pf = 10.9; pfLabel = 'PF 10.9 (Core v2)'; winRatePct = 71.5; medRoiLabel = '+10.4% Med'; sampleN = 144; maxDdLabel = '−1.6% DD'; avgLossLabel = '−12% Avg Loser';
    }
    const dEr = num(row.daysToEr);
    const isE20 = Number.isFinite(dEr) && dEr <= 25;
    holdPts = isE20 ? 14 : 9;
    holdDaysLabel = Number.isFinite(dEr) ? `≤${Math.max(1, Math.round(dEr - 1))}d (+40–50% TP)` : '≤25d (+40–50% TP)';
    exitRule = 'EOD Δ-Hedge (|Δ|≥0.15) · +40–50% TP or T−1 ER';
    triggerPts = isPullback ? 9 : (isE20 ? 8 : 6);
    timingLabel = isPullback ? 'Pullback Pre-ER Window' : (isE20 ? 'E20 Pre-ER Window' : 'E40 Pre-ER Carry');
    downsideBase = 9;
    downsideLabel = 'EOD Δ-Hedge (|Δ|≥0.15)';
    sizingLabel = 'Full size';
    spreadType = 'straddle';
    const baseR = num(row.baseRatio);
    if (Number.isFinite(carry) && carry <= 0.95) qualityAdj += 2;
    if (Number.isFinite(baseR) && baseR <= 0.85) qualityAdj += 2;
  } else if (strategyId === 'intraday-vol-iv30') {
    const isBelow50 = row.above50 === false;
    const elite = Boolean(row.elitePf10);
    if (isBelow50) {
      pf = 60.8;
      pfLabel = 'PF 60.8 (Pullback)';
      winRatePct = 87.5;
      medRoiLabel = '+30.9% Med';
      sampleN = 16;
      maxDdLabel = '−0.2% DD';
      avgLossLabel = '−5% Avg Loser';
    } else if (elite) {
      pf = 11.8;
      pfLabel = 'PF 11.8 (Elite)';
      winRatePct = 79.4;
      medRoiLabel = '+23.5% Med';
      sampleN = 34;
      maxDdLabel = '−0.6% DD';
      avgLossLabel = '−11% Avg Loser';
    } else {
      pf = 10.8;
      pfLabel = 'PF 10.8 (Core)';
      winRatePct = 80.0;
      medRoiLabel = '+22.8% Med';
      sampleN = 50;
      maxDdLabel = '−1.0% DD';
      avgLossLabel = '−12% Avg Loser';
    }
    holdPts = 14;
    holdDaysLabel = '≤15d (+25% TP)';
    exitRule = 'Daily EOD Δ-Hedge · +25% TP or 15d';
    const ratio = num(row.parkIvRatio);
    const volAccel5 = Boolean(row.volAccel5) || (Number.isFinite(num(row.park5Ratio)) && num(row.park5Ratio) >= 1.05);
    const volAccel10 = Boolean(row.volAccel10) || (Number.isFinite(num(row.park10Ratio)) && num(row.park10Ratio) >= 1.00);
    const volAccel = Boolean(row.volAccel) || volAccel5 || volAccel10;
    triggerPts = isBelow50 ? 9 : ((volAccel5 && volAccel10) ? 10 : (volAccel ? 9 : (elite ? 8 : 7)));
    const accelParts = [];
    if (volAccel5) accelParts.push(`5d ${Number.isFinite(num(row.park5Ratio)) ? num(row.park5Ratio).toFixed(2) + '×' : '≥1.05×'}`);
    if (volAccel10) accelParts.push(`10d ${Number.isFinite(num(row.park10Ratio)) ? num(row.park10Ratio).toFixed(2) + '×' : '≥1.00×'}`);
    timingLabel = volAccel
      ? `⚡ Vol Accel (${accelParts.join(' · ') || '5d/10d'})`
      : (Number.isFinite(ratio) ? `Intraday ${ratio.toFixed(2)}× IV30` : 'Hot Intraday Vol');
    downsideBase = 9;
    downsideLabel = 'Daily EOD Δ-Hedge';
    sizingLabel = 'Full size';
    spreadType = 'straddle';
    if (volAccel5 && volAccel10) qualityAdj += 3;
    else if (volAccel) qualityAdj += 2;
    if (Number.isFinite(num(row.termRatio)) && num(row.termRatio) <= 0.82) qualityAdj += 2;
    if (Number.isFinite(num(row.ivPct1y)) && num(row.ivPct1y) <= 15) qualityAdj += 1;
  } else if (strategyId === 'neg-rate-coiled') {
    pf = 2.4;
    pfLabel = '2.4 PF';
    winRatePct = 50.0;
    medRoiLabel = '+52.9% Avg (Tail)';
    sampleN = 31;
    maxDdLabel = '−3.0% DD (½ sz)';
    avgLossLabel = '−75% Avg Loser';
    holdPts = 8;
    holdDaysLabel = '21–30d';
    exitRule = 'Scale out on squeeze / ~10 DTE';
    const reb = num(row.rebateRate);
    triggerPts = (Number.isFinite(reb) && reb <= -15) ? 5 : 3;
    timingLabel = Number.isFinite(reb) ? `Rebate ${reb.toFixed(1)}%` : 'Coiled HTB';
    downsideBase = 4;
    downsideLabel = 'Unhedged defined risk';
    sizingLabel = '½ size (tail)';
    spreadType = 'call';
    if (Number.isFinite(num(row.callSkewPts)) && num(row.callSkewPts) <= -1.0) qualityAdj += 2;
    if (Number.isFinite(num(row.termRatio)) && num(row.termRatio) <= 0.88) qualityAdj += 1;
  }

  // 1. Profit Factor (max 40 pts, log-scaled to PF 25+)
  const pfPts = clamp(Math.round(40 * (Math.log(Math.max(1, pf)) / Math.log(25))), 0, 40);
  // 2. Timing & Capital Velocity (max 25 pts)
  const timingPts = clamp(holdPts + triggerPts, 0, 25);
  // 3. Win Rate & Consistency (max 20 pts, 40% -> 0, 85%+ -> 20)
  const winPts = clamp(Math.round(((winRatePct - 40) / 45) * 20), 0, 20);
  // 4. Downside & Live Execution (max 15 pts: 10 downside + 5 spread)
  let spreadPts = 3; // neutral default if spread unknown
  if (Number.isFinite(spreadPct)) {
    if (spreadType === 'straddle') {
      spreadPts = spreadPct <= 3.5 ? 5 : (spreadPct <= 5.5 ? 4 : (spreadPct <= 7.0 ? 2 : 1));
    } else if (spreadType === 'cal') {
      spreadPts = spreadPct <= 8.0 ? 5 : (spreadPct <= 14.0 ? 4 : (spreadPct <= 20.0 ? 2 : 1));
    } else {
      spreadPts = spreadPct <= 8.0 ? 5 : (spreadPct <= 15.0 ? 4 : (spreadPct <= 22.0 ? 2 : 1));
    }
  }
  const downsidePts = clamp(downsideBase + spreadPts, 0, 15);
  qualityAdj = clamp(qualityAdj, -4, 4);
  const rankScore = clamp(pfPts + timingPts + winPts + downsidePts + qualityAdj, 0, 100);
  const ddPctMatch = String(maxDdLabel || '').match(/([\d.]+)\s*%/);
  const ddPctVal = ddPctMatch ? Number(ddPctMatch[1]) : NaN;
  const streakDdLabel = Number.isFinite(ddPctVal)
    ? `−${Math.max(0.1, Math.round((ddPctVal / 2) * 10) / 10).toFixed(1)}× Trade`
    : 'Defined Risk';

  return {
    rankScore,
    pfPts,
    timingPts,
    winPts,
    downsidePts,
    qualityAdj,
    metrics: {
      pf: Number(pf.toFixed(1)),
      pfLabel,
      winRatePct: Number(winRatePct.toFixed(1)),
      medRoiLabel,
      sampleN,
      maxDdLabel,
      streakDdLabel,
      avgLossLabel,
      holdDaysLabel,
      exitRule,
      timingLabel,
      downsideLabel,
      sizingLabel,
      spreadPct: Number.isFinite(spreadPct) ? Number(spreadPct.toFixed(1)) : null,
      isBioPenalty
    }
  };
}

export function attachUnifiedRank(strategyId, row) {
  if (!row || typeof row !== 'object') return row;
  const ranked = computeUnifiedRank(strategyId, row);
  row.rankScore = ranked.rankScore;
  row.rankBreakdown = ranked;
  return row;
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
    // Only mark "NEW" for tickers that freshly entered on THIS run (cleared on the next run)
    const isNewBadge = !isBaseline && isFresh;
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
 * Compute upcoming standard 3rd-Friday monthly expiration dates (14-115 DTE) purely
 * from calendar math (0 API calls) for zero-waste Pass 0 pre-filtering.
 */
export function getUpcomingMonthlyDates(nowMs = Date.now()) {
  const out = [];
  const d0 = new Date(nowMs);
  let y = d0.getUTCFullYear();
  let m = d0.getUTCMonth();
  for (let i = 0; i < 6; i++) {
    const first = new Date(Date.UTC(y, m, 1));
    const dow = first.getUTCDay();
    const firstFri = 1 + ((5 - dow + 7) % 7);
    const thirdFri = firstFri + 14;
    const ms = Date.UTC(y, m, thirdFri);
    const dte = Math.round((ms - nowMs) / 86400000);
    if (dte >= 14 && dte <= 115) {
      out.push({ exp: new Date(ms).toISOString().slice(0, 10), ms, dte });
    }
    m++;
    if (m > 11) { m = 0; y++; }
  }
  return out.sort((a, b) => a.dte - b.dte);
}

/**
 * Pure Pass-0 in-memory filter on raw UW `/api/screener/stocks` rows.
 */
export function prefilterScreenerForStrategies(allRows, nowMs = Date.now()) {
  const deepContangoPre = [];
  const negRatePre = [];
  const preErPre = [];
  const intradayVolPre = [];
  const timeSpreadPre = [];
  const preErCalPre = [];
  const volSpikeCalPre = [];
  const macroPanicPutPre = [];
  const upcomingMonthlies = getUpcomingMonthlyDates(nowMs);
  const m1Ref = upcomingMonthlies[0] || null;
  const m2Ref = upcomingMonthlies[1] || null;
  const m3Ref = upcomingMonthlies[2] || null;
  const sessionDate = getActiveSessionDate(nowMs);
  const h30 = getHolidayVolMultiplier(sessionDate, 30);
  const h90 = getHolidayVolMultiplier(sessionDate, 90);

  for (const r of allRows) {
    if (!r || !r.ticker) continue;
    if (r.issue_type !== 'Common Stock' && r.issue_type !== 'ADR') continue;
    if (r.has_options === false) continue;
    // Permanent institutional exclusion: strip Biotech, Pharma/Drug, and MedTech / Medical Device stocks (FDA binary events)
    if (isBiotechIndustry(r.sector, r.industry_type || r.industry, r.ticker)) continue;

    const px = Number(r.close);
    const avgOpt = (Number(r.avg_30_day_call_volume) || 0) + (Number(r.avg_30_day_put_volume) || 0);
    const rawIv30 = Number(r.iv30d);
    const rawIv90 = Number(r.volatility_90);
    const iv30 = Number.isFinite(rawIv30) && rawIv30 > 0 ? rawIv30 * h30.mult : NaN;
    const iv90 = Number.isFinite(rawIv90) && rawIv90 > 0 ? rawIv90 * h90.mult : NaN;
    const ivPct = Number(r.iv_percentile_1y);
    const term = (iv30 > 0 && iv90 > 0) ? iv30 / iv90 : NaN;
    const nextErMs = r.next_earnings_date ? Date.parse(r.next_earnings_date) : NaN;
    const nextErDays = Number.isFinite(nextErMs) ? (nextErMs - nowMs) / 86400000 : 999;

    if (!Number.isFinite(px) || !Number.isFinite(iv30) || avgOpt < 500) continue;

    // Strategy 1: Deep Contango — Hedged 25d Call (require >=55d to ER to avoid 31-55d earnings-kink contango)
    const cleanEr1 = !Number.isFinite(nextErDays) || nextErDays >= 55 || nextErDays < 0;
    if (px >= 7 && px <= 300 && iv30 >= 0.12 && iv30 <= 0.70 && cleanEr1) {
      if ((Number.isFinite(term) && term <= 0.90) || (!Number.isFinite(term) && Number.isFinite(ivPct) && ivPct <= 22)) {
        deepContangoPre.push(r);
      }
    }

    // Strategy 2: Negative-Rebate Coiled Squeeze ($7-$300)
    const cleanEr2 = !Number.isFinite(nextErDays) || nextErDays > 20 || nextErDays < 0;
    if (px >= 7 && px <= 300 && iv30 >= 0.15 && iv30 <= 0.85 && cleanEr2) {
      if ((Number.isFinite(ivPct) && ivPct <= 40) || (Number.isFinite(term) && term <= 0.96)) {
        negRatePre.push(r);
      }
    }

    // Strategy 3: Pre-ER Free-Gamma Straddle ($7-$500, >=1,000 avg opt vol, 14-55d to ER)
    if (px >= 7 && px <= 500 && avgOpt >= 1000 && iv30 >= 0.12 && iv30 <= 0.85) {
      if (Number.isFinite(nextErDays) && nextErDays >= 14 && nextErDays <= 55) {
        preErPre.push(r);
      }
    }

    // Strategy 4: Intraday Vol / IV30 Dislocation (>=$7, >=1,000 avg opt vol, >=55d ex-ER, cheap front vol)
    if (px >= 7 && px <= 1000 && avgOpt >= 1000 && iv30 >= 0.12 && iv30 <= 1.20 && cleanEr1) {
      if ((Number.isFinite(term) && term <= 0.94) || (Number.isFinite(ivPct) && ivPct <= 30)) {
        intradayVolPre.push(r);
      }
    }

    // Strategy 5: Cheap Time Spreads ($7-$300, >=1,000 avg opt vol, IV30 12-100%, ZERO dividends, flat/inverted term >=0.92)
    const hasDividend = Boolean(
      r.next_dividend_date ||
      (Number(r.dividend_yield) > 0) ||
      (Number(r.ttm_dividend) > 0) ||
      (Number(r.latest_dividend) > 0)
    );
    if (!hasDividend && px >= 7 && px <= 300 && avgOpt >= 1000 && iv30 >= 0.12 && iv30 <= 1.00 && cleanEr2) {
      if (!Number.isFinite(term) || term >= 0.92) {
        timeSpreadPre.push(r);
      }
    }

    // Strategy 6: Pre-ER Earnings Calendar ($7-$300, >=1,000 avg opt vol, ZERO dividends, ER strictly 1-10d after M1 OR inside M3)
    if (!hasDividend && px >= 7 && px <= 300 && avgOpt >= 1000 && iv30 >= 0.12 && iv30 <= 1.00 && Number.isFinite(nextErMs)) {
      const erAfterM1 = m1Ref ? Math.round((nextErMs - m1Ref.ms) / 86400000) : NaN;
      const inM12Sweet = Number.isFinite(erAfterM1) && erAfterM1 >= 1 && erAfterM1 <= 10;
      const inM3Window = Boolean(m2Ref && m3Ref && nextErMs > m2Ref.ms && nextErMs <= m3Ref.ms);
      if (inM12Sweet || inM3Window) {
        preErCalPre.push(r);
      }
    }

    // Strategy 7: Vol-Spike Backwardation Calendar (High-Vol, $7-$300, >=1,000 avg opt vol, ZERO dividends, >25d to ER, backwardation >= 1.15)
    const cleanEr25 = !Number.isFinite(nextErDays) || nextErDays > 25 || nextErDays < 0;
    if (!hasDividend && px >= 7 && px <= 300 && avgOpt >= 1000 && iv30 >= 0.15 && iv30 <= 1.50 && cleanEr25) {
      if (Number.isFinite(term) && term >= 1.15) {
        volSpikeCalPre.push(r);
      }
    }

    // Strategy 8: Macro-Panic Put Credit Spread (High-Vol, $7-$300, >=1,000 avg opt vol, >25d to ER, IV% >= 70%, backwardation >= 1.02)
    if (px >= 7 && px <= 300 && avgOpt >= 1000 && iv30 >= 0.20 && iv30 <= 1.50 && cleanEr25) {
      if (Number.isFinite(ivPct) && ivPct >= 70 && (!Number.isFinite(term) || term >= 1.02)) {
        macroPanicPutPre.push(r);
      }
    }
  }

  return { deepContangoPre, negRatePre, preErPre, intradayVolPre, timeSpreadPre, preErCalPre, volSpikeCalPre, macroPanicPutPre };
}

/**
 * Shared zero-waste waterfall strategy engine backed by an UnusualWhalesClient instance.
 */
export class StrategyEngine {
  constructor(uwClient) {
    this.uwClient = uwClient;
    this.screenerCache = { at: 0, rows: [] };
    // Daily history caches: keyed by `${sessionDate}:${ticker}` (persisted per sessionDate)
    this.dailyHistoryCache = new Map();
    this.earningsHistoryCache = new Map();
    this.erDecompCache = new Map();
    this.ohlcCache = new Map();
    this.dailyCacheDate = '';
    this.inFlight = new Map();
    // Short-lived (90s) shared cache for /expiry-breakdown & /option-contracts across strategies during RUN ALL
    this.shortChainCache = new Map();
    this.shortChainInFlight = new Map();
  }

  _ensureDailyCacheDate(sessionDate) {
    if (!sessionDate) return;
    if (this.dailyCacheDate && this.dailyCacheDate !== sessionDate) {
      this.dailyHistoryCache.clear();
      this.earningsHistoryCache.clear();
      this.erDecompCache.clear();
      this.ohlcCache.clear();
    }
    this.dailyCacheDate = sessionDate;
  }

  /**
   * Export compact daily-static caches (20d trimmed Parkinson vol, historical ER dates &
   * 2-day variance decomposition, and 1Y daily technicals/percentiles) for persistence
   * across server restarts and intraday refreshes.
   */
  exportDailyCache() {
    const sessionDate = this.dailyCacheDate;
    if (!sessionDate) return null;
    const prefix = `${sessionDate}:`;
    const dailyMetrics = {};
    for (const [k, v] of this.dailyHistoryCache.entries()) {
      if (!k.startsWith(prefix)) continue;
      const sym = k.slice(prefix.length);
      if (v && typeof v === 'object') {
        // Strip full 2Y history array; keep compact tailHistory (last 30d) + preAnnounce
        const { history, ...compact } = v;
        dailyMetrics[sym] = compact;
      } else {
        dailyMetrics[sym] = null;
      }
    }
    const earningsDates = {};
    for (const [k, v] of this.earningsHistoryCache.entries()) {
      if (!k.startsWith(prefix)) continue;
      earningsDates[k.slice(prefix.length)] = v;
    }
    const erDecomp = {};
    for (const [k, v] of this.erDecompCache.entries()) {
      if (!k.startsWith(prefix)) continue;
      erDecomp[k.slice(prefix.length)] = v;
    }
    const trimmedParkinson20 = {};
    for (const [k, v] of this.ohlcCache.entries()) {
      if (!k.startsWith(prefix)) continue;
      trimmedParkinson20[k.slice(prefix.length)] = v;
    }
    return {
      version: 1,
      sessionDate,
      savedAt: Date.now(),
      dailyMetrics,
      earningsDates,
      erDecomp,
      trimmedParkinson20
    };
  }

  /**
   * Hydrate daily-static caches from a persisted snapshot. Only loads if snapshot.sessionDate
   * matches expectedSessionDate (when provided), so stale prior-day caches are ignored.
   */
  hydrateDailyCache(snapshot, expectedSessionDate = '') {
    if (!snapshot || typeof snapshot !== 'object' || !snapshot.sessionDate) return 0;
    const sd = String(snapshot.sessionDate);
    if (expectedSessionDate && sd !== expectedSessionDate) return 0;
    this._ensureDailyCacheDate(sd);
    const prefix = `${sd}:`;
    let restored = 0;
    if (snapshot.dailyMetrics && typeof snapshot.dailyMetrics === 'object') {
      for (const [sym, v] of Object.entries(snapshot.dailyMetrics)) {
        const key = `${prefix}${sym}`;
        if (!this.dailyHistoryCache.has(key)) {
          this.dailyHistoryCache.set(key, v);
          restored++;
        }
      }
    }
    if (snapshot.earningsDates && typeof snapshot.earningsDates === 'object') {
      for (const [sym, v] of Object.entries(snapshot.earningsDates)) {
        const key = `${prefix}${sym}`;
        if (!this.earningsHistoryCache.has(key)) {
          this.earningsHistoryCache.set(key, v);
        }
      }
    }
    if (snapshot.erDecomp && typeof snapshot.erDecomp === 'object') {
      for (const [sym, v] of Object.entries(snapshot.erDecomp)) {
        const key = `${prefix}${sym}`;
        if (!this.erDecompCache.has(key)) {
          this.erDecompCache.set(key, v);
        }
      }
    }
    if (snapshot.trimmedParkinson20 && typeof snapshot.trimmedParkinson20 === 'object') {
      for (const [sym, v] of Object.entries(snapshot.trimmedParkinson20)) {
        const key = `${prefix}${sym}`;
        if (!this.ohlcCache.has(key)) {
          this.ohlcCache.set(key, v);
        }
      }
    }
    return restored;
  }

  _clearShortChainCacheForTicker(ticker) {
    const needle = `/api/stock/${encodeURIComponent(ticker)}/`;
    for (const k of this.shortChainCache.keys()) {
      if (k.startsWith(needle)) this.shortChainCache.delete(k);
    }
  }

  async _uwGet(endpoint, params = {}) {
    const isChainEp = endpoint.endsWith('/expiry-breakdown') || endpoint.endsWith('/option-contracts');
    if (isChainEp) {
      const key = `${endpoint}?${JSON.stringify(params || {})}`;
      const now = Date.now();
      const hit = this.shortChainCache.get(key);
      if (hit && (now - hit.at) < 90000) return hit.val;
      if (this.shortChainInFlight.has(key)) return this.shortChainInFlight.get(key);
      const p = this.uwClient.fetchUwJsonSafe(endpoint, params, { priority: 'low' })
        .then(val => {
          if (val != null) {
            if (this.shortChainCache.size > 600) this.shortChainCache.clear();
            this.shortChainCache.set(key, { at: Date.now(), val });
          }
          return val;
        })
        .finally(() => this.shortChainInFlight.delete(key));
      this.shortChainInFlight.set(key, p);
      return p;
    }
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
    this._ensureDailyCacheDate(sessionDate);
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

    const rows = dates.map(d => {
      const base = byDate.get(d);
      const rawIv30 = base.iv30;
      const rawIv90 = iv90Map.get(d) || null;
      const h30 = getHolidayVolMultiplier(d, 30);
      const h90 = getHolidayVolMultiplier(d, 90);
      return {
        ...base,
        rawIv30,
        rawIv90,
        iv30: rawIv30 * h30.mult,
        iv90: rawIv90 ? rawIv90 * h90.mult : null,
        holidayAdj30: h30.mult,
        holidayDaysLost30: h30.holidayDaysLost,
        opt: optMap.get(d) || null
      };
    });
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
    const rawTermRatio = (cur.rawIv30 && cur.rawIv90) ? cur.rawIv30 / cur.rawIv90 : NaN;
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

    const fullHistory = rows.map(r => ({ date: r.date, close: r.close, iv30: r.iv30, iv90: r.iv90 }));
    const iv30Hist1y = rows.slice(Math.max(0, i - 251), i + 1).map(r => r.iv30).filter(v => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
    const medIv30 = iv30Hist1y.length >= 20 ? iv30Hist1y[Math.floor(iv30Hist1y.length / 2)] : (cur.iv30 || NaN);
    const iv90Hist1y = rows.slice(Math.max(0, i - 251), i + 1).map(r => r.iv90).filter(v => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
    const medIv90 = iv90Hist1y.length >= 20 ? iv90Hist1y[Math.floor(iv90Hist1y.length / 2)] : (cur.iv90 || NaN);
    const dIv3 = (i >= 3 && Number.isFinite(cur.iv30) && Number.isFinite(rows[i - 3].iv30)) ? (cur.iv30 - rows[i - 3].iv30) : NaN;
    const ret10 = (i >= 10 && rows[i - 10].close > 0) ? (cur.close / rows[i - 10].close - 1) : NaN;
    const metrics = {
      date: cur.date,
      close: cur.close,
      prevClose: i > 0 ? rows[i - 1].close : null,
      iv30: cur.iv30,
      iv90: cur.iv90,
      rawIv30: cur.rawIv30,
      rawIv90: cur.rawIv90,
      rawTermRatio,
      holidayAdj30: cur.holidayAdj30,
      holidayDaysLost30: cur.holidayDaysLost30,
      medIv30,
      medIv90,
      dIv3,
      hv20: hv20[i],
      sma50,
      sma20,
      above50: cur.close > sma50,
      above20: cur.close > sma20,
      ret10,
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
      callOiChg5,
      preAnnounce: detectPreAnnouncement(fullHistory, 10),
      tailHistory: fullHistory.slice(-30),
      history: fullHistory
    };

    this.dailyHistoryCache.set(cacheKey, metrics);
    return metrics;
  }

  /**
   * Daily-cached historical earnings dates for a ticker (`/api/earnings/:ticker`).
   */
  async getEarningsDates(ticker, sessionDate) {
    this._ensureDailyCacheDate(sessionDate);
    const cacheKey = `${sessionDate}:${ticker}`;
    if (this.earningsHistoryCache.has(cacheKey)) {
      return this.earningsHistoryCache.get(cacheKey);
    }
    const res = await this._uwGet(`/api/earnings/${encodeURIComponent(ticker)}`);
    const arr = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
    const dates = [...new Set(arr.map(x => x?.report_date).filter(Boolean))].sort();
    this.earningsHistoryCache.set(cacheKey, dates);
    return dates;
  }

  /**
   * Daily-cached 2-day historical earnings variance decomposition.
   * Serves directly from persisted erDecompCache on server restarts without re-pulling 2Y history.
   */
  async getErDecomposition(ticker, sessionDate, dailyMetrics, erDates) {
    this._ensureDailyCacheDate(sessionDate);
    const cacheKey = `${sessionDate}:${ticker}`;
    if (this.erDecompCache.has(cacheKey)) {
      return this.erDecompCache.get(cacheKey);
    }
    let hist = dailyMetrics?.history;
    if (!Array.isArray(hist) || hist.length < 60) {
      // Hydrated dailyMetrics didn't have full 2Y history and erDecomp wasn't cached yet -> fetch full once
      this.dailyHistoryCache.delete(cacheKey);
      const fresh = await this.getDailyMetrics(ticker, sessionDate);
      hist = fresh?.history;
    }
    const dates = Array.isArray(erDates) ? erDates : await this.getEarningsDates(ticker, sessionDate);
    const decomp = (Array.isArray(hist) && hist.length >= 60)
      ? decomposeHistoricalEarnings(hist, dates)
      : null;
    this.erDecompCache.set(cacheKey, decomp || null);
    return decomp || null;
  }

  /**
   * Daily-cached Parkinson intraday High-Low stats (TrimPark20 + Park10 + Park10/Park20 acceleration).
   */
  async getParkinsonStats(ticker, sessionDate) {
    this._ensureDailyCacheDate(sessionDate);
    const cacheKey = `${sessionDate}:${ticker}`;
    if (!this.ohlcStatsCache) this.ohlcStatsCache = new Map();
    if (this.ohlcStatsCache.has(cacheKey)) {
      return this.ohlcStatsCache.get(cacheKey);
    }
    if (this.ohlcCache.has(cacheKey)) {
      const val = this.ohlcCache.get(cacheKey);
      return Number.isFinite(val) ? { trimPark20: val, park10: null, park10Ratio: null, volAccel: false } : null;
    }
    const res = await this._uwGet(`/api/stock/${encodeURIComponent(ticker)}/ohlc/1d`, { timeframe: '3M' });
    const rows = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
    // Exclude today's partial in-progress bar so TrimHV20 & Park10 are invariant all day and unbiased at 10:00 AM
    const stats = computeParkinsonStats(rows, { excludeDate: sessionDate });
    const val = stats ? stats.trimPark20 : null;
    this.ohlcCache.set(cacheKey, Number.isFinite(val) ? val : null);
    this.ohlcStatsCache.set(cacheKey, stats || null);
    return stats || null;
  }

  /**
   * Daily-cached 20-day trimmed Parkinson intraday High-Low volatility (numeric shorthand).
   */
  async getTrimmedParkinson20(ticker, sessionDate) {
    const stats = await this.getParkinsonStats(ticker, sessionDate);
    return stats && Number.isFinite(stats.trimPark20) ? stats.trimPark20 : null;
  }

  /**
   * Pass 2 (Intraday Vol / IV30 Dislocation): Pull live ~30-DTE (21–45 DTE sweet spot) pre-ER ATM straddle NBBO, Vol, IV.
   */
  async getLiveAtmStraddle50(ticker, spot, nextErDate, nowMs = Date.now()) {
    if (!Number.isFinite(spot) || spot <= 0) return null;
    const enc = encodeURIComponent(ticker);
    const expRes = await this._uwGet(`/api/stock/${enc}/expiry-breakdown`);
    const expList = Array.isArray(expRes?.data) ? expRes.data : (Array.isArray(expRes) ? expRes : []);
    const erMs = (nextErDate && nextErDate !== 'N/A') ? Date.parse(nextErDate) : NaN;
    const allExps = expList
      .map(x => String(x?.expires || x?.expiry || ''))
      .filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s))
      .map(s => {
        const ms = Date.parse(s);
        const dte = Math.round((ms - nowMs) / 86400000);
        const preEr = !Number.isFinite(erMs) || ms < erMs;
        return { exp: s, dte, preEr };
      });

    // Primary sweet spot: 21–45 DTE closest to 30 DTE; favor standard monthlies (10d bonus) without eliminating weeklies
    const rankScore = (x) => Math.abs(x.dte - 30) - (isStandardMonthlyExpiry(x.exp) ? 10 : 0);
    const primary = allExps
      .filter(x => x.dte >= 21 && x.dte <= 45)
      .sort((a, b) => rankScore(a) - rankScore(b));
    const fallback = allExps
      .filter(x => x.dte >= 18 && x.dte <= 60)
      .sort((a, b) => rankScore(a) - rankScore(b));

    const choice = primary.find(x => x.preEr) || primary[0] || fallback.find(x => x.preEr) || fallback[0];
    if (!choice) return null;

    const cRes = await this._uwGet(`/api/stock/${enc}/option-contracts`, { expiry: choice.exp, limit: 500 });
    const contracts = Array.isArray(cRes?.data) ? cRes.data : (Array.isArray(cRes) ? cRes : []);
    if (spot < 20 && !isPennyIncrementChain(contracts)) return null;
    const byStrike = new Map();
    for (const c of contracts) {
      const sym = String(c?.option_symbol || '');
      const m = sym.match(/([CP])(\d{8})$/);
      if (!m) continue;
      const cp = m[1];
      const k = Number(m[2]) / 1000;
      if (!Number.isFinite(k) || k <= 0) continue;
      if (!byStrike.has(k)) byStrike.set(k, {});
      const bid = Number(c?.nbbo_bid), ask = Number(c?.nbbo_ask), iv = Number(c?.implied_volatility);
      const vol = Number(c?.volume), oi = Number(c?.open_interest);
      byStrike.get(k)[cp] = {
        bid: Number.isFinite(bid) && bid >= 0 ? bid : null,
        ask: Number.isFinite(ask) && ask > 0 ? ask : null,
        iv: Number.isFinite(iv) && iv > 0 ? iv : null,
        vol: Number.isFinite(vol) ? vol : 0,
        oi: Number.isFinite(oi) ? oi : 0
      };
    }
    let best = null, bestDist = Infinity;
    for (const [k, pair] of byStrike.entries()) {
      if (!pair.C || !pair.P || pair.C.ask == null || pair.P.ask == null) continue;
      const dist = Math.abs(k - spot);
      if (dist < bestDist) { bestDist = dist; best = { k, C: pair.C, P: pair.P }; }
    }
    if (!best) return null;
    const bid = (best.C.bid ?? 0) + (best.P.bid ?? 0);
    const ask = (best.C.ask ?? 0) + (best.P.ask ?? 0);
    const mid = (bid > 0 && ask > 0) ? (bid + ask) / 2 : (ask > 0 ? ask : null);
    if (!Number.isFinite(mid) || mid <= 0) return null;
    const spreadPct = (bid > 0 && ask >= bid && mid > 0) ? Number((((ask - bid) / mid) * 100).toFixed(1)) : null;
    const atmIv = (best.C.iv && best.P.iv) ? (best.C.iv + best.P.iv) / 2 : (best.C.iv || best.P.iv || null);
    return {
      expiry: choice.exp,
      dte: choice.dte,
      preErExp: choice.preEr,
      strike: best.k,
      bid: Number(bid.toFixed(2)),
      ask: Number(ask.toFixed(2)),
      mid: Number(mid.toFixed(2)),
      spreadPct,
      straddlePct: Number(((mid / spot) * 100).toFixed(2)),
      atmIv,
      vol: (best.C.vol || 0) + (best.P.vol || 0),
      oi: (best.C.oi || 0) + (best.P.oi || 0)
    };
  }

  /**
   * Pass 2 (Cheap Time Spreads): Pull live primary 3rd-Friday monthly M1/M2 and M2/M3 ATM calendars,
   * enforce leg OI >= 200 & spread <= 25%, auto-switch to Put calendar on ex-dividend distortion,
   * exclude ER-in-Front traps, and return the best qualifying setup with its exact Tag + backtested PF.
   */
  async getLiveTimeSpreads(ticker, spot, nextErDate, baseVol, nowMs = Date.now(), ctx = {}) {
    if (!Number.isFinite(spot) || spot <= 0) return null;
    const enc = encodeURIComponent(ticker);
    const expRes = await this._uwGet(`/api/stock/${enc}/expiry-breakdown`);
    const expList = Array.isArray(expRes?.data) ? expRes.data : (Array.isArray(expRes) ? expRes : []);
    const monthlies = expList
      .map(x => String(x?.expires || x?.expiry || ''))
      .filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s))
      .map(s => ({ exp: s, ms: Date.parse(s), dte: Math.round((Date.parse(s) - nowMs) / 86400000), isMonthly: isStandardMonthlyExpiry(s) }))
      .filter(x => x.isMonthly && x.dte >= 14 && x.dte <= 115)
      .sort((a, b) => a.dte - b.dte);

    if (monthlies.length < 2) return null;
    const m1 = monthlies[0];
    const m2 = monthlies[1];
    const m3 = monthlies[2] || null;

    const fetchSideMap = async (expiry) => {
      const cRes = await this._uwGet(`/api/stock/${enc}/option-contracts`, { expiry, limit: 500 });
      const rows = Array.isArray(cRes?.data) ? cRes.data : (Array.isArray(cRes) ? cRes : []);
      if (spot < 20 && !isPennyIncrementChain(rows)) return new Map();
      const map = new Map();
      for (const r of rows) {
        const sym = String(r?.option_symbol || '');
        const m = sym.match(/([CP])(\d{8})$/);
        if (!m) continue;
        const cp = m[1];
        const k = Number(m[2]) / 1000;
        const bid = Number(r?.nbbo_bid), ask = Number(r?.nbbo_ask), iv = Number(r?.implied_volatility);
        const oi = Number(r?.open_interest) || 0;
        const vol = Number(r?.volume) || 0;
        if (!(ask > 0) || !(bid > 0)) continue;
        const mid = (bid + ask) / 2;
        const spreadPct = ((ask - bid) / mid) * 100;
        if (!map.has(k)) map.set(k, {});
        map.get(k)[cp] = { k, bid, ask, mid, spreadPct, iv: Number.isFinite(iv) && iv > 0 ? iv : null, oi, vol };
      }
      return map;
    };

    const erMs = (nextErDate && nextErDate !== 'N/A') ? Date.parse(nextErDate) : NaN;
    // Zero-waste skip: if ER <= M1, both M1/M2 and M2/M3 are ER-in-Front traps -> skip all 3 chain calls!
    const needM12 = !Number.isFinite(erMs) || erMs > m1.ms;
    const needM23 = Boolean(m3 && (!Number.isFinite(erMs) || erMs > m2.ms));
    if (!needM12 && !needM23) return null;

    const [m1Map, m2Map, m3Map] = await Promise.all([
      needM12 ? fetchSideMap(m1.exp) : Promise.resolve(null),
      fetchSideMap(m2.exp),
      needM23 ? fetchSideMap(m3.exp) : Promise.resolve(null)
    ]);

    const evalPair = (fMap, bMap, fExp, bExp, pairType) => {
      if (!fMap || !bMap) return null;
      const erPosition = !Number.isFinite(erMs)
        ? 'exEr'
        : (erMs <= fExp.ms ? 'erInFront' : (erMs <= bExp.ms ? 'erInBack' : 'exEr'));
      if (erPosition === 'erInFront') return null;

      let bestK = null, bestDist = Infinity;
      for (const k of fMap.keys()) {
        if (!bMap.has(k)) continue;
        const dist = Math.abs(k - spot);
        if (dist < bestDist) { bestDist = dist; bestK = k; }
      }
      if (bestK === null) return null;
      const fPair = fMap.get(bestK), bPair = bMap.get(bestK);

      const sessionDate = getActiveSessionDate(nowMs);
      const hFront = getHolidayVolMultiplier(sessionDate, fExp.dte).mult;
      const hBack = getHolidayVolMultiplier(sessionDate, bExp.dte).mult;

      const calcSide = (cp) => {
        const f = fPair?.[cp], b = bPair?.[cp];
        if (!f || !b) return null;
        if (f.oi < 200 || b.oi < 200) return null;
        if (f.spreadPct > 25 || b.spreadPct > 25) return null;
        const calMid = b.mid - f.mid;
        if (!(calMid >= 0.15) || !(b.mid > 0)) return null;
        const calBid = Math.max(0, b.bid - f.ask);
        const calAsk = Math.max(calBid, b.ask - f.bid);
        const calPctOfBack = (calMid / b.mid) * 100;
        const fIvAdj = f.iv ? (f.iv * hFront) : null;
        const bIvAdj = b.iv ? (b.iv * hBack) : null;
        const backVsBase = (Number.isFinite(baseVol) && baseVol > 0 && bIvAdj) ? (bIvAdj / baseVol) : null;
        return {
          cp, strike: bestK, f, b, fIvAdj, bIvAdj, calMid, calBid, calAsk, calPctOfBack, backVsBase,
          maxLegSpreadPct: Math.max(f.spreadPct, b.spreadPct)
        };
      };

      const callCal = calcSide('C');
      const putCal = calcSide('P');
      if (!callCal && !putCal) return null;

      // Hidden ex-dividend guard: if Call calendar looks >=4% cheaper than Put calendar at the same strike,
      // an ex-dividend between front and back is distorting forward parity -> reject cleanly!
      if (callCal && putCal && (putCal.calPctOfBack - callCal.calPctOfBack) >= 4.0) {
        return null;
      }
      const chosen = callCal || putCal;
      const divAdjusted = false;

      const cls = classifyTimeSpread({
        pairType,
        calPctOfBack: chosen.calPctOfBack,
        erPosition,
        backVsBase: chosen.backVsBase,
        hvIvRatio: ctx.hvIvRatio ?? null,
        iv30: ctx.iv30 ?? null,
        absRet20: ctx.absRet20 ?? null
      });
      if (!cls) return null;

      const score = scoreTimeSpread({
        pairType,
        calPctOfBack: chosen.calPctOfBack,
        pfNum: cls.pfNum,
        backVsBase: chosen.backVsBase,
        maxLegSpreadPct: chosen.maxLegSpreadPct
      });

      return {
        pairType,
        ...cls,
        cp: chosen.cp,
        divAdjusted,
        strike: chosen.strike,
        expiry: fExp.exp,
        frontExp: fExp.exp,
        backExp: bExp.exp,
        frontDte: fExp.dte,
        backDte: bExp.dte,
        frontMid: Number(chosen.f.mid.toFixed(2)),
        backMid: Number(chosen.b.mid.toFixed(2)),
        calBid: Number(chosen.calBid.toFixed(2)),
        calAsk: Number(chosen.calAsk.toFixed(2)),
        calMid: Number(chosen.calMid.toFixed(2)),
        calPctOfBack: Number(chosen.calPctOfBack.toFixed(1)),
        frontIvPct: chosen.fIvAdj ? Number((chosen.fIvAdj * 100).toFixed(1)) : null,
        backIvPct: chosen.bIvAdj ? Number((chosen.bIvAdj * 100).toFixed(1)) : null,
        frontIvRawPct: chosen.f.iv ? Number((chosen.f.iv * 100).toFixed(1)) : null,
        backIvRawPct: chosen.b.iv ? Number((chosen.b.iv * 100).toFixed(1)) : null,
        baseVolPct: Number.isFinite(baseVol) ? Number((baseVol * 100).toFixed(1)) : null,
        backVsBase: chosen.backVsBase != null ? Number(chosen.backVsBase.toFixed(2)) : null,
        minOi: Math.min(chosen.f.oi, chosen.b.oi),
        totalVol: (chosen.f.vol || 0) + (chosen.b.vol || 0),
        maxLegSpreadPct: Number(chosen.maxLegSpreadPct.toFixed(1)),
        score
      };
    };

    const c12 = evalPair(m1Map, m2Map, m1, m2, 'M1/M2');
    const c23 = m3 ? evalPair(m2Map, m3Map, m2, m3, 'M2/M3') : null;
    if (c12 && c23) {
      return (c23.score > c12.score || (c23.score === c12.score && c23.pfNum > c12.pfNum)) ? c23 : c12;
    }
    return c12 || c23 || null;
  }

  /**
   * Pass 2 (Pre-ER Free-Gamma Straddle): Pull live post-ER ATM straddle NBBO, Vol, IV,
   * and (when available) pre-ER ATM straddle/IV to strip exact live base vol & live 2-day ER move.
   */
  async getLiveErStraddle(ticker, spot, nextErDate, nowMs = Date.now()) {
    if (!nextErDate || nextErDate === 'N/A' || !Number.isFinite(spot) || spot <= 0) return null;
    const erMs = Date.parse(nextErDate);
    if (!Number.isFinite(erMs)) return null;
    const enc = encodeURIComponent(ticker);
    const expRes = await this._uwGet(`/api/stock/${enc}/expiry-breakdown`);
    const expList = Array.isArray(expRes?.data) ? expRes.data : (Array.isArray(expRes) ? expRes : []);
    const exps = expList
      .map(x => String(x?.expires || x?.expiry || ''))
      .filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s))
      .map(s => ({ exp: s, dte: Math.round((Date.parse(s) - nowMs) / 86400000), postErDays: Math.round((Date.parse(s) - erMs) / 86400000) }))
      .sort((a, b) => a.dte - b.dte);

    // Post-ER expiry: first expiry with >=4 days buffer after ER (up to 25d post-ER)
    const postChoice = exps.find(x => x.postErDays >= 4 && x.postErDays <= 25)
      || exps.find(x => x.postErDays >= 1 && x.postErDays <= 35);
    if (!postChoice) return null;

    // Pre-ER expiry (optional): last expiry strictly before ER with >=7 DTE to measure live base vol
    const preCandidates = exps.filter(x => x.dte >= 7 && x.postErDays <= -2);
    const preChoice = preCandidates.length ? preCandidates[preCandidates.length - 1] : null;

    const extractAtmStraddle = async (expStr) => {
      const cRes = await this._uwGet(`/api/stock/${enc}/option-contracts`, { expiry: expStr, limit: 500 });
      const contracts = Array.isArray(cRes?.data) ? cRes.data : (Array.isArray(cRes) ? cRes : []);
      if (spot < 20 && !isPennyIncrementChain(contracts)) return new Map();
      const byStrike = new Map();
      for (const c of contracts) {
        const sym = String(c?.option_symbol || '');
        const m = sym.match(/([CP])(\d{8})$/);
        if (!m) continue;
        const cp = m[1];
        const k = Number(m[2]) / 1000;
        if (!Number.isFinite(k) || k <= 0) continue;
        if (!byStrike.has(k)) byStrike.set(k, {});
        const bid = Number(c?.nbbo_bid);
        const ask = Number(c?.nbbo_ask);
        const iv = Number(c?.implied_volatility);
        const vol = Number(c?.volume);
        const oi = Number(c?.open_interest);
        byStrike.get(k)[cp] = {
          sym,
          k,
          bid: Number.isFinite(bid) && bid >= 0 ? bid : null,
          ask: Number.isFinite(ask) && ask > 0 ? ask : null,
          iv: Number.isFinite(iv) && iv > 0 ? iv : null,
          vol: Number.isFinite(vol) ? vol : 0,
          oi: Number.isFinite(oi) ? oi : 0
        };
      }
      let best = null;
      let bestDist = Infinity;
      for (const [k, pair] of byStrike.entries()) {
        if (!pair.C || !pair.P) continue;
        if (pair.C.ask == null || pair.P.ask == null) continue;
        const dist = Math.abs(k - spot);
        if (dist < bestDist) {
          bestDist = dist;
          best = { k, C: pair.C, P: pair.P };
        }
      }
      if (!best) return null;
      const bid = (best.C.bid ?? 0) + (best.P.bid ?? 0);
      const ask = (best.C.ask ?? 0) + (best.P.ask ?? 0);
      const mid = (bid > 0 && ask > 0) ? (bid + ask) / 2 : (ask > 0 ? ask : null);
      if (!Number.isFinite(mid) || mid <= 0) return null;
      const spreadPct = (bid > 0 && ask >= bid && mid > 0) ? Number((((ask - bid) / mid) * 100).toFixed(1)) : null;
      const atmIv = (best.C.iv && best.P.iv) ? (best.C.iv + best.P.iv) / 2 : (best.C.iv || best.P.iv || null);
      return {
        expiry: expStr,
        strike: best.k,
        bid: Number(bid.toFixed(2)),
        ask: Number(ask.toFixed(2)),
        mid: Number(mid.toFixed(2)),
        spreadPct,
        straddlePct: Number(((mid / spot) * 100).toFixed(2)),
        atmIv,
        vol: (best.C.vol || 0) + (best.P.vol || 0),
        oi: (best.C.oi || 0) + (best.P.oi || 0)
      };
    };

    const [postStrd, preStrd] = await Promise.all([
      extractAtmStraddle(postChoice.exp),
      preChoice ? extractAtmStraddle(preChoice.exp) : Promise.resolve(null)
    ]);
    if (!postStrd) return null;

    // Live base vol from pre-ER expiry (preferred), adjusted for US market holidays in preChoice.dte
    let liveBaseVol = null;
    if (preStrd) {
      const hPre = getHolidayVolMultiplier(getActiveSessionDate(nowMs), preChoice.dte);
      if (Number.isFinite(preStrd.atmIv) && preStrd.atmIv > 0) {
        liveBaseVol = preStrd.atmIv * hPre.mult;
      } else if (preChoice.dte > 0 && preStrd.straddlePct > 0) {
        liveBaseVol = ((preStrd.straddlePct / 100) / (0.79788456 * Math.sqrt(preChoice.dte / 365))) * hPre.mult;
      }
    }

    return {
      ...postStrd,
      dte: postChoice.dte,
      postErDays: postChoice.postErDays,
      preExpiry: preChoice?.exp || null,
      liveBaseVol
    };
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
  async getLive25dSkew(ticker, nextEr, nowMs = Date.now(), { targetDte = 42, minDte = 25, maxDte = 70 } = {}) {
    const enc = encodeURIComponent(ticker);
    const expRes = await this._uwGet(`/api/stock/${enc}/expiry-breakdown`);
    const expsRaw = Array.isArray(expRes?.data) ? expRes.data : (Array.isArray(expRes) ? expRes : []);
    const exps = expsRaw.map(x => x?.expires || x?.expiry).filter(Boolean).sort();
    if (!exps.length) return null;

    const erMs = nextEr && nextEr !== 'N/A' ? Date.parse(nextEr) : Infinity;
    const pickBest = (lo, hi) => {
      let bestPre = null, bestPreScore = Infinity;
      let bestAny = null, bestAnyScore = Infinity;
      for (const e of exps) {
        const eMs = Date.parse(e);
        const dte = (eMs - nowMs) / 86400000;
        if (dte >= lo && dte <= hi) {
          // Favor standard 3rd-Friday monthly expirations (10d bonus) without eliminating weeklies
          const score = Math.abs(dte - targetDte) - (isStandardMonthlyExpiry(e) ? 10 : 0);
          if (eMs < erMs && score < bestPreScore) { bestPreScore = score; bestPre = e; }
          if (score < bestAnyScore) { bestAnyScore = score; bestAny = e; }
        }
      }
      return bestPre || bestAny;
    };
    const expiry = pickBest(minDte, maxDte) || pickBest(Math.min(18, minDte), Math.max(60, maxDte));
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
          const item = { d: cd, iv: civ, k: Number(r.strike), osi: r.call_option_symbol || null, bid: null, ask: null, vol: null, oi: null };
          if (!atmC || Math.abs(cd - 0.50) < Math.abs(atmC.d - 0.50)) atmC = item;
          if (!d25C || Math.abs(cd - 0.25) < Math.abs(d25C.d - 0.25)) d25C = item;
        }
      }
    }

    if (!atmC || !d25C) return null;

    if (atmC.k < 20 && !isPennyIncrementChain(cRows)) return null;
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
   * Pass 2 (Strategy #7 — Vol-Spike Backwardation Calendar): Pull live M1/M2 primary-monthly
   * ATM Call Calendar (ex-ER in front leg, leg OI >= 200, calMid >= $0.15, spread <= 25%).
   */
  async getLiveVolSpikeCalendar(ticker, spot, nextErDate, nowMs = Date.now()) {
    if (!Number.isFinite(spot) || spot <= 0) return null;
    const enc = encodeURIComponent(ticker);
    const expRes = await this._uwGet(`/api/stock/${enc}/expiry-breakdown`);
    const expList = Array.isArray(expRes?.data) ? expRes.data : (Array.isArray(expRes) ? expRes : []);
    const monthlies = expList
      .map(x => String(x?.expires || x?.expiry || ''))
      .filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s))
      .map(s => ({ exp: s, ms: Date.parse(s), dte: Math.round((Date.parse(s) - nowMs) / 86400000), isMonthly: isStandardMonthlyExpiry(s) }))
      .filter(x => x.isMonthly && x.dte >= 14 && x.dte <= 95)
      .sort((a, b) => a.dte - b.dte);
    if (monthlies.length < 2) return null;
    const m1 = monthlies[0];
    const m2 = monthlies[1];
    const erMs = nextErDate && nextErDate !== 'N/A' ? Date.parse(nextErDate) : NaN;
    if (Number.isFinite(erMs) && erMs >= nowMs && erMs <= m1.ms) return null; // never allow ER inside front leg

    const fetchCalls = async (expiry) => {
      const cRes = await this._uwGet(`/api/stock/${enc}/option-contracts`, { expiry, limit: 500 });
      const rows = Array.isArray(cRes?.data) ? cRes.data : (Array.isArray(cRes) ? cRes : []);
      if (spot < 20 && !isPennyIncrementChain(rows)) return new Map();
      const map = new Map();
      for (const r of rows) {
        const sym = String(r?.option_symbol || '');
        const mm = sym.match(/C(\d{8})$/);
        if (!mm) continue;
        const k = Number(mm[1]) / 1000;
        const bid = Number(r?.nbbo_bid), ask = Number(r?.nbbo_ask), iv = Number(r?.implied_volatility);
        if (!(bid > 0 && ask >= bid)) continue;
        const mid = (bid + ask) / 2;
        const spreadPct = mid > 0 ? ((ask - bid) / mid) * 100 : 999;
        map.set(k, {
          osi: sym, k, bid, ask, mid, spreadPct,
          iv: Number.isFinite(iv) && iv > 0 ? iv : null,
          oi: Number(r?.open_interest) || 0,
          vol: Number(r?.volume) || 0
        });
      }
      return map;
    };

    const [fMap, bMap] = await Promise.all([fetchCalls(m1.exp), fetchCalls(m2.exp)]);
    let best = null;
    for (const [k, fLeg] of fMap.entries()) {
      const bLeg = bMap.get(k);
      if (!bLeg) continue;
      const dist = Math.abs(k - spot) / spot;
      if (dist > 0.06) continue;
      if (fLeg.oi < 200 || bLeg.oi < 200) continue;
      if (fLeg.spreadPct > 25 || bLeg.spreadPct > 25) continue;
      const calMid = bLeg.mid - fLeg.mid;
      if (calMid < 0.15) continue;
      if (!best || dist < best.dist) best = { dist, k, fLeg, bLeg, calMid };
    }
    if (!best) return null;
    const { k, fLeg, bLeg, calMid } = best;
    const calBid = Math.max(0.01, bLeg.bid - fLeg.ask);
    const calAsk = Math.max(calBid, bLeg.ask - fLeg.bid);
    const calPctOfBack = bLeg.mid > 0 ? Number(((calMid / bLeg.mid) * 100).toFixed(1)) : null;
    const maxLegSpreadPct = Number(Math.max(fLeg.spreadPct, bLeg.spreadPct).toFixed(1));
    const minOi = Math.min(fLeg.oi, bLeg.oi);
    const totalVol = fLeg.vol + bLeg.vol;
    const isElite = calPctOfBack != null && calPctOfBack < 28;
    const erInBack = Number.isFinite(erMs) && erMs > m1.ms && erMs <= m2.ms;
    return {
      pairType: 'M1/M2',
      optSide: 'C',
      strike: k,
      frontExp: m1.exp,
      frontDte: m1.dte,
      backExp: m2.exp,
      backDte: m2.dte,
      frontSymbol: fLeg.osi,
      backSymbol: bLeg.osi,
      calBid: Number(calBid.toFixed(2)),
      calAsk: Number(calAsk.toFixed(2)),
      calMid: Number(calMid.toFixed(2)),
      calPctOfBack,
      frontIvPct: fLeg.iv ? Number((fLeg.iv * 100).toFixed(1)) : null,
      backIvPct: bLeg.iv ? Number((bLeg.iv * 100).toFixed(1)) : null,
      maxLegSpreadPct,
      minOi,
      totalVol,
      erInBack,
      pfNum: isElite ? 26.8 : 6.1,
      pfLabel: isElite ? 'PF 26.8 (Elite Spike)' : 'PF 6.1 (Hi-Vol Spike)',
      winRatePct: isElite ? 87.1 : 74.0,
      medRoiLabel: isElite ? '+28.4% Med' : '+16.0% Med',
      sampleN: isElite ? 85 : 400,
      maxDdLabel: isElite ? '−3.8% DD' : '−15.4% DD',
      avgLossLabel: '−19% Avg Loser',
      exitPlan: 'Unhedged M1/M2 Cal · +35% TP or 7d',
      tsTag: isElite ? '⚡ Elite Vol-Spike Cal (<28%)' : (erInBack ? '⚡ Vol-Spike Cal (ER-Back)' : '⚡ Vol-Spike Cal (Ex-ER)'),
      score: Math.min(100, Math.round((isElite ? 92 : 82) + (minOi >= 1000 ? 4 : 0)))
    };
  }

  /**
   * Pass 2 (Strategy #8 — Macro-Panic Put Credit Spread): Pull live ~21-DTE (14-35 DTE)
   * 30Δ/15Δ Put Credit Spread (width >= $0.50, credit >= $0.15, leg OI >= 200, spread <= 25%).
   */
  async getLiveMacroPanicPutCredit(ticker, spot, nowMs = Date.now()) {
    if (!Number.isFinite(spot) || spot <= 0) return null;
    const enc = encodeURIComponent(ticker);
    const expRes = await this._uwGet(`/api/stock/${enc}/expiry-breakdown`);
    const expList = Array.isArray(expRes?.data) ? expRes.data : (Array.isArray(expRes) ? expRes : []);
    const cands = expList
      .map(x => String(x?.expires || x?.expiry || ''))
      .filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s))
      .map(s => ({ exp: s, dte: Math.round((Date.parse(s) - nowMs) / 86400000), isMonthly: isStandardMonthlyExpiry(s) }))
      .filter(x => x.dte >= 14 && x.dte <= 38)
      .sort((a, b) => {
        const sa = Math.abs(a.dte - 21) - (a.isMonthly ? 5 : 0);
        const sb = Math.abs(b.dte - 21) - (b.isMonthly ? 5 : 0);
        return sa - sb;
      });
    if (!cands.length) return null;
    const choice = cands[0];

    const cRes = await this._uwGet(`/api/stock/${enc}/option-contracts`, { expiry: choice.exp, limit: 500 });
    const rows = Array.isArray(cRes?.data) ? cRes.data : (Array.isArray(cRes) ? cRes : []);
    if (spot < 20 && !isPennyIncrementChain(rows)) return null;
    const puts = [];
    for (const r of rows) {
      const sym = String(r?.option_symbol || '');
      const mm = sym.match(/P(\d{8})$/);
      if (!mm) continue;
      const k = Number(mm[1]) / 1000;
      const bid = Number(r?.nbbo_bid), ask = Number(r?.nbbo_ask), iv = Number(r?.implied_volatility);
      const delta = Number(r?.delta);
      if (!(bid > 0 && ask >= bid && Number.isFinite(delta) && delta < 0)) continue;
      const mid = (bid + ask) / 2;
      const spreadPct = mid > 0 ? ((ask - bid) / mid) * 100 : 999;
      const oi = Number(r?.open_interest) || 0;
      const vol = Number(r?.volume) || 0;
      if (oi < 200 || spreadPct > 25) continue;
      puts.push({ osi: sym, k, bid, ask, mid, spreadPct, iv: Number.isFinite(iv) ? iv : null, delta, absDelta: Math.abs(delta), oi, vol });
    }
    if (puts.length < 2) return null;

    // Pick short leg closest to 30Δ (0.22–0.38) and long leg closest to 15Δ (0.08–0.22) strictly below shortK
    const shortCands = puts.filter(p => p.absDelta >= 0.22 && p.absDelta <= 0.38 && p.k < spot * 1.01)
      .sort((a, b) => Math.abs(a.absDelta - 0.30) - Math.abs(b.absDelta - 0.30));
    if (!shortCands.length) return null;
    const shortLeg = shortCands[0];
    const longCands = puts.filter(p => p.k < shortLeg.k - 0.49 && p.absDelta >= 0.08 && p.absDelta <= 0.22)
      .sort((a, b) => Math.abs(a.absDelta - 0.15) - Math.abs(b.absDelta - 0.15));
    if (!longCands.length) return null;
    const longLeg = longCands[0];

    const width = Number((shortLeg.k - longLeg.k).toFixed(2));
    const creditMid = Number((shortLeg.mid - longLeg.mid).toFixed(2));
    if (width < 0.50 || creditMid < 0.15 || creditMid >= width * 0.85) return null;
    const creditBid = Number(Math.max(0.01, shortLeg.bid - longLeg.ask).toFixed(2));
    const creditAsk = Number(Math.max(creditBid, shortLeg.ask - longLeg.bid).toFixed(2));
    const maxLoss = Number(Math.max(0.20, width - creditMid).toFixed(2));
    const maxRoiPct = Number(((creditMid / maxLoss) * 100).toFixed(1));
    const maxLegSpreadPct = Number(Math.max(shortLeg.spreadPct, longLeg.spreadPct).toFixed(1));
    const minOi = Math.min(shortLeg.oi, longLeg.oi);
    const totalVol = shortLeg.vol + longLeg.vol;

    return {
      expiry: choice.exp,
      dte: choice.dte,
      shortK: shortLeg.k,
      longK: longLeg.k,
      width,
      shortSymbol: shortLeg.osi,
      longSymbol: longLeg.osi,
      shortDelta: Number(shortLeg.delta.toFixed(2)),
      longDelta: Number(longLeg.delta.toFixed(2)),
      shortIvPct: shortLeg.iv ? Number((shortLeg.iv * 100).toFixed(1)) : null,
      creditBid,
      creditAsk,
      creditMid,
      maxLoss,
      maxRoiPct,
      maxLegSpreadPct,
      minOi,
      totalVol,
      pfNum: 3.5,
      pfLabel: 'PF 3.5 (Macro Panic)',
      winRatePct: 88.5,
      medRoiLabel: '+18.7% Med',
      sampleN: 522,
      maxDdLabel: '−16.8% DD (¼ sz)',
      avgLossLabel: '−48% Avg Loser',
      exitPlan: '¼ size (0.5%/$10k max) · +40% TP or 10d',
      score: Math.min(85, Math.round(72 + (maxRoiPct >= 30 ? 4 : 0) + (minOi >= 1000 ? 4 : 0)))
    };
  }

  /**
   * Run one or all strategies using the shared zero-waste waterfall.
   * @param {'deep-contango-25d'|'neg-rate-coiled'|'pre-er-straddle'|'intraday-vol-iv30'|'cheap-time-spread'|'pre-er-calendar'|'vol-spike-calendar'|'macro-panic-put-credit'|'all'} strategyId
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
    const runPreEr = strategyId === 'all' || strategyId === 'pre-er-straddle';
    const runIntradayVol = strategyId === 'all' || strategyId === 'intraday-vol-iv30';
    const runTimeSpread = strategyId === 'all' || strategyId === 'cheap-time-spread';
    const runPreErCal = strategyId === 'all' || strategyId === 'pre-er-calendar';
    const runVolSpikeCal = strategyId === 'all' || strategyId === 'vol-spike-calendar';
    const runMacroPanicPut = strategyId === 'all' || strategyId === 'macro-panic-put-credit';

    // Pass 0: Shared screener
    const allScreener = await this.fetchBroadScreener(forceRefresh);
    const {
      deepContangoPre, negRatePre, preErPre, intradayVolPre,
      timeSpreadPre, preErCalPre, volSpikeCalPre, macroPanicPutPre
    } = prefilterScreenerForStrategies(allScreener, nowMs);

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
        if (m.close < 7 || m.close > 300 || m.iv30 < 0.12 || m.iv30 > 0.70) return null;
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
        const livePx = (Number.isFinite(Number(meta.close)) && Number(meta.close) > 0) ? Number(meta.close) : m.close;
        const metaPrev = Number(meta.prev_close);
        const prevClose = (Number.isFinite(metaPrev) && metaPrev > 0)
          ? metaPrev
          : (m.date === sessionDate ? m.prevClose : m.close);
        const dayHigh = (Number.isFinite(Number(meta.high)) && Number(meta.high) > 0) ? Number(meta.high) : null;
        const dayLow = (Number.isFinite(Number(meta.low)) && Number(meta.low) > 0) ? Number(meta.low) : null;
        const dcVol = classifyDeepContangoVolToday({
          price: livePx,
          prevClose,
          iv30: m.iv30,
          dayHigh,
          dayLow,
          extremeContango
        });

        return {
          ticker: meta.ticker,
          sector: meta.sector || '',
          close: Number(livePx.toFixed(2)),
          prevClose: Number.isFinite(prevClose) ? Number(prevClose.toFixed(2)) : null,
          dayHigh,
          dayLow,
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
          bottomHv,
          ...dcVol
        };
      });

      // Pass 3: Live ~30-DTE (21–45 DTE) 25d skew ONLY for Stage 1 finalists
      const enriched = await mapBatched(stage1, async (c) => {
        const skew = await this.getLive25dSkew(c.ticker, c.nextEr, nowMs, { targetDte: 30, minDte: 21, maxDte: 45 });
        // Require cheap/flat call wing and tradeable liquidity (OI >= 200, spread <= 30%, bid >= $0.15)
        if (skew && !skew.cheapCallWing) return null;
        if (skew && checkOptionLiquidity({ bid: skew.c25Bid, spreadPct: skew.c25SpreadPct, oi: skew.c25Oi, isStraddle: false })) return null;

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
          termLift: c.termLift,
          activeToday: c.activeToday,
          todaySigma: c.todaySigma,
          todayParkRatio: c.todayParkRatio
        });

        const recHedge = (c.extremeContango || c.near52w) ? '-20d/-25d' : '-20d';
        const profile = (c.extremeContango && c.activeToday)
          ? 'Extreme + Active Today'
          : (c.extremeContango ? 'Extreme Contango' : (c.activeToday ? 'Deep + Active Today' : 'Deep Contango'));
        const flags = [
          c.extremeContango ? 'EXTREME' : '',
          c.activeToday ? 'ACTIVE_TODAY' : '',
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
        if (m.close < 7 || m.close > 300 || m.iv30 < 0.15 || m.iv30 > 0.85) return null;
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
        if (skew && checkOptionLiquidity({ bid: skew.c25Bid, spreadPct: skew.c25SpreadPct, oi: skew.c25Oi, isStraddle: false })) return null;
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

    // ---- STRATEGY 3: Pre-ER Free-Gamma Straddle ----
    if (runPreEr) {
      const tEr = Date.now();
      // Pass 1: Historical 2-day variance decomposition + pre-announcement check (daily cached)
      const stage1Er = await mapBatched(preErPre, async (meta) => {
        const [m, erDates] = await Promise.all([
          this.getDailyMetrics(meta.ticker, sessionDate),
          this.getEarningsDates(meta.ticker, sessionDate)
        ]);
        if (!m || m.close < 7 || m.close > 500 || m.iv30 < 0.12 || m.iv30 > 0.85) return null;
        const preAnn = m.preAnnounce !== undefined ? m.preAnnounce : detectPreAnnouncement(m.tailHistory || m.history, 10);
        if (preAnn) return null;

        const decomp = await this.getErDecomposition(meta.ticker, sessionDate, m, erDates);
        if (!decomp || decomp.histErMovePct < 2.0) return null;

        const nextEr = meta.next_earnings_date;
        const daysToEr = Math.round((Date.parse(nextEr) - nowMs) / 86400000);
        if (!Number.isFinite(daysToEr) || daysToEr < 14 || daysToEr > 55) return null;

        const avgOptVol = Math.round((Number(meta.avg_30_day_call_volume) || 0) + (Number(meta.avg_30_day_put_volume) || 0));
        return {
          ticker: meta.ticker,
          sector: meta.sector || '',
          close: Number(m.close.toFixed(2)),
          avgOptVol,
          ret20Pct: Number((m.ret20 * 100).toFixed(1)),
          iv30Pct: Number((m.iv30 * 100).toFixed(1)),
          ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : null,
          termRatio: Number.isFinite(m.termRatio) ? Number(m.termRatio.toFixed(2)) : null,
          nextEr,
          daysToEr,
          m,
          decomp
        };
      });

      // Pass 2: Live post-ER ATM straddle + pre-ER live base vol strip
      const enrichedEr = await mapBatched(stage1Er, async (c) => {
        const strd = await this.getLiveErStraddle(c.ticker, c.close, c.nextEr, nowMs);
        if (!strd) return null;
        if (checkOptionLiquidity({ spreadPct: strd.spreadPct, oi: strd.oi, isStraddle: true })) return null;

        // Resolve live base vol: pre-ER expiry IV preferred; else ex-ER IV30 (>=30d) or pre-window IV30
        let liveBaseVol = strd.liveBaseVol;
        if (!Number.isFinite(liveBaseVol) || liveBaseVol <= 0) {
          if (c.daysToEr >= 30) {
            liveBaseVol = c.m.iv30;
          } else {
            const histTail = c.m.tailHistory || c.m.history || [];
            const lookbackIdx = Math.max(0, histTail.length - 1 - Math.max(1, Math.round((34 - c.daysToEr) / 1.4)));
            liveBaseVol = histTail[lookbackIdx]?.iv30 || c.m.iv30;
          }
        }

        const baseDaysTotal = Math.max(1, strd.dte - 2);
        const postErBaseDays = Math.max(1, (strd.postErDays || 5) - 1);
        const estPreErStraddlePct = 0.79788456 * Math.sqrt(c.decomp.estVarEvent + liveBaseVol * liveBaseVol * (postErBaseDays / 365)) * 100;
        if (!Number.isFinite(estPreErStraddlePct) || estPreErStraddlePct <= 0) return null;

        const carryRatio = strd.straddlePct / estPreErStraddlePct;
        const baseRatio = c.decomp.histBaseVol > 0 ? liveBaseVol / c.decomp.histBaseVol : NaN;
        const preErCls = classifyPreErTier({
          daysToEr: c.daysToEr,
          carryRatio,
          baseRatio,
          baseVol: liveBaseVol,
          above50: c.m.above50,
          ivPct1y: c.m.ivPct1y
        });
        if (!preErCls) return null;

        const totVarLive = Math.pow((strd.straddlePct / 100) / 0.79788456, 2);
        const liveErVar = Math.max(0, totVarLive - liveBaseVol * liveBaseVol * (baseDaysTotal / 365));
        const liveErMovePct = 0.79788456 * Math.sqrt(liveErVar) * 100;

        const elitePf5 = preErCls.elite;
        const score = scorePreErStraddle({
          daysToEr: c.daysToEr,
          carryRatio,
          baseRatio,
          baseVol: liveBaseVol,
          above50: c.m.above50,
          realizedVsImplied: c.decomp.realizedVsImplied,
          spreadPct: strd.spreadPct
        });

        const flags = [
          c.m.above50 === false ? 'BELOW_50DMA' : '',
          liveBaseVol <= 0.45 ? 'CALM_BASE_VOL' : '',
          elitePf5 ? 'PF13_ELITE' : 'PF10_CORE_V2',
          carryRatio <= 1.00 ? 'FREE_GAMMA' : '',
          c.daysToEr >= 30 ? 'E40' : 'E20'
        ].filter(Boolean);

        return {
          ticker: c.ticker,
          sector: c.sector,
          close: c.close,
          above50: c.m.above50,
          avgOptVol: c.avgOptVol,
          ret20Pct: c.ret20Pct,
          iv30Pct: c.iv30Pct,
          ivPct1y: c.ivPct1y,
          termRatio: c.termRatio,
          nextEr: c.nextEr,
          daysToEr: c.daysToEr,
          expiry: strd.expiry,
          dte: strd.dte,
          postErDays: strd.postErDays,
          straddleK: strd.strike,
          straddleBid: strd.bid,
          straddleAsk: strd.ask,
          straddleMid: strd.mid,
          straddleSpreadPct: strd.spreadPct,
          straddleVol: strd.vol,
          straddleOi: strd.oi,
          straddlePct: strd.straddlePct,
          estPreErPct: Number(estPreErStraddlePct.toFixed(2)),
          carryRatio: Number(carryRatio.toFixed(2)),
          liveBaseVolPct: Number((liveBaseVol * 100).toFixed(1)),
          histBaseVolPct: Number((c.decomp.histBaseVol * 100).toFixed(1)),
          baseRatio: Number.isFinite(baseRatio) ? Number(baseRatio.toFixed(2)) : null,
          liveErMovePct: Number(liveErMovePct.toFixed(1)),
          histErMovePct: Number(c.decomp.histErMovePct.toFixed(1)),
          medRealErMovePct: Number(c.decomp.medRealErMovePct.toFixed(1)),
          quartersUsed: c.decomp.quartersUsed,
          // Compatibility aliases for All Strategies combined view
          c25K: strd.strike,
          c25Bid: strd.bid,
          c25Ask: strd.ask,
          c25Mid: strd.mid,
          c25SpreadPct: strd.spreadPct,
          c25Vol: strd.vol,
          c25Oi: strd.oi,
          c25IV: strd.atmIv ? Number((strd.atmIv * 100).toFixed(1)) : null,
          ...preErCls,
          elitePf5,
          recHedge: 'EOD Δ (≥0.15) · +40–50% TP',
          profile: `${preErCls.tier} · ${preErCls.pfLabel}`,
          flags,
          score
        };
      });

      enrichedEr.sort((a, b) =>
        (b.score - a.score) ||
        ((a.carryRatio ?? 99) - (b.carryRatio ?? 99)) ||
        ((a.baseRatio ?? 99) - (b.baseRatio ?? 99))
      );

      results['pre-er-straddle'] = {
        id: 'pre-er-straddle',
        ranAt: Date.now(),
        durationMs: Date.now() - tEr,
        funnel: {
          screenerTotal: allScreener.length,
          pass0Pre: preErPre.length,
          pass1Decomp: stage1Er.length,
          finalCount: enrichedEr.length
        },
        rows: enrichedEr
      };
    }

    // ---- STRATEGY 4: Intraday Vol / IV30 Dislocation ----
    if (runIntradayVol) {
      const tPark = Date.now();
      const stage1Park = await mapBatched(intradayVolPre, async (meta) => {
        const [m, parkStats] = await Promise.all([
          this.getDailyMetrics(meta.ticker, sessionDate),
          this.getParkinsonStats(meta.ticker, sessionDate)
        ]);
        const trimPark20 = parkStats?.trimPark20;
        if (!m || !Number.isFinite(trimPark20) || trimPark20 <= 0) return null;
        if (m.close < 7 || m.close > 1000 || m.iv30 < 0.12 || m.iv30 > 1.20) return null;

        const parkIvRatio = trimPark20 / m.iv30;
        if (!isIntradayVolQualifying({ parkIvRatio, termRatio: m.termRatio, ivPct1y: m.ivPct1y, iv30: m.iv30 })) return null;

        const avgOptVol = Math.round((Number(meta.avg_30_day_call_volume) || 0) + (Number(meta.avg_30_day_put_volume) || 0));
        return {
          ticker: meta.ticker,
          sector: meta.sector || '',
          close: Number(m.close.toFixed(2)),
          avgOptVol,
          ret20Pct: Number((m.ret20 * 100).toFixed(1)),
          iv30Pct: Number((m.iv30 * 100).toFixed(1)),
          ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : null,
          termRatio: Number.isFinite(m.termRatio) ? Number(m.termRatio.toFixed(2)) : null,
          trimParkPct: Number((trimPark20 * 100).toFixed(1)),
          park10Pct: Number.isFinite(parkStats?.park10) ? Number((parkStats.park10 * 100).toFixed(1)) : null,
          park5Pct: Number.isFinite(parkStats?.park5) ? Number((parkStats.park5 * 100).toFixed(1)) : null,
          park10Ratio: Number.isFinite(parkStats?.park10Ratio) ? Number(parkStats.park10Ratio.toFixed(2)) : null,
          park5Ratio: Number.isFinite(parkStats?.park5Ratio) ? Number(parkStats.park5Ratio.toFixed(2)) : null,
          volAccel10: Boolean(parkStats?.volAccel10),
          volAccel5: Boolean(parkStats?.volAccel5),
          volAccel: Boolean(parkStats?.volAccel),
          parkIvRatio: Number(parkIvRatio.toFixed(2)),
          above50: m.above50,
          nextEr: meta.next_earnings_date || 'N/A'
        };
      });

      const enrichedPark = await mapBatched(stage1Park, async (c) => {
        const strd = await this.getLiveAtmStraddle50(c.ticker, c.close, c.nextEr, nowMs);
        if (!strd) return null;
        if (checkOptionLiquidity({ spreadPct: strd.spreadPct, oi: strd.oi, isStraddle: true })) return null;
        // Verify the chosen expiry's actual ATM IV stays within the v2 sweet spot (not marked way above TrimHV20 or post-blowoff >=1.20x)
        const trimParkDec = c.trimParkPct / 100;
        const strdParkRatio = (Number.isFinite(strd.atmIv) && strd.atmIv > 0)
          ? trimParkDec / strd.atmIv
          : c.parkIvRatio;
        if (Number.isFinite(strd.atmIv) && strd.atmIv > 0 && (strdParkRatio < 0.82 || strdParkRatio >= 1.20)) return null;

        const ivPctDec = c.ivPct1y != null ? c.ivPct1y / 100 : null;
        const iv30Dec = c.iv30Pct != null ? c.iv30Pct / 100 : null;
        const elitePf10 = isIntradayVolElitePf10({ parkIvRatio: c.parkIvRatio, termRatio: c.termRatio, ivPct1y: ivPctDec ?? 0.20, above50: c.above50 });
        const score = scoreIntradayVol({
          parkIvRatio: c.parkIvRatio,
          termRatio: c.termRatio,
          ivPct1y: ivPctDec,
          above50: c.above50,
          iv30: iv30Dec,
          spreadPct: strd.spreadPct,
          volAccel: c.volAccel,
          volAccel5: c.volAccel5,
          volAccel10: c.volAccel10
        });

        const flags = [
          c.volAccel ? 'VOL_ACCEL' : '',
          c.above50 === false ? 'BELOW_50DMA' : '',
          elitePf10 ? 'PF11_ELITE' : 'PF10_CORE',
          c.termRatio != null && c.termRatio <= 0.85 ? 'DEEP_CONTANGO' : '',
          c.ivPct1y != null && c.ivPct1y <= 20 ? 'LOW_IV_PCT' : ''
        ].filter(Boolean);

        return {
          ...c,
          strdParkRatio: Number(strdParkRatio.toFixed(2)),
          expiry: strd.expiry,
          dte: strd.dte,
          preErExp: strd.preErExp,
          straddleK: strd.strike,
          straddleBid: strd.bid,
          straddleAsk: strd.ask,
          straddleMid: strd.mid,
          straddleSpreadPct: strd.spreadPct,
          straddleVol: strd.vol,
          straddleOi: strd.oi,
          straddlePct: strd.straddlePct,
          // Compatibility aliases for All Strategies combined view
          c25K: strd.strike,
          c25Bid: strd.bid,
          c25Ask: strd.ask,
          c25Mid: strd.mid,
          c25SpreadPct: strd.spreadPct,
          c25Vol: strd.vol,
          c25Oi: strd.oi,
          c25IV: strd.atmIv ? Number((strd.atmIv * 100).toFixed(1)) : null,
          elitePf10,
          recHedge: 'EOD Δ · +25% TP',
          profile: c.above50 === false
            ? 'Pullback PF 60+ · 88% Win'
            : (elitePf10 ? 'Elite PF 11.8 · 79% Win' : 'Core PF 10.8 · 80% Win'),
          flags,
          score
        };
      });

      enrichedPark.sort((a, b) =>
        (b.score - a.score) ||
        ((b.parkIvRatio ?? 0) - (a.parkIvRatio ?? 0)) ||
        ((a.termRatio ?? 99) - (b.termRatio ?? 99))
      );

      results['intraday-vol-iv30'] = {
        id: 'intraday-vol-iv30',
        ranAt: Date.now(),
        durationMs: Date.now() - tPark,
        funnel: {
          screenerTotal: allScreener.length,
          pass0Pre: intradayVolPre.length,
          pass1Parkinson: stage1Park.length,
          finalCount: enrichedPark.length
        },
        rows: enrichedPark
      };
    }

    // ---- STRATEGY 5: Cheap Time Spreads (M1/M2 & M2/M3) ----
    if (runTimeSpread) {
      const tTs = Date.now();
      // Prioritize top 100 most-backwardated/flattest liquid $20-$300 names
      const tsSorted = [...timeSpreadPre]
        .sort((a, b) => {
          const ta = (Number(a.volatility_90) > 0) ? (Number(a.iv30d) / Number(a.volatility_90)) : 0;
          const tb = (Number(b.volatility_90) > 0) ? (Number(b.iv30d) / Number(b.volatility_90)) : 0;
          return tb - ta;
        })
        .slice(0, 65);

      const enrichedTs = await mapBatched(tsSorted, async (meta) => {
        const m = await this.getDailyMetrics(meta.ticker, sessionDate);
        if (!m || m.close < 7 || m.close > 300 || m.iv30 < 0.12 || m.iv30 > 1.00) return null;
        const baseVol = Number.isFinite(m.medIv90) && m.medIv90 > 0 ? m.medIv90 : m.iv90;
        const nextEr = meta.next_earnings_date || 'N/A';
        const hvIvRatio = (Number.isFinite(m.hv20) && m.iv30 > 0) ? (m.hv20 / m.iv30) : null;
        const absRet20 = Number.isFinite(m.ret20) ? Math.abs(m.ret20) : null;
        const ts = await this.getLiveTimeSpreads(meta.ticker, m.close, nextEr, baseVol, nowMs, {
          hvIvRatio,
          iv30: m.iv30,
          absRet20
        });
        if (!ts) return null;

        const avgOptVol = Math.round((Number(meta.avg_30_day_call_volume) || 0) + (Number(meta.avg_30_day_put_volume) || 0));
        const industry = meta.industry_type || meta.industry || '';
        const isBiotech = isBiotechIndustry(meta.sector, industry);
        return {
          ticker: meta.ticker,
          sector: meta.sector || '',
          industry,
          isBiotech,
          close: Number(m.close.toFixed(2)),
          avgOptVol,
          ret20Pct: Number((m.ret20 * 100).toFixed(1)),
          iv30Pct: Number((m.iv30 * 100).toFixed(1)),
          ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : null,
          termRatio: Number.isFinite(m.termRatio) ? Number(m.termRatio.toFixed(2)) : null,
          nextEr,
          ...ts,
          // Compatibility aliases for All Strategies combined view
          c25K: ts.strike,
          c25Bid: ts.calBid,
          c25Ask: ts.calAsk,
          c25Mid: ts.calMid,
          c25SpreadPct: ts.maxLegSpreadPct,
          c25Vol: ts.totalVol,
          c25Oi: ts.minOi,
          c25IV: ts.backIvRawPct ?? ts.backIvPct,
          recHedge: ts.exitPlan,
          profile: `${ts.tsTag} · ${ts.pfLabel}`,
          flags: [ts.tsTag, ts.pfLabel, ts.divAdjusted ? 'PUT_DIV_SAFE' : ''].filter(Boolean)
        };
      });

      enrichedTs.sort((a, b) =>
        (b.score - a.score) ||
        ((b.pfNum ?? 0) - (a.pfNum ?? 0)) ||
        ((a.calPctOfBack ?? 99) - (b.calPctOfBack ?? 99))
      );

      results['cheap-time-spread'] = {
        id: 'cheap-time-spread',
        ranAt: Date.now(),
        durationMs: Date.now() - tTs,
        funnel: {
          screenerTotal: allScreener.length,
          pass0Pre: timeSpreadPre.length,
          pass1Checked: tsSorted.length,
          finalCount: enrichedTs.length
        },
        rows: enrichedTs
      };
    }

    // ---- STRATEGY 6: Pre-ER Earnings Calendar (Forward Vol) ----
    if (runPreErCal) {
      const tErc = Date.now();
      // Prioritize top 100 liquid zero-dividend names with ER in 15-95d
      const ercSorted = [...preErCalPre]
        .sort((a, b) => {
          const va = (Number(a.avg_30_day_call_volume) || 0) + (Number(a.avg_30_day_put_volume) || 0);
          const vb = (Number(b.avg_30_day_call_volume) || 0) + (Number(b.avg_30_day_put_volume) || 0);
          return vb - va;
        })
        .slice(0, 100);

      const enrichedErc = await mapBatched(ercSorted, async (meta) => {
        const m = await this.getDailyMetrics(meta.ticker, sessionDate);
        if (!m || m.close < 7 || m.close > 300 || m.iv30 < 0.12 || m.iv30 > 1.00) return null;
        const nextEr = meta.next_earnings_date || 'N/A';
        if (nextEr === 'N/A') return null;
        const erDates = await this.getEarningsDates(meta.ticker, sessionDate);
        const erDecomp = await this.getErDecomposition(meta.ticker, sessionDate, m, erDates);
        if (!erDecomp || erDecomp.nCleanCycles < 3) return null;

        const cal = await this.getLivePreErCalendar(meta.ticker, m.close, nextEr, erDecomp, nowMs);
        if (!cal) return null;

        const avgOptVol = Math.round((Number(meta.avg_30_day_call_volume) || 0) + (Number(meta.avg_30_day_put_volume) || 0));
        const industry = meta.industry_type || meta.industry || '';
        const isBiotech = isBiotechIndustry(meta.sector, industry);
        const daysToEr = Math.round((Date.parse(nextEr) - nowMs) / 86400000);
        return {
          ticker: meta.ticker,
          sector: meta.sector || '',
          industry,
          isBiotech,
          close: Number(m.close.toFixed(2)),
          avgOptVol,
          ret20Pct: Number((m.ret20 * 100).toFixed(1)),
          iv30Pct: Number((m.iv30 * 100).toFixed(1)),
          ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : null,
          termRatio: Number.isFinite(m.termRatio) ? Number(m.termRatio.toFixed(2)) : null,
          nextEr,
          daysToEr,
          nCleanCycles: erDecomp.nCleanCycles,
          ...cal,
          // Compatibility aliases for All Strategies combined view
          c25K: cal.strike,
          c25Bid: cal.calBid,
          c25Ask: cal.calAsk,
          c25Mid: cal.calMid,
          c25SpreadPct: cal.maxLegSpreadPct,
          c25Vol: cal.totalVol,
          c25Oi: cal.minOi,
          c25IV: cal.backIvRawPct ?? cal.backIvPct,
          recHedge: cal.exitPlan,
          profile: `${cal.calTag} · ${cal.pfLabel}`,
          flags: [cal.calTag, cal.pfLabel].filter(Boolean)
        };
      });

      enrichedErc.sort((a, b) =>
        (b.score - a.score) ||
        ((b.pfNum ?? 0) - (a.pfNum ?? 0)) ||
        ((a.fwdVolRatio ?? 99) - (b.fwdVolRatio ?? 99))
      );

      results['pre-er-calendar'] = {
        id: 'pre-er-calendar',
        ranAt: Date.now(),
        durationMs: Date.now() - tErc,
        funnel: {
          screenerTotal: allScreener.length,
          pass0Pre: preErCalPre.length,
          pass1Checked: ercSorted.length,
          finalCount: enrichedErc.length
        },
        rows: enrichedErc
      };
    }

    // ---- STRATEGY 7: Vol-Spike Backwardation Calendar (High-Vol, Ex-Bio/MedTech) ----
    if (runVolSpikeCal) {
      const tVsc = Date.now();
      const vscSorted = [...volSpikeCalPre]
        .sort((a, b) => {
          const va = (Number(a.avg_30_day_call_volume) || 0) + (Number(a.avg_30_day_put_volume) || 0);
          const vb = (Number(b.avg_30_day_call_volume) || 0) + (Number(b.avg_30_day_put_volume) || 0);
          return vb - va;
        })
        .slice(0, 80);

      const enrichedVsc = await mapBatched(vscSorted, async (meta) => {
        const m = await this.getDailyMetrics(meta.ticker, sessionDate);
        if (!m || m.close < 7 || m.close > 300 || m.iv30 < 0.15 || m.iv30 > 1.50) return null;
        if (!Number.isFinite(m.termRatio) || m.termRatio < 1.20) return null;
        if (!Number.isFinite(m.dIv3) || m.dIv3 < 0.08) return null;
        if (!Number.isFinite(m.medIv30) || m.medIv30 <= 0 || (m.iv30 / m.medIv30) < 1.30) return null;

        // Verify >5d post-last-ER (non-earnings shock)
        const erDates = await this.getEarningsDates(meta.ticker, sessionDate);
        if (Array.isArray(erDates) && erDates.length) {
          const recentPast = erDates.filter(d => Date.parse(d) <= nowMs).sort().pop();
          if (recentPast) {
            const dLast = (nowMs - Date.parse(recentPast)) / 86400000;
            if (dLast <= 5) return null;
          }
        }

        const nextEr = meta.next_earnings_date || 'N/A';
        const cal = await this.getLiveVolSpikeCalendar(meta.ticker, m.close, nextEr, nowMs);
        if (!cal) return null;

        const avgOptVol = Math.round((Number(meta.avg_30_day_call_volume) || 0) + (Number(meta.avg_30_day_put_volume) || 0));
        const industry = meta.industry_type || meta.industry || '';
        const isBiotech = isBiotechIndustry(meta.sector, industry, meta.ticker);
        const daysToEr = nextEr !== 'N/A' ? Math.round((Date.parse(nextEr) - nowMs) / 86400000) : null;
        const dIv3Pts = Number((m.dIv3 * 100).toFixed(1));
        const ivVsMed = Number((m.iv30 / m.medIv30).toFixed(2));
        return {
          ticker: meta.ticker,
          sector: meta.sector || '',
          industry,
          isBiotech,
          close: Number(m.close.toFixed(2)),
          avgOptVol,
          ret10Pct: Number.isFinite(m.ret10) ? Number((m.ret10 * 100).toFixed(1)) : null,
          ret20Pct: Number((m.ret20 * 100).toFixed(1)),
          iv30Pct: Number((m.iv30 * 100).toFixed(1)),
          ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : null,
          termRatio: Number(m.termRatio.toFixed(2)),
          dIv3Pts,
          ivVsMed,
          nextEr,
          daysToEr,
          ...cal,
          // Compatibility aliases for All Strategies combined view
          c25K: cal.strike,
          c25Bid: cal.calBid,
          c25Ask: cal.calAsk,
          c25Mid: cal.calMid,
          c25SpreadPct: cal.maxLegSpreadPct,
          c25Vol: cal.totalVol,
          c25Oi: cal.minOi,
          c25IV: cal.backIvPct,
          recHedge: cal.exitPlan,
          profile: `${cal.tsTag} · +${dIv3Pts}v (3d) · ${cal.pfLabel}`,
          flags: [cal.tsTag, `3d +${dIv3Pts}v`, cal.pfLabel].filter(Boolean)
        };
      });

      enrichedVsc.sort((a, b) => (b.score - a.score) || ((b.pfNum ?? 0) - (a.pfNum ?? 0)) || ((b.dIv3Pts ?? 0) - (a.dIv3Pts ?? 0)));

      results['vol-spike-calendar'] = {
        id: 'vol-spike-calendar',
        ranAt: Date.now(),
        durationMs: Date.now() - tVsc,
        funnel: {
          screenerTotal: allScreener.length,
          pass0Pre: volSpikeCalPre.length,
          pass1Checked: vscSorted.length,
          finalCount: enrichedVsc.length
        },
        rows: enrichedVsc
      };
    }

    // ---- STRATEGY 8: Macro-Panic Put Credit Spread (High-Vol, SPY IV30 >= 18% gate, Ex-Bio/MedTech) ----
    if (runMacroPanicPut) {
      const tMpp = Date.now();
      const spyMetrics = await this.getDailyMetrics('SPY', sessionDate);
      const spyIv30 = spyMetrics?.iv30 ?? NaN;
      const macroGateActive = Number.isFinite(spyIv30) && spyIv30 >= 0.18;

      let enrichedMpp = [];
      let checkedCount = 0;
      if (macroGateActive) {
        const mppSorted = [...macroPanicPutPre]
          .sort((a, b) => {
            const va = (Number(a.avg_30_day_call_volume) || 0) + (Number(a.avg_30_day_put_volume) || 0);
            const vb = (Number(b.avg_30_day_call_volume) || 0) + (Number(b.avg_30_day_put_volume) || 0);
            return vb - va;
          })
          .slice(0, 80);
        checkedCount = mppSorted.length;

        enrichedMpp = await mapBatched(mppSorted, async (meta) => {
          const m = await this.getDailyMetrics(meta.ticker, sessionDate);
          if (!m || m.close < 7 || m.close > 300 || m.iv30 < 0.20 || m.iv30 > 1.50) return null;
          if (!Number.isFinite(m.ret10) || m.ret10 > -0.10) return null;
          if (!Number.isFinite(m.ivPct1y) || m.ivPct1y < 0.75) return null;
          if (!Number.isFinite(m.termRatio) || m.termRatio < 1.05) return null;

          const ps = await this.getLiveMacroPanicPutCredit(meta.ticker, m.close, nowMs);
          if (!ps) return null;

          const avgOptVol = Math.round((Number(meta.avg_30_day_call_volume) || 0) + (Number(meta.avg_30_day_put_volume) || 0));
          const industry = meta.industry_type || meta.industry || '';
          const isBiotech = isBiotechIndustry(meta.sector, industry, meta.ticker);
          const nextEr = meta.next_earnings_date || 'N/A';
          const daysToEr = nextEr !== 'N/A' ? Math.round((Date.parse(nextEr) - nowMs) / 86400000) : null;
          const ret10Pct = Number((m.ret10 * 100).toFixed(1));
          return {
            ticker: meta.ticker,
            sector: meta.sector || '',
            industry,
            isBiotech,
            close: Number(m.close.toFixed(2)),
            avgOptVol,
            ret10Pct,
            ret20Pct: Number((m.ret20 * 100).toFixed(1)),
            iv30Pct: Number((m.iv30 * 100).toFixed(1)),
            ivPct1y: Math.round(m.ivPct1y * 100),
            termRatio: Number(m.termRatio.toFixed(2)),
            spyIv30Pct: Number((spyIv30 * 100).toFixed(1)),
            nextEr,
            daysToEr,
            ...ps,
            // Compatibility aliases for All Strategies combined view
            c25K: `${ps.shortK}/${ps.longK}P`,
            c25Bid: ps.creditBid,
            c25Ask: ps.creditAsk,
            c25Mid: ps.creditMid,
            c25SpreadPct: ps.maxLegSpreadPct,
            c25Vol: ps.totalVol,
            c25Oi: ps.minOi,
            c25IV: ps.shortIvPct,
            recHedge: ps.exitPlan,
            profile: `30Δ/15Δ Put Cr · 10d ${ret10Pct}% · ${ps.pfLabel}`,
            flags: [`SPY IV ${(spyIv30 * 100).toFixed(1)}%`, `10d ${ret10Pct}%`, ps.pfLabel].filter(Boolean)
          };
        });

        enrichedMpp.sort((a, b) => (b.score - a.score) || ((a.ret10Pct ?? 0) - (b.ret10Pct ?? 0)));
      }

      results['macro-panic-put-credit'] = {
        id: 'macro-panic-put-credit',
        ranAt: Date.now(),
        durationMs: Date.now() - tMpp,
        macroGateActive,
        spyIv30Pct: Number.isFinite(spyIv30) ? Number((spyIv30 * 100).toFixed(1)) : null,
        funnel: {
          screenerTotal: allScreener.length,
          pass0Pre: macroPanicPutPre.length,
          pass1Checked: checkedCount,
          finalCount: enrichedMpp.length
        },
        rows: enrichedMpp
      };
    }

    const scanH30 = getHolidayVolMultiplier(sessionDate, 30);
    for (const [sid, res] of Object.entries(results)) {
      if (Array.isArray(res?.rows)) {
        for (const r of res.rows) {
          r.holidayDaysLost30 = scanH30.holidayDaysLost;
          r.holidayAdj30Pct = Number(((scanH30.mult - 1) * 100).toFixed(1));
          attachUnifiedRank(sid, r);
        }
        res.rows.sort((a, b) => (b.rankScore - a.rankScore) || (b.score - a.score));
      }
    }

    return results;
  }

  /**
   * Lightweight single-ticker live refresh: re-fetches live quote, live IV30/IV90,
   * live option market (25d call skew, ATM straddle, time spread, or borrow rate) and re-validates all strategy rules.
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
    this._clearShortChainCacheForTicker(sym);

    // Strategy 7: vol-spike-calendar dedicated live refresh
    if (strategyId === 'vol-spike-calendar') {
      const [stateRes, interpRes, infoRes, m] = await Promise.all([
        this._uwGet(`/api/stock/${enc}/stock-state`),
        this._uwGet(`/api/stock/${enc}/interpolated-iv`),
        this._uwGet(`/api/stock/${enc}/info`),
        this.getDailyMetrics(sym, sessionDate)
      ]);
      if (!m) return { stillValid: false, reasons: ['Insufficient volatility history'] };
      const infoObj = infoRes?.data || infoRes || {};
      const sector = infoObj.sector || existingRow?.sector || '';
      const industry = infoObj.industry_type || existingRow?.industry || '';
      if (isBiotechIndustry(sector, industry, sym)) {
        return { stillValid: false, reasons: ['Biotech / Pharma / MedTech excluded (FDA binary risk)'] };
      }
      if (infoObj.has_dividend === true) {
        return { stillValid: false, reasons: ['Dividend-paying stock (excluded from Vol-Spike Calendar)'] };
      }
      const stateObj = stateRes?.data || stateRes || {};
      const livePxRaw = Number(stateObj.close ?? stateObj.price ?? stateObj.last);
      const liveClose = Number.isFinite(livePxRaw) && livePxRaw > 0 ? livePxRaw : m.close;
      const { liveIv30, liveIv90 } = extractHolidayAdjIv(interpRes, sessionDate, m.iv30, m.iv90);
      const liveTermRatio = (liveIv30 > 0 && liveIv90 > 0) ? liveIv30 / liveIv90 : m.termRatio;
      const nextEr = (infoObj.next_earnings_date && /^\d{4}-\d{2}-\d{2}/.test(String(infoObj.next_earnings_date)))
        ? String(infoObj.next_earnings_date).slice(0, 10)
        : (existingRow?.nextEr || 'N/A');
      const reasons = [];
      if (liveClose < 7 || liveClose > 300) reasons.push(`Price $${liveClose.toFixed(2)} outside $7–$300`);
      if (!Number.isFinite(liveTermRatio) || liveTermRatio < 1.20) reasons.push(`Backwardation ${Number.isFinite(liveTermRatio) ? liveTermRatio.toFixed(2) : 'N/A'} < 1.20`);
      if (!Number.isFinite(m.dIv3) || m.dIv3 < 0.08) reasons.push(`3d ΔIV30 ${Number.isFinite(m.dIv3) ? (m.dIv3 * 100).toFixed(1) : 'N/A'} pts < +8 pts`);
      const cal = reasons.length === 0 ? await this.getLiveVolSpikeCalendar(sym, liveClose, nextEr, nowMs) : null;
      if (reasons.length === 0 && !cal) reasons.push('No qualifying M1/M2 ATM Call Calendar (OI >= 200, mid >= $0.15, ex-ER front)');
      if (reasons.length > 0) return { stillValid: false, reasons };

      const dIv3Pts = Number((m.dIv3 * 100).toFixed(1));
      const updated = {
        ...(existingRow || {}),
        ticker: sym, sector, industry, isBiotech: false,
        close: Number(liveClose.toFixed(2)),
        iv30Pct: Number((liveIv30 * 100).toFixed(1)),
        termRatio: Number(liveTermRatio.toFixed(2)),
        dIv3Pts, nextEr,
        daysToEr: nextEr !== 'N/A' ? Math.round((Date.parse(nextEr) - nowMs) / 86400000) : null,
        ...cal,
        c25K: cal.strike, c25Bid: cal.calBid, c25Ask: cal.calAsk, c25Mid: cal.calMid,
        c25SpreadPct: cal.maxLegSpreadPct, c25Vol: cal.totalVol, c25Oi: cal.minOi,
        c25IV: cal.backIvPct, recHedge: cal.exitPlan,
        profile: `${cal.tsTag} · +${dIv3Pts}v (3d) · ${cal.pfLabel}`,
        flags: [cal.tsTag, `3d +${dIv3Pts}v`, cal.pfLabel].filter(Boolean),
        refreshedAt: Date.now()
      };
      attachUnifiedRank('vol-spike-calendar', updated);
      return { stillValid: true, row: updated };
    }

    // Strategy 8: macro-panic-put-credit dedicated live refresh
    if (strategyId === 'macro-panic-put-credit') {
      const [stateRes, interpRes, infoRes, m, spyM] = await Promise.all([
        this._uwGet(`/api/stock/${enc}/stock-state`),
        this._uwGet(`/api/stock/${enc}/interpolated-iv`),
        this._uwGet(`/api/stock/${enc}/info`),
        this.getDailyMetrics(sym, sessionDate),
        this.getDailyMetrics('SPY', sessionDate)
      ]);
      if (!m) return { stillValid: false, reasons: ['Insufficient volatility history'] };
      const infoObj = infoRes?.data || infoRes || {};
      const sector = infoObj.sector || existingRow?.sector || '';
      const industry = infoObj.industry_type || existingRow?.industry || '';
      if (isBiotechIndustry(sector, industry, sym)) {
        return { stillValid: false, reasons: ['Biotech / Pharma / MedTech excluded (FDA binary risk)'] };
      }
      const spyIv30 = spyM?.iv30 ?? NaN;
      const reasons = [];
      if (!Number.isFinite(spyIv30) || spyIv30 < 0.18) reasons.push(`Macro gate inactive: SPY IV30 ${Number.isFinite(spyIv30) ? (spyIv30 * 100).toFixed(1) + '%' : 'N/A'} < 18%`);
      const stateObj = stateRes?.data || stateRes || {};
      const livePxRaw = Number(stateObj.close ?? stateObj.price ?? stateObj.last);
      const liveClose = Number.isFinite(livePxRaw) && livePxRaw > 0 ? livePxRaw : m.close;
      const { liveIv30, liveIv90 } = extractHolidayAdjIv(interpRes, sessionDate, m.iv30, m.iv90);
      const liveTermRatio = (liveIv30 > 0 && liveIv90 > 0) ? liveIv30 / liveIv90 : m.termRatio;
      if (liveClose < 7 || liveClose > 300) reasons.push(`Price $${liveClose.toFixed(2)} outside $7–$300`);
      if (!Number.isFinite(m.ret10) || m.ret10 > -0.10) reasons.push(`10d return ${Number.isFinite(m.ret10) ? (m.ret10 * 100).toFixed(1) + '%' : 'N/A'} > −10%`);
      if (!Number.isFinite(liveTermRatio) || liveTermRatio < 1.05) reasons.push(`Backwardation ${Number.isFinite(liveTermRatio) ? liveTermRatio.toFixed(2) : 'N/A'} < 1.05`);
      const ps = reasons.length === 0 ? await this.getLiveMacroPanicPutCredit(sym, liveClose, nowMs) : null;
      if (reasons.length === 0 && !ps) reasons.push('No qualifying 21-DTE 30Δ/15Δ Put Credit Spread (OI >= 200, credit >= $0.15)');
      if (reasons.length > 0) return { stillValid: false, reasons };

      const ret10Pct = Number((m.ret10 * 100).toFixed(1));
      const updated = {
        ...(existingRow || {}),
        ticker: sym, sector, industry, isBiotech: false,
        close: Number(liveClose.toFixed(2)),
        ret10Pct,
        iv30Pct: Number((liveIv30 * 100).toFixed(1)),
        termRatio: Number(liveTermRatio.toFixed(2)),
        spyIv30Pct: Number((spyIv30 * 100).toFixed(1)),
        ...ps,
        c25K: `${ps.shortK}/${ps.longK}P`, c25Bid: ps.creditBid, c25Ask: ps.creditAsk, c25Mid: ps.creditMid,
        c25SpreadPct: ps.maxLegSpreadPct, c25Vol: ps.totalVol, c25Oi: ps.minOi,
        c25IV: ps.shortIvPct, recHedge: ps.exitPlan,
        profile: `30Δ/15Δ Put Cr · 10d ${ret10Pct}% · ${ps.pfLabel}`,
        flags: [`SPY IV ${(spyIv30 * 100).toFixed(1)}%`, `10d ${ret10Pct}%`, ps.pfLabel].filter(Boolean),
        refreshedAt: Date.now()
      };
      attachUnifiedRank('macro-panic-put-credit', updated);
      return { stillValid: true, row: updated };
    }

    // Strategy 6: pre-er-calendar dedicated live refresh
    if (strategyId === 'pre-er-calendar') {
      const [stateRes, interpRes, infoRes, m, erDates] = await Promise.all([
        this._uwGet(`/api/stock/${enc}/stock-state`),
        this._uwGet(`/api/stock/${enc}/interpolated-iv`),
        this._uwGet(`/api/stock/${enc}/info`),
        this.getDailyMetrics(sym, sessionDate),
        this.getEarningsDates(sym, sessionDate)
      ]);
      if (!m) return { stillValid: false, reasons: ['Insufficient volatility history'] };
      const infoObj = infoRes?.data || infoRes || {};
      if (infoObj.has_dividend === true) {
        return { stillValid: false, reasons: ['Dividend-paying stock (excluded from Pre-ER Earnings Calendar)'] };
      }

      const stateObj = stateRes?.data || stateRes || {};
      const livePxRaw = Number(stateObj.close ?? stateObj.price ?? stateObj.last);
      const liveClose = Number.isFinite(livePxRaw) && livePxRaw > 0 ? livePxRaw : m.close;
      const interpRows = Array.isArray(interpRes?.data) ? interpRes.data : (Array.isArray(interpRes) ? interpRes : []);
      const { liveIv30, liveIv90 } = extractHolidayAdjIv(interpRes, sessionDate, m.iv30, m.iv90);
      const liveTermRatio = (liveIv30 > 0 && liveIv90 > 0) ? liveIv30 / liveIv90 : m.termRatio;
      const nextEr = (infoObj.next_earnings_date && /^\d{4}-\d{2}-\d{2}/.test(String(infoObj.next_earnings_date)))
        ? String(infoObj.next_earnings_date).slice(0, 10)
        : (existingRow?.nextEr || 'N/A');
      const erDecomp = await this.getErDecomposition(sym, sessionDate, m, erDates);
      const reasons = [];
      if (liveClose < 7 || liveClose > 300) reasons.push(`Price $${liveClose.toFixed(2)} outside $7–$300`);
      if (liveIv30 < 0.12 || liveIv30 > 1.00) reasons.push(`IV30 ${(liveIv30 * 100).toFixed(1)}% outside 12%–100%`);
      if (!erDecomp || erDecomp.nCleanCycles < 3) reasons.push('Insufficient clean historical ER cycles (<3)');
      const cal = (reasons.length === 0 && nextEr !== 'N/A')
        ? await this.getLivePreErCalendar(sym, liveClose, nextEr, erDecomp, nowMs)
        : null;
      if (reasons.length === 0 && !cal) {
        reasons.push('No qualifying Pre-ER Forward-Vol Calendar (FwdVol >= 0.90×, ER not 1–10d after M1, or OI < 200)');
      }
      if (reasons.length > 0) return { stillValid: false, reasons };

      const sector = infoObj.sector || existingRow?.sector || '';
      const industry = infoObj.industry_type || existingRow?.industry || '';
      const isBiotech = existingRow?.isBiotech ?? isBiotechIndustry(sector, industry);
      const updated = {
        ...(existingRow || {}),
        ticker: sym,
        sector,
        industry,
        isBiotech,
        close: Number(liveClose.toFixed(2)),
        iv30Pct: Number((liveIv30 * 100).toFixed(1)),
        ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : (existingRow?.ivPct1y ?? null),
        termRatio: Number.isFinite(liveTermRatio) ? Number(liveTermRatio.toFixed(2)) : null,
        nextEr,
        daysToEr: Math.round((Date.parse(nextEr) - nowMs) / 86400000),
        nCleanCycles: erDecomp.nCleanCycles,
        ...cal,
        c25K: cal.strike,
        c25Bid: cal.calBid,
        c25Ask: cal.calAsk,
        c25Mid: cal.calMid,
        c25SpreadPct: cal.maxLegSpreadPct,
        c25Vol: cal.totalVol,
        c25Oi: cal.minOi,
        c25IV: cal.backIvRawPct ?? cal.backIvPct,
        recHedge: cal.exitPlan,
        profile: `${cal.calTag} · ${cal.pfLabel}`,
        flags: [cal.calTag, cal.pfLabel].filter(Boolean),
        refreshedAt: nowMs
      };
      return { stillValid: true, row: attachUnifiedRank(strategyId, updated) };
    }

    // Strategy 5: cheap-time-spread dedicated live refresh
    if (strategyId === 'cheap-time-spread') {
      const [stateRes, interpRes, infoRes, m] = await Promise.all([
        this._uwGet(`/api/stock/${enc}/stock-state`),
        this._uwGet(`/api/stock/${enc}/interpolated-iv`),
        this._uwGet(`/api/stock/${enc}/info`),
        this.getDailyMetrics(sym, sessionDate)
      ]);
      if (!m) return { stillValid: false, reasons: ['Insufficient volatility history'] };
      const infoObj = infoRes?.data || infoRes || {};
      if (infoObj.has_dividend === true) {
        return { stillValid: false, reasons: ['Dividend-paying stock (excluded from Cheap Time Spreads)'] };
      }

      const stateObj = stateRes?.data || stateRes || {};
      const livePxRaw = Number(stateObj.close ?? stateObj.price ?? stateObj.last);
      const liveClose = Number.isFinite(livePxRaw) && livePxRaw > 0 ? livePxRaw : m.close;
      const interpRows = Array.isArray(interpRes?.data) ? interpRes.data : (Array.isArray(interpRes) ? interpRes : []);
      const { liveIv30, liveIv90 } = extractHolidayAdjIv(interpRes, sessionDate, m.iv30, m.iv90);
      const liveTermRatio = (liveIv30 > 0 && liveIv90 > 0) ? liveIv30 / liveIv90 : m.termRatio;
      const baseVol = Number.isFinite(m.medIv90) && m.medIv90 > 0 ? m.medIv90 : liveIv90;
      const reasons = [];
      if (liveClose < 7 || liveClose > 300) reasons.push(`Price $${liveClose.toFixed(2)} outside $7–$300`);
      if (liveIv30 < 0.12 || liveIv30 > 1.00) reasons.push(`IV30 ${(liveIv30 * 100).toFixed(1)}% outside 12%–100%`);
      const hvIvRatio = (Number.isFinite(m.hv20) && liveIv30 > 0) ? (m.hv20 / liveIv30) : null;
      const absRet20 = Number.isFinite(m.ret20) ? Math.abs(m.ret20) : null;
      const ts = (reasons.length === 0)
        ? await this.getLiveTimeSpreads(sym, liveClose, existingRow?.nextEr || 'N/A', baseVol, nowMs, {
            hvIvRatio,
            iv30: liveIv30,
            absRet20
          })
        : null;
      if (reasons.length === 0 && !ts) {
        reasons.push('No qualifying cheap M1/M2 or M2/M3 time spread (or OI < 200 / ER in front / Back IV > 1.15× Base)');
      }
      if (reasons.length > 0) return { stillValid: false, reasons };

      const sector = infoObj.sector || existingRow?.sector || '';
      const industry = infoObj.industry_type || existingRow?.industry || '';
      const isBiotech = existingRow?.isBiotech ?? isBiotechIndustry(sector, industry);
      const updated = {
        ...(existingRow || {}),
        ticker: sym,
        sector,
        industry,
        isBiotech,
        close: Number(liveClose.toFixed(2)),
        iv30Pct: Number((liveIv30 * 100).toFixed(1)),
        ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : (existingRow?.ivPct1y ?? null),
        termRatio: Number.isFinite(liveTermRatio) ? Number(liveTermRatio.toFixed(2)) : null,
        ...ts,
        c25K: ts.strike,
        c25Bid: ts.calBid,
        c25Ask: ts.calAsk,
        c25Mid: ts.calMid,
        c25SpreadPct: ts.maxLegSpreadPct,
        c25Vol: ts.totalVol,
        c25Oi: ts.minOi,
        c25IV: ts.backIvRawPct ?? ts.backIvPct,
        recHedge: ts.exitPlan,
        profile: `${ts.tsTag} · ${ts.pfLabel}`,
        flags: [ts.tsTag, ts.pfLabel, ts.divAdjusted ? 'PUT_DIV_SAFE' : ''].filter(Boolean),
        refreshedAt: nowMs
      };
      return { stillValid: true, row: attachUnifiedRank(strategyId, updated) };
    }

    // Strategy 4: intraday-vol-iv30 dedicated live refresh
    if (strategyId === 'intraday-vol-iv30') {
      const [stateRes, interpRes, m, parkStats] = await Promise.all([
        this._uwGet(`/api/stock/${enc}/stock-state`),
        this._uwGet(`/api/stock/${enc}/interpolated-iv`),
        this.getDailyMetrics(sym, sessionDate),
        this.getParkinsonStats(sym, sessionDate)
      ]);
      const trimPark20 = parkStats?.trimPark20;
      if (!m || !Number.isFinite(trimPark20)) return { stillValid: false, reasons: ['Insufficient OHLC/volatility history'] };

      const stateObj = stateRes?.data || stateRes || {};
      const livePxRaw = Number(stateObj.close ?? stateObj.price ?? stateObj.last);
      const liveClose = Number.isFinite(livePxRaw) && livePxRaw > 0 ? livePxRaw : m.close;
      const interpRows = Array.isArray(interpRes?.data) ? interpRes.data : (Array.isArray(interpRes) ? interpRes : []);
      const { liveIv30, liveIv90 } = extractHolidayAdjIv(interpRes, sessionDate, m.iv30, m.iv90);
      const liveTermRatio = (liveIv30 > 0 && liveIv90 > 0) ? liveIv30 / liveIv90 : m.termRatio;
      const parkIvRatio = trimPark20 / liveIv30;

      const reasons = [];
      if (liveClose < 7 || liveClose > 1000) reasons.push(`Price $${liveClose.toFixed(2)} outside $7–$1000`);
      if (liveIv30 < 0.12 || liveIv30 > 1.20) reasons.push(`IV30 ${(liveIv30 * 100).toFixed(1)}% outside 12%–120%`);
      if (existingRow?.nextEr && existingRow.nextEr !== 'N/A') {
        const erDays = (Date.parse(existingRow.nextEr) - nowMs) / 86400000;
        if (Number.isFinite(erDays) && erDays >= 0 && erDays < 55) {
          reasons.push(`Earnings in ${Math.round(erDays)}d (<55d ex-ER window)`);
        }
      }
      if (!isIntradayVolQualifying({ parkIvRatio, termRatio: liveTermRatio, ivPct1y: m.ivPct1y, iv30: liveIv30 })) {
        reasons.push(`TrimPark/IV30 (${parkIvRatio.toFixed(2)}×) or vol regime no longer qualifies (needs 0.85–1.15× + IV% ≤20% + Contango)`);
      }
      const strd = (reasons.length === 0) ? await this.getLiveAtmStraddle50(sym, liveClose, existingRow?.nextEr || 'N/A', nowMs) : null;
      if (reasons.length === 0 && !strd) reasons.push('No live ~30-DTE ATM straddle market available');
      const liqErr4 = strd ? checkOptionLiquidity({ spreadPct: strd.spreadPct, oi: strd.oi, isStraddle: true }) : null;
      if (liqErr4) reasons.push(liqErr4);
      const strdParkRatio = (strd && Number.isFinite(strd.atmIv) && strd.atmIv > 0) ? (trimPark20 / strd.atmIv) : parkIvRatio;
      if (strd && Number.isFinite(strd.atmIv) && strd.atmIv > 0 && (strdParkRatio < 0.82 || strdParkRatio >= 1.20)) {
        reasons.push(`Expiry ATM IV ratio (${strdParkRatio.toFixed(2)}×) outside v2 sweet spot [0.82–1.20×)`);
      }
      if (reasons.length > 0) return { stillValid: false, reasons };

      const above50Live = liveClose > m.sma50;
      const volAccel5 = Boolean(parkStats?.volAccel5);
      const volAccel10 = Boolean(parkStats?.volAccel10);
      const volAccel = Boolean(parkStats?.volAccel) || volAccel5 || volAccel10;
      const elitePf10 = isIntradayVolElitePf10({ parkIvRatio, termRatio: liveTermRatio, ivPct1y: m.ivPct1y, above50: above50Live });
      const score = scoreIntradayVol({
        parkIvRatio,
        termRatio: liveTermRatio,
        ivPct1y: m.ivPct1y,
        above50: above50Live,
        iv30: liveIv30,
        spreadPct: strd.spreadPct,
        volAccel,
        volAccel5,
        volAccel10
      });

      const updated = {
        ...(existingRow || {}),
        ticker: sym,
        close: Number(liveClose.toFixed(2)),
        iv30Pct: Number((liveIv30 * 100).toFixed(1)),
        ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : (existingRow?.ivPct1y ?? null),
        termRatio: Number.isFinite(liveTermRatio) ? Number(liveTermRatio.toFixed(2)) : null,
        trimParkPct: Number((trimPark20 * 100).toFixed(1)),
        park10Pct: Number.isFinite(parkStats?.park10) ? Number((parkStats.park10 * 100).toFixed(1)) : (existingRow?.park10Pct ?? null),
        park5Pct: Number.isFinite(parkStats?.park5) ? Number((parkStats.park5 * 100).toFixed(1)) : (existingRow?.park5Pct ?? null),
        park10Ratio: Number.isFinite(parkStats?.park10Ratio) ? Number(parkStats.park10Ratio.toFixed(2)) : (existingRow?.park10Ratio ?? null),
        park5Ratio: Number.isFinite(parkStats?.park5Ratio) ? Number(parkStats.park5Ratio.toFixed(2)) : (existingRow?.park5Ratio ?? null),
        volAccel10,
        volAccel5,
        volAccel,
        parkIvRatio: Number(parkIvRatio.toFixed(2)),
        strdParkRatio: Number(strdParkRatio.toFixed(2)),
        above50: above50Live,
        expiry: strd.expiry,
        dte: strd.dte,
        preErExp: strd.preErExp,
        straddleK: strd.strike,
        straddleBid: strd.bid,
        straddleAsk: strd.ask,
        straddleMid: strd.mid,
        straddleSpreadPct: strd.spreadPct,
        straddleVol: strd.vol,
        straddleOi: strd.oi,
        straddlePct: strd.straddlePct,
        c25K: strd.strike,
        c25Bid: strd.bid,
        c25Ask: strd.ask,
        c25Mid: strd.mid,
        c25SpreadPct: strd.spreadPct,
        c25Vol: strd.vol,
        c25Oi: strd.oi,
        c25IV: strd.atmIv ? Number((strd.atmIv * 100).toFixed(1)) : null,
        elitePf10,
        recHedge: 'EOD Δ · +25% TP',
        profile: above50Live === false
          ? 'Pullback PF 60+ · 88% Win'
          : (elitePf10 ? 'Elite PF 11.8 · 79% Win' : 'Core PF 10.8 · 80% Win'),
        score,
        refreshedAt: nowMs
      };
      return { stillValid: true, row: attachUnifiedRank(strategyId, updated) };
    }

    // Strategy 3: pre-er-straddle dedicated live refresh
    if (strategyId === 'pre-er-straddle') {
      const nextEr = existingRow?.nextEr;
      const [stateRes, interpRes, m, erDates] = await Promise.all([
        this._uwGet(`/api/stock/${enc}/stock-state`),
        this._uwGet(`/api/stock/${enc}/interpolated-iv`),
        this.getDailyMetrics(sym, sessionDate),
        this.getEarningsDates(sym, sessionDate)
      ]);
      if (!m) return { stillValid: false, reasons: ['Insufficient volatility history'] };

      const stateObj = stateRes?.data || stateRes || {};
      const livePxRaw = Number(stateObj.close ?? stateObj.price ?? stateObj.last);
      const liveClose = Number.isFinite(livePxRaw) && livePxRaw > 0 ? livePxRaw : m.close;
      const interpRows = Array.isArray(interpRes?.data) ? interpRes.data : (Array.isArray(interpRes) ? interpRes : []);
      const { liveIv30 } = extractHolidayAdjIv(interpRes, sessionDate, m.iv30, m.iv90);

      const reasons = [];
      if (liveClose < 7 || liveClose > 500) reasons.push(`Price $${liveClose.toFixed(2)} outside $7–$500`);
      if (liveIv30 < 0.12 || liveIv30 > 0.85) reasons.push(`IV30 ${(liveIv30 * 100).toFixed(1)}% outside 12%–85%`);
      const preAnn = m.preAnnounce !== undefined ? m.preAnnounce : detectPreAnnouncement(m.tailHistory || m.history, 10);
      if (preAnn) reasons.push(`Pre-announcement / IV collapse detected on ${preAnn.date}`);
      const daysToEr = nextEr && nextEr !== 'N/A' ? Math.round((Date.parse(nextEr) - nowMs) / 86400000) : NaN;
      if (!Number.isFinite(daysToEr) || daysToEr < 14 || daysToEr > 55) {
        reasons.push(`Days to ER (${Number.isFinite(daysToEr) ? daysToEr + 'd' : 'N/A'}) outside 14–55d window`);
      }
      const decomp = await this.getErDecomposition(sym, sessionDate, m, erDates);
      if (!decomp || decomp.histErMovePct < 2.0) reasons.push('Insufficient historical earnings vol data');
      const strd = (reasons.length === 0) ? await this.getLiveErStraddle(sym, liveClose, nextEr, nowMs) : null;
      if (reasons.length === 0 && !strd) reasons.push('No live post-ER ATM straddle market available');
      const liqErr3 = strd ? checkOptionLiquidity({ spreadPct: strd.spreadPct, oi: strd.oi, isStraddle: true }) : null;
      if (liqErr3) reasons.push(liqErr3);
      if (reasons.length > 0) return { stillValid: false, reasons };

      let liveBaseVol = strd.liveBaseVol;
      if (!Number.isFinite(liveBaseVol) || liveBaseVol <= 0) {
        if (daysToEr >= 30) liveBaseVol = liveIv30;
        else {
          const histTail = m.tailHistory || m.history || [];
          const lookbackIdx = Math.max(0, histTail.length - 1 - Math.max(1, Math.round((34 - daysToEr) / 1.4)));
          liveBaseVol = histTail[lookbackIdx]?.iv30 || liveIv30;
        }
      }
      const baseDaysTotal = Math.max(1, strd.dte - 2);
      const postErBaseDays = Math.max(1, (strd.postErDays || 5) - 1);
      const estPreErStraddlePct = 0.79788456 * Math.sqrt(decomp.estVarEvent + liveBaseVol * liveBaseVol * (postErBaseDays / 365)) * 100;
      const carryRatio = strd.straddlePct / estPreErStraddlePct;
      const baseRatio = decomp.histBaseVol > 0 ? liveBaseVol / decomp.histBaseVol : NaN;
      const above50Live = Number.isFinite(m.sma50) ? liveClose > m.sma50 : m.above50;
      const preErCls = classifyPreErTier({
        daysToEr,
        carryRatio,
        baseRatio,
        baseVol: liveBaseVol,
        above50: above50Live,
        ivPct1y: m.ivPct1y
      });
      if (!preErCls) {
        return { stillValid: false, reasons: [`Carry ${carryRatio.toFixed(2)}× / BaseVol ${(liveBaseVol * 100).toFixed(1)}% no longer qualifies for Pre-ER v2`] };
      }

      const totVarLive = Math.pow((strd.straddlePct / 100) / 0.79788456, 2);
      const liveErVar = Math.max(0, totVarLive - liveBaseVol * liveBaseVol * (baseDaysTotal / 365));
      const liveErMovePct = 0.79788456 * Math.sqrt(liveErVar) * 100;
      const elitePf5 = preErCls.elite;
      const score = scorePreErStraddle({
        daysToEr,
        carryRatio,
        baseRatio,
        baseVol: liveBaseVol,
        above50: above50Live,
        realizedVsImplied: decomp.realizedVsImplied,
        spreadPct: strd.spreadPct
      });

      const updated = {
        ...(existingRow || {}),
        ticker: sym,
        close: Number(liveClose.toFixed(2)),
        above50: above50Live,
        iv30Pct: Number((liveIv30 * 100).toFixed(1)),
        daysToEr,
        expiry: strd.expiry,
        dte: strd.dte,
        postErDays: strd.postErDays,
        straddleK: strd.strike,
        straddleBid: strd.bid,
        straddleAsk: strd.ask,
        straddleMid: strd.mid,
        straddleSpreadPct: strd.spreadPct,
        straddleVol: strd.vol,
        straddleOi: strd.oi,
        straddlePct: strd.straddlePct,
        estPreErPct: Number(estPreErStraddlePct.toFixed(2)),
        carryRatio: Number(carryRatio.toFixed(2)),
        liveBaseVolPct: Number((liveBaseVol * 100).toFixed(1)),
        histBaseVolPct: Number((decomp.histBaseVol * 100).toFixed(1)),
        baseRatio: Number.isFinite(baseRatio) ? Number(baseRatio.toFixed(2)) : null,
        liveErMovePct: Number(liveErMovePct.toFixed(1)),
        histErMovePct: Number(decomp.histErMovePct.toFixed(1)),
        medRealErMovePct: Number(decomp.medRealErMovePct.toFixed(1)),
        c25K: strd.strike,
        c25Bid: strd.bid,
        c25Ask: strd.ask,
        c25Mid: strd.mid,
        c25SpreadPct: strd.spreadPct,
        c25Vol: strd.vol,
        c25Oi: strd.oi,
        c25IV: strd.atmIv ? Number((strd.atmIv * 100).toFixed(1)) : null,
        ...preErCls,
        elitePf5,
        recHedge: 'EOD Δ (≥0.15) · +40–50% TP',
        profile: `${preErCls.tier} · ${preErCls.pfLabel}`,
        score,
        refreshedAt: nowMs
      };
      return { stillValid: true, row: attachUnifiedRank(strategyId, updated) };
    }

    const skewOpts = strategyId === 'deep-contango-25d'
      ? { targetDte: 30, minDte: 21, maxDte: 45 }
      : { targetDte: 42, minDte: 25, maxDte: 70 };
    // Pull live stock state + interpolated IV in parallel with cached daily metrics + live 25d skew
    const [stateRes, interpRes, m, skew, borrow] = await Promise.all([
      this._uwGet(`/api/stock/${enc}/stock-state`),
      this._uwGet(`/api/stock/${enc}/interpolated-iv`),
      this.getDailyMetrics(sym, sessionDate),
      this.getLive25dSkew(sym, existingRow?.nextEr || 'N/A', nowMs, skewOpts),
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
    const { liveIv30, liveIv90 } = extractHolidayAdjIv(interpRes, sessionDate, m.iv30, m.iv90);

    const liveTermRatio = (liveIv30 > 0 && liveIv90 > 0) ? liveIv30 / liveIv90 : m.termRatio;
    const above50 = liveClose > m.sma50;
    const reasons = [];

    if (strategyId === 'deep-contango-25d') {
      if (liveClose < 7 || liveClose > 300) reasons.push(`Price $${liveClose.toFixed(2)} outside $7–$300`);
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
      const liqErr1 = skew ? checkOptionLiquidity({ bid: skew.c25Bid, spreadPct: skew.c25SpreadPct, oi: skew.c25Oi, isStraddle: false }) : null;
      if (liqErr1) reasons.push(liqErr1);

      if (reasons.length > 0) return { stillValid: false, reasons };

      const bottomHv = Number.isFinite(m.ivInHvPct) && m.ivInHvPct <= 0.25;
      const near52w = existingRow?.near52w ?? (Number.isFinite(m.pctFromHigh) && m.pctFromHigh >= -0.04);
      const callDom = existingRow?.callDom ?? (Number.isFinite(m.callShare3d) && m.callShare3d >= 0.68 && m.netCallPrem3d > 0);
      const oiUp = existingRow?.oiUp ?? (Number.isFinite(m.callOiChg5) && m.callOiChg5 >= 0.08);
      const termLift = existingRow?.termLift ?? (Number.isFinite(m.termLift5d) && m.termLift5d >= 0.015);
      const prevClose = (Number.isFinite(existingRow?.prevClose) && existingRow.prevClose > 0)
        ? existingRow.prevClose
        : (m.date === sessionDate ? m.prevClose : m.close);
      const dcVol = classifyDeepContangoVolToday({
        price: liveClose,
        prevClose,
        iv30: liveIv30,
        dayHigh: existingRow?.dayHigh ?? null,
        dayLow: existingRow?.dayLow ?? null,
        extremeContango
      });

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
        termLift,
        activeToday: dcVol.activeToday,
        todaySigma: dcVol.todaySigma,
        todayParkRatio: dcVol.todayParkRatio
      });

      const updated = {
        ...(existingRow || {}),
        ticker: sym,
        close: Number(liveClose.toFixed(2)),
        prevClose: Number.isFinite(prevClose) ? Number(prevClose.toFixed(2)) : null,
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
        ...dcVol,
        recHedge: (extremeContango || near52w) ? '-20d/-25d' : '-20d',
        profile: (extremeContango && dcVol.activeToday)
          ? 'Extreme + Active Today'
          : (extremeContango ? 'Extreme Contango' : (dcVol.activeToday ? 'Deep + Active Today' : 'Deep Contango')),
        score,
        refreshedAt: nowMs
      };
      return { stillValid: true, row: attachUnifiedRank(strategyId, updated) };
    }

    // Strategy 2: neg-rate-coiled
    if (liveClose < 7 || liveClose > 300) reasons.push(`Price $${liveClose.toFixed(2)} outside $7–$300`);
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
    const liqErr2 = skew ? checkOptionLiquidity({ bid: skew.c25Bid, spreadPct: skew.c25SpreadPct, oi: skew.c25Oi, isStraddle: false }) : null;
    if (liqErr2) reasons.push(liqErr2);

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
    return { stillValid: true, row: attachUnifiedRank(strategyId, updated) };
  }

  /**
   * Diagnostic variant of getLiveTimeSpreads: always returns raw M1/M2 and M2/M3
   * calendar metrics (even when a gate fails) so the Symbol Strategy Tester can show
   * exact near-miss numbers (e.g. "M1/M2 is 34.2% of back, gate < 33%").
   */
  async getDiagnosticTimeSpreads(ticker, spot, nextErDate, baseVol, nowMs = Date.now(), { onlyErInBack = false, hvIvRatio = null, iv30 = null, absRet20 = null } = {}) {
    if (!Number.isFinite(spot) || spot <= 0) return { pairs: [], bestQualifying: null };
    const enc = encodeURIComponent(ticker);
    const expRes = await this._uwGet(`/api/stock/${enc}/expiry-breakdown`);
    const expList = Array.isArray(expRes?.data) ? expRes.data : (Array.isArray(expRes) ? expRes : []);
    const monthlies = expList
      .map(x => String(x?.expires || x?.expiry || ''))
      .filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s))
      .map(s => ({ exp: s, ms: Date.parse(s), dte: Math.round((Date.parse(s) - nowMs) / 86400000), isMonthly: isStandardMonthlyExpiry(s) }))
      .filter(x => x.isMonthly && x.dte >= 14 && x.dte <= 115)
      .sort((a, b) => a.dte - b.dte);

    if (monthlies.length < 2) return { pairs: [], bestQualifying: null };
    const m1 = monthlies[0], m2 = monthlies[1], m3 = monthlies[2] || null;
    const erMs = (nextErDate && nextErDate !== 'N/A') ? Date.parse(nextErDate) : NaN;

    let needM1 = true, needM2 = true, needM3 = Boolean(m3);
    if (onlyErInBack) {
      if (!Number.isFinite(erMs)) return { pairs: [], bestQualifying: null };
      const erAfterM1 = Math.round((erMs - m1.ms) / 86400000);
      const wantM12 = erMs > m1.ms && erMs <= m2.ms && erAfterM1 >= 1 && erAfterM1 <= 10;
      const wantM23 = Boolean(m3 && erMs > m2.ms && erMs <= m3.ms);
      if (!wantM12 && !wantM23) return { pairs: [], bestQualifying: null };
      needM1 = wantM12;
      needM2 = true;
      needM3 = wantM23;
    }

    const fetchSideMap = async (expiry) => {
      const cRes = await this._uwGet(`/api/stock/${enc}/option-contracts`, { expiry, limit: 500 });
      const rows = Array.isArray(cRes?.data) ? cRes.data : (Array.isArray(cRes) ? cRes : []);
      const map = new Map();
      for (const r of rows) {
        const sym = String(r?.option_symbol || '');
        const m = sym.match(/([CP])(\d{8})$/);
        if (!m) continue;
        const cp = m[1], k = Number(m[2]) / 1000;
        const bid = Number(r?.nbbo_bid), ask = Number(r?.nbbo_ask), iv = Number(r?.implied_volatility);
        const oi = Number(r?.open_interest) || 0, vol = Number(r?.volume) || 0;
        if (!(ask > 0) || !(bid > 0)) continue;
        const mid = (bid + ask) / 2;
        const spreadPct = ((ask - bid) / mid) * 100;
        if (!map.has(k)) map.set(k, {});
        map.get(k)[cp] = { k, bid, ask, mid, spreadPct, iv: Number.isFinite(iv) && iv > 0 ? iv : null, oi, vol };
      }
      return map;
    };

    const [m1Map, m2Map, m3Map] = await Promise.all([
      needM1 ? fetchSideMap(m1.exp) : Promise.resolve(null),
      needM2 ? fetchSideMap(m2.exp) : Promise.resolve(null),
      needM3 ? fetchSideMap(m3.exp) : Promise.resolve(null)
    ]);

    const inspectPair = (fMap, bMap, fExp, bExp, pairType) => {
      if (!fMap || !bMap) return null;
      const erPosition = !Number.isFinite(erMs)
        ? 'exEr'
        : (erMs <= fExp.ms ? 'erInFront' : (erMs <= bExp.ms ? 'erInBack' : 'exEr'));
      let bestK = null, bestDist = Infinity;
      for (const k of fMap.keys()) {
        if (!bMap.has(k)) continue;
        const dist = Math.abs(k - spot);
        if (dist < bestDist) { bestDist = dist; bestK = k; }
      }
      if (bestK === null) return null;
      const fPair = fMap.get(bestK), bPair = bMap.get(bestK);
      const sessionDate = getActiveSessionDate(nowMs);
      const hFront = getHolidayVolMultiplier(sessionDate, fExp.dte).mult;
      const hBack = getHolidayVolMultiplier(sessionDate, bExp.dte).mult;
      const calcRaw = (cp) => {
        const f = fPair?.[cp], b = bPair?.[cp];
        if (!f || !b || !(b.mid > 0)) return null;
        const calMid = b.mid - f.mid;
        const calBid = Math.max(0, b.bid - f.ask);
        const calAsk = Math.max(calBid, b.ask - f.bid);
        const calPctOfBack = (calMid / b.mid) * 100;
        const fIvAdj = f.iv ? (f.iv * hFront) : null;
        const bIvAdj = b.iv ? (b.iv * hBack) : null;
        const backVsBase = (Number.isFinite(baseVol) && baseVol > 0 && bIvAdj) ? (bIvAdj / baseVol) : null;
        return {
          cp, strike: bestK, f, b, fIvAdj, bIvAdj, calMid, calBid, calAsk, calPctOfBack, backVsBase,
          minOi: Math.min(f.oi, b.oi),
          maxLegSpreadPct: Math.max(f.spreadPct, b.spreadPct)
        };
      };
      const callCal = calcRaw('C');
      const putCal = calcRaw('P');
      const chosen = callCal || putCal;
      if (!chosen) return null;
      const divDistortion = Boolean(callCal && putCal && (putCal.calPctOfBack - callCal.calPctOfBack) >= 4.0);
      const liqOk = chosen.minOi >= 200 && chosen.maxLegSpreadPct <= 25 && chosen.calMid >= 0.15;
      const cls = (!divDistortion && liqOk)
        ? classifyTimeSpread({ pairType, calPctOfBack: chosen.calPctOfBack, erPosition, backVsBase: chosen.backVsBase, hvIvRatio, iv30, absRet20 })
        : null;
      const score = cls
        ? scoreTimeSpread({ pairType, calPctOfBack: chosen.calPctOfBack, pfNum: cls.pfNum, backVsBase: chosen.backVsBase, maxLegSpreadPct: chosen.maxLegSpreadPct })
        : 0;
      return {
        pairType,
        frontExp: fExp.exp, backExp: bExp.exp, frontDte: fExp.dte, backDte: bExp.dte,
        cp: chosen.cp, strike: chosen.strike, erPosition, divDistortion, liqOk,
        calBid: Number(chosen.calBid.toFixed(2)),
        calAsk: Number(chosen.calAsk.toFixed(2)),
        calMid: Number(chosen.calMid.toFixed(2)),
        calPctOfBack: Number(chosen.calPctOfBack.toFixed(1)),
        frontIvPct: chosen.fIvAdj ? Number((chosen.fIvAdj * 100).toFixed(1)) : null,
        backIvPct: chosen.bIvAdj ? Number((chosen.bIvAdj * 100).toFixed(1)) : null,
        frontIvRawPct: chosen.f.iv ? Number((chosen.f.iv * 100).toFixed(1)) : null,
        backIvRawPct: chosen.b.iv ? Number((chosen.b.iv * 100).toFixed(1)) : null,
        backVsBase: chosen.backVsBase != null ? Number(chosen.backVsBase.toFixed(2)) : null,
        minOi: chosen.minOi,
        maxLegSpreadPct: Number(chosen.maxLegSpreadPct.toFixed(1)),
        cls,
        score
      };
    };

    const pairs = [
      inspectPair(m1Map, m2Map, m1, m2, 'M1/M2'),
      m3 ? inspectPair(m2Map, m3Map, m2, m3, 'M2/M3') : null
    ].filter(Boolean);

    const qualifying = pairs.filter(p => p.cls).sort((a, b) => (b.score - a.score) || ((b.cls?.pfNum || 0) - (a.cls?.pfNum || 0)));
    return { pairs, bestQualifying: qualifying[0] || null };
  }

  /**
   * Strategy #6: Evaluate primary monthly ER-in-Back calendars (M1/M2 & M2/M3)
   * against causal historical 2-day ER variance + historical Base Vol.
   */
  async getLivePreErCalendar(ticker, spot, nextErDate, erDecomp, nowMs = Date.now()) {
    if (!erDecomp || !(erDecomp.medEventVar2d > 0) || !(erDecomp.medBaseVol > 0)) return null;
    if (!nextErDate || nextErDate === 'N/A') return null;
    const erMs = Date.parse(nextErDate);
    if (!Number.isFinite(erMs)) return null;

    const diag = await this.getDiagnosticTimeSpreads(ticker, spot, nextErDate, erDecomp.medBaseVol, nowMs, { onlyErInBack: true });
    if (!diag?.pairs?.length) return null;

    const candidates = [];
    for (const p of diag.pairs) {
      if (p.erPosition !== 'erInBack' || p.divDistortion || !p.liqOk) continue;
      if (!(p.frontIvPct > 0) || !(p.backIvPct > 0)) continue;
      const fIv = p.frontIvPct / 100;
      const bIv = p.backIvPct / 100;
      const dteSpan = Math.max(3, p.backDte - p.frontDte);
      const fwdVar = (bIv ** 2) * (p.backDte / 365) - (fIv ** 2) * (p.frontDte / 365);
      if (!(fwdVar > 0)) continue;
      const expFwdVar = erDecomp.medEventVar2d + (erDecomp.medBaseVol ** 2) * (Math.max(1, dteSpan - 2) / 365);
      const fwdVolRatio = expFwdVar > 0 ? Math.sqrt(fwdVar / expFwdVar) : null;
      const baseVolRatio = erDecomp.medBaseVol > 0 ? (fIv / erDecomp.medBaseVol) : null;
      const erAfterFront = Math.round((erMs - Date.parse(p.frontExp)) / 86400000);

      const cls = classifyPreErCalendar({
        pairType: p.pairType,
        calPctOfBack: p.calPctOfBack,
        erPosition: p.erPosition,
        erAfterFront,
        fwdVolRatio,
        baseVolRatio
      });
      if (!cls) continue;

      const score = scorePreErCalendar({
        pairType: p.pairType,
        calPctOfBack: p.calPctOfBack,
        pfNum: cls.pfNum,
        fwdVolRatio,
        baseVolRatio,
        maxLegSpreadPct: p.maxLegSpreadPct
      });

      candidates.push({
        pairType: p.pairType,
        ...cls,
        cp: p.cp,
        strike: p.strike,
        expiry: p.frontExp,
        frontExp: p.frontExp,
        backExp: p.backExp,
        frontDte: p.frontDte,
        backDte: p.backDte,
        erAfterFront,
        calBid: p.calBid,
        calAsk: p.calAsk,
        calMid: p.calMid,
        calPctOfBack: p.calPctOfBack,
        frontIvPct: p.frontIvPct,
        backIvPct: p.backIvPct,
        frontIvRawPct: p.frontIvRawPct,
        backIvRawPct: p.backIvRawPct,
        histBaseVolPct: Number((erDecomp.medBaseVol * 100).toFixed(1)),
        fwdVolRatio: Number(fwdVolRatio.toFixed(2)),
        baseVolRatio: Number(baseVolRatio.toFixed(2)),
        minOi: p.minOi,
        totalVol: p.totalVol || 0,
        maxLegSpreadPct: p.maxLegSpreadPct,
        score
      });
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => (b.score - a.score) || (b.pfNum - a.pfNum) || (a.fwdVolRatio - b.fwdVolRatio));
    return candidates[0];
  }

  /**
   * Run a single symbol through ALL 5 strategies simultaneously and return
   * Pass / Near-Miss / Fail verdicts, gate-by-gate scorecards, soft-flagged
   * universe cap warnings, and live option math.
   */
  async testSymbolAllStrategies(ticker) {
    const sym = String(ticker || '').toUpperCase().trim().replace(/[^A-Z0-9.\-]/g, '');
    if (!sym) throw new Error('Ticker symbol required');

    const nowMs = Date.now();
    const sessionDate = getActiveSessionDate(nowMs);
    const enc = encodeURIComponent(sym);

    // Phase 1: Shared underlying, vol, borrow, earnings, and OHLC data in parallel
    const [stateRes, interpRes, infoRes, m, erDates, parkStats, borrow] = await Promise.all([
      this._uwGet(`/api/stock/${enc}/stock-state`),
      this._uwGet(`/api/stock/${enc}/interpolated-iv`),
      this._uwGet(`/api/stock/${enc}/info`),
      this.getDailyMetrics(sym, sessionDate),
      this.getEarningsDates(sym, sessionDate),
      this.getParkinsonStats(sym, sessionDate),
      this.getBorrowInfo(sym)
    ]);
    const trimPark20 = parkStats?.trimPark20 ?? NaN;

    if (!m) {
      throw new Error(`No volatility history found for ${sym}`);
    }

    const stateObj = stateRes?.data || stateRes || {};
    const infoObj = infoRes?.data || infoRes || {};
    const livePxRaw = Number(stateObj.close ?? stateObj.price ?? stateObj.last);
    const liveClose = Number.isFinite(livePxRaw) && livePxRaw > 0 ? livePxRaw : m.close;
    const interpRows = Array.isArray(interpRes?.data) ? interpRes.data : (Array.isArray(interpRes) ? interpRes : []);
    const { liveIv30, liveIv90 } = extractHolidayAdjIv(interpRes, sessionDate, m.iv30, m.iv90);
    const liveTermRatio = (liveIv30 > 0 && liveIv90 > 0) ? liveIv30 / liveIv90 : m.termRatio;
    const above50 = liveClose > m.sma50;
    const near52w = m.high252 > 0 ? (liveClose >= m.high252 * 0.85) : m.near52w;
    const baseVol = Number.isFinite(m.medIv90) && m.medIv90 > 0 ? m.medIv90 : liveIv90;

    // Resolve next earnings date from /info or historical earnings list
    const todayStr = new Date(nowMs).toISOString().slice(0, 10);
    let nextEr = (infoObj.next_earnings_date && /^\d{4}-\d{2}-\d{2}/.test(String(infoObj.next_earnings_date)))
      ? String(infoObj.next_earnings_date).slice(0, 10)
      : (erDates.find(d => d >= todayStr) || 'N/A');
    const daysToEr = nextEr !== 'N/A' ? Math.round((Date.parse(nextEr) - nowMs) / 86400000) : null;

    const sector = infoObj.sector || '';
    const industry = infoObj.industry_type || '';
    const issueType = infoObj.issue_type || '';
    const hasDividend = infoObj.has_dividend === true;
    const isBiotech = isBiotechIndustry(sector, industry);
    const isEtf = /etf|etn|fund|index/i.test(issueType);

    // Phase 2: Live option chain checks for all 5 strategies in parallel
    const [skew30, skew42, erDecomp, liveErStrd, liveStrd30, diagTs] = await Promise.all([
      this.getLive25dSkew(sym, nextEr, nowMs, { targetDte: 30, minDte: 21, maxDte: 45 }),
      this.getLive25dSkew(sym, nextEr, nowMs, { targetDte: 42, minDte: 30, maxDte: 60 }),
      (daysToEr != null && daysToEr >= 5 && daysToEr <= 95)
        ? this.getErDecomposition(sym, sessionDate, m, erDates)
        : Promise.resolve(null),
      (daysToEr != null && daysToEr >= 5 && daysToEr <= 75)
        ? this.getLiveErStraddle(sym, liveClose, nextEr, nowMs)
        : Promise.resolve(null),
      this.getLiveAtmStraddle50(sym, liveClose, nextEr, nowMs),
      this.getDiagnosticTimeSpreads(sym, liveClose, nextEr, baseVol, nowMs, {
        hvIvRatio: (Number.isFinite(m.hv20) && liveIv30 > 0) ? (m.hv20 / liveIv30) : null,
        iv30: liveIv30,
        absRet20: Number.isFinite(m.ret20) ? Math.abs(m.ret20) : null
      })
    ]);

    const fmtPct = (v, d = 1) => Number.isFinite(v) ? `${(v * 100).toFixed(d)}%` : 'N/A';
    const fmtNum = (v, d = 2) => Number.isFinite(v) ? v.toFixed(d) : 'N/A';

    const buildVerdict = (def, checks, { score = 0, highlight = null, tradeIdea = null, softWarnings = [] } = {}) => {
      const hardFails = checks.filter(c => !c.pass && !c.soft);
      const softFails = checks.filter(c => !c.pass && c.soft);
      const nearCount = hardFails.filter(c => c.near).length;
      let status = 'FAIL';
      if (hardFails.length === 0 && softFails.length === 0) status = 'PASS';
      else if (hardFails.length === 0 && softFails.length > 0) status = 'NEAR_MISS';
      else if (hardFails.length <= 2 && (nearCount > 0 || hardFails.length === 1)) status = 'NEAR_MISS';

      let summary = '';
      if (status === 'PASS') {
        summary = `Qualifies (${score}/12)${highlight ? ` · ${highlight}` : ''}`;
      } else if (status === 'NEAR_MISS') {
        const missed = [...hardFails, ...softFails].map(c => `${c.label}: ${c.value} (needs ${c.target})`).join(' · ');
        summary = `Near Miss — ${missed}`;
      } else {
        const missed = hardFails.slice(0, 3).map(c => `${c.label}: ${c.value}`).join(' · ');
        summary = `Failed ${hardFails.length} gates (${missed})`;
      }
      return {
        id: def.id,
        name: def.name,
        shortName: def.shortName,
        badge: def.badge,
        status,
        score: status === 'PASS' ? score : 0,
        potentialScore: score,
        maxScore: 12,
        highlight,
        summary,
        tradeIdea,
        softWarnings,
        checks
      };
    };

    const strategies = [];

    // ---- 1. Deep Contango — Hedged 25d Call ----
    {
      const def = STRATEGY_MAP.get('deep-contango-25d');
      const extreme = Number.isFinite(liveTermRatio) && liveTermRatio <= 0.80;
      const deep = Number.isFinite(liveTermRatio) && liveTermRatio <= 0.88;
      const ivPctCap = extreme ? 0.35 : 0.15;
      const ivPctOk = Number.isFinite(m.ivPct1y) && m.ivPct1y <= ivPctCap;
      const cleanEr = daysToEr == null || daysToEr >= 55 || daysToEr < 0;
      const corrOk = Number.isFinite(m.corrSpotVol) && m.corrSpotVol <= -0.10;
      const skewOk = skew30 ? skew30.callSkewPts <= 0.5 : false;
      const liqErr = skew30 ? checkOptionLiquidity({ bid: skew30.c25Bid, spreadPct: skew30.c25SpreadPct, oi: skew30.c25Oi, isStraddle: false }) : 'No ~30-DTE 25d call found';
      const softWarnings = [];
      if (isEtf) softWarnings.push('ETF/Index — backtest is Common Stocks & ADRs only');
      if (liveClose < 7 || liveClose > 300) softWarnings.push(`Price $${liveClose.toFixed(2)} outside $7–$300 backtest cap`);
      if (borrow?.negRate) softWarnings.push(`Negative borrow rebate (${borrow.rebateRate.toFixed(1)}%) — do NOT short-stock hedge; see Neg-Rate Squeeze`);

      const prevCloseX = (m.date === sessionDate ? m.prevClose : m.close);
      const dcVol = classifyDeepContangoVolToday({
        price: liveClose,
        prevClose: prevCloseX,
        iv30: liveIv30,
        extremeContango: extreme
      });
      const checks = [
        { label: 'Contango (IV30/90)', value: fmtNum(liveTermRatio), target: '≤ 0.88 (≤ 0.80 Extreme)', pass: deep, near: Number.isFinite(liveTermRatio) && liveTermRatio <= 0.92 },
        { label: '1Y IV30 Percentile', value: Number.isFinite(m.ivPct1y) ? `${Math.round(m.ivPct1y * 100)}%` : 'N/A', target: extreme ? '≤ 35%' : '≤ 15%', pass: ivPctOk, near: Number.isFinite(m.ivPct1y) && m.ivPct1y <= ivPctCap + 0.10 },
        { label: 'Trend (> 50-DMA)', value: `$${liveClose.toFixed(2)} vs $${m.sma50.toFixed(2)}`, target: 'Above 50-DMA', pass: above50, near: liveClose >= m.sma50 * 0.97 },
        { label: 'Spot–Vol Corr', value: fmtNum(m.corrSpotVol), target: '≤ −0.10', pass: corrOk, near: Number.isFinite(m.corrSpotVol) && m.corrSpotVol <= 0.05 },
        { label: 'ER Spacing', value: daysToEr != null ? `${daysToEr}d (${nextEr})` : 'None', target: '≥ 55d ex-ER', pass: cleanEr, near: daysToEr != null && daysToEr >= 45 },
        { label: '25d Call Skew', value: skew30 ? `${skew30.callSkewPts > 0 ? '+' : ''}${skew30.callSkewPts.toFixed(1)} pts` : 'N/A', target: '≤ +0.5 pts', pass: skewOk, near: skew30 ? skew30.callSkewPts <= 1.5 : false },
        { label: 'Option Liquidity', value: skew30 ? `OI ${skew30.c25Oi ?? '?'} · Sprd ${skew30.c25SpreadPct ?? '?'}%` : 'N/A', target: 'OI ≥ 200, Sprd ≤ 30%', pass: !liqErr, near: Boolean(skew30 && (skew30.c25Oi ?? 0) >= 120) },
        { label: 'Today Vol Wake-Up', value: dcVol.todaySigmaSigned != null ? `${dcVol.todaySigmaSigned >= 0 ? '+' : ''}${dcVol.todaySigmaSigned.toFixed(2)}σ (${dcVol.ret1dPct >= 0 ? '+' : ''}${dcVol.ret1dPct}%)` : 'N/A', target: '≥ 1.10σ (PF 9.0–26.9)', pass: dcVol.activeToday, soft: true },
        { label: 'Price / ETB Cap', value: `$${liveClose.toFixed(2)}${borrow?.negRate ? ' (HTB)' : ' (ETB)'}`, target: '$7–$300, ETB', pass: liveClose >= 7 && liveClose <= 300 && !borrow?.negRate && !isEtf, soft: true }
      ];

      const score = scoreDeepContango({
        termRatio: liveTermRatio,
        callSkewPts: skew30?.callSkewPts,
        cheapCallWing: skew30 ? skew30.callSkewPts <= 0 : false,
        iv30: liveIv30,
        ivPct1y: m.ivPct1y,
        bottomHv: m.bottomHv,
        near52w,
        activeToday: dcVol.activeToday,
        todaySigma: dcVol.todaySigma,
        todayParkRatio: dcVol.todayParkRatio
      });
      const tradeIdea = skew30 ? {
        contract: `${skew30.expiry} ${skew30.c25K}C (${skew30.dte}d)`,
        nbbo: (skew30.c25Bid != null && skew30.c25Ask != null) ? `$${skew30.c25Bid.toFixed(2)} × $${skew30.c25Ask.toFixed(2)}` : '-',
        mid: skew30.c25Mid != null ? `$${skew30.c25Mid.toFixed(2)}` : '-',
        ivPct: skew30.c25IV != null ? `${skew30.c25IV}%` : '-',
        edgeMetric: `${dcVol.dcTag} · ${dcVol.pfLabel} · IV30/90 ${fmtNum(liveTermRatio)}`,
        plan: 'Static −20d · No TP/SL · Hold ~25d (5–7 DTE)'
      } : null;

      strategies.push(buildVerdict(def, checks, { score, highlight: (extreme || dcVol.activeToday) ? `${dcVol.dcTag} · ${dcVol.pfLabel}` : null, tradeIdea, softWarnings }));
    }

    // ---- 2. Negative-Rebate Coiled Squeeze ----
    {
      const def = STRATEGY_MAP.get('neg-rate-coiled');
      const negRate = Boolean(borrow?.negRate);
      const contango = Number.isFinite(liveTermRatio) && liveTermRatio <= 0.95;
      const lowIv = Number.isFinite(m.ivPct1y) && m.ivPct1y <= 0.35;
      const cleanEr = daysToEr == null || daysToEr >= 20 || daysToEr < 0;
      const skewOk = skew42 ? skew42.callSkewPts <= 1.0 : true;
      const liqErr = skew42 ? checkOptionLiquidity({ bid: skew42.c25Bid, spreadPct: skew42.c25SpreadPct, oi: skew42.c25Oi, isStraddle: false }) : 'No ~42-DTE 25d call found';
      const softWarnings = [];
      if (liveClose < 7 || liveClose > 300) softWarnings.push(`Price $${liveClose.toFixed(2)} outside $7–$300 backtest cap`);

      const checks = [
        { label: 'Borrow Rebate', value: borrow ? `${borrow.rebateRate.toFixed(1)}% (Fee ${borrow.feeRate.toFixed(1)}%)` : 'ETB / N/A', target: '< 0% (Negative)', pass: negRate, near: borrow ? borrow.rebateRate <= 1.5 : false },
        { label: 'Trend (> 50-DMA)', value: `$${liveClose.toFixed(2)} vs $${m.sma50.toFixed(2)}`, target: 'Above 50-DMA', pass: above50, near: liveClose >= m.sma50 * 0.97 },
        { label: 'Compressed Vol', value: `IV30/90 ${fmtNum(liveTermRatio)} · IV% ${Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) + '%' : 'N/A'}`, target: 'IV30/90 ≤ 0.95 or IV% ≤ 35%', pass: contango || lowIv, near: (Number.isFinite(liveTermRatio) && liveTermRatio <= 1.00) || (Number.isFinite(m.ivPct1y) && m.ivPct1y <= 45) },
        { label: 'ER Spacing', value: daysToEr != null ? `${daysToEr}d` : 'None', target: '≥ 20d ex-ER', pass: cleanEr, near: daysToEr != null && daysToEr >= 14 },
        { label: 'Option Liquidity', value: skew42 ? `OI ${skew42.c25Oi ?? '?'} · Sprd ${skew42.c25SpreadPct ?? '?'}%` : 'N/A', target: 'OI ≥ 200, Sprd ≤ 30%', pass: !liqErr, near: Boolean(skew42 && (skew42.c25Oi ?? 0) >= 120) },
        { label: 'Price / IV Cap', value: `$${liveClose.toFixed(2)} · IV30 ${fmtPct(liveIv30)}`, target: '$7–$300, IV 15–85%', pass: liveClose >= 7 && liveClose <= 300 && liveIv30 >= 0.15 && liveIv30 <= 0.85 && !isEtf, soft: true }
      ];

      let score = negRate ? 3 : 0;
      if (borrow?.feeRate >= 10) score += 2;
      if (borrow?.feeChg7d != null && borrow.feeChg7d >= 1.0) score += 1;
      if (contango) score += 2;
      if (lowIv) score += 1;
      if (skew42 && skewOk) score += 2;
      const tradeIdea = skew42 ? {
        contract: `${skew42.expiry} ${skew42.c25K}C (${skew42.dte}d)`,
        nbbo: (skew42.c25Bid != null && skew42.c25Ask != null) ? `$${skew42.c25Bid.toFixed(2)} × $${skew42.c25Ask.toFixed(2)}` : '-',
        mid: skew42.c25Mid != null ? `$${skew42.c25Mid.toFixed(2)}` : '-',
        ivPct: skew42.c25IV != null ? `${skew42.c25IV}%` : '-',
        edgeMetric: borrow ? `Rebate ${borrow.rebateRate.toFixed(1)}% · IV30/90 ${fmtNum(liveTermRatio)}` : 'ETB',
        plan: 'UNHEDGED · Exit 21–30d'
      } : null;

      strategies.push(buildVerdict(def, checks, { score, tradeIdea, softWarnings }));
    }

    // ---- 3. Pre-ER Free-Gamma Straddle ----
    {
      const def = STRATEGY_MAP.get('pre-er-straddle');
      const inErWindow = daysToEr != null && daysToEr >= 14 && daysToEr <= 55;
      let carryRatio = null, baseRatio = null, liveBaseVol = null, expPreErStrdPct = null;
      if (erDecomp && liveErStrd && liveErStrd.dte > 0 && liveClose > 0) {
        const postErDays = Math.max(0, liveErStrd.dte - Math.max(1, daysToEr || 1));
        const expectedPreErVar = erDecomp.medEventVar2d + Math.max(0, postErDays) * (erDecomp.medBaseVol ** 2 / 252);
        const expectedPreErPx = liveClose * Math.sqrt(2 / Math.PI) * Math.sqrt(expectedPreErVar);
        carryRatio = expectedPreErPx > 0 ? liveErStrd.mid / expectedPreErPx : null;
        expPreErStrdPct = expectedPreErPx > 0 ? (expectedPreErPx / liveClose) * 100 : null;
        const curTotalVar = (liveErStrd.atmIv ** 2) * (liveErStrd.dte / 365);
        const curBaseVar = Math.max(1e-6, curTotalVar - erDecomp.medEventVar2d);
        const baseDays = Math.max(1, liveErStrd.dte - 2);
        liveBaseVol = Math.sqrt((curBaseVar / baseDays) * 252);
        baseRatio = erDecomp.medBaseVol > 0 ? liveBaseVol / erDecomp.medBaseVol : null;
      }
      const preErCls = (inErWindow && carryRatio != null && baseRatio != null)
        ? classifyPreErTier({ daysToEr, carryRatio, baseRatio, baseVol: liveBaseVol, above50, ivPct1y: m.ivPct1y })
        : null;
      const qual = Boolean(preErCls);
      const v2RegimeOk = (carryRatio != null && carryRatio <= 1.05 && above50 === false) ||
        (liveBaseVol != null && liveBaseVol <= 0.50 && ((carryRatio != null && carryRatio <= 1.05) || above50 === false || (Number.isFinite(m.ivPct1y) && m.ivPct1y <= 0.30)));
      const liqErr = liveErStrd ? checkOptionLiquidity({ spreadPct: liveErStrd.spreadPct, oi: liveErStrd.oi, isStraddle: true }) : 'No post-ER ATM straddle found';
      const softWarnings = [];
      if (liveClose < 7 || liveClose > 500) softWarnings.push(`Price $${liveClose.toFixed(2)} outside $7–$500 backtest cap`);

      const isE40 = daysToEr != null && daysToEr >= 30;
      const checks = [
        { label: 'ER Window', value: daysToEr != null ? `${daysToEr}d (${nextEr})` : 'No ER', target: '14–55d to ER', pass: inErWindow, near: daysToEr != null && ((daysToEr >= 10 && daysToEr < 14) || (daysToEr > 55 && daysToEr <= 65)) },
        { label: 'Carry Ratio', value: carryRatio != null ? `${carryRatio.toFixed(2)}×` : 'N/A', target: isE40 ? '≤ 1.15× (≤ 1.05× Elite)' : '≤ 1.00× (≤ 1.15× w/ Base≤1)', pass: qual, near: carryRatio != null && carryRatio <= (isE40 ? 1.25 : 1.12) },
        { label: 'v2 Calm / Pullback Gate', value: `BaseVol ${fmtPct(liveBaseVol)} · ${above50 === false ? 'Below 50-DMA' : 'Above 50-DMA'} · IV% ${Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) + '%' : 'N/A'}`, target: 'Base≤50% + (Carry≤1.05 | <50-DMA | IV%≤30%)', pass: v2RegimeOk, near: liveBaseVol != null && liveBaseVol <= 0.56 },
        { label: 'ER History', value: erDecomp ? `${erDecomp.nCleanCycles} clean cycles` : 'N/A', target: '≥ 3 clean cycles', pass: Boolean(erDecomp && erDecomp.nCleanCycles >= 3) },
        { label: 'Straddle Liquidity', value: liveErStrd ? `OI ${liveErStrd.oi ?? '?'} · Sprd ${liveErStrd.spreadPct?.toFixed(1) ?? '?'}%` : 'N/A', target: 'OI ≥ 200, Sprd ≤ 8%', pass: !liqErr, near: Boolean(liveErStrd && liveErStrd.spreadPct <= 11) },
        { label: 'Price Cap', value: `$${liveClose.toFixed(2)}`, target: '$7–$500', pass: liveClose >= 7 && liveClose <= 500 && !isEtf, soft: true }
      ];

      const score = (carryRatio != null && baseRatio != null)
        ? scorePreErStraddle({ daysToEr, carryRatio, baseRatio, baseVol: liveBaseVol, above50, realizedVsImplied: erDecomp?.realizedVsImplied, spreadPct: liveErStrd?.spreadPct })
        : 0;
      const tradeIdea = liveErStrd ? {
        contract: `${liveErStrd.expiry} ${liveErStrd.strike} Straddle (${liveErStrd.dte}d)`,
        nbbo: `$${liveErStrd.bid.toFixed(2)} × $${liveErStrd.ask.toFixed(2)}`,
        mid: `$${liveErStrd.mid.toFixed(2)} (${liveErStrd.straddlePct.toFixed(1)}%)`,
        ivPct: `${(liveErStrd.atmIv * 100).toFixed(1)}%`,
        edgeMetric: carryRatio != null ? `Carry ${carryRatio.toFixed(2)}× · BaseVol ${fmtPct(liveBaseVol)}` : 'N/A',
        plan: 'EOD Δ-Hedge (|Δ|≥0.15) · +40–50% TP or T−1 ER'
      } : null;

      strategies.push(buildVerdict(def, checks, { score, highlight: preErCls ? `${preErCls.tier.toUpperCase()} · ${preErCls.pfLabel}` : null, tradeIdea, softWarnings }));
    }

    // ---- 4. Intraday Vol / IV30 Dislocation (v2) ----
    {
      const def = STRATEGY_MAP.get('intraday-vol-iv30');
      const parkIvRatio = (Number.isFinite(trimPark20) && liveIv30 > 0) ? trimPark20 / liveIv30 : null;
      const strdParkRatio = (Number.isFinite(trimPark20) && liveStrd30?.atmIv > 0) ? trimPark20 / liveStrd30.atmIv : null;
      const sweetSpot = parkIvRatio != null && parkIvRatio >= 0.85 && parkIvRatio < 1.15;
      const lowIvPct = Number.isFinite(m.ivPct1y) && m.ivPct1y <= 0.20;
      const deepContango = Number.isFinite(liveTermRatio) && (liveTermRatio <= 0.85 || (liveTermRatio <= 0.88 && liveIv30 <= 0.50));
      const cleanEr = daysToEr == null || daysToEr >= 55 || daysToEr < 0;
      const liveExpOk = strdParkRatio != null && strdParkRatio >= 0.82 && strdParkRatio < 1.20;
      const liqErr = liveStrd30 ? checkOptionLiquidity({ spreadPct: liveStrd30.spreadPct, oi: liveStrd30.oi, isStraddle: true }) : 'No ~30-DTE ATM straddle found';
      const qual = isIntradayVolQualifying({ parkIvRatio: parkIvRatio ?? 0, termRatio: liveTermRatio, ivPct1y: m.ivPct1y, iv30: liveIv30 });
      const elitePf10 = qual
        ? isIntradayVolElitePf10({ parkIvRatio, termRatio: liveTermRatio, ivPct1y: m.ivPct1y, above50 })
        : false;
      const softWarnings = [];
      if (liveClose < 7) softWarnings.push(`Price $${liveClose.toFixed(2)} below $7 minimum`);

      const checks = [
        { label: 'TrimPark20 / IV30', value: parkIvRatio != null ? `${parkIvRatio.toFixed(2)}× (${fmtPct(trimPark20)} / ${fmtPct(liveIv30)})` : 'N/A', target: '0.85–1.15× Sweet Spot', pass: sweetSpot, near: parkIvRatio != null && parkIvRatio >= 0.80 && parkIvRatio < 1.22 },
        { label: '1Y IV Percentile', value: Number.isFinite(m.ivPct1y) ? `${Math.round(m.ivPct1y * 100)}%` : 'N/A', target: '≤ 20% (AND)', pass: lowIvPct, near: Number.isFinite(m.ivPct1y) && m.ivPct1y <= 0.28 },
        { label: 'Deep Contango', value: `IV30/90 ${fmtNum(liveTermRatio)} · IV30 ${fmtPct(liveIv30)}`, target: '≤ 0.85 (or ≤ 0.88 w/ IV≤50%)', pass: deepContango, near: Number.isFinite(liveTermRatio) && liveTermRatio <= 0.92 },
        { label: 'vs Live 30d Exp IV', value: strdParkRatio != null ? `${strdParkRatio.toFixed(2)}× (Exp IV ${fmtPct(liveStrd30?.atmIv)})` : 'N/A', target: '0.82–1.20×', pass: liveExpOk, near: strdParkRatio != null && strdParkRatio >= 0.78 && strdParkRatio < 1.25 },
        { label: 'ER Spacing', value: daysToEr != null ? `${daysToEr}d` : 'None', target: '≥ 55d ex-ER', pass: cleanEr, near: daysToEr != null && daysToEr >= 45 },
        { label: 'Straddle Liquidity', value: liveStrd30 ? `OI ${liveStrd30.oi ?? '?'} · Sprd ${liveStrd30.spreadPct?.toFixed(1) ?? '?'}%` : 'N/A', target: 'OI ≥ 200, Sprd ≤ 8%', pass: !liqErr, near: Boolean(liveStrd30 && liveStrd30.spreadPct <= 11) }
      ];

      const volAccel5 = Boolean(parkStats?.volAccel5);
      const volAccel10 = Boolean(parkStats?.volAccel10);
      const volAccel = Boolean(parkStats?.volAccel) || volAccel5 || volAccel10;
      const score = parkIvRatio != null
        ? scoreIntradayVol({ parkIvRatio, termRatio: liveTermRatio, ivPct1y: m.ivPct1y, above50, iv30: liveIv30, spreadPct: liveStrd30?.spreadPct, volAccel, volAccel5, volAccel10 })
        : 0;
      const tradeIdea = liveStrd30 ? {
        contract: `${liveStrd30.expiry} ${liveStrd30.strike} Straddle (${liveStrd30.dte}d)`,
        nbbo: `$${liveStrd30.bid.toFixed(2)} × $${liveStrd30.ask.toFixed(2)}`,
        mid: `$${liveStrd30.mid.toFixed(2)} (${liveStrd30.straddlePct.toFixed(1)}%)`,
        ivPct: `${(liveStrd30.atmIv * 100).toFixed(1)}%`,
        edgeMetric: `TrimHV/IV30 ${parkIvRatio?.toFixed(2) ?? '-'}× · 5d/20d ${Number.isFinite(parkStats?.park5Ratio) ? parkStats.park5Ratio.toFixed(2) + '×' : '-'} · 10d/20d ${Number.isFinite(parkStats?.park10Ratio) ? parkStats.park10Ratio.toFixed(2) + '×' : '-'}${volAccel ? ' ⚡' : ''}`,
        plan: 'EOD Δ-Hedge · +25% TP or 15d'
      } : null;

      const baseHl = qual
        ? (above50 === false ? 'PULLBACK PF 60+' : (elitePf10 ? 'ELITE PF 11.8' : 'CORE PF 10.8'))
        : null;
      const accelLbl = (volAccel5 && volAccel10) ? '⚡ VOL ACCEL 5d+10d' : (volAccel5 ? '⚡ VOL ACCEL 5d' : (volAccel10 ? '⚡ VOL ACCEL 10d' : ''));
      const highlight = baseHl ? (accelLbl ? `${baseHl} · ${accelLbl}` : baseHl) : null;
      strategies.push(buildVerdict(def, checks, { score, highlight, tradeIdea, softWarnings }));
    }

    // ---- 5. Cheap Time Spreads (M1/M2 & M2/M3) ----
    {
      const def = STRATEGY_MAP.get('cheap-time-spread');
      const best = diagTs.bestQualifying || diagTs.pairs.sort((a, b) => {
        const ta = a.pairType === 'M2/M3' ? (a.calPctOfBack / 16) : (a.calPctOfBack / 33);
        const tb = b.pairType === 'M2/M3' ? (b.calPctOfBack / 16) : (b.calPctOfBack / 33);
        return ta - tb;
      })[0] || null;
      const softWarnings = [];
      if (isBiotech) softWarnings.push(`⚠ Biotech / Pharma (${industry || sector}) — check FDA/PDUFA & clinical trial calendar before trading unhedged`);
      if (liveClose < 7 || liveClose > 300) softWarnings.push(`Price $${liveClose.toFixed(2)} outside $7–$300 backtest cap`);

      const pctTarget = best?.pairType === 'M2/M3' ? 16.0 : 33.0;
      const pctOk = best ? best.calPctOfBack < pctTarget : false;
      const pctNear = best ? best.calPctOfBack < (pctTarget + 3.0) : false;
      const erOk = best ? best.erPosition !== 'erInFront' : false;
      const baseOk = best
        ? (best.erPosition === 'erInBack' || (best.backVsBase != null && best.backVsBase <= 1.15))
        : false;
      const baseNear = best && best.erPosition === 'exEr' && best.backVsBase != null && best.backVsBase <= 1.25;
      const divOk = !hasDividend && !(best?.divDistortion);

      const pairSummary = diagTs.pairs.map(p =>
        `${p.pairType}: ${p.calPctOfBack}% of back ($${p.calMid}, ${p.erPosition === 'erInFront' ? 'ER in Front' : (p.erPosition === 'erInBack' ? 'ER in Back' : 'Ex-ER')}${p.backVsBase != null ? `, Base ${p.backVsBase}×` : ''})`
      ).join(' | ');

      const checks = [
        { label: 'Zero Dividends', value: hasDividend ? 'Pays Dividend' : (best?.divDistortion ? 'Ex-Div Parity Distortion' : 'None'), target: 'No Dividends', pass: divOk },
        { label: best ? `${best.pairType} % of Back` : 'Monthly Calendar', value: best ? `${best.calPctOfBack}% ($${best.calMid})` : 'No primary monthlies', target: `< ${pctTarget}%`, pass: pctOk, near: pctNear },
        { label: 'ER Position', value: best ? (best.erPosition === 'erInFront' ? 'ER in Front (Trap)' : (best.erPosition === 'erInBack' ? 'ER in Back ✓' : 'Ex-ER ✓')) : 'N/A', target: 'Not in Front Leg', pass: erOk },
        { label: 'Back IV / 1Y Base', value: best?.backVsBase != null ? `${best.backVsBase.toFixed(2)}× (Base ${fmtPct(baseVol)})` : 'N/A', target: best?.erPosition === 'erInBack' ? 'Any (ER-Back)' : '≤ 1.15× (≤ 1.00× Star)', pass: baseOk, near: baseNear },
        { label: 'Leg Liquidity', value: best ? `Min OI ${best.minOi} · Max Sprd ${best.maxLegSpreadPct}%` : 'N/A', target: 'OI ≥ 200, Sprd ≤ 25%', pass: Boolean(best?.liqOk), near: Boolean(best && best.minOi >= 120 && best.maxLegSpreadPct <= 30) },
        { label: 'Price Cap', value: `$${liveClose.toFixed(2)}`, target: '$7–$300', pass: liveClose >= 7 && liveClose <= 300 && !isEtf, soft: true }
      ];

      const tradeIdea = best ? {
        contract: `${best.frontExp.slice(5)}/${best.backExp.slice(5)} ${best.strike}${best.cp} (${best.pairType})`,
        nbbo: `$${best.calBid.toFixed(2)} × $${best.calAsk.toFixed(2)}`,
        mid: `$${best.calMid.toFixed(2)} (${best.calPctOfBack}% of back)`,
        ivPct: `${best.frontIvPct ?? '-'}% / ${best.backIvPct ?? '-'}%`,
        edgeMetric: pairSummary || `${best.calPctOfBack}% of back`,
        plan: best.cls?.exitPlan || (best.pairType === 'M2/M3' ? 'Unhedged · Exit 15d' : 'Unhedged · Exit 5-7d')
      } : null;

      const highlight = best?.cls ? `${best.cls.tsTag} · ${best.cls.pfLabel}` : null;
      strategies.push(buildVerdict(def, checks, { score: best?.score || 0, highlight, tradeIdea, softWarnings }));
    }

    // ---- 6. Pre-ER Earnings Calendar (Forward Vol) ----
    {
      const def = STRATEGY_MAP.get('pre-er-calendar');
      const erMsVal = nextEr !== 'N/A' ? Date.parse(nextEr) : NaN;
      const erBackPairs = (diagTs.pairs || []).filter(p => p.erPosition === 'erInBack').map(p => {
        const fIv = (p.frontIvPct || 0) / 100, bIv = (p.backIvPct || 0) / 100;
        const dteSpan = Math.max(3, p.backDte - p.frontDte);
        const fwdVar = (fIv > 0 && bIv > 0) ? ((bIv ** 2) * (p.backDte / 365) - (fIv ** 2) * (p.frontDte / 365)) : NaN;
        const expFwdVar = (erDecomp?.medEventVar2d > 0 && erDecomp?.medBaseVol > 0)
          ? (erDecomp.medEventVar2d + (erDecomp.medBaseVol ** 2) * (Math.max(1, dteSpan - 2) / 365))
          : NaN;
        const fwdVolRatio = (fwdVar > 0 && expFwdVar > 0) ? Math.sqrt(fwdVar / expFwdVar) : null;
        const baseVolRatio = (fIv > 0 && erDecomp?.medBaseVol > 0) ? (fIv / erDecomp.medBaseVol) : null;
        const erAfterFront = Number.isFinite(erMsVal) ? Math.round((erMsVal - Date.parse(p.frontExp)) / 86400000) : null;
        const cls = (!p.divDistortion && p.liqOk && !hasDividend)
          ? classifyPreErCalendar({ pairType: p.pairType, calPctOfBack: p.calPctOfBack, erPosition: p.erPosition, erAfterFront, fwdVolRatio, baseVolRatio })
          : null;
        const score = cls
          ? scorePreErCalendar({ pairType: p.pairType, calPctOfBack: p.calPctOfBack, pfNum: cls.pfNum, fwdVolRatio, baseVolRatio, maxLegSpreadPct: p.maxLegSpreadPct })
          : 0;
        return { ...p, fwdVolRatio, baseVolRatio, erAfterFront, cls, score };
      });
      const best = erBackPairs.sort((a, b) => (b.score - a.score) || ((a.fwdVolRatio ?? 99) - (b.fwdVolRatio ?? 99)))[0] || null;

      const softWarnings = [];
      if (isBiotech) softWarnings.push(`⚠ Biotech / Pharma (${industry || sector}) — check FDA/PDUFA & clinical trial calendar`);
      if (liveClose < 7 || liveClose > 300) softWarnings.push(`Price $${liveClose.toFixed(2)} outside $7–$300 backtest cap`);

      const divOk = !hasDividend && !(best?.divDistortion);
      const isM12 = !best || best.pairType === 'M1/M2';
      const timingOk = best ? (isM12 ? (best.erAfterFront >= 1 && best.erAfterFront <= 10) : true) : false;
      const fwdOk = best?.fwdVolRatio != null && best.fwdVolRatio < 0.90;
      const calTarget = isM12 ? 42.0 : 16.0;
      const calOk = best ? best.calPctOfBack < calTarget : false;
      const baseOk = best ? (isM12 ? true : (best.baseVolRatio != null && best.baseVolRatio <= 1.00)) : false;

      const checks = [
        { label: 'Zero Dividends', value: hasDividend ? 'Pays Dividend' : (best?.divDistortion ? 'Ex-Div Parity Distortion' : 'None'), target: 'No Dividends', pass: divOk },
        { label: 'ER-in-Back Timing', value: best ? `${best.pairType} · ER +${best.erAfterFront ?? '?'}d after front` : (daysToEr != null ? `No ER-in-Back pair (ER ${daysToEr}d)` : 'No ER'), target: isM12 ? 'ER 1–10d after M1' : 'ER in M3', pass: Boolean(best && timingOk), near: Boolean(best && isM12 && best.erAfterFront >= 1 && best.erAfterFront <= 14) },
        { label: 'Forward Vol Ratio', value: best?.fwdVolRatio != null ? `${best.fwdVolRatio.toFixed(2)}× hist` : 'N/A', target: '< 0.90×', pass: fwdOk, near: best?.fwdVolRatio != null && best.fwdVolRatio < 0.98 },
        { label: isM12 ? 'M1/M2 % of Back' : 'M2/M3 % of Back', value: best ? `${best.calPctOfBack}% ($${best.calMid})` : 'N/A', target: isM12 ? '< 33% Gold (< 42% Mid)' : '< 16% + Base ≤ 1.00×', pass: calOk && baseOk, near: best ? best.calPctOfBack < (calTarget + 3) : false },
        { label: 'Leg Liquidity', value: best ? `Min OI ${best.minOi} · Max Sprd ${best.maxLegSpreadPct}%` : 'N/A', target: 'OI ≥ 200, Sprd ≤ 25%', pass: Boolean(best?.liqOk), near: Boolean(best && best.minOi >= 120) },
        { label: 'Price Cap', value: `$${liveClose.toFixed(2)}`, target: '$7–$300', pass: liveClose >= 7 && liveClose <= 300 && !isEtf, soft: true }
      ];

      const tradeIdea = best ? {
        contract: `${best.frontExp.slice(5)}/${best.backExp.slice(5)} ${best.strike}${best.cp} (${best.pairType})`,
        nbbo: `$${best.calBid.toFixed(2)} × $${best.calAsk.toFixed(2)}`,
        mid: `$${best.calMid.toFixed(2)} (${best.calPctOfBack}% of back)`,
        ivPct: `${best.frontIvPct ?? '-'}% / ${best.backIvPct ?? '-'}%`,
        edgeMetric: `FwdVol ${best.fwdVolRatio?.toFixed(2) ?? '-'}× · ER +${best.erAfterFront ?? '?'}d`,
        plan: best.cls?.exitPlan || (isM12 ? 'Unhedged · Exit 5-7d pre-M1' : 'Unhedged · Exit 15d pre-ER')
      } : null;

      const highlight = best?.cls ? `${best.cls.calTag} · ${best.cls.pfLabel}` : null;
      strategies.push(buildVerdict(def, checks, { score: best?.score || 0, highlight, tradeIdea, softWarnings }));
    }

    // Sort: PASS first (by score desc), then NEAR_MISS (by potentialScore desc), then FAIL
    const rankOrder = { PASS: 0, NEAR_MISS: 1, FAIL: 2 };
    strategies.sort((a, b) => (rankOrder[a.status] - rankOrder[b.status]) || (b.potentialScore - a.potentialScore));

    return {
      ticker: sym,
      testedAt: nowMs,
      snapshot: {
        name: infoObj.full_name || infoObj.short_name || sym,
        sector,
        industry,
        issueType,
        close: Number(liveClose.toFixed(2)),
        sma50: Number(m.sma50.toFixed(2)),
        above50,
        ret20Pct: Number((m.ret20 * 100).toFixed(1)),
        iv30Pct: Number((liveIv30 * 100).toFixed(1)),
        iv90Pct: Number((liveIv90 * 100).toFixed(1)),
        medIv90Pct: Number((baseVol * 100).toFixed(1)),
        ivPct1y: Number.isFinite(m.ivPct1y) ? Math.round(m.ivPct1y * 100) : null,
        termRatio: Number.isFinite(liveTermRatio) ? Number(liveTermRatio.toFixed(2)) : null,
        corrSpotVol: Number.isFinite(m.corrSpotVol) ? Number(m.corrSpotVol.toFixed(2)) : null,
        trimParkPct: Number.isFinite(trimPark20) ? Number((trimPark20 * 100).toFixed(1)) : null,
        parkIvRatio: (Number.isFinite(trimPark20) && liveIv30 > 0) ? Number((trimPark20 / liveIv30).toFixed(2)) : null,
        rebateRate: borrow?.rebateRate != null ? Number(borrow.rebateRate.toFixed(1)) : null,
        feeRate: borrow?.feeRate != null ? Number(borrow.feeRate.toFixed(1)) : null,
        negRate: Boolean(borrow?.negRate),
        nextEr,
        daysToEr,
        hasDividend,
        isBiotech
      },
      strategies
    };
  }
}
