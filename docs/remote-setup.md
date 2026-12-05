# Remote Setup — Hosting & Deployment Plan

Saved subtopic for deploying **OptionsTicker** remotely so updates auto-deploy from GitHub (`shodokai/OptionsTicker`) and multiple devices can connect through a single Unusual Whales WebSocket.

## Why Remote Hosting
- **Auto-updates on `git push`**: Pushing changes to GitHub automatically rebuilds and redeploys the live app.
- **Multi-device access without dropping the UW WebSocket**: Only the single remote server holds the Unusual Whales WebSocket connection, so opening the dashboard simultaneously on desktop, laptop, or phone will not trigger UW's 1-connection-per-token limit.
- **No local PC dependency**: One HTTPS bookmark works from anywhere.

## Recommended Hosting Path

### 1. Start Free — Render Free Web Service (\$0/mo)
- Connects directly to `shodokai/OptionsTicker` on GitHub and runs `node server.js` with WebSocket support.
- Stays awake while a browser tab is connected over WebSocket.
- **Tradeoffs**:
  - Spins down after 15 minutes with no open tab (~45–60s cold start the next morning).
  - Local filesystem resets on restart/redeploy (set `UW_API_KEY` as a Render environment variable; watchlists auto-restore from browser `localStorage`).

### 2. Optional Always-On Upgrade (\$5–\$7/mo)
- **Railway Hobby (~\$5/mo)** or **Render Starter (\$7/mo)**:
  - 24/7 uptime with zero spin-down (captures pre-market/open tape even before opening a browser).
  - Persistent disk for `data/config.json`.
  - Same automatic GitHub push-to-deploy workflow.

### 3. Alternative Self-Hosted + Free Cloudflare Tunnel (\$0/mo)
- Run `node server.js` on a home desktop/Mac/Raspberry Pi or an **Oracle Cloud Always Free** VPS.
- Expose securely via **Cloudflare Tunnel** (free, no port-forwarding) and protect with **Cloudflare Access** (free up to 50 users).
- *(Note: Cloudflare Workers/Pages Free is not a drop-in fit because `server.js` needs a persistent Node process for the all-day UW WebSocket.)*

## Pre-Deployment Checklist (When Ready to Launch)
- [ ] Add lightweight login/password gate via an `APP_PASSWORD` environment variable (so the public URL and `UW_API_KEY` stay private).
- [ ] Add `render.yaml` deployment blueprint (Node start command, health check, env var placeholders).
- [ ] Commit and push latest features (Quote Box, Options Chain, Drag Column Reordering, Vol Chart, LiveVol Roboto typography) to `shodokai/OptionsTicker`.
- [ ] Connect repo in Render (or Railway), configure `UW_API_KEY` and `APP_PASSWORD`, and verify live WebSocket streaming over `wss://`.
