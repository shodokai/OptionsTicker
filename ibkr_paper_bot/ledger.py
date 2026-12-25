"""SQLite trade & hedge ledger for IBKR Paper Trading."""
from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trade_key TEXT NOT NULL,
    strategy_id TEXT NOT NULL,
    sleeve TEXT NOT NULL,
    ticker TEXT NOT NULL,
    structure TEXT NOT NULL,
    pair_type TEXT,
    legs_json TEXT NOT NULL,
    qty INTEGER NOT NULL,
    is_credit INTEGER NOT NULL DEFAULT 0,
    entry_mid REAL NOT NULL,
    entry_fill REAL NOT NULL,
    max_risk_per_contract REAL NOT NULL,
    notional REAL NOT NULL,
    tp_pct REAL,
    max_hold_td INTEGER NOT NULL,
    max_hold_cal_days INTEGER,
    front_expiry TEXT,
    back_expiry TEXT,
    next_er TEXT,
    entry_date TEXT NOT NULL,
    entered_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    stock_hedge_shares INTEGER NOT NULL DEFAULT 0,
    last_moc_date TEXT,
    exit_date TEXT,
    exited_at TEXT,
    exit_fill REAL,
    exit_reason TEXT,
    realized_pnl REAL,
    notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_trades_status ON trades(status);
CREATE INDEX IF NOT EXISTS idx_trades_ticker_status ON trades(ticker, status);

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    level TEXT NOT NULL,
    event_type TEXT NOT NULL,
    ticker TEXT,
    message TEXT NOT NULL,
    payload_json TEXT
);
"""


@dataclass
class OpenTrade:
    id: int
    trade_key: str
    strategy_id: str
    sleeve: str
    ticker: str
    structure: str
    pair_type: str | None
    legs: list[dict[str, Any]]
    qty: int
    is_credit: bool
    entry_mid: float
    entry_fill: float
    max_risk_per_contract: float
    notional: float
    tp_pct: float | None
    max_hold_td: int
    max_hold_cal_days: int | None
    front_expiry: str | None
    back_expiry: str | None
    next_er: str | None
    entry_date: str
    entered_at: str
    stock_hedge_shares: int
    last_moc_date: str | None


class PaperLedger:
    def __init__(self, db_path: Path | str):
        self.db_path = str(db_path)
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(self.db_path)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA_SQL)
        self.conn.commit()

    def close(self) -> None:
        self.conn.close()

    def log_event(self, level: str, event_type: str, message: str, ticker: str | None = None, payload: Any = None) -> None:
        ts = datetime.now(timezone.utc).isoformat()
        self.conn.execute(
            "INSERT INTO events (ts, level, event_type, ticker, message, payload_json) VALUES (?, ?, ?, ?, ?, ?)",
            (ts, level, event_type, ticker, message, json.dumps(payload) if payload is not None else None),
        )
        self.conn.commit()

    def record_entry(self, *, trade_key: str, strategy_id: str, sleeve: str, ticker: str, structure: str,
                     pair_type: str | None, legs: list[dict[str, Any]], qty: int, is_credit: bool,
                     entry_mid: float, entry_fill: float, max_risk_per_contract: float, notional: float,
                     tp_pct: float | None, max_hold_td: int, max_hold_cal_days: int | None,
                     front_expiry: str | None, back_expiry: str | None, next_er: str | None,
                     entry_date: str, notes: str = "") -> int:
        now_iso = datetime.now(timezone.utc).isoformat()
        cur = self.conn.execute(
            """
            INSERT INTO trades (
                trade_key, strategy_id, sleeve, ticker, structure, pair_type, legs_json,
                qty, is_credit, entry_mid, entry_fill, max_risk_per_contract, notional,
                tp_pct, max_hold_td, max_hold_cal_days, front_expiry, back_expiry, next_er,
                entry_date, entered_at, status, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
            """,
            (
                trade_key, strategy_id, sleeve, ticker, structure, pair_type, json.dumps(legs),
                qty, 1 if is_credit else 0, entry_mid, entry_fill, max_risk_per_contract, notional,
                tp_pct, max_hold_td, max_hold_cal_days, front_expiry, back_expiry, next_er,
                entry_date, now_iso, notes,
            ),
        )
        self.conn.commit()
        return int(cur.lastrowid)

    def record_exit(self, trade_id: int, *, exit_date: str, exit_fill: float, exit_reason: str, realized_pnl: float) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        self.conn.execute(
            """
            UPDATE trades
            SET status = 'CLOSED', exit_date = ?, exited_at = ?, exit_fill = ?, exit_reason = ?, realized_pnl = ?
            WHERE id = ?
            """,
            (exit_date, now_iso, exit_fill, exit_reason, realized_pnl, trade_id),
        )
        self.conn.commit()

    def update_stock_hedge(self, trade_id: int, shares: int, moc_date: str) -> None:
        self.conn.execute(
            "UPDATE trades SET stock_hedge_shares = ?, last_moc_date = ? WHERE id = ?",
            (shares, moc_date, trade_id),
        )
        self.conn.commit()

    def update_next_er(self, trade_id: int, next_er: str) -> None:
        self.conn.execute("UPDATE trades SET next_er = ? WHERE id = ?", (next_er, trade_id))
        self.conn.commit()

    def get_open_trades(self) -> list[OpenTrade]:
        rows = self.conn.execute("SELECT * FROM trades WHERE status = 'OPEN' ORDER BY id ASC").fetchall()
        out: list[OpenTrade] = []
        for r in rows:
            out.append(
                OpenTrade(
                    id=r["id"],
                    trade_key=r["trade_key"],
                    strategy_id=r["strategy_id"],
                    sleeve=r["sleeve"],
                    ticker=r["ticker"],
                    structure=r["structure"],
                    pair_type=r["pair_type"],
                    legs=json.loads(r["legs_json"]),
                    qty=r["qty"],
                    is_credit=bool(r["is_credit"]),
                    entry_mid=r["entry_mid"],
                    entry_fill=r["entry_fill"],
                    max_risk_per_contract=r["max_risk_per_contract"],
                    notional=r["notional"],
                    tp_pct=r["tp_pct"],
                    max_hold_td=r["max_hold_td"],
                    max_hold_cal_days=r["max_hold_cal_days"],
                    front_expiry=r["front_expiry"],
                    back_expiry=r["back_expiry"],
                    next_er=r["next_er"],
                    entry_date=r["entry_date"],
                    entered_at=r["entered_at"],
                    stock_hedge_shares=r["stock_hedge_shares"],
                    last_moc_date=r["last_moc_date"],
                )
            )
        return out

    def has_open_key(self, trade_key: str) -> bool:
        row = self.conn.execute(
            "SELECT 1 FROM trades WHERE status = 'OPEN' AND trade_key = ? LIMIT 1", (trade_key,)
        ).fetchone()
        return row is not None

    def summary(self) -> dict[str, Any]:
        open_trades = self.get_open_trades()
        closed = self.conn.execute("SELECT realized_pnl FROM trades WHERE status = 'CLOSED'").fetchall()
        realized = sum(float(r["realized_pnl"] or 0.0) for r in closed)
        wins = sum(1 for r in closed if float(r["realized_pnl"] or 0.0) > 0)
        deployed = sum(t.notional for t in open_trades if t.sleeve != "VXX_HEDGE")
        cal_deployed = sum(t.notional for t in open_trades if t.sleeve == "CAL")
        vxx_deployed = sum(t.notional for t in open_trades if t.sleeve == "VXX_HEDGE")
        return {
            "open_count": len(open_trades),
            "closed_count": len(closed),
            "win_rate_pct": round(wins / len(closed) * 100, 1) if closed else 0.0,
            "realized_pnl": round(realized, 2),
            "deployed_notional": round(deployed, 2),
            "cal_deployed_notional": round(cal_deployed, 2),
            "vxx_hedge_notional": round(vxx_deployed, 2),
        }
