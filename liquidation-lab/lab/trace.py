"""SQLite audit trail. Every replay run is stored once under its run_id
(a hash of the data, the config and the KILL time), with its full decision trace,
paper trades, virtual equity curve and risk events."""

from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from .engine import ReplayResult


class AuditStore:
    def __init__(self, path: str | Path = ":memory:"):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(self.path, check_same_thread=False)
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS runs (run_id TEXT PRIMARY KEY, created_at TEXT, data_source TEXT, "
            "kill_time TEXT, config_json TEXT, n_decisions INTEGER, n_trades INTEGER, label TEXT)")
        self.conn.commit()

    def has_run(self, run_id: str) -> bool:
        return self.conn.execute("SELECT 1 FROM runs WHERE run_id = ?", (run_id,)).fetchone() is not None

    def save(self, result: ReplayResult) -> bool:
        """Store a run. Returns False if this exact run was already stored."""
        if self.has_run(result.run_id):
            return False
        for table, df in (("decisions", result.decisions), ("trades", result.trades),
                          ("equity", result.equity), ("events", result.events)):
            out = df.copy()
            for col in out.columns:
                if pd.api.types.is_datetime64_any_dtype(out[col]):
                    out[col] = out[col].astype(str)
            out.insert(0, "run_id", result.run_id)
            out.to_sql(table, self.conn, if_exists="append", index=False)
        self.conn.execute(
            "INSERT INTO runs VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (result.run_id, datetime.now(timezone.utc).isoformat(timespec="seconds"), result.source_label,
             str(result.kill_time) if result.kill_time is not None else None, result.config.to_json(),
             len(result.decisions), len(result.trades), "PAPER TRADING — SIMULATED RESULTS"))
        self.conn.commit()
        return True

    def runs(self) -> pd.DataFrame:
        return pd.read_sql("SELECT * FROM runs ORDER BY created_at DESC", self.conn)

    def table(self, name: str, run_id: str) -> pd.DataFrame:
        if name not in {"decisions", "trades", "equity", "events"}:
            raise ValueError(name)
        try:
            return pd.read_sql(f"SELECT * FROM {name} WHERE run_id = ?", self.conn, params=(run_id,))
        except Exception:
            return pd.DataFrame()
