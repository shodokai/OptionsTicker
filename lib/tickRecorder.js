import fs from 'node:fs';
import path from 'node:path';

// ============================================================================
// Lightweight NDJSON Live Tick Recorder & Replay Loader (Module 6 Companion)
// ============================================================================
// Appends compact vendor-agnostic JSONL records (`ul`, `chain`, `trade`) to:
//   data/ticks/YYYY-MM-DD/<SYMBOL>.ndjson
// so live trading sessions can be replayed directly through `runMarkoutBacktest`
// to calibrate alpha, beta, fadeGain, and tau against real hedged P&L.
// ============================================================================

function formatUtcDate(tsMs = Date.now()) {
  return new Date(tsMs).toISOString().slice(0, 10);
}

export class TickRecorder {
  constructor({
    baseDir = path.resolve(process.cwd(), 'data/ticks'),
    enabled = false,
    minUlIntervalMs = 250,
    minChainIntervalMs = 5000
  } = {}) {
    this.baseDir = baseDir;
    this.enabled = Boolean(enabled);
    this.minUlIntervalMs = minUlIntervalMs;
    this.minChainIntervalMs = minChainIntervalMs;

    this.lastUlTs = new Map();
    this.lastChainTs = new Map();
    this.writtenCount = 0;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    return this.enabled;
  }

  _filePath(symbol, tsMs) {
    const sym = String(symbol || 'UNKNOWN').toUpperCase().replace(/[^A-Z0-9._-]/g, '');
    const dayDir = path.join(this.baseDir, formatUtcDate(tsMs));
    if (!fs.existsSync(dayDir)) fs.mkdirSync(dayDir, { recursive: true });
    return path.join(dayDir, `${sym}.ndjson`);
  }

  _append(symbol, record) {
    if (!this.enabled) return false;
    try {
      const fp = this._filePath(symbol, record.tsMs);
      fs.appendFileSync(fp, `${JSON.stringify(record)}\n`, 'utf8');
      this.writtenCount++;
      return true;
    } catch {
      return false;
    }
  }

  recordUnderlying(symbol, { bid, ask, bidSize, askSize, last, tsMs = Date.now() }) {
    if (!this.enabled) return false;
    const sym = String(symbol || '').toUpperCase();
    const prev = this.lastUlTs.get(sym) || 0;
    if (tsMs - prev < this.minUlIntervalMs) return false;
    this.lastUlTs.set(sym, tsMs);
    return this._append(sym, {
      tsMs,
      type: 'ul',
      bid: Number.isFinite(Number(bid)) ? Number(bid) : null,
      ask: Number.isFinite(Number(ask)) ? Number(ask) : null,
      bidSize: Number.isFinite(Number(bidSize)) ? Number(bidSize) : null,
      askSize: Number.isFinite(Number(askSize)) ? Number(askSize) : null,
      last: Number.isFinite(Number(last)) ? Number(last) : null
    });
  }

  recordChain(symbol, expiry, { spot, strikes = [], tsMs = Date.now() }) {
    if (!this.enabled) return false;
    const sym = String(symbol || '').toUpperCase();
    const key = `${sym}|${expiry}`;
    const prev = this.lastChainTs.get(key) || 0;
    if (tsMs - prev < this.minChainIntervalMs) return false;
    this.lastChainTs.set(key, tsMs);

    // Compact strike payload (only fields needed by Modules 1-6)
    const compact = [];
    for (const r of strikes) {
      const K = Number(r?.strike);
      if (!Number.isFinite(K) || K <= 0) continue;
      compact.push({
        strike: K,
        call: r.call ? { bid: r.call.bid ?? null, ask: r.call.ask ?? null, bidSize: r.call.bidSize ?? null, askSize: r.call.askSize ?? null } : null,
        put: r.put ? { bid: r.put.bid ?? null, ask: r.put.ask ?? null, bidSize: r.put.bidSize ?? null, askSize: r.put.askSize ?? null } : null
      });
    }
    return this._append(sym, {
      tsMs,
      type: 'chain',
      expiry,
      spot: Number.isFinite(Number(spot)) ? Number(spot) : null,
      strikes: compact
    });
  }

  recordTrade(symbol, { expiry, strike, isCall = true, price, size, bid, ask, conditionCode, tags, tsMs = Date.now() }) {
    if (!this.enabled) return false;
    const sym = String(symbol || '').toUpperCase();
    return this._append(sym, {
      tsMs,
      type: 'trade',
      expiry,
      strike: Number(strike),
      isCall: Boolean(isCall),
      price: Number(price),
      size: Number(size),
      bid: Number.isFinite(Number(bid)) ? Number(bid) : null,
      ask: Number.isFinite(Number(ask)) ? Number(ask) : null,
      conditionCode: conditionCode || null,
      tags: Array.isArray(tags) ? tags : []
    });
  }

  getStatus() {
    return {
      enabled: this.enabled,
      baseDir: this.baseDir,
      writtenCount: this.writtenCount
    };
  }
}

/**
 * Load recorded NDJSON tick events from disk, optionally filtered by expiry,
 * ready to pass directly into `runMarkoutBacktest`.
 */
export function loadNdjsonEvents(filePath, { expiry = null } = {}) {
  if (!fs.existsSync(filePath)) return [];
  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  const events = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (expiry && obj.type !== 'ul' && obj.expiry && obj.expiry !== expiry) continue;
      events.push(obj);
    } catch {
      // skip malformed line
    }
  }
  return events.sort((a, b) => Number(a.tsMs) - Number(b.tsMs));
}
