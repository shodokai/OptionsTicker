import test from 'node:test';
import assert from 'node:assert/strict';
import { UnusualWhalesClient, computeAnnualizedHv, computeRollingHvSeries, normalizeScreenerRow } from '../lib/uwClient.js';

test('computeAnnualizedHv calculates annualized close-to-close realized volatility accurately', () => {
  // Constant prices -> 0.00 HV
  assert.equal(computeAnnualizedHv([100, 100, 100, 100, 100, 100], 5), 0);
  // Too few closes -> null
  assert.equal(computeAnnualizedHv([100, 101, 102], 5), null);
  // Alternating +2% / -2% daily log returns -> ~31.7% annualized
  const closes = [100];
  for (let i = 0; i < 20; i++) {
    closes.push(closes[closes.length - 1] * Math.exp(i % 2 === 0 ? 0.02 : -0.02));
  }
  const hv = computeAnnualizedHv(closes, 20);
  assert.ok(hv > 30 && hv < 35, `Expected ~32.5% HV, got ${hv}`);
});

test('UnusualWhalesClient.getStockSnapshot aggregates quote, IV30/60/90, HV10/20/30/60, earnings, and dividend', async () => {
  const client = new UnusualWhalesClient();
  client.apiKey = 'test-key-uuid';

  const ohlcBars = [];
  let px = 40;
  for (let i = 0; i < 70; i++) {
    const dt = new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10);
    px = Number((px * (i % 2 === 0 ? 1.02 : 0.985)).toFixed(2));
    ohlcBars.push({ date: dt, market_time: 'r', close: String(px) });
  }

  client.fetchUwJson = async (path) => {
    if (path.endsWith('/quote')) {
      return {
        data: {
          last_trade: { price: '49.49', time: 1796142579543, vol: 931197 },
          market_time: 'regular',
          quote: {
            bid: { price: '49.47', size: 200 },
            ask: { price: '49.52', size: 200 },
            time: 1796142594350
          }
        }
      };
    }
    if (path.endsWith('/stock-state')) {
      return {
        data: { close: '49.49', prev_close: '48.41', open: '49.59', high: '49.84', low: '49.34', total_volume: 931197 }
      };
    }
    if (path.endsWith('/info')) {
      return {
        data: {
          symbol: 'FRO',
          full_name: 'Frontline Plc',
          sector: 'Energy',
          issue_type: 'Common Stock',
          next_earnings_date: '2027-02-26',
          announce_time: 'premarket',
          next_earnings_confirmed: false,
          has_dividend: true
        }
      };
    }
    if (path.endsWith('/interpolated-iv')) {
      return {
        data: [
          { date: '2026-12-01', days: 30, volatility: '0.4461' },
          { date: '2026-12-01', days: 60, volatility: '0.4544' },
          { date: '2026-12-01', days: 90, volatility: '0.5209' }
        ]
      };
    }
    if (path.endsWith('/iv-rank')) {
      return {
        data: [
          { date: '2026-11-30', volatility: '0.4707', iv_rank_1y: '41.0' },
          { date: '2026-12-01', volatility: '0.4461', iv_rank_1y: '35.8' }
        ]
      };
    }
    if (path.endsWith('/ohlc/1d')) {
      return { data: ohlcBars };
    }
    const futureDivDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    if (path.endsWith('/dividends')) {
      return {
        data: {
          ticker: 'FRO',
          dividends: [
            { ex_date: '2026-09-18', amount: 3.41 },
            { ex_date: futureDivDate, amount: 2.38 }
          ]
        }
      };
    }
    return null;
  };

  const expectedFutureDivDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const snap = await client.getStockSnapshot('fro');
  assert.equal(snap.symbol, 'FRO');
  assert.equal(snap.fullName, 'Frontline Plc');
  assert.equal(snap.sector, 'ENERGY');
  assert.equal(snap.last, 49.49);
  assert.equal(snap.change, 1.08);
  assert.equal(snap.changePct, 2.23);
  assert.equal(snap.bid, 49.47);
  assert.equal(snap.ask, 49.52);
  assert.equal(snap.bidSize, 200);
  assert.equal(snap.askSize, 200);
  assert.equal(snap.iv30, 44.61);
  assert.equal(snap.iv30Change, -2.46);
  assert.equal(snap.iv60, 45.44);
  assert.equal(snap.iv90, 52.09);
  assert.equal(snap.ivRank, 35.8);
  assert.ok(snap.hv10 > 0);
  assert.ok(snap.hv20 > 0);
  assert.ok(snap.hv30 > 0);
  assert.ok(snap.hv60 > 0);
  assert.equal(snap.earningsDate, '2027-02-26');
  assert.equal(snap.earningsTime, 'BMO');
  assert.equal(snap.earningsConfirmed, false);
  assert.equal(snap.dividendDate, expectedFutureDivDate);
  assert.equal(snap.dividendAmount, 2.38);
  assert.equal(snap.dividendUpcoming, true);

  client.destroy();
});

test('UnusualWhalesClient.getOptionExpiries and getOptionChainExpiry merge OI, volume, term structure, contracts, and greeks', async () => {
  const client = new UnusualWhalesClient();
  client.apiKey = 'test-key-uuid';

  client.fetchUwJson = async (path) => {
    if (path.endsWith('/oi-per-expiry')) {
      return { data: [{ expiry: '2026-12-18', call_oi: 10631, put_oi: 6501 }] };
    }
    if (path.endsWith('/flow-per-expiry')) {
      return [{ expiry: '2026-12-18', call_volume: 1027, put_volume: 87, call_premium: '135000', put_premium: '9200' }];
    }
    if (path.endsWith('/volatility/term-structure')) {
      return { data: [{ expiry: '2026-12-18', dte: 17, volatility: '0.4455', implied_move: '4.05', implied_move_perc: '0.082' }] };
    }
    if (path.endsWith('/expiry-breakdown')) {
      return { data: [{ expires: '2026-12-18', open_interest: 17132, volume: 1114, chains: 24 }] };
    }
    if (path.endsWith('/option-contracts')) {
      return {
        data: [
          {
            option_symbol: 'FRO261218C00050000',
            open_interest: 5047,
            prev_oi: 4682,
            volume: 970,
            nbbo_bid: '1.10',
            nbbo_ask: '1.20',
            last_price: '1.15',
            implied_volatility: '0.4477',
            delta: 0.45,
            gamma: 0.11,
            theta: -0.04,
            vega: 0.04,
            rho: 0.01,
            ask_volume: 700,
            bid_volume: 200,
            total_premium: '115000'
          },
          {
            option_symbol: 'FRO261218P00050000',
            open_interest: 676,
            prev_oi: 670,
            volume: 2,
            nbbo_bid: '3.40',
            nbbo_ask: '3.80',
            last_price: '3.55',
            implied_volatility: null,
            delta: -0.55
          }
        ]
      };
    }
    if (path.endsWith('/greeks')) {
      return {
        data: [
          {
            strike: '50',
            call_option_symbol: 'FRO261218C00050000',
            put_option_symbol: 'FRO261218P00050000',
            call_volatility: '0.4475',
            put_volatility: '0.4529',
            call_charm: '0.012',
            put_charm: '-0.014',
            call_vanna: '0.031',
            put_vanna: '-0.029'
          }
        ]
      };
    }
    return null;
  };

  const exps = await client.getOptionExpiries('FRO');
  assert.equal(exps.symbol, 'FRO');
  assert.equal(exps.expiries.length, 1);
  assert.equal(exps.expiries[0].expiry, '2026-12-18');
  assert.equal(exps.expiries[0].callOi, 10631);
  assert.equal(exps.expiries[0].putOi, 6501);
  assert.equal(exps.expiries[0].callVolume, 1027);
  assert.equal(exps.expiries[0].putVolume, 87);
  assert.equal(exps.expiries[0].atmIv, 44.55);
  assert.equal(exps.expiries[0].impliedMovePct, 8.2);

  const chain = await client.getOptionChainExpiry('FRO', '2026-12-18');
  assert.equal(chain.strikes.length, 1);
  const row50 = chain.strikes[0];
  assert.equal(row50.strike, 50);
  assert.equal(row50.call.oi, 5047);
  assert.equal(row50.call.oiChg, 365);
  assert.equal(row50.call.volume, 970);
  assert.equal(row50.call.mid, 1.15);
  assert.equal(row50.call.iv, 44.77);
  assert.equal(row50.call.charm, 0.012);
  // Put had null implied_volatility on option-contracts -> falls back cleanly to /greeks put_volatility
  assert.equal(row50.put.iv, 45.29);
  assert.equal(row50.put.mid, 3.6);

  client.destroy();
});

test('computeRollingHvSeries computes backward-looking rolling HV aligned to every trading day', () => {
  const closes = [100];
  for (let i = 0; i < 40; i++) {
    closes.push(closes[closes.length - 1] * Math.exp(i % 2 === 0 ? 0.02 : -0.02));
  }
  const hv10 = computeRollingHvSeries(closes, 10);
  assert.equal(hv10.length, closes.length);
  for (let i = 0; i < 10; i++) assert.equal(hv10[i], null);
  assert.ok(hv10[10] > 30 && hv10[10] < 36, `Expected ~33.4% HV10, got ${hv10[10]}`);
  assert.ok(hv10[hv10.length - 1] > 30 && hv10[hv10.length - 1] < 36);
});

test('UnusualWhalesClient.getVolHistory builds IV30/60/120/360 and rolling HV60/360 with interpolation and caching', async () => {
  const client = new UnusualWhalesClient();
  client.apiKey = 'test-key-uuid';

  const calls = [];
  const totalDays = 400;
  const baseDate = Date.UTC(2025, 0, 2);

  client.fetchUwJsonSafe = async (path, params) => {
    calls.push({ path, days: params.days, timeframe: params.timeframe });
    const rows = [];
    let px = 30;
    const ivByDays = { 21: 0.44, 42: 0.46, 63: 0.48, 126: 0.54, 251: 0.42 };
    const ivVal = ivByDays[params.days] ?? 0.45;
    for (let i = 0; i < totalDays; i++) {
      const dt = new Date(baseDate + i * 86400000).toISOString().slice(0, 10);
      px = Number((px * (i % 2 === 0 ? 1.022 : 0.981)).toFixed(4));
      rows.push({
        date: dt,
        price: String(px),
        implied_volatility: String(ivVal)
      });
    }
    return { data: rows };
  };

  const out = await client.getVolHistory('fro', {
    range: '1Y',
    terms: ['iv30', 'iv60', 'iv120', 'iv360', 'hv60', 'hv360']
  });

  assert.equal(out.symbol, 'FRO');
  assert.equal(out.range, '1Y');
  assert.equal(out.dates.length, 255);
  assert.equal(out.series.iv30[out.dates.length - 1], 44);
  assert.equal(out.series.iv60[out.dates.length - 1], 46);
  // IV120 = (2/3)*48 + (1/3)*54 = 50.00
  assert.equal(out.series.iv120[out.dates.length - 1], 50);
  assert.equal(out.series.iv360[out.dates.length - 1], 42);
  assert.ok(out.series.hv60[out.dates.length - 1] > 20);
  assert.ok(out.series.hv360[out.dates.length - 1] > 20);

  // Second call within TTL uses cache with zero new network fetches
  const prevCallCount = calls.length;
  const cached = await client.getVolHistory('FRO', {
    range: '3M',
    terms: ['iv30', 'hv60']
  });
  assert.equal(calls.length, prevCallCount);
  assert.equal(cached.dates.length, 65);

  client.destroy();
});

test('normalizeScreenerRow and UnusualWhalesClient.getStockScreener normalize UW fields and deduplicate tickers', async () => {
  const row = normalizeScreenerRow({
    ticker: 'nvda',
    close: '151.29',
    one_day_perc: '0.025',
    iv30d: '0.54',
    iv30d_1d: '0.51',
    volatility_30: '0.42',
    iv_rank: '68.4',
    call_volume: 120000,
    put_volume: 80000,
    avg_30_day_call_volume: '60000',
    avg_30_day_put_volume: '40000',
    next_earnings_date: '2026-12-08',
    marketcap: '3500000000000'
  }, Date.UTC(2026, 11, 2));

  assert.equal(row.symbol, 'NVDA');
  assert.equal(row.one_day_perc, 2.5);
  assert.equal(row.iv30d, 54);
  assert.equal(row.hv30, 42);
  assert.equal(row.iv30_vs_hv30, 12);
  assert.equal(row.iv30_1d_chg, 3);
  assert.equal(row.total_option_volume, 200000);
  assert.equal(row.option_volume_ratio, 2);
  assert.equal(row.days_to_earnings, 6);

  const client = new UnusualWhalesClient();
  client.apiKey = 'test-key-uuid';
  let fetches = 0;
  client.fetchUwJsonSafe = async (_path, params) => {
    fetches++;
    if (params.order === 'total_option_volume') {
      return { data: [{ ticker: 'SPY', close: '738.5', call_volume: 100, put_volume: 100 }] };
    }
    return {
      data: [
        { ticker: 'SPY', close: '738.5', call_volume: 100, put_volume: 100 },
        { ticker: 'AAPL', close: '240.0', call_volume: 50, put_volume: 25 }
      ]
    };
  };

  const res1 = await client.getStockScreener();
  assert.equal(res1.total, 2);
  assert.equal(fetches, 2);

  // Cached on second call
  const res2 = await client.getStockScreener();
  assert.equal(res2.total, 2);
  assert.equal(fetches, 2);

  client.destroy();
});

test('UnusualWhalesClient.getQuickLastQuote resolves extended/last trade price & prevClose and WS price emits prevClose', async () => {
  const client = new UnusualWhalesClient();
  client.apiKey = 'test-key';
  client.symbolSet = new Set(['NVDA']);

  client.fetchUwJsonSafe = async (endpoint) => {
    if (endpoint === '/api/stock/NVDA/quote') {
      return { data: { last_trade: { price: '142.50' } } };
    }
    if (endpoint === '/api/stock/NVDA/stock-state') {
      return { data: { close: '140.00', prev_close: '139.00' } };
    }
    return null;
  };

  const q = await client.getQuickLastQuote('nvda');
  assert.deepEqual(q, {
    symbol: 'NVDA',
    last: 142.5,
    prevClose: 139,
    change: 3.5
  });

  const emitted = [];
  client.on('price', (ev) => emitted.push(ev));
  client.configure({ symbols: ['NVDA'] });
  client.setExtraPriceSymbols(['ANT']);
  client.handleWsMessage(JSON.stringify(['price', { ticker: 'NVDA', close: '143.10', prev_close: '139.00', time: 1700000000, vol: 12345 }]));
  client.handleWsMessage(JSON.stringify(['price', { ticker: 'ANT', close: '142.25', prev_close: '155.07', time: 1700000001, vol: 900 }]));
  client.handleWsMessage(JSON.stringify(['price', { ticker: 'ZZZ', close: '10.00', prev_close: '9.50', time: 1700000002, vol: 100 }]));
  assert.equal(emitted.length, 2);
  assert.equal(emitted[0].symbol, 'NVDA');
  assert.equal(emitted[0].price, 143.1);
  assert.equal(emitted[0].prevClose, 139);
  assert.equal(emitted[1].symbol, 'ANT');
  assert.equal(emitted[1].price, 142.25);

  client.destroy();
});

test('UnusualWhalesClient.getFundamentals uses UW /info company profile strictly without external Wikipedia lookups', async () => {
  const client = new UnusualWhalesClient();
  client.apiKey = 'test-key-uuid';
  client.getStockSnapshot = async () => ({ symbol: 'BFLY', fullName: 'Butterfly Network, Inc.', last: 3.25 });
  client.fetchUwJsonSafe = async (endpoint) => {
    if (endpoint === '/api/stock/BFLY/info') {
      return {
        data: {
          full_name: 'Butterfly Network, Inc.',
          sector: 'HEALTHCARE',
          industry_type: 'Medical Devices',
          short_description: 'Butterfly Network, Inc. develops handheld ultrasound imaging devices...',
          website: 'https://www.butterflynetwork.com',
          has_dividend: false
        }
      };
    }
    return null;
  };

  const origFetch = globalThis.fetch;
  let externalFetchCalled = false;
  globalThis.fetch = async () => {
    externalFetchCalled = true;
    throw new Error('Unexpected external fetch');
  };
  try {
    const fund = await client.getFundamentals('bfly', { forceRefresh: true });
    assert.equal(externalFetchCalled, false);
    assert.equal(fund.profile.fullName, 'Butterfly Network, Inc.');
    assert.equal(fund.profile.description, 'Butterfly Network, Inc. develops handheld ultrasound imaging devices...');
    assert.equal(fund.profile.website, 'https://www.butterflynetwork.com');
  } finally {
    globalThis.fetch = origFetch;
    client.destroy();
  }
});



