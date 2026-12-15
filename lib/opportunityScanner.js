// ============================================================================
// Opportunities Scanner — Resting Market Edge Engine (Feed-Agnostic)
//
// Evaluates option chains (from UW REST snapshots today, or streaming OPRA
// NBBO quotes in the future) against live Theo surfaces + user Leans/Pins to
// surface contracts flashing outside NBBO (>= $0.01 executable edge).
// ============================================================================

/**
 * Round price / edge to nearest cent ($0.01) — matches 2-decimal PRICER AdjTh & MID display.
 */
export function roundCent(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

/**
 * Legacy helper kept for compatibility; rounds to nearest half-cent ($0.005).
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
  // Never emit automated opportunities from an unfitted default 30%-vol placeholder surface
  // (e.g. wide/illiquid chains where fitCount === 0) unless the user manually pinned parameters.
  if (surface && !manualPinned && Number(surface.fitCount || 0) === 0) {
    return [];
  }
  const confPct = Number(surface?.confidencePct || 0);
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
      const adjTh = roundCent(adjThRaw);
      const theoRounded = roundCent(rawTheo);

      // Exact 2-decimal PRICER outside-BBO edge check (strictly >= minEdge, default $0.01)
      let side = null;
      let edge = 0;
      const edgeAboveAsk = hasAsk ? roundCent(adjTh - ask) : 0;
      const edgeBelowBid = hasBid ? roundCent(bid - adjTh) : 0;
      if (hasAsk && edgeAboveAsk >= minEdge - 1e-9) {
        side = 'BUY';
        edge = edgeAboveAsk;
      } else if (hasBid && edgeBelowBid >= minEdge - 1e-9) {
        side = 'SELL';
        edge = edgeBelowBid;
      } else {
        continue;
      }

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

      // Cabinet / short-tail-risk / zero-bid cheap wing classification
      const rawCabinet = (hasBid && bid <= 0.10 && relSpread >= 0.50)
        || (hasBid && bid <= 0.05 && (spread === null || spread >= 0.05))
        || (!hasBid && hasAsk && ask <= 0.25)
        || (absDelta !== null && absDelta < 0.05);

      const refPx = side === 'BUY' ? ask : bid;
      const edgePct = refPx > 0 ? Number(((edge / Math.max(0.05, refPx)) * 100).toFixed(1)) : 0;
      const volEdge = (vega && vega >= 0.002)
        ? Number(((side === 'BUY' ? edge : -edge) / vega).toFixed(2))
        : null;

      // Opportunity type classification — manual Exp pins or AbsA leans are NEVER suppressed as cabinet
      const isManualPin = manualPinned || Math.abs(lean) >= 0.001;
      const isCabinet = rawCabinet && !isManualPin;
      let category = 'CORE';
      if (isManualPin) {
        category = 'PINNED';
      } else if (isCabinet) {
        category = 'CABINET';
      } else if (absDelta !== null && (absDelta < 0.12 || absDelta > 0.88)) {
        category = 'WING';
      }

      const tags = [];
      if (manualPinned) tags.push('PIN');
      if (Math.abs(lean) >= 0.001) tags.push('LEAN');
      if (rawCabinet) tags.push('CABINET');
      if (surface?.isHtb) tags.push('HTB');

      const execCost = Number.isFinite(Number(sideObj.execCost)) ? Number(Number(sideObj.execCost).toFixed(4)) : 0;
      const netEdge = roundCent(edge - execCost);
      const flowTheo = Number.isFinite(Number(sideObj.flowTheo)) ? roundCent(Number(sideObj.flowTheo)) : theoRounded;
      const flowShiftVolPts = Number.isFinite(Number(sideObj.flowShiftVolPts)) ? Number(Number(sideObj.flowShiftVolPts).toFixed(2)) : 0;

      out.push({
        id: `${sym}:${exp}:${K}:${typeChar}`,
        symbol: sym,
        expiry: exp,
        dte,
        strike: K,
        type: typeChar,
        side, // 'BUY' | 'SELL'
        edge, // positive $ magnitude outside BBO (cent rounded)
        signedEdge: side === 'BUY' ? edge : -edge,
        execCost,
        netEdge,
        edgePct,
        volEdge,
        bid: hasBid ? Number(bid.toFixed(2)) : null,
        ask: hasAsk ? Number(ask.toFixed(2)) : null,
        bidSize: Number.isFinite(Number(sideObj.bidSize)) ? Number(sideObj.bidSize) : null,
        askSize: Number.isFinite(Number(sideObj.askSize)) ? Number(sideObj.askSize) : null,
        spread: spread !== null ? Number(spread.toFixed(2)) : null,
        relSpread: Number(relSpread.toFixed(3)),
        theo: theoRounded,
        flowTheo,
        flowShiftVolPts,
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
 * Multi-symbol resting-edge book with quote-freshness, spot-drift guardrails,
 * per-symbol AbsA lean persistence, and priority auto-reverify selection.
 */
export class OpportunityBook {
  constructor({ maxChains = 240 } = {}) {
    this.maxChains = maxChains;
    // key: `${symbol}:${expiry}` -> { symbol, expiry, spotAtSnapshot, snapshotAt, strikes, surface, items: [...] }
    this.byChain = new Map();
    // symbol -> { lastScannedAt, expiries: [...], opportunityCount, lastError }
    this.symbolStatus = new Map();
    // symbol -> { "YYYY-MM-DD:strike:C": leanDollar }
    this.leansBySymbol = new Map();
  }

  getLeans(symbol) {
    const sym = String(symbol || '').trim().toUpperCase();
    return this.leansBySymbol.get(sym) || null;
  }

  /**
   * Update saved AbsA leans for one symbol and immediately re-evaluate all cached chains for it.
   */
  setLeans(symbol, leansObj = {}) {
    const sym = String(symbol || '').trim().toUpperCase();
    if (!sym) return 0;
    const clean = {};
    if (leansObj && typeof leansObj === 'object') {
      for (const [k, v] of Object.entries(leansObj)) {
        const n = Number(v);
        if (Number.isFinite(n) && Math.abs(n) >= 0.001) clean[k] = n;
      }
    }
    if (Object.keys(clean).length > 0) {
      this.leansBySymbol.set(sym, clean);
    } else {
      this.leansBySymbol.delete(sym);
    }

    let updatedChains = 0;
    for (const entry of this.byChain.values()) {
      if (entry.symbol !== sym || !Array.isArray(entry.strikes)) continue;
      this.updateFromChain({
        symbol: sym,
        expiry: entry.expiry,
        strikes: entry.strikes,
        spot: entry.spotAtSnapshot,
        snapshotAt: entry.snapshotAt,
        surface: entry.surface,
        leans: clean,
        isReverify: false
      });
      updatedChains += 1;
    }
    return updatedChains;
  }

  updateFromChain({
    symbol,
    expiry,
    strikes = [],
    spot = null,
    snapshotAt = Date.now(),
    surface = null,
    leans = null,
    minEdge = 0.01,
    isReverify = false
  }) {
    const sym = String(symbol || '').trim().toUpperCase();
    const exp = String(expiry || '').trim();
    if (!sym || !exp) return [];

    const activeLeans = leans || this.leansBySymbol.get(sym) || null;
    const key = `${sym}:${exp}`;
    const prevEntry = this.byChain.get(key);
    const prevById = new Map();
    if (prevEntry && Array.isArray(prevEntry.items)) {
      for (const prev of prevEntry.items) prevById.set(prev.id, prev);
    }

    const items = evaluateChainOpportunities({
      symbol: sym,
      expiry: exp,
      strikes,
      spot,
      snapshotAt,
      surface,
      leans: activeLeans,
      minEdge,
      nowMs: snapshotAt
    }).map(it => {
      const prev = prevById.get(it.id);
      const sameSide = prev && prev.side === it.side;
      const seenCount = sameSide ? ((prev.seenCount || 1) + 1) : 1;
      const verified = Boolean(sameSide && (isReverify || seenCount >= 2));
      return {
        ...it,
        seenCount,
        verified
      };
    });

    if (!this.byChain.has(key) && this.byChain.size >= this.maxChains) {
      const oldestKey = this.byChain.keys().next().value;
      this.byChain.delete(oldestKey);
    }
    this.byChain.set(key, {
      symbol: sym,
      expiry: exp,
      spotAtSnapshot: Number.isFinite(Number(spot)) ? Number(spot) : (Number(surface?.spot) || null),
      snapshotAt,
      strikes,
      surface,
      items
    });

    this._refreshSymbolMeta(sym, snapshotAt, null);
    return items;
  }

  /**
   * Return (symbol, expiry) pairs that currently hold active non-cabinet opportunities
   * and have crossed the reverify age or spot-drift threshold — so the scanner can
   * immediately double-check just that series before moving on.
   */
  getChainsNeedingReverify({
    livePrices = {},
    reverifyAgeSec = 40,
    reverifyDriftPct = 0.35,
    maxAgeHardSec = 600,
    includeCabinet = false,
    excludeSymbols = null,
    nowMs = Date.now()
  } = {}) {
    const excludeSet = excludeSymbols
      ? new Set(Array.from(excludeSymbols).map(s => String(s || '').trim().toUpperCase()).filter(Boolean))
      : null;
    const due = [];
    for (const entry of this.byChain.values()) {
      if (excludeSet && excludeSet.has(entry.symbol)) continue;
      const relevant = includeCabinet ? entry.items : entry.items.filter(i => !i.isCabinet);
      if (relevant.length === 0) continue;

      const ageSec = Math.max(0, Math.round((nowMs - entry.snapshotAt) / 1000));
      if (ageSec > maxAgeHardSec) continue; // very old forgotten entry

      const liveSpot = Number(livePrices?.[entry.symbol]);
      const snapSpot = Number(entry.spotAtSnapshot);
      const driftPct = (Number.isFinite(liveSpot) && liveSpot > 0 && Number.isFinite(snapSpot) && snapSpot > 0)
        ? ((Math.abs(liveSpot - snapSpot) / snapSpot) * 100)
        : 0;

      if (ageSec >= reverifyAgeSec || driftPct >= reverifyDriftPct) {
        const topEdge = relevant.reduce((m, i) => Math.max(m, i.edge || 0), 0);
        due.push({
          symbol: entry.symbol,
          expiry: entry.expiry,
          ageSec,
          driftPct: Number(driftPct.toFixed(2)),
          topEdge,
          reason: driftPct >= reverifyDriftPct ? `spot ${driftPct.toFixed(2)}%` : `age ${ageSec}s`
        });
      }
    }
    // Prioritize highest-edge and stalest active opportunities first
    due.sort((a, b) => (b.topEdge - a.topEdge) || (b.ageSec - a.ageSec));
    return due;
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
    excludeSymbols = null,
    livePrices = {},
    maxAgeSec = 90,
    maxSpotDriftPct = 0.75,
    nowMs = Date.now()
  } = {}) {
    const allowSet = Array.isArray(symbols) && symbols.length > 0
      ? new Set(symbols.map(s => String(s || '').trim().toUpperCase()).filter(Boolean))
      : null;
    const excludeSet = excludeSymbols
      ? new Set(Array.from(excludeSymbols).map(s => String(s || '').trim().toUpperCase()).filter(Boolean))
      : null;

    const items = [];
    for (const entry of this.byChain.values()) {
      if (allowSet && !allowSet.has(entry.symbol)) continue;
      if (excludeSet && excludeSet.has(entry.symbol) && !(allowSet && allowSet.has(entry.symbol))) continue;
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

    // Default sort: fresh first, then verified, then largest $ edge descending
    items.sort((a, b) => {
      if (a.isStale !== b.isStale) return a.isStale ? 1 : -1;
      if (Boolean(b.verified) !== Boolean(a.verified)) return b.verified ? 1 : -1;
      if (b.edge !== a.edge) return b.edge - a.edge;
      return a.quoteAgeSec - b.quoteAgeSec;
    });

    const scannedSymbols = [];
    for (const [sym, meta] of this.symbolStatus.entries()) {
      if (allowSet && !allowSet.has(sym)) continue;
      if (excludeSet && excludeSet.has(sym) && !(allowSet && allowSet.has(sym))) continue;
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
