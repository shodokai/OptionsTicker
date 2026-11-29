/**
 * Normalization, OSI option symbol parsing, exchange/condition mapping,
 * and portfolio/volume filtering for Unusual Whales WebSocket & REST payloads.
 */

const EXCHANGE_MAP = {
  XCBO: 'CBOE',
  CBOE: 'CBOE',
  XPHL: 'PHLX',
  PHLX: 'PHLX',
  XISX: 'ISE',
  ISE:  'ISE',
  XASE: 'AMEX',
  AMEX: 'AMEX',
  ARCX: 'ARCA',
  ARCA: 'ARCA',
  MPRL: 'PEARL',
  PEARL:'PEARL',
  XMIO: 'MIAX',
  MIAX: 'MIAX',
  EMLD: 'EMLD',
  XEML: 'EMLD',
  SPHR: 'SPHR',
  XBOX: 'BOX',
  BOX:  'BOX',
  BATO: 'BZX',
  BZX:  'BZX',
  EDGO: 'EDGX',
  EDGX: 'EDGX',
  XNDQ: 'NASD',
  NASD: 'NASD',
  MEMX: 'MEMX',
  MCRY: 'MRCY',
  GMNI: 'GMNI',
  C2OX: 'C2'
};

const CONDITION_MAP = {
  auto: 'AutoExecution',
  slan: 'SingLegAuctNonISO',
  slai: 'SingLegAuctISO',
  isoi: 'IntermarketSweep',
  iso:  'IntermarketSweep',
  slft: 'SingLegFlr',
  mlft: 'MultLegFlr',
  mlat: 'MultLegAutoEx',
  mlan: 'MultLegAuct',
  mlct: 'MultLegCross',
  slcn: 'SingLegCross',
  mesl: 'MultiExchSweep',
  cboe: 'AutoExecution'
};

export function sanitizeSymbol(str) {
  return String(str ?? '')
    .trim()
    .replace(/^\$/, '')
    .toUpperCase()
    .replace(/[^A-Z0-9.\-]/g, '')
    .slice(0, 8);
}

/**
 * Parse an OSI option symbol such as "DIA241018C00415000" or "GOOGL241011C00172500".
 */
export function parseOsiSymbol(optionChain) {
  if (!optionChain || typeof optionChain !== 'string') return null;
  const clean = optionChain.trim().toUpperCase().replace(/\s+/g, '');
  const match = /^([A-Z0-9.\-]+?)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(clean);
  if (!match) return null;
  const [, root, yy, mm, dd, cp, strikeRaw] = match;
  const year = 2000 + Number(yy);
  return {
    root,
    expiry: `${year}-${mm}-${dd}`,
    type: cp === 'C' ? 'CALL' : 'PUT',
    strike: Number(strikeRaw) / 1000
  };
}

export function computeDte(expiryStr, nowMs = Date.now()) {
  if (!expiryStr) return null;
  const parts = String(expiryStr).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const expUtc = Date.UTC(parts[0], parts[1] - 1, parts[2], 20, 0, 0);
  const diffDays = Math.ceil((expUtc - nowMs) / 86400000);
  return Math.max(0, diffDays);
}

/**
 * Check if an expiry date (YYYY-MM-DD) is a standard monthly (3rd Friday of the month).
 */
export function isStandardMonthlyExpiry(expiryStr) {
  const parts = String(expiryStr || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return true;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  const dow = d.getUTCDay();
  const dom = d.getUTCDate();
  return dow === 5 && dom >= 15 && dom <= 21;
}

/**
 * Format LiveVol-style contract string, e.g.:
 *   "ABVX Jan15'27 110.00 C" or "ABVX(W) Dec04 83.00 C"
 */
export function formatLiveVolOption(symbol, expiryStr, strike, type) {
  const cp = String(type || 'CALL').toUpperCase().startsWith('P') ? 'P' : 'C';
  const strikeFormatted = Number.isFinite(Number(strike)) ? Number(strike).toFixed(2) : '0.00';
  const parts = String(expiryStr || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return `${symbol} ${expiryStr || '—'} ${strikeFormatted} ${cp}`;
  }

  const [year, month, day] = parts;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = months[month - 1] || 'Jan';
  const dd = String(day).padStart(2, '0');
  const nowYear = new Date().getUTCFullYear();
  const yrSuffix = year !== nowYear ? `'${String(year).slice(-2)}` : '';
  const weeklyTag = isStandardMonthlyExpiry(expiryStr) ? '' : '(W)';

  return `${symbol}${weeklyTag} ${mon}${dd}${yrSuffix} ${strikeFormatted} ${cp}`;
}

export function formatExpiryShort(expiryStr) {
  if (!expiryStr) return '—';
  const parts = String(expiryStr).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(expiryStr);
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  const nowYear = new Date().getUTCFullYear();
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    ...(parts[0] !== nowYear ? { year: '2-digit' } : {}),
    timeZone: 'UTC'
  });
}

export function formatExchange(raw) {
  if (!raw) return 'OPRA';
  if (Array.isArray(raw)) {
    const mapped = raw.map(e => EXCHANGE_MAP[String(e).toUpperCase()] || String(e).toUpperCase());
    return Array.from(new Set(mapped)).slice(0, 2).join('/');
  }
  const key = String(raw).trim().toUpperCase();
  return EXCHANGE_MAP[key] || key || 'OPRA';
}

export function formatCondition(tradeCode, flags = {}) {
  const raw = String(tradeCode || '').toLowerCase();
  const codes = raw.split(/[,\s]+/).filter(Boolean);
  for (const c of codes) {
    if (CONDITION_MAP[c]) return CONDITION_MAP[c];
  }
  if (flags.hasSweep) return 'IntermarketSweep';
  if (flags.hasFloor && flags.hasMultileg) return 'MultLegFlr';
  if (flags.hasFloor) return 'SingLegFlr';
  if (flags.hasMultileg) return 'MultLegAutoEx';
  return 'AutoExecution';
}

function toNum(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function parseTimestampMs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const asNum = Number(raw);
    if (Number.isFinite(asNum)) return asNum < 1e12 ? asNum * 1000 : asNum;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

export function formatTimeMs(ms) {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const mmm = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${mmm}`;
}

/**
 * Normalize a message from UW WebSocket `option_trades` or `option_trades:<TICKER>`,
 * or from REST `/api/stock/{ticker}/flow-recent`.
 */
export function normalizeOptionTrade(raw, source = 'uw:option_trades') {
  if (!raw || typeof raw !== 'object') return null;

  const optionChain = raw.option_symbol || raw.option_chain || '';
  const osi = parseOsiSymbol(optionChain);

  const symbol = sanitizeSymbol(raw.underlying_symbol || raw.ticker || osi?.root || '');
  if (!symbol) return null;

  const typeRaw = String(raw.option_type || raw.type || osi?.type || '').toUpperCase();
  const type = typeRaw.startsWith('P') ? 'PUT' : 'CALL';
  const strike = toNum(raw.strike, osi?.strike ?? 0);
  const expiryIso = raw.expiry || osi?.expiry || '';

  const size = Math.max(0, Math.round(toNum(raw.size ?? raw.total_size, 0)));
  const dailyVol = Math.max(0, Math.round(toNum(raw.volume, size)));
  const oi = Math.max(0, Math.round(toNum(raw.open_interest, 0)));
  const price = toNum(raw.price, 0);
  const bid = toNum(raw.nbbo_bid ?? raw.bid, null);
  const ask = toNum(raw.nbbo_ask ?? raw.ask, null);
  const premium = Math.round(toNum(raw.premium ?? raw.total_premium, size * price * 100));
  const spot = toNum(raw.underlying_price, null);
  const timestamp = parseTimestampMs(raw.executed_at ?? raw.created_at ?? raw.end_time);

  const tags = Array.isArray(raw.tags) ? raw.tags.map(String) : [];
  const tradeCode = String(raw.trade_code || '').toLowerCase();
  const reportFlags = Array.isArray(raw.report_flags) ? raw.report_flags.map(String) : [];

  // Classify side
  let side = 'MID';
  if (ask !== null && price > ask + 0.0001) {
    side = 'ABOVE ASK';
  } else if (bid !== null && price < bid - 0.0001) {
    side = 'BELOW BID';
  } else if (tags.includes('ask_side')) {
    side = 'ASK';
  } else if (tags.includes('bid_side')) {
    side = 'BID';
  } else if (tags.includes('mid_side')) {
    side = 'MID';
  } else if (ask !== null && bid !== null && ask > bid) {
    const mid = (ask + bid) / 2;
    if (price >= ask - 0.0001) side = 'ASK';
    else if (price <= bid + 0.0001) side = 'BID';
    else if (Math.abs(price - mid) <= (ask - bid) * 0.15) side = 'MID';
    else side = price > mid ? 'ASK' : 'BID';
  }

  let exec = 'SINGLE';
  const isSweep = tradeCode.includes('isoi') || tradeCode.includes('sweep') || Boolean(raw.has_sweep);
  const isFloor = tradeCode.includes('ft') || tradeCode.includes('floor') || Boolean(raw.has_floor);
  const isMulti = tradeCode.includes('ml') || tradeCode.includes('multi') || Boolean(raw.has_multileg);
  const isCross = reportFlags.some(f => f.toLowerCase().includes('cross'));

  if (isSweep) exec = 'SWEEP';
  else if (isFloor) exec = 'FLOOR';
  else if (isCross) exec = 'CROSS';
  else if (isMulti) exec = 'MULTI';
  else if (size >= 100) exec = 'BLOCK';

  const ivRaw = toNum(raw.implied_volatility ?? raw.iv, null);
  const ivPct = ivRaw !== null ? Number((ivRaw <= 10 ? ivRaw * 100 : ivRaw).toFixed(2)) : null;

  return {
    id: String(raw.id || `${source}_${symbol}_${timestamp}_${size}_${Math.random().toString(36).slice(2, 7)}`),
    source,
    timestamp,
    timeStr: formatTimeMs(timestamp),
    symbol,
    optionChain,
    optionLabel: formatLiveVolOption(symbol, expiryIso, strike, type),
    type,
    strike,
    expiryIso,
    expiry: formatExpiryShort(expiryIso),
    dte: computeDte(expiryIso, timestamp),
    exec,
    side,
    size,
    dailyVol,
    oi,
    volOiRatio: oi > 0 ? Number((dailyVol / oi).toFixed(2)) : 0,
    price,
    bid,
    ask,
    premium,
    spot,
    ivPct,
    greeks: {
      delta: toNum(raw.delta, null),
      gamma: toNum(raw.gamma, null),
      theta: toNum(raw.theta, null),
      vega: toNum(raw.vega, null),
      rho: toNum(raw.rho, null),
      theo: toNum(raw.theo, null)
    },
    sideVols: {
      ask: toNum(raw.ask_vol, null),
      bid: toNum(raw.bid_vol, null),
      mid: toNum(raw.mid_vol, null),
      multi: toNum(raw.multi_vol, null)
    },
    exchange: formatExchange(raw.exchange || raw.exchanges),
    condition: formatCondition(raw.trade_code, { hasSweep: isSweep, hasFloor: isFloor, hasMultileg: isMulti }),
    tradeCode: raw.trade_code || '',
    tags,
    alertRule: null,
    isOpening: Boolean(raw.all_opening_trades || (oi > 0 && size > oi)),
    tradeCount: Math.max(1, Math.round(toNum(raw.trade_count, 1)))
  };
}

/**
 * Normalize a message from UW WebSocket `flow-alerts` or REST `/api/option-trades/flow-alerts`.
 */
export function normalizeFlowAlert(raw, source = 'uw:flow-alerts') {
  if (!raw || typeof raw !== 'object') return null;

  const optionChain = raw.option_chain || raw.option_symbol || '';
  const osi = parseOsiSymbol(optionChain);

  const symbol = sanitizeSymbol(raw.ticker || raw.underlying_symbol || osi?.root || '');
  if (!symbol) return null;

  const typeRaw = String(raw.type || raw.option_type || osi?.type || '').toUpperCase();
  const type = typeRaw.startsWith('P') ? 'PUT' : 'CALL';
  const strike = toNum(raw.strike, osi?.strike ?? 0);
  const expiryIso = raw.expiry || osi?.expiry || '';

  const size = Math.max(0, Math.round(toNum(raw.total_size ?? raw.size, 0)));
  const dailyVol = Math.max(0, Math.round(toNum(raw.volume, size)));
  const oi = Math.max(0, Math.round(toNum(raw.open_interest, 0)));
  const price = toNum(raw.price, 0);
  const bid = toNum(raw.bid ?? raw.nbbo_bid, null);
  const ask = toNum(raw.ask ?? raw.nbbo_ask, null);
  const premium = Math.round(toNum(raw.total_premium ?? raw.premium, size * price * 100));
  const askPrem = toNum(raw.total_ask_side_prem, 0);
  const bidPrem = toNum(raw.total_bid_side_prem, 0);
  const spot = toNum(raw.underlying_price, null);
  const timestamp = parseTimestampMs(raw.executed_at ?? raw.end_time ?? raw.created_at);

  let side = 'MID';
  if (premium > 0) {
    const askShare = askPrem / premium;
    const bidShare = bidPrem / premium;
    if (ask !== null && price > ask + 0.0001 && askShare >= 0.7) side = 'ABOVE ASK';
    else if (bid !== null && price < bid - 0.0001 && bidShare >= 0.7) side = 'BELOW BID';
    else if (askShare >= 0.7) side = 'ASK';
    else if (bidShare >= 0.7) side = 'BID';
    else side = 'MID';
  }

  let exec = 'ALERT';
  if (raw.has_sweep) exec = 'SWEEP';
  else if (raw.has_floor) exec = 'FLOOR';
  else if (raw.has_multileg) exec = 'MULTI';
  else if (size >= 100) exec = 'BLOCK';

  const ivRaw = toNum(raw.iv ?? raw.iv_end ?? raw.iv_start, null);
  const ivPct = ivRaw !== null ? Number((ivRaw <= 10 ? ivRaw * 100 : ivRaw).toFixed(2)) : null;

  const tags = [];
  if (side.includes('ASK')) tags.push('ask_side');
  if (side.includes('BID')) tags.push('bid_side');
  if (raw.all_opening_trades) tags.push('opening');
  if (raw.has_sweep) tags.push('sweep');
  if (raw.has_floor) tags.push('floor');
  if (raw.has_multileg) tags.push('multileg');

  const condRaw = Array.isArray(raw.upstream_condition_details) ? raw.upstream_condition_details.join(',') : '';

  return {
    id: String(raw.id || `${source}_${symbol}_${timestamp}_${size}_${Math.random().toString(36).slice(2, 7)}`),
    source,
    timestamp,
    timeStr: formatTimeMs(timestamp),
    symbol,
    optionChain,
    optionLabel: formatLiveVolOption(symbol, expiryIso, strike, type),
    type,
    strike,
    expiryIso,
    expiry: formatExpiryShort(expiryIso),
    dte: computeDte(expiryIso, timestamp),
    exec,
    side,
    size,
    dailyVol,
    oi,
    volOiRatio: toNum(raw.volume_oi_ratio, oi > 0 ? Number((dailyVol / oi).toFixed(2)) : 0),
    price,
    bid,
    ask,
    premium,
    spot,
    ivPct,
    greeks: {
      delta: toNum(raw.delta, null),
      gamma: toNum(raw.gamma, null),
      theta: toNum(raw.theta, null),
      vega: toNum(raw.vega, null),
      rho: toNum(raw.rho, null),
      theo: toNum(raw.theo, null)
    },
    sideVols: {
      ask: toNum(raw.ask_vol, null),
      bid: toNum(raw.bid_vol, null),
      mid: toNum(raw.mid_vol, null),
      multi: toNum(raw.multi_vol, null)
    },
    exchange: formatExchange(raw.exchanges),
    condition: formatCondition(condRaw, {
      hasSweep: Boolean(raw.has_sweep),
      hasFloor: Boolean(raw.has_floor),
      hasMultileg: Boolean(raw.has_multileg)
    }),
    tradeCode: condRaw,
    tags,
    alertRule: raw.rule_name || raw.alert_rule || null,
    isOpening: Boolean(raw.all_opening_trades || (oi > 0 && size > oi)),
    tradeCount: Math.max(1, Math.round(toNum(raw.trade_count, 1)))
  };
}

/**
 * Look up effective minimum volume rule for a symbol.
 * Explicitly treats 0 as a valid per-symbol override; only null/undefined inherits defaultVolume.
 */
export function getEffectiveRule(symbol, config) {
  const sym = sanitizeSymbol(symbol);
  const entry = (config.portfolio || []).find(p => p.symbol === sym);
  if (entry && entry.volumeOverride !== null && entry.volumeOverride !== undefined && entry.volumeOverride !== '') {
    return {
      threshold: Math.max(0, Math.floor(Number(entry.volumeOverride) || 0)),
      isOverride: true,
      inPortfolio: true,
      enabled: entry.enabled !== false
    };
  }
  return {
    threshold: Math.max(0, Math.floor(Number(config.defaultVolume) || 0)),
    isOverride: false,
    inPortfolio: Boolean(entry),
    enabled: entry ? entry.enabled !== false : true
  };
}

/**
 * Evaluate whether a print passes portfolio, symbol, type, premium, and volume-override rules.
 */
export function evaluatePrint(print, config, filters = {}) {
  const rule = getEffectiveRule(print.symbol, config);
  const scope = filters.scope || 'portfolio';

  if (scope === 'portfolio') {
    if (!rule.inPortfolio || !rule.enabled) {
      return { visible: false, passesVolume: false, rule };
    }
  } else if (rule.inPortfolio && !rule.enabled) {
    return { visible: false, passesVolume: false, rule };
  }

  if (Array.isArray(filters.selectedSymbols) && filters.selectedSymbols.length > 0) {
    if (!filters.selectedSymbols.includes(print.symbol)) {
      return { visible: false, passesVolume: false, rule };
    }
  }

  if (filters.symbolSearch) {
    const q = String(filters.symbolSearch).trim().toUpperCase();
    if (q && !print.symbol.includes(q)) {
      return { visible: false, passesVolume: false, rule };
    }
  }

  if (filters.type && filters.type !== 'ALL' && print.type !== filters.type) {
    return { visible: false, passesVolume: false, rule };
  }

  if (filters.minPremium > 0 && print.premium < filters.minPremium) {
    return { visible: false, passesVolume: false, rule };
  }

  if (filters.sweepsOnly && print.exec !== 'SWEEP') {
    return { visible: false, passesVolume: false, rule };
  }

  if (filters.openingOnly && !print.isOpening) {
    return { visible: false, passesVolume: false, rule };
  }

  const metricVal = config.volumeBasis === 'volume' ? print.dailyVol : print.size;
  const passesVolume = metricVal >= rule.threshold;

  if (!passesVolume && !filters.showDimmed) {
    return { visible: false, passesVolume: false, rule };
  }

  return { visible: true, passesVolume, rule };
}
