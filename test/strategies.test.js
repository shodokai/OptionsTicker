import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getHolidayVolMultiplier,
  getIntradayRemainingShare,
  getExpiryTdIvMultiplier,
  isIndexOrEtfSymbol
} from '../lib/normalizer.js';
import {
  isBiotechIndustry,
  isPennyIncrementChain,
  prefilterScreenerForStrategies,
  diffNewStrategyEntries,
  getDueScheduledSlot,
  classifyDeepContangoVolToday,
  scoreDeepContango,
  detectPreAnnouncement,
  decomposeHistoricalEarnings,
  isPreErQualifying,
  classifyPreErTier,
  isPreErElitePf5,
  scorePreErStraddle,
  computeParkinsonStats,
  computeTrimmedParkinson20,
  isIntradayVolQualifying,
  isIntradayVolElitePf10,
  scoreIntradayVol,
  checkOptionLiquidity,
  classifyTimeSpread,
  scoreTimeSpread,
  classifyPreErCalendar,
  scorePreErCalendar,
  computeUnifiedRank,
  StrategyEngine
} from '../lib/strategies.js';

test('prefilterScreenerForStrategies filters by price, opt vol, IV cap, and ex-earnings for each strategy', () => {
  const nowMs = Date.parse('2026-12-21T15:00:00Z');
  const rows = [
    // Valid for both (70d to ER — clean ex-ER)
    { ticker: 'PLTR', issue_type: 'Common Stock', close: 204, avg_30_day_call_volume: 100000, avg_30_day_put_volume: 80000, iv30d: 0.44, volatility_90: 0.53, iv_percentile_1y: 6, next_earnings_date: '2027-03-01' },
    // Excluded from Deep Contango (42d to ER < 55d earnings-kink window), still allowed in Neg-Rate (>20d)
    { ticker: 'ERKINK', issue_type: 'Common Stock', close: 95, avg_30_day_call_volume: 4000, avg_30_day_put_volume: 2000, iv30d: 0.35, volatility_90: 0.45, iv_percentile_1y: 12, next_earnings_date: '2027-02-01' },
    // Excluded from all strategies (<$7 uniform minimum price floor)
    { ticker: 'HSAI', issue_type: 'ADR', close: 5.8, avg_30_day_call_volume: 800, avg_30_day_put_volume: 425, iv30d: 0.58, volatility_90: 0.65, iv_percentile_1y: 11, next_earnings_date: '2027-02-20' },
    // Excluded: ETF
    { ticker: 'SPY', issue_type: 'ETF', close: 250, avg_30_day_call_volume: 500000, avg_30_day_put_volume: 500000, iv30d: 0.18, volatility_90: 0.22, iv_percentile_1y: 5, next_earnings_date: null },
    // Excluded: IV > 70% for Deep Contango, but <= 85% for Neg-Rate (even after holiday adjustment)
    { ticker: 'HIGHV', issue_type: 'Common Stock', close: 45, avg_30_day_call_volume: 1000, avg_30_day_put_volume: 500, iv30d: 0.74, volatility_90: 0.85, iv_percentile_1y: 25, next_earnings_date: '2027-03-01' },
    // Excluded: imminent earnings (in 10 days)
    { ticker: 'SOONER', issue_type: 'Common Stock', close: 80, avg_30_day_call_volume: 2000, avg_30_day_put_volume: 1000, iv30d: 0.40, volatility_90: 0.48, iv_percentile_1y: 10, next_earnings_date: '2026-12-31' },
    // Excluded: low option volume (<500)
    { ticker: 'ILLIQ', issue_type: 'Common Stock', close: 50, avg_30_day_call_volume: 100, avg_30_day_put_volume: 150, iv30d: 0.35, volatility_90: 0.42, iv_percentile_1y: 8, next_earnings_date: '2027-03-01' }
  ];

  const { deepContangoPre, negRatePre } = prefilterScreenerForStrategies(rows, nowMs);
  assert.deepEqual(deepContangoPre.map(r => r.ticker), ['PLTR']);
  assert.deepEqual(negRatePre.map(r => r.ticker), ['PLTR', 'ERKINK', 'HIGHV']);
});

test('diffNewStrategyEntries suppresses baseline spam, alerts new entries, and enforces 3-day cooldown', () => {
  const t0 = Date.parse('2026-12-21T15:00:00Z');
  // Baseline run
  const base = diffNewStrategyEntries([{ ticker: 'PLTR' }, { ticker: 'GEO' }], {}, t0, { isBaseline: true });
  assert.equal(base.newAlerts.length, 0);
  assert.ok(base.updatedSeenMap.PLTR > 0);

  // 2 hours later: GTLB enters, PLTR stays -> only GTLB alerts & gets NEW badge
  const t1 = t0 + 2 * 3600 * 1000;
  const run2 = diffNewStrategyEntries([{ ticker: 'PLTR' }, { ticker: 'GTLB' }], base.updatedSeenMap, t1, { isBaseline: false });
  assert.deepEqual(run2.newAlerts.map(r => r.ticker), ['GTLB']);
  assert.equal(run2.markedRows.find(r => r.ticker === 'GTLB').isNew, true);
  assert.equal(run2.markedRows.find(r => r.ticker === 'PLTR').isNew, false);

  // 1 hour later (next run): GTLB is still present -> NO longer marked NEW
  const run2b = diffNewStrategyEntries([{ ticker: 'PLTR' }, { ticker: 'GTLB' }], run2.updatedSeenMap, t1 + 3600 * 1000, { isBaseline: false });
  assert.equal(run2b.newAlerts.length, 0);
  assert.equal(run2b.markedRows.find(r => r.ticker === 'GTLB').isNew, false);

  // 1 day later: GEO flickers back in -> still inside 3-day cooldown, should NOT re-alert
  const t2 = t0 + 24 * 3600 * 1000;
  const run3 = diffNewStrategyEntries([{ ticker: 'GEO' }], run2b.updatedSeenMap, t2, { isBaseline: false });
  assert.equal(run3.newAlerts.length, 0);
  assert.equal(run3.markedRows.find(r => r.ticker === 'GEO').isNew, false);

  // 4 days later: GEO re-enters after cooldown -> SHOULD alert again
  const t3 = t0 + 4 * 24 * 3600 * 1000;
  const run4 = diffNewStrategyEntries([{ ticker: 'GEO' }], run3.updatedSeenMap, t3, { isBaseline: false });
  assert.deepEqual(run4.newAlerts.map(r => r.ticker), ['GEO']);
  assert.equal(run4.markedRows.find(r => r.ticker === 'GEO').isNew, true);
});

test('getDueScheduledSlot fires on 09:45, 12:00, 14:30 ET weekdays and skips weekends or already-ran slots', () => {
  const ran = new Set();
  // Mon Dec 21, 2026 09:48 ET = 14:48 UTC (EST = UTC-5)
  const mon0948 = Date.parse('2026-12-21T14:48:00Z');
  const slot1 = getDueScheduledSlot(mon0948, ran);
  assert.equal(slot1, '2026-12-21@09:45');
  ran.add(slot1);
  // Second check in same window returns null
  assert.equal(getDueScheduledSlot(mon0948 + 60000, ran), null);

  // Mon Dec 21, 2026 11:00 ET = 16:00 UTC -> not due
  assert.equal(getDueScheduledSlot(Date.parse('2026-12-21T16:00:00Z'), ran), null);

  // Mon Dec 21, 2026 12:02 ET = 17:02 UTC -> 12:00 slot due
  assert.equal(getDueScheduledSlot(Date.parse('2026-12-21T17:02:00Z'), ran), '2026-12-21@12:00');

  // Mon Dec 21, 2026 14:32 ET = 19:32 UTC -> 14:30 slot due
  assert.equal(getDueScheduledSlot(Date.parse('2026-12-21T19:32:00Z'), ran), '2026-12-21@14:30');

  // Sun Dec 20, 2026 09:48 ET -> weekend, returns null
  assert.equal(getDueScheduledSlot(Date.parse('2026-12-20T14:48:00Z'), new Set()), null);
});

test('StrategyEngine runs shared waterfall, caches daily history, and skips borrow/greeks calls for filtered-out tickers', async () => {
  const calls = [];
  // Build 70-day synthetic uptrending series with negative spot-vol correlation for GOOD, and downtrend for BAD
  function makeSeries(isUp) {
    const out30 = [];
    const out90 = [];
    let px = 100;
    let iv = 0.55;
    const baseMs = Date.parse('2026-09-01');
    for (let i = 0; i < 70; i++) {
      const d = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
      const step = isUp ? (i % 3 === 0 ? -0.4 : 0.9) : (i % 3 === 0 ? 0.3 : -0.9);
      px = Math.max(25, px + step);
      iv = Math.max(0.25, Math.min(0.65, iv - step * 0.006));
      out30.push({ date: d, price: px, implied_volatility: iv });
      out90.push({ date: d, implied_volatility: iv / 0.82 }); // 0.82 contango
    }
    return { out30, out90 };
  }
  const goodSeries = makeSeries(true);
  const badSeries = makeSeries(false);

  const mockUw = {
    async fetchUwJsonSafe(ep, params = {}) {
      calls.push(ep);
      if (ep === '/api/screener/stocks') {
        return {
          data: [
            { ticker: 'GOOD', issue_type: 'Common Stock', close: 130, avg_30_day_call_volume: 4000, avg_30_day_put_volume: 1000, iv30d: 0.38, volatility_90: 0.46, iv_percentile_1y: 5, next_earnings_date: '2027-02-20' },
            { ticker: 'BAD', issue_type: 'Common Stock', close: 60, avg_30_day_call_volume: 2000, avg_30_day_put_volume: 1000, iv30d: 0.45, volatility_90: 0.55, iv_percentile_1y: 8, next_earnings_date: '2027-02-20' }
          ]
        };
      }
      if (ep.includes('/GOOD/volatility/realized')) return { data: params.days === 63 ? goodSeries.out90 : goodSeries.out30 };
      if (ep.includes('/BAD/volatility/realized')) return { data: params.days === 63 ? badSeries.out90 : badSeries.out30 };
      if (ep.includes('/options-volume')) return { data: [] };
      if (ep === '/api/shorts/GOOD/data') {
        return { data: [{ timestamp: '2026-12-21T10:00:00Z', fee_rate: '15.0', rebate_rate: '-10.8', short_shares_available: 150000 }] };
      }
      if (ep.includes('/expiry-breakdown')) return { data: [{ expires: '2027-01-29' }] };
      if (ep.includes('/greeks')) {
        return {
          data: [
            { strike: 130, call_delta: 0.50, call_volatility: 0.42 },
            { strike: 145, call_delta: 0.25, call_volatility: 0.39 }
          ]
        };
      }
      return { data: [] };
    }
  };

  const engine = new StrategyEngine(mockUw);
  const res = await engine.runStrategies('all', { forceRefresh: true });

  assert.equal(res['deep-contango-25d'].rows.length, 1);
  assert.equal(res['deep-contango-25d'].rows[0].ticker, 'GOOD');
  assert.equal(res['deep-contango-25d'].rows[0].callSkewPts, -3.0);

  assert.equal(res['neg-rate-coiled'].rows.length, 1);
  assert.equal(res['neg-rate-coiled'].rows[0].ticker, 'GOOD');
  assert.equal(res['neg-rate-coiled'].rows[0].rebateRate, -10.8);

  // Verify waterfall efficiency: BAD (below 50-DMA) must NEVER trigger /shorts/BAD/data or /BAD/greeks!
  assert.equal(calls.some(c => c.includes('/shorts/BAD/')), false);
  assert.equal(calls.some(c => c.includes('/BAD/greeks')), false);

  // Verify daily history cache: GOOD's volatility/realized was only fetched ONCE (2 calls: days=21 & 63), NOT twice across both strategies!
  const goodVolCalls = calls.filter(c => c.includes('/GOOD/volatility/realized')).length;
  assert.equal(goodVolCalls, 2);
});

test('StrategyEngine.refreshSingleTicker updates still-valid row live and invalidates when skew bids up or rebate flips positive', async () => {
  const out30 = [];
  const out90 = [];
  let px = 100;
  let iv = 0.55;
  const baseMs = Date.parse('2026-09-01');
  for (let i = 0; i < 70; i++) {
    const d = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    const step = i % 3 === 0 ? -0.4 : 0.9;
    px += step;
    iv = Math.max(0.25, iv - step * 0.006);
    out30.push({ date: d, price: px, implied_volatility: iv });
    out90.push({ date: d, implied_volatility: iv / 0.82 });
  }

  let live25dIv = 0.39; // starts cheap vs 0.42 ATM
  let liveRebate = -8.5;

  const mockUw = {
    async fetchUwJsonSafe(ep, params = {}) {
      if (ep.includes('/stock-state')) return { data: { close: 134.5 } };
      if (ep.includes('/interpolated-iv')) return { data: [{ days: 30, volatility: 0.38 }, { days: 90, volatility: 0.47 }] };
      if (ep.includes('/volatility/realized')) return { data: params.days === 63 ? out90 : out30 };
      if (ep.includes('/options-volume')) return { data: [] };
      if (ep.includes('/shorts/TEST/data')) return { data: [{ timestamp: '2026-12-21T15:00:00Z', fee_rate: String(4.2 - liveRebate), rebate_rate: String(liveRebate), short_shares_available: 100000 }] };
      if (ep.includes('/expiry-breakdown')) return { data: [{ expires: '2027-01-29' }] };
      if (ep.includes('/greeks')) {
        return {
          data: [
            { strike: 135, call_delta: 0.50, call_volatility: 0.42 },
            { strike: 150, call_delta: 0.25, call_volatility: live25dIv }
          ]
        };
      }
      return { data: [] };
    }
  };

  const engine = new StrategyEngine(mockUw);

  // 1. Deep Contango still valid -> updates close and callSkewPts
  const okRes = await engine.refreshSingleTicker('deep-contango-25d', 'TEST', { ticker: 'TEST', close: 130, nextEr: '2027-02-20' });
  assert.equal(okRes.stillValid, true);
  assert.equal(okRes.row.close, 134.5);
  assert.equal(okRes.row.callSkewPts, -3.0);

  // 2. Call wing bids up (+2.0 pts over ATM) -> invalidated with reason!
  live25dIv = 0.44;
  const badSkew = await engine.refreshSingleTicker('deep-contango-25d', 'TEST', okRes.row);
  assert.equal(badSkew.stillValid, false);
  assert.ok(badSkew.reasons.some(r => r.includes('25d call wing bid up')));

  // 3. Neg-Rate: rebate flips positive -> invalidated with reason!
  liveRebate = 1.5;
  const badReb = await engine.refreshSingleTicker('neg-rate-coiled', 'TEST', { ticker: 'TEST', close: 134.5, nextEr: '2027-02-20' });
  assert.equal(badReb.stillValid, false);
  assert.ok(badReb.reasons.some(r => r.includes('Rebate no longer negative')));
});

test('StrategyEngine.getLive25dSkew extracts 25d call NBBO market, mid, spread %, delta, and IV from /option-contracts', async () => {
  const mockUw = {
    async fetchUwJsonSafe(ep) {
      if (ep.includes('/expiry-breakdown')) return { data: [{ expires: '2027-01-29' }] };
      if (ep.includes('/option-contracts')) {
        return {
          data: [
            { option_symbol: 'PLTR270129C00205000', delta: 0.51, implied_volatility: 0.445, nbbo_bid: 12.10, nbbo_ask: 12.40, volume: 900, open_interest: 4200 },
            { option_symbol: 'PLTR270129C00230000', delta: 0.24, implied_volatility: 0.415, nbbo_bid: 3.25, nbbo_ask: 3.55, volume: 246, open_interest: 580 },
            { option_symbol: 'PLTR270129P00205000', delta: -0.49, implied_volatility: 0.460, nbbo_bid: 11.50, nbbo_ask: 11.80, volume: 500, open_interest: 2100 }
          ]
        };
      }
      return { data: [] };
    }
  };
  const engine = new StrategyEngine(mockUw);
  const skew = await engine.getLive25dSkew('PLTR', '2027-02-01', Date.parse('2026-12-21T15:00:00Z'));
  assert.equal(skew.expiry, '2027-01-29');
  assert.equal(skew.preErExp, true);
  assert.equal(skew.c25K, 230);
  assert.equal(skew.c25Delta, 0.24);
  assert.equal(skew.c25IV, 41.5);
  assert.equal(skew.c25Bid, 3.25);
  assert.equal(skew.c25Ask, 3.55);
  assert.equal(skew.c25Mid, 3.4);
  assert.equal(skew.c25SpreadPct, 8.8);
  assert.equal(skew.callSkewPts, -3.0);
  assert.equal(skew.cheapCallWing, true);
});

test('scoreDeepContango weights Extreme Contango (<=0.80) and steep 25d call discounts highest', () => {
  // Max possible score = 12
  const extremeMax = scoreDeepContango({
    termRatio: 0.78,
    callSkewPts: -3.2,
    cheapCallWing: true,
    iv30: 0.28,
    ivPct1y: 0.10,
    bottomHv: true,
    near52w: true,
    callDom: true
  });
  assert.equal(extremeMax, 12);

  // Extreme contango (<=0.80) outscores deep (0.84) which outscores borderline (0.87)
  const sExtreme = scoreDeepContango({ termRatio: 0.79, callSkewPts: -1.0, cheapCallWing: true, iv30: 0.40, ivPct1y: 0.25 });
  const sDeep = scoreDeepContango({ termRatio: 0.84, callSkewPts: -1.0, cheapCallWing: true, iv30: 0.40, ivPct1y: 0.25 });
  const sBorder = scoreDeepContango({ termRatio: 0.87, callSkewPts: -1.0, cheapCallWing: true, iv30: 0.40, ivPct1y: 0.25 });
  assert.equal(sExtreme - sDeep, 1);
  assert.equal(sDeep - sBorder, 1);
  assert.equal(sBorder, 3); // +2 contango, +1 cheap wing
});

test('StrategyEngine.refreshSingleTicker enforces hard contango gate (<=0.88) and flags extremeContango (<=0.80)', async () => {
  const out30 = [];
  const out90 = [];
  let px = 100;
  let iv = 0.55;
  const baseMs = Date.parse('2026-09-01');
  for (let i = 0; i < 70; i++) {
    const d = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    const step = i % 3 === 0 ? -0.4 : 0.9;
    px += step;
    iv = Math.max(0.25, iv - step * 0.006);
    out30.push({ date: d, price: px, implied_volatility: iv });
    out90.push({ date: d, implied_volatility: iv / 0.82 });
  }

  let liveIv30 = 0.34;
  let liveIv90 = 0.48; // ~0.708 raw (~0.75 holiday-adj) -> Extreme Contango year-round!

  const mockUw = {
    async fetchUwJsonSafe(ep, params = {}) {
      if (ep.includes('/stock-state')) return { data: { close: 134.5 } };
      if (ep.includes('/interpolated-iv')) return { data: [{ days: 30, volatility: liveIv30 }, { days: 90, volatility: liveIv90 }] };
      if (ep.includes('/volatility/realized')) return { data: params.days === 63 ? out90 : out30 };
      if (ep.includes('/options-volume')) return { data: [] };
      if (ep.includes('/expiry-breakdown')) return { data: [{ expires: '2027-01-29' }] };
      if (ep.includes('/greeks')) {
        return {
          data: [
            { strike: 135, call_delta: 0.50, call_volatility: 0.40 },
            { strike: 150, call_delta: 0.25, call_volatility: 0.38 }
          ]
        };
      }
      return { data: [] };
    }
  };

  const engine = new StrategyEngine(mockUw);

  // 1. Extreme contango (0.78) -> valid, extremeContango = true, profile = 'Extreme Contango'
  const extRes = await engine.refreshSingleTicker('deep-contango-25d', 'EXTM', { ticker: 'EXTM', close: 130, nextEr: '2027-02-20' });
  assert.equal(extRes.stillValid, true);
  assert.equal(extRes.row.extremeContango, true);
  assert.equal(extRes.row.profile, 'Extreme Contango');

  // 2. Term structure flattens to 0.91 (> 0.88) -> rejected even though IV30% is low!
  liveIv30 = 0.42;
  liveIv90 = 0.46;
  const flatRes = await engine.refreshSingleTicker('deep-contango-25d', 'EXTM', extRes.row);
  assert.equal(flatRes.stillValid, false);
  assert.ok(flatRes.reasons.some(r => r.includes('No longer in deep contango')));
});

test('Pre-ER Free-Gamma Straddle: prefilter, pre-announcement detector, PF>=4 gate, and PF 5+ highlight', () => {
  const nowMs = Date.parse('2026-12-21T15:00:00Z');
  const { preErPre } = prefilterScreenerForStrategies([
    // Valid: $120, 6k opt vol, 40d to ER
    { ticker: 'GOOD', issue_type: 'Common Stock', close: 120, avg_30_day_call_volume: 4000, avg_30_day_put_volume: 2000, iv30d: 0.35, volatility_90: 0.40, next_earnings_date: '2027-01-30' },
    // Valid: $35 (>= $20 lowered price cut)
    { ticker: 'MIDPX', issue_type: 'Common Stock', close: 35, avg_30_day_call_volume: 4000, avg_30_day_put_volume: 2000, iv30d: 0.35, volatility_90: 0.40, next_earnings_date: '2027-01-30' },
    // Excluded: price < $7
    { ticker: 'CHEAP', issue_type: 'Common Stock', close: 5, avg_30_day_call_volume: 4000, avg_30_day_put_volume: 2000, iv30d: 0.35, volatility_90: 0.40, next_earnings_date: '2027-01-30' },
    // Excluded: opt vol < 1,000
    { ticker: 'THIN', issue_type: 'Common Stock', close: 120, avg_30_day_call_volume: 300, avg_30_day_put_volume: 300, iv30d: 0.35, volatility_90: 0.40, next_earnings_date: '2027-01-30' },
    // Excluded: ER too far (>55d)
    { ticker: 'FARER', issue_type: 'Common Stock', close: 120, avg_30_day_call_volume: 4000, avg_30_day_put_volume: 2000, iv30d: 0.35, volatility_90: 0.40, next_earnings_date: '2027-03-05' }
  ], nowMs);
  assert.deepEqual(preErPre.map(r => r.ticker), ['GOOD', 'MIDPX']);

  // Pre-announcement detector catches 12% gap + 18% IV crush, ignores normal trading
  assert.equal(detectPreAnnouncement([
    { date: '2026-12-18', close: 100, iv30: 0.40 },
    { date: '2026-12-21', close: 103, iv30: 0.39 }
  ]), null);
  const caught = detectPreAnnouncement([
    { date: '2026-12-18', close: 100, iv30: 0.40 },
    { date: '2026-12-21', close: 112, iv30: 0.32 }
  ]);
  assert.ok(caught && caught.reason === 'gap+volCrush');

  // PF >= 4 qualifying gates
  assert.equal(isPreErQualifying({ daysToEr: 40, carryRatio: 1.12, baseRatio: 1.05 }), true);  // E40 <= 1.15 standalone
  assert.equal(isPreErQualifying({ daysToEr: 40, carryRatio: 1.18, baseRatio: 0.95 }), true);  // E40 1.15-1.20 + Base<=1.0
  assert.equal(isPreErQualifying({ daysToEr: 40, carryRatio: 1.25, baseRatio: 0.95 }), false); // E40 > 1.20 rejected
  assert.equal(isPreErQualifying({ daysToEr: 20, carryRatio: 0.98, baseRatio: 1.05 }), true);  // E20 <= 1.00 standalone
  assert.equal(isPreErQualifying({ daysToEr: 20, carryRatio: 1.12, baseRatio: 0.96 }), true);  // E20 <= 1.15 + Base<=1.0
  assert.equal(isPreErQualifying({ daysToEr: 20, carryRatio: 1.32, baseRatio: 0.88 }), true);  // E20 <= 1.40 + Base<=0.90
  assert.equal(isPreErQualifying({ daysToEr: 20, carryRatio: 1.32, baseRatio: 0.98 }), false); // E20 > 1.15 needs Base<=0.90

  // v2 Calm BaseVol / Pullback overlay & tier classification
  assert.equal(isPreErQualifying({ daysToEr: 40, carryRatio: 1.12, baseRatio: 0.95, baseVol: 0.62, above50: true, ivPct1y: 0.20 }), false); // high BaseVol > 50% rejected
  assert.equal(isPreErQualifying({ daysToEr: 40, carryRatio: 1.12, baseRatio: 0.95, baseVol: 0.42, above50: true, ivPct1y: 0.55 }), false); // needs Carry<=1.05, <50-DMA, or IV%<=30%
  assert.equal(classifyPreErTier({ daysToEr: 40, carryRatio: 0.96, baseRatio: 0.92, baseVol: 0.55, above50: false })?.pfNum, 31.2); // Pullback Free-Gamma
  assert.equal(classifyPreErTier({ daysToEr: 40, carryRatio: 0.96, baseRatio: 0.92, baseVol: 0.40, above50: true })?.pfNum, 18.0);  // Calm Free-Gamma
  assert.equal(classifyPreErTier({ daysToEr: 40, carryRatio: 1.04, baseRatio: 0.92, baseVol: 0.52, above50: false })?.pfNum, 16.3); // Pullback Low-Carry
  assert.equal(classifyPreErTier({ daysToEr: 40, carryRatio: 1.04, baseRatio: 0.92, baseVol: 0.42, above50: true })?.pfNum, 13.9);  // Calm Low-Carry
  assert.equal(classifyPreErTier({ daysToEr: 40, carryRatio: 1.12, baseRatio: 0.92, baseVol: 0.44, above50: true, ivPct1y: 0.22 })?.pfNum, 10.9); // Core v2

  // Elite v2 highlight tier
  assert.equal(isPreErElitePf5({ daysToEr: 40, carryRatio: 1.04, baseRatio: 0.95, baseVol: 0.42, above50: true }), true);
  assert.equal(isPreErElitePf5({ daysToEr: 20, carryRatio: 1.04, baseRatio: 0.98, baseVol: 0.55, above50: false }), true);
  assert.equal(isPreErElitePf5({ daysToEr: 20, carryRatio: 1.12, baseRatio: 0.88, baseVol: 0.42, above50: true }), false);

  // Max score = 12
  assert.equal(scorePreErStraddle({ daysToEr: 40, carryRatio: 0.92, baseRatio: 0.82, baseVol: 0.40, above50: false, realizedVsImplied: 0.90, spreadPct: 2.5 }), 12);
});

test('decomposeHistoricalEarnings strips 2-day earnings variance and getLiveErStraddle extracts ATM straddle NBBO + live base vol', async () => {
  // Build synthetic 1-year history with 4 earnings jumps (IV30 jumps from 0.30 -> 0.50 pre-ER, crushes to 0.30 post-ER)
  const history = [];
  const baseMs = Date.parse('2025-11-01');
  const erIndices = [30, 95, 160, 225];
  const erDates = [];
  for (let i = 0; i < 260; i++) {
    const d = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    let iv = 0.30;
    let px = 100;
    if (erIndices.includes(i + 1)) iv = 0.50; // t-1 pre-ER
    if (erIndices.includes(i)) { erDates.push(d); px = 107; }
    history.push({ date: d, close: px, iv30: iv });
  }
  const decomp = decomposeHistoricalEarnings(history, erDates);
  assert.ok(decomp);
  assert.equal(decomp.quartersUsed, 4);
  assert.ok(Math.abs(decomp.histBaseVol - 0.30) < 0.01);
  // sqrt((0.5^2 - 0.3^2)*30/365) * 0.7979 * 100 = 9.15%
  assert.ok(decomp.histErMovePct > 8.5 && decomp.histErMovePct < 9.8);

  // Mock live post-ER + pre-ER ATM straddle extraction
  const mockUw = {
    async fetchUwJsonSafe(ep, params = {}) {
      if (ep.includes('/expiry-breakdown')) {
        return { data: [{ expires: '2027-01-15' }, { expires: '2027-02-05' }] };
      }
      if (ep.includes('/option-contracts')) {
        if (params.expiry === '2027-02-05') {
          return {
            data: [
              { option_symbol: 'ACME270205C00100000', nbbo_bid: 5.10, nbbo_ask: 5.30, implied_volatility: 0.44, volume: 420, open_interest: 1200 },
              { option_symbol: 'ACME270205P00100000', nbbo_bid: 4.80, nbbo_ask: 5.00, implied_volatility: 0.43, volume: 380, open_interest: 1100 }
            ]
          };
        }
        return {
          data: [
            { option_symbol: 'ACME270115C00100000', nbbo_bid: 2.40, nbbo_ask: 2.60, implied_volatility: 0.27, volume: 200, open_interest: 600 },
            { option_symbol: 'ACME270115P00100000', nbbo_bid: 2.30, nbbo_ask: 2.50, implied_volatility: 0.27, volume: 180, open_interest: 500 }
          ]
        };
      }
      return { data: [] };
    }
  };
  const engine = new StrategyEngine(mockUw);
  const strd = await engine.getLiveErStraddle('ACME', 100, '2027-01-29', Date.parse('2026-12-21T15:00:00Z'));
  assert.ok(strd);
  assert.equal(strd.expiry, '2027-02-05');
  assert.equal(strd.preExpiry, '2027-01-15');
  assert.equal(strd.strike, 100);
  assert.equal(strd.bid, 9.9);
  assert.equal(strd.ask, 10.3);
  assert.equal(strd.mid, 10.1);
  assert.equal(strd.vol, 800);
  const expectedAdjBase = 0.27 * getHolidayVolMultiplier('2026-12-21', 24).mult;
  assert.ok(Math.abs(strd.liveBaseVol - expectedAdjBase) < 1e-4);
});

test('Intraday Vol / IV30 Dislocation: trimmed Parkinson 20d, prefilter, PF>=8 gate, PF 10+ highlight, and scoring', () => {
  // Build 20 daily bars: 18 normal days (H/L = 1.03) + 2 extreme outlier days (H/L = 1.25),
  // plus duplicate low-volume pre-market rows that must be ignored in favor of max-volume regular-session rows.
  const bars = [];
  const baseMs = Date.parse('2026-11-20');
  for (let i = 0; i < 20; i++) {
    const d = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    // Low-volume pre-market duplicate with bogus wide range -> must be ignored
    bars.push({ date: d, high: 150, low: 100, volume: 1000 });
    const isOutlier = i === 5 || i === 14;
    bars.push({ date: d, high: isOutlier ? 125 : 103, low: 100, volume: 5000000 });
  }
  const trimPark = computeTrimmedParkinson20(bars);
  const expected = Math.sqrt(((Math.log(1.03) ** 2) / (4 * Math.LN2)) * 252);
  assert.ok(Math.abs(trimPark - expected) < 1e-6, `Expected ${expected}, got ${trimPark}`);

  // Prefilter checks ($15-$1000, >=2000 opt vol, >=55d ex-ER, cheap front vol)
  const nowMs = Date.parse('2026-12-21T15:00:00Z');
  const { intradayVolPre } = prefilterScreenerForStrategies([
    // Valid: $95, 5k opt vol, 70d to ER, contango 0.89
    { ticker: 'GOOD', issue_type: 'Common Stock', close: 95, avg_30_day_call_volume: 3000, avg_30_day_put_volume: 2000, iv30d: 0.40, volatility_90: 0.45, iv_percentile_1y: 45, next_earnings_date: '2027-03-01' },
    // Valid via low 1Y IV30% (20%) even with flat term structure (0.98)
    { ticker: 'LOWIV', issue_type: 'Common Stock', close: 150, avg_30_day_call_volume: 2000, avg_30_day_put_volume: 1000, iv30d: 0.30, volatility_90: 0.306, iv_percentile_1y: 20, next_earnings_date: '2027-03-01' },
    // Excluded: ER too close (40d < 55d)
    { ticker: 'SOONER', issue_type: 'Common Stock', close: 95, avg_30_day_call_volume: 3000, avg_30_day_put_volume: 2000, iv30d: 0.40, volatility_90: 0.45, iv_percentile_1y: 15, next_earnings_date: '2027-01-30' },
    // Excluded: low opt vol (<1000)
    { ticker: 'THIN', issue_type: 'Common Stock', close: 95, avg_30_day_call_volume: 300, avg_30_day_put_volume: 300, iv30d: 0.40, volatility_90: 0.45, iv_percentile_1y: 15, next_earnings_date: '2027-03-01' },
    // Excluded: neither contango <= 0.94 nor IV30% <= 30%
    { ticker: 'EXPENSIVE', issue_type: 'Common Stock', close: 95, avg_30_day_call_volume: 3000, avg_30_day_put_volume: 2000, iv30d: 0.45, volatility_90: 0.46, iv_percentile_1y: 60, next_earnings_date: '2027-03-01' }
  ], nowMs);
  assert.deepEqual(intradayVolPre.map(r => r.ticker), ['GOOD', 'LOWIV']);

  // Qualifying gates v2: sweet-spot TrimPark20/IV30 in [0.85, 1.15) AND 1Y IV30% <= 20% AND (term <= 0.85 OR (term <= 0.88 && iv30 <= 0.50))
  assert.equal(isIntradayVolQualifying({ parkIvRatio: 0.96, termRatio: 0.84, ivPct1y: 0.15, iv30: 0.60 }), true);
  assert.equal(isIntradayVolQualifying({ parkIvRatio: 0.88, termRatio: 0.87, ivPct1y: 0.18, iv30: 0.42 }), true);
  assert.equal(isIntradayVolQualifying({ parkIvRatio: 0.96, termRatio: 0.87, ivPct1y: 0.18, iv30: 0.65 }), false); // term > 0.85 needs iv30 <= 0.50
  assert.equal(isIntradayVolQualifying({ parkIvRatio: 0.96, termRatio: 0.84, ivPct1y: 0.35, iv30: 0.40 }), false); // fails AND ivPct1y <= 0.20
  assert.equal(isIntradayVolQualifying({ parkIvRatio: 1.22, termRatio: 0.82, ivPct1y: 0.10, iv30: 0.40 }), false); // post-blowoff >= 1.15x trap
  assert.equal(isIntradayVolQualifying({ parkIvRatio: 0.80, termRatio: 0.82, ivPct1y: 0.10, iv30: 0.40 }), false); // below 0.85x

  // Elite PF 11.8 / Pullback PF 60+ highlight tier
  assert.equal(isIntradayVolElitePf10({ parkIvRatio: 0.95, termRatio: 0.84, ivPct1y: 0.15, above50: true }), true);
  assert.equal(isIntradayVolElitePf10({ parkIvRatio: 0.87, termRatio: 0.87, ivPct1y: 0.15, above50: false }), true); // pullback below 50-DMA
  assert.equal(isIntradayVolElitePf10({ parkIvRatio: 0.87, termRatio: 0.87, ivPct1y: 0.15, above50: true }), false);

  // Max core score = 12; +1 single VOL ACCEL = 13; +2 both 5d+10d VOL ACCEL = 14
  assert.equal(scoreIntradayVol({ parkIvRatio: 0.98, termRatio: 0.82, ivPct1y: 0.10, above50: false, iv30: 0.40, spreadPct: 2.8 }), 12);
  assert.equal(scoreIntradayVol({ parkIvRatio: 0.98, termRatio: 0.82, ivPct1y: 0.10, above50: false, iv30: 0.40, spreadPct: 2.8, volAccel: true }), 13);
  assert.equal(scoreIntradayVol({ parkIvRatio: 0.98, termRatio: 0.82, ivPct1y: 0.10, above50: false, iv30: 0.40, spreadPct: 2.8, volAccel5: true, volAccel10: true }), 14);

  // computeParkinsonStats detects accelerating last-5d (>=1.05x) and last-10d (>=1.00x) range vs 20d baseline
  const accelBars = [];
  for (let i = 0; i < 20; i++) {
    const d = new Date(Date.parse('2026-11-20') + i * 86400000).toISOString().slice(0, 10);
    accelBars.push({ date: d, high: i < 10 ? 102 : 105, low: 100, volume: 1000000 });
  }
  const pStats = computeParkinsonStats(accelBars);
  assert.ok(pStats && pStats.park5Ratio >= 1.05 && pStats.park10Ratio >= 1.00 && pStats.volAccel5 === true && pStats.volAccel10 === true && pStats.volAccel === true);
});

test('StrategyEngine.getLiveAtmStraddle50 prefers ~30-DTE (21–45 DTE) pre-ER ATM straddle over 50+ DTE', async () => {
  const mockUw = {
    async fetchUwJsonSafe(ep) {
      if (ep.includes('/expiry-breakdown')) {
        return { data: [{ expires: '2027-01-15' }, { expires: '2027-02-12' }, { expires: '2027-03-19' }] };
      }
      if (ep.includes('/option-contracts')) {
        return {
          data: [
            { option_symbol: 'ACME270115C00100000', nbbo_bid: 4.20, nbbo_ask: 4.40, implied_volatility: 0.41, volume: 650, open_interest: 2100 },
            { option_symbol: 'ACME270115P00100000', nbbo_bid: 3.90, nbbo_ask: 4.10, implied_volatility: 0.43, volume: 550, open_interest: 1900 }
          ]
        };
      }
      return { data: [] };
    }
  };
  const engine = new StrategyEngine(mockUw);
  const strd = await engine.getLiveAtmStraddle50('ACME', 100.5, '2027-03-01', Date.parse('2026-12-21T15:00:00Z'));
  assert.ok(strd);
  assert.equal(strd.expiry, '2027-01-15'); // 25 DTE (in 21–45 DTE sweet spot, beats 53 DTE!)
  assert.equal(strd.preErExp, true);
  assert.equal(strd.strike, 100);
  assert.equal(strd.bid, 8.1);
  assert.equal(strd.ask, 8.5);
  assert.equal(strd.mid, 8.3);
  assert.equal(strd.vol, 1200);
  assert.ok(Math.abs(strd.atmIv - 0.42) < 1e-6);
});

test('computeTrimmedParkinson20 excludes today partial bar when excludeDate is set', () => {
  const bars = [];
  const baseMs = Date.parse('2026-11-25');
  for (let i = 0; i < 20; i++) {
    const d = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    bars.push({ date: d, high: 104, low: 100, volume: 1000000 });
  }
  // Add today's partial 10:00 AM bar with tiny 0.1% range (date 2026-12-22)
  bars.push({ date: '2026-12-22', high: 100.1, low: 100.0, volume: 200000 });

  const withExclude = computeTrimmedParkinson20(bars, { excludeDate: '2026-12-22' });
  const expected = Math.sqrt(((Math.log(1.04) ** 2) / (4 * Math.LN2)) * 252);
  assert.ok(Math.abs(withExclude - expected) < 1e-6);
});

test('StrategyEngine.exportDailyCache and hydrateDailyCache persist daily calcs with 0 API calls on restart and ignore stale dates', async () => {
  const out30 = [];
  const out90 = [];
  const baseMs = Date.parse('2026-09-01');
  for (let i = 0; i < 70; i++) {
    const d = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    out30.push({ date: d, price: 100 + i * 0.4, implied_volatility: 0.38 });
    out90.push({ date: d, implied_volatility: 0.45 });
  }
  const ohlcBars = [];
  for (let i = 0; i < 22; i++) {
    const d = new Date(Date.parse('2026-11-20') + i * 86400000).toISOString().slice(0, 10);
    ohlcBars.push({ date: d, high: 103, low: 100, volume: 1000000 });
  }

  let apiCalls = 0;
  const mockUw = {
    async fetchUwJsonSafe(ep, params = {}) {
      apiCalls++;
      if (ep.includes('/volatility/realized')) return { data: params.days === 63 ? out90 : out30 };
      if (ep.includes('/options-volume')) return { data: [] };
      if (ep.includes('/earnings/')) return { data: [{ report_date: '2026-10-15' }] };
      if (ep.includes('/ohlc/1d')) return { data: ohlcBars };
      return { data: [] };
    }
  };

  const sessionDate = '2026-12-22';
  const engine1 = new StrategyEngine(mockUw);
  const m1 = await engine1.getDailyMetrics('ACME', sessionDate);
  const er1 = await engine1.getEarningsDates('ACME', sessionDate);
  const decomp1 = await engine1.getErDecomposition('ACME', sessionDate, m1, er1);
  const park1 = await engine1.getTrimmedParkinson20('ACME', sessionDate);
  assert.ok(apiCalls > 0);
  assert.ok(Number.isFinite(park1) && park1 > 0);

  const exported = engine1.exportDailyCache();
  assert.equal(exported.sessionDate, sessionDate);
  assert.equal(exported.dailyMetrics.ACME.history, undefined); // full 2Y array stripped for compact file
  assert.ok(Array.isArray(exported.dailyMetrics.ACME.tailHistory));
  assert.equal(exported.trimmedParkinson20.ACME, park1);

  // Hydrate fresh engine (simulating server restart) -> must make 0 UW API calls!
  apiCalls = 0;
  const engine2 = new StrategyEngine(mockUw);
  assert.equal(engine2.hydrateDailyCache(exported, '2026-12-23'), 0); // stale date ignored
  assert.equal(engine2.hydrateDailyCache(exported, sessionDate), 1);

  const m2 = await engine2.getDailyMetrics('ACME', sessionDate);
  const er2 = await engine2.getEarningsDates('ACME', sessionDate);
  const decomp2 = await engine2.getErDecomposition('ACME', sessionDate, m2, er2);
  const park2 = await engine2.getTrimmedParkinson20('ACME', sessionDate);
  assert.equal(apiCalls, 0);
  assert.equal(m2.close, m1.close);
  assert.deepEqual(er2, er1);
  assert.deepEqual(decomp2, decomp1);
  assert.equal(park2, park1);
});

test('checkOptionLiquidity enforces OI >= 200, spread caps (30% call / 8% straddle), and $0.15 min call bid', () => {
  assert.equal(checkOptionLiquidity({ bid: 1.20, spreadPct: 12.5, oi: 450, isStraddle: false }), null);
  assert.ok(checkOptionLiquidity({ bid: 0.10, spreadPct: 20.0, oi: 500, isStraddle: false })?.includes('bid too low'));
  assert.ok(checkOptionLiquidity({ bid: 0.70, spreadPct: 35.3, oi: 500, isStraddle: false })?.includes('spread too wide'));
  assert.ok(checkOptionLiquidity({ bid: 0.90, spreadPct: 18.0, oi: 85, isStraddle: false })?.includes('OI too thin'));

  assert.equal(checkOptionLiquidity({ spreadPct: 4.5, oi: 320, isStraddle: true }), null);
  assert.ok(checkOptionLiquidity({ spreadPct: 9.2, oi: 500, isStraddle: true })?.includes('Straddle spread too wide'));
  assert.ok(checkOptionLiquidity({ spreadPct: 4.5, oi: 120, isStraddle: true })?.includes('Straddle OI too thin'));
});

test('getLive25dSkew and getLiveAtmStraddle50 favor 3rd-Friday monthly over closer weekly without eliminating weeklies', async () => {
  const nowMs = Date.parse('2026-12-22T15:00:00Z'); // Jan 15, 2027 = 24 DTE (3rd Fri monthly); Jan 22, 2027 = 31 DTE (weekly)
  let mockExps = ['2027-01-15', '2027-01-22'];
  const mockUw = {
    async fetchUwJsonSafe(ep, params = {}) {
      if (ep.includes('/expiry-breakdown')) return { data: mockExps.map(expires => ({ expires })) };
      if (ep.includes('/option-contracts')) {
        const yymmdd = String(params.expiry || '2027-01-15').replace(/-/g, '').slice(2);
        return {
          data: [
            { option_symbol: `ZETA${yymmdd}C00040000`, delta: 0.50, implied_volatility: 0.50, nbbo_bid: 3.10, nbbo_ask: 3.20, volume: 400, open_interest: 800 },
            { option_symbol: `ZETA${yymmdd}P00040000`, delta: -0.50, implied_volatility: 0.50, nbbo_bid: 3.00, nbbo_ask: 3.10, volume: 350, open_interest: 700 },
            { option_symbol: `ZETA${yymmdd}C00045000`, delta: 0.25, implied_volatility: 0.48, nbbo_bid: 0.90, nbbo_ask: 1.00, volume: 220, open_interest: 600 }
          ]
        };
      }
      return { data: [] };
    }
  };
  const engine = new StrategyEngine(mockUw);

  // 1. Both Jan 15 monthly (24 DTE) and Jan 22 weekly (31 DTE) present -> monthly wins despite Jan 22 being closer to 30 DTE!
  const skewMonthly = await engine.getLive25dSkew('ZETA', '2027-03-01', nowMs, { targetDte: 30, minDte: 21, maxDte: 45 });
  assert.equal(skewMonthly.expiry, '2027-01-15');
  const strdMonthly = await engine.getLiveAtmStraddle50('ZETA', 40, '2027-03-01', nowMs);
  assert.equal(strdMonthly.expiry, '2027-01-15');

  // 2. Only weekly in window -> weekly is still selected (not eliminated!)
  mockExps = ['2027-01-22'];
  engine._clearShortChainCacheForTicker('ZETA');
  const skewWeekly = await engine.getLive25dSkew('ZETA', '2027-03-01', nowMs, { targetDte: 30, minDte: 21, maxDte: 45 });
  assert.equal(skewWeekly.expiry, '2027-01-22');
});

test('classifyTimeSpread and scoreTimeSpread classify all v2 winning buckets with exact tags/PFs and reject traps', () => {
  // 1. M2/M3 Ex-ER Ultra-Cheap (< 13.5%) -> PF 45+ (elite)
  const m23Ultra = classifyTimeSpread({ pairType: 'M2/M3', calPctOfBack: 11.2, erPosition: 'exEr', backVsBase: 0.94 });
  assert.equal(m23Ultra.tsTag, 'M2/M3 Ex-ER <13.5%');
  assert.equal(m23Ultra.pfLabel, 'PF 45.0+');
  assert.equal(m23Ultra.elite, true);
  assert.equal(scoreTimeSpread({ pairType: 'M2/M3', calPctOfBack: 11.2, pfNum: m23Ultra.pfNum, backVsBase: 0.94, maxLegSpreadPct: 8.5 }), 12);

  // 2. M2/M3 Ex-ER Quiet (HV/IV <= 0.85, 13.5-16%) -> PF 20.7 (elite)
  const m23Quiet = classifyTimeSpread({ pairType: 'M2/M3', calPctOfBack: 14.5, erPosition: 'exEr', backVsBase: 1.05, hvIvRatio: 0.78 });
  assert.equal(m23Quiet.tsTag, 'M2/M3 Ex-ER Quiet');
  assert.equal(m23Quiet.pfLabel, 'PF 20.7');
  assert.equal(m23Quiet.elite, true);

  // 3. M2/M3 Ex-ER LowBase (13.5-16%, Back <= 1.00x Base, not quiet) -> PF 11.7
  const m23Low = classifyTimeSpread({ pairType: 'M2/M3', calPctOfBack: 14.5, erPosition: 'exEr', backVsBase: 0.96, hvIvRatio: 0.95 });
  assert.equal(m23Low.tsTag, 'M2/M3 Ex-ER LowBase');
  assert.equal(m23Low.pfLabel, 'PF 11.7');

  // 4. M2/M3 Ex-ER Core (13.5-16%, 1.00-1.15x Base, not quiet) -> PF 11.1
  const m23Base = classifyTimeSpread({ pairType: 'M2/M3', calPctOfBack: 14.5, erPosition: 'exEr', backVsBase: 1.08 });
  assert.equal(m23Base.tsTag, 'M2/M3 Ex-ER');
  assert.equal(m23Base.pfLabel, 'PF 11.1');

  // 5. M2/M3 ER-Back Ultra-Cheap (< 13.5%) -> PF 41.9; Core (13.5-16%) -> PF 11.8
  const m23ErUltra = classifyTimeSpread({ pairType: 'M2/M3', calPctOfBack: 13.0, erPosition: 'erInBack', backVsBase: 1.30 });
  assert.equal(m23ErUltra.tsTag, 'M2/M3 ER-Back <13.5%');
  assert.equal(m23ErUltra.pfLabel, 'PF 41.9');
  assert.equal(m23ErUltra.elite, true);
  const m23ErCore = classifyTimeSpread({ pairType: 'M2/M3', calPctOfBack: 14.8, erPosition: 'erInBack', backVsBase: 1.30 });
  assert.equal(m23ErCore.tsTag, 'M2/M3 ER-Back');
  assert.equal(m23ErCore.pfLabel, 'PF 11.8');

  // 6. M1/M2 ER-Back tiers: <28% Quiet (PF 16.4), <28% (PF 8.4), Calm (PF 6.0), Core (PF 4.9)
  const m12ErQuiet = classifyTimeSpread({ pairType: 'M1/M2', calPctOfBack: 26.5, erPosition: 'erInBack', hvIvRatio: 0.80 });
  assert.equal(m12ErQuiet.tsTag, 'M1/M2 ER-Back <28% Quiet');
  assert.equal(m12ErQuiet.pfLabel, 'PF 16.4');
  const m12ErUltra = classifyTimeSpread({ pairType: 'M1/M2', calPctOfBack: 27.5, erPosition: 'erInBack', backVsBase: 1.25 });
  assert.equal(m12ErUltra.tsTag, 'M1/M2 ER-Back <28%');
  assert.equal(m12ErUltra.pfLabel, 'PF 8.4');
  const m12ErCalm = classifyTimeSpread({ pairType: 'M1/M2', calPctOfBack: 30.5, erPosition: 'erInBack', iv30: 0.38, absRet20: 0.05 });
  assert.equal(m12ErCalm.tsTag, 'M1/M2 ER-Back Calm');
  assert.equal(m12ErCalm.pfLabel, 'PF 6.0');
  const m12ErCore = classifyTimeSpread({ pairType: 'M1/M2', calPctOfBack: 30.5, erPosition: 'erInBack', iv30: 0.65, absRet20: 0.14 });
  assert.equal(m12ErCore.tsTag, 'M1/M2 ER-Back');
  assert.equal(m12ErCore.pfLabel, 'PF 4.9');

  // 7. M1/M2 Ex-ER tiers: <28% (PF 10.9) and Core (PF 3.9)
  const m12ExUltra = classifyTimeSpread({ pairType: 'M1/M2', calPctOfBack: 26.0, erPosition: 'exEr', backVsBase: 1.02 });
  assert.equal(m12ExUltra.tsTag, 'M1/M2 Ex-ER <28%');
  assert.equal(m12ExUltra.pfLabel, 'PF 10.9');
  const m12Base = classifyTimeSpread({ pairType: 'M1/M2', calPctOfBack: 29.5, erPosition: 'exEr', backVsBase: 1.08 });
  assert.equal(m12Base.tsTag, 'M1/M2 Ex-ER');
  assert.equal(m12Base.pfLabel, 'PF 3.9');

  // Rejections: ER in Front trap, Ex-ER with elevated back vol (> 1.15x base), and expensive calendars
  assert.equal(classifyTimeSpread({ pairType: 'M1/M2', calPctOfBack: 22.0, erPosition: 'erInFront', backVsBase: 0.90 }), null);
  assert.equal(classifyTimeSpread({ pairType: 'M2/M3', calPctOfBack: 10.0, erPosition: 'erInFront', backVsBase: 0.90 }), null);
  assert.equal(classifyTimeSpread({ pairType: 'M2/M3', calPctOfBack: 11.0, erPosition: 'exEr', backVsBase: 1.22 }), null);
  assert.equal(classifyTimeSpread({ pairType: 'M1/M2', calPctOfBack: 34.0, erPosition: 'erInBack', backVsBase: 0.95 }), null);
  assert.equal(classifyTimeSpread({ pairType: 'M2/M3', calPctOfBack: 16.5, erPosition: 'erInBack', backVsBase: 0.95 }), null);
});

test('StrategyEngine.getLiveTimeSpreads enforces zero-dividend exclusion, 3rd-Friday monthlies, liquidity gates, and ER-in-Front exclusion', async () => {
  const nowMs = Date.parse('2026-12-22T15:00:00Z');

  // 0. Pass 0 prefilter strictly excludes dividend-paying stocks from timeSpreadPre
  const { timeSpreadPre } = prefilterScreenerForStrategies([
    { ticker: 'NODIV', issue_type: 'Common Stock', close: 100, avg_30_day_call_volume: 2000, avg_30_day_put_volume: 1000, iv30d: 0.35, volatility_90: 0.36, next_earnings_date: '2027-04-20', dividend_yield: 0, ttm_dividend: 0, next_dividend_date: null },
    { ticker: 'DIVYIELD', issue_type: 'Common Stock', close: 100, avg_30_day_call_volume: 2000, avg_30_day_put_volume: 1000, iv30d: 0.35, volatility_90: 0.36, next_earnings_date: '2027-04-20', dividend_yield: 0.015 },
    { ticker: 'DIVDATE', issue_type: 'Common Stock', close: 100, avg_30_day_call_volume: 2000, avg_30_day_put_volume: 1000, iv30d: 0.35, volatility_90: 0.36, next_earnings_date: '2027-04-20', next_dividend_date: '2027-02-10' }
  ], nowMs);
  assert.deepEqual(timeSpreadPre.map(r => r.ticker), ['NODIV']);

  // 3rd Fridays: Jan 15, 2027 (24 DTE = M1), Feb 19, 2027 (59 DTE = M2), Mar 19, 2027 (87 DTE = M3); Jan 22 is a weekly (ignored)
  const expData = [
    { expires: '2027-01-15' },
    { expires: '2027-01-22' },
    { expires: '2027-02-19' },
    { expires: '2027-03-19' }
  ];

  // Scenario A: Clean non-dividend M2/M3 Ex-ER LowBase -> PF 12.0 Call Calendar
  const mockUwClean = {
    async fetchUwJsonSafe(ep, params = {}) {
      if (ep.includes('/expiry-breakdown')) return { data: expData };
      if (ep.includes('/option-contracts')) {
        if (params.expiry === '2027-01-15') {
          return {
            data: [
              // M1/M2 call expensive (36% of back) so M2/M3 wins cleanly
              { option_symbol: 'CLN270115C00100000', nbbo_bid: 3.10, nbbo_ask: 3.30, implied_volatility: 0.30, volume: 300, open_interest: 800 },
              { option_symbol: 'CLN270115P00100000', nbbo_bid: 3.00, nbbo_ask: 3.20, implied_volatility: 0.30, volume: 300, open_interest: 800 }
            ]
          };
        }
        if (params.expiry === '2027-02-19') {
          return {
            data: [
              { option_symbol: 'CLN270219C00100000', nbbo_bid: 4.90, nbbo_ask: 5.10, implied_volatility: 0.31, volume: 400, open_interest: 1200 },
              { option_symbol: 'CLN270219P00100000', nbbo_bid: 4.90, nbbo_ask: 5.10, implied_volatility: 0.31, volume: 400, open_interest: 1200 }
            ]
          };
        }
        if (params.expiry === '2027-03-19') {
          return {
            data: [
              { option_symbol: 'CLN270319C00100000', nbbo_bid: 5.60, nbbo_ask: 5.80, implied_volatility: 0.32, volume: 350, open_interest: 900 },
              { option_symbol: 'CLN270319P00100000', nbbo_bid: 5.60, nbbo_ask: 5.80, implied_volatility: 0.32, volume: 350, open_interest: 900 }
            ]
          };
        }
      }
      return { data: [] };
    }
  };

  const engineClean = new StrategyEngine(mockUwClean);
  const resClean = await engineClean.getLiveTimeSpreads('CLN', 100.2, '2027-04-20', 0.34, nowMs);
  assert.ok(resClean);
  assert.equal(resClean.pairType, 'M2/M3');
  assert.equal(resClean.cp, 'C');
  assert.equal(resClean.tsTag, 'M2/M3 Ex-ER <13.5%');
  assert.equal(resClean.pfLabel, 'PF 45.0+');
  assert.equal(resClean.frontExp, '2027-02-19');
  assert.equal(resClean.backExp, '2027-03-19');

  // Scenario B: Hidden ex-dividend distortion (Call cal 5.7% vs Put cal 12.3% -> >=4% gap) -> REJECTED cleanly!
  const mockUwDiv = {
    async fetchUwJsonSafe(ep, params = {}) {
      if (ep.includes('/expiry-breakdown')) return { data: expData };
      if (ep.includes('/option-contracts')) {
        if (params.expiry === '2027-01-15') {
          return {
            data: [
              { option_symbol: 'DIVC270115C00100000', nbbo_bid: 3.10, nbbo_ask: 3.30, implied_volatility: 0.30, volume: 300, open_interest: 800 },
              { option_symbol: 'DIVC270115P00100000', nbbo_bid: 3.00, nbbo_ask: 3.20, implied_volatility: 0.30, volume: 300, open_interest: 800 }
            ]
          };
        }
        if (params.expiry === '2027-02-19') {
          return {
            data: [
              { option_symbol: 'DIVC270219C00100000', nbbo_bid: 4.90, nbbo_ask: 5.10, implied_volatility: 0.31, volume: 400, open_interest: 1200 },
              { option_symbol: 'DIVC270219P00100000', nbbo_bid: 4.90, nbbo_ask: 5.10, implied_volatility: 0.31, volume: 400, open_interest: 1200 }
            ]
          };
        }
        if (params.expiry === '2027-03-19') {
          return {
            data: [
              { option_symbol: 'DIVC270319C00100000', nbbo_bid: 5.20, nbbo_ask: 5.40, implied_volatility: 0.32, volume: 350, open_interest: 900 },
              { option_symbol: 'DIVC270319P00100000', nbbo_bid: 5.60, nbbo_ask: 5.80, implied_volatility: 0.32, volume: 350, open_interest: 900 }
            ]
          };
        }
      }
      return { data: [] };
    }
  };
  const engineDiv = new StrategyEngine(mockUwDiv);
  assert.equal(await engineDiv.getLiveTimeSpreads('DIVC', 100.2, '2027-04-20', 0.34, nowMs), null);

  // Scenario C: ER falls on Feb 5 (inside M2 -> ER-in-Front for M2/M3 -> rejected; M1/M2 is 36% of back > 33% -> rejected)
  const resErInM2 = await engineClean.getLiveTimeSpreads('CLN', 100.2, '2027-02-05', 0.34, nowMs);
  assert.equal(resErInM2, null);

  // Scenario D: Low OI (<200) rejects the spread
  const mockUwThin = {
    async fetchUwJsonSafe(ep, params = {}) {
      if (ep.includes('/expiry-breakdown')) return { data: expData };
      if (ep.includes('/option-contracts')) {
        return {
          data: [
            { option_symbol: `THIN${String(params.expiry).replace(/-/g, '').slice(2)}C00100000`, nbbo_bid: 4.00, nbbo_ask: 4.20, implied_volatility: 0.32, volume: 50, open_interest: 120 }
          ]
        };
      }
      return { data: [] };
    }
  };
  const engineThin = new StrategyEngine(mockUwThin);
  assert.equal(await engineThin.getLiveTimeSpreads('THIN', 100, '2027-04-20', 0.34, nowMs), null);
});

test('StrategyEngine.testSymbolAllStrategies returns 5-strategy X-Ray verdicts with soft-flagged price caps and Bio warnings', async () => {
  const out30 = [];
  const out90 = [];
  const ohlc = [];
  const baseMs = Date.parse('2026-09-01');
  for (let i = 0; i < 70; i++) {
    const d = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    const px = 380 + i * 0.6; // >$300 to verify soft-flagged price cap still runs live math!
    out30.push({ date: d, price: px, implied_volatility: 0.45 - i * 0.002 });
    out90.push({ date: d, implied_volatility: 0.46 });
    ohlc.push({ date: d, high: px * 1.015, low: px * 0.985, volume: 2000000 });
  }

  const mockUw = {
    async fetchUwJsonSafe(ep, params = {}) {
      if (ep.includes('/stock-state')) return { data: { close: 422 } };
      if (ep.includes('/interpolated-iv')) return { data: [{ days: 30, volatility: 0.31 }, { days: 90, volatility: 0.42 }] };
      if (ep.includes('/info')) return { data: { full_name: 'BioTest Corp', sector: 'Healthcare', industry_type: 'Biotechnology', issue_type: 'Common Stock', has_dividend: false, next_earnings_date: '2027-04-25' } };
      if (ep.includes('/volatility/realized')) return { data: params.days === 63 ? out90 : out30 };
      if (ep.includes('/earnings/')) return { data: [{ report_date: '2026-10-15' }] };
      if (ep.includes('/ohlc/1d')) return { data: ohlc };
      if (ep.includes('/shorts/')) return { data: [{ fee_rate: 0.4, rebate_rate: 4.5 }] };
      if (ep.includes('/expiry-breakdown')) return { data: [{ expires: '2027-01-15' }, { expires: '2027-02-19' }, { expires: '2027-03-19' }] };
      if (ep.includes('/option-contracts')) {
        const yymmdd = String(params.expiry || '2027-01-15').replace(/-/g, '').slice(2);
        return {
          data: [
            { option_symbol: `BIOT${yymmdd}C00420000`, delta: 0.50, implied_volatility: 0.31, nbbo_bid: 14.8, nbbo_ask: 15.2, volume: 500, open_interest: 1200 },
            { option_symbol: `BIOT${yymmdd}P00420000`, delta: -0.50, implied_volatility: 0.31, nbbo_bid: 14.5, nbbo_ask: 14.9, volume: 450, open_interest: 1100 },
            { option_symbol: `BIOT${yymmdd}C00450000`, delta: 0.25, implied_volatility: 0.29, nbbo_bid: 3.1, nbbo_ask: 3.3, volume: 300, open_interest: 800 }
          ]
        };
      }
      return { data: [] };
    }
  };

  const engine = new StrategyEngine(mockUw);
  const report = await engine.testSymbolAllStrategies('biot');
  assert.equal(report.ticker, 'BIOT');
  assert.equal(report.snapshot.isBiotech, true);
  assert.equal(report.snapshot.hasDividend, false);
  assert.equal(report.strategies.length, 6);

  // Deep Contango should still compute live skew/score and flag NEAR_MISS due to >$300 soft cap (not abort!)
  const deep = report.strategies.find(s => s.id === 'deep-contango-25d');
  assert.ok(deep);
  assert.equal(deep.status, 'NEAR_MISS');
  assert.ok(deep.potentialScore >= 8);
  assert.ok(deep.tradeIdea && deep.tradeIdea.contract.includes('450C'));
  assert.ok(deep.softWarnings.some(w => w.includes('$300')));

  // Cheap Time Spreads should include the Biotech warning
  const ts = report.strategies.find(s => s.id === 'cheap-time-spread');
  assert.ok(ts);
  assert.ok(ts.softWarnings.some(w => w.includes('Biotech')));
});

test('Strategy #6 (Pre-ER Earnings Calendar): classifyPreErCalendar, scorePreErCalendar, and ER 1-10d timing gate', () => {
  // 1. M1/M2 ER 1-10d after M1 + FwdVol < 0.90x + Cal < 33% -> PF 11.9 (elite gold)
  const m12Gold = classifyPreErCalendar({ pairType: 'M1/M2', calPctOfBack: 29.5, erPosition: 'erInBack', erAfterFront: 6, fwdVolRatio: 0.70, baseVolRatio: 1.05 });
  assert.equal(m12Gold.calTag, 'M1/M2 ER 1-10d');
  assert.equal(m12Gold.pfLabel, 'PF 11.9');
  assert.equal(m12Gold.elite, true);
  assert.equal(scorePreErCalendar({ pairType: 'M1/M2', calPctOfBack: 29.5, pfNum: m12Gold.pfNum, fwdVolRatio: 0.70, baseVolRatio: 1.05, maxLegSpreadPct: 8.5 }), 12);

  // 2. M1/M2 ER 1-10d after M1 + FwdVol < 0.90x + Cal 33-42% -> PF 4.0 (MidCal)
  const m12Mid = classifyPreErCalendar({ pairType: 'M1/M2', calPctOfBack: 37.5, erPosition: 'erInBack', erAfterFront: 8, fwdVolRatio: 0.82, baseVolRatio: 1.02 });
  assert.equal(m12Mid.calTag, 'M1/M2 ER 1-10d MidCal');
  assert.equal(m12Mid.pfLabel, 'PF 4.0');
  assert.equal(m12Mid.elite, false);

  // 3. M2/M3 DoubleCheap (Cal < 16%, FwdVol < 0.90x, Base <= 1.00x) -> PF 9.9 (elite gold)
  const m23Dc = classifyPreErCalendar({ pairType: 'M2/M3', calPctOfBack: 12.0, erPosition: 'erInBack', erAfterFront: 22, fwdVolRatio: 0.71, baseVolRatio: 0.92 });
  assert.equal(m23Dc.calTag, 'M2/M3 DoubleCheap');
  assert.equal(m23Dc.pfLabel, 'PF 9.9');
  assert.equal(m23Dc.elite, true);
  assert.equal(scorePreErCalendar({ pairType: 'M2/M3', calPctOfBack: 12.0, pfNum: m23Dc.pfNum, fwdVolRatio: 0.71, baseVolRatio: 0.92, maxLegSpreadPct: 9.0 }), 12);

  // Rejections: ER > 10d after M1 (0.53 PF dead zone), FwdVol >= 0.90x, M2/M3 Base > 1.00x, ER in Front
  assert.equal(classifyPreErCalendar({ pairType: 'M1/M2', calPctOfBack: 28.0, erPosition: 'erInBack', erAfterFront: 24, fwdVolRatio: 0.75, baseVolRatio: 1.05 }), null);
  assert.equal(classifyPreErCalendar({ pairType: 'M1/M2', calPctOfBack: 28.0, erPosition: 'erInBack', erAfterFront: 5, fwdVolRatio: 0.92, baseVolRatio: 1.05 }), null);
  assert.equal(classifyPreErCalendar({ pairType: 'M2/M3', calPctOfBack: 14.0, erPosition: 'erInBack', erAfterFront: 18, fwdVolRatio: 0.75, baseVolRatio: 1.08 }), null);
  assert.equal(classifyPreErCalendar({ pairType: 'M1/M2', calPctOfBack: 28.0, erPosition: 'erInFront', erAfterFront: -3, fwdVolRatio: 0.75, baseVolRatio: 1.05 }), null);
});

test('Deep Contango Today Vol Wake-Up: classifyDeepContangoVolToday PF tiers (UP & DOWN) and score boost', () => {
  // IV30 = 31.75% => daily 1-sigma = 0.3175 / sqrt(252) = ~2.00%
  const iv30 = 0.31749;

  // 1. Quiet Deep Contango (+0.5% = 0.25σ) -> DEEP · PF 5.0
  const quiet = classifyDeepContangoVolToday({ price: 100.5, prevClose: 100, iv30, extremeContango: false });
  assert.equal(quiet.activeToday, false);
  assert.equal(quiet.dcTag, 'DEEP');
  assert.equal(quiet.pfLabel, 'PF 5.0');

  // 1b. Regular Deep + Moderate Wake-Up (+2.3% = +1.15σ) -> ACTIVE TODAY · PF 9.0
  const active115 = classifyDeepContangoVolToday({ price: 102.3, prevClose: 100, iv30, extremeContango: false });
  assert.equal(active115.activeToday, true);
  assert.equal(active115.dcTag, 'ACTIVE TODAY');
  assert.equal(active115.pfLabel, 'PF 9.0');

  // 2. Regular Deep + Big UP (+3.0% = +1.50σ) -> ACTIVE TODAY · PF 10.3
  const activeUp = classifyDeepContangoVolToday({ price: 103.0, prevClose: 100, iv30, extremeContango: false });
  assert.equal(activeUp.activeToday, true);
  assert.equal(activeUp.dcTag, 'ACTIVE TODAY');
  assert.equal(activeUp.pfLabel, 'PF 10.3');
  assert.ok(activeUp.todaySigmaSigned >= 1.45);

  // 3. Regular Deep + Big DOWN (-3.0% = -1.50σ) -> ACTIVE TODAY · PF 10.3 (symmetric!)
  const activeDn = classifyDeepContangoVolToday({ price: 97.0, prevClose: 100, iv30, extremeContango: false });
  assert.equal(activeDn.activeToday, true);
  assert.equal(activeDn.dcTag, 'ACTIVE TODAY');
  assert.equal(activeDn.pfLabel, 'PF 10.3');
  assert.ok(activeDn.todaySigmaSigned <= -1.45);

  // 4. Extreme Contango quiet -> EXTREME · PF 18.5
  const extQuiet = classifyDeepContangoVolToday({ price: 100.4, prevClose: 100, iv30, extremeContango: true });
  assert.equal(extQuiet.activeToday, false);
  assert.equal(extQuiet.dcTag, 'EXTREME');
  assert.equal(extQuiet.pfLabel, 'PF 18.5');

  // 5. Extreme Contango + Big Move (>= 1.25σ) -> EXT + ACTIVE · PF 26.9
  const extAct = classifyDeepContangoVolToday({ price: 103.2, prevClose: 100, iv30, extremeContango: true });
  assert.equal(extAct.activeToday, true);
  assert.equal(extAct.dcTag, 'EXT + ACTIVE');
  assert.equal(extAct.pfLabel, 'PF 26.9');

  // 6. Extreme Contango + Hot Intraday Range (>= 1.40x IV30) -> EXT + ACTIVE · PF 58.6
  const extHot = classifyDeepContangoVolToday({ price: 101.0, prevClose: 100, iv30, dayHigh: 103.5, dayLow: 98.5, extremeContango: true });
  assert.equal(extHot.activeToday, true);
  assert.equal(extHot.dcTag, 'EXT + ACTIVE');
  assert.equal(extHot.pfLabel, 'PF 58.6');

  // 7. Score boost: +2 for activeToday, +3 for >= 1.75σ
  const baseScore = scoreDeepContango({ termRatio: 0.78, callSkewPts: -3.2, cheapCallWing: true, iv30: 0.28, ivPct1y: 0.10, bottomHv: true, near52w: true, callDom: true });
  const actScore = scoreDeepContango({ termRatio: 0.78, callSkewPts: -3.2, cheapCallWing: true, iv30: 0.28, ivPct1y: 0.10, bottomHv: true, near52w: true, callDom: true, activeToday: true, todaySigma: 1.45 });
  const hotScore = scoreDeepContango({ termRatio: 0.78, callSkewPts: -3.2, cheapCallWing: true, iv30: 0.28, ivPct1y: 0.10, bottomHv: true, near52w: true, callDom: true, activeToday: true, todaySigma: 1.90 });
  assert.equal(actScore - baseScore, 2);
  assert.equal(hotScore - baseScore, 3);
});

test('computeUnifiedRank (0-100) ranks all 6 strategies by PF (40), Timing (25), Win% (20), Downside/Exec (15) and applies BIO/spread penalties', () => {
  const extAct = computeUnifiedRank('deep-contango-25d', {
    extremeContango: true, activeToday: true, todaySigma: 1.5, pfNum: 26.9, pfLabel: 'PF 26.9',
    callSkewPts: -2.0, ivPct1y: 8, c25SpreadPct: 6.0, recHedge: '-20d/-25d'
  });
  const erCalM12 = computeUnifiedRank('pre-er-calendar', {
    pairType: 'M1/M2', pfNum: 11.9, pfLabel: 'PF 11.9', erAfterFront: 6,
    fwdVolRatio: 0.72, maxLegSpreadPct: 7.5, minOi: 1200, isBiotech: false
  });
  const erCalBio = computeUnifiedRank('pre-er-calendar', {
    pairType: 'M1/M2', pfNum: 11.9, pfLabel: 'PF 11.9', erAfterFront: 6,
    fwdVolRatio: 0.72, maxLegSpreadPct: 7.5, minOi: 1200, isBiotech: true
  });
  const deepAct = computeUnifiedRank('deep-contango-25d', {
    extremeContango: false, activeToday: true, todaySigma: 1.4, pfNum: 10.3, pfLabel: 'PF 10.3',
    callSkewPts: -1.2, c25SpreadPct: 10.0, recHedge: '-20d'
  });
  const preErE20 = computeUnifiedRank('pre-er-straddle', {
    elitePf5: true, daysToEr: 18, carryRatio: 0.92, baseRatio: 0.82, c25SpreadPct: 3.0
  });
  const negRate = computeUnifiedRank('neg-rate-coiled', {
    rebateRate: -18.0, callSkewPts: -1.5, termRatio: 0.86, c25SpreadPct: 12.0
  });

  // Pillar bounds
  assert.ok(extAct.pfPts === 40 && extAct.timingPts === 22 && extAct.winPts === 20);
  assert.ok(extAct.rankScore >= 90 && extAct.rankScore <= 100);
  // Ordering: Ext+Active (26.9 PF) > M1/M2 ER Cal (11.9 PF) & Pre-ER v2 Elite (13.9 PF) > Deep+Active (10.3 PF) > Neg-Rate Tail (2.4 PF)
  assert.ok(extAct.rankScore > erCalM12.rankScore);
  assert.ok(extAct.rankScore > preErE20.rankScore);
  assert.ok(erCalM12.rankScore > deepAct.rankScore);
  assert.ok(preErE20.rankScore > deepAct.rankScore);
  assert.ok(deepAct.rankScore > negRate.rankScore);
  // BIO penalty deducts 3 pts from Downside/Exec on unhedged calendars
  assert.equal(erCalM12.downsidePts - erCalBio.downsidePts, 3);
  assert.equal(erCalBio.metrics.isBioPenalty, true);
});

test('getHolidayVolMultiplier restores true trading-day IV on US holiday windows and filters fake holiday contango', () => {
  // 1. Normal non-holiday 30d window (Aug 3 -> Sep 2, 2026: no holidays) => mult = 1.0000 exactly
  const normal = getHolidayVolMultiplier('2026-08-03', 30);
  assert.equal(normal.holidayDaysLost, 0);
  assert.equal(normal.mult, 1);

  // 2. Christmas / New Year / MLK window (Dec 23, 2026 -> Jan 22, 2027):
  //    empirical weights: Dec 24 (0.60 -> 0.40 lost), Dec 25 (0.10 -> 0.90 lost),
  //    Jan 1 (0.10 -> 0.90 lost), Jan 18 (0.10 -> 0.90 lost) = 3.10 variance days lost
  const xmas30 = getHolidayVolMultiplier('2026-12-23', 30);
  assert.ok(xmas30.holidayDaysLost >= 3.0 && xmas30.holidayDaysLost <= 3.5);
  assert.ok(xmas30.mult > 1.07 && xmas30.mult < 1.09);

  // 3. Fake holiday contango (raw IV30=0.35, raw IV90=0.40 => raw 0.875) passes on normal day
  //    but is properly rejected on Dec 23 because true trading-day ratio is ~0.92 (> 0.90)
  const fakeRow = {
    ticker: 'FAKE', issue_type: 'Common Stock', has_options: true,
    close: 100, avg_30_day_call_volume: 1000, avg_30_day_put_volume: 1000,
    iv30d: 0.35, volatility_90: 0.40, iv_percentile_1y: 30, next_earnings_date: '2027-04-25'
  };
  const augRes = prefilterScreenerForStrategies([fakeRow], Date.parse('2026-08-03T15:00:00Z'));
  const xmasRes = prefilterScreenerForStrategies([fakeRow], Date.parse('2026-12-23T15:00:00Z'));
  assert.deepEqual(augRes.deepContangoPre.map(r => r.ticker), ['FAKE']);
  assert.deepEqual(xmasRes.deepContangoPre.map(r => r.ticker), []);
});

test('getIntradayRemainingShare and getExpiryTdIvMultiplier follow continuous 50-day SPY empirical theta curve', () => {
  // Normal trading day: Wed Dec 23, 2026 (EST = UTC-5)
  const at0930 = Date.parse('2026-12-23T14:30:00Z');
  const at1130 = Date.parse('2026-12-23T16:30:00Z');
  const at1400 = Date.parse('2026-12-23T19:00:00Z');
  const at1600 = Date.parse('2026-12-23T21:00:00Z');

  assert.equal(getIntradayRemainingShare(at0930), 1);
  assert.ok(Math.abs(getIntradayRemainingShare(at1130) - 0.4826) < 0.01);
  assert.ok(getIntradayRemainingShare(at1400) < 0.25 && getIntradayRemainingShare(at1400) > 0.18);
  assert.equal(getIntradayRemainingShare(at1600), 0);

  // 0DTE during RTH: 6.5h of RTH holds 0.67 trading-days of variance inside only 0.27 calendar days,
  // so raw calendar-day 0DTE IV is inflated; TD IV de-inflates it (< 1.0), and de-inflates less at
  // 14:00 ET than at 09:30 ET because the morning variance surge has already burned off.
  const td0dteOpen = getExpiryTdIvMultiplier(at0930, '2026-12-23');
  const td0dte2pm = getExpiryTdIvMultiplier(at1400, '2026-12-23');
  assert.equal(td0dteOpen.is0dte, true);
  assert.equal(td0dte2pm.is0dte, true);
  assert.ok(td0dteOpen.mult > 0.45 && td0dteOpen.mult < td0dte2pm.mult && td0dte2pm.mult < 1.0);

  // 30-DTE across Christmas/New Year/MLK lifts IV significantly vs a normal non-holiday 30-DTE window
  const td30Xmas = getExpiryTdIvMultiplier(at1130, '2027-01-22', { symbol: 'SPY' });
  const td30Norm = getExpiryTdIvMultiplier(Date.parse('2026-08-05T15:30:00Z'), '2026-09-04', { symbol: 'SPY' });
  assert.equal(td30Xmas.is0dte, false);
  assert.equal(td30Xmas.curve, 'index');
  assert.ok(td30Xmas.mult > 1.03 && td30Xmas.mult < 1.08);
  assert.ok(td30Xmas.mult / td30Norm.mult > 1.06);

  // Dual curve: Single stocks burn much faster in the morning than Index/ETFs (10:30 ET: ~49.1% vs ~66.4% left)
  const at1030 = Date.parse('2026-12-23T15:30:00Z');
  assert.equal(isIndexOrEtfSymbol('SPY'), true);
  assert.equal(isIndexOrEtfSymbol('QQQ'), true);
  assert.equal(isIndexOrEtfSymbol('NVDA'), false);
  assert.equal(isIndexOrEtfSymbol('TSLA'), false);
  const remIdx1030 = getIntradayRemainingShare(at1030, { curve: 'index' });
  const remStk1030 = getIntradayRemainingShare(at1030, { curve: 'stock' });
  assert.ok(remStk1030 < 0.50 && remIdx1030 > 0.65);

  const tdNvda = getExpiryTdIvMultiplier(at1030, '2026-12-23', { symbol: 'NVDA' });
  const tdSpy = getExpiryTdIvMultiplier(at1030, '2026-12-23', { symbol: 'SPY' });
  assert.equal(tdNvda.curve, 'stock');
  assert.equal(tdSpy.curve, 'index');
  assert.ok(tdNvda.effectiveVarDays < tdSpy.effectiveVarDays);
});

test('Ex-Biotech/Pharma/MedTech filter strips FDA binary names across all strategies and routes #7/#8 High-Vol scans', () => {
  // isBiotechIndustry catches Biotech, Pharma/Drug, MedTech/Devices, and blank-industry Healthcare, while allowing UNH/CVS
  assert.equal(isBiotechIndustry('Healthcare', 'Biotechnology', 'MRNA'), true);
  assert.equal(isBiotechIndustry('Healthcare', 'Drug Manufacturers', 'LLY'), true);
  assert.equal(isBiotechIndustry('Healthcare', 'Medical Instruments & Supplies', 'ISRG'), true);
  assert.equal(isBiotechIndustry('Healthcare', '', 'INSM'), true);
  assert.equal(isBiotechIndustry('Healthcare', 'Healthcare Plans', 'UNH'), false);
  assert.equal(isBiotechIndustry('Healthcare', '', 'CVS'), false);
  assert.equal(isBiotechIndustry('Technology', 'Semiconductors', 'NVDA'), false);

  const nowMs = Date.parse('2026-08-03T15:00:00Z');
  const farEr = '2026-10-15';
  const rows = [
    // Biotech name that would otherwise qualify for #7 and #8 — must be stripped
    {
      ticker: 'MRNA', issue_type: 'Common Stock', has_options: true,
      sector: 'Healthcare', industry_type: 'Biotechnology',
      close: 80, avg_30_day_call_volume: 5000, avg_30_day_put_volume: 5000,
      iv30d: 0.72, volatility_90: 0.55, iv_percentile_1y: 90, next_earnings_date: farEr
    },
    // MedTech name — must be stripped
    {
      ticker: 'DXCM', issue_type: 'Common Stock', has_options: true,
      sector: 'Healthcare', industry_type: 'Medical Devices',
      close: 95, avg_30_day_call_volume: 4000, avg_30_day_put_volume: 4000,
      iv30d: 0.65, volatility_90: 0.50, iv_percentile_1y: 85, next_earnings_date: farEr
    },
    // Clean non-FDA stock with deep backwardation (1.31) + high IV% (88) — must pass #7 and #8
    {
      ticker: 'CRWD', issue_type: 'Common Stock', has_options: true,
      sector: 'Technology', industry_type: 'Software - Infrastructure',
      close: 180, avg_30_day_call_volume: 8000, avg_30_day_put_volume: 8000,
      iv30d: 0.68, volatility_90: 0.52, iv_percentile_1y: 88, next_earnings_date: farEr
    }
  ];
  const res = prefilterScreenerForStrategies(rows, nowMs);
  assert.deepEqual(res.volSpikeCalPre.map(r => r.ticker), ['CRWD']);
  assert.deepEqual(res.macroPanicPutPre.map(r => r.ticker), ['CRWD']);

  // Unified Rank: #7 ranks above #8, and #8 is strictly sized at ¼ size (0.5% / $10k)
  const r7 = computeUnifiedRank('vol-spike-calendar', {
    termRatio: 1.26, dIv3Pts: 11.5, calPctOfBack: 24.5, maxLegSpreadPct: 7.0, minOi: 1500
  });
  const r8 = computeUnifiedRank('macro-panic-put-credit', {
    termRatio: 1.12, ret10Pct: -14.2, maxLegSpreadPct: 8.0, minOi: 1200
  });
  assert.ok(r7.rankScore > r8.rankScore, `Expected #7 (${r7.rankScore}) > #8 (${r8.rankScore})`);
  assert.match(r8.metrics.sizingLabel, /0\.5% \/ \$10k/);
  assert.match(r7.metrics.sizingLabel, /2% \/ \$25k/);
});

test('isPennyIncrementChain gates <$20 chains to $0.01 ticks and prefilter enforces $7 floor & 1,000 opt vol', () => {
  // Nickel-only quotes under $3.00 -> rejected (false)
  assert.equal(isPennyIncrementChain([
    { nbbo_bid: 0.40, nbbo_ask: 0.45 },
    { nbbo_bid: 0.85, nbbo_ask: 0.95 },
    { nbbo_bid: 1.25, nbbo_ask: 1.35 },
    { nbbo_bid: 2.10, nbbo_ask: 2.25 }
  ]), false);

  // Single stray non-nickel quote is not enough (requires >= 2 penny ticks)
  assert.equal(isPennyIncrementChain([
    { nbbo_bid: 0.42, nbbo_ask: 0.45 },
    { nbbo_bid: 0.85, nbbo_ask: 0.90 }
  ]), false);

  // Penny-pilot quotes ($0.01 increments under $3.00) -> accepted (true)
  assert.equal(isPennyIncrementChain([
    { nbbo_bid: 0.42, nbbo_ask: 0.44 },
    { nbbo_bid: 0.73, nbbo_ask: 0.76 },
    { nbbo_bid: 1.18, nbbo_ask: 1.21 }
  ]), true);

  // Quotes >= $3.00 are ignored (even penny-pilot names trade in nickels above $3)
  assert.equal(isPennyIncrementChain([
    { nbbo_bid: 3.12, nbbo_ask: 3.17 },
    { nbbo_bid: 4.23, nbbo_ask: 4.28 }
  ]), false);

  const nowMs = Date.parse('2026-08-03T15:00:00Z');
  const farEr = '2026-10-15';
  const rows = [
    // $8.50 stock with 1,200 avg opt vol -> passes $7 floor & 1,000 opt vol gate
    {
      ticker: 'SOFI', issue_type: 'Common Stock', has_options: true,
      sector: 'Financial Services', industry_type: 'Credit Services',
      close: 8.50, avg_30_day_call_volume: 700, avg_30_day_put_volume: 500,
      iv30d: 0.62, volatility_90: 0.48, iv_percentile_1y: 85, next_earnings_date: farEr
    },
    // $6.50 stock -> rejected (< $7)
    {
      ticker: 'SUB7', issue_type: 'Common Stock', has_options: true,
      sector: 'Technology', industry_type: 'Software',
      close: 6.50, avg_30_day_call_volume: 3000, avg_30_day_put_volume: 2000,
      iv30d: 0.62, volatility_90: 0.48, iv_percentile_1y: 85, next_earnings_date: farEr
    },
    // $12.00 stock with 850 avg opt vol -> rejected (< 1,000 for #3-#8)
    {
      ticker: 'LOWV', issue_type: 'Common Stock', has_options: true,
      sector: 'Technology', industry_type: 'Software',
      close: 12.00, avg_30_day_call_volume: 500, avg_30_day_put_volume: 350,
      iv30d: 0.62, volatility_90: 0.48, iv_percentile_1y: 85, next_earnings_date: farEr
    }
  ];
  const res = prefilterScreenerForStrategies(rows, nowMs);
  assert.deepEqual(res.volSpikeCalPre.map(r => r.ticker), ['SOFI']);
  assert.deepEqual(res.macroPanicPutPre.map(r => r.ticker), ['SOFI']);
  assert.deepEqual(res.timeSpreadPre.map(r => r.ticker), ['SOFI']);
});











