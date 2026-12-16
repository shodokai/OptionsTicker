import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { UnusualWhalesClient } from './lib/uwClient.js';
import { FlowSimulator } from './lib/simulator.js';
import {
  MAX_USERS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  sanitizeUsername,
  sanitizeEmail,
  deriveUsernameFromEmail,
  generateVerificationCode,
  sendAuthEmail,
  hashPassword,
  verifyPassword,
  generateSessionToken,
  parseCookies,
  buildSessionCookie,
  clearSessionCookie
} from './lib/auth.js';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const webpush = require('web-push');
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
  getUsersCount,
  listUsers,
  findUserByUsername,
  findUserByEmail,
  findUserById,
  createUser,
  setUserVerifyCode,
  markUserEmailVerified,
  setUserResetCode,
  updateUserPassword,
  updateUserEmail,
  createUserSession,
  findUserBySessionToken,
  deleteUserSession,
  loadOrCreateAppSetting,
  savePushSubscription,
  deletePushSubscription,
  listPushSubscriptions,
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
  isEquityExtendedHours,
  isRegularEquityMarketOpen,
  sanitizeMoveAlertsConfig,
  getEtClockParts,
  isUsMarketTradingDay
} from './lib/normalizer.js';
import {
  fetchDailyTreasuryCurve,
  projectDividendSchedule,
  computeUnderlyingValPrice
} from './lib/pricing.js';
import { TheoSurfaceManager } from './lib/skewModel.js';
import { OpportunityBook } from './lib/opportunityScanner.js';
import { TickRecorder } from './lib/tickRecorder.js';

const theoEngine = new TheoSurfaceManager();
const opportunityBook = new OpportunityBook();
const tickRecorder = new TickRecorder({ enabled: process.env.RECORD_TICKS === 'true' });
const pendingTheoDirty = new Set(); // symbols with updated skew surfaces awaiting throttled WS push

const oppScannerState = {
  running: false,
  autoLoop: false,
  userPaused: false,
  maxExpiries: 2,
  symbols: [],
  excludedSymbols: new Set(),
  currentIndex: 0,
  currentSymbol: null,
  scannedCount: 0,
  totalSymbols: 0,
  lastCycleAt: 0,
  startedAt: 0,
  runToken: 0,
  autoStartTimer: null,
  lastError: null
};

let lastClientActivityAt = Date.now();
function hasActiveClient(nowMs = Date.now()) {
  if (typeof wss !== 'undefined' && wss && wss.clients && wss.clients.size > 0) return true;
  return (nowMs - lastClientActivityAt) < 5 * 60 * 1000;
}

function countHydratedTheoSymbols(symbols = null) {
  const list = Array.isArray(symbols) && symbols.length > 0 ? symbols : oppScannerState.symbols;
  if (!Array.isArray(list) || list.length === 0) return 0;
  let n = 0;
  for (const sym of list) {
    if (theoEngine.listExpiries(sym).length > 0) n += 1;
  }
  return n;
}

function getOppScannerPublicState() {
  return {
    running: oppScannerState.running,
    autoLoop: oppScannerState.autoLoop,
    userPaused: oppScannerState.userPaused,
    maxExpiries: oppScannerState.maxExpiries,
    currentSymbol: oppScannerState.currentSymbol,
    scannedCount: oppScannerState.scannedCount,
    totalSymbols: oppScannerState.totalSymbols,
    hydratedCount: countHydratedTheoSymbols(),
    excludedSymbols: Array.from(oppScannerState.excludedSymbols).sort(),
    lastCycleAt: oppScannerState.lastCycleAt || null,
    lastError: oppScannerState.lastError || null
  };
}

function markTheoDirty(symbol) {
  const sym = sanitizeSymbol(symbol);
  if (sym && theoEngine.listExpiries(sym).length > 0) {
    pendingTheoDirty.add(sym);
  }
}

async function refreshDailyRateCurve() {
  try {
    const curve = await fetchDailyTreasuryCurve();
    if (curve && Array.isArray(curve.points) && curve.points.length >= 3) {
      theoEngine.setRateCurve(curve);
    }
  } catch { /* keep default or cached curve */ }
}

function seedDividendsFromRecords(symbol, records = []) {
  const sym = sanitizeSymbol(symbol);
  if (!sym || !Array.isArray(records) || records.length === 0) return false;
  const existing = theoEngine.getDividends(sym);
  // Avoid overwriting explicit manual user overrides
  if (existing.some(d => d.manual)) return false;
  const projected = projectDividendSchedule(records);
  if (projected.length > 0) {
    theoEngine.setDividends(sym, projected);
    return true;
  }
  return false;
}

function seedDividendsFromSnapshot(symbol, snapshot) {
  if (!symbol || !snapshot) return false;
  if (Array.isArray(snapshot.dividends) && snapshot.dividends.length > 0) {
    return seedDividendsFromRecords(symbol, snapshot.dividends);
  }
  if (snapshot.dividendDate && Number.isFinite(Number(snapshot.dividendAmount)) && Number(snapshot.dividendAmount) > 0) {
    return seedDividendsFromRecords(symbol, [
      { exDate: snapshot.dividendDate, amount: Number(snapshot.dividendAmount) }
    ]);
  }
  return false;
}

async function ensureDividendsHydrated(symbol, { useLive = true, priority = 'low' } = {}) {
  const sym = sanitizeSymbol(symbol);
  if (!sym) return;
  const existing = theoEngine.getDividends(sym);
  if (existing.some(d => d.manual)) return;

  const cachedSnap = uwClient.snapshotCache?.get(sym)?.data || null;
  if (cachedSnap && seedDividendsFromSnapshot(sym, cachedSnap)) return;

  if (!useLive) return;
  try {
    const res = await uwClient.getCompanyDividends(sym, { priority });
    if (Array.isArray(res?.dividends) && res.dividends.length > 0) {
      seedDividendsFromRecords(sym, res.dividends);
    }
  } catch { /* non-fatal: keep pricing without dividends */ }
}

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
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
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
  customScans: [],
  moveAlerts: sanitizeMoveAlertsConfig(null)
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
    customScans: sanitizeCustomScans(raw.customScans),
    moveAlerts: sanitizeMoveAlertsConfig(raw.moveAlerts)
  };
}

function loadConfig(userId = 'default') {
  try {
    const file = userId === 'default'
      ? PORTFOLIO_FILE
      : path.join(DATA_DIR, 'users', String(userId), 'portfolio.json');
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return normalizeConfigObject(raw);
  } catch {
    return null;
  }
}

const uwClient = new UnusualWhalesClient();
const simulator = new FlowSimulator();

// Global shared feed settings (one UW WebSocket/REST connection shared across all 4 users)
const globalFeed = {
  mode: process.env.DEFAULT_FEED_MODE || (process.env.UW_API_KEY ? 'ws' : 'sim'),
  wsChannelMode: 'both',
  feedPaused: false,
  restPollIntervalMs: 5000
};

function getServerUwStatus() {
  const st = uwClient.getStatus();
  const storage = isDbEnabled() ? 'postgres' : 'disk';
  if (globalFeed.feedPaused) {
    return { ...st, status: 'paused', feedPaused: true, msgsPerSec: 0, storage };
  }
  return { ...st, feedPaused: false, storage };
}

function getUserDataDir(userId) {
  return userId === 'default' ? DATA_DIR : path.join(DATA_DIR, 'users', String(userId));
}

function saveConfig(cfg, userId = 'default') {
  try {
    const dir = getUserDataDir(userId);
    const file = userId === 'default' ? PORTFOLIO_FILE : path.join(dir, 'portfolio.json');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (err) {
    console.error(`Failed to save portfolio.json for ${userId}:`, err.message);
  }
  if (isDbEnabled()) {
    saveDbConfig(cfg, userId).catch(() => {});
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

// Per-user runtime state map: userId -> UserState
const userStates = new Map();
const recentNews = []; // Shared live news headlines (newest -> oldest, capped at 300)
const seenNewsIds = new Set();

function createEmptyUserState(userId, cfg) {
  const st = {
    userId: String(userId),
    config: cfg,
    relevantSymbolSet: new Set(),
    watchlistSymbolSet: new Set(),
    recentPrints: [],
    recentAlerts: [],
    alertTradeIds: new Map(),
    seenServerIds: new Set(),
    seenAlertIds: new Set(),
    livePrices: {},
    prevCloses: {},
    backfilledSessionDate: '',
    backfilledMinThresh: new Map(),
    backfillInFlight: new Set(),
    quoteHydrateInFlight: new Set(),
    priceWindows: new Map(),
    activeMoveAlerts: new Map(),
    pendingPrintBatch: [],
    pendingPrices: {},
    pendingPrevCloses: {},
    printsStream: null,
    printsStreamDate: '',
    alertsStream: null,
    alertsStreamDate: ''
  };
  refreshRelevantSymbolSet(st);
  return st;
}

function refreshRelevantSymbolSet(st) {
  if (!st) return;
  const wlSyms = (st.config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol);
  if (st.config.focusedSymbol) wlSyms.push(st.config.focusedSymbol);
  st.watchlistSymbolSet = new Set(wlSyms.filter(Boolean));
  if (st.config.scope === 'symbol') {
    st.relevantSymbolSet = new Set(st.config.focusedSymbol ? [st.config.focusedSymbol] : []);
  } else {
    st.relevantSymbolSet = new Set((st.config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol));
  }
}

function getWatchlistSymbols(st) {
  if (!st) return [];
  return Array.from(st.watchlistSymbolSet || []);
}

function getOppScopeSymbols(st) {
  if (!st) return [];
  return Array.from(st.relevantSymbolSet || []);
}

function isWatchlistSymbol(st, sym) {
  return Boolean(st && sym) && (st.watchlistSymbolSet ? st.watchlistSymbolSet.has(sym) : st.relevantSymbolSet.has(sym));
}

function isRelevantSymbol(st, sym) {
  return Boolean(st && sym) && st.relevantSymbolSet.has(sym);
}

function insertPrintSorted(st, print) {
  const arr = st.recentPrints;
  if (arr.length === 0 || print.timestamp >= arr[0].timestamp) {
    arr.unshift(print);
    return;
  }
  if (print.timestamp <= arr[arr.length - 1].timestamp) {
    arr.push(print);
    return;
  }
  let lo = 0;
  let hi = arr.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid].timestamp >= print.timestamp) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  arr.splice(lo, 0, print);
}

function passesThreshold(st, p) {
  const metric = st.config.volumeBasis === 'volume' ? Number(p.dailyVol || 0) : Number(p.size || 0);
  return metric >= getEffectiveRule(p.symbol, st.config).threshold;
}

function removePrintsWhere(st, predicate) {
  let w = 0;
  const arr = st.recentPrints;
  for (let r = 0; r < arr.length; r++) {
    const p = arr[r];
    if (predicate(p)) {
      st.seenServerIds.delete(p.id);
    } else {
      arr[w++] = p;
    }
  }
  arr.length = w;
}

function enforceBufferCap(st) {
  if (st.recentPrints.length <= MAX_BUFFER) return;
  removePrintsWhere(st, p => !passesThreshold(st, p));
  const target = Math.floor(MAX_BUFFER * 0.95);
  while (st.recentPrints.length > target) {
    const removed = st.recentPrints.pop();
    st.seenServerIds.delete(removed.id);
  }
}

function printsFileFor(st, dateStr) {
  return path.join(getUserDataDir(st.userId), `prints-${dateStr}.ndjson`);
}

function cleanupOldPrintFiles(st, todayStr) {
  try {
    const dir = getUserDataDir(st.userId);
    for (const name of fs.readdirSync(dir)) {
      const m = PRINTS_FILE_RE.exec(name);
      if (m && m[1] < todayStr) fs.unlinkSync(path.join(dir, name));
    }
  } catch { /* ignore */ }
}

function pruneToActiveTradingDay(st) {
  if (st.recentPrints.length === 0) return;
  const activeDay = st.recentPrints[0].dateStr;
  if (!activeDay) return;

  if (st.backfilledSessionDate && activeDay > st.backfilledSessionDate) {
    st.backfilledMinThresh.clear();
    cleanupOldPrintFiles(st, activeDay);
  }
  st.backfilledSessionDate = activeDay;

  while (st.recentPrints.length > 0) {
    const tail = st.recentPrints[st.recentPrints.length - 1];
    if (tail.dateStr && tail.dateStr < activeDay) {
      const removed = st.recentPrints.pop();
      st.seenServerIds.delete(removed.id);
    } else {
      break;
    }
  }
  enforceBufferCap(st);
}

function persistPrint(st, print) {
  const sessionDate = print?.dateStr || currentSessionDate;
  if (!sessionDate) return;
  if (isDbEnabled()) {
    queueDbPrint(print, sessionDate, st.userId);
    return;
  }
  try {
    if (!st.printsStream || st.printsStreamDate !== sessionDate) {
      if (st.printsStream) st.printsStream.end();
      const dir = getUserDataDir(st.userId);
      fs.mkdirSync(dir, { recursive: true });
      st.printsStream = fs.createWriteStream(printsFileFor(st, sessionDate), { flags: 'a' });
      st.printsStream.on('error', (err) => console.error('Print persistence error:', err.message));
      st.printsStreamDate = sessionDate;
    }
    st.printsStream.write(JSON.stringify(print) + '\n');
  } catch (err) {
    console.error('Print persistence error:', err.message);
  }
}

function loadPersistedPrints(st) {
  const sessionDate = getActiveSessionDate(Date.now());
  cleanupOldPrintFiles(st, sessionDate);
  const file = printsFileFor(st, sessionDate);
  if (!fs.existsSync(file)) return 0;
  let loaded = 0;
  const priceTs = {};
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (const line of lines) {
      if (!line) continue;
      let p;
      try { p = JSON.parse(line); } catch { continue; }
      if (!p || !p.id || p.dateStr !== sessionDate || st.seenServerIds.has(p.id)) continue;
      st.seenServerIds.add(p.id);
      uwClient.rememberId(p.id);
      if (!p.rh && st.alertTradeIds.has(p.id)) p.rh = st.alertTradeIds.get(p.id);
      st.recentPrints.push(p);
      if (p.spot !== null && p.spot !== undefined && p.timestamp >= (priceTs[p.symbol] || 0)) {
        st.livePrices[p.symbol] = p.spot;
        priceTs[p.symbol] = p.timestamp;
      }
      loaded++;
    }
    st.recentPrints.sort((a, b) => b.timestamp - a.timestamp);
    st.backfilledSessionDate = sessionDate;
    enforceBufferCap(st);
  } catch (err) {
    console.error(`Failed to load persisted prints for ${st.userId}:`, err.message);
  }
  return loaded;
}

function recordPrint(st, print, { persist = true } = {}) {
  if (!st || !print || !print.id) return false;
  if (globalFeed.feedPaused && print.source !== 'test-print') {
    return false;
  }
  if (st.seenServerIds.has(print.id)) return false;

  if (!isRelevantSymbol(st, print.symbol) && print.source !== 'test-print') {
    return false;
  }

  const activeSession = getActiveSessionDate(Date.now());
  if (print.dateStr && print.dateStr !== activeSession) {
    return false;
  }

  if (st.recentPrints.length > 0 && st.recentPrints[0].dateStr && print.dateStr && print.dateStr < st.recentPrints[0].dateStr) {
    return false;
  }

  st.seenServerIds.add(print.id);
  uwClient.rememberId(print.id);

  let storedPrint = print;
  if (st.alertTradeIds.has(print.id)) {
    storedPrint = { ...print, rh: st.alertTradeIds.get(print.id) };
  }

  if (storedPrint.spot !== null && storedPrint.spot !== undefined) {
    if (st.livePrices[storedPrint.symbol] === undefined || st.recentPrints.length === 0 || storedPrint.timestamp >= (st.recentPrints[0]?.timestamp || 0) - 60000) {
      st.livePrices[storedPrint.symbol] = storedPrint.spot;
      if (isRelevantSymbol(st, storedPrint.symbol)) {
        st.pendingPrices[storedPrint.symbol] = storedPrint.spot;
      }
    }
  }

  insertPrintSorted(st, storedPrint);
  pruneToActiveTradingDay(st);

  if (persist && globalFeed.mode !== 'sim' && storedPrint.source !== 'test-print') {
    persistPrint(st, storedPrint);
  }

  if (isRelevantSymbol(st, storedPrint.symbol) || storedPrint.source === 'test-print') {
    st.pendingPrintBatch.push(storedPrint);
    if (st.pendingPrintBatch.length >= 50) flushBatches();
  }
  return true;
}

const ALERTS_FILE_RE = /^alerts-(\d{4}-\d{2}-\d{2})\.ndjson$/;

function alertsFileFor(st, dateStr) {
  return path.join(getUserDataDir(st.userId), `alerts-${dateStr}.ndjson`);
}

function cleanupOldAlertFiles(st, todayStr) {
  try {
    const dir = getUserDataDir(st.userId);
    for (const name of fs.readdirSync(dir)) {
      const m = ALERTS_FILE_RE.exec(name);
      if (m && m[1] < todayStr) fs.unlinkSync(path.join(dir, name));
    }
  } catch { /* ignore */ }
}

function persistAlert(st, alert) {
  const dateStr = alert.dateStr || getActiveSessionDate(alert.timestamp || Date.now());
  if (isDbEnabled()) {
    queueDbAlert(alert, dateStr, st.userId);
    return;
  }
  try {
    if (!st.alertsStream || st.alertsStreamDate !== dateStr) {
      if (st.alertsStream) st.alertsStream.end();
      const dir = getUserDataDir(st.userId);
      fs.mkdirSync(dir, { recursive: true });
      st.alertsStream = fs.createWriteStream(alertsFileFor(st, dateStr), { flags: 'a' });
      st.alertsStream.on('error', (err) => console.error('Alert persistence error:', err.message));
      st.alertsStreamDate = dateStr;
    }
    st.alertsStream.write(JSON.stringify(alert) + '\n');
  } catch (err) {
    console.error('Alert persistence error:', err.message);
  }
}

function loadPersistedAlerts(st) {
  const sessionDate = getActiveSessionDate(Date.now());
  cleanupOldAlertFiles(st, sessionDate);
  const file = alertsFileFor(st, sessionDate);
  if (!fs.existsSync(file)) return 0;
  let loaded = 0;
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (const line of lines) {
      if (!line) continue;
      let a;
      try { a = JSON.parse(line); } catch { continue; }
      if (!a || !a.id || st.seenAlertIds.has(a.id)) continue;
      if (a.dateStr && a.dateStr !== sessionDate) continue;
      st.seenAlertIds.add(a.id);
      uwClient.rememberId(a.id);
      st.recentAlerts.push(a);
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
        for (const tid of a.tradeIds) st.alertTradeIds.set(tid, rhInfo);
      }
      loaded++;
    }
    st.recentAlerts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (st.recentAlerts.length > 500) st.recentAlerts.length = 500;
  } catch (err) {
    console.error(`Failed to load persisted alerts for ${st.userId}:`, err.message);
  }
  return loaded;
}

function recordAlert(st, alert, { broadcastAlert = true, persist = true } = {}) {
  if (!st || !alert || !alert.symbol) return false;
  if (!isRelevantSymbol(st, alert.symbol)) return false;
  const aid = alert.id || `rh:${alert.symbol}:${alert.optionChain}:${alert.timestamp}`;
  if (st.seenAlertIds.has(aid)) return false;
  st.seenAlertIds.add(aid);
  uwClient.rememberId(aid);
  if (st.seenAlertIds.size > 5000) {
    const firstKey = st.seenAlertIds.keys().next().value;
    st.seenAlertIds.delete(firstKey);
  }

  st.recentAlerts.unshift(alert);
  st.recentAlerts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  if (st.recentAlerts.length > 500) st.recentAlerts.pop();

  if (persist && globalFeed.mode !== 'sim') {
    persistAlert(st, alert);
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
      st.alertTradeIds.set(tid, rhInfo);
      if (st.alertTradeIds.size > 20000) {
        const firstKey = st.alertTradeIds.keys().next().value;
        st.alertTradeIds.delete(firstKey);
      }
      const existing = st.recentPrints.find(p => p.id === tid);
      if (existing) {
        existing.rh = rhInfo;
      }
    }
  }

  if (broadcastAlert) {
    broadcastToUser(st.userId, {
      type: 'alert',
      alert,
      matchedTradeIds: alert.tradeIds || []
    });
  }
  return true;
}

async function backfillAlerts(st) {
  if (!st || globalFeed.feedPaused || globalFeed.mode === 'sim' || !uwClient.getStatus().hasApiKey) {
    return 0;
  }
  try {
    const alerts = await uwClient.getFlowAlerts({
      symbols: getDesiredSymbols(st),
      limit: 200
    });
    let added = 0;
    for (const a of alerts) {
      if (recordAlert(st, a, { broadcastAlert: true, persist: true })) added++;
    }
    return added;
  } catch (err) {
    console.error('Flow alerts backfill error:', err.message);
    return 0;
  }
}

function getFilteredAlerts(st) {
  const desired = new Set(getDesiredSymbols(st));
  return st.recentAlerts.filter(a => desired.has(a.symbol)).slice(0, 150);
}

function recordNews(item, { broadcastItem = true } = {}) {
  if (!item || !item.id || !item.headline) return false;
  if (globalFeed.feedPaused) return false;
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

function getFilteredLivePrices(st) {
  const desired = new Set(getWatchlistSymbols(st));
  const out = {};
  for (const sym of desired) {
    if (st.livePrices[sym] !== undefined) out[sym] = st.livePrices[sym];
  }
  return out;
}

function getFilteredPrevCloses(st) {
  const desired = new Set(getWatchlistSymbols(st));
  const out = {};
  for (const sym of desired) {
    if (st.prevCloses[sym] !== undefined) out[sym] = st.prevCloses[sym];
  }
  return out;
}

function getSymbolStats(st) {
  const desired = new Set(getWatchlistSymbols(st));
  const symContracts = {};
  const symPrintVol = {};
  const symEarliest = {};
  const symLatest = {};

  for (let i = st.recentPrints.length - 1; i >= 0; i--) {
    const p = st.recentPrints[i];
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
    if (st.livePrices[s] !== undefined) {
      last = typeof st.livePrices[s] === 'object' ? Number(st.livePrices[s].price) : Number(st.livePrices[s]);
    } else if (symLatest[s] !== undefined) {
      last = symLatest[s];
    }

    let chg = null;
    if (last !== null && st.prevCloses[s] !== undefined && Number.isFinite(st.prevCloses[s])) {
      chg = Number((last - st.prevCloses[s]).toFixed(2));
    } else if (st.livePrices[s] && typeof st.livePrices[s] === 'object' && st.livePrices[s].change !== undefined) {
      chg = Number(st.livePrices[s].change);
    } else if (last !== null && symEarliest[s] !== undefined) {
      chg = Number((last - symEarliest[s]).toFixed(2));
    }

    let chgPct = null;
    if (chg !== null) {
      const prev = Number(st.prevCloses[s]);
      const base = (Number.isFinite(prev) && prev > 0) ? prev : (last !== null ? last - chg : null);
      if (base !== null && Number.isFinite(base) && base > 0) {
        chgPct = Number(((chg / base) * 100).toFixed(2));
      }
    }

    if (last !== null || chg !== null || totVol > 0) {
      out[s] = { last, chg, chgPct, totVol };
    }
  }
  return out;
}

function getInitPrints(st) {
  const activeSymbols = new Set(getDesiredSymbols(st));
  const out = [];
  const seenIds = new Set();

  for (const p of st.recentPrints) {
    if (activeSymbols.has(p.symbol) && passesThreshold(st, p)) {
      out.push(p);
      seenIds.add(p.id);
      if (out.length >= 400) break;
    }
  }

  for (const p of st.recentPrints) {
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
function getWsInitPrints(st) {
  const out = [];
  const activeSymbols = new Set(getDesiredSymbols(st));

  for (const p of st.recentPrints) {
    if (activeSymbols.has(p.symbol) && passesThreshold(st, p)) {
      out.push(p);
      if (out.length >= WS_INIT_CAP) return out;
    }
  }

  if (out.length < WS_INIT_CAP) {
    for (const p of st.recentPrints) {
      if (activeSymbols.has(p.symbol) && !out.some(x => x.id === p.id)) {
        out.push(p);
        if (out.length >= WS_INIT_CAP) return out;
      }
    }
  }

  return out;
}

if (process.env.UW_API_KEY) {
  uwClient.setApiKey(process.env.UW_API_KEY);
}

function getDesiredSymbols(st) {
  if (!st) return [];
  if (st.config.scope === 'symbol') {
    return st.config.focusedSymbol ? [st.config.focusedSymbol] : [];
  }
  return (st.config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol);
}

function getAllDesiredSymbols() {
  const union = new Set();
  for (const st of userStates.values()) {
    for (const sym of getDesiredSymbols(st)) {
      union.add(sym);
    }
  }
  return Array.from(union);
}

function syncUwConfig() {
  for (const st of userStates.values()) {
    refreshRelevantSymbolSet(st);
  }
  if (globalFeed.feedPaused) {
    uwClient.pause();
    clearTimeout(simTimer);
    return;
  }
  if (uwClient.paused) {
    uwClient.resume();
  }
  uwClient.configure({
    mode: globalFeed.mode,
    wsChannelMode: globalFeed.wsChannelMode,
    scope: 'watchlist',
    symbols: getAllDesiredSymbols(),
    restPollIntervalMs: globalFeed.restPollIntervalMs
  });
  if (globalFeed.mode === 'sim') {
    runSimLoop();
  }
}

async function ensureDayBackfill(st, { symbols = null, force = false, lookbackMs = null } = {}) {
  if (!st || globalFeed.feedPaused || globalFeed.mode === 'sim' || !uwClient.getStatus().hasApiKey) {
    return { fetched: 0, added: 0 };
  }

  const candidates = Array.isArray(symbols) && symbols.length > 0
    ? Array.from(new Set(symbols.map(sanitizeSymbol).filter(Boolean)))
    : getDesiredSymbols(st);

  const toFetch = candidates.filter(sym => {
    if (st.backfillInFlight.has(sym)) return false;
    if (force) return true;
    const neededThresh = getEffectiveRule(sym, st.config).threshold;
    if (!st.backfilledMinThresh.has(sym)) return true;
    return neededThresh < st.backfilledMinThresh.get(sym);
  });

  if (toFetch.length === 0) return { fetched: 0, added: 0 };
  for (const sym of toFetch) st.backfillInFlight.add(sym);

  try {
    const defaultLookbackMs = Math.max(1, Number(st.config.backfillLookbackMinutes) || 30) * 60000;
    const rows = await uwClient.backfill({
      symbols: toFetch,
      source: 'day-trades',
      getSymbolThreshold: (sym) => getEffectiveRule(sym, st.config).threshold,
      volumeBasis: st.config.volumeBasis,
      lookbackMs: Number.isFinite(lookbackMs) && lookbackMs > 0 ? lookbackMs : defaultLookbackMs
    });

    for (const sym of toFetch) {
      const thresh = getEffectiveRule(sym, st.config).threshold;
      const prev = st.backfilledMinThresh.get(sym);
      st.backfilledMinThresh.set(sym, prev !== undefined ? Math.min(prev, thresh) : thresh);
    }

    let added = 0;
    for (const p of rows) {
      if (recordPrint(st, p)) added++;
    }
    flushBatches();
    backfillAlerts(st).catch(() => {});
    return { fetched: rows.length, added };
  } catch (err) {
    console.error('Day backfill error:', err.message);
    return { fetched: 0, added: 0, error: err.message };
  } finally {
    for (const sym of toFetch) st.backfillInFlight.delete(sym);
  }
}

async function hydrateWatchlistQuotes(st, { symbols = null, force = false } = {}) {
  if (!st || globalFeed.feedPaused || globalFeed.mode === 'sim' || !uwClient.getStatus().hasApiKey) {
    return { updated: 0 };
  }

  const candidates = Array.isArray(symbols) && symbols.length > 0
    ? Array.from(new Set(symbols.map(sanitizeSymbol).filter(Boolean)))
    : getWatchlistSymbols(st);

  const toFetch = candidates.filter(sym => {
    if (st.quoteHydrateInFlight.has(sym)) return false;
    if (force) return true;
    const hasPrice = Number.isFinite(Number(st.livePrices[sym]));
    const hasPrev = Number.isFinite(Number(st.prevCloses[sym]));
    return !hasPrice || !hasPrev;
  });

  if (toFetch.length === 0) return { updated: 0 };
  for (const sym of toFetch) st.quoteHydrateInFlight.add(sym);

  let updated = 0;
  try {
    for (const sym of toFetch) {
      try {
        const q = await uwClient.getQuickLastQuote(sym, { forceRefresh: force });
        if (!q) continue;
        let changed = false;
        if (Number.isFinite(q.last)) {
          st.livePrices[sym] = q.last;
          st.pendingPrices[sym] = q.last;
          changed = true;
        }
        if (Number.isFinite(q.prevClose)) {
          st.prevCloses[sym] = q.prevClose;
          st.pendingPrevCloses[sym] = q.prevClose;
          changed = true;
        }
        if (changed) {
          updated++;
          if (updated % 4 === 0) flushBatches();
        }
      } catch {
        // Ignore per-symbol quote hydration errors
      }
    }
    flushBatches();
    return { updated };
  } finally {
    for (const sym of toFetch) st.quoteHydrateInFlight.delete(sym);
  }
}

const MOVE_ALERT_TTL_MS = 5 * 60 * 1000;

let vapidKeysCache = null;
async function ensureVapidKeys() {
  if (vapidKeysCache) return vapidKeysCache;
  const envPub = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:alerts@optionsticker.app').trim();
  if (envPub && envPriv) {
    vapidKeysCache = { publicKey: envPub, privateKey: envPriv, subject };
  } else {
    vapidKeysCache = await loadOrCreateAppSetting('vapid_keys', () => {
      const gen = webpush.generateVAPIDKeys();
      return { publicKey: gen.publicKey, privateKey: gen.privateKey, subject };
    });
  }
  webpush.setVapidDetails(vapidKeysCache.subject || subject, vapidKeysCache.publicKey, vapidKeysCache.privateKey);
  return vapidKeysCache;
}

function shouldSendPushForAlert(cfg, now = Date.now()) {
  const sched = cfg?.pushSchedule || 'extended';
  if (sched === 'off') return false;
  if (sched === 'all') return isRegularEquityMarketOpen(now) || isEquityExtendedHours(now);
  return isEquityExtendedHours(now);
}

async function sendMoveAlertPush(userId, alertObj) {
  try {
    await ensureVapidKeys();
    const subs = await listPushSubscriptions(userId);
    if (!subs || subs.length === 0) return { sent: 0, failed: 0 };

    const isUp = alertObj.direction !== 'down';
    const sign = isUp ? '+' : '-';
    const dirArrow = isUp ? '▲' : '▼';
    const title = `${alertObj.isTest ? '[TEST] ' : ''}${dirArrow} ${alertObj.symbol} ${sign}${Number(alertObj.pctMove).toFixed(2)}% (${sign}$${Number(alertObj.dollarMove).toFixed(2)})`;
    const body = `${alertObj.alertName || '10m Fast Mover'} • $${Number(alertObj.basePrice).toFixed(2)} → $${Number(alertObj.price).toFixed(2)} (${alertObj.windowMinutes || 10}m)`;
    const payload = JSON.stringify({
      title,
      body,
      symbol: alertObj.symbol,
      url: `/?sym=${encodeURIComponent(alertObj.symbol)}`,
      tag: `move-alert-${alertObj.symbol}`
    });

    let sent = 0;
    let failed = 0;
    await Promise.all(subs.map(async (sub) => {
      try {
        await webpush.sendNotification(sub, payload);
        sent++;
      } catch (err) {
        failed++;
        if (err && (err.statusCode === 404 || err.statusCode === 410)) {
          await deletePushSubscription(userId, sub.endpoint);
        }
      }
    }));
    return { sent, failed };
  } catch {
    return { sent: 0, failed: 0 };
  }
}

function evaluateMoveAlert(st, symbol, price, now = Date.now(), vol = null) {
  if (!st || !symbol || !Number.isFinite(price) || price <= 0) return null;
  if (!isRegularEquityMarketOpen(now) && !isEquityExtendedHours(now)) return null;

  const cfg = st.config?.moveAlerts;
  if (!cfg) return null;
  const rule = (cfg.items || []).find(i => i.id === 'fast-mover-10m');
  if (!rule) return null;

  const ovr = cfg.overrides?.[symbol] || null;
  const symEnabled = (ovr && typeof ovr.enabled === 'boolean')
    ? ovr.enabled
    : (cfg.enabled === true && rule.enabled !== false);
  if (!symEnabled) return null;
  const pctThreshold = (ovr && Number.isFinite(ovr.pctThreshold) && ovr.pctThreshold > 0) ? ovr.pctThreshold : rule.pctThreshold;
  const dollarThreshold = (ovr && Number.isFinite(ovr.dollarThreshold) && ovr.dollarThreshold >= 0) ? ovr.dollarThreshold : rule.dollarThreshold;
  const minVolume = (ovr && Number.isFinite(ovr.minVolume) && ovr.minVolume >= 0)
    ? ovr.minVolume
    : (Number.isFinite(rule.minVolume) ? rule.minVolume : 5000);

  const windowMs = (Number(rule.windowMinutes) || 10) * 60000;
  const cutoff = now - windowMs;
  const cleanVol = (vol !== null && vol !== undefined && Number.isFinite(Number(vol)) && Number(vol) >= 0) ? Number(vol) : null;

  let samples = st.priceWindows.get(symbol);
  if (!samples) {
    samples = [];
    st.priceWindows.set(symbol, samples);
  }
  samples.push({ ts: now, price, vol: cleanVol });
  while (samples.length > 0 && samples[0].ts < cutoff) {
    samples.shift();
  }

  if (samples.length < 2 || st.activeMoveAlerts.has(symbol)) return null;

  if (minVolume > 0 && cleanVol !== null) {
    let firstVol = null;
    for (const s of samples) {
      if (s.vol !== null && Number.isFinite(s.vol)) {
        firstVol = s.vol;
        break;
      }
    }
    const windowVol = (firstVol !== null && cleanVol >= firstVol) ? (cleanVol - firstVol) : cleanVol;
    if (windowVol < minVolume) return null;
  }

  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (const s of samples) {
    if (s.price < minPrice) minPrice = s.price;
    if (s.price > maxPrice) maxPrice = s.price;
  }

  const upDollar = price - minPrice;
  const upPct = minPrice > 0 ? (upDollar / minPrice) * 100 : 0;
  const downDollar = maxPrice - price;
  const downPct = maxPrice > 0 ? (downDollar / maxPrice) * 100 : 0;

  const upHit = upDollar >= dollarThreshold && upPct >= pctThreshold;
  const downHit = downDollar >= dollarThreshold && downPct >= pctThreshold;
  if (!upHit && !downHit) return null;

  const isUp = upHit && (!downHit || upPct >= downPct);
  const basePrice = isUp ? minPrice : maxPrice;
  const dollarMove = Number((isUp ? upDollar : downDollar).toFixed(2));
  const pctMove = Number((isUp ? upPct : downPct).toFixed(2));

  const alertObj = {
    id: `${rule.id}:${symbol}:${now}`,
    alertId: rule.id,
    alertName: rule.name || '10m Fast Mover',
    symbol,
    direction: isUp ? 'up' : 'down',
    price: Number(price.toFixed(2)),
    basePrice: Number(basePrice.toFixed(2)),
    dollarMove,
    pctMove,
    windowMinutes: rule.windowMinutes || 10,
    triggeredAt: now,
    isTest: false
  };

  st.activeMoveAlerts.set(symbol, alertObj);
  broadcastToUser(st.userId, { type: 'move-alert', alert: alertObj });
  if (shouldSendPushForAlert(cfg, now)) {
    sendMoveAlertPush(st.userId, alertObj).catch(() => {});
  }
  return alertObj;
}

function ackMoveAlerts(st, { symbol = null, all = false, reason = 'ack' } = {}) {
  if (!st) return [];
  const now = Date.now();
  const targets = all
    ? Array.from(st.activeMoveAlerts.keys())
    : (symbol ? [sanitizeSymbol(symbol)].filter(s => s && st.activeMoveAlerts.has(s)) : []);

  if (targets.length === 0) return [];
  for (const sym of targets) {
    st.activeMoveAlerts.delete(sym);
    const curPrice = Number(st.livePrices[sym]);
    if (Number.isFinite(curPrice) && curPrice > 0) {
      st.priceWindows.set(sym, [{ ts: now, price: curPrice }]);
    } else {
      st.priceWindows.delete(sym);
    }
  }
  broadcastToUser(st.userId, { type: 'move-alert-ack', symbols: targets, reason });
  return targets;
}

function triggerTestMoveAlert(st, { symbol = null, direction = 'up' } = {}) {
  if (!st) return null;
  const fallbackSym = (st.config?.portfolio || []).find(p => p.enabled !== false)?.symbol || 'SPY';
  const sym = sanitizeSymbol(symbol) || fallbackSym;
  const cfg = st.config?.moveAlerts;
  const rule = (cfg?.items || []).find(i => i.id === 'fast-mover-10m') || {
    id: 'fast-mover-10m',
    name: '10m Fast Mover',
    pctThreshold: 3,
    dollarThreshold: 0.5,
    windowMinutes: 10
  };
  const ovr = cfg?.overrides?.[sym] || null;
  const pctThreshold = (ovr && Number.isFinite(ovr.pctThreshold) && ovr.pctThreshold > 0) ? ovr.pctThreshold : rule.pctThreshold;
  const dollarThreshold = (ovr && Number.isFinite(ovr.dollarThreshold) && ovr.dollarThreshold >= 0) ? ovr.dollarThreshold : rule.dollarThreshold;
  const now = Date.now();
  const isUp = direction !== 'down';
  const cur = Number(st.livePrices[sym]);
  const basePrice = Number.isFinite(cur) && cur > 0 ? cur : 100;
  const pctTarget = Math.max(pctThreshold * 1.25, 3.5);
  const dollarMove = Number(Math.max(dollarThreshold * 1.5, basePrice * (pctTarget / 100)).toFixed(2));
  const newPrice = Number(Math.max(0.01, isUp ? basePrice + dollarMove : basePrice - dollarMove).toFixed(2));
  const pctMove = Number(((dollarMove / basePrice) * 100).toFixed(2));

  const alertObj = {
    id: `${rule.id}:${sym}:${now}:test`,
    alertId: rule.id,
    alertName: rule.name || '10m Fast Mover',
    symbol: sym,
    direction: isUp ? 'up' : 'down',
    price: newPrice,
    basePrice: Number(basePrice.toFixed(2)),
    dollarMove,
    pctMove,
    windowMinutes: rule.windowMinutes || 10,
    triggeredAt: now,
    isTest: true
  };

  st.activeMoveAlerts.set(sym, alertObj);
  broadcastToUser(st.userId, { type: 'move-alert', alert: alertObj });
  return alertObj;
}

function expireMoveAlerts(now = Date.now()) {
  for (const st of userStates.values()) {
    if (st.activeMoveAlerts.size === 0) continue;
    const expired = [];
    for (const [sym, a] of st.activeMoveAlerts.entries()) {
      if (now - (a.triggeredAt || 0) >= MOVE_ALERT_TTL_MS) {
        expired.push(sym);
      }
    }
    if (expired.length > 0) {
      for (const sym of expired) {
        st.activeMoveAlerts.delete(sym);
        const curPrice = Number(st.livePrices[sym]);
        if (Number.isFinite(curPrice) && curPrice > 0) {
          st.priceWindows.set(sym, [{ ts: now, price: curPrice }]);
        } else {
          st.priceWindows.delete(sym);
        }
      }
      broadcastToUser(st.userId, { type: 'move-alert-ack', symbols: expired, reason: 'expired' });
    }
  }
}

function ingestPrintIntoTheoEngine(print) {
  if (!print || !print.symbol) return;
  const nowMs = Date.now();
  if (Number.isFinite(Number(print.spot)) && Number(print.spot) > 0) {
    if (theoEngine.onSpotTick(print.symbol, Number(print.spot), nowMs)) {
      markTheoDirty(print.symbol);
    }
  }
  // Module 5: Strictly separate Trade-Scoring & Auto-Fade Overlay (never mutates Base Surface)
  if (theoEngine.onOptionTrade(print, nowMs)) {
    markTheoDirty(print.symbol);
  }
  if (tickRecorder.enabled && print.expiry && print.strike && print.price) {
    tickRecorder.recordTrade(print.symbol, {
      expiry: print.expiry,
      strike: print.strike,
      isCall: String(print.type || print.optionType || 'C').toUpperCase().startsWith('C'),
      price: print.price,
      size: print.size || 1,
      bid: print.bid,
      ask: print.ask,
      conditionCode: print.tradeCode || print.condition || null,
      tags: print.tags || [],
      tsMs: nowMs
    });
  }
}

uwClient.on('print', (print) => {
  ingestPrintIntoTheoEngine(print);
  for (const st of userStates.values()) {
    if (isRelevantSymbol(st, print.symbol)) {
      recordPrint(st, print);
    }
  }
});

uwClient.on('alert', (alert) => {
  for (const st of userStates.values()) {
    if (isRelevantSymbol(st, alert.symbol)) {
      recordAlert(st, alert);
    }
  }
});

uwClient.on('news', (item) => {
  recordNews(item);
});

uwClient.on('price', ({ symbol, price, prevClose, vol }) => {
  const nowMs = Date.now();
  if (theoEngine.onSpotTick(symbol, price, nowMs)) {
    markTheoDirty(symbol);
  }
  if (tickRecorder.enabled && Number.isFinite(Number(price)) && Number(price) > 0) {
    tickRecorder.recordUnderlying(symbol, { last: Number(price), tsMs: nowMs });
  }
  for (const st of userStates.values()) {
    if (!isWatchlistSymbol(st, symbol)) continue;
    st.livePrices[symbol] = price;
    st.pendingPrices[symbol] = price;
    if (Number.isFinite(prevClose) && prevClose > 0) {
      st.prevCloses[symbol] = prevClose;
      st.pendingPrevCloses[symbol] = prevClose;
    }
    evaluateMoveAlert(st, symbol, price, Date.now(), vol);
  }
  if (globalFeed.mode === 'sim') {
    simulator.livePrices[symbol] = price;
  }
});

uwClient.on('status', () => {
  broadcast({ type: 'status', status: getServerUwStatus() });
});

uwClient.on('reconnected', ({ disconnectedAt }) => {
  if (!disconnectedAt || globalFeed.feedPaused) return;
  if (!isOptionsMarketOpen()) {
    console.log('Live feed reconnected outside market hours — skipping REST gap-fill');
    return;
  }
  const gapMs = Math.min(Date.now() - disconnectedAt + 10000, 30 * 60000);
  console.log(`Live feed reconnected — gap-filling ${Math.round(gapMs / 1000)}s of missed trades`);
  for (const st of userStates.values()) {
    ensureDayBackfill(st, { force: true, lookbackMs: gapMs }).catch(() => {});
  }
});

let simTimer = null;
function runSimLoop() {
  clearTimeout(simTimer);
  if (globalFeed.feedPaused) return;
  simTimer = setTimeout(() => {
    if (globalFeed.mode === 'sim' && !globalFeed.feedPaused) {
      for (const st of userStates.values()) {
        if (Math.random() < 0.15) {
          const cluster = simulator.generateRepeatedHitsCluster(st.config);
          for (const p of cluster.prints) {
            ingestPrintIntoTheoEngine(p);
            recordPrint(st, p);
          }
          recordAlert(st, cluster.alert);
        } else {
          const p = simulator.generatePrint(st.config);
          ingestPrintIntoTheoEngine(p);
          recordPrint(st, p);
        }
      }
    }
    if (!globalFeed.feedPaused) runSimLoop();
  }, 650 + Math.random() * 550);
}

function seedSimulatedPrintsForSymbols(st, symbols, countPerSym = 8) {
  if (globalFeed.mode !== 'sim' || !st || !Array.isArray(symbols) || symbols.length === 0) return;
  const now = Date.now();
  let step = 0;
  for (const sym of symbols) {
    const clean = sanitizeSymbol(sym);
    if (!clean) continue;
    const existingCnt = st.recentPrints.filter(x => x.symbol === clean).length;
    const needed = Math.max(0, countPerSym - existingCnt);
    for (let i = needed; i >= 1; i--) {
      step++;
      const p = simulator.generatePrint(st.config, { symbol: clean });
      p.source = 'uw:option_trades';
      p.timestamp = now - step * 45000;
      p.timeStr = formatTimeMs(p.timestamp);
      p.dateStr = formatDateIso(p.timestamp);
      recordPrint(st, p);
    }
  }
}

async function restoreUserSession(st) {
  let loadedAlerts = 0;
  let loaded = 0;
  if (isDbEnabled()) {
    const alerts = await loadDbAlerts(currentSessionDate, 500, st.userId);
    for (const a of alerts) {
      if (!a || !a.id || st.seenAlertIds.has(a.id)) continue;
      st.seenAlertIds.add(a.id);
      uwClient.rememberId(a.id);
      st.recentAlerts.push(a);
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
        for (const tid of a.tradeIds) st.alertTradeIds.set(tid, rhInfo);
      }
      loadedAlerts++;
    }
    st.recentAlerts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    const prints = await loadDbPrints(currentSessionDate, MAX_BUFFER, st.userId);
    const priceTs = {};
    for (const p of prints) {
      if (!p || !p.id || st.seenServerIds.has(p.id)) continue;
      st.seenServerIds.add(p.id);
      uwClient.rememberId(p.id);
      if (!p.rh && st.alertTradeIds.has(p.id)) p.rh = st.alertTradeIds.get(p.id);
      st.recentPrints.push(p);
      if (p.spot !== null && p.spot !== undefined && p.timestamp >= (priceTs[p.symbol] || 0)) {
        st.livePrices[p.symbol] = p.spot;
        priceTs[p.symbol] = p.timestamp;
      }
      loaded++;
    }
    st.recentPrints.sort((a, b) => b.timestamp - a.timestamp);
    st.backfilledSessionDate = currentSessionDate;
    enforceBufferCap(st);
  } else {
    loadedAlerts = loadPersistedAlerts(st);
    loaded = loadPersistedPrints(st);
  }
  return { loadedAlerts, loaded };
}

async function getOrCreateUserState(userId) {
  const uid = String(userId || 'default');
  if (userStates.has(uid)) return userStates.get(uid);

  let cfg = isDbEnabled() ? await loadDbConfig(uid) : null;
  if (!cfg) cfg = loadConfig(uid);

  if (!cfg && uid !== 'default' && userStates.size === 0) {
    // Inherit legacy 'default' watchlists/scans for the very first user
    const legacyDb = isDbEnabled() ? await loadDbConfig('default') : null;
    const legacyDisk = loadConfig('default');
    cfg = legacyDb || legacyDisk || null;
  }

  cfg = cfg ? normalizeConfigObject(cfg) : structuredClone(DEFAULT_CONFIG);
  cfg.mode = globalFeed.mode;
  cfg.wsChannelMode = globalFeed.wsChannelMode;
  cfg.feedPaused = globalFeed.feedPaused;

  const st = createEmptyUserState(uid, cfg);
  userStates.set(uid, st);
  saveConfig(st.config, uid);

  if (globalFeed.mode === 'sim') {
    const now = Date.now();
    const activeToday = formatDateIso(now);
    const wlSymbols = (st.config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol);
    let offsetIdx = 0;
    for (const sym of wlSymbols) {
      const snap = simulator.getStockSnapshot(sym);
      if (snap && Number.isFinite(snap.last)) {
        st.livePrices[sym] = snap.last;
        if (Number.isFinite(snap.prevClose)) st.prevCloses[sym] = snap.prevClose;
      }
      for (let k = 0; k < 2; k++) {
        offsetIdx++;
        const p = simulator.generatePrint(st.config, { symbol: sym });
        const ts = now - offsetIdx * 45000 - Math.floor(Math.random() * 15000);
        if (formatDateIso(ts) !== activeToday) continue;
        p.timestamp = ts;
        p.timeStr = formatTimeMs(ts);
        p.dateStr = formatDateIso(ts);
        insertPrintSorted(st, p);
        st.seenServerIds.add(p.id);
        st.livePrices[p.symbol] = p.spot;
      }
    }
  } else {
    await restoreUserSession(st);
  }

  syncUwConfig();
  return st;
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

function isSecureRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return proto === 'https' || Boolean(req.socket?.encrypted);
}

async function getRequestUser(req) {
  if (process.env.DISABLE_AUTH === 'true') {
    return { id: 'dev', username: 'dev', displayName: 'dev' };
  }
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  return findUserBySessionToken(token);
}

// HTTP Server
const server = http.createServer(async (req, res) => {
  lastClientActivityAt = Date.now();
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    // Public auth endpoints
    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const [user, usersCount] = await Promise.all([getRequestUser(req), getUsersCount()]);
      return sendJson(res, 200, {
        authenticated: Boolean(user),
        user,
        usersCount,
        maxUsers: MAX_USERS,
        canRegister: usersCount < MAX_USERS
      });
    }

    if (pathname === '/api/auth/register' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const email = sanitizeEmail(body.email);
      if (!email) {
        return sendJson(res, 400, { error: 'A valid email address is required.' });
      }
      let username = body.username ? sanitizeUsername(body.username) : '';
      if (body.username && !username) {
        return sendJson(res, 400, { error: 'Username must be 3–32 characters (letters, numbers, _, ., -).' });
      }
      if (!username) {
        const base = deriveUsernameFromEmail(email);
        username = base;
        if (await findUserByUsername(username)) {
          username = `${base.slice(0, 20)}_${crypto.randomBytes(2).toString('hex')}`;
        }
      }
      const password = String(body.password || '');
      if (password.length < 8) {
        return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
      }
      const passwordHash = hashPassword(password);
      const emailConfigured = Boolean(String(process.env.RESEND_API_KEY || '').trim());
      const verifyCode = emailConfigured ? generateVerificationCode() : null;
      const verifyExpires = emailConfigured ? Date.now() + 15 * 60 * 1000 : null;
      try {
        const user = await createUser({
          id: crypto.randomUUID(),
          username,
          email,
          displayName: String(body.displayName || body.username || email.split('@')[0] || username).trim(),
          passwordHash,
          emailVerified: !emailConfigured,
          verifyCode,
          verifyExpires,
          maxUsers: MAX_USERS
        });

        if (emailConfigured) {
          await sendAuthEmail({
            to: email,
            subject: 'Options Ticker — Verify your email',
            text: `Your Options Ticker verification code is: ${verifyCode} (expires in 15 minutes).`,
            html: `<p>Your Options Ticker verification code is:</p><h2 style="letter-spacing:4px;">${verifyCode}</h2><p>This code expires in 15 minutes.</p>`
          });
          return sendJson(res, 201, { ok: true, requiresVerification: true, email, user });
        }

        const token = generateSessionToken();
        await createUserSession({ token, userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS });
        res.setHeader('Set-Cookie', buildSessionCookie(token, { secure: isSecureRequest(req) }));
        return sendJson(res, 201, { ok: true, requiresVerification: false, user });
      } catch (err) {
        if (err.code === 'MAX_USERS_REACHED') return sendJson(res, 403, { error: err.message });
        if (err.code === 'USERNAME_TAKEN' || err.code === 'EMAIL_TAKEN') return sendJson(res, 409, { error: err.message });
        return sendJson(res, 400, { error: err.message || 'Registration failed.' });
      }
    }

    if (pathname === '/api/auth/verify-email' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const email = sanitizeEmail(body.email);
      const code = String(body.code || '').trim();
      if (!email || !code) {
        return sendJson(res, 400, { error: 'Email and verification code are required.' });
      }
      const found = await findUserByEmail(email);
      if (!found) {
        return sendJson(res, 404, { error: 'Account not found.' });
      }
      if (!found.emailVerified) {
        if (!found.verifyCode || found.verifyCode !== code || Number(found.verifyExpires || 0) < Date.now()) {
          return sendJson(res, 400, { error: 'Invalid or expired verification code.' });
        }
        await markUserEmailVerified(found.id);
      }
      const token = generateSessionToken();
      await createUserSession({ token, userId: found.id, expiresAt: Date.now() + SESSION_TTL_MS });
      res.setHeader('Set-Cookie', buildSessionCookie(token, { secure: isSecureRequest(req) }));
      return sendJson(res, 200, {
        ok: true,
        user: { id: found.id, username: found.username, email: found.email, displayName: found.displayName }
      });
    }

    if (pathname === '/api/auth/resend-code' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const email = sanitizeEmail(body.email);
      if (!email) return sendJson(res, 400, { error: 'Valid email is required.' });
      const found = await findUserByEmail(email);
      if (found && !found.emailVerified) {
        const code = generateVerificationCode();
        await setUserVerifyCode(found.id, code, Date.now() + 15 * 60 * 1000);
        await sendAuthEmail({
          to: found.email,
          subject: 'Options Ticker — Verify your email',
          text: `Your Options Ticker verification code is: ${code} (expires in 15 minutes).`,
          html: `<p>Your Options Ticker verification code is:</p><h2 style="letter-spacing:4px;">${code}</h2><p>This code expires in 15 minutes.</p>`
        });
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rawId = String(body.email ?? body.username ?? '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!rawId || !password) {
        return sendJson(res, 400, { error: 'Email and password are required.' });
      }
      const found = rawId.includes('@')
        ? await findUserByEmail(rawId)
        : await findUserByUsername(sanitizeUsername(rawId));
      if (!found || !verifyPassword(password, found.passwordHash)) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      const emailConfigured = Boolean(String(process.env.RESEND_API_KEY || '').trim());
      if (emailConfigured && found.email && !found.emailVerified) {
        return sendJson(res, 403, {
          error: 'Please verify your email address before signing in.',
          requiresVerification: true,
          email: found.email
        });
      }
      const token = generateSessionToken();
      await createUserSession({ token, userId: found.id, expiresAt: Date.now() + SESSION_TTL_MS });
      res.setHeader('Set-Cookie', buildSessionCookie(token, { secure: isSecureRequest(req) }));
      return sendJson(res, 200, {
        ok: true,
        user: { id: found.id, username: found.username, email: found.email || '', displayName: found.displayName }
      });
    }

    if (pathname === '/api/auth/forgot-password' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const email = sanitizeEmail(body.email);
      if (!email) {
        return sendJson(res, 400, { error: 'Please enter a valid email address.' });
      }
      const found = await findUserByEmail(email);
      if (found) {
        const code = generateVerificationCode();
        await setUserResetCode(found.id, code, Date.now() + 15 * 60 * 1000);
        await sendAuthEmail({
          to: found.email,
          subject: 'Options Ticker — Password Reset Code',
          text: `Your Options Ticker password reset code is: ${code} (expires in 15 minutes).`,
          html: `<p>Your Options Ticker password reset code is:</p><h2 style="letter-spacing:4px;">${code}</h2><p>This code expires in 15 minutes.</p>`
        });
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/auth/reset-password' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const email = sanitizeEmail(body.email);
      const code = String(body.code || '').trim();
      const newPassword = String(body.newPassword || '');
      if (!email || !code) {
        return sendJson(res, 400, { error: 'Email and reset code are required.' });
      }
      if (newPassword.length < 8) {
        return sendJson(res, 400, { error: 'New password must be at least 8 characters.' });
      }
      const found = await findUserByEmail(email);
      if (!found || !found.resetCode || found.resetCode !== code || Number(found.resetExpires || 0) < Date.now()) {
        return sendJson(res, 400, { error: 'Invalid or expired reset code.' });
      }
      await updateUserPassword(found.id, hashPassword(newPassword));
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/auth/change-password' && req.method === 'POST') {
      const user = await getRequestUser(req);
      if (!user) {
        return sendJson(res, 401, { error: 'Authentication required' });
      }
      const body = await readJsonBody(req);
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (!currentPassword || newPassword.length < 8) {
        return sendJson(res, 400, { error: 'Current password and new password (8+ chars) are required.' });
      }
      const found = await findUserById(user.id);
      if (!found || !verifyPassword(currentPassword, found.passwordHash)) {
        return sendJson(res, 401, { error: 'Current password is incorrect.' });
      }
      await updateUserPassword(found.id, hashPassword(newPassword));
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/auth/update-email' && req.method === 'POST') {
      const user = await getRequestUser(req);
      if (!user) {
        return sendJson(res, 401, { error: 'Authentication required' });
      }
      const body = await readJsonBody(req);
      const email = sanitizeEmail(body.email);
      if (!email) {
        return sendJson(res, 400, { error: 'Please enter a valid email address.' });
      }
      try {
        await updateUserEmail(user.id, email, true);
        return sendJson(res, 200, { ok: true, email });
      } catch (err) {
        if (err.code === 'EMAIL_TAKEN') return sendJson(res, 409, { error: err.message });
        return sendJson(res, 400, { error: err.message || 'Failed to update email.' });
      }
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      const cookies = parseCookies(req.headers.cookie);
      const token = cookies[SESSION_COOKIE_NAME];
      if (token) await deleteUserSession(token);
      res.setHeader('Set-Cookie', clearSessionCookie({ secure: isSecureRequest(req) }));
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/login') {
      res.writeHead(302, { Location: '/login.html', 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    const isPublicStatic = pathname === '/login.html'
      || pathname === '/favicon.ico'
      || pathname === '/manifest.webmanifest'
      || pathname === '/sw.js'
      || pathname.startsWith('/icons/');
    let reqUser = null;
    if (!isPublicStatic) {
      reqUser = await getRequestUser(req);
      if (!reqUser) {
        if (pathname.startsWith('/api/')) {
          return sendJson(res, 401, { error: 'Authentication required' });
        }
        res.writeHead(302, { Location: '/login.html', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
    }

    const st = (reqUser && pathname.startsWith('/api/'))
      ? await getOrCreateUserState(reqUser.id)
      : null;

    if (pathname === '/api/state' && req.method === 'GET') {
      ensureAutoOpportunityScan(st, { delayMs: 1500 });
      return sendJson(res, 200, {
        config: st.config,
        status: getServerUwStatus(),
        prices: getFilteredLivePrices(st),
        prevCloses: getFilteredPrevCloses(st),
        symbolStats: getSymbolStats(st),
        prints: getInitPrints(st),
        alerts: getFilteredAlerts(st),
        activeMoveAlerts: Array.from(st.activeMoveAlerts.values())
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
        const snapshot = (uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim')
          ? await uwClient.getStockSnapshot(sym, { forceRefresh })
          : simulator.getStockSnapshot(sym);
        if (snapshot && Number.isFinite(Number(snapshot.iv30)) && Number(snapshot.iv30) > 0) {
          theoEngine.setVolAnchor(sym, Number(snapshot.iv30));
        }
        if (snapshot && Number.isFinite(snapshot.last)) {
          const nowMs = Date.now();
          st.livePrices[sym] = snapshot.last;
          st.pendingPrices[sym] = snapshot.last;
          simulator.setLivePrices(st.livePrices);
          theoEngine.onUnderlyingQuote(sym, {
            bid: snapshot.bid,
            ask: snapshot.ask,
            bidSize: snapshot.bidSize,
            askSize: snapshot.askSize,
            last: snapshot.last
          }, nowMs);
          if (tickRecorder.enabled) {
            tickRecorder.recordUnderlying(sym, {
              bid: snapshot.bid,
              ask: snapshot.ask,
              bidSize: snapshot.bidSize,
              askSize: snapshot.askSize,
              last: snapshot.last,
              tsMs: nowMs
            });
          }
          const valPr = computeUnderlyingValPrice(snapshot) || snapshot.last;
          if (theoEngine.onSpotTick(sym, valPr, nowMs)) {
            markTheoDirty(sym);
          }
        }
        if (snapshot) {
          seedDividendsFromSnapshot(sym, snapshot);
        }
        if (snapshot && Number.isFinite(snapshot.prevClose)) {
          st.prevCloses[sym] = snapshot.prevClose;
          st.pendingPrevCloses[sym] = snapshot.prevClose;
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
        const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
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
      const light = url.searchParams.get('light') === '1';
      try {
        const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
        const data = useLive
          ? await uwClient.getOptionExpiries(sym, { forceRefresh, light })
          : simulator.getOptionExpiries(sym);
        return sendJson(res, 200, {
          ok: true,
          ...data,
          spot: Number.isFinite(st.livePrices[sym]) ? st.livePrices[sym] : (simulator.quotes[sym]?.price ?? null)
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
        const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
        const data = useLive
          ? await uwClient.getOptionChainExpiry(sym, expiry, { forceRefresh })
          : simulator.getOptionChainExpiry(sym, expiry);

        // Resolve best valuation price (50% NBBO Mid + 50% Micro-Price when BBO available)
        const cachedSnap = uwClient.snapshotCache?.get(sym)?.data || null;
        const liveLast = Number.isFinite(st.livePrices[sym]) ? st.livePrices[sym] : null;
        let spotVal = cachedSnap
          ? computeUnderlyingValPrice({ ...cachedSnap, last: liveLast ?? cachedSnap.last })
          : liveLast;
        if (!spotVal && useLive) {
          try {
            const q = await uwClient.getQuickLastQuote(sym, { priority: 'high' });
            if (Number.isFinite(q?.last) && q.last > 0) {
              spotVal = q.last;
              st.livePrices[sym] = q.last;
              if (Number.isFinite(q.prevClose) && q.prevClose > 0) st.prevCloses[sym] = q.prevClose;
            }
          } catch { /* fall back below */ }
        }
        if (!spotVal && !useLive && simulator.quotes[sym]?.price) {
          spotVal = simulator.quotes[sym].price;
        }
        // Auto-hydrate declared + projected UW dividends (12h cached; respects manual PRICER overrides)
        await ensureDividendsHydrated(sym, { useLive, priority: 'high' });

        // Fallback: infer approximate spot from ATM call/put parity if no stock quote available
        if (!spotVal && Array.isArray(data.strikes) && data.strikes.length > 0) {
          let bestDiff = Infinity;
          for (const row of data.strikes) {
            if (row.call?.mid > 0 && row.put?.mid > 0) {
              const d = Math.abs(row.call.mid - row.put.mid);
              if (d < bestDiff) {
                bestDiff = d;
                spotVal = row.strike + (row.call.mid - row.put.mid);
              }
            }
          }
        }

        let enrichedStrikes = data.strikes;
        let theoSurface = null;
        if (Number.isFinite(spotVal) && spotVal > 0 && Array.isArray(data.strikes)) {
          const nowMs = Date.now();
          if (tickRecorder.enabled) {
            tickRecorder.recordChain(sym, expiry, { spot: spotVal, strikes: data.strikes, tsMs: nowMs });
          }
          theoEngine.onChainSnapshot({
            symbol: sym,
            expiry,
            strikes: data.strikes,
            spot: spotVal,
            nowMs
          });
          enrichedStrikes = theoEngine.enrichChainStrikes(sym, expiry, data.strikes, nowMs);
          theoSurface = theoEngine.getVisualizerPayload(sym, expiry, nowMs);
          opportunityBook.updateFromChain({
            symbol: sym,
            expiry,
            strikes: enrichedStrikes,
            spot: spotVal,
            snapshotAt: nowMs,
            surface: theoSurface
          });
          broadcastOpportunitiesSnapshot(st);
        }

        return sendJson(res, 200, {
          ok: true,
          ...data,
          strikes: enrichedStrikes,
          theoSurface,
          spot: Number.isFinite(spotVal) ? Number(spotVal.toFixed(2)) : null
        }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || `Failed to load chain for ${sym} ${expiry}` });
      }
    }

    if (pathname.startsWith('/api/theo/surface/') && req.method === 'GET') {
      const rawSym = decodeURIComponent(pathname.slice('/api/theo/surface/'.length));
      const sym = sanitizeSymbol(rawSym);
      if (!sym) {
        return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      }
      const expiry = String(url.searchParams.get('expiry') || '').trim();
      const expiries = theoEngine.listExpiries(sym);
      const targetExp = expiry || expiries[0] || '';
      const surface = targetExp ? theoEngine.getVisualizerPayload(sym, targetExp, Date.now()) : null;
      return sendJson(res, 200, {
        ok: true,
        symbol: sym,
        expiry: targetExp || null,
        expiries,
        surface
      }, req);
    }

    if (pathname === '/api/theo/rates' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, rateCurve: theoEngine.getRateCurve() }, req);
    }

    if (pathname === '/api/theo/rates' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        theoEngine.setRateCurve(body?.rateCurve || body);
        return sendJson(res, 200, { ok: true, rateCurve: theoEngine.getRateCurve() }, req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Invalid rate curve payload' });
      }
    }

    if (pathname.startsWith('/api/theo/dividends/') && req.method === 'GET') {
      const sym = sanitizeSymbol(decodeURIComponent(pathname.slice('/api/theo/dividends/'.length)));
      if (!sym) return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
      if (theoEngine.getDividends(sym).length === 0) {
        await ensureDividendsHydrated(sym, { useLive, priority: 'high' });
      }
      return sendJson(res, 200, { ok: true, symbol: sym, dividends: theoEngine.getDividends(sym) }, req);
    }

    if (pathname.startsWith('/api/theo/dividends/') && req.method === 'POST') {
      const sym = sanitizeSymbol(decodeURIComponent(pathname.slice('/api/theo/dividends/'.length)));
      if (!sym) return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      try {
        const body = await readJsonBody(req);
        const list = Array.isArray(body?.dividends) ? body.dividends : [];
        theoEngine.setDividends(sym, list.map(d => ({ ...d, manual: true })));
        markTheoDirty(sym);
        reEvaluateCachedOpportunitiesForSymbol(sym, st);
        return sendJson(res, 200, { ok: true, symbol: sym, dividends: theoEngine.getDividends(sym) }, req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Invalid dividends payload' });
      }
    }

    if (pathname.startsWith('/api/theo/params/') && req.method === 'POST') {
      const sym = sanitizeSymbol(decodeURIComponent(pathname.slice('/api/theo/params/'.length)));
      if (!sym) return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      try {
        const body = await readJsonBody(req);
        const nowMs = Date.now();
        const updates = Array.isArray(body?.expiries) ? body.expiries : (body?.expiry ? [body] : []);
        const surfaces = {};
        for (const row of updates) {
          const exp = String(row?.expiry || '').trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(exp)) continue;
          if (Number.isFinite(Number(row.valPrice)) && Number(row.valPrice) > 0) {
            theoEngine.onSpotTick(sym, Number(row.valPrice), nowMs);
          }
          const surf = theoEngine.setExpiryParams(sym, exp, row.params || row, nowMs);
          if (surf) surfaces[exp] = surf;
        }
        markTheoDirty(sym);
        reEvaluateCachedOpportunitiesForSymbol(sym, st);
        return sendJson(res, 200, { ok: true, symbol: sym, surfaces }, req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Invalid params payload' });
      }
    }

    if (pathname.startsWith('/api/theo/reset/') && req.method === 'POST') {
      const sym = sanitizeSymbol(decodeURIComponent(pathname.slice('/api/theo/reset/'.length)));
      if (!sym) return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      try {
        const body = await readJsonBody(req);
        const expiry = body?.expiry ? String(body.expiry).trim() : null;
        const surfaces = theoEngine.resetExpiryParams(sym, expiry, Date.now());
        markTheoDirty(sym);
        reEvaluateCachedOpportunitiesForSymbol(sym, st);
        return sendJson(res, 200, { ok: true, symbol: sym, surfaces }, req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Failed to reset parameters' });
      }
    }

    if (pathname.startsWith('/api/theo/reprice/') && req.method === 'POST') {
      const sym = sanitizeSymbol(decodeURIComponent(pathname.slice('/api/theo/reprice/'.length)));
      if (!sym) return sendJson(res, 400, { error: 'Invalid ticker symbol' });
      try {
        const body = await readJsonBody(req);
        const nowMs = Date.now();
        const spotOverride = Number.isFinite(Number(body?.valPrice)) && Number(body.valPrice) > 0
          ? Number(body.valPrice)
          : null;
        const items = Array.isArray(body?.expiries) ? body.expiries : [];
        const results = {};
        for (const item of items) {
          const exp = String(item?.expiry || '').trim();
          const strikes = Array.isArray(item?.strikes) ? item.strikes : [];
          if (!/^\d{4}-\d{2}-\d{2}$/.test(exp)) continue;
          const resObj = theoEngine.repriceStrikeNumbers(sym, exp, strikes, { spotOverride, nowMs });
          if (resObj) results[exp] = resObj;
        }
        return sendJson(res, 200, { ok: true, symbol: sym, results }, req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Failed to reprice strikes' });
      }
    }

    if (pathname === '/api/recorder/status' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, recorder: tickRecorder.getStatus() }, req);
    }

    if (pathname === '/api/recorder/toggle' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const nextEnabled = body?.enabled !== undefined ? Boolean(body.enabled) : !tickRecorder.enabled;
        tickRecorder.setEnabled(nextEnabled);
        return sendJson(res, 200, { ok: true, recorder: tickRecorder.getStatus() }, req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Failed to toggle tick recorder' });
      }
    }

    if (pathname === '/api/opportunities' && req.method === 'GET') {
      ensureAutoOpportunityScan(st, { delayMs: 1000 });
      const maxAgeSec = Math.max(10, Math.min(600, Number(url.searchParams.get('maxAgeSec')) || 90));
      const maxSpotDriftPct = Math.max(0.05, Math.min(10, Number(url.searchParams.get('maxSpotDriftPct')) || 0.75));
      const symbolsParam = String(url.searchParams.get('symbols') || '').trim();
      const scopeSyms = getOppScopeSymbols(st);
      const filterSyms = symbolsParam
        ? symbolsParam.split(',').map(s => sanitizeSymbol(s)).filter(Boolean)
        : scopeSyms;
      const snap = opportunityBook.getSnapshot({
        symbols: filterSyms,
        excludeSymbols: oppScannerState.excludedSymbols,
        livePrices: st.livePrices,
        maxAgeSec,
        maxSpotDriftPct,
        nowMs: Date.now()
      });
      return sendJson(res, 200, {
        ok: true,
        ...snap,
        scanner: getOppScannerPublicState()
      }, req);
    }

    if (pathname === '/api/opportunities/exclusions' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (Array.isArray(body?.excludedSymbols)) {
          oppScannerState.excludedSymbols = new Set(
            body.excludedSymbols.map(s => sanitizeSymbol(s)).filter(Boolean)
          );
        } else if (body?.action) {
          const act = String(body.action).trim().toLowerCase();
          const sym = sanitizeSymbol(body.symbol);
          if (act === 'clear') {
            oppScannerState.excludedSymbols.clear();
          } else if (sym) {
            if (act === 'add' || act === 'mute') oppScannerState.excludedSymbols.add(sym);
            else if (act === 'remove' || act === 'unmute') oppScannerState.excludedSymbols.delete(sym);
            else if (act === 'toggle') {
              if (oppScannerState.excludedSymbols.has(sym)) oppScannerState.excludedSymbols.delete(sym);
              else oppScannerState.excludedSymbols.add(sym);
            }
          }
        }
        // Immediately sync active scan queue with exclusions & active watchlist
        const scopeSyms = getOppScopeSymbols(st);
        const eligible = orderSymbolsForTheoScan(scopeSyms);
        oppScannerState.symbols = eligible;
        oppScannerState.totalSymbols = eligible.length;
        if (oppScannerState.scannedCount > eligible.length) {
          oppScannerState.scannedCount = eligible.length;
        }
        if (eligible.length > 0 && !oppScannerState.running && !oppScannerState.userPaused) {
          ensureAutoOpportunityScan(st, { delayMs: 400 });
        }
        const snap = opportunityBook.getSnapshot({
          symbols: scopeSyms,
          excludeSymbols: oppScannerState.excludedSymbols,
          livePrices: st.livePrices,
          maxAgeSec: 90,
          maxSpotDriftPct: 0.75,
          nowMs: Date.now()
        });
        broadcastOpportunitiesSnapshot(st);
        return sendJson(res, 200, {
          ok: true,
          ...snap,
          scanner: getOppScannerPublicState()
        }, req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Failed to update excluded symbols' });
      }
    }

    if (pathname === '/api/opportunities/leans' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (body?.leansBySymbol && typeof body.leansBySymbol === 'object') {
          const nextBySym = new Map();
          for (const [rawSym, leansObj] of Object.entries(body.leansBySymbol)) {
            const s = sanitizeSymbol(rawSym);
            if (s) nextBySym.set(s, leansObj || {});
          }
          // Full replace: clear any previously leaned symbols omitted from the full sync
          for (const existingSym of Array.from(opportunityBook.leansBySymbol.keys())) {
            if (!nextBySym.has(existingSym)) {
              opportunityBook.setLeans(existingSym, {});
            }
          }
          for (const [s, leansObj] of nextBySym.entries()) {
            opportunityBook.setLeans(s, leansObj);
          }
        } else if (body?.symbol) {
          const s = sanitizeSymbol(body.symbol);
          if (s) opportunityBook.setLeans(s, body.leans || {});
        }
        const snap = opportunityBook.getSnapshot({
          symbols: getOppScopeSymbols(st),
          excludeSymbols: oppScannerState.excludedSymbols,
          livePrices: st.livePrices,
          maxAgeSec: 90,
          maxSpotDriftPct: 0.75,
          nowMs: Date.now()
        });
        broadcastOpportunitiesSnapshot(st);
        return sendJson(res, 200, {
          ok: true,
          ...snap,
          scanner: getOppScannerPublicState()
        }, req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Failed to sync leans' });
      }
    }

    if (pathname === '/api/opportunities/scan' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const action = String(body?.action || 'once').trim().toLowerCase();
        const scopeSyms = getOppScopeSymbols(st);
        const scopeSet = new Set(scopeSyms);

        if (action === 'stop') {
          stopOpportunityScan(st);
          return sendJson(res, 200, { ok: true, scanner: getOppScannerPublicState() }, req);
        }

        if (action === 'verify') {
          const sym = sanitizeSymbol(body?.symbol);
          const expiry = String(body?.expiry || '').trim();
          if (!sym || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
            return sendJson(res, 400, { error: 'Valid symbol and expiry (YYYY-MM-DD) are required to verify' });
          }
          await scanSingleChainForOpportunities(sym, expiry, st, { priority: 'high', forceRefresh: true, isReverify: true });
          const snap = opportunityBook.getSnapshot({
            symbols: scopeSyms,
            excludeSymbols: oppScannerState.excludedSymbols,
            livePrices: st.livePrices,
            nowMs: Date.now()
          });
          broadcastOpportunitiesSnapshot(st);
          return sendJson(res, 200, { ok: true, ...snap, scanner: getOppScannerPublicState() }, req);
        }

        if (action === 'scan-one') {
          const sym = sanitizeSymbol(body?.symbol);
          if (!sym) {
            return sendJson(res, 400, { error: 'Valid symbol is required to scan' });
          }
          const maxExpiries = Math.max(1, Math.min(3, Number(body?.maxExpiries) || oppScannerState.maxExpiries || 2));
          const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
          const expData = useLive
            ? await uwClient.getOptionExpiries(sym, { light: true, priority: 'high' })
            : simulator.getOptionExpiries(sym);
          const expList = Array.isArray(expData?.expiries)
            ? expData.expiries.filter(e => e?.expiry && Number(e.dte) >= 0).slice(0, maxExpiries).map(e => e.expiry)
            : [];
          for (const exp of expList) {
            await scanSingleChainForOpportunities(sym, exp, st, { priority: 'high', forceRefresh: true, isReverify: true });
          }
          const snap = opportunityBook.getSnapshot({
            symbols: scopeSyms,
            excludeSymbols: oppScannerState.excludedSymbols,
            livePrices: st.livePrices,
            nowMs: Date.now()
          });
          broadcastOpportunitiesSnapshot(st);
          return sendJson(res, 200, { ok: true, ...snap, scanner: getOppScannerPublicState() }, req);
        }

        if (action === 'reverify-stale') {
          const includeCabinet = Boolean(body?.includeCabinet);
          const due = opportunityBook.getChainsNeedingReverify({
            livePrices: st.livePrices,
            reverifyAgeSec: 30,
            reverifyDriftPct: 0.30,
            maxAgeHardSec: 1800,
            includeCabinet,
            excludeSymbols: oppScannerState.excludedSymbols,
            nowMs: Date.now()
          }).filter(item => scopeSet.has(item.symbol)).slice(0, 12);
          void (async () => {
            for (const item of due) {
              if (oppScannerState.excludedSymbols.has(item.symbol)) continue;
              try {
                await scanSingleChainForOpportunities(item.symbol, item.expiry, st, {
                  priority: 'low',
                  forceRefresh: true,
                  isReverify: true
                });
                broadcastOpportunitiesSnapshot(st);
              } catch { /* ignore individual verify failures */ }
              await new Promise(r => setTimeout(r, 350));
            }
          })();
          return sendJson(res, 200, {
            ok: true,
            queuedCount: due.length,
            scanner: getOppScannerPublicState()
          }, req);
        }

        const rawSyms = Array.isArray(body?.symbols) && body.symbols.length > 0
          ? body.symbols
          : scopeSyms;
        const symbols = Array.from(new Set(rawSyms.map(s => sanitizeSymbol(s)).filter(Boolean)))
          .filter(s => scopeSet.has(s) && !oppScannerState.excludedSymbols.has(s))
          .slice(0, 80);
        if (symbols.length === 0) {
          return sendJson(res, 400, { error: 'No active (non-excluded) watchlist symbols available to scan' });
        }
        const maxExpiries = Math.max(1, Math.min(3, Number(body?.maxExpiries) || 2));
        const autoLoop = action === 'start';

        startOpportunityScan(st, { symbols, maxExpiries, autoLoop });
        return sendJson(res, 200, { ok: true, scanner: getOppScannerPublicState() }, req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Failed to update opportunity scanner' });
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
        const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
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
        const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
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

      const portfolioTickers = (st.config.portfolio || [])
        .filter(p => p.enabled !== false)
        .map(p => p.symbol);

      try {
        const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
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
        const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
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
        const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
        const data = useLive
          ? await uwClient.getStockScreener({ forceRefresh })
          : simulator.getStockScreener();
        return sendJson(res, 200, { ok: true, ...data }, req);
      } catch (err) {
        return sendJson(res, 500, { error: err.message || 'Failed to load stock screener' });
      }
    }

    if (pathname === '/api/poll' && req.method === 'GET') {
      if (globalFeed.feedPaused) {
        return sendJson(res, 200, {
          status: getServerUwStatus(),
          prices: {},
          prints: [],
          alerts: []
        }, req);
      }
      const since = Number(url.searchParams.get('since')) || 0;
      const prints = [];
      for (const p of st.recentPrints) {
        if (p.timestamp <= since) break;
        if (isRelevantSymbol(st, p.symbol) || p.source === 'test-print') {
          prints.push(p);
          if (prints.length >= 100) break;
        }
      }
      return sendJson(res, 200, {
        status: getServerUwStatus(),
        prices: getFilteredLivePrices(st),
        prevCloses: getFilteredPrevCloses(st),
        prints,
        alerts: getFilteredAlerts(st)
      }, req);
    }

    if (pathname === '/api/feed/pause' && req.method === 'POST') {
      globalFeed.feedPaused = true;
      st.config.feedPaused = true;
      saveConfig(st.config, st.userId);
      syncUwConfig();
      const status = getServerUwStatus();
      broadcast({ type: 'feed_paused', paused: true, status });
      return sendJson(res, 200, { ok: true, paused: true, status }, req);
    }

    if (pathname === '/api/feed/resume' && req.method === 'POST') {
      globalFeed.feedPaused = false;
      st.config.feedPaused = false;
      saveConfig(st.config, st.userId);
      syncUwConfig();
      const status = getServerUwStatus();
      broadcast({ type: 'feed_paused', paused: false, status });
      return sendJson(res, 200, { ok: true, paused: false, status }, req);
    }

    if (pathname === '/api/feed/toggle' && req.method === 'POST') {
      globalFeed.feedPaused = !globalFeed.feedPaused;
      st.config.feedPaused = globalFeed.feedPaused;
      saveConfig(st.config, st.userId);
      syncUwConfig();
      const status = getServerUwStatus();
      broadcast({ type: 'feed_paused', paused: globalFeed.feedPaused, status });
      return sendJson(res, 200, { ok: true, paused: globalFeed.feedPaused, status }, req);
    }

    if (pathname === '/api/config' && req.method === 'PUT') {
      const body = await readJsonBody(req);
      const next = { ...st.config };
      const prevWatchlistId = st.config.activeWatchlistId;
      const prevFocused = st.config.focusedSymbol;
      const prevScope = st.config.scope;
      const prevSymbols = (st.config.portfolio || []).map(p => `${p.symbol}:${p.enabled !== false ? 1 : 0}`).join(',');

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
        globalFeed.wsChannelMode = body.wsChannelMode;
      }
      if (body.mode && ['ws', 'rest', 'sim'].includes(body.mode)) {
        next.mode = body.mode;
        globalFeed.mode = body.mode;
      }
      if (body.feedPaused !== undefined) {
        next.feedPaused = Boolean(body.feedPaused);
        globalFeed.feedPaused = next.feedPaused;
      }
      if (body.restPollIntervalMs !== undefined) {
        next.restPollIntervalMs = Math.min(60000, Math.max(2000, Math.round(Number(body.restPollIntervalMs) || 5000)));
        globalFeed.restPollIntervalMs = next.restPollIntervalMs;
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
      if (body.moveAlerts && typeof body.moveAlerts === 'object') {
        next.moveAlerts = sanitizeMoveAlertsConfig(body.moveAlerts);
      }

      st.config = next;
      saveConfig(st.config, st.userId);
      syncUwConfig();

      if (globalFeed.mode === 'sim') {
        if (st.config.scope === 'symbol' && st.config.focusedSymbol && st.config.focusedSymbol !== prevFocused) {
          seedSimulatedPrintsForSymbols(st, [st.config.focusedSymbol], 8);
          flushBatches();
        } else if (st.config.activeWatchlistId !== prevWatchlistId) {
          const activeSyms = st.config.portfolio.filter(p => p.enabled !== false).map(p => p.symbol);
          seedSimulatedPrintsForSymbols(st, activeSyms.slice(0, 8), 5);
          flushBatches();
        }
      } else {
        const currentSymbols = (st.config.portfolio || []).map(p => `${p.symbol}:${p.enabled !== false ? 1 : 0}`).join(',');
        const symbolsChanged = st.config.activeWatchlistId !== prevWatchlistId ||
          st.config.focusedSymbol !== prevFocused ||
          st.config.scope !== prevScope ||
          currentSymbols !== prevSymbols;
        ensureDayBackfill(st, { force: symbolsChanged }).catch(() => {});
        hydrateWatchlistQuotes(st, { force: false }).catch(() => {});
        if (symbolsChanged) {
          const ordered = orderSymbolsForTheoScan(getOppScopeSymbols(st));
          oppScannerState.symbols = ordered;
          oppScannerState.totalSymbols = ordered.length;
          oppScannerState.scannedCount = Math.min(oppScannerState.scannedCount, ordered.length);
          broadcastOpportunitiesSnapshot(st);
          ensureAutoOpportunityScan(st, { delayMs: 500 });
        }
      }

      broadcastToUser(st.userId, { type: 'config', config: st.config, status: getServerUwStatus() });
      return sendJson(res, 200, { config: st.config, status: getServerUwStatus() });
    }

    if (pathname === '/api/credentials' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const key = String(body.apiKey || '').trim();
      uwClient.setApiKey(key);

      if (body.persistEnv && key) {
        persistApiKeyToEnv(key);
      }

      if (body.connectMode && ['ws', 'rest'].includes(body.connectMode) && key) {
        globalFeed.mode = body.connectMode;
        st.config = { ...st.config, mode: body.connectMode };
        saveConfig(st.config, st.userId);
        syncUwConfig();
      } else if (key && globalFeed.mode === 'sim') {
        globalFeed.mode = 'ws';
        st.config = { ...st.config, mode: 'ws' };
        saveConfig(st.config, st.userId);
        syncUwConfig();
      } else {
        uwClient.reconnectNow();
      }

      ensureDayBackfill(st, { force: true }).catch(() => {});
      hydrateWatchlistQuotes(st, { force: true }).catch(() => {});
      broadcastToUser(st.userId, { type: 'config', config: st.config, status: uwClient.getStatus() });
      return sendJson(res, 200, { ok: true, config: st.config, status: uwClient.getStatus() });
    }

    if (pathname === '/api/reconnect' && req.method === 'POST') {
      uwClient.reconnectNow();
      ensureDayBackfill(st).catch(() => {});
      hydrateWatchlistQuotes(st, { force: false }).catch(() => {});
      return sendJson(res, 200, { ok: true, status: uwClient.getStatus() });
    }

    if (pathname === '/api/backfill' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const activeSymbols = st.config.portfolio.filter(p => p.enabled !== false).map(p => p.symbol);
      const defaultTargets = (st.config.scope === 'symbol' && st.config.focusedSymbol)
        ? [st.config.focusedSymbol]
        : activeSymbols;
      const targetSymbols = Array.isArray(body.symbols) && body.symbols.length > 0
        ? body.symbols.map(sanitizeSymbol).filter(Boolean)
        : defaultTargets;
      const rawMins = Number(body.lookbackMinutes);
      const lookbackMs = Number.isFinite(rawMins) && rawMins > 0
        ? Math.min(480, Math.max(1, rawMins)) * 60000
        : null;

      hydrateWatchlistQuotes(st, { symbols: targetSymbols, force: true }).catch(() => {});
      const { fetched, added, error } = await ensureDayBackfill(st, {
        symbols: targetSymbols,
        force: true,
        lookbackMs
      });
      if (error) {
        return sendJson(res, 400, { error });
      }
      return sendJson(res, 200, { ok: true, fetched, added, status: uwClient.getStatus() });
    }

    if (pathname === '/api/move-alerts/ack' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const acked = ackMoveAlerts(st, {
        symbol: body.symbol,
        all: body.all === true || !body.symbol,
        reason: 'ack'
      });
      return sendJson(res, 200, { ok: true, acked }, req);
    }

    if (pathname === '/api/move-alerts/test' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const alert = triggerTestMoveAlert(st, {
        symbol: body.symbol,
        direction: body.direction === 'down' ? 'down' : 'up'
      });
      return sendJson(res, 200, { ok: true, alert }, req);
    }

    if (pathname === '/api/push/vapid-public-key' && req.method === 'GET') {
      const keys = await ensureVapidKeys();
      return sendJson(res, 200, { ok: true, publicKey: keys.publicKey }, req);
    }

    if (pathname === '/api/push/subscribe' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (!body.subscription || !body.subscription.endpoint) {
        return sendJson(res, 400, { error: 'Valid push subscription is required' });
      }
      await savePushSubscription(st.userId, body.subscription);
      return sendJson(res, 200, { ok: true }, req);
    }

    if (pathname === '/api/push/unsubscribe' && req.method === 'POST') {
      const body = await readJsonBody(req);
      await deletePushSubscription(st.userId, body.endpoint);
      return sendJson(res, 200, { ok: true }, req);
    }

    if (pathname === '/api/push/test' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const fallbackSym = (st.config?.portfolio || []).find(p => p.enabled !== false)?.symbol || 'SPY';
      const sym = sanitizeSymbol(body.symbol) || fallbackSym;
      const cur = Number(st.livePrices[sym]);
      const basePrice = Number.isFinite(cur) && cur > 0 ? cur : 100;
      const result = await sendMoveAlertPush(st.userId, {
        symbol: sym,
        alertName: '10m Fast Mover',
        direction: 'up',
        basePrice,
        price: Number((basePrice * 1.035).toFixed(2)),
        dollarMove: Number((basePrice * 0.035).toFixed(2)),
        pctMove: 3.5,
        windowMinutes: 10,
        isTest: true
      });
      return sendJson(res, 200, { ok: true, ...result }, req);
    }

    if (pathname === '/api/test-print' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const p = simulator.generatePrint(st.config, {
        symbol: body.symbol,
        type: body.type,
        size: body.size,
        exec: body.exec
      });
      recordPrint(st, p);
      flushBatches();
      return sendJson(res, 200, { ok: true, print: p });
    }

    if (pathname === '/api/test-cluster' && req.method === 'POST') {
      const cluster = simulator.generateRepeatedHitsCluster(st.config);
      for (const p of cluster.prints) {
        recordPrint(st, p);
      }
      recordAlert(st, cluster.alert);
      flushBatches();
      return sendJson(res, 200, { ok: true, cluster });
    }

    if (pathname === '/api/clear' && req.method === 'POST') {
      const activeSession = getActiveSessionDate(Date.now());
      st.recentPrints.length = 0;
      st.pendingPrintBatch.length = 0;
      st.seenServerIds.clear();
      st.backfilledMinThresh.clear();
      if (isDbEnabled()) {
        clearDbSessionPrints(activeSession, st.userId).catch(() => {});
      }
      try {
        if (st.printsStream) { st.printsStream.end(); st.printsStream = null; st.printsStreamDate = ''; }
        const sessionFile = printsFileFor(st, activeSession);
        if (fs.existsSync(sessionFile)) fs.truncateSync(sessionFile, 0);
      } catch { /* ignore */ }
      broadcastToUser(st.userId, { type: 'clear' });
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

// Browser WebSocket Fan-Out Server (authenticated via session cookie)
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', async (req, socket, head) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/stream') {
      socket.destroy();
      return;
    }
    const user = await getRequestUser(req);
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, user);
    });
  } catch {
    socket.destroy();
  }
});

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

function broadcastToUser(userId, payload) {
  if (!wss || wss.clients.size === 0) return;
  const uid = String(userId);
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.userId === uid) {
      if (client.bufferedAmount > 256 * 1024) {
        try { client.terminate(); } catch {}
        continue;
      }
      client.send(msg);
    }
  }
}

function flushBatches() {
  for (const st of userStates.values()) {
    if (st.pendingPrintBatch.length > 0) {
      const batch = st.pendingPrintBatch;
      st.pendingPrintBatch = [];
      broadcastToUser(st.userId, { type: 'prints', prints: batch });
    }
    if (Object.keys(st.pendingPrices).length > 0 || Object.keys(st.pendingPrevCloses).length > 0) {
      const prices = st.pendingPrices;
      const prevCloses = st.pendingPrevCloses;
      st.pendingPrices = {};
      st.pendingPrevCloses = {};
      broadcastToUser(st.userId, { type: 'prices', prices, prevCloses });
    }
  }
}

setInterval(flushBatches, 20);

function flushTheoUpdates() {
  if (pendingTheoDirty.size === 0 || !wss || wss.clients.size === 0) {
    pendingTheoDirty.clear();
    return;
  }
  const nowMs = Date.now();
  const syms = Array.from(pendingTheoDirty);
  pendingTheoDirty.clear();
  for (const sym of syms) {
    const exps = theoEngine.listExpiries(sym);
    if (exps.length === 0) continue;
    const surfaces = {};
    for (const exp of exps) {
      const payload = theoEngine.getVisualizerPayload(sym, exp, nowMs);
      if (payload) surfaces[exp] = payload;
    }
    if (Object.keys(surfaces).length > 0) {
      broadcast({ type: 'theo-update', symbol: sym, surfaces });
    }
  }
}

setInterval(flushTheoUpdates, 500);

function reEvaluateCachedOpportunitiesForSymbol(sym, st) {
  const s = sanitizeSymbol(sym);
  if (!s) return;
  const nowMs = Date.now();
  let touched = false;
  for (const entry of opportunityBook.byChain.values()) {
    if (entry.symbol !== s || !Array.isArray(entry.strikes)) continue;
    const enriched = theoEngine.enrichChainStrikes(s, entry.expiry, entry.strikes, nowMs);
    const surf = theoEngine.getVisualizerPayload(s, entry.expiry, nowMs);
    opportunityBook.updateFromChain({
      symbol: s,
      expiry: entry.expiry,
      strikes: enriched,
      spot: entry.spotAtSnapshot,
      snapshotAt: entry.snapshotAt,
      surface: surf
    });
    touched = true;
  }
  if (touched) broadcastOpportunitiesSnapshot(st);
}

function broadcastOpportunitiesSnapshot(st) {
  if (!wss || wss.clients.size === 0) return;
  const snap = opportunityBook.getSnapshot({
    symbols: st ? getOppScopeSymbols(st) : null,
    excludeSymbols: oppScannerState.excludedSymbols,
    livePrices: st?.livePrices || {},
    maxAgeSec: 90,
    maxSpotDriftPct: 0.75,
    nowMs: Date.now()
  });
  broadcast({
    type: 'opportunities-update',
    ...snap,
    scanner: getOppScannerPublicState()
  });
}

async function scanSingleChainForOpportunities(sym, expiry, st, { priority = 'low', forceRefresh = true, isReverify = false } = {}) {
  const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';
  const data = useLive
    ? await uwClient.getOptionChainExpiry(sym, expiry, { forceRefresh, priority })
    : simulator.getOptionChainExpiry(sym, expiry);

  const cachedSnap = uwClient.snapshotCache?.get(sym)?.data || null;
  const liveLast = Number.isFinite(st?.livePrices?.[sym]) ? st.livePrices[sym] : null;
  let spotVal = cachedSnap
    ? computeUnderlyingValPrice({ ...cachedSnap, last: liveLast ?? cachedSnap.last })
    : liveLast;
  if (!spotVal && useLive) {
    try {
      const q = await uwClient.getQuickLastQuote(sym, { priority });
      if (Number.isFinite(q?.last) && q.last > 0) {
        spotVal = q.last;
        if (st?.livePrices) st.livePrices[sym] = q.last;
        if (st?.prevCloses && Number.isFinite(q.prevClose) && q.prevClose > 0) st.prevCloses[sym] = q.prevClose;
      }
    } catch { /* fall back below */ }
  }
  if (!spotVal && !useLive && simulator.quotes[sym]?.price) {
    spotVal = simulator.quotes[sym].price;
  }
  await ensureDividendsHydrated(sym, { useLive, priority });
  if (!spotVal && Array.isArray(data?.strikes) && data.strikes.length > 0) {
    let bestDiff = Infinity;
    for (const row of data.strikes) {
      if (row.call?.mid > 0 && row.put?.mid > 0) {
        const d = Math.abs(row.call.mid - row.put.mid);
        if (d < bestDiff) {
          bestDiff = d;
          spotVal = row.strike + (row.call.mid - row.put.mid);
        }
      }
    }
  }
  if (!Number.isFinite(spotVal) || spotVal <= 0 || !Array.isArray(data?.strikes)) return [];

  const nowMs = Date.now();
  theoEngine.onChainSnapshot({
    symbol: sym,
    expiry,
    strikes: data.strikes,
    spot: spotVal,
    nowMs
  });
  const enrichedStrikes = theoEngine.enrichChainStrikes(sym, expiry, data.strikes, nowMs);
  const theoSurface = theoEngine.getVisualizerPayload(sym, expiry, nowMs);
  return opportunityBook.updateFromChain({
    symbol: sym,
    expiry,
    strikes: enrichedStrikes,
    spot: spotVal,
    snapshotAt: nowMs,
    surface: theoSurface,
    isReverify
  });
}

function orderSymbolsForTheoScan(symbols) {
  const uniq = Array.from(new Set((symbols || []).map(sanitizeSymbol).filter(Boolean)))
    .filter(s => !oppScannerState.excludedSymbols.has(s))
    .slice(0, 80);
  return uniq.sort((a, b) => {
    const aLean = opportunityBook.getLeans(a) ? 1 : 0;
    const bLean = opportunityBook.getLeans(b) ? 1 : 0;
    if (aLean !== bLean) return bLean - aLean;
    const aHyd = theoEngine.listExpiries(a).length > 0 ? 1 : 0;
    const bHyd = theoEngine.listExpiries(b).length > 0 ? 1 : 0;
    if (aHyd !== bHyd) return aHyd - bHyd; // unhydrated symbols first!
    return a.localeCompare(b);
  });
}

function stopOpportunityScan(st) {
  if (oppScannerState.autoStartTimer) {
    clearTimeout(oppScannerState.autoStartTimer);
    oppScannerState.autoStartTimer = null;
  }
  oppScannerState.runToken += 1;
  oppScannerState.running = false;
  oppScannerState.autoLoop = false;
  oppScannerState.userPaused = true;
  oppScannerState.currentSymbol = null;
  broadcastOpportunitiesSnapshot(st);
}

function startOpportunityScan(st, { symbols = [], maxExpiries = 2, autoLoop = false } = {}) {
  if (oppScannerState.autoStartTimer) {
    clearTimeout(oppScannerState.autoStartTimer);
    oppScannerState.autoStartTimer = null;
  }
  const ordered = orderSymbolsForTheoScan(symbols);
  const token = ++oppScannerState.runToken;
  oppScannerState.running = true;
  oppScannerState.autoLoop = Boolean(autoLoop);
  oppScannerState.userPaused = false;
  oppScannerState.maxExpiries = maxExpiries;
  oppScannerState.symbols = ordered;
  oppScannerState.currentIndex = 0;
  oppScannerState.scannedCount = 0;
  oppScannerState.totalSymbols = ordered.length;
  oppScannerState.currentSymbol = ordered[0] || null;
  oppScannerState.startedAt = Date.now();
  oppScannerState.lastError = null;
  broadcastOpportunitiesSnapshot(st);
  void runOpportunityScanLoop(st, token);
}

function ensureAutoOpportunityScan(st, { delayMs = 0 } = {}) {
  if (!st || oppScannerState.userPaused || globalFeed.feedPaused) return;
  const watchlistSyms = getOppScopeSymbols(st);
  if (!Array.isArray(watchlistSyms) || watchlistSyms.length === 0) return;

  // If already auto-looping, seamlessly sync symbol list without interrupting current ticker
  if (oppScannerState.running && oppScannerState.autoLoop) {
    const ordered = orderSymbolsForTheoScan(watchlistSyms);
    oppScannerState.symbols = ordered;
    oppScannerState.totalSymbols = ordered.length;
    broadcastOpportunitiesSnapshot(st);
    return;
  }
  if (oppScannerState.running) return; // one-shot scan currently active

  if (oppScannerState.autoStartTimer) {
    clearTimeout(oppScannerState.autoStartTimer);
    oppScannerState.autoStartTimer = null;
  }
  const launch = () => {
    oppScannerState.autoStartTimer = null;
    if (oppScannerState.userPaused || oppScannerState.running || globalFeed.feedPaused) return;
    if (!hasActiveClient()) return;
    const syms = orderSymbolsForTheoScan(getOppScopeSymbols(st));
    if (!Array.isArray(syms) || syms.length === 0) return;
    startOpportunityScan(st, {
      symbols: syms,
      maxExpiries: oppScannerState.maxExpiries || 2,
      autoLoop: true
    });
  };
  if (delayMs > 0) {
    oppScannerState.autoStartTimer = setTimeout(launch, delayMs);
    oppScannerState.autoStartTimer.unref?.();
  } else {
    launch();
  }
}

async function runOpportunityScanLoop(st, token) {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const useLive = uwClient.getStatus().hasApiKey && globalFeed.mode !== 'sim';

  const waitForInteractiveQueue = async () => {
    // Always yield cleanly whenever interactive PRICER / Options requests are queued
    let spins = 0;
    while ((uwClient._restQueues?.high?.length || 0) > 0 && spins < 12) {
      if (oppScannerState.runToken !== token || !oppScannerState.running) return false;
      await sleep(300);
      spins += 1;
    }
    return oppScannerState.runToken === token && oppScannerState.running;
  };

  while (oppScannerState.runToken === token && oppScannerState.running) {
    // Pause automatically only when no browser has interacted (WS or HTTP) for >5 minutes
    if (!hasActiveClient()) {
      await sleep(2500);
      continue;
    }

    const syms = [...oppScannerState.symbols].filter(s => !oppScannerState.excludedSymbols.has(s));
    if (!Array.isArray(syms) || syms.length === 0) {
      oppScannerState.currentSymbol = null;
      oppScannerState.scannedCount = 0;
      if (!oppScannerState.autoLoop) {
        oppScannerState.running = false;
        broadcastOpportunitiesSnapshot(st);
        return;
      }
      await sleep(1500);
      continue;
    }

    for (let i = 0; i < syms.length; i++) {
      if (!(await waitForInteractiveQueue())) return;
      const sym = syms[i];
      if (oppScannerState.excludedSymbols.has(sym)) continue;
      oppScannerState.currentIndex = i;
      oppScannerState.currentSymbol = sym;
      broadcastOpportunitiesSnapshot(st);

      try {
        // 1. Resolve front N expirations via fast light=true low-priority call (cached 20s)
        const expData = useLive
          ? await uwClient.getOptionExpiries(sym, { light: true, priority: 'low' })
          : simulator.getOptionExpiries(sym);
        const expList = Array.isArray(expData?.expiries)
          ? expData.expiries
              .filter(e => e?.expiry && Number(e.dte) >= 0)
              .slice(0, oppScannerState.maxExpiries)
              .map(e => e.expiry)
          : [];

        // 2. Scan each expiry sequentially at low priority (interactive PRICER clicks jump ahead!)
        for (const exp of expList) {
          if (oppScannerState.excludedSymbols.has(sym)) break;
          if (!(await waitForInteractiveQueue())) return;
          await scanSingleChainForOpportunities(sym, exp, st, { priority: 'low', forceRefresh: true });
          if (useLive) await sleep(300);
        }
      } catch (err) {
        oppScannerState.lastError = `${sym}: ${err.message || 'scan error'}`;
        opportunityBook.recordSymbolError(sym, err.message || 'scan error');
      }

      if (oppScannerState.runToken !== token || !oppScannerState.running) return;
      oppScannerState.scannedCount = Math.min(i + 1, oppScannerState.totalSymbols || (i + 1));
      broadcastOpportunitiesSnapshot(st);

      // 3. Priority Auto-Double-Check: if any active opportunity series is >=40s old or
      // its stock moved >=0.35%, immediately re-verify just that single (symbol, expiry)
      // so genuine edges stay fresh & verified even during a 50+ symbol sweep!
      const dueReverify = opportunityBook.getChainsNeedingReverify({
        livePrices: st.livePrices,
        reverifyAgeSec: 40,
        reverifyDriftPct: 0.35,
        excludeSymbols: oppScannerState.excludedSymbols,
        nowMs: Date.now()
      });
      if (dueReverify.length > 0 && (await waitForInteractiveQueue())) {
        const target = dueReverify[0];
        if (!oppScannerState.excludedSymbols.has(target.symbol)) {
          oppScannerState.currentSymbol = `↻ ${target.symbol}`;
          broadcastOpportunitiesSnapshot(st);
          try {
            await scanSingleChainForOpportunities(target.symbol, target.expiry, st, {
              priority: 'low',
              forceRefresh: true,
              isReverify: true
            });
            broadcastOpportunitiesSnapshot(st);
          } catch { /* ignore transient reverify error */ }
        }
      }

      // Polite pacing between symbols to keep UW rate limits happy
      await sleep(useLive ? 550 : 100);
    }

    oppScannerState.lastCycleAt = Date.now();
    if (!oppScannerState.autoLoop) {
      oppScannerState.running = false;
      oppScannerState.currentSymbol = null;
      broadcastOpportunitiesSnapshot(st);
      return;
    }
    oppScannerState.scannedCount = 0;
    // Re-order next pass from active watchlist minus exclusions so newly re-enabled names enter immediately
    oppScannerState.symbols = orderSymbolsForTheoScan(getOppScopeSymbols(st));
    oppScannerState.totalSymbols = oppScannerState.symbols.length;
    broadcastOpportunitiesSnapshot(st);
    await sleep(useLive ? 2000 : 800);
  }
}

refreshDailyRateCurve();
setInterval(refreshDailyRateCurve, 24 * 60 * 60 * 1000).unref?.();

setInterval(() => {
  if (wss.clients.size > 0) {
    broadcast({ type: 'status', status: getServerUwStatus() });
  }
}, 2000);

wss.on('connection', async (ws, req, user) => {
  ws.userId = String(user?.id || 'default');
  try {
    const st = await getOrCreateUserState(ws.userId);
    if (ws.readyState !== 1) return;
    ws.send(JSON.stringify({
      type: 'init',
      config: st.config,
      status: getServerUwStatus(),
      prices: getFilteredLivePrices(st),
      prevCloses: getFilteredPrevCloses(st),
      symbolStats: getSymbolStats(st),
      prints: getWsInitPrints(st),
      alerts: getFilteredAlerts(st),
      activeMoveAlerts: Array.from(st.activeMoveAlerts.values()),
      news: recentNews.slice(0, 80)
    }));
    // Immediately push current resting opportunities snapshot to this browser tab
    const oppSnap = opportunityBook.getSnapshot({
      symbols: getOppScopeSymbols(st),
      excludeSymbols: oppScannerState.excludedSymbols,
      livePrices: st.livePrices,
      maxAgeSec: 90,
      maxSpotDriftPct: 0.75,
      nowMs: Date.now()
    });
    ws.send(JSON.stringify({
      type: 'opportunities-update',
      ...oppSnap,
      scanner: getOppScannerPublicState()
    }));
    hydrateWatchlistQuotes(st, { force: false }).catch(() => {});
    // Auto-start always-on background Theo Engine & Opportunities hydration across all watchlist names
    ensureAutoOpportunityScan(st, { delayMs: 2500 });
  } catch (err) {
    console.error('WS init error:', err.message);
  }
});

let currentSessionDate = getActiveSessionDate(Date.now());
let wasOptionsMarketOpen = isOptionsMarketOpen(Date.now());
function checkSessionRollover() {
  const now = Date.now();
  expireMoveAlerts(now);
  const nextSession = getActiveSessionDate(now);
  const marketOpenNow = isOptionsMarketOpen(now);

  if (nextSession !== currentSessionDate) {
    console.log(`Trading session rolled over (${currentSessionDate} -> ${nextSession} at 09:25 ET) — clearing previous session tape & alerts`);
    currentSessionDate = nextSession;
    for (const st of userStates.values()) {
      st.backfilledSessionDate = nextSession;
      st.recentPrints.length = 0;
      st.recentAlerts.length = 0;
      st.seenServerIds.clear();
      st.seenAlertIds.clear();
      st.alertTradeIds.clear();
      st.backfilledMinThresh.clear();
      st.priceWindows.clear();
      st.activeMoveAlerts.clear();
      st.pendingPrintBatch = [];
      st.pendingPrices = {};
      st.pendingPrevCloses = {};
      if (st.printsStream) { try { st.printsStream.end(); } catch {} st.printsStream = null; st.printsStreamDate = ''; }
      if (st.alertsStream) { try { st.alertsStream.end(); } catch {} st.alertsStream = null; st.alertsStreamDate = ''; }
      cleanupOldPrintFiles(st, nextSession);
      cleanupOldAlertFiles(st, nextSession);
    }
    if (isDbEnabled()) {
      cleanupDbSessions(nextSession).catch(() => {});
    }
    broadcast({ type: 'clear' });
    for (const st of userStates.values()) {
      hydrateWatchlistQuotes(st, { force: true }).catch(() => {});
    }
  }

  if (!wasOptionsMarketOpen && marketOpenNow) {
    console.log('US market opened (09:30 ET) — running REST backfill & watchlist quote hydration');
    for (const st of userStates.values()) {
      hydrateWatchlistQuotes(st, { force: true }).catch(() => {});
      ensureDayBackfill(st, { force: true }).catch(() => {});
    }
  }
  wasOptionsMarketOpen = marketOpenNow;
}
setInterval(checkSessionRollover, 30000);

// During pre-market (04:00-09:30 ET) and after-hours (16:00-20:00 ET), periodically refresh
// last traded price & prev_close via low-priority REST so extended-hours moves stay live.
setInterval(() => {
  if (globalFeed.mode === 'sim' || globalFeed.feedPaused || !uwClient.getStatus().hasApiKey) return;
  if (!isEquityExtendedHours(Date.now())) return;
  for (const st of userStates.values()) {
    hydrateWatchlistQuotes(st, { force: true }).catch(() => {});
  }
}, 60000);

async function bootstrap() {
  await initDb();
  await ensureVapidKeys().catch(() => {});
  if (isDbEnabled()) {
    await cleanupDbSessions(currentSessionDate);
  }

  const users = await listUsers();
  if (users.length > 0) {
    for (const u of users) {
      await getOrCreateUserState(u.id);
    }
  } else if (process.env.DISABLE_AUTH === 'true') {
    await getOrCreateUserState('default');
  }

  syncUwConfig();
  if (globalFeed.mode !== 'sim') {
    const marketOpen = isOptionsMarketOpen();
    for (const st of userStates.values()) {
      hydrateWatchlistQuotes(st, { force: true }).catch(() => {});
      const loaded = st.recentPrints.length;
      if (loaded > 0) {
        const gapMs = Date.now() - st.recentPrints[0].timestamp + 10000;
        if (marketOpen && gapMs >= 120000) {
          const cappedMs = Math.min(gapMs, (Number(st.config.backfillLookbackMinutes) || 30) * 60000);
          console.log(`User ${st.userId}: restored ${loaded.toLocaleString()} prints; gap-filling ${Math.round(cappedMs / 1000)}s`);
          ensureDayBackfill(st, { lookbackMs: cappedMs, force: true }).catch(() => {});
        } else {
          console.log(`User ${st.userId}: restored ${loaded.toLocaleString()} prints (${marketOpen ? 'live gap <2m' : 'outside market hours'} — skipping REST backfill)`);
        }
      } else if (marketOpen) {
        ensureDayBackfill(st, { force: true }).catch(() => {});
        backfillAlerts(st).catch(() => {});
      }
    }
  }
  runSimLoop();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Options Ticker listening on http://localhost:${PORT}`);
    console.log(`Feed mode: ${globalFeed.mode} | API Key configured: ${Boolean(process.env.UW_API_KEY)} | Storage: ${isDbEnabled() ? 'PostgreSQL' : 'Local disk'} | Users: ${users.length}/${MAX_USERS}`);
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
