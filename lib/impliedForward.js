// ============================================================================
// Module 2: Implied Forward (F_T) & American Exercise Engine
//
// Responsibilities:
//   1. Solve Implied Forward F_T from the 3–5 tightest ATM call/put pairs per
//      expiration using inverse-spread-width weighting and iterative American
//      Early-Exercise Premium (EEP) stripping via Bjerksund-Stensland (2002) /
//      Leisen-Reimer discrete-dividend binomial tree.
//   2. Compare F_imp against the discrete structural forward F_theo = (S - PV(D))*e^(rT)
//      and report residual diagnostics (F_imp - F_theo) to flag borrow or dividend shocks.
//   3. Strip American early-exercise premium across the entire chain so downstream
//      Module 3 surface fitting operates purely on clean European-equivalent
//      implied vols, log-moneyness k = ln(K / F_T), and total variance w = sigma^2 * T.
//   4. Report Call vs. Put European-equivalent IV alignment diagnostics per strike.
// ============================================================================

import {
  DEFAULT_RATE_CURVE,
  computeEffectiveTimeToExpiry,
  computeStructuralForward,
  bsPrice,
  bsPriceAndGreeks,
  priceAmericanOption,
  impliedVolatility
} from './pricing.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function median(sortedArr) {
  if (!sortedArr.length) return null;
  const mid = Math.floor(sortedArr.length / 2);
  return sortedArr.length % 2 === 1
    ? sortedArr[mid]
    : 0.5 * (sortedArr[mid - 1] + sortedArr[mid]);
}

function weightedMedian(entries, valKey, weightKey = 'weight') {
  if (!entries.length) return null;
  const sorted = [...entries].sort((a, b) => a[valKey] - b[valKey]);
  const totalW = sorted.reduce((s, x) => s + x[weightKey], 0);
  if (totalW <= 0) return sorted[Math.floor(sorted.length / 2)][valKey];
  let cum = 0;
  for (const item of sorted) {
    cum += item[weightKey];
    if (cum >= totalW * 0.5) return item[valKey];
  }
  return sorted[sorted.length - 1][valKey];
}

/**
 * Compute American Early-Exercise Premium (EEP >= 0) for a single option at (S, F_T, K, sigma):
 *   EEP = max(0, V_American(S, K, r, b_eff, sigma, divs) - V_European(F_T, K, r, sigma))
 */
export function computeAmericanEep({
  spot,
  forward,
  strike,
  tEff,
  tCal,
  r,
  b,
  sigma,
  isCall = true,
  dividends = []
}) {
  if (!Number.isFinite(spot) || spot <= 0 || !Number.isFinite(forward) || forward <= 0) return 0;
  if (!Number.isFinite(sigma) || sigma <= 0) return 0;
  const amPx = priceAmericanOption({
    spot,
    strike,
    tEff,
    tCal,
    r,
    b,
    sigma,
    isCall,
    dividends
  });
  const eurPx = bsPrice({
    forward,
    strike,
    tEff,
    tCal,
    r,
    sigma,
    isCall
  });
  return Math.max(0, amPx - eurPx);
}

/**
 * Select the 3–5 tightest near-ATM valid call/put pairs for Put-Call Parity solving.
 * Ranks candidate pairs by combined bid-ask spread (s_C + s_P) and proximity to F_theo.
 */
function selectTightAtmPairs(normalizedStrikes, fTheo, { minPairs = 3, maxPairs = 5 } = {}) {
  const gather = (maxRelDist) => {
    const out = [];
    for (const row of normalizedStrikes) {
      const K = row.strike;
      const c = row.call;
      const p = row.put;
      if (!c?.isValid || !p?.isValid) continue;
      if (c.isCabinet || p.isCabinet) continue;
      const relDist = Math.abs(K - fTheo) / fTheo;
      if (relDist > maxRelDist) continue;
      const totalSpread = (c.spread || 0) + (p.spread || 0);
      const straddle = (c.mid || 0) + (p.mid || 0);
      if (straddle <= 0) continue;
      // Score prefers tight combined spread first, then closeness to ATM
      const spreadFrac = totalSpread / Math.max(0.10, straddle);
      const rankScore = spreadFrac * 0.70 + relDist * 0.30;
      const invSpreadW = 1 / ((totalSpread + 0.01) * (totalSpread + 0.01));
      out.push({
        strike: K,
        call: c,
        put: p,
        relDist,
        totalSpread,
        straddle,
        rankScore,
        weight: invSpreadW * Math.exp(-relDist * 6)
      });
    }
    return out;
  };

  let pool = gather(0.08);
  if (pool.length < minPairs) pool = gather(0.15);
  if (pool.length < minPairs) pool = gather(0.25);

  pool.sort((a, b) => a.rankScore - b.rankScore);
  return pool.slice(0, maxPairs);
}

/**
 * Solve the Implied Forward F_T from the 3–5 tightest ATM call/put pairs via
 * inverse-spread-weighted Put-Call Parity with 2 fixed-point iterations of
 * American Early-Exercise Premium (EEP) stripping.
 */
export function solveImpliedForward({
  normalizedStrikes = [],
  spot,
  expiry,
  nowMs = Date.now(),
  rateCurve = DEFAULT_RATE_CURVE,
  dividends = [],
  clockOverrides = {},
  minPairs = 3,
  maxPairs = 5,
  eepIterations = 4
} = {}) {
  const S = Number(spot);
  const time = computeEffectiveTimeToExpiry(expiry, nowMs, clockOverrides);
  const struct = computeStructuralForward({ spot: S, expiry, nowMs, rateCurve, dividends });
  const fTheo = struct.forward;
  const r = struct.r;
  const tCal = time.tCal;
  const tEff = time.tEff;
  const df = Math.exp(-r * tCal);
  const dfInv = Math.exp(r * tCal);

  const fallback = {
    ok: false,
    expiry,
    spot: Number.isFinite(S) ? S : null,
    fTheo,
    fImpliedRaw: null,
    fImplied: fTheo,
    residualDollar: 0,
    residualBps: 0,
    impliedCarryDragPct: 0,
    bEff: r,
    r,
    tCal,
    tEff,
    effDays: time.effDays,
    pvDividends: struct.pvDividends,
    dividendsInWindow: struct.dividendsInWindow,
    atmVolEst: null,
    pairsUsed: 0,
    avgPairSpread: null,
    pairDispersionDollar: null,
    shockFlag: 'INSUFFICIENT_PAIRS',
    shockMessage: 'Fewer than 1 tight two-sided ATM call/put pair available; using discrete structural forward F_theo',
    pairs: []
  };

  if (!Number.isFinite(S) || S <= 0 || !Number.isFinite(fTheo) || fTheo <= 0 || !Array.isArray(normalizedStrikes) || normalizedStrikes.length === 0) {
    return fallback;
  }

  const atmPairs = selectTightAtmPairs(normalizedStrikes, fTheo, { minPairs, maxPairs });
  if (atmPairs.length === 0) {
    return fallback;
  }

  // Pass 1: Raw European Put-Call Parity across selected ATM pairs
  const rawEstimates = atmPairs.map(pair => {
    const fRaw = pair.strike + (pair.call.mid - pair.put.mid) * dfInv;
    return { ...pair, fRaw };
  }).filter(p => Number.isFinite(p.fRaw) && p.fRaw > S * 0.4 && p.fRaw < S * 1.8);

  if (rawEstimates.length === 0) return fallback;

  const combineForwardEstimates = (rows, key) => {
    const med = weightedMedian(rows, key, 'weight');
    const devs = rows.map(x => Math.abs(x[key] - med)).sort((a, b) => a - b);
    const mad = Math.max(0.01, median(devs) || 0.01);
    const kept = rows.length >= 4
      ? rows.filter(x => Math.abs(x[key] - med) <= 3.5 * mad)
      : rows;
    const active = kept.length > 0 ? kept : rows;
    const wSum = active.reduce((s, x) => s + x.weight, 0);
    const fMean = wSum > 0
      ? active.reduce((s, x) => s + x[key] * x.weight, 0) / wSum
      : med;
    return { fMean, med, mad };
  };

  const pass1 = combineForwardEstimates(rawEstimates, 'fRaw');
  const fImpliedRaw = pass1.fMean;

  // Estimate initial ATM vol from nearest-to-F_T pair straddle (Brenner-Subrahmanyam)
  let fCurr = fImpliedRaw;
  let bEff = r;
  let atmVolEst = 0.30;

  const updateCarryAndSyncSpot = (fVal) => {
    // True equity carry bEff = r - qImp cannot exceed risk-free rate r (no negative dividends).
    // If F_imp > F_theo (e.g. pre-open spot gap vs prior-close chain), keep bEff = r and
    // synchronize the spot used for American EEP to F_imp so EEP stays exact and non-distorted.
    if (tCal > 1 / 365 && fTheo > 0 && fVal > 0) {
      const rawQ = -Math.log(fVal / fTheo) / tCal;
      const qImp = clamp(rawQ, 0, 1.50);
      const b = r - qImp;
      const syncS = rawQ < 0
        ? Math.max(1e-4, fVal * Math.exp(-b * tCal) + struct.pvDividends)
        : S;
      return { b, syncS };
    }
    return { b: r, syncS: S };
  };

  // Pass 2: Iterative American EEP stripping on the 3–5 tightest ATM pairs
  let finalPairDiagnostics = [];
  let syncSpot = S;
  for (let iter = 0; iter < Math.max(1, eepIterations); iter++) {
    const carry = updateCarryAndSyncSpot(fCurr);
    bEff = carry.b;
    syncSpot = carry.syncS;
    const iterRows = [];
    const volSamples = [];

    for (const p of rawEstimates) {
      const K = p.strike;
      // Invert American IV from the OTM (or tighter) leg so EEP estimate uses clean local vol
      const useCallForVol = K >= fCurr;
      let sigmaLocal = impliedVolatility({
        price: useCallForVol ? p.call.mid : p.put.mid,
        spot: syncSpot,
        forward: fCurr,
        strike: K,
        tEff,
        tCal,
        r,
        b: bEff,
        isCall: useCallForVol,
        american: true,
        dividends: struct.dividendsInWindow
      });
      if (sigmaLocal === null) {
        sigmaLocal = impliedVolatility({
          price: useCallForVol ? p.put.mid : p.call.mid,
          spot: syncSpot,
          forward: fCurr,
          strike: K,
          tEff,
          tCal,
          r,
          b: bEff,
          isCall: !useCallForVol,
          american: true,
          dividends: struct.dividendsInWindow
        });
      }
      if (sigmaLocal === null || !Number.isFinite(sigmaLocal)) {
        // Brenner-Subrahmanyam fallback from straddle
        const stradVol = (p.straddle / df) / (0.79788456 * fCurr * Math.sqrt(Math.max(1 / 252, tEff)));
        sigmaLocal = clamp(Number.isFinite(stradVol) ? stradVol : 0.30, 0.04, 3.0);
      }
      volSamples.push({ sigma: sigmaLocal, weight: p.weight });

      const callEep = computeAmericanEep({
        spot: syncSpot,
        forward: fCurr,
        strike: K,
        tEff,
        tCal,
        r,
        b: bEff,
        sigma: sigmaLocal,
        isCall: true,
        dividends: struct.dividendsInWindow
      });
      const putEep = computeAmericanEep({
        spot: syncSpot,
        forward: fCurr,
        strike: K,
        tEff,
        tCal,
        r,
        b: bEff,
        sigma: sigmaLocal,
        isCall: false,
        dividends: struct.dividendsInWindow
      });

      const callEurEq = Math.max(0, p.call.mid - callEep);
      const putEurEq = Math.max(0, p.put.mid - putEep);
      const fPair = K + (callEurEq - putEurEq) * dfInv;

      iterRows.push({
        strike: K,
        weight: p.weight,
        totalSpread: p.totalSpread,
        callMid: p.call.mid,
        putMid: p.put.mid,
        sigmaLocal,
        callEep: Number(callEep.toFixed(4)),
        putEep: Number(putEep.toFixed(4)),
        callEurEq: Number(callEurEq.toFixed(4)),
        putEurEq: Number(putEurEq.toFixed(4)),
        fRaw: Number(p.fRaw.toFixed(4)),
        fPair: Number(fPair.toFixed(4))
      });
    }

    const comb = combineForwardEstimates(iterRows, 'fPair');
    const prevF = fCurr;
    fCurr = comb.fMean;
    const vW = volSamples.reduce((s, x) => s + x.weight, 0);
    if (vW > 0) {
      atmVolEst = volSamples.reduce((s, x) => s + x.sigma * x.weight, 0) / vW;
    }
    finalPairDiagnostics = iterRows;
    if (Math.abs(fCurr - prevF) < 1e-4 && iter >= 1) break;
  }

  const finalCarry = updateCarryAndSyncSpot(fCurr);
  bEff = finalCarry.b;
  syncSpot = finalCarry.syncS;
  const fImplied = fCurr;
  const residualDollar = fImplied - fTheo;
  const residualBps = (residualDollar / fTheo) * 10000;
  const impliedCarryDragPct = tCal > 1 / 365
    ? (-Math.log(fImplied / fTheo) / tCal) * 100
    : 0;

  const avgPairSpread = finalPairDiagnostics.reduce((s, x) => s + x.totalSpread, 0) / finalPairDiagnostics.length;
  const fVals = finalPairDiagnostics.map(x => x.fPair);
  const fMeanUnw = fVals.reduce((a, b) => a + b, 0) / fVals.length;
  const pairDispersionDollar = Math.sqrt(
    fVals.reduce((s, v) => s + (v - fMeanUnw) ** 2, 0) / Math.max(1, fVals.length)
  );

  // Sanity-check residual against discrete structural forward F_theo
  const noiseFloor = Math.max(avgPairSpread * 0.65, S * 0.0015);
  let shockFlag = 'OK';
  let shockMessage = `F_imp aligns with discrete F_theo within quote noise (${residualDollar >= 0 ? '+' : ''}${residualDollar.toFixed(3)}, ${residualBps >= 0 ? '+' : ''}${residualBps.toFixed(1)} bps)`;

  if (finalPairDiagnostics.length < minPairs) {
    shockFlag = 'LOW_PAIR_COUNT';
    shockMessage = `Only ${finalPairDiagnostics.length} tight ATM pair(s) available (target ${minPairs}-${maxPairs}); residual ${residualDollar >= 0 ? '+' : ''}${residualDollar.toFixed(3)}`;
  } else if (residualDollar < -noiseFloor && impliedCarryDragPct >= 1.5) {
    shockFlag = 'BORROW_OR_DIV_SHOCK';
    shockMessage = `F_imp is $${Math.abs(residualDollar).toFixed(3)} BELOW F_theo (${impliedCarryDragPct.toFixed(2)}%/yr implied carry drag) — check HTB borrow rate or uncaptured dividend`;
  } else if (residualDollar > noiseFloor && impliedCarryDragPct <= -1.5) {
    shockFlag = 'POSITIVE_RESIDUAL_SHOCK';
    shockMessage = `F_imp is $${residualDollar.toFixed(3)} ABOVE F_theo (${impliedCarryDragPct.toFixed(2)}%/yr) — check overestimated dividend or stale underlying spot`;
  }

  return {
    ok: true,
    expiry,
    spot: Number(S.toFixed(4)),
    syncSpot: Number(syncSpot.toFixed(4)),
    fTheo: Number(fTheo.toFixed(4)),
    fImpliedRaw: Number(fImpliedRaw.toFixed(4)),
    fImplied: Number(fImplied.toFixed(4)),
    residualDollar: Number(residualDollar.toFixed(4)),
    residualBps: Number(residualBps.toFixed(2)),
    impliedCarryDragPct: Number(impliedCarryDragPct.toFixed(2)),
    bEff: Number(bEff.toFixed(6)),
    r: Number(r.toFixed(6)),
    tCal: Number(tCal.toFixed(6)),
    tEff: Number(tEff.toFixed(6)),
    effDays: Number(time.effDays.toFixed(2)),
    pvDividends: Number(struct.pvDividends.toFixed(4)),
    dividendsInWindow: struct.dividendsInWindow,
    atmVolEst: Number(atmVolEst.toFixed(5)),
    pairsUsed: finalPairDiagnostics.length,
    avgPairSpread: Number(avgPairSpread.toFixed(4)),
    pairDispersionDollar: Number(pairDispersionDollar.toFixed(4)),
    shockFlag,
    shockMessage,
    pairs: finalPairDiagnostics
  };
}

/**
 * Strip American Early-Exercise Premium (EEP) from every valid option in the chain
 * using the solved Implied Forward F_T and return clean European-equivalent quotes,
 * European-equivalent IVs (mid / bid / ask), log-moneyness k = ln(K / F_T),
 * total variance w = sigma^2 * T_eff, and a Call vs. Put IV alignment report.
 */
export function stripAmericanExerciseChain({
  normalizedStrikes = [],
  forwardResult
} = {}) {
  if (!forwardResult || !Number.isFinite(forwardResult.fImplied) || forwardResult.fImplied <= 0) {
    return {
      strikes: [],
      alignment: {
        pairCount: 0,
        atmPairCount: 0,
        meanAbsDiffVolPts: null,
        medianAbsDiffVolPts: null,
        maxAbsDiffVolPts: null,
        naiveMeanAbsDiffVolPts: null,
        overlapPct: null,
        pairs: []
      }
    };
  }

  const S = forwardResult.syncSpot || forwardResult.spot;
  const F = forwardResult.fImplied;
  const fTheo = forwardResult.fTheo;
  const r = forwardResult.r;
  const bEff = forwardResult.bEff;
  const tEff = forwardResult.tEff;
  const tCal = forwardResult.tCal;
  const divs = forwardResult.dividendsInWindow || [];

  const stripLeg = (q, K, isCall) => {
    if (!q || !q.isValid) return null;

    // 1. Invert American mid price to American implied vol under solved carry bEff
    const amIv = impliedVolatility({
      price: q.mid,
      spot: S,
      forward: F,
      strike: K,
      tEff,
      tCal,
      r,
      b: bEff,
      isCall,
      american: true,
      dividends: divs
    });
    if (amIv === null || !Number.isFinite(amIv)) return null;

    // 2. Compute exact American Early-Exercise Premium (EEP >= 0) at (S, F, K, amIv)
    const eep = computeAmericanEep({
      spot: S,
      forward: F,
      strike: K,
      tEff,
      tCal,
      r,
      b: bEff,
      sigma: amIv,
      isCall,
      dividends: divs
    });

    // 3. Strip EEP from bid, mid, ask to obtain European-equivalent prices
    const eurMid = Math.max(0, q.mid - eep);
    const eurBid = Math.max(0, q.bid - eep);
    const eurAsk = Math.max(0, q.ask - eep);

    // 4. Invert European-equivalent prices with closed-form Black-76 at forward F_T
    const eurIv = impliedVolatility({
      price: eurMid,
      forward: F,
      strike: K,
      tEff,
      tCal,
      r,
      isCall,
      american: false
    });
    if (eurIv === null || !Number.isFinite(eurIv)) return null;

    const eurBidIvRaw = eurBid > 0
      ? impliedVolatility({ price: eurBid, forward: F, strike: K, tEff, tCal, r, isCall, american: false })
      : null;
    const eurAskIvRaw = eurAsk > 0
      ? impliedVolatility({ price: eurAsk, forward: F, strike: K, tEff, tCal, r, isCall, american: false })
      : null;

    const bs = bsPriceAndGreeks({ forward: F, strike: K, tEff, tCal, r, sigma: eurIv, isCall });
    const vega = Math.max(1e-5, bs.vega);
    const approxVolSpread = q.spread / Math.max(0.005, vega);

    const eurBidIv = eurBidIvRaw !== null ? eurBidIvRaw : Math.max(0.005, eurIv - 0.5 * approxVolSpread);
    const eurAskIv = eurAskIvRaw !== null ? eurAskIvRaw : Math.min(5.0, eurIv + 0.5 * approxVolSpread);
    const eurVolSpread = Math.max(0.001, eurAskIv > eurBidIv ? (eurAskIv - eurBidIv) : approxVolSpread);

    // Baseline comparison: naive European IV using raw American mid & structural F_theo (no EEP strip)
    const naiveEurIv = impliedVolatility({
      price: q.mid,
      forward: fTheo,
      strike: K,
      tEff,
      tCal,
      r,
      isCall,
      american: false
    });

    const totalVariance = eurIv * eurIv * tEff;
    const bidVariance = eurBidIv * eurBidIv * tEff;
    const askVariance = eurAskIv * eurAskIv * tEff;

    return {
      side: isCall ? 'C' : 'P',
      bid: q.bid,
      mid: q.mid,
      ask: q.ask,
      spread: q.spread,
      relSpread: q.relSpread,
      isCabinet: q.isCabinet,
      qualityWeight: q.qualityWeight,
      invSpreadWeight: q.invSpreadWeight,
      amIv: Number(amIv.toFixed(6)),
      eep: Number(eep.toFixed(4)),
      eurBid: Number(eurBid.toFixed(4)),
      eurMid: Number(eurMid.toFixed(4)),
      eurAsk: Number(eurAsk.toFixed(4)),
      eurIv: Number(eurIv.toFixed(6)),
      eurBidIv: Number(eurBidIv.toFixed(6)),
      eurAskIv: Number(eurAskIv.toFixed(6)),
      eurVolSpread: Number(eurVolSpread.toFixed(6)),
      naiveEurIv: naiveEurIv !== null ? Number(naiveEurIv.toFixed(6)) : null,
      totalVariance: Number(totalVariance.toFixed(6)),
      bidVariance: Number(bidVariance.toFixed(6)),
      askVariance: Number(askVariance.toFixed(6)),
      delta: Number(bs.delta.toFixed(4)),
      vega: Number(vega.toFixed(4)),
      // Ready for Module 3 bid-ask channel objective: Vega / VolSpread^2
      channelWeight: Number(clamp(vega / ((eurVolSpread + 0.005) * (eurVolSpread + 0.005)), 0.01, 50000).toFixed(3))
    };
  };

  const outStrikes = [];
  const alignmentPairs = [];

  for (const row of normalizedStrikes) {
    const K = row.strike;
    const k = Math.log(K / F);
    const call = stripLeg(row.call, K, true);
    const put = stripLeg(row.put, K, false);

    if (!call && !put) continue;

    // Select canonical OTM observation for surface fitting (put for K < F, call for K >= F)
    const otm = (K < F) ? (put || call) : (call || put);

    outStrikes.push({
      strike: K,
      logMoneyness: Number(k.toFixed(5)),
      call,
      put,
      otm
    });

    if (call && put && !call.isCabinet && !put.isCabinet) {
      const diffVolPts = (call.eurIv - put.eurIv) * 100;
      const naiveDiffVolPts = (call.naiveEurIv !== null && put.naiveEurIv !== null)
        ? (call.naiveEurIv - put.naiveEurIv) * 100
        : null;
      // Check if Call [eurBidIv, eurAskIv] channel overlaps Put [eurBidIv, eurAskIv] channel
      const insideOverlap = (call.eurBidIv <= put.eurAskIv + 1e-4) && (put.eurBidIv <= call.eurAskIv + 1e-4);
      alignmentPairs.push({
        strike: K,
        k: Number(k.toFixed(4)),
        callMid: call.mid,
        putMid: put.mid,
        callEep: call.eep,
        putEep: put.eep,
        callEurIvPct: Number((call.eurIv * 100).toFixed(2)),
        putEurIvPct: Number((put.eurIv * 100).toFixed(2)),
        diffVolPts: Number(diffVolPts.toFixed(2)),
        absDiffVolPts: Number(Math.abs(diffVolPts).toFixed(2)),
        naiveDiffVolPts: naiveDiffVolPts !== null ? Number(naiveDiffVolPts.toFixed(2)) : null,
        callBidIvPct: Number((call.eurBidIv * 100).toFixed(2)),
        callAskIvPct: Number((call.eurAskIv * 100).toFixed(2)),
        putBidIvPct: Number((put.eurBidIv * 100).toFixed(2)),
        putAskIvPct: Number((put.eurAskIv * 100).toFixed(2)),
        insideOverlap
      });
    }
  }

  // Compute summary alignment stats (focusing on core |k| <= 0.15 where both legs have real vega)
  const corePairs = alignmentPairs.filter(p => Math.abs(p.k) <= 0.15);
  const statPool = corePairs.length >= 2 ? corePairs : alignmentPairs;
  const absDiffs = statPool.map(p => p.absDiffVolPts).sort((a, b) => a - b);
  const naiveAbsDiffs = statPool
    .map(p => (p.naiveDiffVolPts !== null ? Math.abs(p.naiveDiffVolPts) : null))
    .filter(v => v !== null);
  const overlapCount = statPool.filter(p => p.insideOverlap).length;

  return {
    strikes: outStrikes,
    alignment: {
      pairCount: alignmentPairs.length,
      atmPairCount: corePairs.length,
      meanAbsDiffVolPts: absDiffs.length > 0 ? Number((absDiffs.reduce((a, b) => a + b, 0) / absDiffs.length).toFixed(3)) : null,
      medianAbsDiffVolPts: absDiffs.length > 0 ? Number(median(absDiffs).toFixed(3)) : null,
      maxAbsDiffVolPts: absDiffs.length > 0 ? Number(absDiffs[absDiffs.length - 1].toFixed(3)) : null,
      naiveMeanAbsDiffVolPts: naiveAbsDiffs.length > 0 ? Number((naiveAbsDiffs.reduce((a, b) => a + b, 0) / naiveAbsDiffs.length).toFixed(3)) : null,
      overlapPct: statPool.length > 0 ? Number(((overlapCount / statPool.length) * 100).toFixed(1)) : null,
      pairs: alignmentPairs
    }
  };
}

/**
 * Convenience pipeline combining Module 2 steps:
 *   1. Solve Implied Forward F_T from tight ATM pairs (with EEP stripping & F_imp - F_theo residual check)
 *   2. Strip American EEP across the full chain & verify Call vs. Put IV alignment
 */
export function runImpliedForwardAndExerciseEngine({
  normalizedStrikes = [],
  spot,
  expiry,
  nowMs = Date.now(),
  rateCurve = DEFAULT_RATE_CURVE,
  dividends = [],
  clockOverrides = {},
  minPairs = 3,
  maxPairs = 5
} = {}) {
  const forward = solveImpliedForward({
    normalizedStrikes,
    spot,
    expiry,
    nowMs,
    rateCurve,
    dividends,
    clockOverrides,
    minPairs,
    maxPairs
  });
  const europeanChain = stripAmericanExerciseChain({
    normalizedStrikes,
    forwardResult: forward
  });
  return {
    forward,
    ...europeanChain
  };
}
