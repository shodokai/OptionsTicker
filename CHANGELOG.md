# Changelog

All notable changes to **OptionsTicker** are documented in this file.

## [2026-12-21] — Live Quote Box Streaming, Auto-Refresh & REST/WS Feed Smoothing

### Added
- **Live WS Prices for Non-Watchlist Quote Box Symbols:** Tracked each user's active `quoteBoxSymbol` on the server (`uwClient.setExtraPriceSymbols`) so any searched ticker (even outside the watchlist, e.g. `ANT`) streams live `LAST`/`CHG` ticks over WebSocket without opening extra option-trade channels or triggering watchlist alerts.
- **15-Second Quote Box Auto-Refresh:** Added silent 15s background polling for the active Quote Box's `BID/ASK`, `SIZE`, `VOL`, and `IV30` (automatically paused when the browser tab is hidden or the feed is paused).

### Changed
- **Eliminated 09:30 ET & Boot REST Storms:** Added `150ms` pacing between symbols in background watchlist quote hydration (`hydrateWatchlistQuotes`), switched 09:30 ET open and live-market boot hydration to missing-only (`force: false`), and removed the redundant 66-symbol REST backfill burst at 09:30:00 while WebSocket is live.
- **Smoother High-Throughput Tape:** Increased server WebSocket batch flush interval from `20ms` to `100ms` (5× less WS frame and DOM re-filter churn during heavy market-open volume).

---

## [2026-12-17] — Strict Unusual Whales Company Profiles (Remove Wikipedia Fallback)

### Fixed
- **Fundamentals Company Profiles:** Removed the external Wikipedia/Wikidata profile scraper (`fetchCompanyProfileExtra`) that could match personal biographies for tickers like `BFLY`; `getFundamentals` now uses Unusual Whales' `/api/stock/{ticker}/info` company profile fields strictly.
- **Test Stability:** Updated an aged hardcoded dividend date in `test/quote-snapshot.test.js` to a dynamic future date and added unit test coverage verifying zero external fetches for company profiles.

---

## [2026-12-09] — Enlarged Centered Options Quote Header & Symbol Sync

### Added
- **Options Tab Bid/Ask with Size:** Added live `BID <price> × <bidSize>  ASK <price> × <askSize>` right beside the underlying last price and change/% on the Options tab header strip.

### Changed
- **Centered & Larger Options Quote Strip:** Centered the stock symbol, last price, change/%, and bid/ask line across the Options tab and increased its font size (`15–18px`) for instant readability.
- **Default Options Symbol Sync:** Switching to the **Options** tab now automatically opens the symbol loaded in the left-panel upper Quote Box (whether searched there or clicked in the Watchlist dock).

---

## [2026-12-08] — Streamlined Desktop Alerts (20s Watchlist Dock Flash) & Brighter Fonts

### Changed
- **Brighter Program-Wide Fonts (~20% Lift):** Brightened primary, bright, muted, dim, amber, blue, green, and red foreground text variables across `public/styles.css` and `public/login.html` for crisper readability across all tabs while preserving high-contrast dark ink on white Repeated Hits highlight rows.
- **Desktop Move Alerts:** Removed the front-and-center popup modal; triggered alerts now pin the ticker to the top of the Watchlist dock, flash green/red for **20 seconds** with the short telephone ring, and then automatically clear and reset the 10m baseline.

---

## [2026-12-07] — Watchlist Alerts "All On" Fix & Real-Time Theo Blueprint

### Added
- **Real-Time Skew & Theo Engine Design Blueprint:** Saved the complete architecture doc in `docs/REALTIME_THEO_DESIGN.md` (smooth market-calibrated variance-time clock, explicit rates & discrete dividends + HTB detector, decoupled put/call tapered-wing skew, 5–10 fit market shape EWMA, 4-factor trade updater + Edge Sink, and dynamic Confidence blend) for upcoming feature-branch work.

### Fixed
- **Repeated Hits Always Visible on Main Trade Tape:** Prints belonging to a **Repeated Hits (`RH` / `RHA ↑` / `RHD ↓`)** cluster now bypass the per-print `Default Vol` / `Min Qty` filter (and trigger an immediate live tape re-render when newly matched) so sliced institutional sweeps never get hidden on the main tape.
- **Watchlist Alerts "All On" Toggle:** Turning **All On** in the header Watchlist Alerts dialog now automatically enables the rule checkbox and clears per-symbol disabled overrides on Save so every watchlist stock turns on together.

---

## [2026-12-05] — Bold Bell Icons & Android Alert Notification Icons

### Added
- **Android Push Notification Alert Icons:**
  - Added `public/icons/alert-icon-192.png` (yellow warning triangle with dark `!` alert symbol) for the notification card `icon`.
  - Added `public/icons/alert-badge-96.png` (transparent-background triangle silhouette with `!` cutout) for the Android top status bar `badge` so it no longer renders as a solid white square.
  - Updated `public/sw.js` (`options-ticker-shell-v3`) to precache and use both alert icons.

### Changed
- **Email-Only Login & Password Polish:**
  - Removed the separate username field from `public/login.html`; both Sign In and Create Account now use Email + Password (with automatic internal username derivation from email and backwards-compatible legacy username login).
  - Added inline show/hide password eye toggles (`👁`) and dynamic `current-password` / `new-password` autocomplete.
  - Raised minimum password length from 6 to 8 characters across registration, reset, and password change.
- **3-Way Watchlist `CHG` & `% CHG` Sort:**
  - Clicking `CHG` or `% CHG` now cycles cleanly through **Absolute Descending (`±▾`)** → **Biggest Up to Biggest Down (`▾`)** → **Biggest Down to Biggest Up (`▴`)**, removes the duplicate double-click toggle, and keeps the `% CHG` header on a single line (`white-space: nowrap`).
- **Bolder Watchlist Bell Icons:**
  - Increased header bell (`14×14`, `stroke-width: 2.5`) and per-symbol bell (`13×13`, `stroke-width: 2.4`) sizes, brightened idle/muted contrast, and added subtle fill when active/enabled.

---

## [2026-12-05] — Alerts, 24/7 Watchlist Quotes & PWA Push (`309e52f`)

### Added
- **Alert 1 (10m Fast Mover):**
  - Rolling 10-minute min/max price + share volume tracker (`04:00–20:00 ET`: pre-market, regular, and after-hours).
  - Evaluates absolute moves (`±3%` **and** `±$0.50` default) with a **`5,000` share** minimum 10m volume filter to ignore thin odd-lot spikes.
  - **Global Bell (`🔔`)** in the Watchlist dock header (next to `TOT VOL`) opens the single-row **Watchlist Alerts** dialog with `All On / All Off` toggle (defaults to **All Off**), editable alert name, `±%`, `±$`, `Min Vol`, `Win (m)`, and an **After-Hours Test** bar.
  - **Per-Symbol Bell (`🔔`)** on every ticker row (aligned after `TOT VOL`) to toggle alerts on/off or override `±%`, `±$`, and `Vol` per ticker.
  - **Alert Reaction:** Alerted tickers pin to the top of the Watchlist dock with inverted green/red row flashing, open a flashing front `ALERT` popup with a ~1.2s old-school telephone ring, and reset their 10m baseline on acknowledge/close (or 5m auto-expiry).
- **PWA Push Notifications:**
  - Added `web-push` VAPID support with auto-generated persistent keys (`app_config` / `data/app-settings.json`) and per-user device subscriptions (`push_subscriptions` table / local fallback).
  - Added `push` and `notificationclick` handlers in `public/sw.js`.
  - Added **Push Schedule** (`Pre + After Hours Only`, `All (Pre + Market + AH)`, `Push Off`), **Enable / Disable Push**, and **Test Push** in the Watchlist Alerts dialog (plus device push status in the User Account modal).
- **Watchlist `% CHG` Column & Sorting:**
  - Added `% CHG` column next to `CHG` (`LAST CHG`).
  - `CHG` and `% CHG` sort by absolute value; `SYMBOL` sorts alphabetically; `TOT VOL` remains the default descending sort.
- **24/7 Watchlist Dock Pricing:**
  - Added low-priority REST hydration (`getQuickLastQuote` via `/quote` + `/stock-state`) on startup, 09:30 ET market open, watchlist/config changes, manual backfill, and every 60s during extended hours (`04:00–09:30` & `16:00–20:00 ET`), while keeping `TOT VOL` as persistent session options volume.
- **4-User Login Cap:** Increased default `MAX_USERS` from `3` to `4`.

### Changed
- **Compact Watchlist Dock Layout:**
  - Removed the 6-dot drag handle and inline `QTY` input column; moved the trash icon to the left of `SYMBOL`; clicking a ticker now opens an inline `Min Qty` editor row underneath.
  - Compacted `Default Vol ≥`, input box, and `Bulk Edit` onto a single line (removed the `Print Qty / Daily Vol` dropdown).
  - Fixed Watchlist dock prices/stats so all watchlist symbols stay populated even when Trade Tape scope is focused on a single symbol.

### Fixed
- Fixed `Cancel` and `✕` buttons in the Watchlist Alerts modal (`data-close="modal-move-alerts"`).

---

## Earlier Milestones (`2026-12-05`)
- **Mobile UX & Quiet Ticker Backfill (`360883a`):** Dynamic viewport (`100dvh`), 16px no-zoom inputs, mobile drawer backdrop, compact toolbars, and backfill for quiet watchlist tickers.
- **Watchlist Tab & Account Email (`136124d`):** Moved Watchlist tab first and added Add/Change Email in User Account dialog.
- **Weekend/After-Hours Backfill (`8c014f1`):** Anchored REST backfill to the active ET session close on weekends and after-hours.
- **Installable PWA (`60c3650`):** Added app icons, `manifest.webmanifest`, `sw.js`, and responsive mobile layout.
- **Multi-User Auth & Persistence (`cfb9b63`, `36695ce`, `7c84da5`):** Per-user isolated watchlists, scanners, trade tapes, email verification/reset, global 2-slot UW REST queue, 09:25 ET session lifecycle, and PostgreSQL persistence.
