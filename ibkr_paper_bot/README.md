# OptionsTicker — IBKR Paper-Trading Bot (Core-5 + 3% VXX Hedge)

Local Python sidecar that connects to **Interactive Brokers TWS Paper** (`port 7497`) or **IB Gateway Paper** (`port 4002`), polls your live **OptionsTicker** server (`/api/strategies`), and automatically executes & manages the **Core-5** portfolio:

- **Strategies:** `#3` Pre-ER Straddle (`+45%` TP / `T−1` ER / `3:40 PM ET` MOC `|Δ| ≥ 0.15` hedge), `#5` Cheap Time Spreads (`M1/M2` `+35%` TP or `12` td / `7 DTE`; `M2/M3` `15` td / `10 DTE`), `#6` Pre-ER Calendar (`+35%` TP / `12` td / `T−1` ER), `#7` Vol-Spike Calendar (`+35%` TP / `7` td), `#8` Macro-Panic Put Credit (`¼` size `0.5% / $10k`, `+40%` TP / `10` td).
- **Sizing:** `2% / $25k` max per trade, **`2/Tkr` Overflow** (unique tickers prioritized first), **`≤ 70%`** total NLV cap, `Min Cal Mid ≥ $0.35`.
- **Conditional Hedge:** **`3%` `VXX` 35-DTE ATM Put** automatically armed when **`SPY IV30 ≥ 18%` AND Calendar Sleeve `≥ 40%`** (exits at `+45%` TP, `18` cal days, or `SPY IV30 < 16%`).
- **Execution:** Atomic IBKR **`BAG` (Combo)** limit orders worked via a **Mid-Walker** (starts at true leg-derived NBBO midpoint, steps `$0.01` every `25s`, capped at `+3%` entry / `−5%` exit; cancels if unfilled).
- **Hard Paper Safety Lock:** Refuses live IBKR ports (`7496`/`4001`) and non-`DU*` accounts by default.

## 5-Minute Local Setup (Mac or Windows)

1. **Enable API in IBKR TWS Paper (or IB Gateway Paper):**
   - Log into **TWS Paper Trading** (`DU...` account).
   - Go to **File → Global Configuration → API → Settings**:
     - Check **Enable ActiveX and Socket Clients**.
     - Uncheck **Read-Only API**.
     - Confirm **Socket port** is `7497` (`4002` for IB Gateway Paper).
     - Check **Allow connections from localhost only**.

2. **Install Python Dependencies (Python 3.10+):**
   ```bash
   cd OptionsTicker
   python3 -m venv .venv
   source .venv/bin/activate   # Windows: .venv\Scripts\activate
   pip install -r ibkr_paper_bot/requirements.txt
   ```

3. **Configure `.env`:**
   ```bash
   cp ibkr_paper_bot/.env.example ibkr_paper_bot/.env
   # Edit ibkr_paper_bot/.env and set OPTIONSTICKER_URL to your Railway URL
   ```

4. **Test First with `--dry-run` (Zero Orders):**
   ```bash
   python3 -m ibkr_paper_bot.bot --dry-run
   ```

5. **Run on IBKR Paper Account:**
   ```bash
   # Single cycle test against TWS Paper:
   python3 -m ibkr_paper_bot.bot --once

   # Continuous RTH loop (09:35–15:55 ET):
   python3 -m ibkr_paper_bot.bot

   # Inspect open positions & PnL anytime:
   python3 -m ibkr_paper_bot.bot --status
   ```

## Emergency Kill Switch
Create an empty file named `STOP_TRADING` inside `ibkr_paper_bot/` (e.g. `touch ibkr_paper_bot/STOP_TRADING`) to pause all new orders and exits immediately without killing the process. Delete the file to resume.
