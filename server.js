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
  sanitizeSymbol,
  sanitizePortfolio,
  normalizeWatchlistsState,
  getEffectiveRule,
  formatTimeMs,
  formatDateIso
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

const DEFAULT_PORTFOLIO = [
  { symbol: 'NVDA', volumeOverride: 250, enabled: true },
  { symbol: 'SPY',  volumeOverride: 500, enabled: true },
  { symbol: 'AAPL', volumeOverride: null, enabled: true },
  { symbol: 'TSLA', volumeOverride: 200, enabled: true },
  { symbol: 'QQQ',  volumeOverride: 300, enabled: true },
  { symbol: 'MSFT', volumeOverride: null, enabled: true },
  { symbol: 'META', volumeOverride: null, enabled: true },
  { symbol: 'AMZN', volumeOverride: null, enabled: true }
];

const DEFAULT_CONFIG = {
  defaultVolume: 100,
  volumeBasis: 'size', // 'size' | 'volume'
  scope: 'watchlist',  // 'watchlist' | 'symbol'
  focusedSymbol: '',
  wsChannelMode: 'both', // 'option_trades' | 'flow-alerts' | 'both'
  mode: process.env.DEFAULT_FEED_MODE || (process.env.UW_API_KEY ? 'ws' : 'sim'),
  restPollIntervalMs: 5000,
  backfillLookbackMinutes: 60, // REST backfill window (current ET day only) to conserve UW API quota
  activeWatchlistId: 'wl_main',
  watchlists: [
    {
      id: 'wl_main',
      name: '',
      symbols: structuredClone(DEFAULT_PORTFOLIO)
    }
  ],
  portfolio: structuredClone(DEFAULT_PORTFOLIO)
};

function loadConfig() {
  try {
    if (!fs.existsSync(PORTFOLIO_FILE)) return structuredClone(DEFAULT_CONFIG);
    const raw = JSON.parse(fs.readFileSync(PORTFOLIO_FILE, 'utf8'));
    const wlState = normalizeWatchlistsState({
      watchlists: raw.watchlists,
      activeWatchlistId: raw.activeWatchlistId,
      fallbackPortfolio: Array.isArray(raw.portfolio) ? raw.portfolio : DEFAULT_PORTFOLIO
    });
    const normalizedScope = raw.scope === 'symbol' ? 'symbol' : 'watchlist';
    const focusedSymbol = sanitizeSymbol(raw.focusedSymbol || '');
    return {
      ...structuredClone(DEFAULT_CONFIG),
      ...raw,
      scope: normalizedScope,
      focusedSymbol,
      watchlists: wlState.watchlists,
      activeWatchlistId: wlState.activeWatchlistId,
      portfolio: wlState.portfolio
    };
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

function saveConfig(cfg) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PORTFOLIO_FILE, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save portfolio.json:', err.message);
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
const seenServerIds = new Set();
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
  if (!print.dateStr) return;
  try {
    if (!printsStream || printsStreamDate !== print.dateStr) {
      if (printsStream) printsStream.end();
      fs.mkdirSync(DATA_DIR, { recursive: true });
      printsStream = fs.createWriteStream(printsFileFor(print.dateStr), { flags: 'a' });
      printsStream.on('error', (err) => console.error('Print persistence error:', err.message));
      printsStreamDate = print.dateStr;
    }
    printsStream.write(JSON.stringify(print) + '\n');
  } catch (err) {
    console.error('Print persistence error:', err.message);
  }
}

function loadPersistedPrints() {
  const today = formatDateIso(Date.now());
  cleanupOldPrintFiles(today);
  const file = printsFileFor(today);
  if (!fs.existsSync(file)) return 0;
  let loaded = 0;
  const priceTs = {};
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (const line of lines) {
      if (!line) continue;
      let p;
      try { p = JSON.parse(line); } catch { continue; }
      if (!p || !p.id || p.dateStr !== today || seenServerIds.has(p.id)) continue;
      seenServerIds.add(p.id);
      uwClient.rememberId(p.id);
      recentPrints.push(p);
      if (p.spot !== null && p.spot !== undefined && p.timestamp >= (priceTs[p.symbol] || 0)) {
        livePrices[p.symbol] = p.spot;
        priceTs[p.symbol] = p.timestamp;
      }
      loaded++;
    }
    recentPrints.sort((a, b) => b.timestamp - a.timestamp);
    backfilledSessionDate = today;
    enforceBufferCap();
  } catch (err) {
    console.error('Failed to load persisted prints:', err.message);
  }
  return loaded;
}

function recordPrint(print, { persist = true } = {}) {
  if (!print || !print.id) return false;
  if (seenServerIds.has(print.id)) return false;

  // Only keep prints from the current US/Eastern trading day
  if (print.dateStr && print.dateStr !== formatDateIso(Date.now())) {
    return false;
  }

  // Ignore prints older than the already-established active trading session day
  if (recentPrints.length > 0 && recentPrints[0].dateStr && print.dateStr && print.dateStr < recentPrints[0].dateStr) {
    return false;
  }

  seenServerIds.add(print.id);
  uwClient.rememberId(print.id);

  // Only update live spot price if this print is fairly recent (don't overwrite spot with 9:30 AM backfill)
  if (print.spot !== null && print.spot !== undefined) {
    if (livePrices[print.symbol] === undefined || recentPrints.length === 0 || print.timestamp >= (recentPrints[0]?.timestamp || 0) - 60000) {
      livePrices[print.symbol] = print.spot;
      pendingPrices[print.symbol] = print.spot;
    }
  }

  insertPrintSorted(print);
  pruneToActiveTradingDay();

  // Persist real Unusual Whales prints only (never simulator / test prints)
  if (persist && config.mode !== 'sim' && print.source !== 'test-print') {
    persistPrint(print);
  }

  pendingPrintBatch.push(print);
  if (pendingPrintBatch.length >= 250) flushBatches();
  return true;
}

/**
 * Build the init payload for a browser: everything if it fits, otherwise
 * prioritize prints that pass the current volume threshold (newest first).
 */
function getInitPrints() {
  if (recentPrints.length <= INIT_SEND_CAP) return recentPrints;
  const out = [];
  for (const p of recentPrints) {
    if (passesThreshold(p)) {
      out.push(p);
      if (out.length >= INIT_SEND_CAP) break;
    }
  }
  return out;
}

const WS_INIT_CAP = 300;
function getWsInitPrints() {
  const out = [];
  const activeSymbols = new Set((config.portfolio || []).map(p => p.symbol));
  if (config.scope === 'symbol' && config.focusedSymbol) {
    activeSymbols.add(config.focusedSymbol);
  }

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

  if (out.length < WS_INIT_CAP) {
    for (const p of recentPrints) {
      if (!out.some(x => x.id === p.id)) {
        out.push(p);
        if (out.length >= WS_INIT_CAP) break;
      }
    }
    out.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }
  return out;
}

// Wire Unusual Whales live client
if (process.env.UW_API_KEY) {
  uwClient.setApiKey(process.env.UW_API_KEY);
}

function getDesiredSymbols() {
  const subSet = new Set();
  if (config.scope === 'symbol' && config.focusedSymbol) {
    subSet.add(config.focusedSymbol);
  }
  const activeSymbols = (config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol);
  for (const s of activeSymbols) subSet.add(s);
  return Array.from(subSet);
}

function syncUwConfig() {
  uwClient.configure({
    mode: config.mode,
    wsChannelMode: config.wsChannelMode,
    scope: config.scope,
    symbols: getDesiredSymbols(),
    restPollIntervalMs: config.restPollIntervalMs
  });
}

/**
 * Backfill recent option trades (default: last `backfillLookbackMinutes`, current ET day only)
 * for active symbols. `lookbackMs` overrides the window (used for restart/reconnect gap fills).
 */
async function ensureDayBackfill({ symbols = null, force = false, lookbackMs = null } = {}) {
  if (config.mode === 'sim' || !uwClient.getStatus().hasApiKey) {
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
    const defaultLookbackMs = Math.max(1, Number(config.backfillLookbackMinutes) || 60) * 60000;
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

uwClient.on('price', ({ symbol, price }) => {
  livePrices[symbol] = price;
  pendingPrices[symbol] = price;
});

uwClient.on('status', (status) => {
  broadcast({ type: 'status', status });
});

// After a live-feed dropout, fetch only the missed window (plus a small overlap) for active symbols
uwClient.on('reconnected', ({ disconnectedAt }) => {
  if (!disconnectedAt) return;
  const gapMs = Date.now() - disconnectedAt + 10000;
  console.log(`Live feed reconnected — gap-filling ${Math.round(gapMs / 1000)}s of missed trades`);
  ensureDayBackfill({ force: true, lookbackMs: gapMs }).catch(() => {});
});

// Simulator loop (only active when config.mode === 'sim')
let simTimer = null;
function runSimLoop() {
  clearTimeout(simTimer);
  simTimer = setTimeout(() => {
    if (config.mode === 'sim') {
      const p = simulator.generatePrint(config);
      recordPrint(p);
    }
    runSimLoop();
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
      'Cache-Control': 'no-store'
    });
    res.end(compressed);
  } else {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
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
        status: uwClient.getStatus(),
        prices: livePrices,
        prints: getInitPrints()
      }, req);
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

      broadcast({ type: 'config', config, status: uwClient.getStatus() });
      return sendJson(res, 200, { config, status: uwClient.getStatus() });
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

      const { fetched, added, error } = await ensureDayBackfill({
        symbols: targetSymbols,
        force: true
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

    if (pathname === '/api/clear' && req.method === 'POST') {
      recentPrints.length = 0;
      pendingPrintBatch.length = 0;
      seenServerIds.clear();
      uwClient.seenIds.clear();
      backfilledMinThresh.clear();
      try {
        if (printsStream) { printsStream.end(); printsStream = null; printsStreamDate = ''; }
        const todayFile = printsFileFor(formatDateIso(Date.now()));
        if (fs.existsSync(todayFile)) fs.truncateSync(todayFile, 0);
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
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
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

setInterval(flushBatches, 120);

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
    prices: livePrices,
    prints: getWsInitPrints()
  }));
});

syncUwConfig();
if (config.mode !== 'sim') {
  const loaded = loadPersistedPrints();
  if (loaded > 0 && recentPrints.length > 0) {
    // Only fetch what we missed while the server was down (current ET day only)
    const gapMs = Date.now() - recentPrints[0].timestamp + 10000;
    console.log(`Restored ${loaded.toLocaleString()} prints from today's saved tape; gap-filling ${Math.round(gapMs / 1000)}s`);
    ensureDayBackfill({ lookbackMs: gapMs, force: true }).catch(() => {});
  } else {
    ensureDayBackfill({ force: true }).catch(() => {});
  }
}
runSimLoop();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Options Ticker listening on http://localhost:${PORT}`);
  console.log(`Feed mode: ${config.mode} | API Key configured: ${Boolean(process.env.UW_API_KEY)}`);
});
