"""Configuration and paper-trading safety rails for OptionsTicker IBKR Bot."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return float(raw)


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return int(raw)


def load_dotenv(env_path: Path | None = None) -> None:
    """Minimal .env loader (no external dependency required)."""
    path = env_path or (Path(__file__).resolve().parent / ".env")
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


LIVE_IBKR_PORTS = {7496, 4001}
PAPER_IBKR_PORTS = {7497, 4002}

CORE5_STRATEGY_IDS = (
    "pre-er-straddle",
    "cheap-time-spread",
    "pre-er-calendar",
    "vol-spike-calendar",
    "macro-panic-put-credit",
)


@dataclass(frozen=True)
class BotConfig:
    # OptionsTicker server URL (Railway production or local)
    optionsticker_url: str = "http://localhost:3000"

    # IBKR TWS / IB Gateway connection (7497 = TWS Paper, 4002 = Gateway Paper)
    ibkr_host: str = "127.0.0.1"
    ibkr_port: int = 7497
    ibkr_client_id: int = 42
    allow_live_trading: str = ""

    # Core-5 sizing profile (2% / $25k max · 2/Tkr Overflow · <= 70% cap)
    enabled_strategies: tuple[str, ...] = CORE5_STRATEGY_IDS
    base_size_pct: float = 0.02
    base_max_cap: float = 25000.0
    s8_size_pct: float = 0.005
    s8_max_cap: float = 10000.0
    max_deploy_pct: float = 0.70
    max_pos_per_ticker: int = 2
    min_cal_mid: float = 0.35
    min_straddle_mid: float = 0.40
    min_credit_mid: float = 0.15

    # Conditional 3% VXX 35-DTE ATM Put hedge (SPY IV30 >= 18% & Cal >= 40%)
    vxx_hedge_enabled: bool = True
    vxx_hedge_pct: float = 0.03
    vxx_hedge_max_cap: float = 75000.0
    vxx_spy_iv_enter: float = 18.0
    vxx_spy_iv_exit: float = 16.0
    vxx_min_cal_deploy_pct: float = 0.40
    vxx_target_dte: int = 35
    vxx_tp_pct: float = 0.45
    vxx_max_hold_cal_days: int = 18

    # #3 Pre-ER Straddle MOC Delta-Hedge (3:40 PM ET, |Delta| >= 0.15)
    moc_hedge_enabled: bool = True
    moc_delta_band: float = 0.15
    moc_run_hour_et: int = 15
    moc_run_minute_et: int = 40

    # Intelligent Mid-Walker execution parameters
    entry_max_slip_pct: float = 0.03
    exit_max_slip_pct: float = 0.05
    walk_step_seconds: int = 25
    walk_max_seconds: int = 180
    walk_tick_size: float = 0.01

    # Polling intervals & local state
    scan_poll_seconds: int = 300
    exit_poll_seconds: int = 60
    db_path: Path = field(default_factory=lambda: Path(__file__).resolve().parent / "paper_ledger.db")
    kill_switch_file: Path = field(default_factory=lambda: Path(__file__).resolve().parent / "STOP_TRADING")
    dry_run: bool = False

    def assert_paper_safe(self, account_id: str | None = None) -> None:
        """Hard safety lock preventing accidental execution on a Live IBKR account."""
        is_live_port = self.ibkr_port in LIVE_IBKR_PORTS
        is_live_acct = bool(account_id and not account_id.upper().startswith("DU"))
        if (is_live_port or is_live_acct) and self.allow_live_trading != "I_UNDERSTAND_LIVE_RISK":
            raise RuntimeError(
                f"SAFETY LOCK: Refusing live IBKR execution (port={self.ibkr_port}, account={account_id}). "
                "Use TWS Paper (7497) or IB Gateway Paper (4002) with a DU* paper account."
            )

    @classmethod
    def from_env(cls, *, dry_run: bool = False) -> "BotConfig":
        load_dotenv()
        strats_raw = os.getenv("ENABLED_STRATEGIES", "").strip()
        strats = tuple(s.strip() for s in strats_raw.split(",") if s.strip()) if strats_raw else CORE5_STRATEGY_IDS
        default_dir = Path(__file__).resolve().parent
        return cls(
            optionsticker_url=os.getenv("OPTIONSTICKER_URL", "http://localhost:3000").rstrip("/"),
            ibkr_host=os.getenv("IBKR_HOST", "127.0.0.1"),
            ibkr_port=_env_int("IBKR_PORT", 7497),
            ibkr_client_id=_env_int("IBKR_CLIENT_ID", 42),
            allow_live_trading=os.getenv("ALLOW_LIVE_TRADING", ""),
            enabled_strategies=strats,
            base_size_pct=_env_float("BASE_SIZE_PCT", 0.02),
            base_max_cap=_env_float("BASE_MAX_CAP", 25000.0),
            s8_size_pct=_env_float("S8_SIZE_PCT", 0.005),
            s8_max_cap=_env_float("S8_MAX_CAP", 10000.0),
            max_deploy_pct=_env_float("MAX_DEPLOY_PCT", 0.70),
            max_pos_per_ticker=_env_int("MAX_POS_PER_TICKER", 2),
            min_cal_mid=_env_float("MIN_CAL_MID", 0.35),
            vxx_hedge_enabled=_env_bool("VXX_HEDGE_ENABLED", True),
            vxx_hedge_pct=_env_float("VXX_HEDGE_PCT", 0.03),
            vxx_hedge_max_cap=_env_float("VXX_HEDGE_MAX_CAP", 75000.0),
            vxx_spy_iv_enter=_env_float("VXX_SPY_IV_ENTER", 18.0),
            vxx_spy_iv_exit=_env_float("VXX_SPY_IV_EXIT", 16.0),
            vxx_min_cal_deploy_pct=_env_float("VXX_MIN_CAL_DEPLOY_PCT", 0.40),
            moc_hedge_enabled=_env_bool("MOC_HEDGE_ENABLED", True),
            moc_delta_band=_env_float("MOC_DELTA_BAND", 0.15),
            entry_max_slip_pct=_env_float("ENTRY_MAX_SLIP_PCT", 0.03),
            exit_max_slip_pct=_env_float("EXIT_MAX_SLIP_PCT", 0.05),
            walk_step_seconds=_env_int("WALK_STEP_SECONDS", 25),
            walk_max_seconds=_env_int("WALK_MAX_SECONDS", 180),
            scan_poll_seconds=_env_int("SCAN_POLL_SECONDS", 300),
            exit_poll_seconds=_env_int("EXIT_POLL_SECONDS", 60),
            db_path=Path(os.getenv("PAPER_DB_PATH", str(default_dir / "paper_ledger.db"))),
            kill_switch_file=Path(os.getenv("KILL_SWITCH_FILE", str(default_dir / "STOP_TRADING"))),
            dry_run=dry_run or _env_bool("DRY_RUN", False),
        )
