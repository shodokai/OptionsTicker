"""Pure strategy parsing, sizing, exit rules, MOC delta-hedge, VXX hedge, and Mid-Walker math."""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from .config import BotConfig
from .ledger import OpenTrade


@dataclass
class CandidateOrder:
    trade_key: str
    strategy_id: str
    sleeve: str                 # 'LG' | 'CAL' | 'HV'
    ticker: str
    structure: str              # 'STRADDLE' | 'CALENDAR' | 'PUT_CREDIT'
    pair_type: str | None
    legs: list[dict[str, Any]]  # [{action:'BUY'|'SELL', expiry:'YYYY-MM-DD', strike:float, right:'C'|'P', ratio:1}]
    is_credit: bool
    exec_mid: float
    max_risk_per_contract: float
    priority: float
    tp_pct: float | None
    max_hold_td: int
    front_expiry: str | None
    back_expiry: str | None
    next_er: str | None
    profile: str


def parse_iso_date(s: str | None) -> date | None:
    if not s or s == "N/A":
        return None
    try:
        return date.fromisoformat(str(s)[:10])
    except ValueError:
        return None


def trading_days_between(start: date, end: date) -> int:
    """Count weekday trading days strictly after start up to and including end."""
    if end <= start:
        return 0
    days = 0
    cur = start + timedelta(days=1)
    while cur <= end:
        if cur.weekday() < 5:
            days += 1
        cur += timedelta(days=1)
    return days


def parse_candidates_from_api(api_payload: dict[str, Any], cfg: BotConfig) -> tuple[list[CandidateOrder], float | None]:
    """Convert GET /api/strategies JSON into normalized Core-5 CandidateOrders + latest SPY IV30%."""
    results = api_payload.get("results") or {}
    spy_iv30_pct: float | None = None
    mpp_block = results.get("macro-panic-put-credit") or {}
    if isinstance(mpp_block.get("spyIv30Pct"), (int, float)):
        spy_iv30_pct = float(mpp_block["spyIv30Pct"])

    candidates: list[CandidateOrder] = []

    # 1. #3 Pre-ER Free-Gamma Straddle (LG sleeve, +45% TP or T-1 ER, MOC Delta-Hedged)
    if "pre-er-straddle" in cfg.enabled_strategies:
        for r in (results.get("pre-er-straddle") or {}).get("rows") or []:
            ticker = r.get("ticker")
            exp = r.get("expiry")
            strike = r.get("straddleK") or r.get("c25K")
            mid = r.get("straddleMid") or r.get("c25Mid")
            if not (ticker and exp and isinstance(strike, (int, float)) and isinstance(mid, (int, float))):
                continue
            if mid < cfg.min_straddle_mid:
                continue
            carry = float(r.get("carryRatio") or 1.2)
            above50 = r.get("above50")
            prio = 94.0 if (carry <= 1.00 and above50 is False) else (89.0 if carry <= 1.00 else 82.0)
            prio += min(4.0, float(r.get("score") or 0) * 0.25)
            legs = [
                {"action": "BUY", "expiry": exp, "strike": float(strike), "right": "C", "ratio": 1},
                {"action": "BUY", "expiry": exp, "strike": float(strike), "right": "P", "ratio": 1},
            ]
            candidates.append(
                CandidateOrder(
                    trade_key=f"pre-er-straddle:{ticker}:{exp}:{strike}",
                    strategy_id="pre-er-straddle",
                    sleeve="LG",
                    ticker=ticker,
                    structure="STRADDLE",
                    pair_type=None,
                    legs=legs,
                    is_credit=False,
                    exec_mid=float(mid),
                    max_risk_per_contract=float(mid) * 100.0,
                    priority=prio,
                    tp_pct=0.45,
                    max_hold_td=35,
                    front_expiry=exp,
                    back_expiry=exp,
                    next_er=r.get("nextEr"),
                    profile=str(r.get("profile") or "Pre-ER Straddle"),
                )
            )

    # 2. #5 Cheap Time Spreads v2 (CAL sleeve, unhedged)
    if "cheap-time-spread" in cfg.enabled_strategies:
        for r in (results.get("cheap-time-spread") or {}).get("rows") or []:
            ticker = r.get("ticker")
            f_exp = r.get("frontExp")
            b_exp = r.get("backExp")
            strike = r.get("strike") or r.get("c25K")
            mid = r.get("calMid") or r.get("c25Mid")
            pair_type = r.get("pairType") or "M1/M2"
            right = str(r.get("cp") or "C").upper()
            if not (ticker and f_exp and b_exp and isinstance(strike, (int, float)) and isinstance(mid, (int, float))):
                continue
            if mid < cfg.min_cal_mid:
                continue
            cal_pct = float(r.get("calPctOfBack") or 30.0)
            is_m23 = pair_type == "M2/M3"
            prio = 96.0 if (is_m23 and cal_pct < 13.5) else (91.0 if is_m23 else 90.0)
            prio += min(3.0, float(r.get("score") or 0) * 0.2)
            legs = [
                {"action": "SELL", "expiry": f_exp, "strike": float(strike), "right": right, "ratio": 1},
                {"action": "BUY", "expiry": b_exp, "strike": float(strike), "right": right, "ratio": 1},
            ]
            candidates.append(
                CandidateOrder(
                    trade_key=f"cheap-time-spread:{ticker}:{f_exp}:{b_exp}:{strike}{right}",
                    strategy_id="cheap-time-spread",
                    sleeve="CAL",
                    ticker=ticker,
                    structure="CALENDAR",
                    pair_type=pair_type,
                    legs=legs,
                    is_credit=False,
                    exec_mid=float(mid),
                    max_risk_per_contract=float(mid) * 100.0,
                    priority=prio,
                    tp_pct=None if is_m23 else 0.35,
                    max_hold_td=15 if is_m23 else 12,
                    front_expiry=f_exp,
                    back_expiry=b_exp,
                    next_er=r.get("nextEr"),
                    profile=str(r.get("profile") or f"{pair_type} Time Spread"),
                )
            )

    # 3. #6 Pre-ER Earnings Calendar (CAL sleeve, unhedged)
    if "pre-er-calendar" in cfg.enabled_strategies:
        for r in (results.get("pre-er-calendar") or {}).get("rows") or []:
            ticker = r.get("ticker")
            f_exp = r.get("frontExp")
            b_exp = r.get("backExp")
            strike = r.get("strike") or r.get("c25K")
            mid = r.get("calMid") or r.get("c25Mid")
            pair_type = r.get("pairType") or "M1/M2"
            right = str(r.get("cp") or "C").upper()
            if not (ticker and f_exp and b_exp and isinstance(strike, (int, float)) and isinstance(mid, (int, float))):
                continue
            if mid < cfg.min_cal_mid:
                continue
            is_m23 = pair_type == "M2/M3"
            prio = 93.0 + min(3.0, float(r.get("score") or 0) * 0.2)
            legs = [
                {"action": "SELL", "expiry": f_exp, "strike": float(strike), "right": right, "ratio": 1},
                {"action": "BUY", "expiry": b_exp, "strike": float(strike), "right": right, "ratio": 1},
            ]
            candidates.append(
                CandidateOrder(
                    trade_key=f"pre-er-calendar:{ticker}:{f_exp}:{b_exp}:{strike}{right}",
                    strategy_id="pre-er-calendar",
                    sleeve="CAL",
                    ticker=ticker,
                    structure="CALENDAR",
                    pair_type=pair_type,
                    legs=legs,
                    is_credit=False,
                    exec_mid=float(mid),
                    max_risk_per_contract=float(mid) * 100.0,
                    priority=prio,
                    tp_pct=None if is_m23 else 0.35,
                    max_hold_td=15 if is_m23 else 12,
                    front_expiry=f_exp,
                    back_expiry=b_exp,
                    next_er=r.get("nextEr"),
                    profile=str(r.get("profile") or f"{pair_type} Pre-ER Cal"),
                )
            )

    # 4. #7 High-Vol Vol-Spike Calendar (CAL sleeve, unhedged, +35% TP or 7d)
    if "vol-spike-calendar" in cfg.enabled_strategies:
        for r in (results.get("vol-spike-calendar") or {}).get("rows") or []:
            ticker = r.get("ticker")
            f_exp = r.get("frontExp")
            b_exp = r.get("backExp")
            strike = r.get("strike") or r.get("c25K")
            mid = r.get("calMid") or r.get("c25Mid")
            right = str(r.get("optSide") or r.get("cp") or "C").upper()
            if not (ticker and f_exp and b_exp and isinstance(strike, (int, float)) and isinstance(mid, (int, float))):
                continue
            if mid < cfg.min_cal_mid:
                continue
            prio = 88.0 + min(4.0, float(r.get("pfNum") or 6.0) * 0.15)
            legs = [
                {"action": "SELL", "expiry": f_exp, "strike": float(strike), "right": right, "ratio": 1},
                {"action": "BUY", "expiry": b_exp, "strike": float(strike), "right": right, "ratio": 1},
            ]
            candidates.append(
                CandidateOrder(
                    trade_key=f"vol-spike-calendar:{ticker}:{f_exp}:{b_exp}:{strike}{right}",
                    strategy_id="vol-spike-calendar",
                    sleeve="CAL",
                    ticker=ticker,
                    structure="CALENDAR",
                    pair_type="M1/M2",
                    legs=legs,
                    is_credit=False,
                    exec_mid=float(mid),
                    max_risk_per_contract=float(mid) * 100.0,
                    priority=prio,
                    tp_pct=0.35,
                    max_hold_td=7,
                    front_expiry=f_exp,
                    back_expiry=b_exp,
                    next_er=r.get("nextEr"),
                    profile=str(r.get("profile") or "Vol-Spike Cal"),
                )
            )

    # 5. #8 Macro-Panic Put Credit Spread (HV sleeve, 1/4 size 0.5%/$10k max risk, lowest priority)
    if "macro-panic-put-credit" in cfg.enabled_strategies:
        for r in (results.get("macro-panic-put-credit") or {}).get("rows") or []:
            ticker = r.get("ticker")
            exp = r.get("expiry")
            short_k = r.get("shortK")
            long_k = r.get("longK")
            credit_mid = r.get("creditMid") or r.get("c25Mid")
            max_loss = r.get("maxLoss")
            if not (ticker and exp and isinstance(short_k, (int, float)) and isinstance(long_k, (int, float))
                    and isinstance(credit_mid, (int, float)) and isinstance(max_loss, (int, float))):
                continue
            if credit_mid < cfg.min_credit_mid or max_loss <= 0.20:
                continue
            legs = [
                {"action": "SELL", "expiry": exp, "strike": float(short_k), "right": "P", "ratio": 1},
                {"action": "BUY", "expiry": exp, "strike": float(long_k), "right": "P", "ratio": 1},
            ]
            candidates.append(
                CandidateOrder(
                    trade_key=f"macro-panic-put-credit:{ticker}:{exp}:{short_k}/{long_k}P",
                    strategy_id="macro-panic-put-credit",
                    sleeve="HV",
                    ticker=ticker,
                    structure="PUT_CREDIT",
                    pair_type=None,
                    legs=legs,
                    is_credit=True,
                    exec_mid=float(credit_mid),
                    max_risk_per_contract=float(max_loss) * 100.0,
                    priority=72.0,
                    tp_pct=0.40,
                    max_hold_td=10,
                    front_expiry=exp,
                    back_expiry=exp,
                    next_er=r.get("nextEr"),
                    profile=str(r.get("profile") or "Macro-Panic Put Cr"),
                )
            )

    return candidates, spy_iv30_pct


def select_and_size_entries(
    candidates: list[CandidateOrder],
    open_trades: list[OpenTrade],
    net_liq: float,
    cfg: BotConfig,
) -> list[tuple[CandidateOrder, int, float]]:
    """
    Apply Core-5 priority queue, unique-tickers-first 2/Tkr Overflow, and <= 70% NLV cap.
    Returns list of (CandidateOrder, contracts_qty, target_notional).
    """
    if net_liq <= 0:
        return []

    open_keys = {t.trade_key for t in open_trades}
    ticker_counts: dict[str, int] = {}
    deployed = 0.0
    for t in open_trades:
        if t.sleeve == "VXX_HEDGE":
            continue
        deployed += t.notional
        ticker_counts[t.ticker] = ticker_counts.get(t.ticker, 0) + 1

    # Sort descending by priority; unique tickers first before 2/Tkr overflow
    sorted_cands = sorted(candidates, key=lambda c: c.priority, reverse=True)
    if cfg.max_pos_per_ticker > 1:
        ordered = [c for c in sorted_cands if ticker_counts.get(c.ticker, 0) == 0] + [
            c for c in sorted_cands if ticker_counts.get(c.ticker, 0) > 0
        ]
    else:
        ordered = sorted_cands

    cap_limit = net_liq * cfg.max_deploy_pct
    approved: list[tuple[CandidateOrder, int, float]] = []

    for c in ordered:
        if c.trade_key in open_keys:
            continue
        if ticker_counts.get(c.ticker, 0) >= cfg.max_pos_per_ticker:
            continue

        is_s8 = c.strategy_id == "macro-panic-put-credit"
        budget = min(net_liq * (cfg.s8_size_pct if is_s8 else cfg.base_size_pct), cfg.s8_max_cap if is_s8 else cfg.base_max_cap)
        qty = int(math.floor(budget / c.max_risk_per_contract))
        if qty < 1:
            continue
        actual_notional = qty * c.max_risk_per_contract
        if deployed + actual_notional > cap_limit + 1e-6:
            continue

        open_keys.add(c.trade_key)
        ticker_counts[c.ticker] = ticker_counts.get(c.ticker, 0) + 1
        deployed += actual_notional
        approved.append((c, qty, round(actual_notional, 2)))

    return approved


def evaluate_exit(
    trade: OpenTrade,
    *,
    current_mid: float | None,
    today: date,
    spy_iv30_pct: float | None = None,
    cfg: BotConfig | None = None,
) -> str | None:
    """
    Evaluate whether an open position must exit today.
    Returns exit reason string or None to keep holding.
    """
    entry_dt = parse_iso_date(trade.entry_date) or today
    td_held = trading_days_between(entry_dt, today)
    cal_held = (today - entry_dt).days

    # 1. Profit target check (if live combo mid is available)
    if current_mid is not None and trade.tp_pct is not None and trade.entry_fill > 0:
        if trade.is_credit:
            # Put credit spread: +40% of initial credit received
            profit_frac = (trade.entry_fill - current_mid) / trade.entry_fill
        else:
            profit_frac = (current_mid - trade.entry_fill) / trade.entry_fill
        if profit_frac >= trade.tp_pct:
            return f"TP_HIT (+{profit_frac * 100:.1f}% >= +{trade.tp_pct * 100:.0f}%)"

    # 2. Special VXX Hedge exit rules
    if trade.sleeve == "VXX_HEDGE":
        max_cal = trade.max_hold_cal_days or (cfg.vxx_max_hold_cal_days if cfg else 18)
        if cal_held >= max_cal:
            return f"VXX_TIME_STOP ({cal_held}d >= {max_cal}d)"
        iv_exit = cfg.vxx_spy_iv_exit if cfg else 16.0
        if spy_iv30_pct is not None and spy_iv30_pct < iv_exit:
            return f"VXX_IV_NORMALIZED (SPY IV30 {spy_iv30_pct:.1f}% < {iv_exit:.1f}%)"
        f_exp = parse_iso_date(trade.front_expiry)
        if f_exp and (f_exp - today).days <= 7:
            return f"VXX_EXPIRY_GUARD ({(f_exp - today).days} DTE)"
        return None

    # 3. Mandatory Pre-ER exit (T-1 before earnings) for #3 and #6
    er_dt = parse_iso_date(trade.next_er)
    if er_dt and trade.strategy_id in ("pre-er-straddle", "pre-er-calendar"):
        td_to_er = trading_days_between(today, er_dt)
        if td_to_er <= 1:
            return f"PRE_ER_EXIT (ER {er_dt.isoformat()}, {td_to_er} td left)"

    # 4. Front-expiration DTE guard (never hold into final-week pin/assignment risk)
    f_exp = parse_iso_date(trade.front_expiry)
    if f_exp:
        dte_left = (f_exp - today).days
        if trade.structure == "CALENDAR":
            min_dte = 10 if trade.pair_type == "M2/M3" else 7
            if dte_left <= min_dte:
                return f"FRONT_EXP_GUARD ({dte_left} DTE <= {min_dte}d)"
        elif trade.structure == "PUT_CREDIT" and dte_left <= 5:
            return f"PUT_EXP_GUARD ({dte_left} DTE <= 5d)"
        elif trade.structure == "STRADDLE" and dte_left <= 5:
            return f"STRADDLE_EXP_GUARD ({dte_left} DTE <= 5d)"

    # 5. Trading-day time stop
    if td_held >= trade.max_hold_td:
        return f"TIME_STOP ({td_held} td >= {trade.max_hold_td} td)"

    return None


def should_enter_vxx_hedge(
    open_trades: list[OpenTrade],
    net_liq: float,
    spy_iv30_pct: float | None,
    cfg: BotConfig,
) -> float:
    """Return dollar budget for 3% VXX 35-DTE ATM Put hedge if conditions met, else 0.0."""
    if not cfg.vxx_hedge_enabled or net_liq <= 0 or spy_iv30_pct is None:
        return 0.0
    if spy_iv30_pct < cfg.vxx_spy_iv_enter:
        return 0.0
    if any(t.sleeve == "VXX_HEDGE" for t in open_trades):
        return 0.0
    cal_notional = sum(t.notional for t in open_trades if t.sleeve == "CAL")
    if (cal_notional / net_liq) < cfg.vxx_min_cal_deploy_pct:
        return 0.0
    return round(min(net_liq * cfg.vxx_hedge_pct, cfg.vxx_hedge_max_cap), 2)


def compute_moc_hedge_shares(
    *,
    straddle_net_delta_per_contract: float,
    qty_contracts: int,
    current_stock_shares: int,
    delta_band: float = 0.15,
) -> int:
    """
    Compute signed MOC share delta order to re-neutralize a #3 Pre-ER Straddle.
    Only trades when |net_delta_per_contract| >= delta_band (default 0.15).
    Positive return = BUY shares MOC; negative return = SELL shares MOC.
    """
    if qty_contracts <= 0:
        return 0
    net_delta_shares = straddle_net_delta_per_contract * qty_contracts * 100.0 + current_stock_shares
    net_delta_per_contract = net_delta_shares / (qty_contracts * 100.0)
    if abs(net_delta_per_contract) < delta_band:
        return 0
    return int(round(-net_delta_shares))


def round_tick(price: float, tick: float = 0.01) -> float:
    return round(round(price / tick) * tick, 4)


def build_mid_walker_prices(
    *,
    bid: float,
    ask: float,
    is_buying: bool,
    max_slip_pct: float,
    tick: float = 0.01,
    max_steps: int = 6,
) -> list[float]:
    """
    Generate ordered limit prices walking from true NBBO midpoint toward natural,
    strictly capped at mid * (1 + max_slip_pct) for buys or mid * (1 - max_slip_pct) for sells.
    """
    if ask < bid or ask <= 0:
        return []
    mid = 0.5 * (bid + ask)
    start = round_tick(mid, tick)
    if is_buying:
        raw_cap = min(ask, mid * (1.0 + max_slip_pct))
        cap = round(math.floor(raw_cap / tick + 1e-9) * tick, 4)
        if cap < start:
            cap = start
        if cap == start:
            return [start]
        step = max(tick, round_tick((cap - start) / max(1, max_steps - 1), tick))
        prices = []
        p = start
        while p < cap - 1e-9 and len(prices) < max_steps - 1:
            prices.append(round_tick(p, tick))
            p += step
        prices.append(cap)
        return sorted(set(prices))
    else:
        raw_floor = max(bid, mid * (1.0 - max_slip_pct))
        floor = round(math.ceil(raw_floor / tick - 1e-9) * tick, 4)
        if floor > start:
            floor = start
        if floor == start:
            return [start]
        step = max(tick, round_tick((start - floor) / max(1, max_steps - 1), tick))
        prices = []
        p = start
        while p > floor + 1e-9 and len(prices) < max_steps - 1:
            prices.append(round_tick(p, tick))
            p -= step
        prices.append(floor)
        return sorted(set(prices), reverse=True)
