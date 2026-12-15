// ============================================================================
// Module 1: Market Data & Tape Normalization (The Pre-Requisite)
//
// Responsibilities:
//   1. Clean underlying anchor (NBBO size-weighted micro-price, 50/50 ValPr,
//      or front-month future) with crossed/stale quote detection.
//   2. Filter bad / stale / crossed / locked / zero-bid / extreme-spread
//      option quotes and assign deterministic quote-quality & inverse-spread weights.
//   3. Parse OPRA trade condition codes & UW tags to separate lit single-leg
//      sweeps and auto-executions from multi-leg complex trades (MLCT),
//      floor crosses, and late / out-of-sequence / cancelled prints.
// ============================================================================

function toFiniteNum(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// ----------------------------------------------------------------------------
// 1. Underlying Anchor Normalization (Micro-Price / ValPr / Front-Month Future)
// ----------------------------------------------------------------------------

/**
 * Compute a clean, synchronized underlying anchor from live equity NBBO or a front-month future.
 *
 * Hierarchy:
 *   1. Explicit front-month future anchor (when `futurePrice` is supplied for index/ETF pricing)
 *   2. Size-weighted NBBO micro-price:  Micro = (Bid * qAsk + Ask * qBid) / (qBid + qAsk)
 *      (also reports 50/50 ValPr = 0.5 * Mid + 0.5 * Micro and raw Mid)
 *   3. Arithmetic NBBO Mid when sizes are absent
 *   4. Last trade price when NBBO is crossed, stale, missing, or live Last moved > 1% outside BBO
 *
 * @param {object} input
 * @returns {object} Normalized underlying anchor with freshness & quality metadata
 */
export function normalizeUnderlyingAnchor({
  symbol = '',
  bid = null,
  ask = null,
  bidSize = null,
  askSize = null,
  last = null,
  futurePrice = null,
  quoteTimeMs = null,
  nowMs = Date.now(),
  maxQuoteAgeMs = 15000,
  anchorMode = 'micro' // 'micro' (pure size-weighted micro-price) | 'valpr' (50% mid + 50% micro)
} = {}) {
  const sym = String(symbol || '').trim().toUpperCase();
  const b = toFiniteNum(bid, null);
  const a = toFiniteNum(ask, null);
  const qB = toFiniteNum(bidSize, null);
  const qA = toFiniteNum(askSize, null);
  const l = toFiniteNum(last, null);
  const fut = toFiniteNum(futurePrice, null);
  const qTs = toFiniteNum(quoteTimeMs, null);
  const quoteAgeMs = (qTs !== null && qTs > 0) ? Math.max(0, nowMs - qTs) : null;
  const isStale = quoteAgeMs !== null && quoteAgeMs > maxQuoteAgeMs;

  if (fut !== null && fut > 0) {
    return {
      symbol: sym,
      price: fut,
      micro: fut,
      mid: fut,
      valPrice: fut,
      bid: b,
      ask: a,
      bidSize: qB,
      askSize: qA,
      last: l,
      spread: (b !== null && a !== null && a >= b) ? Number((a - b).toFixed(4)) : null,
      spreadBps: (b !== null && a !== null && a >= b && fut > 0) ? Number((((a - b) / fut) * 10000).toFixed(2)) : null,
      quoteAgeMs,
      isStale: false,
      isCrossed: false,
      isLocked: false,
      source: 'future',
      quality: 1.0
    };
  }

  const hasBid = b !== null && b > 0;
  const hasAsk = a !== null && a > 0;
  const isCrossed = hasBid && hasAsk && a < b;
  const isLocked = hasBid && hasAsk && Math.abs(a - b) < 1e-9;
  const hasCleanBbo = hasBid && hasAsk && a > b;

  if (hasCleanBbo) {
    const mid = 0.5 * (b + a);
    const spread = a - b;
    const spreadBps = (spread / mid) * 10000;
    const hasSizes = qB !== null && qA !== null && qB > 0 && qA > 0;
    const micro = hasSizes ? ((b * qA + a * qB) / (qB + qA)) : mid;
    const valPrice = 0.5 * mid + 0.5 * micro;

    // Guard against stale REST NBBO when live WS last moved > 1% outside BBO
    const lastOutsideBbo = l !== null && l > 0 && (l > a * 1.01 || l < b * 0.99);
    if (lastOutsideBbo || (isStale && l !== null && l > 0)) {
      return {
        symbol: sym,
        price: l,
        micro,
        mid,
        valPrice,
        bid: b,
        ask: a,
        bidSize: qB,
        askSize: qA,
        last: l,
        spread: Number(spread.toFixed(4)),
        spreadBps: Number(spreadBps.toFixed(2)),
        quoteAgeMs,
        isStale: true,
        isCrossed: false,
        isLocked: false,
        source: lastOutsideBbo ? 'last_bbo_drift' : 'last_nbbo_stale',
        quality: 0.45
      };
    }

    const chosen = anchorMode === 'valpr' ? valPrice : micro;
    // Spread tightness quality: 1.0 for <= 5 bps, decays smoothly toward 0.25 at 100 bps
    const tightnessQ = clamp(Math.exp(-Math.max(0, spreadBps - 5) / 55), 0.25, 1.0);
    const freshnessQ = quoteAgeMs === null ? 0.90 : clamp(Math.exp(-quoteAgeMs / (maxQuoteAgeMs * 2)), 0.30, 1.0);
    const sizeBonus = hasSizes ? 1.0 : 0.92;

    return {
      symbol: sym,
      price: chosen,
      micro,
      mid,
      valPrice,
      bid: b,
      ask: a,
      bidSize: qB,
      askSize: qA,
      last: l,
      spread: Number(spread.toFixed(4)),
      spreadBps: Number(spreadBps.toFixed(2)),
      quoteAgeMs,
      isStale,
      isCrossed: false,
      isLocked: false,
      source: hasSizes ? (anchorMode === 'valpr' ? 'valpr' : 'micro') : 'mid',
      quality: Number((tightnessQ * freshnessQ * sizeBonus).toFixed(3))
    };
  }

  // Fallback to Last trade (or locked quote if Last is absent)
  const fallbackPx = (l !== null && l > 0) ? l : (isLocked ? b : null);
  return {
    symbol: sym,
    price: fallbackPx,
    micro: fallbackPx,
    mid: fallbackPx,
    valPrice: fallbackPx,
    bid: b,
    ask: a,
    bidSize: qB,
    askSize: qA,
    last: l,
    spread: (hasBid && hasAsk) ? Number((a - b).toFixed(4)) : null,
    spreadBps: null,
    quoteAgeMs,
    isStale,
    isCrossed,
    isLocked,
    source: fallbackPx !== null ? (isLocked && (l === null || l <= 0) ? 'locked_bbo' : 'last') : 'none',
    quality: fallbackPx !== null ? (isCrossed ? 0.25 : 0.50) : 0
  };
}

// ----------------------------------------------------------------------------
// 2. Option Chain Quote Hygiene & Quality Weighting
// ----------------------------------------------------------------------------

/**
 * Normalize & screen a single option quote (call or put) for bad, stale, crossed,
 * locked, zero-bid, or excessively wide markets and compute deterministic quality weights.
 */
export function normalizeOptionQuote(sideObj, {
  strike = null,
  isCall = true,
  spot = null,
  nowMs = Date.now(),
  maxQuoteAgeMs = 90000,
  maxRelSpread = 0.75,
  maxAbsSpreadPctSpot = 0.08
} = {}) {
  const K = toFiniteNum(strike, null);
  if (!sideObj || typeof sideObj !== 'object') {
    return {
      strike: K,
      side: isCall ? 'C' : 'P',
      isValid: false,
      rejectReason: 'missing',
      bid: null,
      ask: null,
      mid: null,
      micro: null,
      spread: null,
      relSpread: null,
      bidSize: null,
      askSize: null,
      quoteAgeMs: null,
      isCabinet: false,
      qualityWeight: 0,
      invSpreadWeight: 0
    };
  }

  const bid = toFiniteNum(sideObj.bid, null);
  const ask = toFiniteNum(sideObj.ask, null);
  const bidSize = toFiniteNum(sideObj.bidSize ?? sideObj.nbbo_bid_size, null);
  const askSize = toFiniteNum(sideObj.askSize ?? sideObj.nbbo_ask_size, null);
  const last = toFiniteNum(sideObj.last ?? sideObj.last_price, null);
  const qTs = toFiniteNum(sideObj.quoteTimeMs ?? sideObj.quote_time ?? sideObj.updatedAt, null);
  const quoteAgeMs = (qTs !== null && qTs > 0) ? Math.max(0, nowMs - (qTs < 1e12 ? qTs * 1000 : qTs)) : null;

  let rejectReason = null;
  if (bid === null || ask === null) {
    rejectReason = 'missing_bbo';
  } else if (bid < 0 || ask <= 0) {
    rejectReason = 'non_positive_px';
  } else if (ask < bid) {
    rejectReason = 'crossed';
  } else if (Math.abs(ask - bid) < 1e-9) {
    rejectReason = 'locked';
  } else if (bid <= 0) {
    rejectReason = 'zero_bid';
  } else if (quoteAgeMs !== null && quoteAgeMs > maxQuoteAgeMs) {
    rejectReason = 'stale_quote';
  }

  const spread = (bid !== null && ask !== null && ask >= bid) ? Number((ask - bid).toFixed(4)) : null;
  const mid = (bid !== null && ask !== null && ask >= bid) ? Number((0.5 * (bid + ask)).toFixed(4)) : null;
  const hasSizes = bidSize !== null && askSize !== null && bidSize > 0 && askSize > 0;
  const micro = (mid !== null && hasSizes)
    ? Number(((bid * askSize + ask * bidSize) / (bidSize + askSize)).toFixed(4))
    : mid;
  const relSpread = (spread !== null && mid !== null && mid > 0) ? (spread / Math.max(0.05, mid)) : null;

  if (!rejectReason && relSpread !== null) {
    const absLimit = (spot && spot > 0) ? Math.max(0.50, spot * maxAbsSpreadPctSpot) : Infinity;
    if ((relSpread > maxRelSpread && spread > 0.35) || spread > absLimit) {
      rejectReason = 'wide_spread';
    }
  }

  const isCabinet = Boolean(
    bid !== null && spread !== null && (
      (bid <= 0.10 && relSpread !== null && relSpread >= 0.50) ||
      (bid <= 0.05 && spread >= 0.05)
    )
  );

  const isValid = rejectReason === null;
  let qualityWeight = 0;
  let invSpreadWeight = 0;

  if (isValid) {
    // Smooth spread tightness score in (0.05, 1.0]: 2% relSpread -> ~0.95, 25% -> ~0.48, 60% -> ~0.18
    const spreadScore = clamp(Math.exp(-(relSpread || 0) * 2.8), 0.05, 1.0);
    // Freshness decay: 1.0 when fresh (or unknown timestamp from fresh snapshot), decays gently with age
    const freshScore = quoteAgeMs === null ? 0.95 : clamp(Math.exp(-quoteAgeMs / maxQuoteAgeMs), 0.20, 1.0);
    // Size depth bonus (if sizes reported): thin 1x1 penalized slightly vs 20x20+
    const minSz = hasSizes ? Math.min(bidSize, askSize) : null;
    const sizeScore = minSz === null ? 0.90 : clamp(0.75 + 0.25 * Math.min(1, Math.log10(1 + minSz) / 1.5), 0.75, 1.0);
    const cabinetFactor = isCabinet ? 0.15 : 1.0;

    qualityWeight = Number((spreadScore * freshScore * sizeScore * cabinetFactor).toFixed(4));
    invSpreadWeight = Number((1 / Math.max(0.01, spread + 0.01)).toFixed(4));
  }

  return {
    strike: K,
    side: isCall ? 'C' : 'P',
    isValid,
    rejectReason,
    bid,
    ask,
    mid,
    micro,
    last,
    spread,
    relSpread: relSpread !== null ? Number(relSpread.toFixed(4)) : null,
    bidSize,
    askSize,
    quoteAgeMs,
    isCabinet,
    qualityWeight,
    invSpreadWeight,
    raw: sideObj
  };
}

/**
 * Normalize an entire expiration chain of `{ strike, call, put }` rows and return
 * both cleaned per-strike quotes and chain-level health diagnostics.
 */
export function normalizeOptionChainQuotes(strikes = [], {
  spot = null,
  nowMs = Date.now(),
  maxQuoteAgeMs = 90000,
  maxRelSpread = 0.75,
  maxAbsSpreadPctSpot = 0.08,
  allowWideBookFallback = true
} = {}) {
  const runPass = (relLim, absLim) => {
    const normalizedStrikes = [];
    const rejectedByReason = {};
    let totalQuotes = 0;
    let validQuotes = 0;
    let validPairs = 0;
    let cabinetQuotes = 0;
    const relSpreads = [];
    const qualitySum = [];

    for (const row of (strikes || [])) {
      const K = toFiniteNum(row?.strike, null);
      if (K === null || K <= 0) continue;

      const call = normalizeOptionQuote(row.call, {
        strike: K, isCall: true, spot, nowMs, maxQuoteAgeMs, maxRelSpread: relLim, maxAbsSpreadPctSpot: absLim
      });
      const put = normalizeOptionQuote(row.put, {
        strike: K, isCall: false, spot, nowMs, maxQuoteAgeMs, maxRelSpread: relLim, maxAbsSpreadPctSpot: absLim
      });

      for (const q of [call, put]) {
        totalQuotes += 1;
        if (q.isValid) {
          validQuotes += 1;
          if (q.isCabinet) cabinetQuotes += 1;
          if (q.relSpread !== null) relSpreads.push(q.relSpread);
          qualitySum.push(q.qualityWeight);
        } else {
          const reason = q.rejectReason || 'unknown';
          rejectedByReason[reason] = (rejectedByReason[reason] || 0) + 1;
        }
      }

      if (call.isValid && put.isValid) validPairs += 1;
      normalizedStrikes.push({ strike: K, call, put });
    }

    normalizedStrikes.sort((a, b) => a.strike - b.strike);
    relSpreads.sort((a, b) => a - b);
    const medianRelSpread = relSpreads.length > 0
      ? Number(relSpreads[Math.floor(relSpreads.length / 2)].toFixed(4))
      : null;
    const chainQuality = qualitySum.length > 0
      ? Number((qualitySum.reduce((a, b) => a + b, 0) / qualitySum.length).toFixed(3))
      : 0;

    return {
      normalizedStrikes,
      stats: {
        totalStrikes: normalizedStrikes.length,
        totalQuotes,
        validQuotes,
        validPairs,
        cabinetQuotes,
        rejectedQuotes: totalQuotes - validQuotes,
        rejectedByReason,
        medianRelSpread,
        chainQuality,
        wideBookMode: false
      }
    };
  };

  const strict = runPass(maxRelSpread, maxAbsSpreadPctSpot);
  if (
    allowWideBookFallback &&
    strict.stats.validPairs === 0 &&
    (strict.stats.rejectedByReason.wide_spread || 0) >= 2
  ) {
    const relaxed = runPass(Math.max(maxRelSpread, 1.75), Math.max(maxAbsSpreadPctSpot, 0.15));
    if (relaxed.stats.validPairs > 0 || relaxed.stats.validQuotes > strict.stats.validQuotes) {
      relaxed.stats.wideBookMode = true;
      return relaxed;
    }
  }
  return strict;
}

// ----------------------------------------------------------------------------
// 3. OPRA Trade Condition Code & Tape Classifier
// ----------------------------------------------------------------------------

// Canonical OPRA condition codes (4-letter + standard single-letter OPRA codes)
const OPRA_CANCEL_CODES = new Set(['CANC', 'CANH', 'CANO', 'CANI', 'CNCL', 'CORR']);
const OPRA_LATE_CODES = new Set(['LATE', 'OSEQ', 'REOP', 'OPEN', 'ROTC', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q']);
const OPRA_MLCT_CODES = new Set([
  'MLCT', 'MLAT', 'MLFT', 'MLAN', 'MLIS', 'MLET', 'CBMO', 'CMBO', 'SLCN_ML',
  'MLEG', 'SPREAD', 'STRADDLE', 'STRANGLE', 'CONDOR', 'BUTTERFLY', 'MULTILEG',
  'MULTLEGAUTOEX', 'MULTLEGAUCT', 'MULTLEGCROSS', 'MULTLEGFLR'
]);
const OPRA_FLOOR_CROSS_CODES = new Set([
  'SLFT', 'SLCN', 'CROS', 'CROSS', 'FLOOR', 'QCC', 'QCCO', 'SINGLEGFLR', 'SINGLEGCROSS', 'EXFT'
]);
const OPRA_SWEEP_CODES = new Set([
  'ISOI', 'ISO', 'MESL', 'SLAI', 'INTERMARKETSWEEP', 'MULTIEXCHSWEEP', 'SINGLEGAUCTISO'
]);
const OPRA_SINGLE_AUCTION_CODES = new Set([
  'SLAN', 'SINGLEGAUCTNONISO', 'AUCT', 'AUCTION', 'PIM', 'PRIC', 'C2AU'
]);
const OPRA_LIT_AUTO_CODES = new Set([
  'AUTO', 'AUTOEXECUTION', 'REG', 'REGULAR', 'A', 'S', 'X', 'T'
]);

/**
 * Parse OPRA trade condition codes, UW flags, and execution tags into a strict
 * institutional tape classification separating:
 *   - LIT_SWEEP          : clean lit single-leg Intermarket Sweep (highest info content)
 *   - LIT_SINGLE         : clean lit single-leg electronic auto-execution
 *   - SINGLE_AUCTION     : single-leg price-improvement auction (SLAN / PIM)
 *   - MLCT               : multi-leg complex trade (spreads, combos, straddles, MLCT/MLAT/MLFT)
 *   - FLOOR_CROSS        : floor print, QCC, or negotiated cross (SLFT/SLCN)
 *   - LATE_OR_NONSTANDARD: late, out-of-sequence, reopening, or opening rotation print
 *   - CANCELLED          : cancelled / busted / corrected print
 *
 * Also computes aggressor side relative to NBBO (`ABOVE_ASK`, `ASK`, `MID`, `BID`, `BELOW_BID`).
 */
export function classifyOpraTrade(trade = {}) {
  if (!trade || typeof trade !== 'object') {
    return {
      category: 'LATE_OR_NONSTANDARD',
      codes: [],
      isLitSingleLeg: false,
      isSweep: false,
      isMultiLeg: false,
      isFloorOrCross: false,
      isLateOrOutOfSeq: true,
      isCancelled: false,
      aggressorSide: 'UNKNOWN',
      toxicityWeight: 0
    };
  }

  // Collect all raw condition code tokens from OPRA fields + UW tags
  const tokenSet = new Set();
  const addTokens = (val) => {
    if (!val) return;
    if (Array.isArray(val)) {
      for (const item of val) addTokens(item);
      return;
    }
    const parts = String(val).trim().toUpperCase().split(/[\s,;|/]+/).filter(Boolean);
    for (const p of parts) tokenSet.add(p.replace(/[^A-Z0-9_]/g, ''));
  };

  addTokens(trade.tradeCode ?? trade.trade_code);
  addTokens(trade.reportFlags ?? trade.report_flags);
  addTokens(trade.condition ?? trade.tradeCondition ?? trade.opraCode ?? trade.conditionCode);
  addTokens(trade.conditionCodes ?? trade.conditions);
  const rawTags = Array.isArray(trade.tags) ? trade.tags.map(t => String(t || '').toLowerCase()) : [];
  const tagJoined = rawTags.join(' ');

  const codes = Array.from(tokenSet);

  const isCancelled = Boolean(
    trade.canceled || trade.cancelled ||
    codes.some(c => OPRA_CANCEL_CODES.has(c)) ||
    /\b(cancel|busted|corr)\b/i.test(tagJoined)
  );

  const isLateOrOutOfSeq = Boolean(
    trade.isLate || trade.is_late || trade.outOfSeq ||
    codes.some(c => OPRA_LATE_CODES.has(c)) ||
    /(late|out[-_\s]?of[-_\s]?seq|reopen|opening_trade|extended)/i.test(tagJoined)
  );

  const isMultiLeg = Boolean(
    trade.isMultiLeg || trade.is_multileg || trade.multiLeg || trade.hasMultileg ||
    codes.some(c => OPRA_MLCT_CODES.has(c) || c.startsWith('ML')) ||
    /(multi[-_\s]?leg|combo|spread|straddle|strangle|condor|butterfly|calendar|diagonal|collar|reversal|conversion|stock_tied)/i.test(tagJoined)
  );

  const isFloorOrCross = Boolean(
    trade.isFloor || trade.hasFloor || trade.isCross ||
    codes.some(c => OPRA_FLOOR_CROSS_CODES.has(c)) ||
    /(floor|cross|qcc|slft|slcn)/i.test(tagJoined)
  );

  const isSweep = Boolean(
    trade.isSweep || trade.hasSweep ||
    codes.some(c => OPRA_SWEEP_CODES.has(c)) ||
    /(sweep|iso|intermarket)/i.test(tagJoined)
  );

  const isSingleAuction = Boolean(
    codes.some(c => OPRA_SINGLE_AUCTION_CODES.has(c)) ||
    /(auction|slan|pim)/i.test(tagJoined)
  );

  const isExplicitAuto = codes.some(c => OPRA_LIT_AUTO_CODES.has(c));

  // Strict priority order: Cancelled > Late/OSeq > Multi-Leg (MLCT) > Floor/Cross > Lit Sweep > Single Auction > Lit Single
  let category = 'LIT_SINGLE';
  if (isCancelled) {
    category = 'CANCELLED';
  } else if (isLateOrOutOfSeq) {
    category = 'LATE_OR_NONSTANDARD';
  } else if (isMultiLeg) {
    category = 'MLCT';
  } else if (isFloorOrCross) {
    category = 'FLOOR_CROSS';
  } else if (isSweep) {
    category = 'LIT_SWEEP';
  } else if (isSingleAuction) {
    category = 'SINGLE_AUCTION';
  } else if (isExplicitAuto || codes.length === 0) {
    category = 'LIT_SINGLE';
  }

  const isLitSingleLeg = category === 'LIT_SWEEP' || category === 'LIT_SINGLE';

  // Determine aggressor side relative to NBBO (or explicit side field)
  const price = toFiniteNum(trade.price, null);
  const bid = toFiniteNum(trade.bid ?? trade.nbbo_bid, null);
  const ask = toFiniteNum(trade.ask ?? trade.nbbo_ask, null);
  let aggressorSide = 'UNKNOWN';

  if (price !== null && bid !== null && ask !== null && ask > bid) {
    const eps = 1e-4;
    if (price > ask + eps) aggressorSide = 'ABOVE_ASK';
    else if (price >= ask - eps) aggressorSide = 'ASK';
    else if (price < bid - eps) aggressorSide = 'BELOW_BID';
    else if (price <= bid + eps) aggressorSide = 'BID';
    else aggressorSide = 'MID';
  } else if (trade.side) {
    const s = String(trade.side).trim().toUpperCase();
    if (['ABOVE_ASK', 'ASK', 'MID', 'BID', 'BELOW_BID'].includes(s)) {
      aggressorSide = s;
    }
  }

  // Base toxicity / informational cleanliness weight (for downstream Module 5; 0 for non-lit prints)
  let toxicityWeight = 0;
  if (category === 'LIT_SWEEP') {
    toxicityWeight = (aggressorSide === 'ABOVE_ASK' || aggressorSide === 'BELOW_BID') ? 1.0
      : (aggressorSide === 'ASK' || aggressorSide === 'BID') ? 0.90
      : 0.55;
  } else if (category === 'LIT_SINGLE') {
    toxicityWeight = (aggressorSide === 'ABOVE_ASK' || aggressorSide === 'BELOW_BID') ? 0.85
      : (aggressorSide === 'ASK' || aggressorSide === 'BID') ? 0.70
      : 0.30;
  } else if (category === 'SINGLE_AUCTION') {
    toxicityWeight = 0.25;
  }

  return {
    category,
    codes,
    isLitSingleLeg,
    isSweep: category === 'LIT_SWEEP',
    isMultiLeg,
    isFloorOrCross,
    isLateOrOutOfSeq,
    isCancelled,
    aggressorSide,
    toxicityWeight
  };
}
