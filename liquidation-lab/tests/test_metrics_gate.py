import math

import numpy as np
import pytest
from conftest import cluster, candles, depth, liq, minutes

from lab.config import GateConfig, LabConfig
from lab.data import load_frames
from lab.demo import sol_illustrative
from lab.engine import MarketIndex, evaluate_cluster
from lab.gate import Status, evaluate_gate
from lab.metrics import burn_ratio, cluster_pull, rate_ratio


# ---- divide-by-zero and missing measurements -> UNAVAILABLE (None), never a number
@pytest.mark.parametrize("est", [0, -5, None, float("nan"), "abc"])
def test_burn_unavailable_for_bad_cluster_size(est):
    assert burn_ratio(1e6, est) is None


def test_burn_normal():
    assert burn_ratio(8e6, 10e6) == pytest.approx(0.8)


@pytest.mark.parametrize("peak", [0, 0.0, None, float("nan"), -1])
def test_rate_ratio_unavailable_when_peak_not_positive(peak):
    assert rate_ratio(0, peak) is None


def test_pull_zero_depth_is_unavailable():
    assert cluster_pull(10e6, 2.0, 0) is None
    assert cluster_pull(10e6, 2.0, None) is None
    assert cluster_pull(10e6, 2.0, float("nan")) is None


def test_pull_zero_distance_uses_floor_not_infinity():
    v = cluster_pull(10e6, 0.0, 2e6, min_distance_pct=0.05)
    assert math.isfinite(v) and v == pytest.approx(10 / (0.05 * 2))


# ---- thresholds
def test_gate_thresholds_inclusive_edges():
    g = GateConfig()
    assert evaluate_gate(0.80, 0.25, g).status == Status.ELIGIBLE
    assert evaluate_gate(0.7999, 0.25, g).status == Status.WAIT
    assert evaluate_gate(0.80, 0.2501, g).status == Status.WAIT


def test_gate_unclear_when_measure_missing():
    g = GateConfig()
    assert evaluate_gate(None, 0.1, g).status == Status.UNCLEAR
    assert evaluate_gate(0.9, None, g).status == Status.UNCLEAR


def test_gate_thresholds_off_never_eligible():
    r = evaluate_gate(0.99, 0.01, GateConfig(thresholds_enabled=False))
    assert r.status == Status.WAIT and "switched off" in r.reason_text


def test_gate_stop_reasons_take_precedence():
    r = evaluate_gate(0.99, 0.01, GateConfig(), stop_reasons=["stale price"])
    assert r.status == Status.STOPPED


def test_sol_illustrative_checkpoints():
    df = sol_illustrative()
    assert df.gate.tolist() == ["WAIT", "WAIT", "ELIGIBLE"]
    assert df.verdict.iloc[2].startswith("ELIGIBLE for paper consideration")
    assert df.modeled_max_loss_usd.iloc[2] <= 250 * 0.01 + 1e-9


# ---- point-in-time evaluation
def _md(liq_rows, est_usd=10e6, depth_df=None, liq_df=None):
    frames = {"candles": candles([100.0] * 30), "depth": depth(30) if depth_df is None else depth_df,
              "liquidations": liq(liq_rows) if liq_df is None else liq_df,
              "clusters": cluster(99.0, 101.0, est_usd)}
    return load_frames(frames, "test")


def test_late_print_not_counted_before_received():
    md = _md([(5, "long", 100.0, 1e6), (6, "long", 100.0, 4e6, 12)])  # second print arrives at minute 12
    idx = MarketIndex(md)
    c = idx.clusters[0]
    cfg = LabConfig()
    before = evaluate_cluster(idx, c, minutes(10), cfg)
    after = evaluate_cluster(idx, c, minutes(13), cfg)
    assert before.observed_usd == pytest.approx(1e6)
    assert after.observed_usd == pytest.approx(5e6)


def test_no_liquidation_stream_is_unavailable_not_zero():
    frames = {"candles": candles([100.0] * 30), "depth": depth(30), "liquidations": None,
              "clusters": cluster(99.0, 101.0, 10e6)}
    md = load_frames(frames, "test")
    idx = MarketIndex(md)
    ev = evaluate_cluster(idx, idx.clusters[0], minutes(20), LabConfig())
    assert ev.burn is None and ev.rate is None and ev.gate.status == Status.UNCLEAR


def test_zero_depth_gives_unavailable_pull_but_gate_still_works():
    md = _md([(5, "long", 100.0, 9e6), (18, "long", 100.0, 1e5)], depth_df=depth(30, bid=0.0))
    idx = MarketIndex(md)
    ev = evaluate_cluster(idx, idx.clusters[0], minutes(20), LabConfig())
    assert ev.pull is None
    assert ev.burn == pytest.approx(0.91)


def test_stale_price_stops_evaluation():
    frames = {"candles": candles([100.0] * 30, skip=range(20, 30)), "depth": depth(30),
              "liquidations": liq([(5, "long", 100.0, 9e6)]), "clusters": cluster(99.0, 101.0, 10e6)}
    md = load_frames(frames, "test")
    idx = MarketIndex(md)
    reasons = idx.stop_reasons("V:X", minutes(28), max_stale_min=3)
    assert reasons and "stale price" in reasons[0]
    ev = evaluate_cluster(idx, idx.clusters[0], minutes(28), LabConfig(), reasons)
    assert ev.gate.status == Status.STOPPED


def test_rate_ratio_falls_as_cascade_decays():
    rows = [(m, "long", 100.0, 1e6 * np.exp(-(m - 5) / 2)) for m in range(5, 15)]
    md = _md(rows)
    idx = MarketIndex(md)
    early = evaluate_cluster(idx, idx.clusters[0], minutes(6), LabConfig())
    late = evaluate_cluster(idx, idx.clusters[0], minutes(14), LabConfig())
    assert early.rate == pytest.approx(1.0)
    assert late.rate < 0.25
