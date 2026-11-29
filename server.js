import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { UnusualWhalesClient } from './lib/uwClient.js';
import { FlowSimulator } from './lib/simulator.js';
import {
  sanitizeSymbol,
  sanitizePortfolio,
  normalizeWatchlistsState,
  formatTimeMs,
  formatDateIso
} from './lib/normalizer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const PORTFOLIO_FILE = path.join(DATA_DIR, 'portfolio.json');
const ENV_FILE = path.join(__dirname, '.env');

const PORT = Number(process.env.PORT || 3000);
const MAX_BUFFER = 600;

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
  activeWatchlistId: 'wl_main',
  watchlists: [
    {
      id: 'wl_main',
      name: 'Main Watchlist',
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
const recentPrints = [];
const livePrices = {};
const uwClient = new UnusualWhalesClient();
const simulator = new FlowSimulator();

// Outbound batching queues to keep browser responsive under high OPRA throughput
let pendingPrintBatch = [];
let pendingPrices = {};

function recordPrint(print) {
  if (print.spot !== null && print.spot !== undefined) {
    livePrices[print.symbol] = print.spot;
    pendingPrices[print.symbol] = print.spot;
  }
  recentPrints.unshift(print);
  if (recentPrints.length > MAX_BUFFER) recentPrints.pop();
  pendingPrintBatch.push(print);
  if (pendingPrintBatch.length >= 60) flushBatches();
}

// Wire Unusual Whales live client
if (process.env.UW_API_KEY) {
  uwClient.setApiKey(process.env.UW_API_KEY);
}

function syncUwConfig() {
  const activeSymbols = (config.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol);
  const subSet = new Set(activeSymbols);
  if (config.scope === 'symbol' && config.focusedSymbol) {
    subSet.add(config.focusedSymbol);
  }
  uwClient.configure({
    mode: config.mode,
    wsChannelMode: config.wsChannelMode,
    scope: config.scope,
    symbols: Array.from(subSet),
    restPollIntervalMs: config.restPollIntervalMs
  });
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

function seedSimulatedPrintsForSymbols(symbols, countPerSym = 4) {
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
      p.timestamp = now - step * 320;
      p.timeStr = formatTimeMs(p.timestamp);
      p.dateStr = formatDateIso(p.timestamp);
      recordPrint(p);
    }
  }
}

// Seed initial simulated ticks only when starting in sim mode
if (config.mode === 'sim') {
  const now = Date.now();
  for (let i = 20; i >= 1; i--) {
    const p = simulator.generatePrint(config);
    p.timestamp = now - i * 1100 - Math.floor(Math.random() * 900);
    p.timeStr = formatTimeMs(p.timestamp);
    p.dateStr = formatDateIso(p.timestamp);
    recentPrints.unshift(p);
    livePrices[p.symbol] = p.spot;
  }
}

// HTTP Helpers
function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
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
      } catch (err) {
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
        prints: recentPrints.slice(0, 300)
      });
    }

    if (pathname === '/api/config' && req.method === 'PUT') {
      const body = await readJsonBody(req);
      const next = { ...config };
      const prevWatchlistId = config.activeWatchlistId;
      const prevFocused = config.focusedSymbol;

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
          seedSimulatedPrintsForSymbols([config.focusedSymbol], 6);
          flushBatches();
        } else if (config.activeWatchlistId !== prevWatchlistId) {
          const activeSyms = config.portfolio.filter(p => p.enabled !== false).map(p => p.symbol);
          seedSimulatedPrintsForSymbols(activeSyms.slice(0, 6), 3);
          flushBatches();
        }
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

      broadcast({ type: 'config', config, status: uwClient.getStatus() });
      return sendJson(res, 200, { ok: true, config, status: uwClient.getStatus() });
    }

    if (pathname === '/api/reconnect' && req.method === 'POST') {
      uwClient.reconnectNow();
      return sendJson(res, 200, { ok: true, status: uwClient.getStatus() });
    }

    if (pathname === '/api/backfill' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const source = body.source === 'recent-flows' ? 'recent-flows' : 'flow-alerts';
      const activeSymbols = config.portfolio.filter(p => p.enabled !== false).map(p => p.symbol);
      const defaultTargets = (config.scope === 'symbol' && config.focusedSymbol)
        ? [config.focusedSymbol]
        : activeSymbols;
      const targetSymbols = Array.isArray(body.symbols) && body.symbols.length > 0
        ? body.symbols.map(sanitizeSymbol).filter(Boolean)
        : defaultTargets;

      const rows = await uwClient.backfill({
        symbols: targetSymbols,
        limit: Number(body.limit || 100),
        source
      });

      let added = 0;
      const inserted = [];
      for (let i = rows.length - 1; i >= 0; i--) {
        const p = rows[i];
        if (uwClient.rememberId(p.id)) {
          recordPrint(p);
          inserted.push(p);
          added++;
        }
      }
      flushBatches();
      return sendJson(res, 200, { ok: true, fetched: rows.length, added, status: uwClient.getStatus() });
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
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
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
    prints: recentPrints.slice(0, 300)
  }));
});

syncUwConfig();
runSimLoop();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Options Ticker listening on http://localhost:${PORT}`);
  console.log(`Feed mode: ${config.mode} | API Key configured: ${Boolean(process.env.UW_API_KEY)}`);
});
