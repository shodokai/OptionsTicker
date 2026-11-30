import {
  sanitizeSymbol,
  formatExpiryShort,
  formatLiveVolOption,
  formatTimeMs,
  formatDateIso,
  computeOtmPct
} from './normalizer.js';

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
    this.seq = 1;
  }

  ensureQuote(symbol) {
    const sym = sanitizeSymbol(symbol);
    if (this.quotes[sym]) return this.quotes[sym];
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

  generatePrint(config, custom = null) {
    const enabledSymbols = (config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol);
    const focused = sanitizeSymbol(config.focusedSymbol || '');
    let symbol;
    if (custom?.symbol) {
      symbol = sanitizeSymbol(custom.symbol);
    } else if (config.scope === 'symbol' && focused) {
      if (enabledSymbols.length > 0 && Math.random() < 0.15) {
        symbol = enabledSymbols[Math.floor(Math.random() * enabledSymbols.length)];
      } else {
        symbol = focused;
      }
    } else if (enabledSymbols.length > 0) {
      symbol = enabledSymbols[Math.floor(Math.random() * enabledSymbols.length)];
    } else {
      symbol = MARKET_UNIVERSE[Math.floor(Math.random() * MARKET_UNIVERSE.length)];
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
}

