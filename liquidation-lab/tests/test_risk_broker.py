import pandas as pd
import pytest
from conftest import bars, cluster, depth, liq, minutes

from lab.broker import PaperBroker
from lab.config import CostConfig, GateConfig, LabConfig, RiskConfig
from lab.data import load_frames
from lab.engine import run_replay
from lab.risk import RiskEngine, RiskState, tier_for_burn


def eng(**risk):
    return RiskEngine(RiskConfig(**risk), CostConfig())


# ---- hard ceilings
@pytest.mark.parametrize("kw", [{"max_risk_per_trade_pct": 2.0}, {"daily_loss_limit_pct": 5.0},
                                {"max_open_positions": 2}, {"starting_equity": 0}])
def test_config_ceilings_cannot_be_raised(kw):
    with pytest.raises(ValueError):
        RiskConfig(**kw)


def test_plan_respects_one_percent_and_no_leverage():
    e = eng()
    for tier in (0.5, 1.0, 1.5):
        p = e.build_plan("long", 100.0, 250.0, tier)
        loss = e.estimated_max_loss("long", p.entry_ref, p.stop, p.qty)
        assert loss <= 2.5 + 1e-9
        assert p.qty * 100.0 <= 250.0
        assert e.check(p, RiskState(250, 250)).approved


def test_tiny_stop_is_capped_by_no_leverage():
    e = RiskEngine(RiskConfig(stop_pct=0.3), CostConfig(fee_bps=0, spread_bps=0, slippage_bps=0))
    p = e.build_plan("long", 100.0, 250.0, 1.5)
    assert p.qty * 100.0 <= 250.0 + 1e-9  # 1% risk at 0.3% stop would need >3x notional


def test_check_recomputes_loss_and_vetoes_oversized_plan():
    e = eng()
    p = e.build_plan("long", 100.0, 250.0, 1.5)
    from dataclasses import replace
    big = replace(p, qty=p.qty * 3)
    d = e.check(big, RiskState(250, 250))
    assert not d.approved and any("exceeds" in r for r in d.reasons)


def test_kill_max_positions_and_daily_limit_vetoes():
    e = eng()
    p = e.build_plan("long", 100.0, 250.0, 1.0)
    assert "KILL" in e.check(p, RiskState(250, 250, killed=True)).reasons[0]
    assert not e.check(p, RiskState(250, 250, open_positions=1)).approved
    assert not e.check(p, RiskState(250, 250, pending_orders=1)).approved
    # already lost 2.9% today: one more modeled loss would breach 3%
    d = e.check(p, RiskState(242.75, 250))
    assert not d.approved and any("daily loss" in r for r in d.reasons)
    assert not e.check(p, RiskState(250, 250, day_halted=True)).approved


def test_tiers():
    assert tier_for_burn(0.79, 0.8) is None
    assert tier_for_burn(0.85, 0.8) == 0.5
    assert tier_for_burn(0.95, 0.8) == 1.0
    assert tier_for_burn(1.2, 0.8) == 1.5


# ---- broker: simulated gaps
def test_gap_through_stop_fills_at_open_and_loses_more_than_modeled():
    costs = CostConfig()
    e = RiskEngine(RiskConfig(), costs)
    b = PaperBroker(costs, 250.0)
    p = e.build_plan("long", 100.0, 250.0, 1.5)
    loss = e.estimated_max_loss("long", 100.0, p.stop, p.qty)
    b.open(p, "V:X", "C1", minutes(0), minutes(1), 100.0, loss, 120)
    t = b.process_bar("V:X", minutes(2), minutes(3), 95.0, 96.0, 94.0, 95.5)  # opens far below 98.5 stop
    assert t.exit_reason.startswith("STOP (gap")
    assert t.exit_price < p.stop
    assert -t.pnl > loss  # gap loss exceeds the modeled 1%: reported, not hidden


def test_stop_before_target_when_bar_touches_both():
    costs = CostConfig(fee_bps=0, spread_bps=0, slippage_bps=0)
    e = RiskEngine(RiskConfig(), costs)
    b = PaperBroker(costs, 250.0)
    p = e.build_plan("long", 100.0, 250.0, 1.0)
    b.open(p, "V:X", "C1", minutes(0), minutes(1), 100.0, 1.0, 120)
    t = b.process_bar("V:X", minutes(2), minutes(3), 100.0, 110.0, 90.0, 100.0)
    assert t.exit_reason == "STOP"


def test_fees_and_spread_are_charged():
    costs = CostConfig()
    b = PaperBroker(costs, 250.0)
    e = RiskEngine(RiskConfig(), costs)
    p = e.build_plan("long", 100.0, 250.0, 1.0)
    b.open(p, "V:X", "C1", minutes(0), minutes(1), 100.0, 1.0, 1)
    t = b.process_bar("V:X", minutes(1), minutes(2), 100.0, 100.0, 100.0, 100.0)  # flat, time exit
    assert t.exit_reason == "TIME" and t.pnl < 0 and t.fees > 0


# ---- end-to-end: a cascade that exhausts
def scenario(kill_at=None, after=None, n=60, gap_at=None):
    # price falls into a long cluster at 95-97 while longs are liquidated, then flattens
    closes = [100 - 0.5 * i for i in range(10)] + [95.5] * 10
    tail = after or [95.5] * (n - 20)
    closes = (closes + tail)[:n]
    ohlc, prev = [], closes[0]
    for c in closes:
        ohlc.append((prev, max(prev, c) * 1.0002, min(prev, c) * 0.9998, c))
        prev = c
    if gap_at is not None:  # this bar opens at its close: a gap from the previous close
        o, h, low, c = ohlc[gap_at]
        ohlc[gap_at] = (c, c * 1.0002, c * 0.9998, c)
    prints = [(m, "long", 96.0, usd) for m, usd in zip(range(5, 20), [1, 3, 6, 9, 6, 3, 2, 1, .6, .4, .3, .2, .1, .1, .1])]
    prints = [(m, s, px, usd * 1e6) for m, s, px, usd in prints]
    frames = {"candles": bars(ohlc), "depth": depth(n), "liquidations": liq(prints),
              "clusters": cluster(95.0, 97.0, 34e6, est_min=0)}
    md = load_frames(frames, "test")
    return run_replay(md, LabConfig(), kill_time=kill_at)


def test_end_to_end_places_one_paper_trade_and_traces_skips():
    r = scenario()
    assert (r.decisions.action == "PAPER_ORDER").sum() == 1
    assert {"WAIT"} <= set(r.decisions.status)          # skipped states are logged with reasons
    assert r.decisions[r.decisions.status == "WAIT"].reasons.str.len().min() > 0
    assert len(r.trades) == 1
    order_t = r.decisions[r.decisions.action == "PAPER_ORDER"].time.iloc[0]
    assert r.trades.entry_time.iloc[0] == order_t      # fills at the NEXT bar's open, not the decision bar
    assert (r.equity.virtual_equity > 0).all()


def test_kill_switch_blocks_orders_and_logs_veto():
    r = scenario(kill_at=minutes(1))
    assert (r.decisions.action == "PAPER_ORDER").sum() == 0
    assert r.trades.empty
    assert (r.decisions.risk_veto.str.contains("KILL")).any()
    assert "KILL" in set(r.events.event)


def test_kill_switch_flattens_open_position():
    base = scenario()
    entry = base.trades.entry_time.iloc[0]
    r = scenario(kill_at=entry + pd.Timedelta(minutes=2))
    assert r.trades.exit_reason.iloc[0] == "KILL"


def test_daily_loss_limit_halts_trading():
    # after the entry, price collapses through the stop with a gap -> large loss -> daily halt
    r = scenario(after=[95.5] * 10 + [70.0] * 30, gap_at=30)
    assert r.trades.exit_reason.iloc[0] == "STOP (gap through stop)"
    assert -r.trades.pnl.iloc[0] > 250 * 0.03
    assert "DAILY_HALT" in set(r.events.event)
    assert r.equity.halted.iloc[-1]


def test_missing_bar_at_fill_cancels_order():
    r0 = scenario()
    fill_min = int((r0.trades.entry_time.iloc[0] - minutes(0)) / pd.Timedelta(minutes=1))
    closes = [100 - 0.5 * i for i in range(10)] + [95.5] * 50
    ohlc, prev = [], closes[0]
    for c in closes:
        ohlc.append((prev, max(prev, c) * 1.0002, min(prev, c) * 0.9998, c))
        prev = c
    b = bars(ohlc)
    b = b[b.timestamp != minutes(fill_min)]
    prints = [(m, "long", 96.0, usd * 1e6) for m, usd in zip(range(5, 20), [1, 3, 6, 9, 6, 3, 2, 1, .6, .4, .3, .2, .1, .1, .1])]
    md = load_frames({"candles": b, "depth": depth(60), "liquidations": liq(prints),
                      "clusters": cluster(95.0, 97.0, 34e6)}, "test")
    r = run_replay(md, LabConfig())
    assert r.trades.empty
    assert r.events.detail.str.contains("missing bar at fill time").any()
