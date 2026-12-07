"""Loading and validating timestamped market data.

Four CSV datasets (see README for exact columns):
  candles       required  OHLC bars (observed)
  depth         optional  order-book depth snapshots in USD (observed)
  liquidations  optional  liquidation prints (OBSERVED events)
  clusters      optional  liquidation-level clusters (ESTIMATED, never observed)

Rules: unusable rows are dropped and reported; values that are merely missing
stay NaN (shown as missing, never as zero).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

MAX_INSTRUMENTS = 8
ALLOWED_QUOTES = {"USD", "USDT", "USDC"}

REQUIRED = {
    "candles": ["timestamp", "venue", "symbol", "open", "high", "low", "close"],
    "depth": ["timestamp", "venue", "symbol", "bid_depth_usd", "ask_depth_usd"],
    "liquidations": ["timestamp", "venue", "symbol", "side", "price"],
    "clusters": ["estimated_at", "venue", "symbol", "side", "price_low", "price_high", "est_notional_usd"],
}
OPTIONAL = {
    "candles": ["volume", "quote_currency", "source"],
    "depth": ["band_pct", "quote_currency", "source"],
    "liquidations": ["qty", "notional_usd", "received_at", "quote_currency", "source"],
    "clusters": ["cluster_id", "method", "quote_currency", "source"],
}
NUMERIC = {
    "candles": ["open", "high", "low", "close", "volume"],
    "depth": ["bid_depth_usd", "ask_depth_usd", "band_pct"],
    "liquidations": ["price", "qty", "notional_usd"],
    "clusters": ["price_low", "price_high", "est_notional_usd"],
}
TIME_COLS = {
    "candles": ["timestamp"],
    "depth": ["timestamp"],
    "liquidations": ["timestamp", "received_at"],
    "clusters": ["estimated_at"],
}
LATE_PRINT_SECONDS = 60


@dataclass
class Issue:
    severity: str  # ERROR (rows dropped / dataset rejected), WARN, INFO
    dataset: str
    message: str
    rows: int = 0


@dataclass
class MarketData:
    candles: pd.DataFrame
    depth: pd.DataFrame
    liquidations: pd.DataFrame
    clusters: pd.DataFrame
    source_label: str
    issues: list[Issue] = field(default_factory=list)
    bar_minutes: int = 1

    @property
    def instruments(self) -> list[str]:
        return sorted(self.candles["instrument"].unique().tolist())

    @property
    def has_liquidation_stream(self) -> bool:
        return not self.liquidations.empty

    @property
    def has_cluster_estimates(self) -> bool:
        return not self.clusters.empty

    def fingerprint(self) -> str:
        parts = [self.source_label]
        for df in (self.candles, self.depth, self.liquidations, self.clusters):
            parts.append(str(int(pd.util.hash_pandas_object(df, index=False).sum())) if len(df) else "0")
        return "|".join(parts)


def _empty(name: str) -> pd.DataFrame:
    cols = REQUIRED[name] + OPTIONAL[name] + ["instrument"]
    df = pd.DataFrame({c: pd.Series(dtype="object") for c in cols})
    for c in TIME_COLS[name]:
        df[c] = pd.Series(dtype="datetime64[ns, UTC]")
    for c in NUMERIC[name]:
        df[c] = pd.Series(dtype="float64")
    return df


def _common(df: pd.DataFrame | None, name: str, issues: list[Issue]) -> pd.DataFrame | None:
    if df is None:
        return None
    df = df.copy()
    df.columns = [str(c).strip().lower() for c in df.columns]
    missing = [c for c in REQUIRED[name] if c not in df.columns]
    if missing:
        issues.append(Issue("ERROR", name, f"dataset rejected: missing columns {missing}", len(df)))
        return None
    for c in OPTIONAL[name]:
        if c not in df.columns:
            df[c] = np.nan
    for c in ("venue", "symbol"):
        df[c] = df[c].astype("string").str.strip()
    blank = df["venue"].isna() | df["symbol"].isna() | (df["venue"] == "") | (df["symbol"] == "")
    if blank.any():
        issues.append(Issue("ERROR", name, "rows without venue or symbol dropped", int(blank.sum())))
        df = df[~blank]
    df["instrument"] = df["venue"].astype(str) + ":" + df["symbol"].astype(str)

    for c in TIME_COLS[name]:
        df[c] = pd.to_datetime(df[c], utc=True, errors="coerce", format="mixed")
    key_time = TIME_COLS[name][0]
    bad_t = df[key_time].isna()
    if bad_t.any():
        issues.append(Issue("ERROR", name, f"unparseable {key_time} rows dropped", int(bad_t.sum())))
        df = df[~bad_t]

    for c in NUMERIC[name]:
        raw = df[c]
        had_value = raw.notna() & (raw.astype(str).str.strip() != "")
        df[c] = pd.to_numeric(raw, errors="coerce")
        bad = had_value & df[c].isna()
        if bad.any():
            issues.append(Issue("WARN", name, f"non-numeric '{c}' values treated as missing", int(bad.sum())))

    q = df["quote_currency"]
    has_q = q.notna() & (q.astype(str).str.strip() != "")
    bad_units = has_q & ~q.astype(str).str.strip().str.upper().isin(ALLOWED_QUOTES)
    if bad_units.any():
        issues.append(Issue("ERROR", name, f"rows with unsupported quote units dropped (allowed: {sorted(ALLOWED_QUOTES)})",
                            int(bad_units.sum())))
        df = df[~bad_units]
    return df


def _validate_candles(df, issues):
    px = df[["open", "high", "low", "close"]]
    bad = px.isna().any(axis=1) | (px <= 0).any(axis=1)
    bad |= (df["high"] < df[["open", "close"]].max(axis=1)) | (df["low"] > df[["open", "close"]].min(axis=1))
    if bad.any():
        issues.append(Issue("ERROR", "candles", "missing, non-positive or inconsistent OHLC rows dropped", int(bad.sum())))
        df = df[~bad]
    dup = df.duplicated(["instrument", "timestamp"], keep="last")
    if dup.any():
        issues.append(Issue("WARN", "candles", "duplicate bars (same instrument+timestamp); kept the last", int(dup.sum())))
        df = df[~dup]
    return df.sort_values(["instrument", "timestamp"]).reset_index(drop=True)


def _bar_minutes(candles: pd.DataFrame, issues: list[Issue]) -> int:
    diffs = candles.groupby("instrument")["timestamp"].diff().dropna()
    if diffs.empty:
        return 1
    minutes = max(1, int(round(diffs.median().total_seconds() / 60)))
    if minutes != 1:
        issues.append(Issue("WARN", "candles", f"bar interval is {minutes} min (1-min bars expected); rate metrics use 1-min buckets"))
    for inst, g in candles.groupby("instrument"):
        gaps = g["timestamp"].diff().dropna()
        missing = int(((gaps / pd.Timedelta(minutes=minutes)).round() - 1).clip(lower=0).sum())
        if missing:
            issues.append(Issue("WARN", "candles", f"{inst}: {missing} missing bars (data completeness)", missing))
    return minutes


def _validate_depth(df, issues):
    for c in ("bid_depth_usd", "ask_depth_usd"):
        neg = df[c] < 0
        if neg.any():
            issues.append(Issue("ERROR", "depth", f"negative {c} set to missing", int(neg.sum())))
            df.loc[neg, c] = np.nan
    miss = df[["bid_depth_usd", "ask_depth_usd"]].isna().any(axis=1)
    if miss.any():
        issues.append(Issue("INFO", "depth", "snapshots with a missing side (kept as missing, not zero)", int(miss.sum())))
    dup = df.duplicated(["instrument", "timestamp"], keep="last")
    if dup.any():
        issues.append(Issue("WARN", "depth", "duplicate snapshots; kept the last", int(dup.sum())))
        df = df[~dup]
    return df.sort_values(["instrument", "timestamp"]).reset_index(drop=True)


def _validate_liquidations(df, issues):
    df["side"] = df["side"].astype("string").str.strip().str.lower()
    bad_side = ~df["side"].isin(["long", "short"])
    if bad_side.any():
        issues.append(Issue("ERROR", "liquidations", "rows with side not in {long, short} dropped", int(bad_side.sum())))
        df = df[~bad_side]
    fill = df["notional_usd"].isna() & df["price"].notna() & df["qty"].notna()
    df.loc[fill, "notional_usd"] = df.loc[fill, "price"] * df.loc[fill, "qty"]
    unusable = df["notional_usd"].isna() | df["price"].isna() | (df["notional_usd"] <= 0) | (df["price"] <= 0)
    if unusable.any():
        issues.append(Issue("ERROR", "liquidations", "prints without a usable price/notional dropped", int(unusable.sum())))
        df = df[~unusable]
    no_recv = df["received_at"].isna()
    df.loc[no_recv, "received_at"] = df.loc[no_recv, "timestamp"]
    early = df["received_at"] < df["timestamp"]
    if early.any():
        issues.append(Issue("WARN", "liquidations", "received_at before event timestamp; set to timestamp", int(early.sum())))
        df.loc[early, "received_at"] = df.loc[early, "timestamp"]
    dup = df.duplicated(["instrument", "timestamp", "side", "price", "notional_usd"], keep="first")
    if dup.any():
        issues.append(Issue("WARN", "liquidations", "duplicate liquidation events dropped", int(dup.sum())))
        df = df[~dup]
    late = (df["received_at"] - df["timestamp"]).dt.total_seconds() > LATE_PRINT_SECONDS
    if late.any():
        issues.append(Issue("INFO", "liquidations",
                            f"late prints (> {LATE_PRINT_SECONDS}s delay); counted only from received_at", int(late.sum())))
    return df.sort_values(["instrument", "received_at"]).reset_index(drop=True)


def _validate_clusters(df, issues):
    df["side"] = df["side"].astype("string").str.strip().str.lower()
    bad = ~df["side"].isin(["long", "short"])
    bad |= df["price_low"].isna() | df["price_high"].isna() | (df["price_low"] <= 0) | (df["price_low"] > df["price_high"])
    if bad.any():
        issues.append(Issue("ERROR", "clusters", "clusters with invalid side or price band dropped", int(bad.sum())))
        df = df[~bad]
    unreliable = df["est_notional_usd"].isna() | (df["est_notional_usd"] <= 0)
    if unreliable.any():
        issues.append(Issue("WARN", "clusters", "missing/non-positive size estimates: burn will show UNAVAILABLE",
                            int(unreliable.sum())))
        df.loc[unreliable, "est_notional_usd"] = np.nan
    df["method"] = df["method"].fillna("unspecified")
    ids = df["cluster_id"].astype("string")
    auto = ids.isna() | (ids.str.strip() == "")
    df["cluster_id"] = ids
    df.loc[auto, "cluster_id"] = [f"{s}-{side}-{i}" for i, (s, side) in
                                 enumerate(zip(df.loc[auto, "symbol"], df.loc[auto, "side"]))]
    dup = df["cluster_id"].duplicated(keep="first")
    if dup.any():
        issues.append(Issue("WARN", "clusters", "duplicate cluster_id rows dropped", int(dup.sum())))
        df = df[~dup]
    return df.sort_values(["instrument", "estimated_at"]).reset_index(drop=True)


def load_frames(frames: dict[str, pd.DataFrame | None], source_label: str) -> MarketData:
    """Validate raw frames. Raises ValueError if no usable candles remain."""
    issues: list[Issue] = []
    out: dict[str, pd.DataFrame] = {}
    validators = {"candles": _validate_candles, "depth": _validate_depth,
                  "liquidations": _validate_liquidations, "clusters": _validate_clusters}
    for name, fn in validators.items():
        df = _common(frames.get(name), name, issues)
        if df is None:
            if frames.get(name) is None and name != "candles":
                issues.append(Issue("INFO", name, "not provided: dependent measures will show UNAVAILABLE"))
            out[name] = _empty(name)
        else:
            out[name] = fn(df, issues)

    if out["candles"].empty:
        raise ValueError("No usable candles after validation: " +
                         "; ".join(i.message for i in issues if i.dataset == "candles"))

    instruments = sorted(out["candles"]["instrument"].unique())
    if len(instruments) > MAX_INSTRUMENTS:
        issues.append(Issue("WARN", "candles", f"more than {MAX_INSTRUMENTS} instruments; kept {instruments[:MAX_INSTRUMENTS]}"))
        instruments = instruments[:MAX_INSTRUMENTS]
    for name in out:
        before = len(out[name])
        out[name] = out[name][out[name]["instrument"].isin(instruments)].reset_index(drop=True)
        if name != "candles" and before - len(out[name]):
            issues.append(Issue("INFO", name, "rows for instruments without candles ignored", before - len(out[name])))

    bar_minutes = _bar_minutes(out["candles"], issues)
    return MarketData(out["candles"], out["depth"], out["liquidations"], out["clusters"],
                      source_label=source_label, issues=issues, bar_minutes=bar_minutes)


def load_csv_dir(path: str | Path, source_label: str) -> MarketData:
    path = Path(path)
    frames = {}
    for name in REQUIRED:
        f = path / f"{name}.csv"
        frames[name] = pd.read_csv(f) if f.exists() else None
    return load_frames(frames, source_label)
