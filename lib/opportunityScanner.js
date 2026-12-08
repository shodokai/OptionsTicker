// ============================================================================
// Opportunities Scanner — Resting Market Edge Engine (Feed-Agnostic)
//
// Evaluates option chains (from UW REST snapshots today, or streaming OPRA
// NBBO quotes in the future) against live Theo surfaces + user Leans/Pins to
// surface contracts flashing outside NBBO (>= $0.01 executable edge).
// ============================================================================

/**
 * Round price / edge to nearest half-cent ($0.005) — matches PRICER AdjTh & MID display.
 */
export function roundHalfCent(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 200) / 200;
}

/**
 * Compute calendar DTE from YYYY-MM-DD expiry string.
 */
function computeDte(expiry, nowMs = Date.now()) {
  if (!expiry || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return null;
  const expMs = Date.parse(`${expiry}T20:00:00Z`);
  if (!Number.isFinite(expMs)) return null;
  return Math.max(0, Math.ceil((expMs - nowMs) / 86400000));
}

/**
 * Evaluate all resting outside-BBO opportunities in a single (symbol, expiry) chain snapshot.
 *
 * Exact PRICER flashing rule:
 *   - BUY  opportunity: ask > 0 AND (adjTh - ask) >= minEdge (default $0.01)
 *   - SELL opportunity: bid > 0 AND (bid - adjTh) >= minEdge (default $0.01)
 *
 * Feed-agnostic: works identically whether `strikes` came from UW REST or a live OPRA stream.
 */
export function evaluateChainOpportunities({
  symbol,
  expiry,
  strikes = [],
  spot = null,
  snapshotAt = Date.now(),
  surface = null,
  leans = null, // optional map/object: { "YYYY-MM-DD:strike:C": leanDollar }
  minEdge = 0.01,
  nowMs = Date.now()
} = {}) {
  const sym = String(symbol || '').trim().toUpperCase();
  const exp = String(expiry || '').trim();
  if (!sym || !exp || !Array.isArray(strikes) || strikes.length === 0) return [];

  const dte = computeDte(exp, nowMs);
  const manualPinned = Boolean(surface?.manualPinned);
  const confPct = Number(surface?.confidencePct || 0);
  const recentTradeCount = Array.isArray(surface?.recentTrades) ? surface.recentTrades.length : 0;
  const hasRecentFlow = recentTradeCount > 0 && confPct >= 28;
  const spotVal = Number.isFinite(Number(spot)) && Number(spot) > 0
    ? Number(spot)
    : (Number(surface?.spot) || null);

  const getLean = (strike, typeChar) => {
    if (!leans) return 0;
    const key = `${exp}:${strike}:${typeChar}`;
    const raw = leans instanceof Map ? leans.get(key) : leans[key];
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  };

  const out = [];

  for (const row of strikes) {
    const K = Number(row?.strike);
    if (!Number.isFinite(K) || K <= 0) continue;

    for (const isCall of [true, false]) {
      const sideObj = isCall ? row.call : row.put;
      if (!sideObj) continue;

      const bid = Number(sideObj.bid);
      const ask = Number(sideObj.ask);
      const hasBid = Number.isFinite(bid) && bid > 0;
      const hasAsk = Number.isFinite(ask) && ask > 0;
      if (!hasBid && !hasAsk) continue;
      // Ignore crossed/locked markets (bad quote)
      if (hasBid && hasAsk && ask <= bid) continue;

      const rawTheo = Number(sideObj.theo);
      if (!Number.isFinite(rawTheo) || rawTheo < 0) continue;

      const typeChar = isCall ? 'C' : 'P';
      const lean = getLean(K, typeChar);
      const adjThRaw = Math.max(0, rawTheo + lean);
      const adjTh = roundHalfCent(adjThRaw);
      const theoRounded = roundHalfCent(rawTheo);

      // Exact PRICER outside-BBO edge check (strictly >= minEdge, default $0.01)
      let side = null;
      let rawEdge = 0;
      if (hasAsk && (adjThRaw - ask) >= minEdge - 1e-9) {
        side = 'BUY';
        rawEdge = adjThRaw - ask;
      } else if (hasBid && (bid - adjThRaw) >= minEdge - 1e-9) {
        side = 'SELL';
        rawEdge = bid - adjThRaw;
      } else {
        continue;
      }

      const edge = roundHalfCent(rawEdge);
      if (!edge || edge < minEdge - 1e-9) continue;

      const mid = (hasBid && hasAsk) ? (0.5 * (bid + ask)) : (hasAsk ? ask : bid);
      const spread = (hasBid && hasAsk) ? Math.max(0, ask - bid) : null;
      const relSpread = (spread !== null && mid > 0) ? (spread / Math.max(0.05, mid)) : 1.0;

      const delta = Number.isFinite(Number(sideObj.theoDelta))
        ? Number(sideObj.theoDelta)
        : (Number.isFinite(Number(sideObj.delta)) ? Number(sideObj.delta) : null);
      const absDelta = delta !== null ? Math.abs(delta) : null;
      const vega = Number.isFinite(Number(sideObj.theoVega))
        ? Number(sideObj.theoVega)
        : (Number.isFinite(Number(sideObj.vega)) ? Number(sideObj.vega) : null);
      const modelIv = Number.isFinite(Number(sideObj.theoIv)) ? Number(sideObj.theoIv) : null;
      const oi = Number.isFinite(Number(sideObj.openInterest ?? sideObj.oi))
        ? Number(sideObj.openInterest ?? sideObj.oi)
        : 0;
      const volume = Number.isFinite(Number(sideObj.volume)) ? Number(sideObj.volume) : 0;

      // Cabinet / short-tail-risk quote classification (matches skewModel.js)
      const isCabinet = (hasBid && bid <= 0.10 && relSpread >= 0.50)
        || (hasBid && bid <= 0.05 && (spread === null || spread >= 0.05))
        || (absDelta !== null && absDelta < 0.05);

      const refPx = side === 'BUY' ? ask : bid;
      const edgePct = refPx > 0 ? Number(((edge / Math.max(0.05, refPx)) * 100).toFixed(1)) : 0;
      const volEdge = (vega && vega >= 0.002)
        ? Number(((side === 'BUY' ? edge : -edge) / vega).toFixed(2))
        : null;

      // Opportunity type classification
      const isManualPin = manualPinned || Math.abs(lean) >= 0.001;
      let category = 'CORE';
      if (isManualPin) {
        category = 'PINNED';
      } else if (isCabinet) {
        category = 'CABINET';
      } else if (hasRecentFlow) {
        category = 'POST_FLOW';
      } else if (absDelta !== null && (absDelta < 0.12 || absDelta > 0.88)) {
        category = 'WING';
      }

      const tags = [];
      if (manualPinned) tags.push('PIN');
      if (Math.abs(lean) >= 0.001) tags.push('LEAN');
      if (hasRecentFlow) tags.push('FLOW');
      if (isCabinet) tags.push('CABINET');
      if (surface?.isHtb) tags.push('HTB');

      out.push({
        id: `${sym}:${exp}:${K}:${typeChar}`,
        symbol: sym,
        expiry: exp,
        dte,
        strike: K,
        type: typeChar,
        side, // 'BUY' | 'SELL'
        edge, // positive $ magnitude outside BBO (half-cent rounded)
        signedEdge: side === 'BUY' ? edge : -edge,
        edgePct,
        volEdge,
        bid: hasBid ? Number(bid.toFixed(2)) : null,
        ask: hasAsk ? Number(ask.toFixed(2)) : null,
        bidSize: Number.isFinite(Number(sideObj.bidSize)) ? Number(sideObj.bidSize) : null,
        askSize: Number.isFinite(Number(sideObj.askSize)) ? Number(sideObj.askSize) : null,
        spread: spread !== null ? Number(spread.toFixed(2)) : null,
        relSpread: Number(relSpread.toFixed(3)),
        theo: theoRounded,
        adjTh,
        lean: Number(lean.toFixed(3)),
        modelIv: modelIv !== null ? Number(modelIv.toFixed(1)) : null,
        delta: delta !== null ? Number(delta.toFixed(2)) : null,
        absDelta: absDelta !== null ? Number(absDelta.toFixed(3)) : null,
        vega: vega !== null ? Number(vega.toFixed(3)) : null,
        oi,
        volume,
        category,
        tags,
        isCabinet,
        isManualPin,
        confidencePct: confPct,
        spotAtSnapshot: spotVal !== null ? Number(spotVal.toFixed(3)) : null,
        snapshotAt
      });
    }
  }

  return out;
}

/**
 * Multi-symbol resting-edge book with quote-freshness & spot-drift guardrails.
 * Ready for both UW REST snapshots (today) and streaming OPRA NBBO updates (future).
 */
export class OpportunityBook {
  constructor({ maxChains = 240 } = {}) {
    this.maxChains = maxChains;
    // key: `${symbol}:${expiry}` -> { symbol, expiry, spotAtSnapshot, snapshotAt, items: [...] }
    this.byChain = new Map();
    // symbol -> { lastScannedAt, expiries: [...], opportunityCount, lastError }
    this.symbolStatus = new Map();
  }

  updateFromChain({
    symbol,
    expiry,
    strikes = [],
    spot = null,
    snapshotAt = Date.now(),
    surface = null,
    leans = null,
    minEdge = 0.01
  }) {
    const sym = String(symbol || '').trim().toUpperCase();
    const exp = String(expiry || '').trim();
    if (!sym || !exp) return [];

    const items = evaluateChainOpportunities({
      symbol: sym,
      expiry: exp,
      strikes,
      spot,
      snapshotAt,
      surface,
      leans,
      minEdge,
      nowMs: snapshotAt
    });

    const key = `${sym}:${exp}`;
    if (!this.byChain.has(key) && this.byChain.size >= this.maxChains) {
      const oldestKey = this.byChain.keys().next().value;
      this.byChain.delete(oldestKey);
    }
    this.byChain.set(key, {
      symbol: sym,
      expiry: exp,
      spotAtSnapshot: Number.isFinite(Number(spot)) ? Number(spot) : (Number(surface?.spot) || null),
      snapshotAt,
      items
    });

    this._refreshSymbolMeta(sym, snapshotAt, null);
    return items;
  }

  recordSymbolError(symbol, errorMsg, nowMs = Date.now()) {
    const sym = String(symbol || '').trim().toUpperCase();
    if (!sym) return;
    this._refreshSymbolMeta(sym, nowMs, String(errorMsg || 'Scan failed'));
  }

  clearSymbol(symbol) {
    const sym = String(symbol || '').trim().toUpperCase();
    for (const [k, entry] of this.byChain.entries()) {
      if (entry.symbol === sym) this.byChain.delete(k);
    }
    this.symbolStatus.delete(sym);
  }

  _refreshSymbolMeta(sym, nowMs, errorMsg) {
    let count = 0;
    const expiries = [];
    for (const entry of this.byChain.values()) {
      if (entry.symbol === sym) {
        expiries.push(entry.expiry);
        count += entry.items.length;
      }
    }
    expiries.sort();
    this.symbolStatus.set(sym, {
      symbol: sym,
      lastScannedAt: nowMs,
      expiries,
      opportunityCount: count,
      lastError: errorMsg || null
    });
  }

  /**
   * Return flattened opportunities enriched with live quoteAgeSec, spotDriftPct, and isStale flags.
   */
  getSnapshot({
    symbols = null,
    livePrices = {},
    maxAgeSec = 90,
    maxSpotDriftPct = 0.65,
    nowMs = Date.now()
  } = {}) {
    const allowSet = Array.isArray(symbols) && symbols.length > 0
      ? new Set(symbols.map(s => String(s || '').trim().toUpperCase()).filter(Boolean))
      : null;

    const items = [];
    for (const entry of this.byChain.values()) {
      if (allowSet && !allowSet.has(entry.symbol)) continue;
      const quoteAgeSec = Math.max(0, Math.round((nowMs - entry.snapshotAt) / 1000));
      const liveSpot = Number(livePrices?.[entry.symbol]);
      const snapSpot = Number(entry.spotAtSnapshot);
      const hasLiveSpot = Number.isFinite(liveSpot) && liveSpot > 0;
      const spotDriftPct = (hasLiveSpot && Number.isFinite(snapSpot) && snapSpot > 0)
        ? Number(((Math.abs(liveSpot - snapSpot) / snapSpot) * 100).toFixed(2))
        : 0;
      const isStale = quoteAgeSec > maxAgeSec || spotDriftPct > maxSpotDriftPct;
      const staleReason = quoteAgeSec > maxAgeSec
        ? `age>${maxAgeSec}s`
        : (spotDriftPct > maxSpotDriftPct ? `spot moved ${spotDriftPct.toFixed(2)}%` : null);

      for (const opp of entry.items) {
        items.push({
          ...opp,
          liveSpot: hasLiveSpot ? Number(liveSpot.toFixed(3)) : opp.spotAtSnapshot,
          quoteAgeSec,
          spotDriftPct,
          isStale,
          staleReason
        });
      }
    }

    // Default sort: fresh first, then largest $ edge descending
    items.sort((a, b) => {
      if (a.isStale !== b.isStale) return a.isStale ? 1 : -1;
      if (b.edge !== a.edge) return b.edge - a.edge;
      return a.quoteAgeSec - b.quoteAgeSec;
    });

    const scannedSymbols = [];
    for (const [sym, meta] of this.symbolStatus.entries()) {
      if (allowSet && !allowSet.has(sym)) continue;
      scannedSymbols.push(meta);
    }

    return {
      updatedAt: nowMs,
      totalCount: items.length,
      freshCount: items.filter(i => !i.isStale && !i.isCabinet).length,
      items,
      scannedSymbols
    };
  }
}
