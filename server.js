import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { UnusualWhalesClient } from './lib/uwClient.js';
import { FlowSimulator } from './lib/simulator.js';
import {
  initDb,
  isDbEnabled,
  loadDbConfig,
  saveDbConfig,
  queueDbPrint,
  queueDbAlert,
  loadDbPrints,
  loadDbAlerts,
  clearDbSessionPrints,
  cleanupDbSessions,
  closeDb
} from './lib/db.js';
import {
  sanitizeSymbol,
  sanitizePortfolio,
  normalizeWatchlistsState,
  getEffectiveRule,
  formatTimeMs,
  formatDateIso,
  getActiveSessionDate,
  isOptionsMarketOpen,
  getEtClockParts,
  isUsMarketTradingDay
} from './lib/normalizer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const PORTFOLIO_FILE = path.join(DATA_DIR, 'portfolio.json');
const ENV_FILE = path.join(__dirname, '.env');

const PORT = Number(process.env.PORT || 3000);
// Max prints held in memory for the current day. When exceeded, prints below the
// current volume threshold are evicted first, then the oldest prints.
const MAX_BUFFER = 100000;
// Max prints sent to a browser on (re)connect; threshold-passing prints are prioritized.
const INIT_SEND_CAP = 40000;
const PRINTS_FILE_RE = /^prints-(\d{4}-\d{2}-\d{2})\.ndjson$/;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const DEFAULT_PORTFOLIO_SYMBOLS = [
  'FROG', 'SII', 'PENG', 'ORKA', 'VELO', 'POET', 'HCSG', 'TFX', 'XNDU', 'KYTX',
  'ASTX', 'NVTS', 'CXT', 'CAR', 'IDYA', 'DFTX', 'AEHR', 'AVTX', 'MDGL', 'MLTX',
  'CENX', 'NTR', 'LXU', 'UAN', 'APGE', 'KRMN', 'VAL', 'TDW', 'SEI', 'SOLS',
  'LASR', 'EYPT', 'DAVE', 'PTGX', 'AXSM', 'CORT', 'BBIO', 'PZZA', 'IBRX', 'SGML',
  'BETR', 'NEXA', 'LQDA', 'TGTX', 'INSM', 'BEAM', 'KTOS', 'CIB', 'ATRO', 'TVTX',
  'HYMC', 'AXTI', 'ABVX', 'CYTK'
];

const DEFAULT_PORTFOLIO = DEFAULT_PORTFOLIO_SYMBOLS.map(sym => ({
  symbol: sym,
  volumeOverride: null,
  enabled: true
}));

const DEFAULT_CONFIG = {
  defaultVolume: 20,
  volumeBasis: 'size', // 'size' | 'volume'
  scope: 'watchlist',  // 'watchlist' | 'symbol'
  focusedSymbol: 'NVTS',
  wsChannelMode: 'both', // 'option_trades' | 'flow-alerts' | 'both'
  feedPaused: false,
  mode: process.env.DEFAULT_FEED_MODE || (process.env.UW_API_KEY ? 'ws' : 'sim'),
  restPollIntervalMs: 5000,
  backfillLookbackMinutes: 30, // REST backfill window (active ET session) to conserve UW API quota
  activeWatchlistId: 'wl_main',
  watchlists: [
    {
      id: 'wl_main',
      name: 'Main Watchlist',
      symbols: structuredClone(DEFAULT_PORTFOLIO)
    }
  ],
  portfolio: structuredClone(DEFAULT_PORTFOLIO),
  customScans: []
};

function sanitizeCustomScans(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(s => s && typeof s === 'object' && s.id && s.name && Array.isArray(s.fields))
    .slice(0, 100)
    .map(s => ({
      id: String(s.id).slice(0, 64),
      name: String(s.name).trim().slice(0, 60),
      description: String(s.description || '').trim().slice(0, 140),
      fields: s.fields
        .filter(f => f && f.key)
        .slice(0, 60)
        .map(f => ({
          key: String(f.key).slice(0, 64),
          sort: ['asc', 'desc'].includes(f.sort) ? f.sort : 'none',
          op: String(f.op || 'none').slice(0, 20),
          val: f.val !== undefined && f.val !== null ? String(f.val).slice(0, 60) : '',
          val2: f.val2 !== undefined && f.val2 !== null ? String(f.val2).slice(0, 60) : '',
          show: f.show !== false
        }))
    }));
}

function normalizeConfigObject(raw) {
  if (!raw || typeof raw !== 'object') return structuredClone(DEFAULT_CONFIG);
  const wlState = normalizeWatchlistsState({
    watchlists: raw.watchlists,
    activeWatchlistId: raw.activeWatchlistId,
    fallbackPortfolio: Array.isArray(raw.portfolio) ? raw.portfolio : DEFAULT_PORTFOLIO
  });
  const normalizedScope = raw.scope === 'symbol' ? 'symbol' : 'watchlist';
  const focusedSymbol = sanitizeSymbol(raw.focusedSymbol || '');
  const wsChannelMode = ['both', 'flow-alerts', 'option_trades'].includes(raw.wsChannelMode) ? raw.wsChannelMode : 'both';
  const feedPaused = Boolean(raw.feedPaused);
  return {
    ...structuredClone(DEFAULT_CONFIG),
    ...raw,
    scope: normalizedScope,
    focusedSymbol,
    wsChannelMode,
    feedPaused,
    watchlists: wlState.watchlists,
    activeWatchlistId: wlState.activeWatchlistId,
    portfolio: wlState.portfolio,
    customScans: sanitizeCustomScans(raw.customScans)
  };
}

function loadConfig() {
  try {
    if (!fs.existsSync(PORTFOLIO_FILE)) return structuredClone(DEFAULT_CONFIG);
    const raw = JSON.parse(fs.readFileSync(PORTFOLIO_FILE, 'utf8'));
    return normalizeConfigObject(raw);
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

function getServerUwStatus() {
  const st = uwClient.getStatus();
  const storage = isDbEnabled() ? 'postgres' : 'disk';
  if (config.feedPaused) {
    return { ...st, status: 'paused', feedPaused: true, msgsPerSec: 0, storage };
  }
  return { ...st, feedPaused: false, storage };
}

function saveConfig(cfg) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PORTFOLIO_FILE, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save portfolio.json:', err.message);
  }
  if (isDbEnabled()) {
    saveDbConfig(cfg).catch(() => {});
  }
}

function persistApiKeyToEnv(apiKey) {
  let content = '';
  if (fs.existsSync(ENV_FILE)) {
    content = fs.readFileSync(ENV_FILE, 'utf8');
  }
  const line = `UW_API_KEY=${apiKey}`;
  if (/^UW_API_KEY=.*$/m.test(content)) {
    content = content.replace(/^UW_API_KEY=.*$/m, line);
  } else {
    content = `${content.trimEnd()}\n${line}\n`.trimStart();
  }
  fs.writeFileSync(ENV_FILE, content, { encoding: 'utf8', mode: 0o600 });
}

// Runtime state
let config = loadConfig();
const recentPrints = []; // Always maintained sorted newest -> oldest (timestamp desc) for active trading day
const recentAlerts = []; // Flow alerts (RepeatedHits, etc.) for active trading day
const recentNews = []; // Live news headlines (newest -> oldest, capped at 300)
const alertTradeIds = new Map(); // tradeId -> rhInfo
const seenServerIds = new Set();
const seenNewsIds = new Set();
const seenAlertIds = new Set();
const livePrices = {};
const uwClient = new UnusualWhalesClient();
const simulator = new FlowSimulator();

// Track start-of-day backfill coverage per symbol for the current trading day
let backfilledSessionDate = '';
const backfilledMinThresh = new Map(); // symbol -> lowest threshold backfilled
const backfillInFlight = new Set();

// Outbound batching queues to keep browser responsive under high OPRA throughput
let pendingPrintBatch = [];
let pendingPrices = {};

function insertPrintSorted(print) {
  if (recentPrints.length === 0 || print.timestamp >= recentPrints[0].timestamp) {
    recentPrints.unshift(print);
    return;
  }
  if (print.timestamp <= recentPrints[recentPrints.length - 1].timestamp) {
    recentPrints.push(print);
    return;
  }
  let lo = 0;
  let hi = recentPrints.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (recentPrints[mid].timestamp >= print.timestamp) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  recentPrints.splice(lo, 0, print);
}

function passesThreshold(p) {
  const metric = config.volumeBasis === 'volume' ? Number(p.dailyVol || 0) : Number(p.size || 0);
  return metric >= getEffectiveRule(p.symbol, config).threshold;
}

function removePrintsWhere(predicate) {
  let w = 0;
  for (let r = 0; r < recentPrints.length; r++) {
    const p = recentPrints[r];
    if (predicate(p)) {
      seenServerIds.delete(p.id);
    } else {
      recentPrints[w++] = p;
    }
  }
  recentPrints.length = w;
}

function enforceBufferCap() {
  if (recentPrints.length <= MAX_BUFFER) return;
  // First evict prints below the current volume threshold (they're hidden by default anyway)
  removePrintsWhere(p => !passesThreshold(p));
  // Then evict oldest, leaving 5% headroom so we don't compact on every print
  const target = Math.floor(MAX_BUFFER * 0.95);
  while (recentPrints.length > target) {
    const removed = recentPrints.pop();
    seenServerIds.delete(removed.id);
  }
}

function pruneToActiveTradingDay() {
  if (recentPrints.length === 0) return;
  const activeDay = recentPrints[0].dateStr;
  if (!activeDay) return;

  if (backfilledSessionDate && activeDay > backfilledSessionDate) {
    // Rolled into a new US trading session day
    backfilledMinThresh.clear();
    cleanupOldPrintFiles(activeDay);
  }
  backfilledSessionDate = activeDay;

  while (recentPrints.length > 0) {
    const tail = recentPrints[recentPrints.length - 1];
    if (tail.dateStr && tail.dateStr < activeDay) {
      const removed = recentPrints.pop();
      seenServerIds.delete(removed.id);
    } else {
      break;
    }
  }

  enforceBufferCap();
}

// --- Day-file persistence (data/prints-YYYY-MM-DD.ndjson) so a restart keeps today's tape ---
let printsStream = null;
let printsStreamDate = '';

function printsFileFor(dateStr) {
  return path.join(DATA_DIR, `prints-${dateStr}.ndjson`);
}

function cleanupOldPrintFiles(todayStr) {
  try {
    for (const name of fs.readdirSync(DATA_DIR)) {
      const m = PRINTS_FILE_RE.exec(name);
      if (m && m[1] < todayStr) fs.unlinkSync(path.join(DATA_DIR, name));
    }
  } catch { /* ignore */ }
}

function persistPrint(print) {
  const sessionDate = print?.dateStr || currentSessionDate;
  if (!sessionDate) return;
  if (isDbEnabled()) {
    queueDbPrint(print, sessionDate);
    return;
  }
  try {
    if (!printsStream || printsStreamDate !== sessionDate) {
      if (printsStream) printsStream.end();
      fs.mkdirSync(DATA_DIR, { recursive: true });
      printsStream = fs.createWriteStream(printsFileFor(sessionDate), { flags: 'a' });
      printsStream.on('error', (err) => console.error('Print persistence error:', err.message));
      printsStreamDate = sessionDate;
    }
    printsStream.write(JSON.stringify(print) + '\n');
  } catch (err) {
    console.error('Print persistence error:', err.message);
  }
}

function loadPersistedPrints() {
  const sessionDate = getActiveSessionDate(Date.now());
  cleanupOldPrintFiles(sessionDate);
  const file = printsFileFor(sessionDate);
  if (!fs.existsSync(file)) return 0;
  let loaded = 0;
  const priceTs = {};
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (const line of lines) {
      if (!line) continue;
      let p;
      try { p = JSON.parse(line); } catch { continue; }
      if (!p || !p.id || p.dateStr !== sessionDate || seenServerIds.has(p.id)) continue;
      seenServerIds.add(p.id);
      uwClient.rememberId(p.id);
      if (!p.rh && alertTradeIds.has(p.id)) p.rh = alertTradeIds.get(p.id);
      recentPrints.push(p);
      if (p.spot !== null && p.spot !== undefined && p.timestamp >= (priceTs[p.symbol] || 0)) {
        livePrices[p.symbol] = p.spot;
        priceTs[p.symbol] = p.timestamp;
      }
      loaded++;
    }
    recentPrints.sort((a, b) => b.timestamp - a.timestamp);
    backfilledSessionDate = sessionDate;
    enforceBufferCap();
  } catch (err) {
    console.error('Failed to load persisted prints:', err.message);
  }
  return loaded;
}

let relevantSymbolSet = new Set();

function refreshRelevantSymbolSet() {
  if (config.scope === 'symbol') {
    relevantSymbolSet = new Set(config.focusedSymbol ? [config.focusedSymbol] : []);
  } else {
    relevantSymbolSet = new Set((config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol));
  }
}
refreshRelevantSymbolSet();

function isRelevantSymbol(sym) {
  return Boolean(sym) && relevantSymbolSet.has(sym);
}

function recordPrint(print, { persist = true } = {}) {
  if (!print || !print.id) return false;
  if (config.feedPaused && print.source !== 'test-print') {
    return false;
  }
  if (seenServerIds.has(print.id)) return false;

  // Strict active sheet isolation: never record or store anything for off-sheet symbols in the background
  if (!isRelevantSymbol(print.symbol) && print.source !== 'test-print') {
    return false;
  }

  // Only keep prints from the active ET trading session (09:25 ET to next trading day 09:25 ET)
  const activeSession = getActiveSessionDate(Date.now());
  if (print.dateStr && print.dateStr !== activeSession) {
    return false;
  }

  // Ignore prints older than the already-established active trading session day
  if (recentPrints.length > 0 && recentPrints[0].dateStr && print.dateStr && print.dateStr < recentPrints[0].dateStr) {
    return false;
  }

  seenServerIds.add(print.id);
  uwClient.rememberId(print.id);

  // Tag print if it was part of a known Repeated Hits flow alert
  if (alertTradeIds.has(print.id)) {
    print.rh = alertTradeIds.get(print.id);
  }

  // Update live spot price (only broadcast spot if relevant to user's watchlist/scope)
  if (print.spot !== null && print.spot !== undefined) {
    if (livePrices[print.symbol] === undefined || recentPrints.length === 0 || print.timestamp >= (recentPrints[0]?.timestamp || 0) - 60000) {
      livePrices[print.symbol] = print.spot;
      if (isRelevantSymbol(print.symbol)) {
        pendingPrices[print.symbol] = print.spot;
      }
    }
  }

  insertPrintSorted(print);
  pruneToActiveTradingDay();

  // Persist real Unusual Whales prints only (never simulator / test prints)
  if (persist && config.mode !== 'sim' && print.source !== 'test-print') {
    persistPrint(print);
  }

  // Only broadcast prints matching the user's active watchlist or symbol scope
  if (isRelevantSymbol(print.symbol) || print.source === 'test-print') {
    pendingPrintBatch.push(print);
    if (pendingPrintBatch.length >= 50) flushBatches();
  }
  return true;
}

const ALERTS_FILE_RE = /^alerts-(\d{4}-\d{2}-\d{2})\.ndjson$/;
let alertsStream = null;
let alertsStreamDate = '';

function alertsFileFor(dateStr) {
  return path.join(DATA_DIR, `alerts-${dateStr}.ndjson`);
}

function cleanupOldAlertFiles(todayStr) {
  try {
    for (const name of fs.readdirSync(DATA_DIR)) {
      const m = ALERTS_FILE_RE.exec(name);
      if (m && m[1] < todayStr) fs.unlinkSync(path.join(DATA_DIR, name));
    }
  } catch { /* ignore */ }
}

function persistAlert(alert) {
  const dateStr = alert.dateStr || getActiveSessionDate(alert.timestamp || Date.now());
  if (isDbEnabled()) {
    queueDbAlert(alert, dateStr);
    return;
  }
  try {
    if (!alertsStream || alertsStreamDate !== dateStr) {
      if (alertsStream) alertsStream.end();
      fs.mkdirSync(DATA_DIR, { recursive: true });
      alertsStream = fs.createWriteStream(alertsFileFor(dateStr), { flags: 'a' });
      alertsStream.on('error', (err) => console.error('Alert persistence error:', err.message));
      alertsStreamDate = dateStr;
    }
    alertsStream.write(JSON.stringify(alert) + '\n');
  } catch (err) {
    console.error('Alert persistence error:', err.message);
  }
}

function loadPersistedAlerts() {
  const sessionDate = getActiveSessionDate(Date.now());
  cleanupOldAlertFiles(sessionDate);
  const file = alertsFileFor(sessionDate);
  if (!fs.existsSync(file)) return 0;
  let loaded = 0;
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (const line of lines) {
      if (!line) continue;
      let a;
      try { a = JSON.parse(line); } catch { continue; }
      if (!a || !a.id || seenAlertIds.has(a.id)) continue;
      if (a.dateStr && a.dateStr !== sessionDate) continue;
      seenAlertIds.add(a.id);
      uwClient.rememberId(a.id);
      recentAlerts.push(a);
      loaded++;
    }
    recentAlerts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (recentAlerts.length > 500) recentAlerts.length = 500;
  } catch (err) {
    console.error('Failed to load persisted alerts:', err.message);
  }
  return loaded;
}

function recordAlert(alert, { broadcastAlert = true, persist = true } = {}) {
  if (!alert || !alert.symbol) return false;
  if (!isRelevantSymbol(alert.symbol)) return false;
  const aid = alert.id || `rh:${alert.symbol}:${alert.optionChain}:${alert.timestamp}`;
  if (seenAlertIds.has(aid)) return false;
  seenAlertIds.add(aid);
  uwClient.rememberId(aid);
  if (seenAlertIds.size > 5000) {
    const firstKey = seenAlertIds.keys().next().value;
    seenAlertIds.delete(firstKey);
  }

  recentAlerts.unshift(alert);
  recentAlerts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  if (recentAlerts.length > 500) recentAlerts.pop();

  if (persist && config.mode !== 'sim') {
    persistAlert(alert);
  }

  if (Array.isArray(alert.tradeIds) && alert.tradeIds.length > 0) {
    for (const tid of alert.tradeIds) {
      const rhInfo = {
        alertId: alert.id,
        symbol: alert.symbol,
        ruleName: alert.ruleName,
        rhType: alert.rhType,
        totalPremium: alert.premium,
        tradeCount: alert.tradeCount,
        timestamp: alert.timestamp
      };
      alertTradeIds.set(tid, rhInfo);
      if (alertTradeIds.size > 20000) {
        const firstKey = alertTradeIds.keys().next().value;
        alertTradeIds.delete(firstKey);
      }
      const existing = recentPrints.find(p => p.id === tid);
      if (existing) {
        existing.rh = rhInfo;
      }
    }
  }

  if (broadcastAlert) {
    broadcast({
      type: 'alert',
      alert,
      matchedTradeIds: alert.tradeIds || []
    });
  }
  return true;
}

async function backfillAlerts() {
  if (config.feedPaused || config.mode === 'sim' || !uwClient.getStatus().hasApiKey) {
    return 0;
  }
  try {
    const alerts = await uwClient.getFlowAlerts({
      symbols: getDesiredSymbols(),
      limit: 200
    });
    let added = 0;
    for (const a of alerts) {
      if (recordAlert(a, { broadcastAlert: true, persist: true })) added++;
    }
    return added;
  } catch (err) {
    console.error('Flow alerts backfill error:', err.message);
    return 0;
  }
}

function getFilteredAlerts() {
  const desired = new Set(getDesiredSymbols());
  return recentAlerts.filter(a => desired.has(a.symbol)).slice(0, 150);
}

function recordNews(item, { broadcastItem = true } = {}) {
  if (!item || !item.id || !item.headline) return false;
  if (config.feedPaused) return false;
  if (seenNewsIds.has(item.id)) return false;

  seenNewsIds.add(item.id);
  if (seenNewsIds.size > 1500) {
    const firstKey = seenNewsIds.keys().next().value;
    seenNewsIds.delete(firstKey);
  }

  recentNews.unshift(item);
  recentNews.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  if (recentNews.length > 300) recentNews.pop();

  if (broadcastItem) {
    broadcast({ type: 'news', item });
  }
  return true;
}

function getFilteredLivePrices() {
  const desired = new Set(getDesiredSymbols());
  const out = {};
  for (const sym of desired) {
    if (livePrices[sym] !== undefined) out[sym] = livePrices[sym];
  }
  return out;
}

/**
 * Compute per-symbol { last, chg, totVol } across ALL prints in recentPrints for today
 * so the left Watchlist dock populates every symbol even when init prints are capped.
 */
function getSymbolStats() {
  const desired = new Set(getDesiredSymbols());
  const symContracts = {};
  const symPrintVol = {};
  const symEarliest = {};
  const symLatest = {};

  // recentPrints is sorted newest -> oldest; iterate oldest -> newest
  for (let i = recentPrints.length - 1; i >= 0; i--) {
    const p = recentPrints[i];
    if (!p || !p.symbol || !desired.has(p.symbol)) continue;
    const s = p.symbol;

    if (p.optionChain) {
      if (!symContracts[s]) symContracts[s] = {};
      const dv = Number(p.dailyVol || 0);
      const sz = Number(p.size || 0);
      if (dv > 0) {
        if (dv > (symContracts[s][p.optionChain] || 0)) {
          symContracts[s][p.optionChain] = dv;
        }
      } else {
        symContracts[s][p.optionChain] = (symContracts[s][p.optionChain] || 0) + sz;
      }
    }
    symPrintVol[s] = (symPrintVol[s] || 0) + (Number(p.size) || 0);

    if (p.spot !== null && p.spot !== undefined) {
      const spotNum = Number(p.spot);
      if (Number.isFinite(spotNum)) {
        if (symEarliest[s] === undefined) symEarliest[s] = spotNum;
        symLatest[s] = spotNum;
      }
    }
  }

  const out = {};
  for (const s of desired) {
    let totVol = 0;
    if (symContracts[s]) {
      for (const c in symContracts[s]) totVol += symContracts[s][c];
    }
    if (!totVol && symPrintVol[s]) totVol = symPrintVol[s];

    let last = null;
    if (livePrices[s] !== undefined) {
      last = typeof livePrices[s] === 'object' ? Number(livePrices[s].price) : Number(livePrices[s]);
    } else if (symLatest[s] !== undefined) {
      last = symLatest[s];
    }

    let chg = null;
    if (livePrices[s] && typeof livePrices[s] === 'object' && livePrices[s].change !== undefined) {
      chg = Number(livePrices[s].change);
    } else if (last !== null && symEarliest[s] !== undefined) {
      chg = Number((last - symEarliest[s]).toFixed(2));
    }

    if (last !== null || chg !== null || totVol > 0) {
      out[s] = { last, chg, totVol };
    }
  }
  return out;
}

/**
 * Build the init payload for a browser: strictly prints for the user's active sheet
 * (meeting threshold first, then dimmed) capped at 2,000 prints.
 */
function getInitPrints() {
  const activeSymbols = new Set(getDesiredSymbols());
  const out = [];
  const seenIds = new Set();

  // 1. In active sheet and passes volume threshold
  for (const p of recentPrints) {
    if (activeSymbols.has(p.symbol) && passesThreshold(p)) {
      out.push(p);
      seenIds.add(p.id);
      if (out.length >= 400) break;
    }
  }

  // 2. In active sheet below volume threshold (for dimmed toggle)
  for (const p of recentPrints) {
    if (activeSymbols.has(p.symbol) && !seenIds.has(p.id)) {
      out.push(p);
      seenIds.add(p.id);
      if (out.length >= 600) break;
    }
  }

  out.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  return out;
}

const WS_INIT_CAP = 300;
function getWsInitPrints() {
  const out = [];
  const activeSymbols = new Set(getDesiredSymbols());

  for (const p of recentPrints) {
    if (activeSymbols.has(p.symbol) && passesThreshold(p)) {
      out.push(p);
      if (out.length >= WS_INIT_CAP) return out;
    }
  }

  if (out.length < WS_INIT_CAP) {
    for (const p of recentPrints) {
      if (activeSymbols.has(p.symbol) && !out.some(x => x.id === p.id)) {
        out.push(p);
        if (out.length >= WS_INIT_CAP) return out;
      }
    }
  }

  return out;
}

// Wire Unusual Whales live client
if (process.env.UW_API_KEY) {
  uwClient.setApiKey(process.env.UW_API_KEY);
}

function getDesiredSymbols() {
  if (config.scope === 'symbol') {
    return config.focusedSymbol ? [config.focusedSymbol] : [];
  }
  return (config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol);
}

function syncUwConfig() {
  refreshRelevantSymbolSet();
  if (config.feedPaused) {
    uwClient.pause();
    clearTimeout(simTimer);
    return;
  }
  if (uwClient.paused) {
    uwClient.resume();
  }
  uwClient.configure({
    mode: config.mode,
    wsChannelMode: config.wsChannelMode,
    scope: config.scope,
    symbols: getDesiredSymbols(),
    restPollIntervalMs: config.restPollIntervalMs
  });
  if (config.mode === 'sim') {
    runSimLoop();
  }
}

/**
 * Backfill recent option trades (default: last `backfillLookbackMinutes`, current ET day only)
 * for active symbols. `lookbackMs` overrides the window (used for restart/reconnect gap fills).
 */
async function ensureDayBackfill({ symbols = null, force = false, lookbackMs = null } = {}) {
  if (config.feedPaused || config.mode === 'sim' || !uwClient.getStatus().hasApiKey) {
    return { fetched: 0, added: 0 };
  }

  const candidates = Array.isArray(symbols) && symbols.length > 0
    ? Array.from(new Set(symbols.map(sanitizeSymbol).filter(Boolean)))
    : getDesiredSymbols();

  const toFetch = candidates.filter(sym => {
    if (backfillInFlight.has(sym)) return false;
    if (force) return true;
    const neededThresh = getEffectiveRule(sym, config).threshold;
    if (!backfilledMinThresh.has(sym)) return true;
    return neededThresh < backfilledMinThresh.get(sym);
  });

  if (toFetch.length === 0) return { fetched: 0, added: 0 };
  for (const sym of toFetch) backfillInFlight.add(sym);

  try {
    const defaultLookbackMs = Math.max(1, Number(config.backfillLookbackMinutes) || 30) * 60000;
    const rows = await uwClient.backfill({
      symbols: toFetch,
      source: 'day-trades',
      getSymbolThreshold: (sym) => getEffectiveRule(sym, config).threshold,
      volumeBasis: config.volumeBasis,
      lookbackMs: Number.isFinite(lookbackMs) && lookbackMs > 0 ? lookbackMs : defaultLookbackMs
    });

    for (const sym of toFetch) {
      const thresh = getEffectiveRule(sym, config).threshold;
      const prev = backfilledMinThresh.get(sym);
      backfilledMinThresh.set(sym, prev !== undefined ? Math.min(prev, thresh) : thresh);
    }

    // Record newest -> oldest; recordPrint binary-inserts into exact timestamp descending order
    let added = 0;
    for (const p of rows) {
      if (recordPrint(p)) added++;
    }
    flushBatches();
    backfillAlerts().catch(() => {});
    return { fetched: rows.length, added };
  } catch (err) {
    console.error('Day backfill error:', err.message);
    return { fetched: 0, added: 0, error: err.message };
  } finally {
    for (const sym of toFetch) backfillInFlight.delete(sym);
  }
}

uwClient.on('print', (print) => {
  recordPrint(print);
});

uwClient.on('alert', (alert) => {
  recordAlert(alert);
});

uwClient.on('news', (item) => {
  recordNews(item);
});

uwClient.on('price', ({ symbol, price }) => {
  if (!isRelevantSymbol(symbol)) return;
  livePrices[symbol] = price;
  pendingPrices[symbol] = price;
  if (config.mode === 'sim') {
    simulator.livePrices[symbol] = price;
  }
});

uwClient.on('status', () => {
  broadcast({ type: 'status', status: getServerUwStatus() });
});

// After a live-feed dropout, fetch only the missed window (plus a small overlap) during market hours
uwClient.on('reconnected', ({ disconnectedAt }) => {
  if (!disconnectedAt || config.feedPaused) return;
  if (!isOptionsMarketOpen()) {
    console.log('Live feed reconnected outside market hours — skipping REST gap-fill');
    return;
  }
  const gapMs = Math.min(Date.now() - disconnectedAt + 10000, 30 * 60000);
  console.log(`Live feed reconnected — gap-filling ${Math.round(gapMs / 1000)}s of missed trades`);
  ensureDayBackfill({ force: true, lookbackMs: gapMs }).catch(() => {});
});

// Simulator loop (only active when config.mode === 'sim')
let simTimer = null;
function runSimLoop() {
  clearTimeout(simTimer);
  if (config.feedPaused) return;
  simTimer = setTimeout(() => {
    if (config.mode === 'sim' && !config.feedPaused) {
      if (Math.random() < 0.15) {
        const cluster = simulator.generateRepeatedHitsCluster(config);
        for (const p of cluster.prints) {
          recordPrint(p);
        }
        recordAlert(cluster.alert);
      } else {
        const p = simulator.generatePrint(config);
        recordPrint(p);
      }
    }
    if (!config.feedPaused) runSimLoop();
  }, 650 + Math.random() * 550);
}

function seedSimulatedPrintsForSymbols(symbols, countPerSym = 8) {
  if (config.mode !== 'sim' || !Array.isArray(symbols) || symbols.length === 0) return;
  const now = Date.now();
  let step = 0;
  for (const sym of symbols) {
    const clean = sanitizeSymbol(sym);
    if (!clean) continue;
    const existingCnt = recentPrints.filter(x => x.symbol === clean).length;
    const needed = Math.max(0, countPerSym - existingCnt);
    for (let i = needed; i >= 1; i--) {
      step++;
      const p = simulator.generatePrint(config, { symbol: clean });
      p.source = 'uw:option_trades';
      p.timestamp = now - step * 45000;
      p.timeStr = formatTimeMs(p.timestamp);
      p.dateStr = formatDateIso(p.timestamp);
      recordPrint(p);
    }
  }
}

// Seed initial simulated ticks across the day only when starting in sim mode
if (config.mode === 'sim') {
  const now = Date.now();
  const activeToday = formatDateIso(now);
  for (let i = 60; i >= 1; i--) {
    const p = simulator.generatePrint(config);
    const ts = now - i * 180000 - Math.floor(Math.random() * 30000);
    if (formatDateIso(ts) !== activeToday) continue;
    p.timestamp = ts;
    p.timeStr = formatTimeMs(ts);
    p.dateStr = formatDateIso(ts);
    insertPrintSorted(p);
    seenServerIds.add(p.id);
    livePrices[p.symbol] = p.spot;
  }
  pendingPrintBatch = [];
}

// HTTP Helpers
function sendJson(res, statusCode, data, req = null) {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  const acceptGzip = req && String(req.headers['accept-encoding'] || '').includes('gzip');
  if (acceptGzip && body.length > 2048) {
    const compressed = zlib.gzipSync(body);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Content-Length': String(compressed.length),
      'Cache-Control': 'no-store'
    });
    res.end(compressed);
  } else {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(body.length),
      'Cache-Control': 'no-store'
    });
    res.end(body);
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on('data', (c) => {
      bytes += c.length;
      if (bytes > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

// HTTP Server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/api/state' && req.method === 'GET') {
      return sendJson(res, 200, {
        config,
        status: getServerUwStatus(),
        prices: getFilteredLivePrices(),
        symbolStats: getSymbolStats(),
        prints: getInitPrints(),
        alerts: getFilteredAlerts()
      }, req);
    }

    if (pathname.startsWith('/api/quote/') && req.method === 'GET') {
      const rawSym = decodeURIComponent(pathname.slice('/api/quote/'.length));
      const sym = sanitizeSymbol(rawSym);
      if (!sym) {
        return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      }
      const forceRefresh = url.searchParams.get('refresh') === '1';
      try {
        const snapshot = (uwClient.getStatus().hasApiKey && config.mode !== 'sim')
          ? await uwClient.getStockSnapshot(sym, { forceRefresh })
          : simulator.getStockSnapshot(sym);
        if (snapshot && Number.isFinite(snapshot.last)) {
          livePrices[sym] = snapshot.last;
          simulator.setLivePrices(livePrices);
        }
        return sendJson(res, 200, { ok: true, quote: snapshot }, req);
      } catch (err) {
        return sendJson(res, 404, { error: err.message || `Quote not found for ${sym}` });
      }
    }

    if (pathname.startsWith('/api/fundamentals/') && req.method === 'GET') {
      const rawSym = decodeURIComponent(pathname.slice('/api/fundamentals/'.length));
      const sym = sanitizeSymbol(rawSym);
      if (!sym) {
        return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      }
      const forceRefresh = url.searchParams.get('refresh') === '1';
      try {
        const useLive = uwClient.getStatus().hasApiKey && config.mode !== 'sim';
        const data = useLive
          ? await uwClient.getFundamentals(sym, { forceRefresh })
          : simulator.getFundamentals(sym);
        return sendJson(res, 200, { ok: true, ...data }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || `Failed to load fundamentals for ${sym}` });
      }
    }

    if (pathname.startsWith('/api/options/expiries/') && req.method === 'GET') {
      const rawSym = decodeURIComponent(pathname.slice('/api/options/expiries/'.length));
      const sym = sanitizeSymbol(rawSym);
      if (!sym) {
        return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      }
      const forceRefresh = url.searchParams.get('refresh') === '1';
      try {
        const useLive = uwClient.getStatus().hasApiKey && config.mode !== 'sim';
        const data = useLive
          ? await uwClient.getOptionExpiries(sym, { forceRefresh })
          : simulator.getOptionExpiries(sym);
        return sendJson(res, 200, {
          ok: true,
          ...data,
          spot: Number.isFinite(livePrices[sym]) ? livePrices[sym] : null
        }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || `Failed to load expirations for ${sym}` });
      }
    }

    if (pathname.startsWith('/api/options/chain/') && req.method === 'GET') {
      const rawSym = decodeURIComponent(pathname.slice('/api/options/chain/'.length));
      const sym = sanitizeSymbol(rawSym);
      const expiry = String(url.searchParams.get('expiry') || '').trim();
      if (!sym || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
        return sendJson(res, 400, { error: 'Valid symbol and expiry (YYYY-MM-DD) are required' });
      }
      const forceRefresh = url.searchParams.get('refresh') === '1';
      try {
        const useLive = uwClient.getStatus().hasApiKey && config.mode !== 'sim';
        const data = useLive
          ? await uwClient.getOptionChainExpiry(sym, expiry, { forceRefresh })
          : simulator.getOptionChainExpiry(sym, expiry);
        return sendJson(res, 200, {
          ok: true,
          ...data,
          spot: Number.isFinite(livePrices[sym]) ? livePrices[sym] : null
        }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || `Failed to load chain for ${sym} ${expiry}` });
      }
    }

    if (pathname.startsWith('/api/options/contract-flow/') && req.method === 'GET') {
      const rawOpt = decodeURIComponent(pathname.slice('/api/options/contract-flow/'.length));
      const optionSymbol = String(rawOpt || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!optionSymbol) {
        return sendJson(res, 400, { error: 'Valid option contract symbol is required' });
      }
      const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit')) || 250));
      const forceRefresh = url.searchParams.get('refresh') === '1';
      try {
        const useLive = uwClient.getStatus().hasApiKey && config.mode !== 'sim';
        const data = useLive
          ? await uwClient.getOptionContractFlow(optionSymbol, { limit, forceRefresh })
          : simulator.getOptionContractFlow(optionSymbol, { limit });
        return sendJson(res, 200, { ok: true, ...data }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || `Failed to load trades for ${optionSymbol}` });
      }
    }

    if (pathname.startsWith('/api/time-and-sales/') && req.method === 'GET') {
      const rawSym = decodeURIComponent(pathname.slice('/api/time-and-sales/'.length));
      const sym = sanitizeSymbol(rawSym);
      if (!sym) {
        return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      }
      const optionSymbol = String(url.searchParams.get('optionSymbol') || '').trim();
      const date = String(url.searchParams.get('date') || '').trim();
      const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit')) || 500));
      const forceRefresh = url.searchParams.get('refresh') === '1';
      try {
        const useLive = uwClient.getStatus().hasApiKey && config.mode !== 'sim';
        const data = useLive
          ? await uwClient.getTimeAndSales(sym, { optionSymbol, date, limit, forceRefresh })
          : simulator.getTimeAndSales(sym, { optionSymbol, date, limit });
        return sendJson(res, 200, { ok: true, ...data }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || `Failed to load Time & Sales for ${sym}` });
      }
    }

    if (pathname === '/api/news' && req.method === 'GET') {
      const rawScope = String(url.searchParams.get('scope') || 'portfolio').toLowerCase();
      const scope = ['symbol', 'portfolio', 'all'].includes(rawScope) ? rawScope : 'portfolio';
      const ticker = sanitizeSymbol(url.searchParams.get('symbol') || url.searchParams.get('ticker') || '');
      const searchTerm = String(url.searchParams.get('search_term') || '').trim();
      const sources = String(url.searchParams.get('sources') || '').trim();
      const majorOnly = url.searchParams.get('major_only') === '1' || url.searchParams.get('major_only') === 'true';
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 100));
      const pageParam = url.searchParams.get('page');
      const page = pageParam !== null ? Number(pageParam) : null;
      const forceRefresh = url.searchParams.get('refresh') === '1';

      if (scope === 'symbol' && !ticker) {
        return sendJson(res, 400, { error: 'Symbol is required when scope=symbol' });
      }

      const portfolioTickers = (config.portfolio || [])
        .filter(p => p.enabled !== false)
        .map(p => p.symbol);

      try {
        const useLive = uwClient.getStatus().hasApiKey && config.mode !== 'sim';
        const data = useLive
          ? await uwClient.getNewsHeadlines({
              scope,
              ticker,
              tickers: portfolioTickers,
              searchTerm,
              sources,
              majorOnly,
              limit,
              page,
              forceRefresh
            })
          : simulator.getNewsHeadlines({
              scope,
              ticker,
              tickers: portfolioTickers,
              searchTerm,
              majorOnly,
              limit
            });

        // Merge any live WebSocket headlines already buffered in recentNews that match the filter
        const mergedMap = new Map();
        for (const item of (data.items || [])) {
          mergedMap.set(item.id, item);
        }
        const portSet = new Set(portfolioTickers);
        const qLower = searchTerm.toLowerCase();
        for (const liveItem of recentNews) {
          if (mergedMap.has(liveItem.id)) continue;
          if (majorOnly && !liveItem.isMajor) continue;
          if (scope === 'symbol' && !liveItem.tickers.includes(ticker)) continue;
          if (scope === 'portfolio' && !liveItem.tickers.some(t => portSet.has(t))) continue;
          if (qLower && !liveItem.headline.toLowerCase().includes(qLower) && !liveItem.source.toLowerCase().includes(qLower)) continue;
          mergedMap.set(liveItem.id, liveItem);
        }

        const items = Array.from(mergedMap.values())
          .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
          .slice(0, limit);

        return sendJson(res, 200, {
          ok: true,
          scope,
          symbol: ticker || null,
          items,
          fetchedAt: data.fetchedAt || Date.now(),
          source: data.source || 'uw'
        }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || 'Failed to load news headlines' });
      }
    }

    if (pathname.startsWith('/api/vol-chart/') && req.method === 'GET') {
      const rawSym = decodeURIComponent(pathname.slice('/api/vol-chart/'.length));
      const sym = sanitizeSymbol(rawSym);
      if (!sym) {
        return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      }
      const range = url.searchParams.get('range') || '2Y';
      const termsParam = url.searchParams.get('terms') || 'iv30,iv60,iv360,hv60,hv360';
      const terms = termsParam.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      const forceRefresh = url.searchParams.get('refresh') === '1';
      try {
        const useLive = uwClient.getStatus().hasApiKey && config.mode !== 'sim';
        const data = useLive
          ? await uwClient.getVolHistory(sym, { range, terms, forceRefresh })
          : simulator.getVolHistory(sym, { range, terms });
        return sendJson(res, 200, { ok: true, ...data }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || `Failed to load vol chart for ${sym}` });
      }
    }

    if (pathname === '/api/scanner/stocks' && req.method === 'GET') {
      const forceRefresh = url.searchParams.get('refresh') === '1';
      try {
        const useLive = uwClient.getStatus().hasApiKey && config.mode !== 'sim';
        const data = useLive
          ? await uwClient.getStockScreener({ forceRefresh })
          : simulator.getStockScreener();
        return sendJson(res, 200, { ok: true, ...data }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || 'Failed to load stock screener' });
      }
    }

    if (pathname === '/api/poll' && req.method === 'GET') {
      if (config.feedPaused) {
        return sendJson(res, 200, {
          status: getServerUwStatus(),
          prices: {},
          prints: [],
          alerts: []
        }, req);
      }
      const since = Number(url.searchParams.get('since')) || 0;
      const prints = [];
      for (const p of recentPrints) {
        if (p.timestamp <= since) break; // recentPrints is sorted newest -> oldest
        if (isRelevantSymbol(p.symbol) || p.source === 'test-print') {
          prints.push(p);
          if (prints.length >= 100) break;
        }
      }
      return sendJson(res, 200, {
        status: getServerUwStatus(),
        prices: getFilteredLivePrices(),
        prints,
        alerts: getFilteredAlerts()
      }, req);
    }

    if (pathname === '/api/feed/pause' && req.method === 'POST') {
      config.feedPaused = true;
      saveConfig(config);
      syncUwConfig();
      const status = getServerUwStatus();
      broadcast({ type: 'feed_paused', paused: true, status });
      return sendJson(res, 200, { ok: true, paused: true, status }, req);
    }

    if (pathname === '/api/feed/resume' && req.method === 'POST') {
      config.feedPaused = false;
      saveConfig(config);
      syncUwConfig();
      const status = getServerUwStatus();
      broadcast({ type: 'feed_paused', paused: false, status });
      return sendJson(res, 200, { ok: true, paused: false, status }, req);
    }

    if (pathname === '/api/feed/toggle' && req.method === 'POST') {
      config.feedPaused = !config.feedPaused;
      saveConfig(config);
      syncUwConfig();
      const status = getServerUwStatus();
      broadcast({ type: 'feed_paused', paused: config.feedPaused, status });
      return sendJson(res, 200, { ok: true, paused: config.feedPaused, status }, req);
    }

    if (pathname === '/api/config' && req.method === 'PUT') {
      const body = await readJsonBody(req);
      const next = { ...config };
      const prevWatchlistId = config.activeWatchlistId;
      const prevFocused = config.focusedSymbol;
      const prevScope = config.scope;
      const prevSymbols = (config.portfolio || []).map(p => p.symbol).join(',');

      if (body.defaultVolume !== undefined) {
        next.defaultVolume = Math.max(0, Math.floor(Number(body.defaultVolume) || 0));
      }
      if (body.volumeBasis && ['size', 'volume'].includes(body.volumeBasis)) {
        next.volumeBasis = body.volumeBasis;
      }
      if (body.scope && ['watchlist', 'symbol', 'portfolio'].includes(body.scope)) {
        next.scope = body.scope === 'symbol' ? 'symbol' : 'watchlist';
      }
      if (body.focusedSymbol !== undefined) {
        next.focusedSymbol = sanitizeSymbol(body.focusedSymbol);
      }
      if (body.wsChannelMode && ['option_trades', 'flow-alerts', 'both'].includes(body.wsChannelMode)) {
        next.wsChannelMode = body.wsChannelMode;
      }
      if (body.mode && ['ws', 'rest', 'sim'].includes(body.mode)) {
        next.mode = body.mode;
      }
      if (body.feedPaused !== undefined) {
        next.feedPaused = Boolean(body.feedPaused);
      }
      if (body.restPollIntervalMs !== undefined) {
        next.restPollIntervalMs = Math.min(60000, Math.max(2000, Math.round(Number(body.restPollIntervalMs) || 5000)));
      }

      if (Array.isArray(body.watchlists)) {
        const wlState = normalizeWatchlistsState({
          watchlists: body.watchlists,
          activeWatchlistId: body.activeWatchlistId ?? next.activeWatchlistId,
          fallbackPortfolio: next.portfolio
        });
        next.watchlists = wlState.watchlists;
        next.activeWatchlistId = wlState.activeWatchlistId;
        next.portfolio = wlState.portfolio;
      } else if (body.activeWatchlistId !== undefined) {
        const wlState = normalizeWatchlistsState({
          watchlists: next.watchlists,
          activeWatchlistId: body.activeWatchlistId,
          fallbackPortfolio: next.portfolio
        });
        next.watchlists = wlState.watchlists;
        next.activeWatchlistId = wlState.activeWatchlistId;
        next.portfolio = wlState.portfolio;
      } else if (Array.isArray(body.portfolio)) {
        const cleanPort = sanitizePortfolio(body.portfolio);
        next.portfolio = cleanPort;
        next.watchlists = (next.watchlists || []).map(w =>
          w.id === next.activeWatchlistId ? { ...w, symbols: cleanPort } : w
        );
      }

      if (Array.isArray(body.customScans)) {
        next.customScans = sanitizeCustomScans(body.customScans);
      }

      config = next;
      saveConfig(config);
      syncUwConfig();

      if (config.mode === 'sim') {
        if (config.scope === 'symbol' && config.focusedSymbol && config.focusedSymbol !== prevFocused) {
          seedSimulatedPrintsForSymbols([config.focusedSymbol], 8);
          flushBatches();
        } else if (config.activeWatchlistId !== prevWatchlistId) {
          const activeSyms = config.portfolio.filter(p => p.enabled !== false).map(p => p.symbol);
          seedSimulatedPrintsForSymbols(activeSyms.slice(0, 8), 5);
          flushBatches();
        }
      } else {
        const currentSymbols = (config.portfolio || []).map(p => p.symbol).join(',');
        const symbolsChanged = config.activeWatchlistId !== prevWatchlistId ||
          config.focusedSymbol !== prevFocused ||
          config.scope !== prevScope ||
          currentSymbols !== prevSymbols;
        ensureDayBackfill({ force: symbolsChanged }).catch(() => {});
      }

      broadcast({ type: 'config', config, status: getServerUwStatus() });
      return sendJson(res, 200, { config, status: getServerUwStatus() });
    }

    if (pathname === '/api/credentials' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const key = String(body.apiKey || '').trim();
      uwClient.setApiKey(key);

      if (body.persistEnv && key) {
        persistApiKeyToEnv(key);
      }

      if (body.connectMode && ['ws', 'rest'].includes(body.connectMode) && key) {
        config = { ...config, mode: body.connectMode };
        saveConfig(config);
        syncUwConfig();
      } else if (key && config.mode === 'sim') {
        config = { ...config, mode: 'ws' };
        saveConfig(config);
        syncUwConfig();
      } else {
        uwClient.reconnectNow();
      }

      ensureDayBackfill({ force: true }).catch(() => {});
      broadcast({ type: 'config', config, status: uwClient.getStatus() });
      return sendJson(res, 200, { ok: true, config, status: uwClient.getStatus() });
    }

    if (pathname === '/api/reconnect' && req.method === 'POST') {
      uwClient.reconnectNow();
      ensureDayBackfill().catch(() => {});
      return sendJson(res, 200, { ok: true, status: uwClient.getStatus() });
    }

    if (pathname === '/api/backfill' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const activeSymbols = config.portfolio.filter(p => p.enabled !== false).map(p => p.symbol);
      const defaultTargets = (config.scope === 'symbol' && config.focusedSymbol)
        ? [config.focusedSymbol]
        : activeSymbols;
      const targetSymbols = Array.isArray(body.symbols) && body.symbols.length > 0
        ? body.symbols.map(sanitizeSymbol).filter(Boolean)
        : defaultTargets;
      const rawMins = Number(body.lookbackMinutes);
      const lookbackMs = Number.isFinite(rawMins) && rawMins > 0
        ? Math.min(480, Math.max(1, rawMins)) * 60000
        : null;

      const { fetched, added, error } = await ensureDayBackfill({
        symbols: targetSymbols,
        force: true,
        lookbackMs
      });
      if (error) {
        return sendJson(res, 400, { error });
      }
      return sendJson(res, 200, { ok: true, fetched, added, status: uwClient.getStatus() });
    }

    if (pathname === '/api/test-print' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const p = simulator.generatePrint(config, {
        symbol: body.symbol,
        type: body.type,
        size: body.size,
        exec: body.exec
      });
      recordPrint(p);
      flushBatches();
      return sendJson(res, 200, { ok: true, print: p });
    }

    if (pathname === '/api/test-cluster' && req.method === 'POST') {
      const cluster = simulator.generateRepeatedHitsCluster(config);
      for (const p of cluster.prints) {
        recordPrint(p);
      }
      recordAlert(cluster.alert);
      flushBatches();
      return sendJson(res, 200, { ok: true, cluster });
    }

    if (pathname === '/api/clear' && req.method === 'POST') {
      const activeSession = getActiveSessionDate(Date.now());
      recentPrints.length = 0;
      pendingPrintBatch.length = 0;
      seenServerIds.clear();
      uwClient.seenIds.clear();
      backfilledMinThresh.clear();
      if (isDbEnabled()) {
        clearDbSessionPrints(activeSession).catch(() => {});
      }
      try {
        if (printsStream) { printsStream.end(); printsStream = null; printsStreamDate = ''; }
        const sessionFile = printsFileFor(activeSession);
        if (fs.existsSync(sessionFile)) fs.truncateSync(sessionFile, 0);
      } catch { /* ignore */ }
      broadcast({ type: 'clear' });
      return sendJson(res, 200, { ok: true });
    }

    // Static files
    const reqPath = pathname === '/' ? '/index.html' : pathname;
    const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const filePath = path.join(PUBLIC_DIR, safePath);
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }

    const ext = path.extname(filePath);
    const stat = fs.statSync(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': String(stat.size),
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    sendJson(res, 400, { error: err.message || 'Request failed' });
  }
});

// Browser WebSocket Fan-Out Server
const wss = new WebSocketServer({ server, path: '/stream' });

function broadcast(payload) {
  if (!wss || wss.clients.size === 0) return;
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      if (client.bufferedAmount > 256 * 1024) {
        try { client.terminate(); } catch {}
        continue;
      }
      client.send(msg);
    }
  }
}

function flushBatches() {
  if (pendingPrintBatch.length > 0) {
    const batch = pendingPrintBatch;
    pendingPrintBatch = [];
    broadcast({ type: 'prints', prints: batch });
  }
  if (Object.keys(pendingPrices).length > 0) {
    const prices = pendingPrices;
    pendingPrices = {};
    broadcast({ type: 'prices', prices });
  }
}

setInterval(flushBatches, 20);

// Periodic status heartbeat (updates msgs/sec in UI)
setInterval(() => {
  if (wss.clients.size > 0) {
    broadcast({ type: 'status', status: uwClient.getStatus() });
  }
}, 2000);

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({
    type: 'init',
    config,
    status: uwClient.getStatus(),
    prices: getFilteredLivePrices(),
    symbolStats: getSymbolStats(),
    prints: getWsInitPrints(),
    alerts: getFilteredAlerts(),
    news: recentNews.slice(0, 80)
  }));
});

let currentSessionDate = getActiveSessionDate(Date.now());
function checkSessionRollover() {
  const nextSession = getActiveSessionDate(Date.now());
  if (nextSession === currentSessionDate) return;
  console.log(`Trading session rolled over (${currentSessionDate} -> ${nextSession} at 09:25 ET) — clearing previous session tape & alerts`);
  currentSessionDate = nextSession;
  backfilledSessionDate = nextSession;
  recentPrints.length = 0;
  recentAlerts.length = 0;
  seenServerIds.clear();
  seenAlertIds.clear();
  alertTradeIds.clear();
  backfilledMinThresh.clear();
  pendingPrintBatch = [];
  pendingPrices = {};
  if (printsStream) { try { printsStream.end(); } catch {} printsStream = null; printsStreamDate = ''; }
  if (alertsStream) { try { alertsStream.end(); } catch {} alertsStream = null; alertsStreamDate = ''; }
  cleanupOldPrintFiles(nextSession);
  cleanupOldAlertFiles(nextSession);
  if (isDbEnabled()) {
    cleanupDbSessions(nextSession).catch(() => {});
  }
  broadcast({ type: 'clear' });
}
setInterval(checkSessionRollover, 30000);

async function restoreFromPostgres() {
  await cleanupDbSessions(currentSessionDate);
  const alerts = await loadDbAlerts(currentSessionDate, 500);
  let loadedAlerts = 0;
  for (const a of alerts) {
    if (!a || !a.id || seenAlertIds.has(a.id)) continue;
    seenAlertIds.add(a.id);
    uwClient.rememberId(a.id);
    recentAlerts.push(a);
    if (Array.isArray(a.tradeIds)) {
      const rhInfo = {
        alertId: a.id,
        symbol: a.symbol,
        ruleName: a.ruleName,
        rhType: a.rhType,
        totalPremium: a.premium,
        tradeCount: a.tradeCount,
        timestamp: a.timestamp
      };
      for (const tid of a.tradeIds) {
        alertTradeIds.set(tid, rhInfo);
      }
    }
    loadedAlerts++;
  }
  recentAlerts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  const prints = await loadDbPrints(currentSessionDate, MAX_BUFFER);
  let loadedPrints = 0;
  const priceTs = {};
  for (const p of prints) {
    if (!p || !p.id || seenServerIds.has(p.id)) continue;
    seenServerIds.add(p.id);
    uwClient.rememberId(p.id);
    if (!p.rh && alertTradeIds.has(p.id)) p.rh = alertTradeIds.get(p.id);
    recentPrints.push(p);
    if (p.spot !== null && p.spot !== undefined && p.timestamp >= (priceTs[p.symbol] || 0)) {
      livePrices[p.symbol] = p.spot;
      priceTs[p.symbol] = p.timestamp;
    }
    loadedPrints++;
  }
  recentPrints.sort((a, b) => b.timestamp - a.timestamp);
  backfilledSessionDate = currentSessionDate;
  enforceBufferCap();
  return { loadedAlerts, loadedPrints };
}

async function bootstrap() {
  await initDb();
  if (isDbEnabled()) {
    const dbCfg = await loadDbConfig();
    if (dbCfg) {
      config = normalizeConfigObject(dbCfg);
      refreshRelevantSymbolSet();
    } else {
      await saveDbConfig(config);
    }
  }

  syncUwConfig();
  if (config.mode !== 'sim') {
    let loadedAlerts = 0;
    let loaded = 0;
    if (isDbEnabled()) {
      const restored = await restoreFromPostgres();
      loadedAlerts = restored.loadedAlerts;
      loaded = restored.loadedPrints;
    } else {
      loadedAlerts = loadPersistedAlerts();
      loaded = loadPersistedPrints();
    }

    if (loadedAlerts > 0) {
      console.log(`Restored ${loadedAlerts.toLocaleString()} Repeated Hits alerts from session ${currentSessionDate}`);
    }
    const marketOpen = isOptionsMarketOpen();
    if (loaded > 0 && recentPrints.length > 0) {
      const gapMs = Date.now() - recentPrints[0].timestamp + 10000;
      if (marketOpen && gapMs >= 120000) {
        const cappedMs = Math.min(gapMs, (Number(config.backfillLookbackMinutes) || 30) * 60000);
        console.log(`Restored ${loaded.toLocaleString()} prints from session ${currentSessionDate}; gap-filling ${Math.round(cappedMs / 1000)}s`);
        ensureDayBackfill({ lookbackMs: cappedMs, force: true }).catch(() => {});
      } else {
        console.log(`Restored ${loaded.toLocaleString()} prints from session ${currentSessionDate} (${marketOpen ? 'live gap <2m' : 'outside market hours'} — skipping REST backfill)`);
      }
    } else if (marketOpen) {
      ensureDayBackfill({ force: true }).catch(() => {});
      backfillAlerts().catch(() => {});
    } else {
      console.log(`Outside market hours (${currentSessionDate}) with no cached prints — skipping automatic REST backfill`);
    }
  }
  runSimLoop();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Options Ticker listening on http://localhost:${PORT}`);
    console.log(`Feed mode: ${config.mode} | API Key configured: ${Boolean(process.env.UW_API_KEY)} | Storage: ${isDbEnabled() ? 'PostgreSQL' : 'Local disk'}`);
  });
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await closeDb();
    process.exit(0);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
