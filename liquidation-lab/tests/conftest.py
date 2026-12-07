import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

T0 = pd.Timestamp("2026-01-05 00:00", tz="UTC")


def minutes(n):
    return T0 + pd.Timedelta(minutes=n)


def candles(closes, symbol="X", venue="V", start=0, skip=()):
    rows = []
    prev = closes[0]
    for i, c in enumerate(closes):
        if i in skip:
            prev = c
            continue
        o = prev
        rows.append({"timestamp": minutes(start + i), "venue": venue, "symbol": symbol, "open": o,
                     "high": max(o, c) * 1.0001, "low": min(o, c) * 0.9999, "close": c, "volume": 1.0})
        prev = c
    return pd.DataFrame(rows)


def bars(ohlc, symbol="X", venue="V"):
    return pd.DataFrame([{"timestamp": minutes(i), "venue": venue, "symbol": symbol, "open": o, "high": h,
                          "low": low, "close": c} for i, (o, h, low, c) in enumerate(ohlc)])


def depth(n, bid=1e6, ask=1e6, symbol="X", venue="V"):
    return pd.DataFrame({"timestamp": [minutes(i) for i in range(n)], "venue": venue, "symbol": symbol,
                         "bid_depth_usd": bid, "ask_depth_usd": ask})


def liq(rows, symbol="X", venue="V"):
    """rows: (minute, side, price, notional[, received_minute])"""
    out = []
    for r in rows:
        m, side, px, usd = r[:4]
        recv = minutes(r[4]) if len(r) > 4 else minutes(m)
        out.append({"timestamp": minutes(m), "received_at": recv, "venue": venue, "symbol": symbol,
                    "side": side, "price": px, "notional_usd": usd})
    return pd.DataFrame(out)


def cluster(lo, hi, usd, side="long", est_min=0, cid="C1", symbol="X", venue="V"):
    return pd.DataFrame([{"estimated_at": minutes(est_min), "venue": venue, "symbol": symbol, "side": side,
                          "price_low": lo, "price_high": hi, "est_notional_usd": usd, "cluster_id": cid}])


@pytest.fixture
def np_rng():
    return np.random.default_rng(0)
