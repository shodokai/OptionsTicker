# Institutional Options Pricing Stack — Working Paper (Modules 1–6)

> **Status:** Living Working Paper · Branch: `feature/realtime-theo-engine`
> **Last Updated:** 2026-12-15
> **Current Milestone:** All 6 Modules (Modules 1–6) implemented & verified (**73/73 tests passing**), including live NDJSON tick recorder for markout calibration.

---

## 1. Purpose & Design Philosophy

This document serves as the canonical architecture and interface reference for the 6-module options pricing stack inside `OptionsTicker`. It is designed around two core engineering constraints:

1. **Vendor-Agnostic Core (Swap-Ready for Direct OPRA):** Today the system ingests market data from **Unusual Whales (UW)** via REST snapshots and WebSocket feeds. Scaling to **100+ simultaneous underlyings and full option chains in real time** will eventually require migrating to a streaming OPRA + SIP/CTA/UTP feed (e.g., Databento, dxFeed, Polygon/Massive OPRA, ThetaData, or IQFeed). **Module 1** acts as a strict normalization firewall so **Modules 2–6 never depend on vendor field names, quirks, or missing fields.**
2. **Strict Separation of Concerns:**
   - **Data Hygiene (Module 1)** never fits curves.
   - **Forward & American Exercise Stripping (Module 2)** produces clean European-equivalent implied volatilities and logs carry/borrow anomalies before any surface sees a quote.
   - **Base Volatility Surface (Module 3)** fits *quotes only* (no trade-repricing contamination).
   - **Temporal Smoothing & Spot-Vol Backbone (Module 4)** governs how the base surface evolves across ticks and quote flickers.
   - **Trade-Scoring & Auto-Fade Overlay (Module 5)** is strictly an *additive, decaying overlay* on top of the Base Surface — never mutating the base fit directly.
   - **Theo Output Stack & Markout Backtester (Module 6)** exposes four distinct prices per contract and evaluates parameter tuning against hedged P&L markouts rather than static curve error.

```
[ Data Vendor: Unusual Whales today | Direct OPRA + SIP tomorrow ]
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ MODULE 1: Market Data & Tape Normalization     (lib/marketDataNorm.js)  │
│  • Underlying NBBO micro-price / front-month future anchor              │
│  • Option quote hygiene (zero-bid, crossed, locked, stale, wide, cab)   │
│  • OPRA trade condition parser (sweeps vs MLCT vs floor vs late/canc)   │
└─────────────────────────────┬───────────────────────────────────────────┘
                              │  Vendor-agnostic Normalized Chain & Tape
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ MODULE 2: Implied Forward & American Exercise   (lib/impliedForward.js) │
│  • 3–5 tightest ATM pairs weighted by 1/spread² -> F_imp                │
│  • Iterative EEP stripping (BS2002 + 39-step Leisen-Reimer tree)        │
│  • Residual check (F_imp - F_theo) for borrow / dividend / spot shocks  │
│  • Clean European-equivalent IVs (bid/mid/ask) in (k, w) coordinates    │
└─────────────────────────────┬───────────────────────────────────────────┘
                              │  Clean European (k, w_bid, w_mid, w_ask)
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ MODULE 3: Base Volatility Surface Fitter       (lib/baseVolSurface.js)  │
│  • 5-param SVI-JW Wing model per expiry in k = ln(K/F_T), w = sigma²*T  │
│  • Bid-ask channel loss (0 inside spread, quadratic outside)            │
│  • Weight = Vega / VolSpread² + vertical, butterfly, calendar & ts-skew │
└─────────────────────────────┬───────────────────────────────────────────┘
                              │  Raw Snapshot Surface Parameters
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ MODULE 4: Adaptive Smoothing & Backbone       (lib/adaptiveSurface.js)  │
│  • Biotech-aware relative-baseline Adaptive EMA (alpha -> 0 on blowout) │
│  • Spot-Vol Backbone (beta) for instant ATM vol shift on every UL tick  │
└─────────────────────────────┬───────────────────────────────────────────┘
                              │  Base Market Surface (Stable, Continuous)
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ MODULE 5: Trade-Scoring & Auto-Fade Overlay  (lib/tradeFadeOverlay.js)  │
│  • Additive decaying overlay in vol points (separate from Base Surface) │
│  • Toxicity weights + min vega notional + 5s rolling print accumulator  │
│  • Delta-mapped ATM vs skew/wing shift + exponential decay exp(-dt/tau) │
└─────────────────────────────┬───────────────────────────────────────────┘
                              │  Base Surface + Flow Overlay + Inventory
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ MODULE 6: Theo Stack & Markout Backtester  (theoStack + markoutBacktest)│
│  • 4 numbers/contract: Market Theo, Flow-Adj Theo, Reservation, ExecCost│
│  • Historical tick-replay hedged markouts (1s, 5s, 30s, 2m) + Recorder  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Implementation Status Matrix

| Module | Name | Status | Code & Tests |
| :--- | :--- | :--- | :--- |
| **Module 1** | Market Data & Tape Normalization | **Built & Live-Verified** | `lib/marketDataNorm.js`, `test/modules12.test.js`, `scripts/verify_modules_1_2.mjs` |
| **Module 2** | Implied Forward ($F_T$) & American Exercise Engine | **Built & Live-Verified** | `lib/impliedForward.js`, `lib/pricing.js`, `test/modules12.test.js`, `scripts/verify_modules_1_2.mjs` |
| **Module 3** | Base Volatility Surface Fitter | **Built & Live-Verified** | `lib/baseVolSurface.js`, `test/module3.test.js`, `scripts/verify_module_3.mjs` |
| **Module 4** | Adaptive Smoothing & Spot-Vol Backbone | **Built & Verified** | `lib/adaptiveSurface.js`, `test/module4.test.js` |
| **Module 5** | Trade-Scoring & Auto-Fade Overlay | **Built & Verified** | `lib/tradeFadeOverlay.js`, `test/module5.test.js` |
| **Module 6** | Theo Output Stack & Markout Backtester | **Built & Verified** | `lib/theoStack.js`, `lib/markoutBacktester.js`, `lib/tickRecorder.js`, `test/module6.test.js` |

---

## 3. Vendor Comparison & Feed Swap Playbook (Unusual Whales → Direct OPRA)

When migrating from Unusual Whales to a direct OPRA + equity NBBO feed to support 100+ simultaneous tickers, **only the ingestion adapter feeding Module 1 changes**. Below is the exact mapping of what changes at the Module 1 boundary:

| Signal / Field | Unusual Whales (Current) | Direct OPRA / SIP Stream (Target for 100 Names) | How Module 1 Handles Both |
| :--- | :--- | :--- | :--- |
| **Underlying NBBO** | REST quote + WS price; NBBO sizes sometimes missing or coarse | Real-time SIP/CTA/UTP L1 NBBO with exact bid/ask sizes & ms timestamps | `normalizeUnderlyingAnchor` prefers front-month future → size-weighted micro-price → 50/50 mid → last; scales `quality` down when sizes are missing or spreads widen |
| **Option Chain Quotes** | Polled REST snapshots; frequent zero-bids, locked quotes, stale wings, spot-vs-chain time lag | Continuous OPRA NBBO quote stream with per-quote timestamps & sizes | `normalizeOptionChainQuotes` drops `zero_bid`, `locked`, `crossed`, `stale_quote`, `wide_spread`; flags `isCabinet`; outputs `qualityWeight` & `invSpreadWeight` |
| **OPRA Trade Conditions** | Pre-normalized UW tags (`is_sweep`, `is_multileg`, `is_floor`, `rule_id`); raw 4-letter codes often absent on basic trade endpoints | Full OPRA sale condition codes (`ISOI`, `SLAN`, `MLCT`, `MLET`, `FLR`, `CANC`, `LATE`, `OPEP`, etc.) | `classifyOpraTrade` parses *both* raw OPRA 4-letter/1-letter codes and UW flags into a single canonical enum (`LIT_SWEEP`, `LIT_SINGLE`, `SINGLE_AUCTION`, `MLCT`, `FLOOR_CROSS`, `LATE_OR_NONSTANDARD`, `CANCELLED`) |
| **Scale / Throughput** | REST concurrency-capped (~2 concurrent requests) — fine for 5–25 names & R&D | Multicast / WebSocket streaming across 100+ names (~50k–200k option series) | Downstream Modules 2–6 operate on plain in-memory normalized objects in `< 5 ms` per expiry, ready for event-driven streaming |
| **Dividends & Rates** | UW `getCompanyDividends` (declared + projected, 12h cache) + manual overrides; Treasury/SOFR curve | Dedicated corporate-actions feed (e.g., Wall Street Horizon / Markit / IBKR) + SOFR curve | Module 2 accepts a plain `{ discreteDividends: [{ exDate, amount }], rateCurve: { points } }` object regardless of source |

### Vendor Swap Checklist (Future Reference)
To plug in a new market data vendor (e.g., Databento, dxFeed, Polygon OPRA, ThetaData):
1. Implement a vendor adapter emitting:
   - Underlying quote `{ bid, ask, bidSize, askSize, last, tsMs, futureMid? }`
   - Expiry chain strikes `[{ strike, call: { bid, ask, bidSize, askSize, tsMs }, put: { bid, ask, bidSize, askSize, tsMs } }]`
   - Option prints `{ price, size, bid, ask, side, conditionCode, conditionCodes, tsMs, ... }`
2. Pass those directly into Module 1 (`normalizeUnderlyingAnchor`, `normalizeOptionChainQuotes`, `classifyOpraTrade`).
3. Verify Call vs. Put European IV alignment and $F_{\text{imp}} - F_{\text{theo}}$ residuals via `scripts/verify_modules_1_2.mjs` (or its equivalent feed test) before enabling live execution/quoting.

---

## 4. Detailed Module Specifications

### Module 1 — Market Data & Tape Normalization (`lib/marketDataNorm.js`)

**Status:** Built & verified.

#### Exported API & Contracts
1. **`normalizeUnderlyingAnchor({ bid, ask, bidSize, askSize, last, tsMs, nowMs, futureMid, futureBasis, maxAgeMs, maxSpreadBps })`**
   - Computes:
     - **Size-weighted NBBO micro-price:** $\text{micro} = \frac{B \cdot q_A + A \cdot q_B}{q_B + q_A}$
     - **50/50 Valuation Price:** `valPrice = 0.5 * mid + 0.5 * micro`
     - **Front-month future override:** if `futureMid` is provided, anchors to `futureMid - futureBasis` (`source: 'future'`).
   - Guards against crossed (`bid > ask`), locked (`bid === ask`), stale (`ageMs > maxAgeMs`), and excessively wide quotes (`spreadBps > maxSpreadBps`).
   - Returns `{ valid, source, anchorPrice, mid, micro, valPrice, bid, ask, bidSize, askSize, spread, spreadBps, ageMs, isStale, isCrossed, isLocked, quality, flags }`.

2. **`normalizeOptionQuote(sideObj, opts)` & `normalizeOptionChainQuotes(strikes, opts)`**
   - Rejects quotes with explicit reason codes: `missing`, `missing_bbo`, `non_positive_px`, `crossed`, `locked`, `zero_bid`, `stale_quote`, `wide_spread`.
   - Identifies low-price cabinet quotes (`bid <= 0.05` and `mid <= 0.15` by default) with `isCabinet: true` so downstream ATM forward solving and core surface fitting never get polluted by wide penny wings.
   - Outputs per-quote `qualityWeight` (0..1) and `invSpreadWeight` ($\propto 1 / \max(\text{spread}, 0.01)^2$), plus chain-level hygiene summary (`validQuotes`, `validPairs`, `cabinetQuotes`, `rejectedByReason`, `medianRelSpread`, `chainQuality`).

3. **`classifyOpraTrade(trade)`**
   - Canonical categories:
     - `LIT_SWEEP` (e.g., `ISOI`, `ISOM`, UW `is_sweep`) — highest toxicity weight (`1.0`).
     - `LIT_SINGLE` (regular electronic single-leg) — base toxicity weight (`0.65`).
     - `SINGLE_AUCTION` (`SLAI`, `SLFT`, price-improvement auctions) — moderate toxicity (`0.35`).
     - `MLCT` (multi-leg / spread / straddle / combo, `MLCT`, `MLET`, `MLFT`, UW `is_multileg`) — excluded from directional vol fade (`0.0`).
     - `FLOOR_CROSS` (`FLR`, `CROS`, `FT`, UW `is_floor`) — excluded/heavily damped (`0.0`).
     - `LATE_OR_NONSTANDARD` (`LATE`, `SLAN`, `OPEP`, `REOP`, out-of-sequence) — excluded (`0.0`).
     - `CANCELLED` (`CANC`, `CORR`) — excluded (`0.0`).
   - Infers `aggressorSide` (`BUY`, `SELL`, `MID`, `UNKNOWN`) from execution price vs. prevailing NBBO.

---

### Module 2 — Implied Forward ($F_T$) & American Exercise Engine (`lib/impliedForward.js` + `lib/pricing.js`)

**Status:** Built & live-verified.

#### Exported API & Contracts
1. **`computeAmericanEep({ spot, strike, tEff, tCal, r, b, sigma, isCall, discreteDividends })`**
   - Computes $\text{EEP} = \max(0, V_{\text{Am}} - V_{\text{Eur}})$ using `priceAmericanOption` (Bjerksund-Stensland 2002 / 39-step Leisen-Reimer discrete-dividend tree) minus Black-Scholes European price.
   - **Important Numerical Fix (`lib/pricing.js`):** Bjerksund-Stensland 2002's put-call transformation exhibits a discontinuity near `q = 0` (`rPut = r - b` small), causing up to `-\$0.074` underpricing on American puts when `0 < q < r`. Routing puts with `rPut <= Math.max(0.06, rEff)` to the 39-step Leisen-Reimer tree reduces error to `<= \$0.002` across all carry regimes while keeping 100-strike pricing under `5 ms`.

2. **`solveImpliedForward({ normalizedStrikes, spot, expiry, rateCurve, discreteDividends, nowMs, volClock, ... })`**
   - Computes structural theoretical forward:
     $$F_{\text{theo}}(T) = \left(S - \sum_{t_i \le T} D_i e^{-r(t_i)\,t_i}\right) e^{r(T)\,T_{\text{cal}}}$$
   - Selects the **3–5 tightest near-ATM valid non-cabinet Call/Put pairs** (`selectTightAtmPairs`).
   - For each pair $(C_i, P_i)$ at strike $K_i$, computes raw parity forward $F_{\text{raw},i} = K_i + e^{r T_{\text{cal}}} (C_i - P_i)$ weighted by $w_i = 1 / (\text{spread}_{C,i} + \text{spread}_{P,i})^2$.
   - Runs up to **4 fixed-point EEP-stripping iterations** (early stop when $|\Delta F| < 10^{-4}$):
     $$C_{\text{Eur},i} = C_i - \text{EEP}_{C,i}, \quad P_{\text{Eur},i} = P_i - \text{EEP}_{P,i}, \quad F_{\text{imp},i} = K_i + e^{r T_{\text{cal}}} (C_{\text{Eur},i} - P_{\text{Eur},i})$$
   - **Carry & Pre-Open Desync Guard:** Equities cannot carry negative continuous dividend yield ($q < 0$). When $F_{\text{imp}} > F_{\text{theo}}$ (e.g., pre-open underlying move vs. prior-close option quotes), implied carry is clamped to $q_{\text{imp}} \ge 0$ ($b_{\text{eff}} \le r$) and EEP evaluation uses the forward-synchronized spot $S_{\text{sync}} = F_{\text{imp}} e^{-b_{\text{eff}} T_{\text{cal}}} + \text{PV}(\text{Divs})$ while still logging the true unadjusted residual $F_{\text{imp}} - F_{\text{theo}}$.
   - **Sanity-Check Residual & Shock Flags:**
     - `residualDollar = F_imp - F_theo`, `residualBps`, `impliedCarryDragPct`, `pairDispersionDollar`.
     - `shockFlag`: `OK`, `BORROW_OR_DIV_SHOCK` (material negative residual → HTB borrow or unmodeled dividend), `POSITIVE_RESIDUAL_SHOCK` (stale underlying spot or overestimated dividend), `LOW_PAIR_COUNT`, `INSUFFICIENT_PAIRS`.

3. **`stripAmericanExerciseChain(...)` & `runImpliedForwardAndExerciseEngine(...)`**
   - Strips EEP from `bid`, `mid`, and `ask` for every valid Call and Put across the entire expiration.
   - Inverts clean European Black-76 implied vols (`eurIv`, `eurBidIv`, `eurAskIv`, `eurVolSpread`).
   - Attaches Module 3 coordinates to every quote:
     - Log-moneyness: $k = \ln(K / F_T)$
     - Total variance: $w = \sigma_{\text{Eur}}^2 T_{\text{eff}}$ (along with $w_{\text{bid}}, w_{\text{ask}}$)
     - Channel weight: $\text{channelWeight} = \frac{\text{Vega}}{(\text{VolSpread} + 0.005)^2}$
   - Emits Call vs. Put alignment diagnostics (`meanAbsDiffVolPts`, `medianAbsDiffVolPts`, `naiveMeanAbsDiffVolPts`, `bidAskChannelOverlapPct`).

#### Live Verification Benchmarks (`2026-12-31`, 17 DTE)
- **`NVDA`:** Naive mean `|Call - Put|` IV diff **7.10 vol pts → 0.89 vol pts** after Module 2; tight ATM strikes (`124`, `126`, `127`) aligned within **0.02–0.03 vol pts**; **100%** bid-ask channel overlap; pre-open spot gap (`+\$0.765`) cleanly flagged `POSITIVE_RESIDUAL_SHOCK`.
- **`AAPL`:** Naive mean `|Call - Put|` IV diff **3.35 vol pts → 0.69 vol pts median**; ATM strikes aligned within **0.02–0.08 vol pts**; **100%** bid-ask channel overlap; `shockFlag: OK` (`+\$0.540` / `+16.2 bps`).

---

### Module 3 — Base Volatility Surface Fitter (`lib/baseVolSurface.js`)

**Status:** Built & live-verified (`test/module3.test.js`, `scripts/verify_module_3.mjs`).

#### Model & Exported API
- **Parametric Family — 5-Parameter SVI Jump-Wings (SVI-JW / Raw SVI):**
  - Optimized in variance-safe 5D box-bounded coordinates `(wMin, b, rho, m, s)` where $a = w_{\min} - b s \sqrt{1 - \rho^2}$, guaranteeing $w(k) \ge w_{\min} > 0\ \forall k$ and Roger Lee's asymptotic wing bound $b(1 + |\rho|) < 2$ by construction:
    $$w(k) = a + b\left(\rho(k - m) + \sqrt{(k - m)^2 + s^2}\right)$$
  - Exposed in trader-readable 5-parameter Jump-Wings form (`sviToJumpWings`): `{ atmVol, atmSkew, putWing, callWing, minVol }`.
- **Quote Selection (`selectSurfaceChannelQuotes`):**
  - Strictly uses the **OTM side** for $|k| > 0.03$ and **both** Call & Put near ATM ($|k| \le 0.03$).
  - **Deep-ITM Protection:** ITM fallback is restricted strictly to $|k| \le 0.06$ so wide deep-ITM quotes never pollute wings when an OTM option is zero-bid.
  - Cabinet quotes are excluded from core channel fitting and optionally applied as a light ask-ceiling-only upper bound.
- **Bid-Ask Channel Objective (`evaluateChannelObjective` + `fitBaseVolSurface`):**
  - Zero penalty inside $[\sigma_{\text{bid}}, \sigma_{\text{ask}}]$; quadratic penalty outside weighted by $\frac{\text{Vega}}{(\text{VolSpread} + 0.005)^2} \cdot \text{qualityWeight}$.
  - **Wide-Quote Channel Fence & Wing-Parsimony Prior:** Mid-centering tie-breaker decays by $\frac{1}{1 + (\text{VolSpread}/0.12)^2}$, and wide books add wing-parsimony regularization on $b^2$ and upside call wing $b(1+\rho)$. Wide asymmetric biotech quotes (e.g., `0.45 x 2.95` on `CYTK Jan 60C`) act purely as bid-ask fences instead of dragging upside wings toward biased arithmetic dollar midpoints.
  - Solved via multi-start 5D Nelder-Mead simplex + polish pass (~`17–38 ms` per expiry).
- **No-Arbitrage & Term-Structure Guardrails (`checkStaticArbitrage`, `checkCalendarArbitrage`, `enforceTermStructureSkew`):**
  - **Butterfly convexity (Gatheral $g(k) \ge 0$)** enforced during optimization via hinge penalty + verified analytically and via discrete call butterfly convexity post-fit (with automatic parameter repair if violated).
  - **Vertical spread monotonicity:** $-e^{-rT} \le \frac{\Delta C}{\Delta K} \le 0$ verified across dense strike grid.
  - **Calendar variance monotonicity:** $w(k, T_2) \ge w(k, T_1)$ across expiries $T_2 > T_1$.
  - **Term-Structure Skew Decay Rule (with Event-Vol Exception):** Farther expiries are not permitted to have steeper skew than nearer liquid expiries (decaying roughly $\propto (T_{\text{near}}/T_{\text{far}})^{0.35}$) **unless** a catalyst sits in the farther window — automatically detected when ATM vol jumps $\ge +4\text{v}$ or forward ATM vol exceeds $1.25\times$ the nearer ATM vol. When damping is triggered, exact ATM variance $w(0)$ is preserved.

#### Live Verification Benchmarks (`2026-12-15` RTH, 3 Expiries Each)
- **`AAPL` (`2026-12-28`, `2027-01-22`, `2027-02-19`):**
  - **100% / 100% / 100%** inside bid-ask channel; outside-channel RMSE **`0.000–0.001` vol pts**; mid RMSE **`0.32–0.85` vol pts**.
  - Static no-arbitrage **PASS** on all 3 expiries (`minG = 0.364–0.409`, `LeeMax = 0.018–0.062`); calendar monotonicity **PASS** (`0` violations).
- **`NVDA` (`2026-12-28`, `2027-01-22`, `2027-02-19`):**
  - **98% / 81.3% / 70%** inside tight RTH channels; outside-channel RMSE **`0.006–0.277` vol pts**; mid RMSE **`0.80–1.54` vol pts** across 32–50 strikes (`17–27 ms`/expiry).
  - Static no-arbitrage **PASS** on all 3 expiries (`minG = 0.133–0.214`, `LeeMax = 0.066–0.185`); calendar monotonicity **PASS** (`0` violations).

---

### Module 4 — Adaptive Smoothing & Spot-Vol Backbone (`lib/adaptiveSurface.js`)

**Status:** Built & verified (`test/module4.test.js`).

- **Biotech-Aware Adaptive EMA (`computeAdaptiveAlpha`, `blendSviSurfaces`, `AdaptiveSurfaceTracker`):**
  - Tracks each `(symbol, expiry)`'s **own rolling baseline** (`medianRelSpread`, `validQuotes`, `chainQuality`) rather than a hardcoded mega-cap spread threshold — so chronically wide biotechs (`CYTK` at ~20–25% normal relative spread) keep updating cleanly, while **sudden spread blowouts** (`spreadRatio > 1.15x` baseline) or **quote pulls** (`quoteRetention < 85%`) drive $\alpha \to 0$ and explicitly freeze the surface (`SPREAD_BLOWOUT` / `QUOTES_PULLED`).
  - **Split EMA Speeds:** Faster `baseAlphaLevel = 0.35` on ATM variance $w(0)$ vs. slower `baseAlphaShape = 0.15` on skew/wings `(b, rho, m, s)`, time-normalized across irregular REST polling vs. high-frequency OPRA streaming, with automatic post-blend static no-arbitrage verification.
  - **Pre-Blend Backbone Alignment:** Re-centers the prior surface to current spot before EMA blending so the EMA never lags an underlying move that occurred between snapshots.
- **Spot-Vol Backbone ($\beta$) (`applySpotVolBackbone` + `AdaptiveSurfaceTracker.onUnderlyingTick`):**
  - Runs instantaneously (`< 0.01 ms` per tick, zero re-optimization) on every underlying tick:
    $$\sigma_{\text{ATM}}(S_{\text{live}}) = \sigma_{\text{ATM}}(S_{\text{ref}}) + \beta \cdot \psi_{\text{ATM}} \cdot \ln(S_{\text{live}} / S_{\text{ref}})$$
  - Supports full continuum from sticky-delta (`beta = 0`) to sticky-strike (`beta = 1`) and exports local backbone slope `dSigmaDSpot` for shadow / skew-adjusted delta hedging in Module 6.

---

### Module 5 — Trade-Scoring & Auto-Fade Overlay (`lib/tradeFadeOverlay.js`)

**Status:** Built & verified (`test/module5.test.js`).

- **Strictly Separate Additive Overlay (`TradeFadeOverlay`):**
  - Stores three decaying vol-point channels `{ atmShiftVol, putWingShiftVol, callWingShiftVol }` completely separate from Module 4's Base Surface — evaluated smoothly via $\Delta \sigma_{\text{flow}}(k, t) = \text{atm}(t) + \text{putWing}(t)\tanh(\max(0,-k)/\kappa) + \text{callWing}(t)\tanh(\max(0,k)/\kappa)$ with **exact zero opposite-wing bleed**.
- **Trade Scoring Pipeline (`scoreOptionTrade`):**
  1. Consumes Module 1's `classifyOpraTrade` (rejects `MLCT`, `FLOOR_CROSS`, `LATE_OR_NONSTANDARD`, `CANCELLED`).
  2. Strips American EEP via Module 2's `computeAmericanEep` and inverts European Black-76 trade IV to compute residual in **vol points**: $r_{\text{vol}} = \sigma_{\text{trade}} - \sigma_{\text{base}}(K)$ (clamped to ±25v).
  3. Applies aggressor direction & OPRA toxicity weight (`LIT_SWEEP` > `LIT_SINGLE` > `SINGLE_AUCTION`), damping toxicity by `0.5x` if aggressor side contradicts residual sign without flipping the true residual sign.
  4. Enforces **minimum dollar-vega notional** (`minVegaNotional = $250` default), backed by a **5-second rolling cluster accumulator** per delta bucket (`ATM`, `PUT_WING`, `CALL_WING`) so isolated small retail lots are ignored while clustered child sweeps trigger cleanly without double-counting.
- **Delta Mapping & Exponential Decay (`computeDeltaMappingWeights` + `decay`):**
  - Maps faded shift between ATM vol and Put/Call Wing via Gaussian bell centered at $|\Delta| = 0.50$ (`50Δ` → 100% ATM, `15Δ` → >80% Wing / 0% opposite wing).
  - Applies continuous exponential decay $e^{-\Delta t / \tau}$ (`tauAtmSec = 45s`, `tauWingSec = 75s`) until pruning cleanly back to `0`.

---

### Module 6 — Theo Output Stack & Markout Backtester (`lib/theoStack.js`, `lib/markoutBacktester.js`, `lib/tickRecorder.js`)

**Status:** Built & verified (`test/module6.test.js`).

- **Four Distinct Outputs per Contract (`computeContractTheoStack`, `computeExecutionCost`, `InstitutionalPricingEngine`):**
  1. **Market Theo:** Priced strictly from Module 4's backbone-adjusted Base Surface + Module 2's forward/American exercise (pure lit-quote fair value, plus shadow/skew-adjusted delta `skewDelta`).
  2. **Flow-Adjusted Theo:** Market Theo + Module 5's additive decaying Auto-Fade Overlay (converging incrementally toward sweeps without overshooting).
  3. **Reservation Value (`reservationValue`, plus `reservationBid` / `reservationAsk`):** Flow-Adjusted Theo shifted by portfolio vega/delta inventory risk skew + manual `AbsA` lean, plus a configurable **biotech short-tail ask reserve** (`shortTailMinAskReserve` on `|Δ| <= 12D`) that protects `reservationAsk` against nickel wing sales while keeping `marketTheo` and `reservationValue` honest.
  4. **Execution Cost:** Underlying delta-hedge slippage per option share (`|Δ| × (halfSpread + impact + fee)`) from Module 1's underlying NBBO spread & depth, yielding exact `netBuyEdge` and `netSellEdge`.
- **Historical Tick-Replay Hedged Markout Backtester (`runMarkoutBacktest`, `runParameterSweep`):**
  - Replays chronological vendor-agnostic events (`ul`, `chain`, `trade`) through `InstitutionalPricingEngine` (Modules 1 → 6).
  - Respects OPRA aggressor direction in passive fill simulation and evaluates **delta-hedged markouts at 1s, 5s, 30s, and 2m** (`totalDollarPnl`, `meanHedgedPerShare`, `winRatePct`, `adverseSelectionPct`, `sharpeProxy`).
  - `runParameterSweep` ranks candidate `{ beta, adaptiveConfig, fadeConfig }` combinations by real hedged P&L.
- **Opt-In NDJSON Live Tick Recorder (`TickRecorder` + `loadNdjsonEvents`):**
  - Appends compact `ul` / `chain` / `trade` lines to `data/ticks/YYYY-MM-DD/<SYMBOL>.ndjson` so live UW sessions can be recorded and replayed directly through `runMarkoutBacktest` (and later swapped seamlessly with OPRA/Databento historical files).

---

## 5. UI Telemetry (Forward & Basis Visibility — Implemented)

Wired live into the PRICER UI (`lib/skewModel.js`, `public/index.html`, `public/app.js`, `public/styles.css`):

1. **PRICER Top Underlying Strip:** Displays `Fwd` and `F−S` (colored green/red basis vs. live `ValPr`/Spot) for the active expiration with hover diagnostics (`F_theo`, `F_imp`, `PV(Divs)`, `ΔTheo`, and any shock reason).
2. **Per-Expiry Separator Banner (`pr-exp-sep`):** Displays `F 123.43 (+1.11 / +0.91%)` plus `F_imp` and `ΔTheo` pill (highlighted amber/red when Module 2 flags `BORROW_OR_DIV_SHOCK` or `POSITIVE_RESIDUAL_SHOCK`).
3. **Exp Parameters Table:** Displays each loaded expiry's `Forward` alongside its colored `(±diff)` vs. `ValPr`.

---

## 6. Multi-Leg Strategy Reconstruction & Stock-Tie Disambiguation (Phase 2 Extension)

Individual leg print prices on complex/spread orders (`mlet`, `mlat`, `mlct`, `mlft`) are arbitrary broker/exchange splits inside wide NBBOs — **never infer direction or strategy type from individual leg prices vs. Theo or from UW's per-leg `bid_side`/`ask_side` tags.**

### Core Rules
1. **Group & Price by Net Strategy Package Only:**
   - Group multi-leg prints sharing `(symbol, exchange, executed_at within ≤ 5–10 ms)` and clean integer ratios (`1:1`, `1:2`, etc.).
   - **Verticals (2 Calls or 2 Puts, same expiry):** Even if individual leg prints are far from their standalone Theos, compare the **net spread price** `|px(K1) - px(K2)|` against the **theoretical spread** `|Theo(K1) - Theo(K2)|` (the arbitrary leg offset cancels out). Map residual strictly to **skew slope** (not ATM level).
   - **Calendars / Diagonals:** Compare net package price against `Theo(far) - Theo(near)` and map strictly to the **term-structure spread**.
2. **Disambiguating Strangle vs. Risk Reversal (`1 Put + 1 Call`, Same Expiry):**
   - **Do NOT** use per-leg residual signs vs. Theo (brokers print legs all over wide markets).
   - **Use Stock-Delta-Tie Deduction:** Compare candidate hedge share sizes for $Q$ contracts:
     - Strangle hedge delta: $D_{\text{strangle}} = (\Delta_C + \Delta_P) \cdot Q \cdot 100$ (small / near-zero).
     - Risk Reversal hedge delta: $D_{\text{RR}} = (\Delta_C - \Delta_P) \cdot Q \cdot 100$ (large, typically `50%–70%` of notional shares).
   - Match against simultaneous equity tape / contingent stock prints (`stock_multi_vol`, OPRA `mlct`/`msla`, or SIP contingent trade code `Q`/`V` within `±500 ms–2 s`):
     - Corresponding stock print matching $|D_{\text{RR}}|$ → **Confirmed Risk Reversal (Risk Wrap)** → compare net RR package price (`px_C - px_P` tied to stock price) against `Theo(C) - Theo(P)` and map to **pure Skew** (opposite wing shifts, zero ATM level shift).
     - No RR delta tie + clean strangle package match (or small strangle delta tie) → **Strangle** → compare `px_P + px_C` against `Theo(P) + Theo(C)` and map to **ATM Vol**.
     - If no stock-tie confirmation exists and the structure remains ambiguous → **skip repricing** rather than guessing.


