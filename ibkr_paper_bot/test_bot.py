"""Unit tests for OptionsTicker IBKR Paper-Trading Bot."""
from __future__ import annotations

import unittest
from datetime import date

from ibkr_paper_bot.config import BotConfig
from ibkr_paper_bot.ledger import PaperLedger
from ibkr_paper_bot.rules import (
    build_mid_walker_prices,
    compute_moc_hedge_shares,
    evaluate_exit,
    parse_candidates_from_api,
    select_and_size_entries,
    should_enter_vxx_hedge,
)


class TestIBKRPaperBot(unittest.TestCase):
    def test_paper_safety_lock_blocks_live_port_and_live_account(self) -> None:
        live_port_cfg = BotConfig(ibkr_port=7496)
        with self.assertRaises(RuntimeError):
            live_port_cfg.assert_paper_safe("DU123456")

        paper_cfg = BotConfig(ibkr_port=7497)
        paper_cfg.assert_paper_safe("DU123456")  # allowed
        with self.assertRaises(RuntimeError):
            paper_cfg.assert_paper_safe("U999888")  # live account rejected

    def test_parse_candidates_sizing_2tkr_overflow_and_70pct_cap(self) -> None:
        cfg = BotConfig(min_cal_mid=0.35, max_pos_per_ticker=2, max_deploy_pct=0.70)
        api_payload = {
            "results": {
                "cheap-time-spread": {
                    "rows": [
                        # Should be skipped because calMid 0.25 < min_cal_mid 0.35
                        {
                            "ticker": "TINY", "pairType": "M1/M2", "cp": "C", "strike": 10.0,
                            "frontExp": "2027-01-15", "backExp": "2027-02-19", "calMid": 0.25, "calPctOfBack": 20.0, "score": 10
                        },
                        # High-priority M2/M3 Ultra-Cheap
                        {
                            "ticker": "AAPL", "pairType": "M2/M3", "cp": "C", "strike": 200.0,
                            "frontExp": "2027-02-19", "backExp": "2027-03-19", "calMid": 1.00, "calPctOfBack": 12.0, "score": 12
                        },
                        # Second ticker
                        {
                            "ticker": "SOFI", "pairType": "M1/M2", "cp": "C", "strike": 13.0,
                            "frontExp": "2027-01-15", "backExp": "2027-02-19", "calMid": 0.50, "calPctOfBack": 24.0, "score": 10
                        },
                    ]
                },
                "pre-er-calendar": {
                    "rows": [
                        # Second position in AAPL (overflow candidate)
                        {
                            "ticker": "AAPL", "pairType": "M1/M2", "cp": "C", "strike": 200.0,
                            "frontExp": "2027-01-15", "backExp": "2027-02-19", "calMid": 1.25, "score": 11, "nextEr": "2027-01-22"
                        }
                    ]
                },
                "macro-panic-put-credit": {
                    "spyIv30Pct": 21.4,
                    "rows": [
                        {
                            "ticker": "NVDA", "expiry": "2027-01-15", "shortK": 130.0, "longK": 125.0,
                            "creditMid": 1.20, "maxLoss": 3.80, "score": 78
                        }
                    ],
                },
            }
        }
        cands, spy_iv = parse_candidates_from_api(api_payload, cfg)
        self.assertEqual(spy_iv, 21.4)
        self.assertEqual(len(cands), 4)  # TINY filtered out (< $0.35)

        # $100k NLV -> 2% = $2,000 for calendars, 0.5% = $500 for #8
        approved = select_and_size_entries(cands, [], 100000.0, cfg)
        tickers = [c.ticker for c, _, _ in approved]
        self.assertIn("AAPL", tickers)
        self.assertIn("SOFI", tickers)
        self.assertIn("NVDA", tickers)
        # AAPL allowed twice via 2/Tkr Overflow (different strategies/keys)
        self.assertEqual(tickers.count("AAPL"), 2)
        # Check #8 sizing: $500 / ($3.80 * 100) = 1 contract
        nvda_entry = next(x for x in approved if x[0].ticker == "NVDA")
        self.assertEqual(nvda_entry[1], 1)

    def test_exit_rules_tp_time_er_m1_and_vxx(self) -> None:
        cfg = BotConfig()
        ledger = PaperLedger(":memory:")

        # 1. #5 M1/M2 hits +35% TP
        tid1 = ledger.record_entry(
            trade_key="k1", strategy_id="cheap-time-spread", sleeve="CAL", ticker="SOFI",
            structure="CALENDAR", pair_type="M1/M2", legs=[], qty=10, is_credit=False,
            entry_mid=1.00, entry_fill=1.00, max_risk_per_contract=100.0, notional=1000.0,
            tp_pct=0.35, max_hold_td=12, max_hold_cal_days=None,
            front_expiry="2027-02-19", back_expiry="2027-03-19", next_er=None, entry_date="2027-01-20",
        )
        t1 = ledger.get_open_trades()[0]
        self.assertIsNone(evaluate_exit(t1, current_mid=1.20, today=date(2027, 1, 25), cfg=cfg))
        tp_reason = evaluate_exit(t1, current_mid=1.36, today=date(2027, 1, 25), cfg=cfg)
        self.assertIsNotNone(tp_reason)
        self.assertIn("TP_HIT", tp_reason)
        # M1-7d guard triggers when <= 7 cal days to front expiry
        m1_reason = evaluate_exit(t1, current_mid=1.05, today=date(2027, 2, 12), cfg=cfg)
        self.assertIsNotNone(m1_reason)
        self.assertIn("FRONT_EXP_GUARD", m1_reason)
        ledger.record_exit(tid1, exit_date="2027-01-25", exit_fill=1.36, exit_reason=tp_reason, realized_pnl=360.0)

        # 2. #3 Pre-ER Straddle mandatory T-1 ER exit
        ledger.record_entry(
            trade_key="k2", strategy_id="pre-er-straddle", sleeve="LG", ticker="MSFT",
            structure="STRADDLE", pair_type=None, legs=[], qty=2, is_credit=False,
            entry_mid=10.0, entry_fill=10.0, max_risk_per_contract=1000.0, notional=2000.0,
            tp_pct=0.45, max_hold_td=35, max_hold_cal_days=None,
            front_expiry="2027-02-19", back_expiry="2027-02-19", next_er="2027-02-04", entry_date="2027-01-15",
        )
        t2 = ledger.get_open_trades()[0]
        self.assertIsNone(evaluate_exit(t2, current_mid=10.5, today=date(2027, 2, 1), cfg=cfg))
        er_reason = evaluate_exit(t2, current_mid=10.5, today=date(2027, 2, 3), cfg=cfg)
        self.assertIsNotNone(er_reason)
        self.assertIn("PRE_ER_EXIT", er_reason)

        # 3. VXX 3% Put Hedge triggers only when SPY IV30 >= 18% AND Cal >= 40%, exits when IV < 16%
        ledger.record_entry(
            trade_key="cal_big", strategy_id="cheap-time-spread", sleeve="CAL", ticker="AMD",
            structure="CALENDAR", pair_type="M2/M3", legs=[], qty=100, is_credit=False,
            entry_mid=4.5, entry_fill=4.5, max_risk_per_contract=450.0, notional=45000.0,
            tp_pct=None, max_hold_td=15, max_hold_cal_days=None,
            front_expiry="2027-03-19", back_expiry="2027-04-16", next_er=None, entry_date="2027-01-15",
        )
        open_now = ledger.get_open_trades()
        self.assertEqual(should_enter_vxx_hedge(open_now, 100000.0, 17.5, cfg), 0.0)
        self.assertEqual(should_enter_vxx_hedge(open_now, 100000.0, 19.2, cfg), 3000.0)
        self.assertEqual(should_enter_vxx_hedge(open_now, 200000.0, 19.2, cfg), 0.0)  # 45k/200k = 22.5% < 40%

        ledger.record_entry(
            trade_key="vxx1", strategy_id="vxx-35dte-put-hedge", sleeve="VXX_HEDGE", ticker="VXX",
            structure="PUT", pair_type=None, legs=[], qty=5, is_credit=False,
            entry_mid=6.0, entry_fill=6.0, max_risk_per_contract=600.0, notional=3000.0,
            tp_pct=0.45, max_hold_td=14, max_hold_cal_days=18,
            front_expiry="2027-02-19", back_expiry="2027-02-19", next_er=None, entry_date="2027-01-15",
        )
        vxx_tr = [t for t in ledger.get_open_trades() if t.sleeve == "VXX_HEDGE"][0]
        iv_norm = evaluate_exit(vxx_tr, current_mid=6.2, today=date(2027, 1, 20), spy_iv30_pct=15.5, cfg=cfg)
        self.assertIsNotNone(iv_norm)
        self.assertIn("VXX_IV_NORMALIZED", iv_norm)
        ledger.close()

    def test_moc_delta_hedge_band_and_mid_walker_prices(self) -> None:
        # |delta| = 0.10 < 0.15 band -> 0 shares
        self.assertEqual(
            compute_moc_hedge_shares(straddle_net_delta_per_contract=0.10, qty_contracts=5, current_stock_shares=0),
            0,
        )
        # +0.25 delta on 5 contracts = +125 delta shares -> SELL 125 shares MOC
        self.assertEqual(
            compute_moc_hedge_shares(straddle_net_delta_per_contract=0.25, qty_contracts=5, current_stock_shares=0),
            -125,
        )
        # Mid-walker buy ladder stays capped at mid * 1.03
        buys = build_mid_walker_prices(bid=1.00, ask=1.20, is_buying=True, max_slip_pct=0.03, tick=0.01, max_steps=4)
        self.assertEqual(buys[0], 1.10)
        self.assertLessEqual(buys[-1], 1.13)
        # Mid-walker sell ladder stays floored at mid * 0.95
        sells = build_mid_walker_prices(bid=1.00, ask=1.20, is_buying=False, max_slip_pct=0.05, tick=0.01, max_steps=4)
        self.assertEqual(sells[0], 1.10)
        self.assertGreaterEqual(sells[-1], 1.05)


if __name__ == "__main__":
    unittest.main()
