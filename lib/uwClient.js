import EventEmitter from 'node:events';
import WebSocket from 'ws';
import {
  normalizeOptionTrade,
  normalizeFlowAlert,
  sanitizeSymbol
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
    this.scope = 'portfolio'; // 'portfolio' | 'all'
    this.symbols = [];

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
    this.seenIds = new Set();

    // Telemetry
    this.msgsTotal = 0;
    this.msgsWindowCount = 0;
    this.msgsPerSec = 0;
    this.lastMessageAt = null;
    this.rateLimitRemaining = null;
    this.rateLimitLimit = null;

    this.metricsTimer = setInterval(() => {
      this.msgsPerSec = this.msgsWindowCount;
      this.msgsWindowCount = 0;
    }, 1000);
  }

  getStatus() {
    return {
      mode: this.mode,
      wsChannelMode: this.wsChannelMode,
      status: this.mode === 'sim' ? 'simulated' : this.status,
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

    if (scope && ['portfolio', 'all'].includes(scope) && scope !== this.scope) {
      this.scope = scope;
      needsChannelSync = true;
    }

    if (Array.isArray(symbols)) {
      const normalized = Array.from(new Set(symbols.map(sanitizeSymbol).filter(Boolean))).sort();
      const prev = this.symbols.join(',');
      const next = normalized.join(',');
      if (prev !== next) {
        this.symbols = normalized;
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

  startActiveMode() {
    this.stopWs();
    this.stopRestPolling();
    this.lastError = null;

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

  computeDesiredChannels() {
    const desired = new Set();

    // Subscribe once to global `price` channel for live spot prices (recommended by UW docs)
    desired.add('price');

    if (this.wsChannelMode === 'flow-alerts' || this.wsChannelMode === 'both') {
      desired.add('flow-alerts');
    }

    if (this.wsChannelMode === 'option_trades' || this.wsChannelMode === 'both') {
      if (this.scope === 'all' || this.symbols.length === 0) {
        desired.add('option_trades');
      } else {
        for (const sym of this.symbols) {
          desired.add(`option_trades:${sym}`);
        }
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
    });

    ws.on('message', (data) => {
      if (this.ws !== ws) return;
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
      const reason = reasonBuf ? reasonBuf.toString('utf8') : '';
      this.ws = null;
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
      const price = Number(payload.close);
      if (sym && Number.isFinite(price)) {
        this.emit('price', { symbol: sym, price, time: payload.time, vol: payload.vol });
      }
      return;
    }

    if (channel === 'flow-alerts') {
      const print = normalizeFlowAlert(payload, 'uw:flow-alerts');
      if (print && this.rememberId(print.id)) {
        this.emit('print', print);
      }
      return;
    }

    if (channel === 'option_trades' || channel.startsWith('option_trades:')) {
      const print = normalizeOptionTrade(payload, 'uw:option_trades');
      if (print && this.rememberId(print.id)) {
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
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try { sock.close(1000, 'client_stop'); } catch { /* ignore */ }
    }
    this.joinedChannels.clear();
    this.confirmedChannels.clear();
  }

  // --- REST API Backfill & Polling (works on Starter, Basic, and Advanced tiers) ---

  async fetchUwJson(path, params = {}) {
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

    if (!res.ok) {
      let bodyText = '';
      try { bodyText = await res.text(); } catch { /* ignore */ }
      if (res.status === 401) {
        throw new Error('HTTP 401 Unauthorized — Check your Unusual Whales API key (must be a valid UUID token).');
      }
      if (res.status === 403) {
        throw new Error(`HTTP 403 Forbidden — Your Unusual Whales subscription tier does not include ${path}.`);
      }
      if (res.status === 429) {
        throw new Error(`HTTP 429 Rate Limited — ${bodyText || 'Slow down requests or check daily quota.'}`);
      }
      throw new Error(`HTTP ${res.status} from ${path}: ${bodyText.slice(0, 180)}`);
    }

    return res.json();
  }

  /**
   * Backfill recent flow alerts or per-ticker recent flows via Unusual Whales REST API.
   */
  async backfill({ symbols = [], limit = 100, newerThanSec = null, source = 'flow-alerts' } = {}) {
    const results = [];

    if (source === 'recent-flows' && symbols.length > 0) {
      // Respect UW's 3-concurrent-request limit
      const batchSize = 3;
      const targets = symbols.slice(0, 12);
      for (let i = 0; i < targets.length; i += batchSize) {
        const chunk = targets.slice(i, i + batchSize);
        const settled = await Promise.allSettled(
          chunk.map(sym => this.fetchUwJson(`/api/stock/${encodeURIComponent(sym)}/flow-recent`))
        );
        for (const item of settled) {
          if (item.status === 'fulfilled' && Array.isArray(item.value?.data)) {
            for (const row of item.value.data) {
              const norm = normalizeOptionTrade(row, 'uw:rest-recent');
              if (norm) results.push(norm);
            }
          }
        }
      }
    } else {
      // Fetch market-wide or single-ticker flow alerts
      const params = { limit: Math.min(200, Math.max(10, limit)) };
      if (symbols.length === 1) params.ticker_symbol = symbols[0];
      if (newerThanSec) params.newer_than = newerThanSec;

      const json = await this.fetchUwJson('/api/option-trades/flow-alerts', params);
      const rows = Array.isArray(json?.data) ? json.data : [];
      for (const row of rows) {
        const norm = normalizeFlowAlert(row, 'uw:rest-alerts');
        if (norm) results.push(norm);
      }
    }

    // Sort newest first
    results.sort((a, b) => b.timestamp - a.timestamp);
    return results;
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
        const rows = await this.backfill({
          symbols: this.scope === 'portfolio' && this.symbols.length === 1 ? this.symbols : [],
          limit: 100,
          newerThanSec: this.lastRestNewestSec
        });

        this.status = 'connected';
        this.lastError = null;
        this.lastMessageAt = Date.now();

        let emitted = 0;
        // Emit oldest -> newest so UI prepends newest at top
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

  emitStatus() {
    this.emit('status', this.getStatus());
  }

  destroy() {
    clearInterval(this.metricsTimer);
    this.stopWs();
    this.stopRestPolling();
  }
}
