import EventEmitter from 'node:events';
import WebSocket from 'ws';
import {
  normalizeOptionTrade,
  normalizeFlowAlert,
  sanitizeSymbol,
  formatDateIso,
  getActiveSessionDate,
  isOptionsMarketOpen,
  getEtSessionEndMs,
  parseOsiSymbol,
  computeDte,
  isStandardMonthlyExpiry,
  normalizeNewsItem
} from './normalizer.js';

const UW_WS_BASE = 'wss://api.unusualwhales.com/socket';
const UW_REST_BASE = 'https://api.unusualwhales.com';
const USER_AGENT = 'uw-options-ticker/1.0 (Node.js)';

export class UnusualWhalesClient extends EventEmitter {
  constructor() {
    super();
    this.apiKey = '';
    this.mode = 'sim'; // 'ws' | 'rest' | 'sim'
    this.wsChannelMode = 'both'; // 'option_trades' | 'flow-alerts' | 'both'
    this.scope = 'watchlist'; // 'watchlist' | 'symbol'
    this.symbols = [];
    this.extraPriceSymbols = new Set();
    this.optionsWatchSymbols = new Set();

    this.ws = null;
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error'
    this.lastError = null;
    this.joinedChannels = new Set();
    this.confirmedChannels = new Set();

    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.restPollTimer = null;
    this.restPollIntervalMs = 5000;
    this.lastRestNewestSec = null;
    this.paused = false;
    this.seenIds = new Set();
    this.quoteCache = new Map();
    this.fundamentalsCache = new Map();
    this.fundamentalsTabCache = new Map();
    this.expiriesCache = new Map();
    this.chainCache = new Map();
    this.volHistoryCache = new Map();
    this.screenerCache = null;
    this.contractFlowCache = new Map();
    this.newsCache = new Map();

    // Telemetry
    this.msgsTotal = 0;
    this.msgsWindowCount = 0;
    this.msgsPerSec = 0;
    this.lastMessageAt = null;
    this.rateLimitRemaining = null;
    this.rateLimitLimit = null;

    // Global UW REST concurrency limiter (UW caps accounts at 3 concurrent requests; stay <= 2)
    this.maxConcurrentRest = 2;
    this._restQueues = { high: [], normal: [], low: [] };
    this._restActive = 0;
    this._cooldownUntil = 0;

    this.metricsTimer = setInterval(() => {
      this.msgsPerSec = this.msgsWindowCount;
      this.msgsWindowCount = 0;
    }, 1000);
    if (this.metricsTimer?.unref) {
      this.metricsTimer.unref();
    }
  }

  getStatus() {
    return {
      mode: this.mode,
      wsChannelMode: this.wsChannelMode,
      status: this.paused ? 'paused' : (this.mode === 'sim' ? 'simulated' : this.status),
      paused: Boolean(this.paused),
      hasApiKey: Boolean(this.apiKey),
      apiKeyMasked: this.apiKey ? `${'•'.repeat(Math.max(4, this.apiKey.length - 4))}${this.apiKey.slice(-4)}` : null,
      joinedChannels: Array.from(this.joinedChannels),
      confirmedChannels: Array.from(this.confirmedChannels),
      msgsTotal: this.msgsTotal,
      msgsPerSec: this.msgsPerSec,
      lastMessageAt: this.lastMessageAt,
      lastError: this.lastError,
      restPollIntervalMs: this.restPollIntervalMs,
      rateLimitRemaining: this.rateLimitRemaining,
      rateLimitLimit: this.rateLimitLimit
    };
  }

  setApiKey(key) {
    const trimmed = String(key || '').trim();
    const changed = trimmed !== this.apiKey;
    this.apiKey = trimmed;
    if (changed && this.mode === 'ws') {
      this.reconnectNow();
    }
    this.emitStatus();
  }

  configure({ mode, wsChannelMode, scope, symbols, restPollIntervalMs } = {}) {
    let needsWsReconnect = false;
    let needsChannelSync = false;

    if (mode && ['ws', 'rest', 'sim'].includes(mode) && mode !== this.mode) {
      this.mode = mode;
      needsWsReconnect = true;
    }

    if (wsChannelMode && ['option_trades', 'flow-alerts', 'both'].includes(wsChannelMode) && wsChannelMode !== this.wsChannelMode) {
      this.wsChannelMode = wsChannelMode;
      needsChannelSync = true;
    }

    if (scope && ['watchlist', 'symbol', 'portfolio'].includes(scope) && scope !== this.scope) {
      this.scope = scope === 'portfolio' ? 'watchlist' : scope;
      needsChannelSync = true;
    }

    if (Array.isArray(symbols)) {
      const normalized = Array.from(new Set(symbols.map(sanitizeSymbol).filter(Boolean))).sort();
      const prev = this.symbols.join(',');
      const next = normalized.join(',');
      if (prev !== next) {
        this.symbols = normalized;
        this.symbolSet = new Set(normalized);
        needsChannelSync = true;
      }
    }

    if (typeof restPollIntervalMs === 'number' && restPollIntervalMs >= 2000) {
      this.restPollIntervalMs = Math.min(60000, Math.round(restPollIntervalMs));
      if (this.mode === 'rest') this.startRestPolling();
    }

    if (needsWsReconnect) {
      this.startActiveMode();
    } else if (needsChannelSync && this.mode === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.syncChannels();
    }

    this.emitStatus();
  }

  setExtraPriceSymbols(symbols = []) {
    const next = new Set();
    if (Array.isArray(symbols)) {
      for (const s of symbols) {
        const clean = sanitizeSymbol(s);
        if (clean) next.add(clean);
      }
    }
    this.extraPriceSymbols = next;
  }

  pause() {
    this.paused = true;
    this.stopWs();
    this.stopRestPolling();
    this.status = 'paused';
    this.emitStatus();
  }

  resume() {
    this.paused = false;
    this.reconnectAttempts = 0;
    this.startActiveMode();
  }

  startActiveMode() {
    this.stopWs();
    this.stopRestPolling();
    this.lastError = null;

    if (this.paused) {
      this.status = 'paused';
      this.emitStatus();
      return;
    }

    if (this.mode === 'sim') {
      this.status = 'simulated';
      this.emitStatus();
      return;
    }

    if (!this.apiKey) {
      this.status = 'error';
      this.lastError = 'No Unusual Whales API key configured. Open Connection Settings to add your API token.';
      this.emitStatus();
      return;
    }

    if (this.mode === 'ws') {
      this.connectWs();
    } else if (this.mode === 'rest') {
      this.startRestPolling();
    }
  }

  reconnectNow() {
    this.reconnectAttempts = 0;
    this.startActiveMode();
  }

  setOptionsWatchSymbols(symbols = []) {
    const next = new Set(
      (Array.isArray(symbols) ? symbols : [])
        .map(sanitizeSymbol)
        .filter(Boolean)
    );
    const sameSize = next.size === this.optionsWatchSymbols.size;
    let changed = !sameSize;
    if (!changed) {
      for (const s of next) {
        if (!this.optionsWatchSymbols.has(s)) { changed = true; break; }
      }
    }
    if (!changed) return;
    this.optionsWatchSymbols = next;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.syncChannels();
    }
  }

  computeDesiredChannels() {
    const desired = new Set();

    // Subscribe once to global `price` channel for live spot prices (recommended by UW docs)
    desired.add('price');
    // Subscribe to global `news` channel for real-time headlines
    desired.add('news');

    if (this.wsChannelMode === 'flow-alerts' || this.wsChannelMode === 'both') {
      desired.add('flow-alerts');
    }

    if (this.wsChannelMode === 'option_trades' || this.wsChannelMode === 'both') {
      for (const sym of this.symbols) {
        desired.add(`option_trades:${sym}`);
      }
    }

    // On-demand live Options Chain channels: only joined while at least one client has the Options tab open
    if (this.optionsWatchSymbols.size > 0) {
      desired.add('contract_screener');
      for (const sym of this.optionsWatchSymbols) {
        desired.add(`greeks:${sym}`);
        desired.add(`iv_term_structure:${sym}`);
        desired.add(`option_trades:${sym}`);
      }
    }

    return desired;
  }

  connectWs() {
    this.stopWs();
    if (!this.apiKey) return;

    this.status = this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting';
    this.emitStatus();

    const url = `${UW_WS_BASE}?token=${encodeURIComponent(this.apiKey)}`;
    const ws = new WebSocket(url, {
      headers: {
        'User-Agent': USER_AGENT
      },
      handshakeTimeout: 15000
    });

    this.ws = ws;

    ws.on('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempts = 0;
      this.status = 'connected';
      this.lastError = null;
      this.joinedChannels.clear();
      this.confirmedChannels.clear();
      this.syncChannels();
      this.emitStatus();
      ws._uwAlive = true;
      clearInterval(this._wsHeartbeatTimer);
      this._wsHeartbeatTimer = setInterval(() => {
        if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) {
          clearInterval(this._wsHeartbeatTimer);
          this._wsHeartbeatTimer = null;
          return;
        }
        if (ws._uwAlive === false) {
          console.warn('[UW] Upstream WebSocket heartbeat timeout — terminating stale socket to reconnect');
          clearInterval(this._wsHeartbeatTimer);
          this._wsHeartbeatTimer = null;
          try { ws.terminate(); } catch { /* ignore */ }
          return;
        }
        ws._uwAlive = false;
        try { ws.ping(); } catch { /* ignore */ }
      }, 30000);
      if (this.lastDisconnectAt) {
        const disconnectedAt = this.lastDisconnectAt;
        this.lastDisconnectAt = null;
        this.emit('reconnected', { disconnectedAt });
      }
    });

    ws.on('pong', () => {
      if (this.ws !== ws) return;
      ws._uwAlive = true;
    });

    ws.on('message', (data) => {
      if (this.ws !== ws) return;
      ws._uwAlive = true;
      this.handleWsMessage(data);
    });

    ws.on('unexpected-response', (_req, res) => {
      if (this.ws !== ws) return;
      const code = res.statusCode;
      this.status = 'error';
      if (code === 401) {
        this.lastError = 'HTTP 401 Unauthorized — Verify your Unusual Whales API token (UUID format).';
      } else if (code === 403) {
        this.lastError = 'HTTP 403 Forbidden — WebSocket streaming requires the Unusual Whales Advanced API tier. You can switch to REST Polling mode for Starter/Basic plans.';
      } else {
        this.lastError = `WebSocket handshake rejected (HTTP ${code}).`;
      }
      this.emitStatus();
      try { ws.terminate(); } catch { /* ignore */ }
    });

    ws.on('error', (err) => {
      if (this.ws !== ws) return;
      if (!this.lastError) {
        this.lastError = `WebSocket error: ${err.message}`;
      }
      this.emitStatus();
    });

    ws.on('close', (code, reasonBuf) => {
      if (this.ws !== ws) return;
      clearInterval(this._wsHeartbeatTimer);
      this._wsHeartbeatTimer = null;
      const reason = reasonBuf ? reasonBuf.toString('utf8') : '';
      this.ws = null;
      if (!this.lastDisconnectAt) this.lastDisconnectAt = this.lastMessageAt || Date.now();
      this.joinedChannels.clear();
      this.confirmedChannels.clear();

      if (this.mode !== 'ws') {
        this.status = 'disconnected';
        this.emitStatus();
        return;
      }

      // Do not auto-reconnect endlessly on auth/tier failures
      if (this.lastError && (this.lastError.includes('401') || this.lastError.includes('403'))) {
        this.status = 'error';
        this.emitStatus();
        return;
      }

      this.status = 'reconnecting';
      if (code !== 1000 && !this.lastError) {
        this.lastError = `Connection closed (code ${code}${reason ? `: ${reason}` : ''}). Reconnecting...`;
      }
      this.emitStatus();
      this.scheduleReconnect();
    });
  }

  scheduleReconnect() {
    clearTimeout(this.reconnectTimer);
    const delayMs = Math.min(30000, 2000 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      if (this.mode === 'ws' && this.apiKey) {
        this.connectWs();
      }
    }, delayMs);
  }

  syncChannels() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const desired = this.computeDesiredChannels();

    // Leave removed channels
    for (const ch of Array.from(this.joinedChannels)) {
      if (!desired.has(ch)) {
        try {
          this.ws.send(JSON.stringify({ channel: ch, msg_type: 'leave' }));
        } catch { /* ignore */ }
        this.joinedChannels.delete(ch);
        this.confirmedChannels.delete(ch);
      }
    }

    // Join newly added channels
    for (const ch of desired) {
      if (!this.joinedChannels.has(ch)) {
        try {
          this.ws.send(JSON.stringify({ channel: ch, msg_type: 'join' }));
          this.joinedChannels.add(ch);
        } catch { /* ignore */ }
      }
    }

    this.emitStatus();
  }

  handleWsMessage(rawData) {
    if (this.paused) return;
    let parsed;
    try {
      parsed = JSON.parse(rawData.toString('utf8'));
    } catch {
      return;
    }

    if (!Array.isArray(parsed) || parsed.length < 2) return;
    const [channel, payload] = parsed;
    if (!channel || !payload || typeof payload !== 'object') return;

    // Handle join/leave status acknowledgements: ["option_trades:SPY", { response: {}, status: "ok" }]
    if ('status' in payload && 'response' in payload) {
      if (payload.status === 'ok') {
        if (this.joinedChannels.has(channel)) {
          this.confirmedChannels.add(channel);
          this.emitStatus();
        }
      } else if (payload.status === 'error') {
        this.lastError = `Channel ${channel}: ${JSON.stringify(payload.response)}`;
        this.emitStatus();
      }
      return;
    }

    this.msgsTotal++;
    this.msgsWindowCount++;
    this.lastMessageAt = Date.now();

    if (channel === 'price' || channel.startsWith('price:')) {
      const sym = sanitizeSymbol(payload.ticker);
      const allowedPrice = !this.symbolSet || this.symbolSet.size === 0
        || this.symbolSet.has(sym)
        || this.extraPriceSymbols.has(sym)
        || this.optionsWatchSymbols.has(sym);
      if (!sym || !allowedPrice) return;
      const price = Number(payload.close ?? payload.price ?? payload.last);
      const prevCloseRaw = payload.prev_close ?? payload.prevClose;
      const prevClose = prevCloseRaw !== undefined && prevCloseRaw !== null && prevCloseRaw !== '' ? Number(prevCloseRaw) : null;
      if (Number.isFinite(price)) {
        this.emit('price', {
          symbol: sym,
          price,
          prevClose: Number.isFinite(prevClose) && prevClose > 0 ? prevClose : null,
          time: payload.time,
          vol: payload.vol
        });
      }
      return;
    }

    if (channel === 'news') {
      const item = normalizeNewsItem(payload, 'uw:ws');
      if (item && this.rememberId(item.id)) {
        this.emit('news', item);
      }
      return;
    }

    if (channel === 'greeks' || channel.startsWith('greeks:')) {
      const sym = sanitizeSymbol(payload.ticker || (channel.includes(':') ? channel.split(':')[1] : ''));
      if (!sym || !this.optionsWatchSymbols.has(sym)) return;
      const osi = payload.option_symbol || null;
      const parsedOsi = osi ? parseOsiSymbol(osi) : null;
      const expiry = payload.expiry || parsedOsi?.expiry || null;
      const strike = Number(payload.strike ?? parsedOsi?.strike);
      const optTypeRaw = String(payload.option_type || parsedOsi?.type || '').toUpperCase();
      const type = optTypeRaw.startsWith('C') ? 'CALL' : (optTypeRaw.startsWith('P') ? 'PUT' : null);
      if (!expiry || !Number.isFinite(strike) || !type) return;
      const toNum = (x) => {
        if (x === null || x === undefined || x === '') return undefined;
        const n = Number(x);
        return Number.isFinite(n) ? n : undefined;
      };
      const rawIv = toNum(payload.volatility);
      const delta = toNum(payload.delta);
      const gamma = toNum(payload.gamma);
      const theta = toNum(payload.theta);
      const vega = toNum(payload.vega);
      const rho = toNum(payload.rho);
      const charm = toNum(payload.charm);
      const vanna = toNum(payload.vanna);
      const theo = toNum(payload.theo);
      const patch = { symbol: sym, optionSymbol: osi, expiry, strike, type };
      if (rawIv !== undefined) patch.iv = Number((rawIv * 100).toFixed(2));
      if (delta !== undefined) patch.delta = Number(delta.toFixed(4));
      if (gamma !== undefined) patch.gamma = Number(gamma.toFixed(4));
      if (theta !== undefined) patch.theta = Number(theta.toFixed(4));
      if (vega !== undefined) patch.vega = Number(vega.toFixed(4));
      if (rho !== undefined) patch.rho = Number(rho.toFixed(4));
      if (charm !== undefined) patch.charm = Number(charm.toFixed(4));
      if (vanna !== undefined) patch.vanna = Number(vanna.toFixed(4));
      if (theo !== undefined) patch.theo = Number(theo.toFixed(2));
      this.emit('options-quote', patch);
      return;
    }

    if (channel === 'iv_term_structure' || channel.startsWith('iv_term_structure:')) {
      const sym = sanitizeSymbol(payload.ticker || (channel.includes(':') ? channel.split(':')[1] : ''));
      if (!sym || !this.optionsWatchSymbols.has(sym) || !payload.expiry) return;
      const vol = Number(payload.volatility);
      const impliedMove = Number(payload.implied_move);
      const impliedMovePct = Number(payload.implied_move_perc);
      if (!Number.isFinite(vol) || vol <= 0) return;
      this.emit('options-term', {
        symbol: sym,
        expiry: String(payload.expiry),
        atmIv: Number((vol * 100).toFixed(2)),
        impliedMove: Number.isFinite(impliedMove) ? Number(impliedMove.toFixed(2)) : undefined,
        impliedMovePct: Number.isFinite(impliedMovePct) ? Number((impliedMovePct * 100).toFixed(2)) : undefined
      });
      return;
    }

    if (channel === 'contract_screener') {
      const osi = payload.option_symbol;
      if (!osi || this.optionsWatchSymbols.size === 0) return;
      const parsedOsi = parseOsiSymbol(osi);
      if (!parsedOsi || !parsedOsi.root || !parsedOsi.expiry || parsedOsi.strike === null) return;
      const sym = sanitizeSymbol(parsedOsi.root);
      if (!this.optionsWatchSymbols.has(sym)) return;
      const toNum = (x) => {
        if (x === null || x === undefined || x === '') return undefined;
        const n = Number(x);
        return Number.isFinite(n) ? n : undefined;
      };
      const patch = {
        symbol: sym,
        optionSymbol: osi,
        expiry: parsedOsi.expiry,
        strike: parsedOsi.strike,
        type: parsedOsi.type
      };
      const bid = toNum(payload.bid);
      const ask = toNum(payload.ask);
      const last = toNum(payload.close);
      const highPrice = toNum(payload.high);
      const lowPrice = toNum(payload.low);
      const avgPrice = toNum(payload.avg_price);
      const volume = toNum(payload.volume);
      const oi = toNum(payload.open_interest);
      const prevOi = toNum(payload.prev_oi);
      const askVol = toNum(payload.ask_side_volume);
      const bidVol = toNum(payload.bid_side_volume);
      const sweepVol = toNum(payload.sweep_volume);
      const multiVol = toNum(payload.multileg_volume);
      const premium = toNum(payload.premium);
      const rawIv = toNum(payload.iv);
      const delta = toNum(payload.delta);
      const gamma = toNum(payload.gamma);
      const theta = toNum(payload.theta);
      const vega = toNum(payload.vega);
      if (bid !== undefined) patch.bid = Number(bid.toFixed(2));
      if (ask !== undefined) patch.ask = Number(ask.toFixed(2));
      if (last !== undefined) patch.last = Number(last.toFixed(2));
      if (highPrice !== undefined) patch.highPrice = Number(highPrice.toFixed(2));
      if (lowPrice !== undefined) patch.lowPrice = Number(lowPrice.toFixed(2));
      if (avgPrice !== undefined) patch.avgPrice = Number(avgPrice.toFixed(2));
      if (volume !== undefined) patch.volume = volume;
      if (oi !== undefined) patch.oi = oi;
      if (oi !== undefined && prevOi !== undefined) patch.oiChg = oi - prevOi;
      if (askVol !== undefined) patch.askVol = askVol;
      if (bidVol !== undefined) patch.bidVol = bidVol;
      if (sweepVol !== undefined) patch.sweepVol = sweepVol;
      if (multiVol !== undefined) patch.multiVol = multiVol;
      if (premium !== undefined) patch.premium = premium;
      if (rawIv !== undefined) patch.iv = Number((rawIv * 100).toFixed(2));
      if (delta !== undefined) patch.delta = Number(delta.toFixed(4));
      if (gamma !== undefined) patch.gamma = Number(gamma.toFixed(4));
      if (theta !== undefined) patch.theta = Number(theta.toFixed(4));
      if (vega !== undefined) patch.vega = Number(vega.toFixed(4));
      this.emit('options-quote', patch);
      return;
    }

    if (channel === 'flow-alerts') {
      const alert = normalizeFlowAlert(payload, 'uw:flow-alerts');
      if (alert && (this.symbols.length === 0 || this.symbols.includes(alert.symbol)) && this.rememberId(alert.id)) {
        this.emit('alert', alert);
        if (this.wsChannelMode === 'flow-alerts') {
          this.emit('print', alert);
        }
      }
      return;
    }

    if (channel === 'option_trades' || channel.startsWith('option_trades:')) {
      const print = normalizeOptionTrade(payload, 'uw:option_trades');
      if (print && this.optionsWatchSymbols.has(print.symbol)) {
        const osi = print.optionSymbol || payload.option_symbol || null;
        const parsedOsi = osi ? parseOsiSymbol(osi) : null;
        const expiryIso = print.expiryIso || parsedOsi?.expiry || null;
        const strike = Number.isFinite(print.strike) ? print.strike : parsedOsi?.strike;
        const rawType = String(print.type || parsedOsi?.type || '').toUpperCase();
        const type = rawType.startsWith('C') ? 'CALL' : (rawType.startsWith('P') ? 'PUT' : null);
        const patch = {
          symbol: print.symbol,
          optionSymbol: osi,
          expiry: expiryIso,
          strike,
          type
        };
        if (Number.isFinite(print.bid)) patch.bid = Number(print.bid.toFixed(2));
        if (Number.isFinite(print.ask)) patch.ask = Number(print.ask.toFixed(2));
        if (Number.isFinite(print.price) && print.price > 0) patch.last = Number(print.price.toFixed(2));
        if (Number.isFinite(print.size) && print.size > 0) patch.tradeSize = print.size;
        if (Number.isFinite(print.volume) && print.volume > 0) patch.volume = print.volume;
        if (Number.isFinite(print.iv) && print.iv > 0) patch.iv = Number((print.iv > 3 ? print.iv : print.iv * 100).toFixed(2));
        if (patch.expiry && Number.isFinite(patch.strike) && patch.type) {
          this.emit('options-quote', patch);
        }
      }
      if (print && (this.symbols.length === 0 || this.symbols.includes(print.symbol)) && this.rememberId(print.id)) {
        this.emit('print', print);
      }
    }
  }

  rememberId(id) {
    if (this.seenIds.has(id)) return false;
    this.seenIds.add(id);
    if (this.seenIds.size > 15000) {
      // Drop oldest 5000 entries to bound memory
      const iter = this.seenIds.values();
      for (let i = 0; i < 5000; i++) {
        this.seenIds.delete(iter.next().value);
      }
    }
    return true;
  }

  stopWs() {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    clearInterval(this._wsHeartbeatTimer);
    this._wsHeartbeatTimer = null;
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      if (!this.lastDisconnectAt && sock.readyState === WebSocket.OPEN) {
        this.lastDisconnectAt = this.lastMessageAt || Date.now();
      }
      try { sock.close(1000, 'client_stop'); } catch { /* ignore */ }
    }
    this.joinedChannels.clear();
    this.confirmedChannels.clear();
  }

  // --- REST API Backfill & Polling (works on Starter, Basic, and Advanced tiers) ---

  _drainRestQueue() {
    while (this._restActive < this.maxConcurrentRest) {
      const next = this._restQueues.high.shift()
        || this._restQueues.normal.shift()
        || this._restQueues.low.shift();
      if (!next) break;
      this._restActive++;
      Promise.resolve()
        .then(next.fn)
        .then(next.resolve, next.reject)
        .finally(() => {
          this._restActive--;
          this._drainRestQueue();
        });
    }
  }

  _enqueueRest(priority, fn) {
    const lane = (priority === 'high' || priority === 'low') ? priority : 'normal';
    return new Promise((resolve, reject) => {
      this._restQueues[lane].push({ fn, resolve, reject });
      this._drainRestQueue();
    });
  }

  async fetchUwJson(path, params = {}, { priority = 'normal', maxRetries = 3 } = {}) {
    if (!this.apiKey) {
      throw new Error('No Unusual Whales API key configured.');
    }
    const url = new URL(path, UW_REST_BASE);
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v)) {
        v.forEach(item => url.searchParams.append(k, String(item)));
      } else {
        url.searchParams.set(k, String(v));
      }
    }

    return this._enqueueRest(priority, async () => {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const waitCooldown = this._cooldownUntil - Date.now();
        if (waitCooldown > 0) {
          await new Promise(r => setTimeout(r, waitCooldown));
        }

        const res = await fetch(url, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Accept': 'application/json',
            'User-Agent': USER_AGENT
          },
          signal: AbortSignal.timeout(15000)
        });

        const rem = res.headers.get('x-ratelimit-remaining');
        const lim = res.headers.get('x-ratelimit-limit');
        if (rem !== null) this.rateLimitRemaining = Number(rem);
        if (lim !== null) this.rateLimitLimit = Number(lim);

        if (res.status === 429) {
          let bodyText = '';
          try { bodyText = await res.text(); } catch { /* ignore */ }
          if (attempt < maxRetries) {
            const retryAfterSec = Number(res.headers.get('retry-after'));
            const baseMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? retryAfterSec * 1000
              : 700 * Math.pow(2, attempt);
            const jitterMs = Math.floor(Math.random() * 450);
            const backoffMs = Math.min(10000, baseMs + jitterMs);
            this._cooldownUntil = Math.max(this._cooldownUntil, Date.now() + backoffMs);
            await new Promise(r => setTimeout(r, backoffMs));
            continue;
          }
          throw new Error(`HTTP 429 Rate Limited — ${bodyText || 'Slow down requests or check daily quota.'}`);
        }

        if (!res.ok) {
          let bodyText = '';
          try { bodyText = await res.text(); } catch { /* ignore */ }
          if (res.status === 401) {
            throw new Error('HTTP 401 Unauthorized — Check your Unusual Whales API key (must be a valid UUID token).');
          }
          if (res.status === 403) {
            throw new Error(`HTTP 403 Forbidden — Your Unusual Whales subscription tier does not include ${path}.`);
          }
          throw new Error(`HTTP ${res.status} from ${path}: ${bodyText.slice(0, 180)}`);
        }

        return res.json();
      }
    });
  }

  /**
   * Backfill option trades for a symbol from the last `lookbackMs` (default 1 hour),
   * restricted to the current US/Eastern calendar day so we never pull prior sessions.
   * Returns [] when no trades exist today (weekends / pre-market) without extra API calls.
   */
  async backfillSymbolDay(sym, { minThreshold = 0, volumeBasis = 'size', maxPages = 4, lookbackMs = 3600000 } = {}) {
    const out = [];
    const nowMs = Date.now();
    const sessionDate = getActiveSessionDate(nowMs);
    const anchorMs = isOptionsMarketOpen(nowMs)
      ? nowMs
      : Math.min(nowMs, getEtSessionEndMs(sessionDate));
    const cutoffMs = anchorMs - lookbackMs;
    let olderThanMs = null;

    try {
      for (let page = 1; page <= maxPages; page++) {
        const params = {
          ticker_symbol: sym,
          limit: 500,
          newer_than: cutoffMs
        };
        if (olderThanMs !== null) {
          params.older_than = olderThanMs;
          if (minThreshold > 1) {
            if (volumeBasis === 'volume') params.min_volume = minThreshold;
            else params.min_size = minThreshold;
          }
        }

        let json;
        try {
          json = await this.fetchUwJson('/api/option-trades', params);
        } catch (err) {
          // UW returns HTTP 400 if the cursor steps outside the latest trading day
          if (String(err.message || '').includes('HTTP 400')) break;
          throw err;
        }

        let rows = Array.isArray(json) ? json : (Array.isArray(json?.data) ? json.data : []);
        let fromFallbackWindow = false;
        if (rows.length === 0 && page === 1) {
          try {
            const widerJson = await this.fetchUwJson('/api/option-trades', {
              ticker_symbol: sym,
              limit: 50
            });
            rows = Array.isArray(widerJson) ? widerJson : (Array.isArray(widerJson?.data) ? widerJson.data : []);
            fromFallbackWindow = true;
          } catch { /* ignore */ }
        }
        if (rows.length === 0) break;

        let pageOldestMs = Infinity;
        for (const row of rows) {
          const norm = normalizeOptionTrade(row, 'uw:option_trades');
          if (!norm) continue;
          if (norm.timestamp < pageOldestMs) pageOldestMs = norm.timestamp;
          if (norm.dateStr === sessionDate && (fromFallbackWindow || norm.timestamp >= cutoffMs)) {
            out.push(norm);
          }
        }

        if (fromFallbackWindow || rows.length < 500 || !Number.isFinite(pageOldestMs) || pageOldestMs <= cutoffMs) {
          break;
        }
        olderThanMs = pageOldestMs - 1;
      }
      return out;
    } catch (err) {
      // Fallback for lower API tiers that may not include /api/option-trades
      if (!String(err.message || '').includes('403')) throw err;
      const fallback = [];
      const [recentRes, alertsRes] = await Promise.allSettled([
        this.fetchUwJson(`/api/stock/${encodeURIComponent(sym)}/flow-recent`),
        this.fetchUwJson('/api/option-trades/flow-alerts', { ticker_symbol: sym, limit: 200 })
      ]);
      if (recentRes.status === 'fulfilled') {
        const arr = Array.isArray(recentRes.value) ? recentRes.value : (recentRes.value?.data || []);
        for (const row of arr) {
          const norm = normalizeOptionTrade(row, 'uw:rest-recent');
          if (norm) fallback.push(norm);
        }
      }
      if (alertsRes.status === 'fulfilled') {
        const arr = Array.isArray(alertsRes.value) ? alertsRes.value : (alertsRes.value?.data || []);
        for (const row of arr) {
          const norm = normalizeFlowAlert(row, 'uw:rest-alerts');
          if (norm) fallback.push(norm);
        }
      }
      return fallback.filter(p => p.timestamp >= cutoffMs && p.dateStr === sessionDate);
    }
  }

  async backfill({
    symbols = [],
    limit = 500,
    newerThanSec = null,
    source = 'day-trades',
    getSymbolThreshold = null,
    volumeBasis = 'size',
    lookbackMs = 3600000
  } = {}) {
    const cleanSymbols = Array.from(new Set(symbols.map(sanitizeSymbol).filter(Boolean)));
    const results = [];

    if ((source === 'day-trades' || source === 'recent-flows') && cleanSymbols.length > 0) {
      // Respect UW's 3-concurrent-request limit (use concurrency 2 to stay well under limit)
      const batchSize = 2;
      const targets = cleanSymbols.slice(0, 100);
      for (let i = 0; i < targets.length; i += batchSize) {
        if (this.rateLimitRemaining !== null && this.rateLimitRemaining < 5) {
          console.warn(`Backfill paused: rate limit remaining is ${this.rateLimitRemaining}`);
          break;
        }
        const chunk = targets.slice(i, i + batchSize);
        const settled = await Promise.allSettled(
          chunk.map(sym => {
            const minThreshold = typeof getSymbolThreshold === 'function' ? Number(getSymbolThreshold(sym) || 0) : 0;
            return this.backfillSymbolDay(sym, { minThreshold, volumeBasis, lookbackMs });
          })
        );
        for (let k = 0; k < settled.length; k++) {
          const item = settled[k];
          if (item.status === 'fulfilled' && Array.isArray(item.value)) {
            for (const norm of item.value) results.push(norm);
          } else if (item.status === 'rejected') {
            console.error(`Backfill failed for ${chunk[k]}:`, item.reason?.message || item.reason);
          }
        }
      }
    } else {
      // Fetch market-wide or single-ticker flow alerts
      const params = { limit: Math.min(200, Math.max(10, limit)) };
      if (cleanSymbols.length === 1) params.ticker_symbol = cleanSymbols[0];
      if (newerThanSec) params.newer_than = newerThanSec;

      const json = await this.fetchUwJson('/api/option-trades/flow-alerts', params);
      const rows = Array.isArray(json) ? json : (Array.isArray(json?.data) ? json.data : []);
      for (const row of rows) {
        const norm = normalizeFlowAlert(row, 'uw:rest-alerts');
        if (norm) results.push(norm);
      }
    }

    // Sort newest first (most recently traded at index 0 -> oldest at end)
    results.sort((a, b) => b.timestamp - a.timestamp);
    return results;
  }

  /**
   * Fetch recent Repeated Hits flow alerts for active symbols (current ET day).
   * Queries per-ticker in batches of 2 so portfolio tickers aren't drowned out by mega-cap market-wide alerts.
   */
  async getFlowAlerts({ symbols = [], limit = 50 } = {}) {
    if (!this.apiKey) return [];
    const cleanSyms = Array.from(new Set((Array.isArray(symbols) ? symbols : []).map(sanitizeSymbol).filter(Boolean)));
    const todayEt = formatDateIso(Date.now());
    const alertsById = new Map();

    if (cleanSyms.length === 0) {
      const json = await this.fetchUwJson('/api/option-trades/flow-alerts', {
        limit: Math.min(200, Math.max(10, Number(limit) || 200)),
        is_repeated_hit: 'true'
      });
      const rows = Array.isArray(json) ? json : (Array.isArray(json?.data) ? json.data : []);
      for (const row of rows) {
        const alert = normalizeFlowAlert(row, 'uw:flow-alerts');
        if (alert && (!alert.dateStr || alert.dateStr === todayEt)) {
          alertsById.set(alert.id, alert);
        }
      }
    } else {
      const perSymLimit = Math.min(100, Math.max(10, Number(limit) || 50));
      for (let i = 0; i < cleanSyms.length; i += 2) {
        const batch = cleanSyms.slice(i, i + 2);
        const settled = await Promise.allSettled(batch.map(sym =>
          this.fetchUwJson('/api/option-trades/flow-alerts', {
            ticker_symbol: sym,
            limit: perSymLimit
          })
        ));
        for (const s of settled) {
          if (s.status !== 'fulfilled') continue;
          const rows = Array.isArray(s.value) ? s.value : (Array.isArray(s.value?.data) ? s.value.data : []);
          for (const row of rows) {
            const alert = normalizeFlowAlert(row, 'uw:flow-alerts');
            if (!alert) continue;
            if (alert.dateStr && alert.dateStr !== todayEt) continue;
            alertsById.set(alert.id, alert);
          }
        }
      }
    }

    const alerts = Array.from(alertsById.values());
    alerts.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    return alerts;
  }

  startRestPolling() {
    this.stopRestPolling();
    if (!this.apiKey) return;

    this.status = 'connecting';
    this.lastError = null;
    this.emitStatus();

    const pollOnce = async () => {
      if (this.mode !== 'rest') return;
      try {
        let rows = [];
        if (this.symbols.length > 0) {
          try {
            const params = {
              ticker_symbol: this.symbols.slice(0, 25).join(','),
              limit: 250
            };
            if (this.lastRestNewestSec) params.newer_than = this.lastRestNewestSec;
            const json = await this.fetchUwJson('/api/option-trades', params);
            const rawArr = Array.isArray(json) ? json : (Array.isArray(json?.data) ? json.data : []);
            for (const r of rawArr) {
              const norm = normalizeOptionTrade(r, 'uw:option_trades');
              if (norm) rows.push(norm);
            }
            rows.sort((a, b) => b.timestamp - a.timestamp);
          } catch (e) {
            if (!String(e.message || '').includes('403')) throw e;
            rows = await this.backfill({
              symbols: this.symbols,
              limit: 100,
              newerThanSec: this.lastRestNewestSec,
              source: 'flow-alerts'
            });
          }
        } else {
          rows = await this.backfill({
            symbols: [],
            limit: 100,
            newerThanSec: this.lastRestNewestSec,
            source: 'flow-alerts'
          });
        }

        this.status = 'connected';
        this.lastError = null;
        this.lastMessageAt = Date.now();

        let emitted = 0;
        for (let i = rows.length - 1; i >= 0; i--) {
          const p = rows[i];
          if (this.rememberId(p.id)) {
            this.msgsTotal++;
            this.msgsWindowCount++;
            this.emit('print', p);
            emitted++;
          }
          const sec = Math.floor(p.timestamp / 1000);
          if (!this.lastRestNewestSec || sec > this.lastRestNewestSec) {
            this.lastRestNewestSec = sec;
          }
        }

        if (emitted === 0 && !this.lastRestNewestSec) {
          this.lastRestNewestSec = Math.floor(Date.now() / 1000) - 60;
        }
        this.emitStatus();
      } catch (err) {
        this.status = 'error';
        this.lastError = err.message;
        this.emitStatus();
      }
    };

    pollOnce();
    this.restPollTimer = setInterval(pollOnce, this.restPollIntervalMs);
  }

  stopRestPolling() {
    if (this.restPollTimer) {
      clearInterval(this.restPollTimer);
      this.restPollTimer = null;
    }
    this.lastRestNewestSec = null;
  }

  async fetchUwJsonSafe(path, params = {}, opts = {}) {
    try {
      return await this.fetchUwJson(path, params, { priority: 'high', ...opts });
    } catch {
      return null;
    }
  }

  /**
   * Lightweight quote + stock-state fetch at low REST priority for hydrating watchlist
   * last traded price (regular, pre-market, after-hours, or last close) and prev_close.
   */
  async getQuickLastQuote(symbol, { forceRefresh = false } = {}) {
    const sym = sanitizeSymbol(symbol);
    if (!sym || !this.apiKey) return null;

    const now = Date.now();
    const fastHit = this.quoteCache.get(sym);
    let fast = (!forceRefresh && fastHit && (now - fastHit.at) < 10000) ? fastHit.data : null;

    if (!fast) {
      const [quoteRes, stateRes] = await Promise.all([
        this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/quote`, {}, { priority: 'low' }),
        this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/stock-state`, {}, { priority: 'low' })
      ]);
      fast = { quoteRes, stateRes, ivRes: fastHit?.data?.ivRes || null };
      if (quoteRes || stateRes) {
        this.quoteCache.set(sym, { at: now, data: fast });
      }
    }

    const qd = fast.quoteRes?.data || null;
    const sd = fast.stateRes?.data || null;
    if (!qd && !sd) return null;

    const toNum = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const last = toNum(qd?.last_trade?.price) ?? toNum(qd?.price) ?? toNum(sd?.close);
    const prevClose = toNum(sd?.prev_close) ?? toNum(qd?.prev_close);
    const change = (last !== null && prevClose !== null) ? Number((last - prevClose).toFixed(2)) : null;

    return { symbol: sym, last, prevClose, change };
  }

  /**
   * Fetch a LiveVol-style quote + IV/HV + sector/earnings/dividend snapshot for a single symbol.
   * Batches requests at max concurrency 2 to stay safely under UW's 3-concurrent-request limit,
   * and caches fundamentals/OHLC for 10 minutes + live quote/IV for 10 seconds.
   */
  async getStockSnapshot(symbol, { forceRefresh = false } = {}) {
    const sym = sanitizeSymbol(symbol);
    if (!sym) throw new Error('Invalid ticker symbol');
    if (!this.apiKey) throw new Error('Unusual Whales API key is not configured');

    const now = Date.now();
    const todayEt = formatDateIso(now);

    const fastHit = this.quoteCache.get(sym);
    const slowHit = this.fundamentalsCache.get(sym);

    let fast = (!forceRefresh && fastHit && (now - fastHit.at) < 10000) ? fastHit.data : null;
    let slow = (!forceRefresh && slowHit && (now - slowHit.at) < 600000) ? slowHit.data : null;

    if (!fast) {
      // Batch 1 (concurrency 2): live NBBO quote + stock-state (prev_close / OHLC)
      const [quoteRes, stateRes] = await Promise.all([
        this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/quote`),
        this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/stock-state`)
      ]);
      // Batch 2 (concurrency 1 or 2): interpolated IV (+ info if slow cache missed)
      let infoRes = null;
      let ivRes = null;
      if (!slow) {
        [ivRes, infoRes] = await Promise.all([
          this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/interpolated-iv`),
          this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/info`)
        ]);
      } else {
        ivRes = await this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/interpolated-iv`);
      }

      fast = { quoteRes, stateRes, ivRes };
      this.quoteCache.set(sym, { at: now, data: fast });

      if (!slow) {
        // Batch 3 (concurrency 2): iv-rank history (for prev IV30 + IVR) + 1d OHLC (for HV10/20/30/60)
        const [ivRankRes, ohlcRes] = await Promise.all([
          this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/iv-rank`),
          this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/ohlc/1d`, { limit: 250 })
        ]);
        // Batch 4 (concurrency 1, only if company pays dividends)
        const infoData = infoRes?.data || null;
        let divRes = null;
        if (!infoData || infoData.has_dividend !== false) {
          divRes = await this.fetchUwJsonSafe(`/api/companies/${encodeURIComponent(sym)}/dividends`);
        }
        slow = { infoRes, ivRankRes, ohlcRes, divRes };
        this.fundamentalsCache.set(sym, { at: now, data: slow });
      }
    } else if (!slow) {
      const [infoRes, ivRankRes] = await Promise.all([
        this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/info`),
        this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/iv-rank`)
      ]);
      const [ohlcRes, divRes] = await Promise.all([
        this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/ohlc/1d`, { limit: 250 }),
        (infoRes?.data?.has_dividend === false)
          ? Promise.resolve(null)
          : this.fetchUwJsonSafe(`/api/companies/${encodeURIComponent(sym)}/dividends`)
      ]);
      slow = { infoRes, ivRankRes, ohlcRes, divRes };
      this.fundamentalsCache.set(sym, { at: now, data: slow });
    }

    const qd = fast.quoteRes?.data || null;
    const sd = fast.stateRes?.data || null;
    const info = slow.infoRes?.data || null;

    if (!qd && !sd && !info) {
      throw new Error(`No quote or profile found for ${sym}`);
    }

    const toNum = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const last = toNum(qd?.last_trade?.price) ?? toNum(sd?.close);
    const prevClose = toNum(sd?.prev_close);
    const change = (last !== null && prevClose !== null) ? Number((last - prevClose).toFixed(4)) : null;
    const changePct = (change !== null && prevClose > 0) ? Number(((change / prevClose) * 100).toFixed(2)) : null;

    const bid = toNum(qd?.quote?.bid?.price);
    const bidSize = toNum(qd?.quote?.bid?.size);
    const ask = toNum(qd?.quote?.ask?.price);
    const askSize = toNum(qd?.quote?.ask?.size);
    const dayVol = toNum(qd?.last_trade?.vol) ?? toNum(sd?.total_volume) ?? toNum(sd?.volume);
    const lastSize = toNum(qd?.last_trade?.size);

    // Interpolated IVs (IV30 / IV60 / IV90)
    const ivRows = Array.isArray(fast.ivRes?.data) ? fast.ivRes.data : [];
    let iv30 = null;
    let iv60 = null;
    let iv90 = null;
    if (ivRows.length > 0) {
      const latestIvDate = ivRows.reduce((max, r) => (r.date && r.date > max ? r.date : max), '');
      const latestRows = latestIvDate ? ivRows.filter(r => r.date === latestIvDate) : ivRows;
      const pickIv = (d) => {
        const row = latestRows.find(r => Number(r.days) === d);
        const v = toNum(row?.volatility);
        return v !== null ? Number((v * 100).toFixed(2)) : null;
      };
      iv30 = pickIv(30);
      iv60 = pickIv(60);
      iv90 = pickIv(90);
    }

    // IV30 change & IV Rank from iv-rank history
    const ivRankRows = Array.isArray(slow.ivRankRes?.data)
      ? [...slow.ivRankRes.data].filter(r => r && r.date).sort((a, b) => String(a.date).localeCompare(String(b.date)))
      : [];
    let iv30Prev = null;
    let ivRank = null;
    if (ivRankRows.length > 0) {
      const latestRow = ivRankRows[ivRankRows.length - 1];
      ivRank = toNum(latestRow.iv_rank_1y);
      if (iv30 === null) {
        const fallbackIv = toNum(latestRow.volatility);
        if (fallbackIv !== null) iv30 = Number((fallbackIv * 100).toFixed(2));
      }
      const prevRow = latestRow.date === todayEt
        ? ivRankRows[ivRankRows.length - 2]
        : (ivRankRows.length >= 2 ? ivRankRows[ivRankRows.length - 2] : null);
      if (prevRow) {
        const pv = toNum(prevRow.volatility);
        if (pv !== null) iv30Prev = Number((pv * 100).toFixed(2));
      }
    }
    const iv30Change = (iv30 !== null && iv30Prev !== null) ? Number((iv30 - iv30Prev).toFixed(2)) : null;
    const iv30ChangePct = (iv30Change !== null && iv30Prev > 0) ? Number(((iv30Change / iv30Prev) * 100).toFixed(2)) : null;

    // Historical Volatility (HV10, HV20, HV30, HV60) from regular-session daily closes
    const ohlcRaw = Array.isArray(slow.ohlcRes?.data) ? slow.ohlcRes.data : [];
    const byDate = new Map();
    for (const bar of ohlcRaw) {
      if (!bar || !bar.date) continue;
      if (bar.market_time && bar.market_time !== 'r') continue;
      const c = toNum(bar.close);
      if (c !== null && c > 0) byDate.set(bar.date, c);
    }
    const sortedCloses = Array.from(byDate.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, close]) => close);

    const hv10 = computeAnnualizedHv(sortedCloses, 10);
    const hv20 = computeAnnualizedHv(sortedCloses, 20);
    const hv30 = computeAnnualizedHv(sortedCloses, 30);
    const hv60 = computeAnnualizedHv(sortedCloses, 60);

    // Earnings
    const earningsDate = info?.next_earnings_date || null;
    const rawAnn = String(info?.announce_time || '').toLowerCase();
    let earningsTime = null;
    if (rawAnn.includes('pre') || rawAnn === 'bmo' || rawAnn.includes('before')) earningsTime = 'BMO';
    else if (rawAnn.includes('post') || rawAnn === 'amc' || rawAnn.includes('after')) earningsTime = 'AMC';
    const earningsConfirmed = typeof info?.next_earnings_confirmed === 'boolean' ? info.next_earnings_confirmed : null;

    // Dividend (prefer earliest upcoming ex_date >= todayEt, else most recent past ex_date)
    const divs = Array.isArray(slow.divRes?.data?.dividends) ? slow.divRes.data.dividends : [];
    const validDivs = divs
      .filter(d => d && d.ex_date && toNum(d.amount) !== null)
      .sort((a, b) => String(a.ex_date).localeCompare(String(b.ex_date)));
    let dividendDate = null;
    let dividendAmount = null;
    let dividendUpcoming = false;
    if (validDivs.length > 0) {
      const upcoming = validDivs.find(d => d.ex_date >= todayEt);
      const chosen = upcoming || validDivs[validDivs.length - 1];
      dividendDate = chosen.ex_date;
      dividendAmount = Number(toNum(chosen.amount).toFixed(2));
      dividendUpcoming = Boolean(upcoming);
    }

    return {
      symbol: sym,
      fullName: info?.full_name || info?.short_name || sym,
      issueType: info?.issue_type || null,
      sector: info?.sector ? String(info.sector).toUpperCase() : (info?.issue_type === 'ETF' ? 'ETF' : null),
      last,
      prevClose,
      change,
      changePct,
      lastSize,
      dayVol,
      open: toNum(sd?.open),
      high: toNum(sd?.high),
      low: toNum(sd?.low),
      bid,
      bidSize,
      ask,
      askSize,
      marketTime: qd?.market_time || sd?.market_time || null,
      quoteTime: qd?.quote?.time || qd?.last_trade?.time || now,
      iv30,
      iv30Prev,
      iv30Change,
      iv30ChangePct,
      iv60,
      iv90,
      ivRank: ivRank !== null ? Number(ivRank.toFixed(1)) : null,
      hv10,
      hv20,
      hv30,
      hv60,
      earningsDate,
      earningsTime,
      earningsConfirmed,
      dividendDate,
      dividendAmount,
      dividendUpcoming,
      source: 'uw',
      fetchedAt: now
    };
  }

  /**
   * Fetch all available option expirations for a symbol with per-expiry Call/Put OI,
   * Call/Put Volume, ATM IV, and implied move (max concurrency 2).
   */
  async getOptionExpiries(symbol, { forceRefresh = false } = {}) {
    const sym = sanitizeSymbol(symbol);
    if (!sym) throw new Error('Invalid ticker symbol');
    if (!this.apiKey) throw new Error('Unusual Whales API key is not configured');

    const now = Date.now();
    const hit = this.expiriesCache.get(sym);
    if (!forceRefresh && hit && (now - hit.at) < 20000) {
      return hit.data;
    }

    const [oiRes, flowRes] = await Promise.all([
      this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/oi-per-expiry`),
      this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/flow-per-expiry`)
    ]);
    const [tsRes, brkRes] = await Promise.all([
      this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/volatility/term-structure`),
      this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/expiry-breakdown`)
    ]);

    const toArr = (res) => (Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []));
    const toNum = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const byExp = new Map();
    const ensure = (exp) => {
      if (!exp) return null;
      if (!byExp.has(exp)) {
        const dte = computeDte(exp, now);
        byExp.set(exp, {
          expiry: exp,
          dte: dte !== null ? dte : 0,
          isMonthly: isStandardMonthlyExpiry(exp),
          callOi: 0,
          putOi: 0,
          totalOi: 0,
          callVolume: 0,
          putVolume: 0,
          totalVolume: 0,
          callPremium: 0,
          putPremium: 0,
          atmIv: null,
          prevAtmIv: null,
          atmIvChg: null,
          impliedMove: null,
          impliedMovePct: null,
          chainsCount: null
        });
      }
      return byExp.get(exp);
    };

    for (const r of toArr(brkRes)) {
      const e = ensure(r.expires || r.expiry);
      if (!e) continue;
      const oi = toNum(r.open_interest);
      const vol = toNum(r.volume);
      if (oi !== null) e.totalOi = oi;
      if (vol !== null) e.totalVolume = vol;
      e.chainsCount = toNum(r.chains);
    }

    for (const r of toArr(oiRes)) {
      const e = ensure(r.expiry || r.expires);
      if (!e) continue;
      e.callOi = toNum(r.call_oi) ?? 0;
      e.putOi = toNum(r.put_oi) ?? 0;
      e.totalOi = e.callOi + e.putOi;
    }

    for (const r of toArr(flowRes)) {
      const e = ensure(r.expiry || r.expires);
      if (!e) continue;
      e.callVolume = toNum(r.call_volume) ?? 0;
      e.putVolume = toNum(r.put_volume) ?? 0;
      e.totalVolume = e.callVolume + e.putVolume;
      e.callPremium = toNum(r.call_premium) ?? 0;
      e.putPremium = toNum(r.put_premium) ?? 0;
    }

    for (const r of toArr(tsRes)) {
      const e = ensure(r.expiry || r.expires);
      if (!e) continue;
      const vol = toNum(r.volatility);
      if (vol !== null) e.atmIv = Number((vol * 100).toFixed(2));
      const dte = toNum(r.dte);
      if (dte !== null) e.dte = dte;
      const im = toNum(r.implied_move);
      if (im !== null) e.impliedMove = Number(im.toFixed(2));
      const imp = toNum(r.implied_move_perc);
      if (imp !== null) e.impliedMovePct = Number((imp * 100).toFixed(2));
    }

    // Fetch previous trading day's ATM IV per expiration (cached 5 min) to compute daily vol change
    const prevCacheKey = `prevts:${sym}`;
    const prevHit = this.expiriesCache.get(prevCacheKey);
    let prevRows = null;
    if (!forceRefresh && prevHit && (now - prevHit.at) < 300000) {
      prevRows = prevHit.data;
    } else {
      const todayEt = formatDateIso(now);
      const baseMs = Date.parse(`${todayEt}T12:00:00Z`);
      for (let step = 1; step <= 4; step++) {
        const d = new Date(baseMs - step * 86400000);
        const dow = d.getUTCDay();
        if (dow === 0 || dow === 6) continue;
        const prevDateStr = d.toISOString().slice(0, 10);
        const prevRes = await this.fetchUwJsonSafe(
          `/api/stock/${encodeURIComponent(sym)}/volatility/term-structure`,
          { date: prevDateStr }
        );
        const arr = toArr(prevRes);
        if (arr.length > 0) {
          prevRows = arr;
          this.expiriesCache.set(prevCacheKey, { at: now, data: arr });
          break;
        }
      }
    }

    if (Array.isArray(prevRows)) {
      for (const r of prevRows) {
        const exp = r.expiry || r.expires;
        const e = exp ? byExp.get(exp) : null;
        if (!e) continue;
        const pVol = toNum(r.volatility);
        if (pVol !== null) {
          e.prevAtmIv = Number((pVol * 100).toFixed(2));
          if (e.atmIv !== null) {
            e.atmIvChg = Number((e.atmIv - e.prevAtmIv).toFixed(2));
          }
        }
      }
    }

    const expiries = Array.from(byExp.values())
      .filter(e => e.dte >= 0)
      .sort((a, b) => a.expiry.localeCompare(b.expiry));

    const result = { symbol: sym, expiries, fetchedAt: now, source: 'uw' };
    this.expiriesCache.set(sym, { at: now, data: result });
    return result;
  }

  /**
   * Fetch all call & put contracts + greeks for a single (symbol, expiry) pair,
   * paired by strike for a LiveVol straddle-view options chain (max concurrency 2).
   */
  async getOptionChainExpiry(symbol, expiry, { forceRefresh = false } = {}) {
    const sym = sanitizeSymbol(symbol);
    const exp = String(expiry || '').trim();
    if (!sym || !/^\d{4}-\d{2}-\d{2}$/.test(exp)) {
      throw new Error('Invalid symbol or expiration date (expected YYYY-MM-DD)');
    }
    if (!this.apiKey) throw new Error('Unusual Whales API key is not configured');

    const cacheKey = `${sym}:${exp}`;
    const now = Date.now();
    const hit = this.chainCache.get(cacheKey);
    if (!forceRefresh && hit && (now - hit.at) < 15000) {
      return hit.data;
    }

    const [contractsRes0, greeksRes] = await Promise.all([
      this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/option-contracts`, {
        expiry: exp,
        limit: 500,
        page: 0
      }),
      this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/greeks`, { expiry: exp })
    ]);

    const toArr = (res) => (Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []));
    const toNum = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const contracts = [...toArr(contractsRes0)];
    if (contracts.length >= 500) {
      const contractsRes1 = await this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/option-contracts`, {
        expiry: exp,
        limit: 500,
        page: 1
      });
      contracts.push(...toArr(contractsRes1));
    }

    const greeksRows = toArr(greeksRes);
    const greeksByStrike = new Map();
    for (const g of greeksRows) {
      const k = toNum(g.strike);
      if (k === null) continue;
      greeksByStrike.set(k, g);
    }

    const strikeMap = new Map();
    const ensureRow = (strike) => {
      if (!strikeMap.has(strike)) {
        strikeMap.set(strike, { strike, call: null, put: null });
      }
      return strikeMap.get(strike);
    };

    const buildSide = (raw, gRow, isCall) => {
      const pfx = isCall ? 'call_' : 'put_';
      const bid = toNum(raw?.nbbo_bid);
      const ask = toNum(raw?.nbbo_ask);
      const last = toNum(raw?.last_price);
      let mid = null;
      if (bid !== null && ask !== null) {
        mid = Number(((bid + ask) / 2).toFixed(2));
      } else if (ask !== null) {
        mid = Number((ask / 2).toFixed(2));
      } else if (last !== null) {
        mid = Number(last.toFixed(2));
      }
      const spread = (bid !== null && ask !== null) ? Number(Math.max(0, ask - bid).toFixed(2)) : null;

      const rawIv = toNum(raw?.implied_volatility) ?? toNum(gRow?.[`${pfx}volatility`]);
      const iv = rawIv !== null ? Number((rawIv * 100).toFixed(2)) : null;

      const oi = toNum(raw?.open_interest) ?? 0;
      const prevOi = toNum(raw?.prev_oi);
      const oiChg = prevOi !== null ? (oi - prevOi) : null;
      const volume = toNum(raw?.volume) ?? 0;
      const volOi = oi > 0 ? Number((volume / oi).toFixed(2)) : null;

      const delta = toNum(raw?.delta) ?? toNum(gRow?.[`${pfx}delta`]);
      const gamma = toNum(raw?.gamma) ?? toNum(gRow?.[`${pfx}gamma`]);
      const theta = toNum(raw?.theta) ?? toNum(gRow?.[`${pfx}theta`]);
      const vega = toNum(raw?.vega) ?? toNum(gRow?.[`${pfx}vega`]);
      const rho = toNum(raw?.rho) ?? toNum(gRow?.[`${pfx}rho`]);
      const charm = toNum(gRow?.[`${pfx}charm`]);
      const vanna = toNum(gRow?.[`${pfx}vanna`]);

      return {
        optionSymbol: raw?.option_symbol || gRow?.[`${pfx}option_symbol`] || null,
        oi,
        prevOi,
        oiChg,
        volume,
        volOi,
        bid,
        mid,
        ask,
        spread,
        last,
        avgPrice: toNum(raw?.avg_price),
        highPrice: toNum(raw?.high_price),
        lowPrice: toNum(raw?.low_price),
        iv,
        delta: delta !== null ? Number(delta.toFixed(4)) : null,
        gamma: gamma !== null ? Number(gamma.toFixed(4)) : null,
        theta: theta !== null ? Number(theta.toFixed(4)) : null,
        vega: vega !== null ? Number(vega.toFixed(4)) : null,
        rho: rho !== null ? Number(rho.toFixed(4)) : null,
        charm: charm !== null ? Number(charm.toFixed(4)) : null,
        vanna: vanna !== null ? Number(vanna.toFixed(4)) : null,
        askVol: toNum(raw?.ask_volume) ?? 0,
        bidVol: toNum(raw?.bid_volume) ?? 0,
        midVol: toNum(raw?.mid_volume) ?? 0,
        sweepVol: toNum(raw?.sweep_volume) ?? 0,
        multiVol: toNum(raw?.multi_leg_volume) ?? 0,
        premium: toNum(raw?.total_premium) ?? 0
      };
    };

    for (const c of contracts) {
      const parsed = parseOsiSymbol(c.option_symbol);
      if (!parsed || parsed.strike === null) continue;
      const row = ensureRow(parsed.strike);
      const gRow = greeksByStrike.get(parsed.strike) || null;
      if (parsed.type === 'CALL') row.call = buildSide(c, gRow, true);
      else if (parsed.type === 'PUT') row.put = buildSide(c, gRow, false);
    }

    // Backfill any strikes present in /greeks that weren't in /option-contracts
    for (const [strike, gRow] of greeksByStrike.entries()) {
      const row = ensureRow(strike);
      if (!row.call && gRow.call_option_symbol) row.call = buildSide(null, gRow, true);
      if (!row.put && gRow.put_option_symbol) row.put = buildSide(null, gRow, false);
    }

    const strikes = Array.from(strikeMap.values()).sort((a, b) => a.strike - b.strike);
    let callOi = 0;
    let putOi = 0;
    let callVolume = 0;
    let putVolume = 0;
    for (const s of strikes) {
      if (s.call) {
        callOi += s.call.oi || 0;
        callVolume += s.call.volume || 0;
      }
      if (s.put) {
        putOi += s.put.oi || 0;
        putVolume += s.put.volume || 0;
      }
    }

    const result = {
      symbol: sym,
      expiry: exp,
      dte: computeDte(exp, now) ?? 0,
      callOi,
      putOi,
      callVolume,
      putVolume,
      strikes,
      fetchedAt: now,
      source: 'uw'
    };
    this.chainCache.set(cacheKey, { at: now, data: result });
    return result;
  }

  async getOptionContractFlow(optionSymbol, { limit = 250, minPremium = 0, forceRefresh = false } = {}) {
    const cleanId = String(optionSymbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanId) throw new Error('Invalid option contract symbol');
    if (!this.apiKey) throw new Error('Unusual Whales API key is not configured');

    const now = Date.now();
    const safeLimit = Math.max(1, Math.min(500, Number(limit) || 250));
    const cacheKey = `${cleanId}:${safeLimit}:${minPremium}`;
    const hit = this.contractFlowCache.get(cacheKey);
    if (!forceRefresh && hit && (now - hit.at) < 15000) {
      return hit.data;
    }

    const params = { limit: safeLimit };
    if (Number(minPremium) > 0) params.min_premium = Number(minPremium);
    const res = await this.fetchUwJson(`/api/option-contract/${encodeURIComponent(cleanId)}/flow`, params);
    const rawRows = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
    const trades = rawRows
      .map(r => normalizeOptionTrade(r, 'uw-contract-flow'))
      .filter(Boolean)
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    const result = {
      optionSymbol: cleanId,
      trades,
      total: trades.length,
      fetchedAt: now,
      source: 'uw'
    };
    this.contractFlowCache.set(cacheKey, { at: now, data: result });
    return result;
  }

  async getTimeAndSales(symbol, { optionSymbol = '', date = '', limit = 500, forceRefresh = false } = {}) {
    const sym = sanitizeSymbol(symbol);
    if (!sym) throw new Error('Invalid ticker symbol');
    if (!this.apiKey) throw new Error('Unusual Whales API key is not configured');

    const cleanOpt = String(optionSymbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanOpt) {
      return this.getOptionContractFlow(cleanOpt, { limit, forceRefresh });
    }

    const now = Date.now();
    const safeLimit = Math.max(1, Math.min(500, Number(limit) || 500));
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '').trim())
      ? String(date).trim()
      : new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

    const cacheKey = `ts:${sym}:${targetDate}:${safeLimit}`;
    const hit = this.contractFlowCache.get(cacheKey);
    if (!forceRefresh && hit && (now - hit.at) < 12000) {
      return hit.data;
    }

    const res = await this.fetchUwJson(`/api/option-trades`, {
      ticker_symbol: sym,
      limit: safeLimit
    });
    const rawRows = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
    let trades = rawRows
      .map(r => {
        const t = normalizeOptionTrade(r, 'uw-time-sales');
        if (t && !t.contract) t.contract = t.optionLabel || t.optionChain || null;
        return t;
      })
      .filter(Boolean);

    if (targetDate) {
      const sameDay = trades.filter(t => t.dateStr === targetDate);
      if (sameDay.length > 0) trades = sameDay;
    }
    trades.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    const result = {
      symbol: sym,
      date: targetDate,
      trades,
      total: trades.length,
      fetchedAt: now,
      source: 'uw'
    };
    this.contractFlowCache.set(cacheKey, { at: now, data: result });
    return result;
  }

  /**
   * Fetch news headlines from Unusual Whales REST (/api/news/headlines).
   * Supports single-ticker ('symbol'), portfolio ('portfolio'), or market-wide ('all').
   */
  async getNewsHeadlines({
    scope = 'portfolio',
    ticker = '',
    tickers = [],
    searchTerm = '',
    sources = '',
    majorOnly = false,
    limit = 100,
    page = null,
    forceRefresh = false
  } = {}) {
    if (!this.apiKey) throw new Error('Unusual Whales API key is not configured');

    const now = Date.now();
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 100));
    const cleanTicker = sanitizeSymbol(ticker);
    const cleanTickers = Array.from(new Set((Array.isArray(tickers) ? tickers : []).map(sanitizeSymbol).filter(Boolean)));
    const cleanSearch = String(searchTerm || '').trim();
    const cleanSources = String(sources || '').trim();
    const majorFlag = Boolean(majorOnly);

    const buildParams = (symOverride = '') => {
      const p = { limit: safeLimit };
      if (symOverride) p.ticker = symOverride;
      if (cleanSearch) p.search_term = cleanSearch;
      if (cleanSources) p.sources = cleanSources;
      if (majorFlag) p.major_only = 'true';
      if (page !== null && page !== undefined && Number.isFinite(Number(page))) p.page = Number(page);
      return p;
    };

    if (scope === 'symbol' && cleanTicker) {
      const cacheKey = `sym:${cleanTicker}:${cleanSearch}:${cleanSources}:${majorFlag}:${safeLimit}:${page || 0}`;
      const hit = this.newsCache.get(cacheKey);
      if (!forceRefresh && hit && (now - hit.at) < 20000) {
        return hit.data;
      }
      const res = await this.fetchUwJson('/api/news/headlines', buildParams(cleanTicker), { priority: 'low' });
      const rows = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
      const items = rows.map(r => normalizeNewsItem(r, 'uw:rest')).filter(Boolean);
      items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      const result = { scope: 'symbol', symbol: cleanTicker, items, fetchedAt: now, source: 'uw' };
      this.newsCache.set(cacheKey, { at: now, data: result });
      return result;
    }

    if (scope === 'all' || cleanTickers.length === 0) {
      const cacheKey = `all:${cleanSearch}:${cleanSources}:${majorFlag}:${safeLimit}:${page || 0}`;
      const hit = this.newsCache.get(cacheKey);
      if (!forceRefresh && hit && (now - hit.at) < 15000) {
        return hit.data;
      }
      const res = await this.fetchUwJson('/api/news/headlines', buildParams(''), { priority: 'low' });
      const rows = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
      const items = rows.map(r => normalizeNewsItem(r, 'uw:rest')).filter(Boolean);
      items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      const result = { scope: 'all', symbol: null, items, fetchedAt: now, source: 'uw' };
      this.newsCache.set(cacheKey, { at: now, data: result });
      return result;
    }

    // Portfolio scope: combine general feed matches + per-ticker queries (concurrency 2, cached 45s per symbol)
    const portfolioKey = `port:${cleanTickers.join(',')}:${cleanSearch}:${cleanSources}:${majorFlag}:${safeLimit}`;
    const portHit = this.newsCache.get(portfolioKey);
    if (!forceRefresh && portHit && (now - portHit.at) < 20000) {
      return portHit.data;
    }

    const tickerSet = new Set(cleanTickers);
    const mergedMap = new Map();

    // 1. General market feed filtered to portfolio tickers
    try {
      const genRes = await this.fetchUwJson('/api/news/headlines', buildParams(''), { priority: 'low' });
      const genRows = Array.isArray(genRes?.data) ? genRes.data : (Array.isArray(genRes) ? genRes : []);
      for (const r of genRows) {
        const item = normalizeNewsItem(r, 'uw:rest');
        if (item && item.tickers.some(t => tickerSet.has(t))) {
          mergedMap.set(item.id, item);
        }
      }
    } catch { /* continue with per-ticker */ }

    // 2. Per-ticker headlines for all enabled portfolio symbols (concurrency 2, cached 60s per symbol)
    for (let i = 0; i < cleanTickers.length; i += 2) {
      const batch = cleanTickers.slice(i, i + 2);
      const settled = await Promise.allSettled(batch.map(async (sym) => {
        const symKey = `sym-mini:${sym}:${cleanSearch}:${cleanSources}:${majorFlag}`;
        const cached = this.newsCache.get(symKey);
        if (!forceRefresh && cached && (now - cached.at) < 60000) {
          return cached.data;
        }
        const p = buildParams(sym);
        p.limit = 5;
        const res = await this.fetchUwJson('/api/news/headlines', p, { priority: 'low' });
        const rows = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
        const items = rows.map(r => normalizeNewsItem(r, 'uw:rest')).filter(Boolean);
        this.newsCache.set(symKey, { at: now, data: items });
        return items;
      }));
      for (const s of settled) {
        if (s.status === 'fulfilled' && Array.isArray(s.value)) {
          for (const item of s.value) {
            if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
          }
        }
      }
    }

    const items = Array.from(mergedMap.values())
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
      .slice(0, safeLimit);

    const result = { scope: 'portfolio', symbol: null, items, fetchedAt: now, source: 'uw' };
    this.newsCache.set(portfolioKey, { at: now, data: result });
    return result;
  }

  /**
   * Fetch multi-year historical Implied Volatility (IV30/60/90/120/180/360) and
   * rolling Historical Volatility (HV10/20/30/60/90/120/180/360) for the Vol Chart tab.
   * Respects UW's 3-concurrent-request limit (max batch size 2) and caches each horizon for 15 minutes.
   */
  async getVolHistory(symbol, { range = '2Y', terms = ['iv30', 'iv60', 'iv360', 'hv60', 'hv360'], forceRefresh = false } = {}) {
    const sym = sanitizeSymbol(symbol);
    if (!sym) throw new Error('Invalid ticker symbol');
    if (!this.apiKey) throw new Error('Unusual Whales API key is not configured');

    const now = Date.now();
    const normRange = String(range || '2Y').toUpperCase();
    const rangeDaysMap = { '3M': 65, '6M': 130, '1Y': 255, '2Y': 506, '3Y': 760 };
    const maxPoints = rangeDaysMap[normRange] || 506;

    const reqTerms = Array.from(new Set(
      (Array.isArray(terms) ? terms : String(terms || '').split(','))
        .map(t => String(t || '').trim().toLowerCase())
        .filter(Boolean)
    ));
    if (reqTerms.length === 0) reqTerms.push('iv30', 'iv60', 'iv360', 'hv60', 'hv360');

    // Always need days=21 (base 5Y price series for all rolling HVs + IV30)
    const neededUwDays = new Set([21]);
    if (reqTerms.includes('iv60')) neededUwDays.add(42);
    if (reqTerms.includes('iv90')) neededUwDays.add(63);
    if (reqTerms.includes('iv120')) { neededUwDays.add(63); neededUwDays.add(126); }
    if (reqTerms.includes('iv180')) neededUwDays.add(126);
    if (reqTerms.includes('iv360')) neededUwDays.add(251);

    const fetchHorizon = async (uwDays) => {
      const cacheKey = `${sym}:${uwDays}`;
      const hit = this.volHistoryCache.get(cacheKey);
      if (!forceRefresh && hit && (now - hit.at) < 900000) {
        return hit.data;
      }
      let res = await this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/volatility/realized`, {
        timeframe: '5Y',
        days: uwDays
      });
      if (!res) {
        await new Promise(r => setTimeout(r, 450));
        res = await this.fetchUwJsonSafe(`/api/stock/${encodeURIComponent(sym)}/volatility/realized`, {
          timeframe: '5Y',
          days: uwDays
        });
      }
      const rows = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
      const clean = rows
        .filter(r => r && r.date)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      if (clean.length > 0) {
        this.volHistoryCache.set(cacheKey, { at: now, data: clean });
      }
      return clean;
    };

    // Fetch needed UW horizons in batches of max concurrency 2
    const daysList = Array.from(neededUwDays);
    const horizonData = new Map();
    for (let i = 0; i < daysList.length; i += 2) {
      const batch = daysList.slice(i, i + 2);
      const settled = await Promise.all(batch.map(d => fetchHorizon(d)));
      for (let k = 0; k < batch.length; k++) {
        horizonData.set(batch[k], settled[k] || []);
      }
    }

    const baseRows = horizonData.get(21) || [];
    if (baseRows.length === 0) {
      throw new Error(`No volatility history found for ${sym}`);
    }

    // Build unified sorted date & price spine from baseRows (days=21)
    const allDates = [];
    const allCloses = [];
    const ivMaps = new Map(); // uwDays -> Map(date -> ivPct)

    for (const r of baseRows) {
      allDates.push(r.date);
      const px = Number(r.price);
      allCloses.push(Number.isFinite(px) && px > 0 ? px : null);
    }

    for (const [uwDays, rows] of horizonData.entries()) {
      const m = new Map();
      for (const r of rows) {
        const iv = Number(r.implied_volatility);
        if (r.date && Number.isFinite(iv) && iv > 0) {
          m.set(r.date, Number((iv * 100).toFixed(2)));
        }
      }
      ivMaps.set(uwDays, m);
    }

    const startIdx = Math.max(0, allDates.length - maxPoints);
    const dates = allDates.slice(startIdx);
    const series = {};

    const sliceSeries = (fullArr) => fullArr.slice(startIdx);

    const buildIvSeries = (uwDays) => {
      const m = ivMaps.get(uwDays) || new Map();
      return dates.map(d => (m.has(d) ? m.get(d) : null));
    };

    for (const term of reqTerms) {
      if (term === 'iv30') {
        series.iv30 = buildIvSeries(21);
      } else if (term === 'iv60') {
        series.iv60 = buildIvSeries(42);
      } else if (term === 'iv90') {
        series.iv90 = buildIvSeries(63);
      } else if (term === 'iv120') {
        const m90 = ivMaps.get(63) || new Map();
        const m180 = ivMaps.get(126) || new Map();
        series.iv120 = dates.map(d => {
          const v90 = m90.get(d);
          const v180 = m180.get(d);
          if (v90 !== undefined && v180 !== undefined) {
            return Number(((v90 * (2 / 3)) + (v180 * (1 / 3))).toFixed(2));
          }
          return v90 ?? v180 ?? null;
        });
      } else if (term === 'iv180') {
        series.iv180 = buildIvSeries(126);
      } else if (term === 'iv360') {
        series.iv360 = buildIvSeries(251);
      } else if (/^hv\d+$/.test(term)) {
        const period = Number(term.slice(2));
        if ([10, 20, 30, 60, 90, 120, 180, 360].includes(period)) {
          series[term] = sliceSeries(computeRollingHvSeries(allCloses, period));
        }
      }
    }

    return {
      symbol: sym,
      range: normRange,
      dates,
      series,
      fetchedAt: now,
      source: 'uw'
    };
  }

  async getStockScreener({ forceRefresh = false } = {}) {
    if (!this.apiKey) throw new Error('Unusual Whales API key is not configured');
    const now = Date.now();
    if (!forceRefresh && this.screenerCache && (now - this.screenerCache.at) < 180000) {
      return this.screenerCache.data;
    }

    // Fetch top 500 by total_option_volume and top 500 by marketcap (max concurrency 2)
    const [byOptVol, byMcap] = await Promise.all([
      this.fetchUwJsonSafe('/api/screener/stocks', { limit: 500, order: 'total_option_volume', order_direction: 'desc' }),
      this.fetchUwJsonSafe('/api/screener/stocks', { limit: 500, order: 'marketcap', order_direction: 'desc' })
    ]);

    const rawRows = [
      ...(Array.isArray(byOptVol?.data) ? byOptVol.data : []),
      ...(Array.isArray(byMcap?.data) ? byMcap.data : [])
    ];
    if (rawRows.length === 0) {
      throw new Error('Failed to load stock screener data from Unusual Whales');
    }

    const byTicker = new Map();
    for (const r of rawRows) {
      const norm = normalizeScreenerRow(r, now);
      if (norm && norm.symbol && !byTicker.has(norm.symbol)) {
        const compact = {};
        for (const [k, v] of Object.entries(norm)) {
          if (v !== null && v !== undefined) compact[k] = v;
        }
        byTicker.set(norm.symbol, compact);
      }
    }

    const rows = Array.from(byTicker.values());
    const result = {
      rows,
      total: rows.length,
      fetchedAt: now,
      source: 'uw'
    };
    this.screenerCache = { at: now, data: result };
    return result;
  }

  /**
   * Fetch comprehensive company fundamentals for the Fundamentals tab:
   * profile, quote/IV snapshot, full dividend history, earnings history & next date,
   * financials (income/balance/cash flow), analyst ratings, short interest, and top institutions.
   */
  async getFundamentals(symbol, { forceRefresh = false } = {}) {
    const sym = sanitizeSymbol(symbol);
    if (!sym) throw new Error('Invalid ticker symbol');
    if (!this.apiKey) throw new Error('Unusual Whales API key is not configured');

    const now = Date.now();
    const hit = this.fundamentalsTabCache.get(sym);
    if (!forceRefresh && hit && (now - hit.at) < 300000) {
      return hit.data;
    }

    const enc = encodeURIComponent(sym);
    const toNum = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const toArr = (res) => (Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []));

    // Respect UW's 3-concurrent-request limit (max batch size 2)
    const [snapshot, infoRes] = await Promise.all([
      this.getStockSnapshot(sym, { forceRefresh }).catch(() => null),
      this.fetchUwJsonSafe(`/api/stock/${enc}/info`)
    ]);
    const [divRes, earnRes] = await Promise.all([
      infoRes?.data?.has_dividend === false
        ? Promise.resolve(null)
        : this.fetchUwJsonSafe(`/api/companies/${enc}/dividends`),
      this.fetchUwJsonSafe(`/api/stock/${enc}/earnings`)
    ]);
    const [finRes, analystRes] = await Promise.all([
      this.fetchUwJsonSafe(`/api/stock/${enc}/financials`),
      this.fetchUwJsonSafe(`/api/screener/analysts`, { ticker: sym, limit: 25 })
    ]);
    const [shortRes, instRes] = await Promise.all([
      this.fetchUwJsonSafe(`/api/shorts/${enc}/interest-float`),
      this.fetchUwJsonSafe(`/api/institution/${enc}/ownership`, { limit: 15 })
    ]);

    const info = infoRes?.data || {};
    const rawFullName = info.full_name || snapshot?.fullName || sym;
    const rawDesc = String(info.description || info.long_description || info.short_description || info.summary || '').trim() || null;
    const rawWebsite = String(info.website || info.homepage_url || '').trim() || null;

    const profile = {
      symbol: sym,
      fullName: rawFullName,
      sector: info.sector || snapshot?.sector || null,
      industry: info.industry_type || null,
      issueType: info.issue_type || null,
      marketcap: toNum(info.marketcap),
      marketcapSize: info.marketcap_size || null,
      outstanding: toNum(info.outstanding),
      avg30Volume: toNum(info.avg30_volume),
      beta: toNum(info.beta),
      hasDividend: info.has_dividend !== false,
      description: rawDesc,
      website: rawWebsite,
      nextEarningsDate: info.next_earnings_date || snapshot?.earningsDate || null,
      announceTime: info.announce_time || snapshot?.earningsTime || null,
      tags: Array.isArray(info.uw_tags) ? info.uw_tags : []
    };

    // Dividend History
    const rawDivs = Array.isArray(divRes?.data?.dividends)
      ? divRes.data.dividends
      : (Array.isArray(divRes?.dividends) ? divRes.dividends : toArr(divRes));
    const divHistory = rawDivs
      .map(d => ({
        amount: toNum(d.amount),
        exDate: d.ex_date || null,
        declarationDate: d.declaration_date || null,
        recordDate: d.record_date || null,
        paymentDate: d.payment_date || null
      }))
      .filter(d => d.exDate || d.paymentDate || d.amount !== null)
      .sort((a, b) => String(b.exDate || b.paymentDate || '').localeCompare(String(a.exDate || a.paymentDate || '')));

    const lastPx = snapshot?.last ?? null;
    let annualRate = null;
    let annualYieldPct = null;
    if (divHistory.length > 0) {
      const latestYearMs = now - 365 * 86400000;
      const ttmDivs = divHistory.filter(d => {
        const ms = Date.parse(d.exDate || d.paymentDate || '');
        return Number.isFinite(ms) && ms >= latestYearMs;
      });
      if (ttmDivs.length > 0) {
        annualRate = Number(ttmDivs.reduce((s, d) => s + (d.amount || 0), 0).toFixed(4));
      } else if (divHistory[0].amount !== null) {
        annualRate = Number((divHistory[0].amount * 4).toFixed(4));
      }
      if (annualRate !== null && lastPx && lastPx > 0) {
        annualYieldPct = Number(((annualRate / lastPx) * 100).toFixed(2));
      }
    }

    // Earnings History
    const earnArr = toArr(earnRes)
      .map(e => ({
        reportDate: e.report_date || null,
        fiscalEnding: e.fiscal_date_ending || null,
        reportType: e.report_type || null,
        reportTime: e.report_time || null,
        estEps: toNum(e.estimated_eps),
        repEps: toNum(e.reported_eps),
        surprise: toNum(e.surprise),
        surprisePct: toNum(e.surprise_percentage)
      }))
      .sort((a, b) => String(b.reportDate || b.fiscalEnding || '').localeCompare(String(a.reportDate || a.fiscalEnding || '')));

    // Financials
    const finData = finRes?.data || {};
    const allIncome = Array.isArray(finData.income_statements) ? finData.income_statements : [];
    const allBalance = Array.isArray(finData.balance_sheets) ? finData.balance_sheets : [];
    const allCash = Array.isArray(finData.cash_flows) ? finData.cash_flows : [];

    const mapIncome = allIncome.slice(0, 8).map(r => ({
      periodEnd: r.fiscal_date_ending || r.period_ending || r.date || null,
      periodType: r.report_type || r.period_type || r.timeframe || null,
      revenue: toNum(r.total_revenue ?? r.revenue),
      grossProfit: toNum(r.gross_profit),
      operatingIncome: toNum(r.operating_income),
      netIncome: toNum(r.net_income),
      ebitda: toNum(r.ebitda),
      eps: toNum(r.diluted_eps ?? r.basic_eps ?? r.eps)
    }));
    const mapBalance = allBalance.slice(0, 8).map(r => {
      const sDebt = toNum(r.short_term_debt);
      const lDebt = toNum(r.long_term_debt);
      const totDebt = toNum(r.short_long_term_debt_total)
        ?? toNum(r.total_debt)
        ?? ((sDebt !== null || lDebt !== null) ? ((sDebt || 0) + (lDebt || 0)) : null);
      return {
        periodEnd: r.fiscal_date_ending || r.period_ending || r.date || null,
        periodType: r.report_type || r.period_type || r.timeframe || null,
        cash: toNum(r.cash_and_short_term_investments ?? r.cash_and_cash_equivalents),
        totalAssets: toNum(r.total_assets),
        totalDebt: totDebt,
        totalLiabilities: toNum(r.total_liabilities),
        equity: toNum(r.total_shareholder_equity ?? r.stockholders_equity)
      };
    });
    const mapCash = allCash.slice(0, 8).map(r => ({
      periodEnd: r.fiscal_date_ending || r.period_ending || r.date || null,
      periodType: r.report_type || r.period_type || r.timeframe || null,
      operatingCf: toNum(r.operating_cash_flow ?? r.cash_from_operating_activities),
      capex: toNum(r.capital_expenditures ?? r.capex),
      freeCashFlow: toNum(r.free_cash_flow)
    }));

    // Valuation & Financial Ratios (TTM from latest 4 quarterly or latest annual)
    const qIncome = allIncome.filter(r => String(r.report_type || '').toLowerCase() === 'quarterly');
    const ttmSrc = qIncome.length >= 4 ? qIncome.slice(0, 4) : (allIncome.length > 0 ? [allIncome[0]] : []);
    const sumField = (arr, fn) => {
      let sum = 0;
      let hasAny = false;
      for (const r of arr) {
        const v = fn(r);
        if (v !== null) { sum += v; hasAny = true; }
      }
      return hasAny ? sum : null;
    };
    const ttmRevenue = sumField(ttmSrc, r => toNum(r.total_revenue ?? r.revenue));
    const ttmGross = sumField(ttmSrc, r => toNum(r.gross_profit));
    const ttmNetIncome = sumField(ttmSrc, r => toNum(r.net_income));
    const ttmEbitda = sumField(ttmSrc, r => toNum(r.ebitda));

    const latestBal = mapBalance[0] || null;
    const totalDebt = latestBal?.totalDebt ?? null;
    const cash = latestBal?.cash ?? null;
    const equity = latestBal?.equity ?? null;
    const sharesOut = profile.outstanding ?? toNum(allBalance[0]?.common_stock_shares_outstanding);
    const mcap = profile.marketcap ?? (lastPx && sharesOut ? Math.round(lastPx * sharesOut) : null);
    const ev = (mcap !== null) ? (mcap + (totalDebt || 0) - (cash || 0)) : null;

    const pastEarn = earnArr.filter(e => e.repEps !== null);
    const ttmEps = pastEarn.length >= 4 ? pastEarn.slice(0, 4).reduce((s, e) => s + e.repEps, 0) : null;

    const ratios = {
      marketCap: mcap,
      enterpriseValue: ev,
      totalDebt,
      cash,
      equity,
      sharesOutstanding: sharesOut,
      ttmRevenue,
      ttmNetIncome,
      ttmEbitda,
      peRatio: (lastPx && ttmEps && ttmEps > 0)
        ? Number((lastPx / ttmEps).toFixed(2))
        : ((mcap && ttmNetIncome && ttmNetIncome > 0) ? Number((mcap / ttmNetIncome).toFixed(2)) : null),
      psRatio: (mcap && ttmRevenue && ttmRevenue > 0) ? Number((mcap / ttmRevenue).toFixed(2)) : null,
      pbRatio: (mcap && equity && equity > 0) ? Number((mcap / equity).toFixed(2)) : null,
      evToSales: (ev && ttmRevenue && ttmRevenue > 0) ? Number((ev / ttmRevenue).toFixed(2)) : null,
      evToEbitda: (ev && ttmEbitda && ttmEbitda > 0) ? Number((ev / ttmEbitda).toFixed(2)) : null,
      debtToEquity: (totalDebt !== null && equity && equity > 0) ? Number((totalDebt / equity).toFixed(2)) : null,
      grossMarginPct: (ttmGross !== null && ttmRevenue && ttmRevenue > 0) ? Number(((ttmGross / ttmRevenue) * 100).toFixed(2)) : null,
      netMarginPct: (ttmNetIncome !== null && ttmRevenue && ttmRevenue > 0) ? Number(((ttmNetIncome / ttmRevenue) * 100).toFixed(2)) : null
    };

    // Analyst Ratings
    const analysts = toArr(analystRes).map(a => ({
      date: a.timestamp ? String(a.timestamp).slice(0, 10) : null,
      firm: a.firm || '—',
      analyst: a.analyst_name || '—',
      action: a.action || '—',
      recommendation: a.recommendation || '—',
      target: toNum(a.target)
    }));

    // Short Interest (latest row)
    const shortArr = toArr(shortRes).sort((a, b) => String(b.market_date || '').localeCompare(String(a.market_date || '')));
    const latestShort = shortArr[0] || null;
    const shortInterest = latestShort ? {
      marketDate: latestShort.market_date || null,
      shortPct: toNum(latestShort.percent_returned),
      daysToCover: toNum(latestShort.days_to_cover_returned),
      shortShares: toNum(latestShort.si_float_returned),
      totalFloat: toNum(latestShort.total_float_returned)
    } : null;

    // Top Institutional Holders
    const institutions = toArr(instRes).slice(0, 15).map(inst => {
      const shares = toNum(inst.units);
      const outShares = toNum(inst.shares_outstanding);
      return {
        name: inst.name || '—',
        shares,
        value: toNum(inst.value),
        avgPrice: toNum(inst.avg_price),
        pctOut: (shares !== null && outShares && outShares > 0) ? Number(((shares / outShares) * 100).toFixed(2)) : null,
        filingDate: inst.filing_date || null,
        reportDate: inst.report_date || null
      };
    });

    const result = {
      symbol: sym,
      profile,
      snapshot,
      ratios,
      dividends: {
        annualRate,
        annualYieldPct,
        nextExDate: snapshot?.dividendDate || divHistory[0]?.exDate || null,
        nextAmount: snapshot?.dividendAmount ?? divHistory[0]?.amount ?? null,
        history: divHistory
      },
      earnings: {
        nextDate: profile.nextEarningsDate,
        nextTime: profile.announceTime,
        history: earnArr
      },
      financials: {
        income: mapIncome,
        balance: mapBalance,
        cashFlow: mapCash
      },
      analysts,
      shortInterest,
      institutions,
      fetchedAt: now,
      source: 'uw'
    };

    this.fundamentalsTabCache.set(sym, { at: now, data: result });
    return result;
  }

  emitStatus() {
    this.emit('status', this.getStatus());
  }

  destroy() {
    clearInterval(this.metricsTimer);
    this.stopWs();
    this.stopRestPolling();
  }
}

export function computeAnnualizedHv(closes, period) {
  if (!Array.isArray(closes) || closes.length < period + 1 || period < 2) return null;
  const slice = closes.slice(-(period + 1));
  const rets = [];
  for (let i = 1; i < slice.length; i++) {
    const prev = Number(slice[i - 1]);
    const curr = Number(slice[i]);
    if (!Number.isFinite(prev) || !Number.isFinite(curr) || prev <= 0 || curr <= 0) return null;
    rets.push(Math.log(curr / prev));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  return Number((Math.sqrt(variance * 252) * 100).toFixed(2));
}

export function computeRollingHvSeries(closes, period) {
  const n = Array.isArray(closes) ? closes.length : 0;
  const out = new Array(n).fill(null);
  if (n < period + 1 || period < 2) return out;

  // Compute daily log returns array (length n, index 0 = null)
  const rets = new Array(n).fill(null);
  for (let i = 1; i < n; i++) {
    const prev = closes[i - 1];
    const curr = closes[i];
    if (Number.isFinite(prev) && Number.isFinite(curr) && prev > 0 && curr > 0) {
      rets[i] = Math.log(curr / prev);
    }
  }

  for (let i = period; i < n; i++) {
    let sum = 0;
    let cnt = 0;
    const windowRets = [];
    for (let j = i - period + 1; j <= i; j++) {
      if (rets[j] !== null) {
        sum += rets[j];
        windowRets.push(rets[j]);
        cnt++;
      }
    }
    if (cnt >= Math.max(2, Math.floor(period * 0.85))) {
      const mean = sum / cnt;
      let sq = 0;
      for (const r of windowRets) {
        const d = r - mean;
        sq += d * d;
      }
      const variance = sq / (cnt - 1);
      out[i] = Number((Math.sqrt(variance * 252) * 100).toFixed(2));
    }
  }
  return out;
}

export function normalizeScreenerRow(raw, nowMs = Date.now()) {
  if (!raw || !raw.ticker) return null;
  const numOrNull = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const pctOrNull = (v) => {
    const n = numOrNull(v);
    return n === null ? null : Number((n * 100).toFixed(2));
  };
  const roundOrNull = (v, d = 2) => {
    const n = numOrNull(v);
    return n === null ? null : Number(n.toFixed(d));
  };
  const daysBetween = (dateStr) => {
    if (!dateStr) return null;
    const ms = Date.parse(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(ms)) return null;
    const todayUtc = new Date(nowMs);
    const todayMs = Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate());
    return Math.round((ms - todayMs) / 86400000);
  };

  const close = roundOrNull(raw.close, 2);
  const bid = roundOrNull(raw.bid, 2);
  const ask = roundOrNull(raw.ask, 2);
  const callVol = numOrNull(raw.call_volume) ?? 0;
  const putVol = numOrNull(raw.put_volume) ?? 0;
  const optionVolume = callVol + putVol;
  const avg30Call = numOrNull(raw.avg_30_day_call_volume) ?? 0;
  const avg30Put = numOrNull(raw.avg_30_day_put_volume) ?? 0;
  const avg30OptionVol = Math.round(avg30Call + avg30Put);

  const iv30 = pctOrNull(raw.iv30d);
  const iv30_1d = pctOrNull(raw.iv30d_1d);
  const iv30_1w = pctOrNull(raw.iv30d_1w);
  const iv30_1m = pctOrNull(raw.iv30d_1m);
  const hv30 = pctOrNull(raw.volatility_30);
  const hv60 = pctOrNull(raw.volatility_60);

  return {
    symbol: sanitizeSymbol(raw.ticker),
    full_name: raw.full_name || null,
    sector: raw.sector || null,
    industry_type: raw.industry_type || null,
    issue_type: raw.issue_type || null,
    is_index: raw.is_index === true ? 'Yes' : raw.is_index === false ? 'No' : null,
    has_options: raw.has_options === true ? 'Yes' : raw.has_options === false ? 'No' : null,
    marketcap: numOrNull(raw.marketcap),
    beta: roundOrNull(raw.beta, 2),
    shares_outstanding: numOrNull(raw.shares_outstanding),
    shares_outstanding_growth_4q: pctOrNull(raw.shares_outstanding_growth_4q),
    shares_outstanding_growth_8q: pctOrNull(raw.shares_outstanding_growth_8q),
    shares_outstanding_growth_12q: pctOrNull(raw.shares_outstanding_growth_12q),

    // Price & Performance
    close,
    open: roundOrNull(raw.open, 2),
    high: roundOrNull(raw.high, 2),
    low: roundOrNull(raw.low, 2),
    prev_close: roundOrNull(raw.prev_close, 2),
    bid,
    ask,
    bid_quantity: numOrNull(raw.bid_quantity),
    ask_quantity: numOrNull(raw.ask_quantity),
    bid_ask_spread: (bid !== null && ask !== null) ? Number((ask - bid).toFixed(2)) : null,
    week_52_high: roundOrNull(raw.week_52_high, 2),
    week_52_low: roundOrNull(raw.week_52_low, 2),
    log_52w_range_position_perc: pctOrNull(raw.log_52w_range_position_perc),
    distance_to_52w_high_30d_stddevs: roundOrNull(raw.distance_to_52w_high_30d_stddevs, 2),
    distance_to_52w_low_30d_stddevs: roundOrNull(raw.distance_to_52w_low_30d_stddevs, 2),
    one_day_perc: pctOrNull(raw.one_day_perc),
    intraday_change: pctOrNull(raw.intraday_change),
    one_week_perc: pctOrNull(raw.one_week_perc),
    one_month_perc: pctOrNull(raw.one_month_perc),
    three_month_perc: pctOrNull(raw.three_month_perc),
    six_month_perc: pctOrNull(raw.six_month_perc),
    ytd_perc: pctOrNull(raw.ytd_perc),
    one_year_perc: pctOrNull(raw.one_year_perc),
    five_year_perc: pctOrNull(raw.five_year_perc),
    one_week_close: roundOrNull(raw.one_week_close, 2),
    one_month_close: roundOrNull(raw.one_month_close, 2),
    three_month_close: roundOrNull(raw.three_month_close, 2),
    six_month_close: roundOrNull(raw.six_month_close, 2),
    ytd_close: roundOrNull(raw.ytd_close, 2),
    one_year_close: roundOrNull(raw.one_year_close, 2),
    five_year_close: roundOrNull(raw.five_year_close, 2),
    one_day_return_stddevs: roundOrNull(raw.one_day_return_stddevs, 2),
    one_week_return_stddevs: roundOrNull(raw.one_week_return_stddevs, 2),
    one_month_return_stddevs: roundOrNull(raw.one_month_return_stddevs, 2),
    z_score: roundOrNull(raw.z_score, 2),

    // Volatility & Differences
    iv30d: iv30,
    iv30d_1d: iv30_1d,
    iv30d_1w: iv30_1w,
    iv30d_1m: iv30_1m,
    iv30_1d_chg: (iv30 !== null && iv30_1d !== null) ? Number((iv30 - iv30_1d).toFixed(2)) : null,
    iv30_1w_chg: (iv30 !== null && iv30_1w !== null) ? Number((iv30 - iv30_1w).toFixed(2)) : null,
    iv30_1m_chg: (iv30 !== null && iv30_1m !== null) ? Number((iv30 - iv30_1m).toFixed(2)) : null,
    iv_rank: roundOrNull(raw.iv_rank, 1),
    iv_rank_1m: roundOrNull(raw.iv_rank_1m, 1),
    iv_percentile_1y: roundOrNull(raw.iv_percentile_1y, 1),
    iv_percentile_1m: roundOrNull(raw.iv_percentile_1m, 1),
    realized_volatility: pctOrNull(raw.realized_volatility),
    hv1: pctOrNull(raw.volatility_1),
    hv5: pctOrNull(raw.volatility_5),
    hv7: pctOrNull(raw.volatility_7),
    hv14: pctOrNull(raw.volatility_14),
    hv30,
    hv60,
    hv90: pctOrNull(raw.volatility_90),
    hv180: pctOrNull(raw.volatility_180),
    hv365: pctOrNull(raw.volatility_365),
    iv30_vs_hv30: (iv30 !== null && hv30 !== null) ? Number((iv30 - hv30).toFixed(2)) : null,
    iv30_vs_hv60: (iv30 !== null && hv60 !== null) ? Number((iv30 - hv60).toFixed(2)) : null,
    steepness_180_30: roundOrNull(raw.steepness_180_30, 2),
    variance_risk_premium: pctOrNull(raw.variance_risk_premium),

    // Implied Moves
    implied_move_1: roundOrNull(raw.implied_move_1, 2),
    implied_move_perc_1: pctOrNull(raw.implied_move_perc_1),
    implied_move_5: roundOrNull(raw.implied_move_5, 2),
    implied_move_perc_5: pctOrNull(raw.implied_move_perc_5),
    implied_move_7: roundOrNull(raw.implied_move_7, 2),
    implied_move_perc_7: pctOrNull(raw.implied_move_perc_7),
    implied_move_14: roundOrNull(raw.implied_move_14, 2),
    implied_move_perc_14: pctOrNull(raw.implied_move_perc_14),
    implied_move_30: roundOrNull(raw.implied_move_30, 2),
    implied_move_perc_30: pctOrNull(raw.implied_move_perc_30),
    implied_move_60: roundOrNull(raw.implied_move_60, 2),
    implied_move_perc_60: pctOrNull(raw.implied_move_perc_60),
    implied_move_90: roundOrNull(raw.implied_move_90, 2),
    implied_move_perc_90: pctOrNull(raw.implied_move_perc_90),
    implied_move_180: roundOrNull(raw.implied_move_180, 2),
    implied_move_perc_180: pctOrNull(raw.implied_move_perc_180),
    implied_move_365: roundOrNull(raw.implied_move_365, 2),
    implied_move_perc_365: pctOrNull(raw.implied_move_perc_365),

    // Options Volume & OI
    total_option_volume: optionVolume,
    call_volume: callVol,
    put_volume: putVol,
    put_call_ratio: roundOrNull(raw.put_call_ratio, 2),
    avg_30_day_option_volume: avg30OptionVol,
    avg_30_day_call_volume: numOrNull(raw.avg_30_day_call_volume) !== null ? Math.round(numOrNull(raw.avg_30_day_call_volume)) : null,
    avg_30_day_put_volume: numOrNull(raw.avg_30_day_put_volume) !== null ? Math.round(numOrNull(raw.avg_30_day_put_volume)) : null,
    avg_3_day_call_volume: numOrNull(raw.avg_3_day_call_volume) !== null ? Math.round(numOrNull(raw.avg_3_day_call_volume)) : null,
    avg_3_day_put_volume: numOrNull(raw.avg_3_day_put_volume) !== null ? Math.round(numOrNull(raw.avg_3_day_put_volume)) : null,
    avg_7_day_call_volume: numOrNull(raw.avg_7_day_call_volume) !== null ? Math.round(numOrNull(raw.avg_7_day_call_volume)) : null,
    avg_7_day_put_volume: numOrNull(raw.avg_7_day_put_volume) !== null ? Math.round(numOrNull(raw.avg_7_day_put_volume)) : null,
    option_volume_ratio: avg30OptionVol > 0 ? Number((optionVolume / avg30OptionVol).toFixed(2)) : null,
    prev_day_option_volume: numOrNull(raw.prev_day_option_volume),
    prev_2_day_option_volume: numOrNull(raw.prev_2_day_option_volume),
    prev_3_day_option_volume: numOrNull(raw.prev_3_day_option_volume),
    prev_4_day_option_volume: numOrNull(raw.prev_4_day_option_volume),
    prev_call_volume: numOrNull(raw.prev_call_volume),
    prev_put_volume: numOrNull(raw.prev_put_volume),
    total_open_interest: numOrNull(raw.total_open_interest),
    call_open_interest: numOrNull(raw.call_open_interest),
    put_open_interest: numOrNull(raw.put_open_interest),
    prev_call_oi: numOrNull(raw.prev_call_oi),
    prev_put_oi: numOrNull(raw.prev_put_oi),
    avg_30_day_call_oi: numOrNull(raw.avg_30_day_call_oi) !== null ? Math.round(numOrNull(raw.avg_30_day_call_oi)) : null,
    avg_30_day_put_oi: numOrNull(raw.avg_30_day_put_oi) !== null ? Math.round(numOrNull(raw.avg_30_day_put_oi)) : null,
    call_volume_ask_side: numOrNull(raw.call_volume_ask_side),
    call_volume_bid_side: numOrNull(raw.call_volume_bid_side),
    call_volume_mid_side: numOrNull(raw.call_volume_mid_side),
    put_volume_ask_side: numOrNull(raw.put_volume_ask_side),
    put_volume_bid_side: numOrNull(raw.put_volume_bid_side),
    put_volume_mid_side: numOrNull(raw.put_volume_mid_side),

    // Options Flow & GEX
    net_premium: numOrNull(raw.net_premium),
    call_premium: numOrNull(raw.call_premium),
    put_premium: numOrNull(raw.put_premium),
    net_call_premium: numOrNull(raw.net_call_premium),
    net_put_premium: numOrNull(raw.net_put_premium),
    call_premium_mid_side: numOrNull(raw.call_premium_mid_side),
    put_premium_mid_side: numOrNull(raw.put_premium_mid_side),
    bullish_premium: numOrNull(raw.bullish_premium),
    bearish_premium: numOrNull(raw.bearish_premium),
    repeated_hits: numOrNull(raw.repeated_hits),
    cum_dir_delta: numOrNull(raw.cum_dir_delta),
    cum_dir_gamma: numOrNull(raw.cum_dir_gamma),
    cum_dir_vega: numOrNull(raw.cum_dir_vega),
    gex_daily_net_gex: numOrNull(raw.gex_daily_net_gex),
    gex_daily_call_gex: numOrNull(raw.gex_daily_call_gex),
    gex_daily_put_gex: numOrNull(raw.gex_daily_put_gex),
    gex_ratio: roundOrNull(raw.gex_ratio, 2),
    gex_net_change: numOrNull(raw.gex_net_change),
    gex_perc_change: pctOrNull(raw.gex_perc_change),
    gex_daily_net_delta: numOrNull(raw.gex_daily_net_delta),
    gex_daily_call_delta: numOrNull(raw.gex_daily_call_delta),
    gex_daily_put_delta: numOrNull(raw.gex_daily_put_delta),
    gex_daily_net_vanna: numOrNull(raw.gex_daily_net_vanna),
    gex_daily_call_vanna: numOrNull(raw.gex_daily_call_vanna),
    gex_daily_put_vanna: numOrNull(raw.gex_daily_put_vanna),
    gex_daily_net_charm: numOrNull(raw.gex_daily_net_charm),
    gex_daily_call_charm: numOrNull(raw.gex_daily_call_charm),
    gex_daily_put_charm: numOrNull(raw.gex_daily_put_charm),
    gex_gamma_per_one_percent_move_oi: numOrNull(raw.gex_gamma_per_one_percent_move_oi),
    gex_gamma_per_one_percent_move_vol: numOrNull(raw.gex_gamma_per_one_percent_move_vol),
    gex_gamma_per_one_percent_move_dir: numOrNull(raw.gex_gamma_per_one_percent_move_dir),
    gex_delta_per_one_percent_move_oi: numOrNull(raw.gex_delta_per_one_percent_move_oi),
    gex_delta_per_one_percent_move_vol: numOrNull(raw.gex_delta_per_one_percent_move_vol),
    gex_vanna_per_one_percent_move_oi: numOrNull(raw.gex_vanna_per_one_percent_move_oi),
    gex_vanna_per_one_percent_move_vol: numOrNull(raw.gex_vanna_per_one_percent_move_vol),
    gex_vanna_per_one_percent_move_dir: numOrNull(raw.gex_vanna_per_one_percent_move_dir),
    gex_charm_per_one_percent_move_oi: numOrNull(raw.gex_charm_per_one_percent_move_oi),
    gex_charm_per_one_percent_move_vol: numOrNull(raw.gex_charm_per_one_percent_move_vol),
    gex_charm_per_one_percent_move_dir: numOrNull(raw.gex_charm_per_one_percent_move_dir),

    // Underlying Volume & Short Interest
    stock_volume: numOrNull(raw.stock_volume),
    avg30_volume: numOrNull(raw.avg30_volume) !== null ? Math.round(numOrNull(raw.avg30_volume)) : null,
    relative_volume: roundOrNull(raw.relative_volume, 2),
    short_int: pctOrNull(raw.short_int),
    etf_share_flow: numOrNull(raw.etf_share_flow),
    reg_sho_status: raw.reg_sho_status || null,

    // Events & Dividends
    next_earnings_date: raw.next_earnings_date || null,
    days_to_earnings: daysBetween(raw.next_earnings_date),
    last_earnings_date: raw.last_earnings_date || null,
    last_earnings_price: roundOrNull(raw.last_earnings_price, 2),
    er_time: raw.er_time || null,
    earnings_perc: pctOrNull(raw.earnings_perc),
    rv_1d_last_12q: pctOrNull(raw.rv_1d_last_12q),
    next_dividend_date: raw.next_dividend_date || null,
    days_to_dividend: daysBetween(raw.next_dividend_date),
    latest_dividend_date: raw.latest_dividend_date || null,
    latest_dividend_payment_date: raw.latest_dividend_payment_date || null,
    latest_dividend: roundOrNull(raw.latest_dividend, 3),
    ttm_dividend: roundOrNull(raw.ttm_dividend, 3),
    dividend_yield: pctOrNull(raw.dividend_yield),

    // Technicals
    rsi_14: roundOrNull(raw.rsi_14, 1),
    mfi_14: roundOrNull(raw.mfi_14, 1),
    adx_14: roundOrNull(raw.adx_14, 1),
    cci_14: roundOrNull(raw.cci_14, 1),
    willr_14: roundOrNull(raw.willr_14, 1),
    aroon_14_up: roundOrNull(raw.aroon_14_up, 1),
    aroon_14_down: roundOrNull(raw.aroon_14_down, 1),
    atr_14: roundOrNull(raw.atr_14, 2),
    obv: numOrNull(raw.obv),
    sma_10: roundOrNull(raw.sma_10, 2),
    sma_14: roundOrNull(raw.sma_14, 2),
    sma_20: roundOrNull(raw.sma_20, 2),
    sma_50: roundOrNull(raw.sma_50, 2),
    sma_200: roundOrNull(raw.sma_200, 2),
    ema_9: roundOrNull(raw.ema_9, 2),
    ema_14: roundOrNull(raw.ema_14, 2),
    ema_20: roundOrNull(raw.ema_20, 2),
    ema_21: roundOrNull(raw.ema_21, 2),
    ema_50: roundOrNull(raw.ema_50, 2),
    macd_12_26_9: roundOrNull(raw.macd_12_26_9, 2),
    macd_12_26_9_signal: roundOrNull(raw.macd_12_26_9_signal, 2),
    macd_12_26_9_histogram: roundOrNull(raw.macd_12_26_9_histogram, 2),
    bb_14_2_upper: roundOrNull(raw.bb_14_2_upper, 2),
    bb_14_2_middle: roundOrNull(raw.bb_14_2_middle, 2),
    bb_14_2_lower: roundOrNull(raw.bb_14_2_lower, 2),
    bb_20_2_upper: roundOrNull(raw.bb_20_2_upper, 2),
    bb_20_2_middle: roundOrNull(raw.bb_20_2_middle, 2),
    bb_20_2_lower: roundOrNull(raw.bb_20_2_lower, 2),
    stoch_5_3_3_k: roundOrNull(raw.stoch_5_3_3_k, 1),
    stoch_5_3_3_d: roundOrNull(raw.stoch_5_3_3_d, 1),

    // Growth & Insiders
    eps_growth_4q: pctOrNull(raw.eps_growth_4q),
    eps_growth_8q: pctOrNull(raw.eps_growth_8q),
    eps_growth_12q: pctOrNull(raw.eps_growth_12q),
    eps_growth_16q: pctOrNull(raw.eps_growth_16q),
    insider_buy_volume_3m: numOrNull(raw.insider_buy_volume_3m),
    insider_sell_volume_3m: numOrNull(raw.insider_sell_volume_3m),
    insider_buy_volume_6m: numOrNull(raw.insider_buy_volume_6m),
    insider_sell_volume_6m: numOrNull(raw.insider_sell_volume_6m),
    insider_buy_volume_12m: numOrNull(raw.insider_buy_volume_12m),
    insider_sell_volume_12m: numOrNull(raw.insider_sell_volume_12m)
  };
}

