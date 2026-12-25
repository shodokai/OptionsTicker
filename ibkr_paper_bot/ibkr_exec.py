"""Interactive Brokers (ib_async) Paper Execution Engine with Atomic BAG Orders & Mid-Walker."""
from __future__ import annotations

import logging
import math
import time
from datetime import date
from typing import Any

from .config import BotConfig
from .rules import build_mid_walker_prices, round_tick

log = logging.getLogger("ibkr_exec")


class IBKRPaperExecutor:
    """Thin, defensive wrapper around ib_async for TWS / IB Gateway Paper execution."""

    def __init__(self, cfg: BotConfig):
        self.cfg = cfg
        self.ib: Any = None
        self.account_id: str | None = None

    def connect(self) -> None:
        self.cfg.assert_paper_safe()
        try:
            from ib_async import IB  # type: ignore
        except ImportError as exc:
            raise RuntimeError(
                "Missing ib_async. Install with: pip install -r ibkr_paper_bot/requirements.txt"
            ) from exc

        self.ib = IB()
        self.ib.connect(self.cfg.ibkr_host, self.cfg.ibkr_port, clientId=self.cfg.ibkr_client_id, timeout=15)
        accounts = self.ib.managedAccounts()
        if not accounts:
            self.disconnect()
            raise RuntimeError("Connected to IBKR but no managed accounts were returned.")
        self.account_id = accounts[0]
        self.cfg.assert_paper_safe(self.account_id)
        # Use delayed-frozen if live OPRA subscription isn't active on paper; live if available
        self.ib.reqMarketDataType(1)
        log.info("Connected to IBKR Paper account=%s host=%s:%s", self.account_id, self.cfg.ibkr_host, self.cfg.ibkr_port)

    def disconnect(self) -> None:
        if self.ib and self.ib.isConnected():
            self.ib.disconnect()

    def get_net_liquidation(self) -> float:
        vals = self.ib.accountValues(self.account_id)
        for v in vals:
            if v.tag == "NetLiquidation" and v.currency == "USD":
                return float(v.value)
        raise RuntimeError(f"Could not read USD NetLiquidation for account {self.account_id}")

    def _qualify_option_leg(self, ticker: str, leg: dict[str, Any]) -> Any:
        from ib_async import Option  # type: ignore

        exp_yyyymmdd = str(leg["expiry"]).replace("-", "")
        opt = Option(
            symbol=ticker,
            lastTradeDateOrContractMonth=exp_yyyymmdd,
            strike=float(leg["strike"]),
            right=str(leg["right"]).upper(),
            exchange="SMART",
            currency="USD",
        )
        qualified = self.ib.qualifyContracts(opt)
        if not qualified:
            raise RuntimeError(f"IBKR could not qualify option leg: {ticker} {exp_yyyymmdd} {leg['strike']}{leg['right']}")
        return qualified[0]

    def get_combo_nbbo(self, ticker: str, legs: list[dict[str, Any]], is_credit: bool) -> tuple[float, float, list[Any]]:
        """
        Fetch live NBBO for each individual option leg and compute true combo bid/ask.
        Always returns positive debit (or positive credit when is_credit=True).
        """
        q_legs = [self._qualify_option_leg(ticker, leg) for leg in legs]
        tickers = [self.ib.reqMktData(c, "", False, False) for c in q_legs]
        deadline = time.time() + 5.0
        while time.time() < deadline:
            self.ib.sleep(0.25)
            if all((t.bid is not None and t.bid > 0 and t.ask is not None and t.ask > 0) for t in tickers):
                break

        combo_bid = 0.0
        combo_ask = 0.0
        try:
            for leg, tk in zip(legs, tickers):
                bid = float(tk.bid) if (tk.bid is not None and tk.bid > 0) else 0.0
                ask = float(tk.ask) if (tk.ask is not None and tk.ask > 0) else 0.0
                if bid <= 0 or ask <= 0:
                    raise RuntimeError(f"Missing live NBBO for {ticker} {leg['expiry']} {leg['strike']}{leg['right']}")
                # BUY leg contributes +bid to combo_bid, +ask to combo_ask
                # SELL leg contributes -ask to combo_bid, -bid to combo_ask
                if leg["action"] == "BUY":
                    combo_bid += bid
                    combo_ask += ask
                else:
                    combo_bid -= ask
                    combo_ask -= bid
        finally:
            for c in q_legs:
                self.ib.cancelMktData(c)

        if is_credit:
            # Flip sign so credit is positive (sell combo for positive credit)
            cr_bid = max(0.01, -combo_ask)
            cr_ask = max(cr_bid, -combo_bid)
            return round(cr_bid, 4), round(cr_ask, 4), q_legs
        return round(max(0.01, combo_bid), 4), round(max(0.01, combo_ask), 4), q_legs

    def get_straddle_net_delta(self, ticker: str, legs: list[dict[str, Any]]) -> float | None:
        """Read live IBKR modelGreeks.delta sum across straddle call + put legs."""
        q_legs = [self._qualify_option_leg(ticker, leg) for leg in legs]
        tickers = [self.ib.reqMktData(c, "106", False, False) for c in q_legs]
        deadline = time.time() + 5.0
        while time.time() < deadline:
            self.ib.sleep(0.25)
            if all(t.modelGreeks and t.modelGreeks.delta is not None for t in tickers):
                break
        try:
            deltas = [t.modelGreeks.delta for t in tickers if t.modelGreeks and t.modelGreeks.delta is not None]
            if len(deltas) != len(legs):
                return None
            return float(sum(deltas))
        finally:
            for c in q_legs:
                self.ib.cancelMktData(c)

    def execute_combo_mid_walk(
        self,
        *,
        ticker: str,
        legs: list[dict[str, Any]],
        qty: int,
        is_credit: bool,
        is_exit: bool,
    ) -> float | None:
        """
        Build an atomic IBKR BAG combo order (or single-leg OPT if len(legs)==1)
        and intelligently walk from true NBBO mid toward natural within slippage cap.
        Returns actual average fill price (positive debit or credit) or None if unfilled.
        """
        from ib_async import ComboLeg, Contract, LimitOrder  # type: ignore

        bid, ask, q_legs = self.get_combo_nbbo(ticker, legs, is_credit=is_credit)
        max_slip = self.cfg.exit_max_slip_pct if is_exit else self.cfg.entry_max_slip_pct

        # Determine whether we are paying (buying debit entry / buying back credit exit)
        # or receiving (selling credit entry / selling debit exit)
        is_paying = (not is_credit and not is_exit) or (is_credit and is_exit)
        prices = build_mid_walker_prices(
            bid=bid,
            ask=ask,
            is_buying=is_paying,
            max_slip_pct=max_slip,
            tick=self.cfg.walk_tick_size,
            max_steps=max(2, self.cfg.walk_max_seconds // max(5, self.cfg.walk_step_seconds)),
        )
        if not prices:
            log.warning("Mid-Walker skipped %s: invalid NBBO bid=%.2f ask=%.2f", ticker, bid, ask)
            return None

        if len(q_legs) == 1:
            contract = q_legs[0]
            action = ("SELL" if legs[0]["action"] == "BUY" else "BUY") if is_exit else legs[0]["action"]
            signed_prices = prices
        else:
            contract = Contract()
            contract.symbol = ticker
            contract.secType = "BAG"
            contract.currency = "USD"
            contract.exchange = "SMART"
            combo_legs = []
            for leg, qc in zip(legs, q_legs):
                leg_action = leg["action"]
                if is_exit:
                    leg_action = "SELL" if leg_action == "BUY" else "BUY"
                combo_legs.append(
                    ComboLeg(conId=qc.conId, ratio=int(leg.get("ratio", 1)), action=leg_action, exchange="SMART")
                )
            contract.comboLegs = combo_legs
            action = "BUY"
            # For IBKR BAG BUY orders, receiving a credit is expressed as a negative limit price
            signed_prices = prices if is_paying else [-p for p in prices]

        order = LimitOrder(action, qty, signed_prices[0])
        order.tif = "DAY"
        order.smartComboRoutingParams = []
        trade = self.ib.placeOrder(contract, order)
        log.info(
            "Placed %s %s x%d (%s) start_lmt=%.2f [NBBO %.2f/%.2f, %d steps]",
            "EXIT" if is_exit else "ENTRY",
            ticker,
            qty,
            "CREDIT" if is_credit else "DEBIT",
            signed_prices[0],
            bid,
            ask,
            len(signed_prices),
        )

        for step_idx, px in enumerate(signed_prices):
            if step_idx > 0:
                order.lmtPrice = px
                self.ib.placeOrder(contract, order)
                log.info("Mid-Walker step %d/%d %s -> lmt=%.2f", step_idx + 1, len(signed_prices), ticker, px)

            step_end = time.time() + self.cfg.walk_step_seconds
            while time.time() < step_end:
                self.ib.sleep(0.5)
                if trade.isDone():
                    break
            if trade.isDone():
                break

        if not trade.isDone():
            log.info("Mid-Walker timed out unfilled for %s -> canceling", ticker)
            self.ib.cancelOrder(order)
            self.ib.sleep(1.0)

        filled_qty = int(trade.orderStatus.filled or 0)
        if filled_qty > 0:
            avg_px = abs(float(trade.orderStatus.avgFillPrice or prices[0]))
            log.info("FILLED %s x%d @ %.2f", ticker, filled_qty, avg_px)
            return round(avg_px, 4)
        return None

    def submit_moc_stock_hedge(self, ticker: str, signed_shares: int) -> bool:
        """Route an EOD Market-on-Close (MOC) stock delta-hedge order."""
        from ib_async import Order, Stock  # type: ignore

        if signed_shares == 0:
            return False
        stk = Stock(ticker, "SMART", "USD")
        q = self.ib.qualifyContracts(stk)
        if not q:
            log.error("Could not qualify stock %s for MOC hedge", ticker)
            return False
        order = Order(
            action="BUY" if signed_shares > 0 else "SELL",
            totalQuantity=abs(signed_shares),
            orderType="MOC",
            tif="DAY",
        )
        self.ib.placeOrder(q[0], order)
        log.info("Submitted MOC stock hedge: %s %d %s", order.action, order.totalQuantity, ticker)
        return True

    def find_vxx_35dte_atm_put(self, today: date) -> tuple[dict[str, Any], float] | None:
        """Select the live VXX ATM Put closest to 35 DTE from IBKR option chain."""
        from ib_async import Stock  # type: ignore

        stk = Stock("VXX", "SMART", "USD")
        q = self.ib.qualifyContracts(stk)
        if not q:
            return None
        tk = self.ib.reqMktData(q[0], "", False, False)
        self.ib.sleep(1.5)
        spot = float(tk.marketPrice() or tk.close or 0.0)
        self.ib.cancelMktData(q[0])
        if not (spot > 0 and math.isfinite(spot)):
            return None

        chains = self.ib.reqSecDefOptParams("VXX", "", "STK", q[0].conId)
        smart_chain = next((c for c in chains if c.exchange == "SMART"), chains[0] if chains else None)
        if not smart_chain:
            return None

        # Pick expiry closest to target_dte (default 35 DTE)
        best_exp = None
        best_diff = 999
        for exp_str in smart_chain.expirations:
            exp_dt = date(int(exp_str[:4]), int(exp_str[4:6]), int(exp_str[6:8]))
            dte = (exp_dt - today).days
            if 21 <= dte <= 50 and abs(dte - self.cfg.vxx_target_dte) < best_diff:
                best_diff = abs(dte - self.cfg.vxx_target_dte)
                best_exp = exp_dt.isoformat()
        if not best_exp:
            return None

        atm_strike = min(smart_chain.strikes, key=lambda k: abs(float(k) - spot))
        leg = {"action": "BUY", "expiry": best_exp, "strike": float(atm_strike), "right": "P", "ratio": 1}
        bid, ask, _ = self.get_combo_nbbo("VXX", [leg], is_credit=False)
        mid = round_tick(0.5 * (bid + ask), 0.01)
        return leg, mid
