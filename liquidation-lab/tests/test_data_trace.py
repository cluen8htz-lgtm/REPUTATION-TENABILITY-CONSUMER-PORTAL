import numpy as np
import pandas as pd
import pytest
from conftest import candles, cluster, depth, liq

from lab.config import LabConfig
from lab.data import load_frames
from lab.demo import demo_market_data
from lab.engine import run_replay
from lab.trace import AuditStore


def test_missing_required_columns_rejects_dataset():
    with pytest.raises(ValueError):
        load_frames({"candles": pd.DataFrame({"timestamp": ["2026-01-01"], "close": [1]})}, "t")


def test_bad_rows_dropped_and_reported():
    c = candles([100.0] * 5)
    c.loc[2, "high"] = 50.0  # high below close: inconsistent
    c["close"] = c["close"].astype(object)
    c.loc[3, "close"] = "oops"
    lq = liq([(1, "long", 100.0, 1e5), (1, "long", 100.0, 1e5), (2, "sideways", 100.0, 1e5), (3, "short", 100.0, -1)])
    md = load_frames({"candles": c, "liquidations": lq}, "t")
    assert len(md.candles) == 3
    assert len(md.liquidations) == 1
    msgs = " | ".join(i.message for i in md.issues)
    assert "inconsistent" in msgs and "duplicate" in msgs and "side" in msgs


def test_missing_depth_kept_as_missing_not_zero():
    d = depth(5)
    d.loc[2, "bid_depth_usd"] = np.nan
    d.loc[3, "ask_depth_usd"] = -10
    md = load_frames({"candles": candles([100.0] * 5), "depth": d}, "t")
    assert md.depth.bid_depth_usd.isna().sum() == 1
    assert md.depth.ask_depth_usd.isna().sum() == 1
    assert (md.depth.fillna(1).bid_depth_usd != 0).all()


def test_unsupported_units_dropped():
    c = candles([100.0] * 3)
    c["quote_currency"] = ["USD", "EUR", "USDT"]
    md = load_frames({"candles": c}, "t")
    assert len(md.candles) == 2


def test_more_than_eight_instruments_capped():
    frames = pd.concat([candles([100.0] * 3, symbol=f"S{i}") for i in range(10)])
    md = load_frames({"candles": frames}, "t")
    assert len(md.instruments) == 8


def test_cluster_without_size_marked_unavailable():
    md = load_frames({"candles": candles([100.0] * 3), "clusters": cluster(90, 91, 0)}, "t")
    assert md.clusters.est_notional_usd.isna().all()


def test_demo_data_is_labeled_and_flags_its_problems():
    md = demo_market_data()
    assert "SYNTHETIC" in md.source_label
    assert (md.candles.source == "SYNTHETIC-DEMO").all()
    msgs = " | ".join(i.message for i in md.issues)
    for needle in ("missing bars", "duplicate liquidation", "late prints", "UNAVAILABLE"):
        assert needle in msgs


def test_demo_replay_is_deterministic_and_audited(tmp_path):
    md = demo_market_data()
    r1 = run_replay(md, LabConfig())
    r2 = run_replay(md, LabConfig())
    assert r1.run_id == r2.run_id
    pd.testing.assert_frame_equal(r1.trades, r2.trades)
    store = AuditStore(tmp_path / "a.sqlite")
    assert store.save(r1) is True
    assert store.save(r2) is False  # same run stored once
    assert len(store.table("decisions", r1.run_id)) == len(r1.decisions)
    assert store.runs().label.iloc[0] == "PAPER TRADING — SIMULATED RESULTS"


def test_no_network_or_order_code_in_package():
    from pathlib import Path
    src = " ".join(p.read_text() for p in (Path(__file__).parents[1] / "lab").glob("*.py")).lower()
    for banned in ("import requests", "import ccxt", "urllib.request", "import socket", "api_secret", "private_key"):
        assert banned not in src
