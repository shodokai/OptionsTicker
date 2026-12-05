# Options Ticker

A local real-time options flow ticker powered by the **Unusual Whales WebSocket & REST API**, featuring:

- **Portfolio Management**: Quick-add individual or comma-separated symbols, **Bulk Edit** your list (supporting `SYMBOL:OVERRIDE` syntax), mute/unmute names, or delete symbols with Undo. Changes persist to `data/portfolio.json` and automatically sync `option_trades:<TICKER>` WebSocket `join` / `leave` subscriptions.
- **Default Volume & Per-Symbol Overrides**: Set a global **Default Min Vol** (for either **Print Size** or **Daily Vol**) and override the threshold on any symbol row (including `0` to show all prints) with one-click `↺` revert.
- **Unusual Whales WebSocket + REST Support**:
  - **WebSocket Live (Advanced API tier)**: Connects to `wss://api.unusualwhales.com/socket?token=<KEY>` and streams `option_trades:<TICKER>` (or global `option_trades`), `flow-alerts`, and `price` with automatic reconnection and 120ms UI batching.
  - **REST Live Polling & Backfill (Starter / Basic / Advanced tiers)**: Polls or backfills `/api/option-trades/flow-alerts` with `Authorization: Bearer <KEY>`.
  - **Demo / Simulated Mode**: Test filters and overrides anytime outside market hours.

## Quick Start

```bash
npm install
cp .env.example .env
# Add your Unusual Whales UUID token to .env (or enter it in the UI under "UW Connection")
npm start
```

Open `http://localhost:3000` in your browser.

## Tests

```bash
npm test
```
