import {
  sanitizeSymbol,
  formatExpiryShort,
  formatLiveVolOption,
  formatTimeMs,
  formatDateIso,
  computeOtmPct,
  normalizeNewsItem
} from './normalizer.js';
import {
  DEFAULT_RATE_CURVE,
  computeStructuralForward,
  priceAmericanOption,
  bsPriceAndGreeks
} from './pricing.js';
import {
  DEFAULT_SKEW_PARAMS,
  normalizedMoneyness,
  evaluateSkewVol
} from './skewModel.js';

const BASE_QUOTES = {
  NVDA: { price: 138.40, iv: 0.52, step: 2.5 },
  AAPL: { price: 229.60, iv: 0.24, step: 2.5 },
  TSLA: { price: 342.10, iv: 0.64, step: 5.0 },
  SPY:  { price: 598.25, iv: 0.14, step: 1.0 },
  QQQ:  { price: 512.80, iv: 0.18, step: 1.0 },
  MSFT: { price: 426.90, iv: 0.23, step: 5.0 },
  META: { price: 592.40, iv: 0.36, step: 5.0 },
  AMZN: { price: 209.75, iv: 0.31, step: 2.5 },
  AMD:  { price: 141.20, iv: 0.48, step: 2.5 },
  GOOGL:{ price: 174.50, iv: 0.27, step: 2.5 },
  PLTR: { price: 64.30,  iv: 0.72, step: 1.0 },
  COIN: { price: 296.50, iv: 0.85, step: 5.0 },
  IWM:  { price: 239.40, iv: 0.21, step: 1.0 },
  SMH:  { price: 244.80, iv: 0.35, step: 2.5 },
  AVGO: { price: 171.90, iv: 0.44, step: 2.5 }
};

const MARKET_UNIVERSE = Object.keys(BASE_QUOTES);
const EXCHANGES = ['CBOE', 'PHLX', 'ISE', 'AMEX', 'ARCA', 'PEARL', 'MIAX', 'BZX', 'BOX', 'EDGX', 'MEMX', 'NASD'];
const CONDITIONS = [
  'AutoExecution',
  'SingLegAuctNonISO',
  'MultLegAutoEx',
  'IntermarketSweep',
  'MultLegAuct',
  'MultLegFlr'
];

function getUpcomingExpiries() {
  const dates = [];
  const now = new Date();
  const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  while (dates.length < 6) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (cursor.getUTCDay() === 5) {
      const iso = cursor.toISOString().slice(0, 10);
      const dte = Math.max(1, Math.round((cursor.getTime() - now.getTime()) / 86400000));
      dates.push({ iso, label: formatExpiryShort(iso), dte });
    }
  }
  return dates;
}

export class FlowSimulator {
  constructor() {
    this.quotes = {};
    this.contractVols = {};
    this.contractTradeCounts = {};
    this.expiries = getUpcomingExpiries();
    this.livePrices = {};
    this.seq = 1;
  }

  setLivePrices(prices) {
    if (prices && typeof prices === 'object') {
      Object.assign(this.livePrices, prices);
    }
  }

  ensureQuote(symbol, knownPrice = null) {
    const sym = sanitizeSymbol(symbol);
    const live = knownPrice || (this.livePrices && this.livePrices[sym] ? Number(this.livePrices[sym]) : null);
    if (this.quotes[sym]) {
      if (live && Math.abs(this.quotes[sym].price - live) > 0.05) {
        this.quotes[sym].price = live;
      }
      return this.quotes[sym];
    }
    if (live) {
      const step = live < 25 ? 0.5 : live < 75 ? 1 : live < 250 ? 2.5 : 5;
      const iv = 0.45;
      this.quotes[sym] = { price: live, iv, step };
      return this.quotes[sym];
    }
    if (BASE_QUOTES[sym]) {
      this.quotes[sym] = { ...BASE_QUOTES[sym] };
    } else {
      let hash = 0;
      for (let i = 0; i < sym.length; i++) hash = ((hash << 5) - hash) + sym.charCodeAt(i);
      const absHash = Math.abs(hash);
      const price = Number((18 + (absHash % 380) + ((absHash % 97) / 100)).toFixed(2));
      const step = price < 25 ? 0.5 : price < 75 ? 1 : price < 250 ? 2.5 : 5;
      const iv = Number((0.25 + ((absHash % 45) / 100)).toFixed(2));
      this.quotes[sym] = { price, iv, step };
    }
    return this.quotes[sym];
  }

  getEligibleSymbols(config) {
    const enabledSymbols = (config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol);
    const focused = sanitizeSymbol(config.focusedSymbol || '');
    if (config.scope === 'symbol' && focused) {
      return [focused];
    }
    if (enabledSymbols.length > 0) {
      return enabledSymbols;
    }
    return MARKET_UNIVERSE;
  }

  generatePrint(config, custom = null) {
    let symbol;
    if (custom?.symbol) {
      symbol = sanitizeSymbol(custom.symbol);
    } else {
      const symbols = this.getEligibleSymbols(config);
      symbol = symbols[Math.floor(Math.random() * symbols.length)] || 'NVDA';
    }

    const q = this.ensureQuote(symbol);
    q.price = Math.max(1, Number((q.price * (1 + (Math.random() - 0.5) * 0.004)).toFixed(2)));

    const type = custom?.type ? String(custom.type).toUpperCase() : (Math.random() < 0.54 ? 'CALL' : 'PUT');
    const exp = this.expiries[Math.floor(Math.pow(Math.random(), 1.6) * this.expiries.length)];
    const stepOffset = Math.round((Math.random() - 0.48) * 8);
    const strike = Math.max(q.step, Number((Math.round(q.price / q.step) * q.step + stepOffset * q.step).toFixed(2)));

    const intrinsic = type === 'CALL' ? Math.max(0, q.price - strike) : Math.max(0, strike - q.price);
    const dist = Math.abs(q.price - strike) / q.price;
    const timeVal = q.price * q.iv * Math.sqrt(exp.dte / 365) * 0.42 * Math.exp(-dist * 6.5);
    const mid = Math.max(0.05, Number((intrinsic + timeVal).toFixed(2)));
    const spread = Math.max(0.05, Number((mid * (0.03 + Math.random() * 0.05)).toFixed(2)));
    const bid = Math.max(0.01, Number((mid - spread / 2).toFixed(2)));
    const ask = Number((mid + spread / 2).toFixed(2));
    const ewmaBid = Math.max(0.01, Number((bid + (Math.random() - 0.5) * 0.02).toFixed(2)));
    const ewmaAsk = Math.max(ewmaBid, Number((ask + (Math.random() - 0.5) * 0.02).toFixed(2)));
    const actualSpread = Number(Math.max(0, ask - bid).toFixed(2));
    const theo = Number((mid + (Math.random() - 0.5) * spread * 0.45).toFixed(2));

    const exec = custom?.exec || (Math.random() < 0.28 ? 'SWEEP' : Math.random() < 0.55 ? 'BLOCK' : Math.random() < 0.72 ? 'MULTI' : Math.random() < 0.80 ? 'FLOOR' : 'SINGLE');
    let side, price;
    if (exec === 'SWEEP') {
      side = Math.random() < 0.65 ? 'ABOVE ASK' : 'ASK';
      price = side === 'ABOVE ASK' ? Number((ask + 0.02).toFixed(2)) : ask;
    } else {
      const r = Math.random();
      side = r < 0.34 ? 'ASK' : r < 0.72 ? 'MID' : 'BID';
      price = side === 'ASK' ? ask : side === 'MID' ? mid : bid;
    }

    let size;
    if (custom?.size) {
      size = Math.max(1, Math.floor(Number(custom.size)));
    } else {
      const liquidBoost = ['SPY', 'QQQ', 'NVDA', 'TSLA'].includes(symbol) ? 1.8 : 1;
      const tier = Math.random();
      if (tier < 0.35) size = Math.max(5, Math.round((10 + Math.random() * 80) * (liquidBoost > 1 ? 1.3 : 1)));
      else if (tier < 0.72) size = Math.round((90 + Math.random() * 260) * liquidBoost);
      else if (tier < 0.92) size = Math.round((300 + Math.random() * 650) * liquidBoost);
      else size = Math.round((800 + Math.random() * 1800) * liquidBoost);
    }

    const yy = exp.iso.slice(2, 4);
    const mm = exp.iso.slice(5, 7);
    const dd = exp.iso.slice(8, 10);
    const strikeStr = String(Math.round(strike * 1000)).padStart(8, '0');
    const optionChain = `${symbol}${yy}${mm}${dd}${type === 'CALL' ? 'C' : 'P'}${strikeStr}`;

    if (!this.contractVols[optionChain]) {
      this.contractVols[optionChain] = {
        vol: Math.round(size + Math.random() * size * 2.5),
        oi: Math.round(250 + Math.random() * 18000)
      };
      this.contractTradeCounts[optionChain] = Math.floor(1 + Math.random() * 18);
    } else {
      this.contractVols[optionChain].vol += size;
      this.contractTradeCounts[optionChain] += 1;
    }

    const dailyVol = this.contractVols[optionChain].vol;
    const oi = this.contractVols[optionChain].oi;
    const premium = Math.round(size * price * 100);
    const now = Date.now();
    const deltaSign = type === 'CALL' ? 1 : -1;
    const rawDelta = Math.max(0.05, Math.min(0.95, 0.5 + ((q.price - strike) / (q.price * 0.18)) * deltaSign));
    const delta = Number((rawDelta * deltaSign).toFixed(3));
    const netDelta = Math.round(size * 100 * delta);
    const isOpening = oi > 0 && size > oi;
    const hasSweep = exec === 'SWEEP';
    const hasFloor = exec === 'FLOOR';
    const hasMultileg = exec === 'MULTI';

    const condition = hasSweep
      ? 'IntermarketSweep'
      : hasFloor
        ? 'SingLegFlr'
        : hasMultileg
          ? 'MultLegAutoEx'
          : CONDITIONS[Math.floor(Math.random() * CONDITIONS.length)];

    const tradeCode = hasSweep ? 'slan,isoi' : hasFloor ? 'slft' : hasMultileg ? 'mlat' : 'auto';
    const reportFlags = [];
    if (hasSweep) reportFlags.push('intermarket_sweep');
    if (hasFloor) reportFlags.push('floor');
    if (hasMultileg) reportFlags.push('multileg');
    if (isOpening) reportFlags.push('opening');

    const sideTag = side.includes('ASK') ? 'ask_side' : side.includes('BID') ? 'bid_side' : 'mid_side';
    const sentimentTag = (type === 'CALL' && side.includes('ASK')) || (type === 'PUT' && side.includes('BID'))
      ? 'bullish'
      : (type === 'PUT' && side.includes('ASK')) || (type === 'CALL' && side.includes('BID'))
        ? 'bearish'
        : null;
    const tags = [sideTag];
    if (sentimentTag) tags.push(sentimentTag);
    if (isOpening) tags.push('opening');
    if (hasSweep) tags.push('sweep');

    const multiVol = hasMultileg ? Math.round(dailyVol * 0.18) : Math.round(dailyVol * 0.06);
    const stockMultiVol = hasMultileg && Math.random() < 0.35 ? Math.round(dailyVol * 0.04) : 0;
    const noSideVol = Math.round(dailyVol * 0.02);
    const remVol = Math.max(0, dailyVol - multiVol - stockMultiVol - noSideVol);
    const askVol = Math.round(remVol * 0.52);
    const bidVol = Math.round(remVol * 0.34);
    const midVol = Math.max(0, remVol - askVol - bidVol);

    return {
      id: `sim_${now}_${this.seq++}`,
      source: custom ? 'test-print' : 'uw:option_trades',
      timestamp: now,
      timeStr: formatTimeMs(now),
      dateStr: formatDateIso(now),
      symbol,
      optionChain,
      optionLabel: formatLiveVolOption(symbol, exp.iso, strike, type),
      type,
      strike,
      expiryIso: exp.iso,
      expiry: exp.label,
      dte: exp.dte,
      exec,
      side,
      size,
      dailyVol,
      oi,
      volOiRatio: oi > 0 ? Number((dailyVol / oi).toFixed(2)) : 0,
      price,
      bid,
      ask,
      mid,
      spread: actualSpread,
      theo,
      ewmaBid,
      ewmaAsk,
      premium,
      askPrem: side.includes('ASK') ? premium : 0,
      bidPrem: side.includes('BID') ? premium : 0,
      spot: q.price,
      otmPct: computeOtmPct(type, strike, q.price),
      ivPct: Number(((q.iv + (Math.random() - 0.5) * 0.04) * 100).toFixed(2)),
      netDelta,
      greeks: {
        delta,
        gamma: Number((0.015 + Math.random() * 0.03).toFixed(4)),
        theta: Number((-0.02 - Math.random() * 0.09).toFixed(4)),
        vega: Number((0.04 + Math.random() * 0.18).toFixed(4)),
        rho: Number((0.01 + Math.random() * 0.05).toFixed(4)),
        theo
      },
      sideVols: {
        ask: askVol,
        bid: bidVol,
        mid: midVol,
        multi: multiVol,
        stockMulti: stockMultiVol,
        noSide: noSideVol
      },
      exchange: EXCHANGES[Math.floor(Math.random() * EXCHANGES.length)],
      condition,
      tradeCode,
      reportFlags,
      tags,
      alertRule: hasSweep ? 'RepeatedHits' : hasFloor ? 'FloorTradeLargeCap' : null,
      hasSweep,
      hasFloor,
      hasMultileg,
      canceled: false,
      isOpening,
      tradeCount: this.contractTradeCounts[optionChain]
    };
  }

  generateRepeatedHitsCluster(config) {
    const symbols = this.getEligibleSymbols(config);
    const symbol = symbols[Math.floor(Math.random() * symbols.length)] || 'NVDA';
    const q = this.ensureQuote(symbol);
    const exp = this.expiries[Math.floor(Math.pow(Math.random(), 1.6) * this.expiries.length)];
    const type = Math.random() < 0.65 ? 'CALL' : 'PUT';
    const stepOffset = Math.floor(Math.random() * 5) - 2;
    const strike = Math.max(q.step, Number((Math.round(q.price / q.step) * q.step + stepOffset * q.step).toFixed(2)));

    const intrinsic = type === 'CALL' ? Math.max(0, q.price - strike) : Math.max(0, strike - q.price);
    const dist = Math.abs(q.price - strike) / q.price;
    const timeVal = q.price * q.iv * Math.sqrt(exp.dte / 365) * 0.42 * Math.exp(-dist * 6.5);
    const mid = Math.max(0.05, Number((intrinsic + timeVal).toFixed(2)));
    const spread = Math.max(0.05, Number((mid * (0.03 + Math.random() * 0.05)).toFixed(2)));
    const bid = Math.max(0.01, Number((mid - spread / 2).toFixed(2)));
    const ask = Number((mid + spread / 2).toFixed(2));
    const theo = Number((mid + (Math.random() - 0.5) * spread * 0.45).toFixed(2));

    const yy = exp.iso.slice(2, 4);
    const mm = exp.iso.slice(5, 7);
    const dd = exp.iso.slice(8, 10);
    const strikeStr = String(Math.round(strike * 1000)).padStart(8, '0');
    const optionChain = `${symbol}${yy}${mm}${dd}${type === 'CALL' ? 'C' : 'P'}${strikeStr}`;
    const optionLabel = formatLiveVolOption(symbol, exp.iso, strike, type);

    const roll = Math.random();
    const rhType = roll < 0.45 ? 'ascending' : roll < 0.8 ? 'descending' : 'neutral';
    const ruleName = rhType === 'ascending'
      ? 'RepeatedHitsAscendingFill'
      : rhType === 'descending'
        ? 'RepeatedHitsDescendingFill'
        : 'RepeatedHits';

    const tradeCount = Math.floor(Math.random() * 3) + 3; // 3 to 5 prints
    const baseNow = Date.now();
    const prints = [];
    let totSize = 0;
    let totPrem = 0;
    let askPrem = 0;
    let bidPrem = 0;
    const priceStep = 0.02;

    for (let i = 0; i < tradeCount; i++) {
      const now = baseNow + i * Math.floor(Math.random() * 8 + 3);
      let currentPrice = ask;
      if (rhType === 'ascending') {
        currentPrice = Number((ask + i * priceStep).toFixed(2));
      } else if (rhType === 'descending') {
        currentPrice = Math.max(bid, Number((ask + (tradeCount - 1 - i) * priceStep).toFixed(2)));
      }
      const side = currentPrice > ask ? 'ABOVE ASK' : currentPrice >= ask ? 'ASK' : 'MID';
      const size = Math.round((120 + Math.random() * 450));
      const prem = Math.round(size * currentPrice * 100);
      totSize += size;
      totPrem += prem;
      if (side.includes('ASK')) askPrem += prem;
      else bidPrem += prem;

      prints.push({
        id: `sim_rh_${now}_${this.seq++}`,
        source: 'uw:option_trades',
        timestamp: now,
        timeStr: formatTimeMs(now),
        dateStr: formatDateIso(now),
        symbol,
        optionChain,
        optionLabel,
        type,
        strike,
        expiryIso: exp.iso,
        expiry: exp.label,
        dte: exp.dte,
        exec: 'SWEEP',
        side,
        size,
        dailyVol: totSize + 500,
        oi: 420,
        volOiRatio: Number(((totSize + 500) / 420).toFixed(2)),
        price: currentPrice,
        bid,
        ask,
        mid,
        spread: Number(Math.max(0, ask - bid).toFixed(2)),
        theo,
        ewmaBid: bid,
        ewmaAsk: ask,
        premium: prem,
        askPrem: side.includes('ASK') ? prem : 0,
        bidPrem: side.includes('BID') ? prem : 0,
        spot: q.price,
        otmPct: computeOtmPct(type, strike, q.price),
        ivPct: Number((q.iv * 100).toFixed(2)),
        netDelta: Math.round(size * 100 * 0.52),
        greeks: { delta: 0.52, gamma: 0.02, theta: -0.05, vega: 0.12, rho: 0.02, theo },
        sideVols: { ask: totSize, bid: 0, mid: 0, multi: 0, stockMulti: 0, noSide: 0 },
        exchange: 'XCBO',
        condition: 'IntermarketSweep',
        tradeCode: 'slan,isoi',
        reportFlags: ['intermarket_sweep'],
        tags: ['ask_side', 'sweep', 'bullish'],
        alertRule: ruleName,
        hasSweep: true,
        hasFloor: false,
        hasMultileg: false,
        canceled: false,
        isOpening: true,
        tradeCount: i + 1
      });
    }

    const alert = {
      id: `sim_alert_${baseNow}_${this.seq++}`,
      source: 'uw:flow-alerts',
      timestamp: baseNow + tradeCount * 8,
      timeStr: formatTimeMs(baseNow + tradeCount * 8),
      dateStr: formatDateIso(baseNow),
      symbol,
      optionChain,
      optionLabel,
      type,
      strike,
      expiryIso: exp.iso,
      expiry: exp.label,
      dte: exp.dte,
      exec: 'SWEEP',
      side: rhType === 'descending' ? 'BID' : 'ASK',
      size: totSize,
      dailyVol: totSize + 500,
      oi: 420,
      volOiRatio: Number(((totSize + 500) / 420).toFixed(2)),
      price: prints[prints.length - 1].price,
      bid,
      ask,
      mid,
      spread: Number(Math.max(0, ask - bid).toFixed(2)),
      theo,
      premium: totPrem,
      askPrem,
      bidPrem,
      spot: q.price,
      otmPct: computeOtmPct(type, strike, q.price),
      ivPct: Number((q.iv * 100).toFixed(2)),
      ruleName,
      alertRule: ruleName,
      isRepeatedHit: true,
      rhType,
      tradeIds: prints.map(p => p.id),
      hasSweep: true,
      allOpeningTrades: true,
      tradeCount
    };

    return { prints, alert };
  }

  getStockSnapshot(symbol) {
    const sym = sanitizeSymbol(symbol) || 'SPY';
    const q = this.ensureQuote(sym);
    const last = Number(q.price.toFixed(2));
    const change = Number(((Math.sin(sym.charCodeAt(0)) * 0.025) * last).toFixed(2));
    const prevClose = Number((last - change).toFixed(2));
    const changePct = prevClose > 0 ? Number(((change / prevClose) * 100).toFixed(2)) : 0;
    const spread = last > 200 ? 0.04 : 0.02;
    const bid = Number((last - spread / 2).toFixed(2));
    const ask = Number((last + spread / 2).toFixed(2));
    const iv30 = Number((q.iv * 100).toFixed(2));
    const iv30Change = Number(((Math.cos(sym.charCodeAt(0)) * 2.5)).toFixed(2));
    const iv30Prev = Number((iv30 - iv30Change).toFixed(2));
    const iv30ChangePct = iv30Prev > 0 ? Number(((iv30Change / iv30Prev) * 100).toFixed(2)) : 0;

    return {
      symbol: sym,
      fullName: q.fullName || `${sym} Corp`,
      issueType: q.issueType || 'Common Stock',
      sector: (q.sector || 'TECHNOLOGY').toUpperCase(),
      last,
      prevClose,
      change,
      changePct,
      lastSize: 100,
      dayVol: 1842300,
      open: Number((prevClose + change * 0.4).toFixed(2)),
      high: Number((last + Math.abs(change) * 0.6).toFixed(2)),
      low: Number((last - Math.abs(change) * 0.5).toFixed(2)),
      bid,
      bidSize: 200,
      ask,
      askSize: 200,
      marketTime: 'regular',
      quoteTime: Date.now(),
      iv30,
      iv30Prev,
      iv30Change,
      iv30ChangePct,
      iv60: Number((iv30 * 1.03).toFixed(2)),
      iv90: Number((iv30 * 1.06).toFixed(2)),
      ivRank: 42.5,
      hv10: Number((iv30 * 0.88).toFixed(2)),
      hv20: Number((iv30 * 0.96).toFixed(2)),
      hv30: Number((iv30 * 1.02).toFixed(2)),
      hv60: Number((iv30 * 0.98).toFixed(2)),
      earningsDate: q.earningsDate || null,
      earningsTime: 'BMO',
      earningsConfirmed: false,
      dividendDate: null,
      dividendAmount: null,
      dividendUpcoming: false,
      source: 'sim',
      fetchedAt: Date.now()
    };
  }

  getOptionExpiries(symbol) {
    const sym = sanitizeSymbol(symbol) || 'SPY';
    const q = this.ensureQuote(sym);
    const exps = this.expiries.map((e, i) => {
      const atmIv = Number(((q.iv + (i - 1) * 0.015) * 100).toFixed(2));
      const impPct = Number((atmIv * Math.sqrt(Math.max(1, e.dte) / 365)).toFixed(2));
      const callOi = Math.round(4500 + (5 - Math.min(i, 4)) * 2200);
      const putOi = Math.round(3800 + (5 - Math.min(i, 4)) * 1800);
      const callVolume = Math.round(callOi * 0.12);
      const putVolume = Math.round(putOi * 0.09);
      return {
        expiry: e.iso,
        dte: e.dte,
        isMonthly: true,
        callOi,
        putOi,
        totalOi: callOi + putOi,
        callVolume,
        putVolume,
        totalVolume: callVolume + putVolume,
        callPremium: callVolume * 180,
        putPremium: putVolume * 165,
        atmIv,
        prevAtmIv: Number((atmIv - ((i % 3 === 0 ? -0.85 : 0.65))).toFixed(2)),
        atmIvChg: i % 3 === 0 ? -0.85 : 0.65,
        impliedMove: Number((q.price * (impPct / 100)).toFixed(2)),
        impliedMovePct: impPct,
        chainsCount: 24
      };
    });
    return { symbol: sym, expiries: exps, fetchedAt: Date.now(), source: 'sim' };
  }

  getOptionChainExpiry(symbol, expiry) {
    const sym = sanitizeSymbol(symbol) || 'SPY';
    const q = this.ensureQuote(sym);
    const now = Date.now();
    const step = q.price > 250 ? 5 : q.price > 80 ? 2.5 : q.price > 25 ? 1 : 0.5;
    const center = Math.round(q.price / step) * step;
    const struct = computeStructuralForward({ spot: q.price, expiry, nowMs: now, rateCurve: DEFAULT_RATE_CURVE, dividends: [] });
    const { forward, r, tEff, tCal } = struct;
    const dte = Math.max(1, Math.round(tCal * 365));

    // Realistic symbol-specific skew profile (put skew + slight call convexity)
    const isHighBeta = ['TSLA', 'NVDA', 'COIN', 'PLTR', 'AMD'].includes(sym);
    const simParams = {
      ...DEFAULT_SKEW_PARAMS,
      atmVol: Math.max(0.10, q.iv || 0.30),
      dnSkew: isHighBeta ? 0.055 : 0.042,
      dnCurv: isHighBeta ? 0.014 : 0.010,
      upSkew: isHighBeta ? 0.012 : -0.014,
      upCurv: 0.009
    };

    const strikes = [];
    for (let i = -9; i <= 9; i++) {
      const strike = Number((center + i * step).toFixed(2));
      if (strike <= 0) continue;
      const x = normalizedMoneyness(strike, forward, simParams.atmVol, tEff);
      const trueVol = evaluateSkewVol(x, simParams);
      // Slight quote micro-jitter so market points visibly dance around the fitted curve
      const jitter = Math.sin(i * 1.9 + sym.charCodeAt(0)) * 0.0025;
      const cVolUse = Math.max(0.05, trueVol + jitter);
      const pVolUse = Math.max(0.05, trueVol - jitter * 0.6);

      const cMidRaw = priceAmericanOption({ spot: q.price, strike, tEff, tCal, r, b: r, sigma: cVolUse, isCall: true });
      const pMidRaw = priceAmericanOption({ spot: q.price, strike, tEff, tCal, r, b: r, sigma: pVolUse, isCall: false });
      const cMid = Number(Math.max(0.03, cMidRaw).toFixed(2));
      const pMid = Number(Math.max(0.03, pMidRaw).toFixed(2));
      const cSp = Number(Math.max(0.02, Math.min(0.60, cMid * 0.025 + Math.abs(i) * 0.004)).toFixed(2));
      const pSp = Number(Math.max(0.02, Math.min(0.60, pMid * 0.025 + Math.abs(i) * 0.004)).toFixed(2));

      const cGrk = bsPriceAndGreeks({ forward, strike, tEff, tCal, r, sigma: cVolUse, isCall: true });
      const pGrk = bsPriceAndGreeks({ forward, strike, tEff, tCal, r, sigma: pVolUse, isCall: false });

      const cVol = Math.round(Math.max(0, (10 - Math.abs(i)) * 45));
      const pVol = Math.round(Math.max(0, (10 - Math.abs(i)) * 32));
      const cOi = Math.round(250 + (10 - Math.abs(i)) * 320);
      const pOi = Math.round(200 + (10 - Math.abs(i)) * 270);

      strikes.push({
        strike,
        call: {
          optionSymbol: `${sym}${expiry.replace(/-/g, '').slice(2)}C${String(Math.round(strike * 1000)).padStart(8, '0')}`,
          oi: cOi, prevOi: Math.max(0, cOi - 40), oiChg: 40, volume: cVol,
          volOi: cOi > 0 ? Number((cVol / cOi).toFixed(2)) : 0,
          bid: Number(Math.max(0.01, cMid - cSp / 2).toFixed(2)),
          bidSize: Math.max(5, Math.round((11 - Math.abs(i)) * 42 + ((i * 37) % 25 + 25))),
          mid: cMid,
          ask: Number((cMid + cSp / 2).toFixed(2)),
          askSize: Math.max(5, Math.round((11 - Math.abs(i)) * 38 + ((i * 29) % 20 + 20))),
          spread: cSp, last: cMid, avgPrice: cMid,
          iv: Number((cVolUse * 100).toFixed(2)),
          delta: Number(cGrk.delta.toFixed(4)),
          gamma: Number(cGrk.gamma.toFixed(4)),
          theta: Number(cGrk.theta.toFixed(4)),
          vega: Number((cGrk.vega / 100).toFixed(4)),
          rho: Number((cGrk.rho / 100).toFixed(4)),
          charm: 0.002, vanna: 0.004,
          askVol: Math.round(cVol * 0.6), bidVol: Math.round(cVol * 0.3), midVol: Math.round(cVol * 0.1),
          sweepVol: Math.round(cVol * 0.15), multiVol: Math.round(cVol * 0.1), premium: Math.round(cVol * cMid * 100)
        },
        put: {
          optionSymbol: `${sym}${expiry.replace(/-/g, '').slice(2)}P${String(Math.round(strike * 1000)).padStart(8, '0')}`,
          oi: pOi, prevOi: Math.max(0, pOi - 25), oiChg: 25, volume: pVol,
          volOi: pOi > 0 ? Number((pVol / pOi).toFixed(2)) : 0,
          bid: Number(Math.max(0.01, pMid - pSp / 2).toFixed(2)),
          bidSize: Math.max(5, Math.round((11 - Math.abs(i)) * 36 + ((i * 31) % 22 + 18))),
          mid: pMid,
          ask: Number((pMid + pSp / 2).toFixed(2)),
          askSize: Math.max(5, Math.round((11 - Math.abs(i)) * 40 + ((i * 41) % 24 + 16))),
          spread: pSp, last: pMid, avgPrice: pMid,
          iv: Number((pVolUse * 100).toFixed(2)),
          delta: Number(pGrk.delta.toFixed(4)),
          gamma: Number(pGrk.gamma.toFixed(4)),
          theta: Number(pGrk.theta.toFixed(4)),
          vega: Number((pGrk.vega / 100).toFixed(4)),
          rho: Number((pGrk.rho / 100).toFixed(4)),
          charm: -0.002, vanna: -0.004,
          askVol: Math.round(pVol * 0.45), bidVol: Math.round(pVol * 0.45), midVol: Math.round(pVol * 0.1),
          sweepVol: Math.round(pVol * 0.1), multiVol: Math.round(pVol * 0.1), premium: Math.round(pVol * pMid * 100)
        }
      });
    }
    return {
      symbol: sym,
      expiry,
      dte,
      callOi: strikes.reduce((s, r) => s + r.call.oi, 0),
      putOi: strikes.reduce((s, r) => s + r.put.oi, 0),
      callVolume: strikes.reduce((s, r) => s + r.call.volume, 0),
      putVolume: strikes.reduce((s, r) => s + r.put.volume, 0),
      strikes,
      fetchedAt: now,
      source: 'sim'
    };
  }

  getVolHistory(symbol, { range = '2Y', terms = ['iv30', 'iv60', 'iv360', 'hv60', 'hv360'] } = {}) {
    const sym = sanitizeSymbol(symbol) || 'SPY';
    const q = this.ensureQuote(sym);
    const baseIv = (q.iv || 0.45) * 100;
    const rangeDaysMap = { '3M': 65, '6M': 130, '1Y': 252, '2Y': 504, '3Y': 756 };
    const count = rangeDaysMap[String(range || '2Y').toUpperCase()] || 504;
    const reqTerms = Array.from(new Set(
      (Array.isArray(terms) ? terms : String(terms || '').split(','))
        .map(t => String(t || '').trim().toLowerCase())
        .filter(Boolean)
    ));
    const dates = [];
    const cur = new Date();
    cur.setUTCDate(cur.getUTCDate() - Math.round(count * 1.45));
    while (dates.length < count) {
      const dow = cur.getUTCDay();
      if (dow !== 0 && dow !== 6) {
        dates.push(cur.toISOString().slice(0, 10));
      }
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    const seed = sym.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);
    const series = {};
    for (const term of reqTerms) {
      const isHv = term.startsWith('hv');
      const num = Number(term.replace(/^\D+/, '')) || 30;
      const smooth = Math.min(1, 30 / Math.max(10, num));
      const vals = [];
      let v = baseIv * (isHv ? 0.94 : 1.0);
      for (let i = 0; i < dates.length; i++) {
        const wave = Math.sin((i + seed) * (0.025 * smooth + 0.008)) * (6 * smooth + 2)
          + Math.cos((i * 0.07 + seed) * smooth) * (3.5 * smooth);
        const spike = (i % 113 === 40 && !isHv) ? 14 * smooth : 0;
        v = v * 0.88 + (baseIv + wave + spike) * 0.12;
        vals.push(Number(Math.max(8, v).toFixed(2)));
      }
      series[term] = vals;
    }
    return { symbol: sym, range: String(range || '2Y').toUpperCase(), dates, series, fetchedAt: Date.now(), source: 'sim' };
  }

  getStockScreener() {
    const syms = Object.keys(this.quotes);
    const rows = syms.map((sym, idx) => {
      const q = this.ensureQuote(sym);
      const iv30 = Number(((q.iv || 0.35) * 100).toFixed(2));
      const hv30 = Number((iv30 * (0.82 + (idx % 5) * 0.08)).toFixed(2));
      const hv60 = Number((iv30 * (0.85 + (idx % 4) * 0.06)).toFixed(2));
      const optVol = 15000 + (idx * 7321) % 250000;
      const avgOpt = Math.round(optVol * (0.45 + (idx % 6) * 0.18));
      const callVol = Math.round(optVol * 0.58);
      const putVol = optVol - callVol;
      const chgPct = Number((((idx % 7) - 3) * 1.15).toFixed(2));
      return {
        symbol: sym,
        full_name: `${sym} Corp`,
        sector: ['Technology', 'Financial Services', 'Energy', 'Healthcare', 'Consumer Cyclical'][idx % 5],
        industry_type: 'Equities',
        issue_type: ['SPY', 'QQQ', 'IWM', 'SMH'].includes(sym) ? 'ETF' : 'Common Stock',
        marketcap: (50 + idx * 45) * 1e9,
        beta: Number((0.9 + (idx % 5) * 0.25).toFixed(2)),
        shares_outstanding: 1e9,
        close: q.spot,
        open: Number((q.spot * 0.995).toFixed(2)),
        high: Number((q.spot * 1.015).toFixed(2)),
        low: Number((q.spot * 0.985).toFixed(2)),
        prev_close: Number((q.spot / (1 + chgPct / 100)).toFixed(2)),
        bid: Number((q.spot - 0.02).toFixed(2)),
        ask: Number((q.spot + 0.02).toFixed(2)),
        bid_ask_spread: 0.04,
        week_52_high: Number((q.spot * 1.25).toFixed(2)),
        week_52_low: Number((q.spot * 0.72).toFixed(2)),
        log_52w_range_position_perc: 65,
        one_day_perc: chgPct,
        intraday_change: Number((chgPct * 0.7).toFixed(2)),
        one_week_perc: Number((chgPct * 1.6).toFixed(2)),
        one_month_perc: Number((chgPct * 2.4).toFixed(2)),
        three_month_perc: 6.4,
        six_month_perc: 12.1,
        ytd_perc: 15.8,
        one_year_perc: 22.4,
        five_year_perc: 85.0,
        one_day_return_stddevs: 0.85,
        one_week_return_stddevs: 1.1,
        one_month_return_stddevs: 0.95,
        z_score: 0.42,
        iv30d: iv30,
        iv30d_1d: Number((iv30 - 0.9).toFixed(2)),
        iv30d_1w: Number((iv30 - 1.8).toFixed(2)),
        iv30d_1m: Number((iv30 - 3.1).toFixed(2)),
        iv30_1d_chg: 0.9,
        iv30_1w_chg: 1.8,
        iv30_1m_chg: 3.1,
        iv_rank: 35 + (idx * 13) % 60,
        iv_rank_1m: 40 + (idx * 11) % 55,
        iv_percentile_1y: 42 + (idx * 9) % 52,
        iv_percentile_1m: 45,
        realized_volatility: hv30,
        hv1: hv30,
        hv5: hv30,
        hv7: hv30,
        hv14: hv30,
        hv30,
        hv60,
        hv90: hv60,
        hv180: hv60,
        hv365: hv60,
        iv30_vs_hv30: Number((iv30 - hv30).toFixed(2)),
        iv30_vs_hv60: Number((iv30 - hv60).toFixed(2)),
        steepness_180_30: 1.04,
        variance_risk_premium: Number((iv30 - hv30).toFixed(2)),
        implied_move_1: Number((q.spot * 0.015).toFixed(2)),
        implied_move_perc_1: 1.5,
        implied_move_7: Number((q.spot * 0.032).toFixed(2)),
        implied_move_perc_7: 3.2,
        implied_move_30: Number((q.spot * 0.068).toFixed(2)),
        implied_move_perc_30: 6.8,
        implied_move_90: Number((q.spot * 0.115).toFixed(2)),
        implied_move_perc_90: 11.5,
        total_option_volume: optVol,
        call_volume: callVol,
        put_volume: putVol,
        put_call_ratio: Number((putVol / Math.max(1, callVol)).toFixed(2)),
        avg_30_day_option_volume: avgOpt,
        option_volume_ratio: Number((optVol / Math.max(1, avgOpt)).toFixed(2)),
        prev_day_option_volume: Math.round(optVol * 0.85),
        total_open_interest: optVol * 6,
        call_open_interest: callVol * 6,
        put_open_interest: putVol * 6,
        call_volume_ask_side: Math.round(callVol * 0.52),
        call_volume_bid_side: Math.round(callVol * 0.35),
        put_volume_ask_side: Math.round(putVol * 0.45),
        put_volume_bid_side: Math.round(putVol * 0.42),
        net_premium: (callVol - putVol) * 140,
        call_premium: callVol * 220,
        put_premium: putVol * 190,
        net_call_premium: callVol * 65,
        net_put_premium: -putVol * 45,
        bullish_premium: callVol * 180,
        bearish_premium: putVol * 150,
        repeated_hits: (idx * 7) % 35,
        gex_daily_net_gex: 450000 - idx * 55000,
        gex_daily_call_gex: 950000,
        gex_daily_put_gex: -500000,
        gex_ratio: 1.15,
        gex_net_change: 42000,
        gex_daily_net_delta: 1200000,
        gex_daily_net_vanna: 85000,
        gex_daily_net_charm: -15000,
        stock_volume: 12000000 + idx * 1400000,
        avg30_volume: 10500000 + idx * 1100000,
        relative_volume: Number((1.15 + (idx % 4) * 0.25).toFixed(2)),
        short_int: Number((2.5 + (idx % 6) * 2.1).toFixed(2)),
        etf_share_flow: 0,
        reg_sho_status: 'no_price_test',
        next_earnings_date: '2026-12-10',
        days_to_earnings: 4 + (idx * 3) % 45,
        last_earnings_date: '2026-09-10',
        er_time: 'AMC',
        earnings_perc: 4.8,
        rv_1d_last_12q: 5.2,
        next_dividend_date: idx % 2 === 0 ? '2026-12-12' : null,
        days_to_dividend: idx % 2 === 0 ? 5 + idx : null,
        latest_dividend_date: '2026-09-12',
        latest_dividend: idx % 2 === 0 ? 0.52 : null,
        ttm_dividend: idx % 2 === 0 ? 2.08 : null,
        dividend_yield: idx % 2 === 0 ? 1.85 : null,
        rsi_14: 32 + (idx * 9) % 45,
        mfi_14: 48,
        adx_14: 24,
        cci_14: 35,
        willr_14: -35,
        atr_14: Number((q.spot * 0.022).toFixed(2)),
        obv: 50000000,
        sma_10: q.spot,
        sma_20: Number((q.spot * 0.98).toFixed(2)),
        sma_50: Number((q.spot * 0.95).toFixed(2)),
        sma_200: Number((q.spot * 0.89).toFixed(2)),
        ema_9: q.spot,
        ema_21: Number((q.spot * 0.98).toFixed(2)),
        ema_50: Number((q.spot * 0.95).toFixed(2)),
        macd_12_26_9: 1.25,
        macd_12_26_9_signal: 0.95,
        macd_12_26_9_histogram: 0.3,
        bb_20_2_upper: Number((q.spot * 1.05).toFixed(2)),
        bb_20_2_lower: Number((q.spot * 0.93).toFixed(2)),
        stoch_5_3_3_k: 68,
        stoch_5_3_3_d: 64,
        eps_growth_4q: 18.5,
        eps_growth_8q: 24.2,
        insider_buy_volume_3m: 0,
        insider_sell_volume_3m: 15000,
        insider_buy_volume_12m: 2000,
        insider_sell_volume_12m: 85000
      };
    });
    return { rows, total: rows.length, fetchedAt: Date.now(), source: 'sim' };
  }

  getOptionContractFlow(optionSymbol, { limit = 50 } = {}) {
    const cleanId = String(optionSymbol || '').trim().toUpperCase();
    const parsed = parseOsiSymbol(cleanId);
    const sym = parsed?.symbol || 'SPY';
    const expiry = parsed?.expiry || '2026-12-18';
    const optionType = parsed?.optionType || 'CALL';
    const strike = parsed?.strike || 100;
    const q = this.ensureQuote(sym);
    const now = Date.now();
    const trades = [];
    const count = Math.min(40, Math.max(8, Number(limit) || 25));

    for (let i = 0; i < count; i++) {
      const ts = now - i * 47000;
      const bid = Number(Math.max(0.05, 1.85 + (i % 5) * 0.05).toFixed(2));
      const ask = Number((bid + 0.08).toFixed(2));
      const mid = Number(((bid + ask) / 2).toFixed(2));
      const sidePick = i % 3;
      const side = sidePick === 0 ? 'ASK' : sidePick === 1 ? 'BID' : 'MID';
      const price = side === 'ASK' ? ask : side === 'BID' ? bid : mid;
      const size = [1, 2, 5, 10, 25, 50, 100][i % 7];
      const dt = new Date(ts);
      const timeStr = dt.toLocaleTimeString('en-US', {
        timeZone: 'America/New_York',
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
      trades.push({
        id: `sim_cf_${cleanId}_${i}`,
        timestamp: ts,
        timeStr,
        symbol: sym,
        optionChain: cleanId,
        optionType,
        strike,
        expiry,
        size,
        price,
        theo: mid,
        bid,
        ask,
        mid,
        underlying: Number((q.spot + ((i % 5) - 2) * 0.04).toFixed(2)),
        tradeIv: Number(((q.iv || 0.35) * 100).toFixed(1)),
        side,
        exchange: ['CBOE', 'PHLX', 'ISE', 'AMEX', 'ARCA'][i % 5],
        condition: 'AUTO',
        premium: Math.round(price * size * 100),
        source: 'sim'
      });
    }
    return { optionSymbol: cleanId, trades, total: trades.length, fetchedAt: now, source: 'sim' };
  }

  getTimeAndSales(symbol, { optionSymbol = '', date = '', limit = 60 } = {}) {
    if (optionSymbol) {
      return this.getOptionContractFlow(optionSymbol, { limit });
    }
    const sym = sanitizeSymbol(symbol) || 'SPY';
    const q = this.ensureQuote(sym);
    const now = Date.now();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '').trim())
      ? String(date).trim()
      : new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const count = Math.min(80, Math.max(15, Number(limit) || 40));
    const trades = [];
    for (let i = 0; i < count; i++) {
      const ts = now - i * 31000;
      const isCall = i % 2 === 0;
      const strike = Math.round(q.spot / 5) * 5 + ((i % 5) - 2) * 5;
      const bid = Number(Math.max(0.1, 1.45 + (i % 6) * 0.15).toFixed(2));
      const ask = Number((bid + 0.06).toFixed(2));
      const mid = Number(((bid + ask) / 2).toFixed(2));
      const sidePick = i % 3;
      const side = sidePick === 0 ? 'ASK' : sidePick === 1 ? 'BID' : 'MID';
      const price = side === 'ASK' ? ask : side === 'BID' ? bid : mid;
      const size = [1, 2, 5, 10, 25, 50, 100, 250][i % 8];
      const dt = new Date(ts);
      const timeStr = dt.toLocaleTimeString('en-US', {
        timeZone: 'America/New_York',
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
      trades.push({
        id: `sim_ts_${sym}_${i}`,
        timestamp: ts,
        dateStr: targetDate,
        timeStr,
        symbol: sym,
        optionChain: `${sym}261218${isCall ? 'C' : 'P'}${String(strike * 1000).padStart(8, '0')}`,
        contract: `${sym} Dec18 ${strike.toFixed(2)} ${isCall ? 'C' : 'P'}`,
        optionType: isCall ? 'CALL' : 'PUT',
        strike,
        expiry: '2026-12-18',
        size,
        price,
        theo: mid,
        bid,
        ask,
        mid,
        nbboBidSize: 10 + (i % 4) * 15,
        nbboAskSize: 12 + (i % 5) * 10,
        spot: Number((q.spot + ((i % 5) - 2) * 0.05).toFixed(2)),
        iv: Number(((q.iv || 0.35) * 100).toFixed(1)),
        side,
        exchange: ['CBOE', 'PHLX', 'ISE', 'AMEX', 'ARCA'][i % 5],
        condition: i % 5 === 0 ? 'Sweep' : 'AutoExecution',
        hasSweep: i % 5 === 0,
        premium: Math.round(price * size * 100),
        source: 'sim'
      });
    }
    return { symbol: sym, date: targetDate, trades, total: trades.length, fetchedAt: now, source: 'sim' };
  }

  getNewsHeadlines({ scope = 'portfolio', ticker = '', tickers = [], searchTerm = '', majorOnly = false, limit = 50 } = {}) {
    const now = Date.now();
    const cleanTicker = sanitizeSymbol(ticker);
    const cleanTickers = Array.from(new Set((Array.isArray(tickers) ? tickers : []).map(sanitizeSymbol).filter(Boolean)));
    const pool = scope === 'symbol' && cleanTicker
      ? [cleanTicker]
      : (cleanTickers.length > 0 ? cleanTickers.slice(0, 12) : ['NVDA', 'AAPL', 'TSLA', 'SPY', 'MSFT', 'META']);

    const templates = [
      { tpl: '{SYM} sees unusual institutional call buying ahead of upcoming catalyst', sent: 'positive', src: 'Business Wire', major: true, tags: ['options', 'flow'] },
      { tpl: 'Analysts raise price target on {SYM} following strong quarterly channel checks', sent: 'positive', src: 'Reuters', major: true, tags: ['analyst', 'ratings'] },
      { tpl: '{SYM} announces strategic supply chain expansion and updated full-year guidance', sent: 'neutral', src: 'PR NewsWire', major: false, tags: ['guidance'] },
      { tpl: '{SYM} shares pull back amid sector-wide profit taking and elevated implied volatility', sent: 'negative', src: 'GlobeNewswire', major: false, tags: ['volatility'] },
      { tpl: 'FDA / Regulatory update scheduled for {SYM} next week; options pricing elevated move', sent: 'neutral', src: 'MarketNews', major: true, tags: ['catalyst'] }
    ];

    const items = [];
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
    for (let i = 0; i < Math.min(safeLimit, Math.max(12, pool.length * 2)); i++) {
      const sym = pool[i % pool.length];
      const t = templates[i % templates.length];
      const ts = now - (i * 11 + 2) * 60000;
      const item = normalizeNewsItem({
        created_at: new Date(ts).toISOString(),
        headline: t.tpl.replace('{SYM}', sym),
        source: t.src,
        tickers: [sym],
        sentiment: t.sent,
        is_major: t.major,
        tags: t.tags
      }, 'sim');
      if (item) items.push(item);
    }

    const q = String(searchTerm || '').trim().toLowerCase();
    const filtered = items.filter(it => {
      if (majorOnly && !it.isMajor) return false;
      if (q && !it.headline.toLowerCase().includes(q) && !it.source.toLowerCase().includes(q) && !it.tickers.some(t => t.toLowerCase().includes(q))) {
        return false;
      }
      return true;
    });

    return {
      scope,
      symbol: cleanTicker || null,
      items: filtered.slice(0, safeLimit),
      fetchedAt: now,
      source: 'sim'
    };
  }

  getFundamentals(symbol) {
    const sym = sanitizeSymbol(symbol) || 'NVDA';
    const snapshot = this.getStockSnapshot(sym);
    const now = Date.now();
    return {
      symbol: sym,
      profile: {
        symbol: sym,
        fullName: snapshot.fullName || `${sym} Corp.`,
        sector: snapshot.sector || 'Technology',
        industry: 'Semiconductors & Software',
        issueType: 'Common Stock',
        marketcap: 125000000000,
        marketcapSize: 'Mega',
        outstanding: 1000000000,
        avg30Volume: 24500000,
        beta: 1.42,
        hasDividend: true,
        description: `${sym} is a publicly traded technology company developing next-generation compute, cloud, and enterprise software platforms.`,
        website: `https://www.${sym.toLowerCase()}.com`,
        nextEarningsDate: snapshot.earningsDate,
        announceTime: snapshot.earningsTime || 'AMC',
        tags: ['sim']
      },
      snapshot,
      ratios: {
        marketCap: 125000000000,
        enterpriseValue: 95000000000,
        totalDebt: 8500000000,
        cash: 38500000000,
        equity: 66000000000,
        sharesOutstanding: 1000000000,
        ttmRevenue: 112000000000,
        ttmNetIncome: 58000000000,
        ttmEbitda: 65000000000,
        peRatio: 21.55,
        psRatio: 1.12,
        pbRatio: 1.89,
        evToSales: 0.85,
        evToEbitda: 1.46,
        debtToEquity: 0.13,
        grossMarginPct: 74.9,
        netMarginPct: 51.8
      },
      dividends: {
        annualRate: 0.96,
        annualYieldPct: Number(((0.96 / (snapshot.last || 100)) * 100).toFixed(2)),
        nextExDate: snapshot.dividendDate,
        nextAmount: 0.24,
        history: [
          { exDate: '2026-11-12', declarationDate: '2026-11-02', recordDate: '2026-11-12', paymentDate: '2026-11-16', amount: 0.24 },
          { exDate: '2026-08-10', declarationDate: '2026-07-30', recordDate: '2026-08-10', paymentDate: '2026-08-14', amount: 0.24 },
          { exDate: '2026-05-11', declarationDate: '2026-05-01', recordDate: '2026-05-11', paymentDate: '2026-05-15', amount: 0.24 },
          { exDate: '2026-02-09', declarationDate: '2026-01-30', recordDate: '2026-02-09', paymentDate: '2026-02-13', amount: 0.24 }
        ]
      },
      earnings: {
        nextDate: snapshot.earningsDate,
        nextTime: snapshot.earningsTime || 'AMC',
        history: [
          { reportDate: '2026-11-18', fiscalEnding: '2026-10-31', reportTime: 'AMC', estEps: 0.82, repEps: 0.89, surprise: 0.07, surprisePct: 8.54 },
          { reportDate: '2026-08-20', fiscalEnding: '2026-07-31', reportTime: 'AMC', estEps: 0.74, repEps: 0.79, surprise: 0.05, surprisePct: 6.76 },
          { reportDate: '2026-05-21', fiscalEnding: '2026-04-30', reportTime: 'AMC', estEps: 0.68, repEps: 0.65, surprise: -0.03, surprisePct: -4.41 }
        ]
      },
      financials: {
        income: [
          { periodEnd: '2026-10-31', periodType: 'Q', revenue: 35100000000, grossProfit: 26300000000, operatingIncome: 21800000000, netIncome: 19300000000, eps: 0.89 }
        ],
        balance: [
          { periodEnd: '2026-10-31', periodType: 'Q', cash: 38500000000, totalAssets: 96000000000, totalDebt: 8500000000, totalLiabilities: 30000000000, equity: 66000000000 }
        ],
        cashFlow: [
          { periodEnd: '2026-10-31', periodType: 'Q', operatingCf: 17600000000, capex: -850000000, freeCashFlow: 16750000000 }
        ]
      },
      analysts: [
        { date: '2026-11-20', firm: 'Morgan Stanley', analyst: 'J. Moore', action: 'reiterated', recommendation: 'overweight', target: Number((snapshot.last * 1.18).toFixed(2)) }
      ],
      shortInterest: { marketDate: '2026-11-15', shortPct: 1.85, daysToCover: 1.4, shortShares: 42000000, totalFloat: 2270000000 },
      institutions: [
        { name: 'VANGUARD GROUP INC', shares: 210000000, value: 28000000000, avgPrice: 62.5, pctOut: 8.6, filingDate: '2026-11-14', reportDate: '2026-09-30' }
      ],
      fetchedAt: now,
      source: 'sim'
    };
  }
}


