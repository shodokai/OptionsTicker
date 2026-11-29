import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { UnusualWhalesClient } from './lib/uwClient.js';
import { FlowSimulator } from './lib/simulator.js';
import { sanitizeSymbol, formatTimeMs } from './lib/normalizer.js';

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

const DEFAULT_CONFIG = {
  defaultVolume: 100,
  volumeBasis: 'size', // 'size' | 'volume'
  scope: 'portfolio',  // 'portfolio' | 'all'
  wsChannelMode: 'both', // 'option_trades' | 'flow-alerts' | 'both'
  mode: process.env.DEFAULT_FEED_MODE || (process.env.UW_API_KEY ? 'ws' : 'sim'),
  restPollIntervalMs: 5000,
  portfolio: [
    { symbol: 'NVDA', volumeOverride: 250, enabled: true },
    { symbol: 'SPY',  volumeOverride: 500, enabled: true },
    { symbol: 'AAPL', volumeOverride: null, enabled: true },
    { symbol: 'TSLA', volumeOverride: 200, enabled: true },
    { symbol: 'QQQ',  volumeOverride: 300, enabled: true },
    { symbol: 'MSFT', volumeOverride: null, enabled: true },
    { symbol: 'META', volumeOverride: null, enabled: true },
    { symbol: 'AMZN', volumeOverride: null, enabled: true }
  ]
};

function loadConfig() {
  try {
    if (!fs.existsSync(PORTFOLIO_FILE)) return structuredClone(DEFAULT_CONFIG);
    const raw = JSON.parse(fs.readFileSync(PORTFOLIO_FILE, 'utf8'));
    const merged = {
      ...structuredClone(DEFAULT_CONFIG),
      ...raw
    };
    if (Array.isArray(raw.portfolio)) {
      merged.portfolio = sanitizePortfolio(raw.portfolio);
    }
    return merged;
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

function sanitizePortfolio(list) {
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
  const activeSymbols = config.portfolio.filter(p => p.enabled !== false).map(p => p.symbol);
  uwClient.configure({
    mode: config.mode,
    wsChannelMode: config.wsChannelMode,
    scope: config.scope,
    symbols: activeSymbols,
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

// Seed initial simulated ticks only when starting in sim mode
if (config.mode === 'sim') {
  const now = Date.now();
  for (let i = 20; i >= 1; i--) {
    const p = simulator.generatePrint(config);
    p.timestamp = now - i * 1100 - Math.floor(Math.random() * 900);
    p.timeStr = formatTimeMs(p.timestamp);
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

      if (body.defaultVolume !== undefined) {
        next.defaultVolume = Math.max(0, Math.floor(Number(body.defaultVolume) || 0));
      }
      if (body.volumeBasis && ['size', 'volume'].includes(body.volumeBasis)) {
        next.volumeBasis = body.volumeBasis;
      }
      if (body.scope && ['portfolio', 'all'].includes(body.scope)) {
        next.scope = body.scope;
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
      if (Array.isArray(body.portfolio)) {
        next.portfolio = sanitizePortfolio(body.portfolio);
      }

      config = next;
      saveConfig(config);
      syncUwConfig();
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
      const targetSymbols = Array.isArray(body.symbols) && body.symbols.length > 0
        ? body.symbols.map(sanitizeSymbol).filter(Boolean)
        : activeSymbols;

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
