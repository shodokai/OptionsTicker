"""Main CLI & continuous RTH paper-trading loop for OptionsTicker -> IBKR Paper."""
from __future__ import annotations

import argparse
import json
import logging
import sys
import time
import urllib.request
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from .config import BotConfig
from .ibkr_exec import IBKRPaperExecutor
from .ledger import PaperLedger
from .rules import (
    compute_moc_hedge_shares,
    evaluate_exit,
    parse_candidates_from_api,
    select_and_size_entries,
    should_enter_vxx_hedge,
)

ET = ZoneInfo("America/New_York")
log = logging.getLogger("paper_bot")


def fetch_strategies_api(base_url: str) -> dict[str, Any]:
    url = f"{base_url.rstrip('/')}/api/strategies"
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "OptionsTicker-IBKR-PaperBot/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def is_rth_window(now_et: datetime) -> bool:
    if now_et.weekday() >= 5:
        return False
    mins = now_et.hour * 60 + now_et.minute
    return (9 * 60 + 35) <= mins <= (15 * 60 + 55)


def run_cycle(cfg: BotConfig, ledger: PaperLedger, executor: IBKRPaperExecutor | None, *, now_et: datetime | None = None) -> None:
    now_et = now_et or datetime.now(ET)
    today = now_et.date()

    if cfg.kill_switch_file.exists():
        log.warning("KILL SWITCH active (%s exists) — skipping trading cycle.", cfg.kill_switch_file)
        return

    api_data = fetch_strategies_api(cfg.optionsticker_url)
    candidates, spy_iv30_pct = parse_candidates_from_api(api_data, cfg)
    open_trades = ledger.get_open_trades()
    net_liq = 100000.0 if (cfg.dry_run or executor is None) else executor.get_net_liquidation()

    log.info(
        "Cycle %s | NLV=$%,.0f | SPY IV30=%s | Open=%d | Candidates=%d",
        now_et.strftime("%Y-%m-%d %H:%M ET"),
        net_liq,
        f"{spy_iv30_pct:.1f}%" if spy_iv30_pct is not None else "N/A",
        len(open_trades),
        len(candidates),
    )

    # 1. Monitor Exits on all open trades
    for tr in open_trades:
        cur_mid: float | None = None
        if not cfg.dry_run and executor is not None:
            try:
                bid, ask, _ = executor.get_combo_nbbo(tr.ticker, tr.legs, is_credit=tr.is_credit)
                cur_mid = 0.5 * (bid + ask)
            except Exception as exc:
                log.warning("Could not fetch live mid for open #%d %s: %s", tr.id, tr.ticker, exc)

        reason = evaluate_exit(tr, current_mid=cur_mid, today=today, spy_iv30_pct=spy_iv30_pct, cfg=cfg)
        if not reason:
            continue

        log.info("EXIT TRIGGERED #%d %s (%s): %s", tr.id, tr.ticker, tr.strategy_id, reason)
        if cfg.dry_run or executor is None:
            log.info("[DRY-RUN] Would exit #%d %s x%d", tr.id, tr.ticker, tr.qty)
            continue

        fill = executor.execute_combo_mid_walk(
            ticker=tr.ticker, legs=tr.legs, qty=tr.qty, is_credit=tr.is_credit, is_exit=True
        )
        if fill is not None:
            if tr.stock_hedge_shares != 0:
                executor.submit_moc_stock_hedge(tr.ticker, -tr.stock_hedge_shares)
            pnl = (
                (tr.entry_fill - fill) * tr.qty * 100.0
                if tr.is_credit
                else (fill - tr.entry_fill) * tr.qty * 100.0
            )
            ledger.record_exit(tr.id, exit_date=today.isoformat(), exit_fill=fill, exit_reason=reason, realized_pnl=round(pnl, 2))
            ledger.log_event("INFO", "EXIT", f"Closed {tr.ticker} ({tr.strategy_id}) @ {fill:.2f} | {reason} | PnL ${pnl:,.2f}", tr.ticker)

    # Refresh open trades after exits
    open_trades = ledger.get_open_trades()

    # 2. Evaluate new Core-5 entries (2%/$25k · 2/Tkr Overflow · <= 70% cap)
    approved = select_and_size_entries(candidates, open_trades, net_liq, cfg)
    for cand, qty, notional in approved:
        if cfg.dry_run or executor is None:
            log.info(
                "[DRY-RUN] WOULD ENTER %s %s x%d (notional $%,.0f, mid=%.2f, prio=%.1f, %s)",
                cand.strategy_id,
                cand.ticker,
                qty,
                notional,
                cand.exec_mid,
                cand.priority,
                cand.profile,
            )
            continue

        try:
            fill = executor.execute_combo_mid_walk(
                ticker=cand.ticker, legs=cand.legs, qty=qty, is_credit=cand.is_credit, is_exit=False
            )
            if fill is not None:
                actual_notional = (cand.max_risk_per_contract if cand.is_credit else fill * 100.0) * qty
                ledger.record_entry(
                    trade_key=cand.trade_key,
                    strategy_id=cand.strategy_id,
                    sleeve=cand.sleeve,
                    ticker=cand.ticker,
                    structure=cand.structure,
                    pair_type=cand.pair_type,
                    legs=cand.legs,
                    qty=qty,
                    is_credit=cand.is_credit,
                    entry_mid=cand.exec_mid,
                    entry_fill=fill,
                    max_risk_per_contract=cand.max_risk_per_contract,
                    notional=round(actual_notional, 2),
                    tp_pct=cand.tp_pct,
                    max_hold_td=cand.max_hold_td,
                    max_hold_cal_days=None,
                    front_expiry=cand.front_expiry,
                    back_expiry=cand.back_expiry,
                    next_er=cand.next_er,
                    entry_date=today.isoformat(),
                    notes=cand.profile,
                )
                ledger.log_event("INFO", "ENTRY", f"Entered {cand.ticker} ({cand.strategy_id}) x{qty} @ {fill:.2f}", cand.ticker)
        except Exception as exc:
            log.error("Entry failed for %s (%s): %s", cand.ticker, cand.strategy_id, exc)
            ledger.log_event("ERROR", "ENTRY_ERR", str(exc), cand.ticker)

    # 3. Conditional 3% VXX 35-DTE ATM Put Hedge (SPY IV30 >= 18% & Cal >= 40%)
    open_trades = ledger.get_open_trades()
    vxx_budget = should_enter_vxx_hedge(open_trades, net_liq, spy_iv30_pct, cfg)
    if vxx_budget > 0:
        if cfg.dry_run or executor is None:
            log.info("[DRY-RUN] WOULD ENTER 3%% VXX 35-DTE ATM Put Hedge (budget $%,.0f, SPY IV30=%.1f%%)", vxx_budget, spy_iv30_pct or 0.0)
        else:
            try:
                found = executor.find_vxx_35dte_atm_put(today)
                if found:
                    leg, mid = found
                    qty = int(vxx_budget // (mid * 100.0))
                    if qty >= 1:
                        fill = executor.execute_combo_mid_walk(
                            ticker="VXX", legs=[leg], qty=qty, is_credit=False, is_exit=False
                        )
                        if fill is not None:
                            ledger.record_entry(
                                trade_key=f"vxx-hedge:{leg['expiry']}:{leg['strike']}P",
                                strategy_id="vxx-35dte-put-hedge",
                                sleeve="VXX_HEDGE",
                                ticker="VXX",
                                structure="PUT",
                                pair_type=None,
                                legs=[leg],
                                qty=qty,
                                is_credit=False,
                                entry_mid=mid,
                                entry_fill=fill,
                                max_risk_per_contract=fill * 100.0,
                                notional=round(fill * 100.0 * qty, 2),
                                tp_pct=cfg.vxx_tp_pct,
                                max_hold_td=14,
                                max_hold_cal_days=cfg.vxx_max_hold_cal_days,
                                front_expiry=leg["expiry"],
                                back_expiry=leg["expiry"],
                                next_er=None,
                                entry_date=today.isoformat(),
                                notes=f"SPY IV30 {spy_iv30_pct:.1f}% >= {cfg.vxx_spy_iv_enter}%",
                            )
            except Exception as exc:
                log.error("VXX hedge entry error: %s", exc)

    # 4. 3:40 PM ET MOC Delta-Hedge for open #3 Pre-ER Straddles (|Delta| >= 0.15)
    if cfg.moc_hedge_enabled and now_et.hour == cfg.moc_run_hour_et and now_et.minute >= cfg.moc_run_minute_et:
        today_str = today.isoformat()
        for tr in open_trades:
            if tr.strategy_id != "pre-er-straddle" or tr.last_moc_date == today_str:
                continue
            if cfg.dry_run or executor is None:
                log.info("[DRY-RUN] Would check MOC delta-hedge for #%d %s", tr.id, tr.ticker)
                continue
            try:
                net_d = executor.get_straddle_net_delta(tr.ticker, tr.legs)
                if net_d is None:
                    continue
                sh_order = compute_moc_hedge_shares(
                    straddle_net_delta_per_contract=net_d,
                    qty_contracts=tr.qty,
                    current_stock_shares=tr.stock_hedge_shares,
                    delta_band=cfg.moc_delta_band,
                )
                if sh_order != 0 and executor.submit_moc_stock_hedge(tr.ticker, sh_order):
                    ledger.update_stock_hedge(tr.id, tr.stock_hedge_shares + sh_order, today_str)
            except Exception as exc:
                log.error("MOC hedge error for %s: %s", tr.ticker, exc)


def print_status(ledger: PaperLedger) -> None:
    s = ledger.summary()
    print("\n=== OptionsTicker IBKR Paper Ledger Status ===")
    print(
        f"Open: {s['open_count']} | Closed: {s['closed_count']} (Win {s['win_rate_pct']}%) | "
        f"Realized PnL: ${s['realized_pnl']:,.2f}"
    )
    print(
        f"Deployed Core-5: ${s['deployed_notional']:,.0f} | Calendar Sleeve: ${s['cal_deployed_notional']:,.0f} | "
        f"VXX Hedge: ${s['vxx_hedge_notional']:,.0f}"
    )
    trades = ledger.get_open_trades()
    if not trades:
        print("No open positions.\n")
        return
    print(f"\n{'ID':<4} {'Strategy':<23} {'Ticker':<7} {'Qty':>4} {'Fill':>7} {'Notional':>10} {'FrontExp':<11} {'NextER':<11} {'Entry':<11}")
    for t in trades:
        print(
            f"{t.id:<4} {t.strategy_id:<23} {t.ticker:<7} {t.qty:>4} {t.entry_fill:>7.2f} "
            f"${t.notional:>9,.0f} {(t.front_expiry or '-'):<11} {(t.next_er or '-'):<11} {t.entry_date:<11}"
        )
    print()


def main() -> int:
    parser = argparse.ArgumentParser(description="OptionsTicker Core-5 IBKR Paper-Trading Bot")
    parser.add_argument("--dry-run", action="store_true", help="Evaluate live scans without connecting to IBKR or placing orders")
    parser.add_argument("--once", action="store_true", help="Run a single cycle and exit")
    parser.add_argument("--status", action="store_true", help="Print open positions and realized PnL from local SQLite ledger")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    cfg = BotConfig.from_env(dry_run=args.dry_run)
    ledger = PaperLedger(cfg.db_path)

    if args.status:
        print_status(ledger)
        ledger.close()
        return 0

    executor: IBKRPaperExecutor | None = None
    if not cfg.dry_run:
        executor = IBKRPaperExecutor(cfg)
        executor.connect()

    try:
        if args.once or cfg.dry_run:
            run_cycle(cfg, ledger, executor)
            return 0

        log.info("Starting continuous RTH paper-trading loop (poll=%ds)...", cfg.scan_poll_seconds)
        while True:
            now_et = datetime.now(ET)
            if is_rth_window(now_et):
                try:
                    run_cycle(cfg, ledger, executor, now_et=now_et)
                except Exception as exc:
                    log.exception("Cycle error: %s", exc)
            else:
                log.debug("Outside RTH (%s) — sleeping.", now_et.strftime("%H:%M ET"))
            time.sleep(cfg.scan_poll_seconds)
    except KeyboardInterrupt:
        log.info("Shutting down cleanly (Ctrl+C).")
        return 0
    finally:
        if executor:
            executor.disconnect()
        ledger.close()


if __name__ == "__main__":
    sys.exit(main())
