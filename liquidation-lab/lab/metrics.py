"""The four core measures. Every function returns None (UNAVAILABLE) rather than
inventing a number when its inputs are missing, non-positive or would divide by zero.

  cluster pull  = cluster $M / (distance % x book depth $M)       illustrative ranking heuristic
  burn          = observed liquidated $ in band / estimated cluster $
  rate ratio    = liquidation $ in the latest minute / largest minute in the lookback window
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import pandas as pd

NS_PER_MIN = 60 * 10**9


def _num(x) -> float | None:
    if x is None:
        return None
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def cluster_pull(cluster_usd, distance_pct, depth_usd, min_distance_pct: float = 0.05) -> float | None:
    """Illustrative heuristic from the source post. Not a probability.

    Weaknesses: the inputs are themselves estimates; depth is a snapshot that can be
    pulled instantly; the distance floor is arbitrary; units mix $ and %.
    """
    c, d, dep = _num(cluster_usd), _num(distance_pct), _num(depth_usd)
    if c is None or d is None or dep is None or c <= 0 or dep <= 0:
        return None
    dist = max(abs(d), min_distance_pct)
    return (c / 1e6) / (dist * dep / 1e6)


def burn_ratio(observed_usd, est_cluster_usd) -> float | None:
    o, e = _num(observed_usd), _num(est_cluster_usd)
    if o is None or e is None or e <= 0 or o < 0:
        return None
    return o / e


def rate_ratio(current_flow, peak_flow) -> float | None:
    c, p = _num(current_flow), _num(peak_flow)
    if c is None or p is None or p <= 0 or c < 0:
        return None
    return c / p


@dataclass
class LiqArrays:
    """Liquidation prints of one instrument as numpy arrays (fast repeated queries)."""

    ts: np.ndarray  # event time, int64 ns
    recv: np.ndarray  # time the print became known, int64 ns
    is_long: np.ndarray
    price: np.ndarray
    notional: np.ndarray

    @classmethod
    def from_frame(cls, df: pd.DataFrame) -> "LiqArrays":
        return cls(
            ts=df["timestamp"].to_numpy(dtype="datetime64[ns]").astype("int64"),
            recv=df["received_at"].to_numpy(dtype="datetime64[ns]").astype("int64"),
            is_long=(df["side"] == "long").to_numpy(dtype=bool),
            price=df["price"].to_numpy(dtype=float),
            notional=df["notional_usd"].to_numpy(dtype=float),
        )

    def __len__(self) -> int:
        return len(self.ts)


def observed_in_band(arr: LiqArrays, side: str, price_low: float, price_high: float,
                     since_ns: int, now_ns: int, tolerance_pct: float = 0.0) -> float:
    """Liquidated $ of `side` positions inside the band, known strictly before `now`.

    Prints are counted by when they were *received*, so late prints never leak
    into earlier decisions (no look-ahead).
    """
    if len(arr) == 0:
        return 0.0
    lo = price_low * (1 - tolerance_pct / 100)
    hi = price_high * (1 + tolerance_pct / 100)
    m = (arr.recv < now_ns) & (arr.ts >= since_ns) & (arr.is_long == (side == "long"))
    m &= (arr.price >= lo) & (arr.price <= hi)
    return float(arr.notional[m].sum())


def flow_per_minute(arr: LiqArrays, side: str, now_ns: int, lookback_min: int) -> np.ndarray:
    """Liquidated $ per 1-minute bucket over [now - lookback, now). Last element = latest minute."""
    out = np.zeros(lookback_min)
    if len(arr) == 0:
        return out
    start = now_ns - lookback_min * NS_PER_MIN
    m = (arr.recv < now_ns) & (arr.ts >= start) & (arr.ts < now_ns) & (arr.is_long == (side == "long"))
    if not m.any():
        return out
    idx = ((arr.ts[m] - start) // NS_PER_MIN).astype(int)
    return np.bincount(idx, weights=arr.notional[m], minlength=lookback_min)[:lookback_min]
