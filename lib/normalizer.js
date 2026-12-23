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
  XBXO: 'BXO',
  BXO:  'BXO',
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

const ET_PARTS_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

function getEtParts(ms) {
  const parts = ET_PARTS_FMT.formatToParts(new Date(ms));
  const out = {};
  for (const p of parts) {
    if (p.type !== 'literal') out[p.type] = p.value;
  }
  return out;
}

export function formatTimeMs(ms) {
  const p = getEtParts(ms);
  const mmm = String(((ms % 1000) + 1000) % 1000).padStart(3, '0');
  return `${p.hour}:${p.minute}:${p.second}.${mmm}`;
}

export function formatDateIso(ms) {
  const p = getEtParts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

export function computeOtmPct(type, strike, spot) {
  if (!Number.isFinite(strike) || !Number.isFinite(spot) || spot <= 0 || strike <= 0) return null;
  const raw = type === 'PUT'
    ? ((spot - strike) / spot) * 100
    : ((strike - spot) / spot) * 100;
  return Number(raw.toFixed(2));
}

/**
 * Normalize a message from UW WebSocket `option_trades` / `option_trades:<TICKER>`,
 * REST `/api/option-trades`, or REST `/api/stock/{ticker}/flow-recent`.
 */
export function normalizeOptionTrade(raw, source = 'uw:option_trades') {
  if (!raw || typeof raw !== 'object') return null;

  const optionChain = raw.option_symbol || raw.option_chain || raw.option_chain_id || '';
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
  const nbboBidSize = toNum(raw.nbbo_bid_size, null);
  const nbboAskSize = toNum(raw.nbbo_ask_size, null);
  const ewmaBid = toNum(raw.ewma_nbbo_bid, null);
  const ewmaAsk = toNum(raw.ewma_nbbo_ask, null);
  const mid = (bid !== null && ask !== null) ? Number(((bid + ask) / 2).toFixed(2)) : null;
  const spread = (bid !== null && ask !== null) ? Number(Math.max(0, ask - bid).toFixed(2)) : null;
  const premium = Math.round(toNum(raw.premium ?? raw.total_premium, size * price * 100));
  const spot = toNum(raw.underlying_price, null);
  const timestamp = parseTimestampMs(raw.executed_at ?? raw.created_at ?? raw.end_time);

  // UW theo extraction: check raw.theo, raw.theoretical_price, raw.theoretical, raw.size_weighted_theo, raw.greeks?.theo
  // Per UW docs, theo is "computed from the NBBO mid at trade time, so theo minus the fill price shows how rich or cheap each print was".
  // Upstream UW WebSocket/REST frequently calculates raw.theo from the trade price IV, causing raw.theo ≈ price.
  // When raw.theo matches traded price (within $0.005) and NBBO mid is available, fall back to NBBO mid.
  const theoRaw = toNum(
    raw.theo ??
    raw.theoretical_price ??
    raw.theoretical ??
    raw.size_weighted_theo ??
    raw.greeks?.theo ??
    raw.greeks?.theoretical_price,
    null
  );
  const isTheoMatchingPrice = (theoRaw !== null && price !== null && Math.abs(theoRaw - price) < 0.005);
  const theo = (theoRaw !== null && (!isTheoMatchingPrice || mid === null))
    ? theoRaw
    : (mid !== null ? mid : theoRaw);

  const tags = Array.isArray(raw.tags) ? raw.tags.map(String) : [];
  const rawCode = String(raw.trade_code || raw.upstream_condition_detail || '');
  const tradeCode = rawCode.toLowerCase();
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
    const midPt = (ask + bid) / 2;
    if (price >= ask - 0.0001) side = 'ASK';
    else if (price <= bid + 0.0001) side = 'BID';
    else if (Math.abs(price - midPt) <= (ask - bid) * 0.15) side = 'MID';
    else side = price > midPt ? 'ASK' : 'BID';
  }

  let exec = 'SINGLE';
  const isSweep = tradeCode.includes('isoi') || tradeCode.includes('sweep') || reportFlags.some(f => f.toLowerCase().includes('sweep')) || Boolean(raw.has_sweep);
  const isFloor = tradeCode.includes('ft') || tradeCode.includes('floor') || reportFlags.some(f => f.toLowerCase().includes('floor')) || Boolean(raw.has_floor);
  const isMulti = tradeCode.includes('ml') || tradeCode.includes('multi') || reportFlags.some(f => f.toLowerCase().includes('multi')) || Boolean(raw.has_multileg);
  const isCross = tradeCode.includes('cn') || tradeCode.includes('ct') || reportFlags.some(f => f.toLowerCase().includes('cross'));

  if (isSweep) exec = 'SWEEP';
  else if (isFloor) exec = 'FLOOR';
  else if (isCross) exec = 'CROSS';
  else if (isMulti) exec = 'MULTI';
  else if (size >= 100) exec = 'BLOCK';

  const ivRaw = toNum(raw.implied_volatility ?? raw.iv, null);
  const ivPct = ivRaw !== null ? Number((ivRaw <= 10 ? ivRaw * 100 : ivRaw).toFixed(2)) : null;
  const delta = toNum(raw.delta, null);
  const netDelta = delta !== null ? Math.round(size * 100 * delta) : null;
  const otmRaw = toNum(raw.otm_pct, null);
  const otmPct = otmRaw !== null
    ? Number((Math.abs(otmRaw) <= 5 ? otmRaw * 100 : otmRaw).toFixed(2))
    : computeOtmPct(type, strike, spot);

  const askPrem = toNum(raw.total_ask_side_prem, side.includes('ASK') ? premium : 0);
  const bidPrem = toNum(raw.total_bid_side_prem, side.includes('BID') ? premium : 0);

  return {
    id: String(raw.id || `${source}_${symbol}_${timestamp}_${size}_${Math.random().toString(36).slice(2, 7)}`),
    source,
    timestamp,
    timeStr: formatTimeMs(timestamp),
    dateStr: formatDateIso(timestamp),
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
    nbboBidSize,
    nbboAskSize,
    mid,
    spread,
    theo,
    ewmaBid,
    ewmaAsk,
    premium,
    askPrem,
    bidPrem,
    spot,
    otmPct,
    ivPct,
    netDelta,
    greeks: {
      delta,
      gamma: toNum(raw.gamma, null),
      theta: toNum(raw.theta, null),
      vega: toNum(raw.vega, null),
      rho: toNum(raw.rho, null),
      theo
    },
    sideVols: {
      ask: toNum(raw.ask_vol, null),
      bid: toNum(raw.bid_vol, null),
      mid: toNum(raw.mid_vol, null),
      multi: toNum(raw.multi_vol, null),
      stockMulti: toNum(raw.stock_multi_vol, null),
      noSide: toNum(raw.no_side_vol, null)
    },
    exchange: formatExchange(raw.exchange || raw.exchanges),
    condition: formatCondition(rawCode, { hasSweep: isSweep, hasFloor: isFloor, hasMultileg: isMulti }),
    tradeCode: rawCode,
    reportFlags,
    tags,
    alertRule: raw.rule_name || raw.alert_rule || null,
    hasSweep: isSweep,
    hasFloor: isFloor,
    hasMultileg: isMulti,
    canceled: Boolean(raw.canceled),
    isOpening: Boolean(raw.all_opening_trades || tags.includes('opening') || (oi > 0 && size > oi)),
    tradeCount: Math.max(1, Math.round(toNum(raw.trade_count, 1))),
    fullName: raw.full_name || null,
    sector: raw.sector || null,
    industry: raw.industry_type || null,
    marketcap: toNum(raw.marketcap, null),
    nextEarningsDate: raw.next_earnings_date || null,
    erTime: raw.er_time || null,
    issueType: raw.issue_type || null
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
  const ewmaBid = toNum(raw.ewma_nbbo_bid, null);
  const ewmaAsk = toNum(raw.ewma_nbbo_ask, null);
  const mid = (bid !== null && ask !== null) ? Number(((bid + ask) / 2).toFixed(2)) : null;
  const spread = (bid !== null && ask !== null) ? Number(Math.max(0, ask - bid).toFixed(2)) : null;
  const premium = Math.round(toNum(raw.total_premium ?? raw.premium, size * price * 100));
  const askPrem = toNum(raw.total_ask_side_prem, 0);
  const bidPrem = toNum(raw.total_bid_side_prem, 0);
  const spot = toNum(raw.underlying_price, null);
  const timestamp = parseTimestampMs(raw.executed_at ?? raw.end_time ?? raw.created_at);

  // UW flow-alerts theo extraction (often size-weighted theo or theo)
  const theoRaw = toNum(
    raw.theo ??
    raw.theoretical_price ??
    raw.theoretical ??
    raw.size_weighted_theo ??
    raw.greeks?.theo ??
    raw.greeks?.theoretical_price,
    null
  );
  const isTheoMatchingPrice = (theoRaw !== null && price !== null && Math.abs(theoRaw - price) < 0.005);
  const theo = (theoRaw !== null && (!isTheoMatchingPrice || mid === null))
    ? theoRaw
    : (mid !== null ? mid : theoRaw);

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

  const hasSweep = Boolean(raw.has_sweep);
  const hasFloor = Boolean(raw.has_floor);
  const hasMultileg = Boolean(raw.has_multileg);

  let exec = 'ALERT';
  if (hasSweep) exec = 'SWEEP';
  else if (hasFloor) exec = 'FLOOR';
  else if (hasMultileg) exec = 'MULTI';
  else if (size >= 100) exec = 'BLOCK';

  const ivRaw = toNum(raw.iv ?? raw.iv_end ?? raw.iv_start, null);
  const ivPct = ivRaw !== null ? Number((ivRaw <= 10 ? ivRaw * 100 : ivRaw).toFixed(2)) : null;
  const delta = toNum(raw.delta, null);
  const netDelta = delta !== null ? Math.round(size * 100 * delta) : null;
  const otmPct = computeOtmPct(type, strike, spot);

  const tags = Array.isArray(raw.tags) ? raw.tags.map(String) : [];
  if (side.includes('ASK') && !tags.includes('ask_side')) tags.push('ask_side');
  if (side.includes('BID') && !tags.includes('bid_side')) tags.push('bid_side');
  if (raw.all_opening_trades && !tags.includes('opening')) tags.push('opening');
  if (hasSweep && !tags.includes('sweep')) tags.push('sweep');
  if (hasFloor && !tags.includes('floor')) tags.push('floor');
  if (hasMultileg && !tags.includes('multileg')) tags.push('multileg');

  const reportFlags = Array.isArray(raw.report_flags) ? raw.report_flags.map(String) : [];
  const condRaw = Array.isArray(raw.upstream_condition_details) ? raw.upstream_condition_details.join(',') : (raw.trade_code || '');

  const ruleName = String(raw.rule_name || raw.alert_rule || '');
  let rhType = null;
  if (ruleName === 'RepeatedHitsAscendingFill') {
    rhType = 'ascending';
  } else if (ruleName === 'RepeatedHitsDescendingFill') {
    rhType = 'descending';
  } else if (ruleName.startsWith('RepeatedHits') || ruleName === 'RepeatedHits') {
    rhType = 'neutral';
  }
  const isRepeatedHit = Boolean(rhType);
  const tradeIds = Array.isArray(raw.trade_ids) ? raw.trade_ids.map(String) : [];

  return {
    id: String(raw.id || `${source}_${symbol}_${timestamp}_${size}_${Math.random().toString(36).slice(2, 7)}`),
    source,
    timestamp,
    timeStr: formatTimeMs(timestamp),
    dateStr: formatDateIso(timestamp),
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
    mid,
    spread,
    theo,
    ewmaBid,
    ewmaAsk,
    premium,
    askPrem,
    bidPrem,
    spot,
    otmPct,
    ivPct,
    netDelta,
    greeks: {
      delta,
      gamma: toNum(raw.gamma, null),
      theta: toNum(raw.theta, null),
      vega: toNum(raw.vega, null),
      rho: toNum(raw.rho, null),
      theo
    },
    sideVols: {
      ask: toNum(raw.ask_vol, null),
      bid: toNum(raw.bid_vol, null),
      mid: toNum(raw.mid_vol, null),
      multi: toNum(raw.multi_vol, null),
      stockMulti: toNum(raw.stock_multi_vol, null),
      noSide: toNum(raw.no_side_vol, null)
    },
    exchange: formatExchange(raw.exchanges || raw.exchange),
    condition: formatCondition(condRaw, {
      hasSweep,
      hasFloor,
      hasMultileg
    }),
    tradeCode: condRaw,
    reportFlags,
    tags,
    ruleName: ruleName || null,
    alertRule: ruleName || null,
    isRepeatedHit,
    rhType,
    tradeIds,
    hasSweep,
    hasFloor,
    hasMultileg,
    canceled: Boolean(raw.canceled),
    isOpening: Boolean(raw.all_opening_trades || (oi > 0 && size > oi)),
    tradeCount: Math.max(1, Math.round(toNum(raw.trade_count, 1)))
  };
}

/**
 * Sanitize a single watchlist's symbols array.
 */
export function sanitizePortfolio(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const symbol = sanitizeSymbol(item?.symbol);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    const hasOvr = item.volumeOverride !== null && item.volumeOverride !== undefined && item.volumeOverride !== '';
    out.push({
      symbol,
      volumeOverride: hasOvr ? Math.max(0, Math.floor(Number(item.volumeOverride) || 0)) : null,
      enabled: item.enabled !== false
    });
  }
  return out;
}

/**
 * Sanitize watchlists array and guarantee at least one valid watchlist and activeWatchlistId.
 */
export function normalizeWatchlistsState({ watchlists, activeWatchlistId, fallbackPortfolio = [] } = {}) {
  const seenIds = new Set();
  const cleanLists = [];

  if (Array.isArray(watchlists)) {
    for (let i = 0; i < watchlists.length; i++) {
      const wl = watchlists[i];
      if (!wl || typeof wl !== 'object') continue;
      const rawId = String(wl.id || `wl_${i + 1}`).trim().replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 40) || `wl_${i + 1}`;
      if (seenIds.has(rawId)) continue;
      seenIds.add(rawId);
      const name = String(wl.name ?? '').trim().slice(0, 40);
      cleanLists.push({
        id: rawId,
        name,
        symbols: sanitizePortfolio(wl.symbols ?? wl.portfolio ?? [])
      });
    }
  }

  if (cleanLists.length === 0) {
    cleanLists.push({
      id: 'wl_main',
      name: '',
      symbols: sanitizePortfolio(fallbackPortfolio)
    });
  }

  const active = cleanLists.find(w => w.id === activeWatchlistId) || cleanLists[0];
  return {
    watchlists: cleanLists,
    activeWatchlistId: active.id,
    portfolio: active.symbols
  };
}

/**
 * Look up effective minimum volume rule for a symbol.
 * Explicitly treats 0 as a valid per-symbol override; only null/undefined inherits defaultVolume.
 */
export function getEffectiveRule(symbol, config) {
  const sym = sanitizeSymbol(symbol);
  const activeSymbols = Array.isArray(config.portfolio)
    ? config.portfolio
    : (config.watchlists?.find(w => w.id === config.activeWatchlistId)?.symbols || []);
  const entry = activeSymbols.find(p => p.symbol === sym);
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
 * Evaluate whether a print passes watchlist/symbol scope, type, premium, and volume-override rules.
 */
export function evaluatePrint(print, config, filters = {}) {
  const rule = getEffectiveRule(print.symbol, config);
  const rawScope = filters.scope || config.scope || 'watchlist';
  const scope = rawScope === 'portfolio' ? 'watchlist' : rawScope;

  if (scope === 'symbol') {
    const targetSym = sanitizeSymbol(
      filters.focusedSymbol ??
      config.focusedSymbol ??
      (Array.isArray(filters.selectedSymbols) && filters.selectedSymbols[0]) ??
      ''
    );
    if (!targetSym || print.symbol !== targetSym) {
      return { visible: false, passesVolume: false, rule };
    }
  } else if (scope === 'watchlist') {
    if (!rule.inPortfolio || !rule.enabled) {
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
  } else if (rule.inPortfolio && !rule.enabled) {
    return { visible: false, passesVolume: false, rule };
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
  const isRh = Boolean(print.rh || print.isFlowAlert);
  const passesVolume = isRh || metricVal >= rule.threshold;

  if (!passesVolume && !filters.showDimmed) {
    return { visible: false, passesVolume: false, rule };
  }

  return { visible: true, passesVolume, rule };
}

const ET_NEWS_TIME_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

/**
 * Normalize an Unusual Whales REST (/api/news/headlines) or WebSocket ("news") item.
 */
export function normalizeNewsItem(raw, feedSource = 'uw:rest') {
  if (!raw || typeof raw !== 'object') return null;
  const headline = String(raw.headline || '').trim();
  if (!headline) return null;

  const iso = raw.created_at || raw.timestamp || '';
  const parsedMs = iso ? Date.parse(iso) : NaN;
  const timestamp = Number.isFinite(parsedMs) ? parsedMs : Date.now();
  const createdAt = Number.isFinite(parsedMs) ? new Date(parsedMs).toISOString() : new Date(timestamp).toISOString();

  const source = String(raw.source || '').trim() || 'News';
  const tickers = Array.isArray(raw.tickers)
    ? Array.from(new Set(raw.tickers.map(sanitizeSymbol).filter(Boolean)))
    : [];
  const tags = Array.isArray(raw.tags)
    ? raw.tags.map(t => String(t || '').trim()).filter(Boolean)
    : [];

  const rawSent = String(raw.sentiment || 'neutral').trim().toLowerCase();
  const sentiment = rawSent === 'positive' || rawSent === 'bullish'
    ? 'positive'
    : (rawSent === 'negative' || rawSent === 'bearish' ? 'negative' : 'neutral');

  const isMajor = Boolean(raw.is_major);
  const isTrumpTs = Boolean(raw.is_trump_ts);

  let timeStr = '';
  try {
    timeStr = ET_NEWS_TIME_FMT.format(new Date(timestamp)).replace(',', '');
  } catch {
    timeStr = createdAt.slice(5, 19).replace('T', ' ');
  }

  const dateStr = formatDateIso(timestamp);
  const id = String(raw.id || `news:${Math.floor(timestamp / 1000)}:${source.toLowerCase()}:${headline.slice(0, 80).toLowerCase()}`);

  return {
    id,
    timestamp,
    createdAt,
    timeStr,
    dateStr,
    headline,
    source,
    tickers,
    tags,
    sentiment,
    isMajor,
    isTrumpTs,
    meta: raw.meta && typeof raw.meta === 'object' ? raw.meta : {},
    feedSource
  };
}

const US_MARKET_HOLIDAYS = new Set([
  // 2024
  '2024-01-01', '2024-01-15', '2024-02-19', '2024-03-29', '2024-05-27',
  '2024-06-19', '2024-07-04', '2024-09-02', '2024-11-28', '2024-12-25',
  // 2025
  '2025-01-01', '2025-01-20', '2025-02-17', '2025-04-18', '2025-05-26',
  '2025-06-19', '2025-07-04', '2025-09-01', '2025-11-27', '2025-12-25',
  // 2026
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
  '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  // 2027
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24'
]);

// NYSE/NASDAQ 1:00 PM ET early-close half-days (counted as 0.5 trading day of variance)
const US_MARKET_HALF_DAYS = new Set([
  '2024-07-03', '2024-11-29', '2024-12-24',
  '2025-07-03', '2025-11-28', '2025-12-24',
  '2026-11-27', '2026-12-24',
  '2027-11-26'
]);

const ET_CLOCK_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});

export function getEtClockParts(ts = Date.now()) {
  const parts = ET_CLOCK_FMT.formatToParts(new Date(ts));
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = Number(map.hour) === 24 ? 0 : Number(map.hour || 0);
  const minute = Number(map.minute || 0);
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  return {
    dateStr,
    weekday: map.weekday || '',
    hour,
    minute,
    minutesOfDay: hour * 60 + minute
  };
}

export function isUsMarketTradingDay(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  if (US_MARKET_HOLIDAYS.has(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow >= 1 && dow <= 5;
}

const HOLIDAY_MULT_CACHE = new Map();

// Empirical variance weights calibrated on 3Y SPY + 502 liquid US stocks (233,470 stock-days):
// Normal weekday = 1.00 (0.33 overnight + 0.67 RTH intraday for Index/ETF; 0.22 overnight + 0.78 RTH for Single Stocks)
export const VARIANCE_DAY_WEIGHTS = {
  weekday: 1.0,
  weekend: 0.10,
  holiday: 0.10,
  halfDay: 0.60,
  overnightShare: 0.33,
  intradayShare: 0.67,
  stockOvernightShare: 0.22,
  stockIntradayShare: 0.78,
  annualEffectiveDays: 262.5
};

// Broad index & liquid ETF tickers that follow the Index/ETF intraday variance curve (vs Single-Stock curve)
export const INDEX_ETF_SYMBOLS = new Set([
  'SPY', 'QQQ', 'IWM', 'DIA', 'SPX', 'SPXW', 'NDX', 'RUT', 'XSP', 'VIX', 'OEX', 'XEO',
  'TLT', 'IEF', 'HYG', 'LQD', 'GLD', 'SLV', 'GDX', 'USO', 'UNG', 'EEM', 'EFA', 'FXI', 'KWEB',
  'SMH', 'XLF', 'XLE', 'XLK', 'XLV', 'XLI', 'XLU', 'XLP', 'XLY', 'XLB', 'XLRE', 'XLC',
  'XBI', 'IBB', 'ARKK', 'KRE', 'OIH', 'XRT', 'XHB', 'ITB', 'JETS',
  'TQQQ', 'SQQQ', 'UVXY', 'VXX', 'SVXY', 'SOXL', 'SOXS', 'BITO', 'IBIT', 'FBTC', 'ETHA'
]);

export function isIndexOrEtfSymbol(symbol) {
  const s = String(symbol || '').trim().toUpperCase().replace(/^\^/, '');
  return Boolean(s && INDEX_ETF_SYMBOLS.has(s));
}

// Empirical remaining intraday RTH variance share at each 15-minute knot (09:30 -> 16:00 ET, 27 knots)
// Curve A: Index/ETF curve calibrated on 50 full SPY trading days (Oct–Dec 2026)
export const INTRADAY_VARIANCE_KNOTS = [
  [570, 1.0000], // 09:30
  [585, 0.8848], // 09:45
  [600, 0.8026], // 10:00
  [615, 0.7202], // 10:15
  [630, 0.6642], // 10:30
  [645, 0.6091], // 10:45
  [660, 0.5581], // 11:00
  [675, 0.5182], // 11:15
  [690, 0.4826], // 11:30
  [705, 0.4485], // 11:45
  [720, 0.4198], // 12:00
  [735, 0.3886], // 12:15
  [750, 0.3621], // 12:30
  [765, 0.3333], // 12:45
  [780, 0.3014], // 13:00
  [795, 0.2802], // 13:15
  [810, 0.2634], // 13:30
  [825, 0.2441], // 13:45
  [840, 0.2232], // 14:00
  [855, 0.1936], // 14:15
  [870, 0.1698], // 14:30
  [885, 0.1460], // 14:45
  [900, 0.1223], // 15:00
  [915, 0.0976], // 15:15
  [930, 0.0791], // 15:30
  [945, 0.0596], // 15:45
  [960, 0.0000]  // 16:00
];

// Curve B: Single-Stock curve calibrated on Top-10 liquid US stocks (NVDA, AAPL, MSFT, AMZN, META, TSLA, GOOGL, AMD, PLTR, AVGO)
// Single stocks burn 36.5% in the first 30m (50.9% by 10:30 AM) vs 21.9% for SPY.
export const INTRADAY_VARIANCE_KNOTS_STOCK = [
  [570, 1.0000], // 09:30
  [585, 0.7373], // 09:45
  [600, 0.6346], // 10:00
  [615, 0.5475], // 10:15
  [630, 0.4905], // 10:30
  [645, 0.4450], // 10:45
  [660, 0.4028], // 11:00
  [675, 0.3673], // 11:15
  [690, 0.3362], // 11:30
  [705, 0.3116], // 11:45
  [720, 0.2880], // 12:00
  [735, 0.2640], // 12:15
  [750, 0.2426], // 12:30
  [765, 0.2223], // 12:45
  [780, 0.2052], // 13:00
  [795, 0.1895], // 13:15
  [810, 0.1770], // 13:30
  [825, 0.1623], // 13:45
  [840, 0.1494], // 14:00
  [855, 0.1328], // 14:15
  [870, 0.1209], // 14:30
  [885, 0.1039], // 14:45
  [900, 0.0901], // 15:00
  [915, 0.0735], // 15:15
  [930, 0.0600], // 15:30
  [945, 0.0463], // 15:45
  [960, 0.0000]  // 16:00
];

/**
 * Continuous piecewise-linear remaining share (0..1) of today's RTH intraday variance at `nowMs`.
 * Supports `curve: 'index'` (default SPY/QQQ/IWM) or `curve: 'stock'` (Top-10 single-stock empirical curve).
 * Smooth to the exact second (no step-jumps) and compresses cleanly on 1:00 PM ET early-close half-days.
 */
export function getIntradayRemainingShare(nowMs = Date.now(), { curve = 'index' } = {}) {
  const et = getEtClockParts(nowMs);
  if (!isUsMarketTradingDay(et.dateStr)) return 0;
  const secOfMin = new Date(nowMs).getUTCSeconds() / 60;
  const curMin = et.minutesOfDay + secOfMin;
  const isHalf = US_MARKET_HALF_DAYS.has(et.dateStr);
  const openMin = 570; // 09:30 ET
  const closeMin = isHalf ? 780 : 960; // 13:00 ET half-day, 16:00 ET full day
  if (curMin <= openMin) return 1.0;
  if (curMin >= closeMin) return 0.0;
  // Map half-day elapsed fraction onto the full-day empirical curve so open burst + close hook remain proportional
  const mappedMin = isHalf
    ? openMin + ((curMin - openMin) / (closeMin - openMin)) * (960 - openMin)
    : curMin;
  const knots = curve === 'stock' ? INTRADAY_VARIANCE_KNOTS_STOCK : INTRADAY_VARIANCE_KNOTS;
  for (let i = 0; i < knots.length - 1; i++) {
    const [m0, r0] = knots[i];
    const [m1, r1] = knots[i + 1];
    if (mappedMin >= m0 && mappedMin <= m1) {
      const frac = (mappedMin - m0) / (m1 - m0);
      return Number((r0 + frac * (r1 - r0)).toFixed(4));
    }
  }
  return 0.0;
}

/**
 * Count effective variance days over `(startDateStr, startDateStr + calDays]` using empirical weights:
 * normal weekday = 1.00, weekend = 0.10, US holiday = 0.10, early-close half-day = 0.60.
 * Returns `{ mult, weekdays, tradingDays, holidayDaysLost, calDays, effectiveVarDays }` where
 * `mult = sqrt(normalVarDays / actualVarDays)` restores calendar-day IV to true holiday-clean IV.
 * On non-holiday windows, `holidayDaysLost === 0` and `mult === 1.0` exactly.
 */
export function getHolidayVolMultiplier(startDateStr, calDays = 30) {
  const days = Math.max(1, Math.round(Number(calDays) || 30));
  if (!startDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) {
    return { mult: 1, weekdays: days, tradingDays: days, holidayDaysLost: 0, calDays: days, effectiveVarDays: days };
  }
  const cacheKey = `${startDateStr}:${days}`;
  const cached = HOLIDAY_MULT_CACHE.get(cacheKey);
  if (cached) return cached;

  const [y, m, d] = startDateStr.split('-').map(Number);
  const startUtc = Date.UTC(y, m - 1, d);
  let weekdays = 0;
  let tradingDays = 0;
  let normalVarDays = 0;
  let actualVarDays = 0;
  for (let k = 1; k <= days; k++) {
    const dt = new Date(startUtc + k * 86400000);
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) {
      normalVarDays += VARIANCE_DAY_WEIGHTS.weekend;
      actualVarDays += VARIANCE_DAY_WEIGHTS.weekend;
      continue;
    }
    weekdays += 1;
    normalVarDays += VARIANCE_DAY_WEIGHTS.weekday;
    const iso = dt.toISOString().slice(0, 10);
    if (US_MARKET_HOLIDAYS.has(iso)) {
      actualVarDays += VARIANCE_DAY_WEIGHTS.holiday;
    } else if (US_MARKET_HALF_DAYS.has(iso)) {
      tradingDays += 0.5;
      actualVarDays += VARIANCE_DAY_WEIGHTS.halfDay;
    } else {
      tradingDays += 1.0;
      actualVarDays += VARIANCE_DAY_WEIGHTS.weekday;
    }
  }
  const holidayDaysLost = Number(Math.max(0, weekdays - tradingDays).toFixed(1));
  const rawMult = (normalVarDays > 0 && actualVarDays > 0) ? Math.sqrt(normalVarDays / actualVarDays) : 1;
  const mult = Number(Math.max(1, Math.min(1.25, rawMult)).toFixed(4));
  const res = {
    mult,
    weekdays,
    tradingDays,
    holidayDaysLost,
    calDays: days,
    effectiveVarDays: Number(actualVarDays.toFixed(2))
  };
  if (HOLIDAY_MULT_CACHE.size > 4000) HOLIDAY_MULT_CACHE.clear();
  HOLIDAY_MULT_CACHE.set(cacheKey, res);
  return res;
}

/**
 * Unified continuous True Trading-Day IV multiplier for any option expiration (0DTE to LEAPS).
 * Combines today's continuous empirical intraday variance curve (09:30–16:00 ET) with
 * future weekday (1.00), weekend (0.10), US holiday (0.10), and half-day (0.60) variance weights.
 */
export function getExpiryTdIvMultiplier(nowMs = Date.now(), expiryDateStr = '', { symbol = '', curve = null } = {}) {
  const activeCurve = curve === 'stock' || curve === 'index'
    ? curve
    : (symbol ? (isIndexOrEtfSymbol(symbol) ? 'index' : 'stock') : 'index');
  if (!expiryDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDateStr)) {
    return { mult: 1, calDays: 0, effectiveVarDays: 0, holidayDaysLost: 0, is0dte: false, curve: activeCurve };
  }
  const et = getEtClockParts(nowMs);
  const todayIso = et.dateStr;
  const is0dte = expiryDateStr === todayIso;
  const isHalfToday = US_MARKET_HALF_DAYS.has(todayIso);
  const rthShare = activeCurve === 'stock' ? VARIANCE_DAY_WEIGHTS.stockIntradayShare : VARIANCE_DAY_WEIGHTS.intradayShare;
  const todayIntradayWeight = isHalfToday ? (VARIANCE_DAY_WEIGHTS.halfDay * rthShare) : rthShare;
  const remTodayShare = getIntradayRemainingShare(nowMs, { curve: activeCurve });
  const todayRemVar = todayIntradayWeight * remTodayShare;

  // Approximate remaining calendar days to 16:00 ET on expiryDateStr
  const [ey, em, ed] = expiryDateStr.split('-').map(Number);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const wholeCalDays = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(ty, tm - 1, td)) / 86400000);
  if (wholeCalDays < 0) return { mult: 1, calDays: 0, effectiveVarDays: 0, holidayDaysLost: 0, is0dte: false, curve: activeCurve };

  const closeMinToday = isHalfToday ? 780 : 960;
  const curMin = et.minutesOfDay + (new Date(nowMs).getUTCSeconds() / 60);
  const fracDayLeft = Math.max(0, (closeMinToday - curMin) / 1440);
  const calDays = is0dte ? Math.max(1 / 96, fracDayLeft) : Math.max(0.25, wholeCalDays + fracDayLeft - (closeMinToday - 960) / 1440);

  let effectiveVarDays = todayRemVar;
  let holidayDaysLost = 0;
  if (wholeCalDays > 0) {
    const fut = getHolidayVolMultiplier(todayIso, wholeCalDays);
    effectiveVarDays += fut.effectiveVarDays;
    holidayDaysLost = fut.holidayDaysLost;
    // If we are before today's open on a trading day, add today's overnight share only once (already inside future days)
  } else {
    effectiveVarDays = Math.max(0.015, todayRemVar);
  }

  const tCal = calDays / 365;
  const tEff = effectiveVarDays / VARIANCE_DAY_WEIGHTS.annualEffectiveDays;
  const rawMult = (tCal > 0 && tEff > 0) ? Math.sqrt(tCal / tEff) : 1;
  const mult = Number(Math.max(0.45, Math.min(1.65, rawMult)).toFixed(4));
  return {
    mult,
    calDays: Number(calDays.toFixed(2)),
    effectiveVarDays: Number(effectiveVarDays.toFixed(2)),
    holidayDaysLost,
    is0dte,
    curve: activeCurve
  };
}

function prevCalendarDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns the active trading session date (YYYY-MM-DD in ET).
 * A session runs from 09:25 ET on a trading day until 09:25 ET on the next trading day,
 * so evenings, weekends, and holidays keep the last completed session's tape & alerts.
 */
export function getActiveSessionDate(ts = Date.now()) {
  const et = getEtClockParts(ts);
  const SESSION_ROLL_MIN = 9 * 60 + 25; // 09:25 ET (5 min before market open)
  if (isUsMarketTradingDay(et.dateStr) && et.minutesOfDay >= SESSION_ROLL_MIN) {
    return et.dateStr;
  }
  let cursor = prevCalendarDateStr(et.dateStr);
  for (let i = 0; i < 10; i++) {
    if (isUsMarketTradingDay(cursor)) return cursor;
    cursor = prevCalendarDateStr(cursor);
  }
  return et.dateStr;
}

/**
 * True during regular/extended US equity options trading hours (09:30 - 16:20 ET on trading days).
 */
export function isOptionsMarketOpen(ts = Date.now()) {
  const et = getEtClockParts(ts);
  if (!isUsMarketTradingDay(et.dateStr)) return false;
  return et.minutesOfDay >= (9 * 60 + 30) && et.minutesOfDay <= (16 * 60 + 20);
}

/**
 * True during US equity pre-market (04:00-09:30 ET) or after-hours (16:00-20:00 ET) on trading days.
 */
export function isEquityExtendedHours(ts = Date.now()) {
  const et = getEtClockParts(ts);
  if (!isUsMarketTradingDay(et.dateStr)) return false;
  return (et.minutesOfDay >= 4 * 60 && et.minutesOfDay < 9 * 60 + 30) ||
    (et.minutesOfDay >= 16 * 60 && et.minutesOfDay <= 20 * 60);
}

/**
 * True during regular US equity market hours (09:30 - 16:00 ET) on trading days.
 */
export function isRegularEquityMarketOpen(ts = Date.now()) {
  const et = getEtClockParts(ts);
  if (!isUsMarketTradingDay(et.dateStr)) return false;
  return et.minutesOfDay >= (9 * 60 + 30) && et.minutesOfDay <= (16 * 60);
}

/**
 * Normalize per-user moveAlerts configuration (defaults to All ON, 3% and $0.50 in 10m).
 */
export function sanitizeMoveAlertsConfig(raw) {
  const defaultItem = {
    id: 'fast-mover-10m',
    name: '10m Fast Mover',
    enabled: true,
    pctThreshold: 3,
    dollarThreshold: 0.5,
    minVolume: 5000,
    windowMinutes: 10
  };
  if (!raw || typeof raw !== 'object') {
    return { enabled: false, pushSchedule: 'extended', items: [defaultItem], overrides: {} };
  }
  const masterEnabled = raw.enabled === true;
  const pushSchedule = ['extended', 'all', 'off'].includes(raw.pushSchedule) ? raw.pushSchedule : 'extended';
  const rawItems = Array.isArray(raw.items) && raw.items.length > 0 ? raw.items : [defaultItem];
  const byId = new Map();
  for (const r of rawItems) {
    if (!r || typeof r !== 'object') continue;
    const id = String(r.id || 'fast-mover-10m').trim().slice(0, 48) || 'fast-mover-10m';
    const name = String(r.name || defaultItem.name).trim().slice(0, 60) || defaultItem.name;
    const pct = Number(r.pctThreshold);
    const dollar = Number(r.dollarThreshold);
    const minVol = r.minVolume !== undefined && r.minVolume !== null && r.minVolume !== '' ? Number(r.minVolume) : 5000;
    const win = Number(r.windowMinutes);
    byId.set(id, {
      id,
      name,
      enabled: r.enabled !== false,
      pctThreshold: Number.isFinite(pct) && pct > 0 ? Math.min(100, Number(pct.toFixed(2))) : 3,
      dollarThreshold: Number.isFinite(dollar) && dollar >= 0 ? Math.min(1000, Number(dollar.toFixed(2))) : 0.5,
      minVolume: Number.isFinite(minVol) && minVol >= 0 ? Math.min(100000000, Math.round(minVol)) : 5000,
      windowMinutes: Number.isFinite(win) && win >= 1 ? Math.min(60, Math.round(win)) : 10
    });
  }
  if (!byId.has('fast-mover-10m')) {
    byId.set('fast-mover-10m', defaultItem);
  }
  const overrides = {};
  if (raw.overrides && typeof raw.overrides === 'object') {
    for (const [rawSym, ovr] of Object.entries(raw.overrides)) {
      const sym = sanitizeSymbol(rawSym);
      if (!sym || !ovr || typeof ovr !== 'object') continue;
      const enabled = typeof ovr.enabled === 'boolean' ? ovr.enabled : null;
      const pctRaw = ovr.pctThreshold !== null && ovr.pctThreshold !== undefined && ovr.pctThreshold !== '' ? Number(ovr.pctThreshold) : null;
      const dollarRaw = ovr.dollarThreshold !== null && ovr.dollarThreshold !== undefined && ovr.dollarThreshold !== '' ? Number(ovr.dollarThreshold) : null;
      const volRaw = ovr.minVolume !== null && ovr.minVolume !== undefined && ovr.minVolume !== '' ? Number(ovr.minVolume) : null;
      const pctThreshold = Number.isFinite(pctRaw) && pctRaw > 0 ? Math.min(100, Number(pctRaw.toFixed(2))) : null;
      const dollarThreshold = Number.isFinite(dollarRaw) && dollarRaw >= 0 ? Math.min(1000, Number(dollarRaw.toFixed(2))) : null;
      const minVolume = Number.isFinite(volRaw) && volRaw >= 0 ? Math.min(100000000, Math.round(volRaw)) : null;
      if (enabled !== null || pctThreshold !== null || dollarThreshold !== null || minVolume !== null) {
        overrides[sym] = { enabled, pctThreshold, dollarThreshold, minVolume };
      }
    }
  }
  return {
    enabled: masterEnabled,
    pushSchedule,
    items: Array.from(byId.values()),
    overrides
  };
}

/**
 * Returns the UTC epoch ms for 16:20 ET on the given YYYY-MM-DD session date (DST-safe).
 */
export function getEtSessionEndMs(sessionDate) {
  const guess = Date.parse(`${sessionDate}T21:20:00Z`);
  if (!Number.isFinite(guess)) return Date.now();
  const et = getEtClockParts(guess);
  const diffMin = (16 * 60 + 20) - et.minutesOfDay;
  return guess + diffMin * 60000;
}



