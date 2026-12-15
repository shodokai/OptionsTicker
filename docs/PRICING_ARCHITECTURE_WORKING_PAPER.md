# Institutional Options Pricing Stack — Working Paper (Modules 1–6)

> **Status:** Living Working Paper · Branch: `feature/realtime-theo-engine`
> **Last Updated:** 2026-12-15
> **Current Milestone:** Modules 1 & 2 implemented, unit-tested, and live-verified on `NVDA` and `AAPL`. Modules 3–6 specified and queued sequentially.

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
│ MODULE 3: Base Volatility Surface Fitter              [QUEUED NEXT]     │
│  • 5-param Wing or SSVI per expiry in k = ln(K/F_T), w = sigma² * T     │
│  • Bid-ask channel loss (0 inside spread, quadratic outside)            │
│  • Weight = Vega / VolSpread² + vertical & butterfly no-arb checks      │
└─────────────────────────────┬───────────────────────────────────────────┘
                              │  Raw Snapshot Surface Parameters
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ MODULE 4: Adaptive Smoothing & Spot-Vol Backbone      [PLANNED]         │
│  • Adaptive EMA where alpha -> 0 when spreads widen or quotes pull      │
│  • Spot-Vol Backbone (beta) for instant ATM vol shift on every UL tick  │
└─────────────────────────────┬───────────────────────────────────────────┘
                              │  Base Market Surface (Stable, Continuous)
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ MODULE 5: Trade-Scoring & Auto-Fade Overlay           [PLANNED]         │
│  • Additive decaying overlay in vol points (separate from Base Surface) │
│  • Toxicity weights + min vega notional + 5s rolling print accumulator  │
│  • Delta-mapped ATM vs skew/wing shift + exponential decay exp(-dt/tau) │
└─────────────────────────────┬───────────────────────────────────────────┘
                              │  Base Surface + Flow Overlay + Inventory
                              ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ MODULE 6: Theo Output Stack & Markout Backtester      [PLANNED]         │
│  • 4 numbers/contract: Market Theo, Flow-Adj Theo, Reservation, ExecCost│
│  • Historical tick-replay hedged markouts at 1s, 5s, 30s, 2m            │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Implementation Status Matrix

| Module | Name | Status | Code & Tests |
| :--- | :--- | :--- | :--- |
| **Module 1** | Market Data & Tape Normalization | **Built & Live-Verified** | `lib/marketDataNorm.js`, `test/modules12.test.js`, `scripts/verify_modules_1_2.mjs` |
| **Module 2** | Implied Forward ($F_T$) & American Exercise Engine | **Built & Live-Verified** | `lib/impliedForward.js`, `lib/pricing.js`, `test/modules12.test.js`, `scripts/verify_modules_1_2.mjs` |
| **Module 3** | Base Volatility Surface Fitter | **Next Up** | TBD (`lib/baseVolSurface.js`) |
| **Module 4** | Adaptive Smoothing & Spot-Vol Backbone | Planned | TBD |
| **Module 5** | Trade-Scoring & Auto-Fade Overlay | Planned | TBD |
| **Module 6** | Theo Output Stack & Markout Backtester | Planned | TBD |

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

### Module 3 — Base Volatility Surface Fitter *(Queued Next)*

**Objective:** Fit a smooth, arbitrage-free European total-variance curve $w(k)$ per expiration directly to Module 2's clean European-equivalent bid/ask IV channels — **quotes only, zero trade contamination**.

- **Coordinates:** $k = \ln(K / F_T)$, $w = \sigma^2 T_{\text{eff}}$. Prefer OTM side per strike ($K \ge F_T$ calls, $K < F_T$ puts) where Vega/spread ratio is cleanest, using both sides near ATM (`|k| <= 0.03`).
- **Parametric Family (to confirm: 5-Param Wing vs. SSVI):**
  - *5-Parameter Wing Model:* `atmVar` ($w_0$), `slope` ($s$), `putCurv` ($c_p$), `callCurv` ($c_c$), `wingTaper` (asymptotic Lee-moment-bounded wings so $w(k)/|k| \le 2$ as $|k| \to \infty$). Directly intuitive for traders and matches PRICER skew controls.
  - *SSVI:* $w(k) = \frac{\theta}{2}\left(1 + \rho\varphi(\theta)k + \sqrt{(\varphi(\theta)k + \rho)^2 + (1-\rho^2)}\right)$ — compact with closed-form static no-arbitrage bounds.
- **Bid-Ask Channel Objective Function:**
  - Zero penalty whenever fitted $\sigma_{\text{fit}}(K) \in [\sigma_{\text{bid}}(K), \sigma_{\text{ask}}(K)]$.
  - Quadratic penalty outside the channel:
    $$L = \sum_i \frac{\text{Vega}_i}{(\text{VolSpread}_i + \epsilon)^2} \cdot \left(\max(0, \sigma_{\text{bid},i} - \sigma_{\text{fit},i})^2 + \max(0, \sigma_{\text{fit},i} - \sigma_{\text{ask},i})^2\right) + \lambda_{\text{mid}} \sum_i w_{\text{mid},i}(\sigma_{\text{fit},i} - \sigma_{\text{mid},i})^2$$
    (with tiny $\lambda_{\text{mid}}$ tie-breaker inside wide channels so the fit stays centered smoothly when the channel is wide).
- **No-Arbitrage Guardrails:**
  - Vertical spread monotonicity: $\frac{\partial C}{\partial K} \in [-e^{-rT}, 0]$ across strike grid.
  - Butterfly convexity (Gatheral $g(k) \ge 0$):
    $$g(k) = \left(1 - \frac{k w'(k)}{2 w(k)}\right)^2 - \frac{w'(k)^2}{4}\left(\frac{1}{w(k)} + \frac{1}{4}\right) + \frac{w''(k)}{2} \ge 0$$
  - Calendar variance monotonicity across expiries: $w(k, T_2) \ge w(k, T_1)$ for $T_2 > T_1$.

---

### Module 4 — Adaptive Smoothing & Spot-Vol Backbone *(Planned)*

- **Adaptive EMA on Surface Parameters:**
  - $\theta_t = (1 - \alpha_t)\theta_{t-1} + \alpha_t \theta_{\text{fit},t}$
  - Update speed $\alpha_t$ scales directly with Module 1's `chainQuality` and inverse spread expansion: when spreads widen abruptly or quotes are pulled (e.g., news halt, open/close flickers), $\alpha_t \to 0$ so the base surface freezes cleanly instead of chasing bad quotes.
  - Separate $\alpha_{\text{level}}$ (faster for ATM vol) vs. $\alpha_{\text{shape}}$ (slower for skew/wings).
- **Spot-Vol Backbone ($\beta$):**
  - Between surface refits, on every underlying anchor tick $\Delta S$:
    $$\sigma_{\text{ATM}}(S) = \sigma_{\text{ATM}}(S_{\text{ref}}) + \beta \cdot \text{skew}_{\text{ATM}} \cdot \ln(S / S_{\text{ref}})$$
  - Enables continuous sticky-delta (`beta = 0`) to sticky-strike (`beta = 1`) behavior instantaneously on every stock tick without waiting for a full option chain refit.

---

### Module 5 — Trade-Scoring & Auto-Fade Overlay *(Planned)*

- **Strictly Separate Overlay:** Stored as an additive vol-point perturbation $\Delta \sigma_{\text{flow}}(k, t)$ layered *on top* of Module 4's Base Surface — never fed back into the Base Surface EMA.
- **Trade Scoring Pipeline:**
  1. Consumes `classifyOpraTrade` from Module 1 (drops `MLCT`, `FLOOR_CROSS`, `LATE_OR_NONSTANDARD`, `CANCELLED`).
  2. Computes residual in **vol points**: $r_{\text{vol}} = \sigma_{\text{trade}} - \sigma_{\text{base}}(K)$.
  3. Applies aggressor direction & toxicity weight (`LIT_SWEEP` > `LIT_SINGLE` > `SINGLE_AUCTION`).
  4. Enforces minimum **dollar-vega notional** threshold, backed by a **5-second rolling accumulator** per `(symbol, expiry, delta-bucket)` to catch fragmented/swept child orders.
- **Delta Mapping & Decay:**
  - Maps faded vol shift to ATM level vs. Put/Call Skew & Wing via trade $|\Delta|$.
  - Applies continuous exponential decay $e^{-\Delta t / \tau}$ (configurable half-life $\tau$ per bucket) so unconfirmed prints smoothly mean-revert back to the Base Surface.

---

### Module 6 — Theo Output Stack & Markout Backtester *(Planned)*

- **Four Distinct Outputs per Contract:**
  1. **Market Theo:** Priced from Module 4 Base Surface + Module 2 Forward/American exercise (pure fair value from lit quotes).
  2. **Flow-Adjusted Theo:** Market Theo + Module 5 Auto-Fade Overlay.
  3. **Reservation Value:** Flow-Adjusted Theo shifted by inventory risk skew (position delta/vega/gamma lean).
  4. **Execution Cost:** Estimated slippage to delta-hedge in the underlying (spread + market impact from Module 1 underlying liquidity).
- **Historical Tick-Replay Markout Backtester:**
  - Replays recorded underlying + option quote/trade logs through Modules 1–6.
  - Evaluates **delta-hedged markouts at 1s, 5s, 30s, and 2m** to empirically calibrate EMA speeds ($\alpha$), spot-vol backbone ($\beta$), toxicity weights, vega thresholds, and fade decay ($\tau$) against real P&L rather than static mid-fit error.

---

## 5. UI Telemetry Recommendations (Forward & Basis Visibility)

Displaying forward diagnostics in the PRICER gives traders immediate visibility into carry, dividends, borrow, and stale-spot issues:

1. **Per-Expiry Separator Banner (`pr-exp-sep` in PRICER):** Currently displays `F 124.19`. Upgrade to display:
   - **Effective Forward & Basis vs. Spot:** `F 124.19 (+1.00 / +0.81%)` — instantly shows net carry (`r*T - PV(Div)` - borrow) relative to current `ValPr`/Spot.
   - **Implied vs. Structural Residual (when active / non-zero):** e.g., `ΔTheo +0.77` (amber/red pill when `shockFlag !== 'OK'`, with hover tooltip showing `F_theo`, `F_imp`, `PV(Divs)`, `impliedCarryDragPct`, and `pairDispersion`).
2. **Top Underlying Strip (optional when a single expiry is selected):** Compact `Fwd` and `Basis` readouts next to `ValPr` when focused on a single expiration.
