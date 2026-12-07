# Real-Time Skew & Theoretical Value Engine — Design Blueprint

> **Status:** Design / Blueprint (planned for implementation on a dedicated feature branch: `feature/realtime-theo-engine`)

## 1. Goal
Maintain real-time, market-maker-grade theoretical option values (**Theos**) and **Trade Edge** across active symbols and expiries using a compact, fast, low-parameter skew surface that:
- Separates **Level** (ATM vol, driven primarily by observed live trading + spot-vol slide) from **Relative Shape** (put/call skew & wings, anchored by a recency-weighted moving average of market fits).
- Reacts instantaneously to live stock price ticks and clean single-leg option trades.
- Uses clean structural inputs (**interest rate curve** + **discrete dividends**) and a **smooth market-calibrated variance-time clock** rather than noisy raw calendar time or blindly trusting market-implied forwards.
- Blends the **Market-Implied Anchor** and **Our Live Model** dynamically based on a transparent **Confidence Score ($c$)**.

---

## 2. Core Inputs & Pricing Kernel

### 2.1 Smooth Variance-Time Clock ($T_{\text{eff}}$)
Rather than raw calendar time (which produces artificial IV jumps at 4:00 PM and across weekends), time to expiry is measured in **effective variance days** (~252 trading days/year):
- **Intraday (09:30–16:00 ET):** Decays continuously minute-by-minute (~70% of a trading day's variance by default).
- **Overnight (16:00 → 09:30 ET):** Retains ~30% of the day's variance so a full day's vol is never completely taken out at the 4:00 PM close.
- **Weekends (Fri 16:00 → Mon 09:30 ET):** Partial trading-day weight (~0.35–0.55 default) reflecting real weekend gap/headline risk.
- **US Market Holidays:** Small non-zero weight (~0.20–0.30 day) using the existing holiday schedule in `lib/normalizer.js`.
- **Market-Calibrated Defaults:** Rolling 2–4 week calibration measures observed intraday vs. overnight and Friday-close → Monday-open ATM variance decay on liquid front-weeklies (SPY/QQQ + active names) to auto-default the decay weights to current market regimes (with optional manual overrides).

### 2.2 Explicit Interest Rates, Discrete Dividends & HTB Detection
- **Interest Rate Curve $r(T)$:** Term-structured Treasury/SOFR curve (1M, 3M, 6M, 1Y, 2Y), fetched once daily and cached in Postgres/memory (manual override supported).
- **Discrete Dividend Schedule $(D_i, t_i)$:** Per-symbol projected ex-dividend dates and cash amounts (seeded from Unusual Whales snapshot data, cached daily, manually editable for special dividends or cuts/hikes).
- **Structural Forward:**
  $$F_{\text{struct}}(T) = \left(S - \sum_{t_i \le T} D_i e^{-r(t_i)\,t_i}\right) e^{r(T)\,T}$$
- **HTB / Borrow Detector:** Compare $F_{\text{struct}}$ against market-implied Put-Call Parity ($F_{\text{imp}}$) across tight liquid ATM pairs:
  - Normal stocks ($F_{\text{imp}} \approx F_{\text{struct}}$): Strictly trust $F_{\text{struct}}$ so wide/stale quotes never corrupt the forward.
  - Persistent downside gap across multiple tight strikes: Flag **HTB / implied borrow rate $b$** and optionally blend verified borrow only when multiple liquid strikes agree.

### 2.3 Fast American Option Pricer
- **Standard expiries (no ex-div inside window):** Closed-form **Bjerksund-Stensland (2002)** American approximation (microseconds per strike in Node.js).
- **Ex-dividend expiries:** Compact **35–40 step Leisen-Reimer binomial tree** with discrete cash dividends to capture pre-ex-div American call exercise and ITM put early exercise accurately (~0.03 ms per strike).
- **IV Inversion:** Fast Newton-Raphson with Brent fallback for incoming option prints.

---

## 3. Decoupled Tapered-Wing Skew Surface

Working in normalized log-moneyness (standard deviations from the forward):

$$x = \frac{\ln(K / F)}{\sigma_0 \sqrt{T_{\text{eff}}}}$$

The surface cleanly separates **Level** from **Relative Shape**:

$$\sigma(x) = \sigma_0 + \Delta\sigma_{\text{shape}}(x)$$

### Parameters per `(symbol, expiry)` (~8 intuitive knobs)
1. **Center (Level):**
   - `atmVol` ($\sigma_0$): ATM volatility at $x = 0$.
   - `spotVolBeta` ($\beta$, default ~`0.5`): Controls spot-vol slide between sticky-delta (`0`) and sticky-strike (`1`) so selloffs naturally lift ATM vol and rallies soften it even before option prints arrive.
2. **Independent Put Side ($x < 0$):**
   - `dnSkew` (linear slope), `dnCurv` (convexity), `dnCutoff` ($x_d < 0$), `dnCap` (hard cap / smooth wing taper or gentle roll-off beyond $x_d$).
3. **Independent Call Side ($x > 0$):**
   - `upSkew` (linear slope), `upCurv` (convexity), `upCutoff` ($x_u > 0$), `upCap` (hard cap / smooth wing taper or gentle roll-off beyond $x_u$).

**Why decoupled wings:** A 15Δ put sweep lifts `atmVol` slightly and steepens the **put wing** (`dnSkew`/`dnCurv`), with **exact `0` distortion** to `upSkew`/`upCurv` (eliminating the seesaw artifact).

---

## 4. Two-Loop Real-Time Update & Confidence Blending

### 4.1 Slow Loop — Market-Implied Anchor (5–10 Fit Recency × Quality EWMA)
- Periodically fits the tapered-wing curve to live chain bid/ask mids, weighted by quote tightness ($\propto 1 / (\text{ask}-\text{bid})^2$, ignoring zero-bid/crossed quotes).
- Maintains a rolling buffer of the **last 5–10 market fits**, weighted by **recency × fit quality** (`tightness × R²`):
  - **Relative Shape (`dnSkew`, `dnCurv`, `upSkew`, `upCurv`):** Smoothed over the full 5–10 fits to eliminate single-snapshot widening flickers.
  - **Market ATM Level:** Faster recency decay (2–3 fits, accelerating on confirmed tight-book + volume moves).
- Variance across the last 5–10 fits doubles as a **Book Stability** input into Confidence ($c$).

### 4.2 Fast Loop — 4-Factor Real-Time Trade Updater + Edge Sink ($\varepsilon$)
On every clean single-leg print (ignoring multi-leg/combo and late prints):
- Compute trade residual $\Delta\sigma = \sigma_{\text{trade}} - \sigma_{\text{model}}(K)$ and scale impact by:
  - **Relative size:** $\min(1, \sqrt{Q / Q_{\text{ref}}})$ scaled to symbol liquidity.
  - **Dollar-vega ($Q \cdot \nu$)** and **aggressor cleanliness** (sweeps at/through Ask or Bid > mid prints).
- Decompose the difference into **4 model buckets + 1 Edge Sink**:
  1. **Delta Impact:** Weighted by $|\Delta|^2$ (virtually zero on a 15Δ wing print; strong on 50Δ–70Δ sweeps) → short-lived decaying micro-forward lead $\delta F$ until real stock prints catch up.
  2. **ATM Vol (`atmVol`):** Vega/bell-weighted ($e^{-x^2/2}$) parallel shift across the curve.
  3. **One-Sided Skew & Convexity:** Updates `dnSkew`/`dnCurv` when $x < 0$ or `upSkew`/`upCurv` when $x > 0$, leaving the opposite wing's skew untouched.
  4. **$\sqrt{T}$ Term-Structure Spillover:** Damped spillover ($\propto \sqrt{T_i / T_j}$) into neighboring expiries so the full term structure moves coherently (with caps so 0DTE noise doesn't move LEAPS).
  5. **Edge Sink ($\varepsilon$):** Absorbs the bid-ask half-spread / excess over fair value so normal two-way flow doesn't whipsaw Theo between Bid and Ask. Logged directly as the trade's measured **Edge ($ / vol ticks)**.
- **Guardrails:** Per-print max move clamps + no-arbitrage bounds on wing slopes.

### 4.3 Dynamic Confidence Blend ($c$)
Final live vol at every strike:

$$\sigma_{\text{final}}(K) = (1 - c)\,\sigma_{\text{mkt}}(K) + c\,\sigma_{\text{model}}(K), \qquad c \in [0, c_{\max}]$$

- **Pushes $c$ UP (lean more on live model):** Fresh directional high-size flow, aging chain snapshot, fast spot move since snapshot, wide/noisy chain spreads.
- **Pushes $c$ DOWN (lean more on market EWMA):** Fresh tight chain snapshot, time decay with no flow (2–5m half-life), noisy/conflicting prints.
- *(Optionally tracked separately for ATM/core vs. far wings.)*

---

## 5. Resource & Data Considerations
- **Compute & Memory:** Pure Node.js — ~50 symbols × 10 expiries uses < 1 MB RAM; pricing 100 strikes takes < 2 ms. Zero additional server infrastructure required.
- **Data Tier 1 (Current Unusual Whales Feed — $0 extra):**
  - WS `price` + `option_trades` drive the real-time fast loop continuously.
  - REST chain snapshots anchor the focused symbol (~30–60s) and rotate across top active watchlist symbols (~2–5m) within existing 2-concurrent REST rate limits.
- **Data Tier 2 (Optional Future Upgrade — Live OPRA Quote Feed):**
  - Plugging in Databento / ThetaData / Polygon OPRA NBBO quotes swaps only the anchor input while keeping the entire pricing, skew, trade-updater, and confidence engine unchanged.

---

## 6. Phased Rollout Plan (on `feature/realtime-theo-engine`)
1. **Stage 1 — Pricing Engine + Option Chain Visualizer:**
   - Implement `lib/pricing.js` (variance-time clock, Treasury/dividend forward, Bjerksund-Stensland + Leisen-Reimer tree, IV solver) and `lib/skewModel.js` (decoupled tapered-wing fitter, 5–10 fit EWMA, 4-factor trade updater + Edge Sink, confidence blend) with comprehensive unit tests.
   - Add live **Skew Curve Chart** in the Option Chain tab plotting **Market Fit (dotted)**, **Our Model (dashed)**, **Blended Live Theo (solid)**, and live `Conf %` / `HTB` badges.
2. **Stage 2 — Trade Tape Live Theo & Edge Columns:**
   - Display real-time **Model Theo**, **Edge ($)**, and **Vol Edge (v)** on every tape print.
3. **Stage 3 — Surface-Based Alerts:**
   - Add alerts for fast ATM IV jumps, wing skew surges, and large sweeps printing rich/cheap through the live curve.
