"""Replay engine: walks the data bar by bar with no look-ahead.

Per bar t (open time ts, close time now = ts + bar):
  1. at the OPEN: KILL / daily-halt flattening, then fill any pending paper order
  2. during the bar: stop / target / time exits
  3. at the CLOSE: mark virtual equity, check the daily loss limit
  4. at the CLOSE: evaluate every active cluster using only data known before `now`
     (bars closed, depth snapshots taken, liquidation prints *received*)
     -> gate -> independent risk check -> paper order for the NEXT bar's open
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field, replace

import numpy as np
import pandas as pd

from . import PAPER_BANNER
from .broker import PaperBroker
from .config import LabConfig
from .data import MarketData
from .gate import GateResult, Status, evaluate_gate
from .metrics import NS_PER_MIN, LiqArrays, burn_ratio, cluster_pull, flow_per_minute, observed_in_band, rate_ratio
from .risk import RiskEngine, RiskState, tier_for_burn

TRACE_HEARTBEAT_MIN = 15


def _ns(t: pd.Timestamp) -> int:
    return int(pd.Timestamp(t).value)


class MarketIndex:
    """Fast point-in-time lookups over validated MarketData."""

    def __init__(self, md: MarketData):
        self.md = md
        self.bar = pd.Timedelta(minutes=md.bar_minutes)
        self.bars: dict[str, pd.DataFrame] = {}
        self.bar_ns: dict[str, np.ndarray] = {}
        for inst, g in md.candles.groupby("instrument"):
            g = g.sort_values("timestamp").reset_index(drop=True)
            self.bars[inst] = g
            self.bar_ns[inst] = g["timestamp"].to_numpy(dtype="datetime64[ns]").astype("int64")
        self.liq: dict[str, LiqArrays] = {
            inst: LiqArrays.from_frame(g) for inst, g in md.liquidations.groupby("instrument")}
        self.depth: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}
        for inst, g in md.depth.groupby("instrument"):
            g = g.sort_values("timestamp")
            self.depth[inst] = (g["timestamp"].to_numpy(dtype="datetime64[ns]").astype("int64"),
                                g["bid_depth_usd"].to_numpy(dtype=float), g["ask_depth_usd"].to_numpy(dtype=float))
        self.clusters = md.clusters.to_dict("records")

    def last_closed_bar(self, inst: str, now: pd.Timestamp):
        """Latest bar whose close (ts + bar) is <= now."""
        arr = self.bar_ns.get(inst)
        if arr is None or len(arr) == 0:
            return None
        i = np.searchsorted(arr, _ns(now - self.bar), side="right") - 1
        return None if i < 0 else self.bars[inst].iloc[i]

    def stop_reasons(self, inst: str, now: pd.Timestamp, max_stale_min: int) -> list[str]:
        b = self.last_closed_bar(inst, now)
        if b is None:
            return ["no price data yet"]
        age = (now - (b["timestamp"] + self.bar)).total_seconds() / 60
        if age > max_stale_min:
            return [f"stale price: last bar closed {age:.0f} min ago (> {max_stale_min})"]
        return []

    def depth_at(self, inst: str, now: pd.Timestamp, max_stale_min: int) -> tuple[float | None, float | None, str | None]:
        d = self.depth.get(inst)
        if d is None or len(d[0]) == 0:
            return None, None, "no depth data"
        i = np.searchsorted(d[0], _ns(now), side="left") - 1  # snapshots strictly before now
        if i < 0:
            return None, None, "no depth snapshot yet"
        age = (_ns(now) - d[0][i]) / NS_PER_MIN
        if age > max_stale_min:
            return None, None, f"depth stale ({age:.0f} min)"
        bid, ask = d[1][i], d[2][i]
        return (None if np.isnan(bid) else float(bid)), (None if np.isnan(ask) else float(ask)), None


@dataclass
class Evaluation:
    cluster: dict
    now: pd.Timestamp
    price: float | None
    distance_pct: float | None
    depth_usd: float | None
    observed_usd: float | None
    burn: float | None
    current_flow: float | None
    peak_flow: float | None
    rate: float | None
    pull: float | None
    gate: GateResult
    depth_note: str | None = None

    @property
    def direction(self) -> str:
        # Longs liquidated below price -> paper LONG on exhaustion; shorts above -> 1x paper SHORT.
        return "long" if self.cluster["side"] == "long" else "short"


def evaluate_cluster(idx: MarketIndex, c: dict, now: pd.Timestamp, cfg: LabConfig,
                     stop_reasons: list[str] | None = None) -> Evaluation:
    g = cfg.gate
    inst = c["instrument"]
    bar = idx.last_closed_bar(inst, now)
    price = float(bar["close"]) if bar is not None else None
    lo, hi = float(c["price_low"]), float(c["price_high"])
    if price is None:
        dist = None
    elif lo <= price <= hi:
        dist = 0.0
    else:
        dist = (lo - price) / price * 100 if price < lo else (price - hi) / price * 100
        dist = abs(dist)
    bid, ask, depth_note = idx.depth_at(inst, now, g.max_depth_staleness_min)
    depth = bid if c["side"] == "long" else ask
    pull = cluster_pull(c["est_notional_usd"], dist, depth, g.min_distance_pct)

    liq = idx.liq.get(inst)
    if liq is None:  # instrument has no liquidation coverage at all -> UNAVAILABLE, not zero
        observed = burn = cur = peak = rate = None
    else:
        now_ns = _ns(now)
        observed = observed_in_band(liq, c["side"], lo, hi, _ns(c["estimated_at"]), now_ns, g.band_tolerance_pct)
        burn = burn_ratio(observed, c["est_notional_usd"])
        flows = flow_per_minute(liq, c["side"], now_ns, g.rate_lookback_min)
        cur, peak = float(flows[-1]), float(flows.max())
        rate = rate_ratio(cur, peak)
    gate = evaluate_gate(burn, rate, g, stop_reasons=stop_reasons)
    return Evaluation(c, now, price, dist, depth, observed, burn, cur, peak, rate, pull, gate, depth_note)


@dataclass
class ReplayResult:
    run_id: str
    source_label: str
    config: LabConfig
    kill_time: pd.Timestamp | None
    decisions: pd.DataFrame
    trades: pd.DataFrame
    equity: pd.DataFrame
    events: pd.DataFrame


def run_id_for(md: MarketData, cfg: LabConfig, kill_time) -> str:
    key = f"{md.fingerprint()}|{cfg.to_json()}|{kill_time}"
    return hashlib.sha256(key.encode()).hexdigest()[:12]


def run_replay(md: MarketData, cfg: LabConfig, kill_time: pd.Timestamp | None = None) -> ReplayResult:
    idx = MarketIndex(md)
    risk = RiskEngine(cfg.risk, cfg.costs)
    broker = PaperBroker(cfg.costs, cfg.risk.starting_equity)
    bar = idx.bar
    timeline = sorted(md.candles["timestamp"].unique())
    instruments = md.instruments
    by_ts = {ts: g.set_index("instrument") for ts, g in md.candles.groupby("timestamp")}
    clusters_by_inst: dict[str, list[dict]] = {}
    for c in idx.clusters:
        clusters_by_inst.setdefault(c["instrument"], []).append(c)

    decisions: list[dict] = []
    equity_rows: list[dict] = []
    events: list[dict] = []
    marks: dict[str, float] = {}
    last_key: dict[str, tuple] = {}
    last_logged_at: dict[str, pd.Timestamp] = {}
    retired: dict[str, str] = {}
    pending: dict | None = None
    day = None
    day_start = cfg.risk.starting_equity
    halted = killed = False

    def ev_row(ev: Evaluation | None, inst, cid, status, reasons, action="", veto="", tier=None, eq=None, now=None):
        c = ev.cluster if ev else {}
        return {
            "time": now, "instrument": inst, "cluster_id": cid, "cluster_side": c.get("side"),
            "price": ev.price if ev else marks.get(inst), "distance_pct": ev.distance_pct if ev else None,
            "est_cluster_usd": c.get("est_notional_usd"), "observed_usd": ev.observed_usd if ev else None,
            "burn": ev.burn if ev else None, "rate_ratio": ev.rate if ev else None,
            "current_flow_usd": ev.current_flow if ev else None, "peak_flow_usd": ev.peak_flow if ev else None,
            "depth_usd": ev.depth_usd if ev else None, "pull": ev.pull if ev else None,
            "status": status, "reasons": reasons, "action": action, "risk_veto": veto, "tier": tier,
            "virtual_equity": eq, "data_source": md.source_label,
        }

    def log(key_id: str, row: dict, force: bool = False):
        key = (row["status"], row["action"], row["risk_veto"], row["reasons"] if row["status"] == "STOPPED" else "")
        t = row["time"]
        stale = key_id not in last_logged_at or (t - last_logged_at[key_id]) >= pd.Timedelta(minutes=TRACE_HEARTBEAT_MIN)
        if force or last_key.get(key_id) != key or stale:
            decisions.append(row)
            last_key[key_id] = key
            last_logged_at[key_id] = t

    def event(t, kind, detail):
        events.append({"time": t, "event": kind, "detail": detail})

    for ts in timeline:
        ts = pd.Timestamp(ts)
        now = ts + bar
        if day is None or ts.normalize() != day:
            if day is not None:
                event(ts, "NEW_DAY", "daily loss counter reset")
            day = ts.normalize()
            day_start = broker.equity(marks)
            halted = False
        if kill_time is not None and not killed and ts >= kill_time:
            killed = True
            event(ts, "KILL", "KILL switch engaged: new virtual orders blocked; open positions flattened at this open")
        bars_now = by_ts.get(ts)
        present = set(bars_now.index) if bars_now is not None else set()

        # 1. flatten on KILL / daily halt, then fill pending order at the open
        for inst in list(broker.positions):
            if (killed or halted) and inst in present:
                t = broker.close(inst, ts, float(bars_now.loc[inst, "open"]), "KILL" if killed else "DAILY LIMIT")
                event(ts, "EXIT", f"{inst} trade #{t.trade_id} closed: {t.exit_reason}, P&L ${t.pnl:.2f}")
        if pending is not None:
            inst = pending["instrument"]
            plan = pending["plan"]
            cancel = None
            if killed or halted:
                cancel = "KILL engaged" if killed else "daily limit halt"
            elif inst not in present or ts != pending["decision_time"]:
                cancel = "missing bar at fill time (STOPPED)"
            else:
                o = float(bars_now.loc[inst, "open"])
                gapped = o <= plan.stop if plan.direction == "long" else o >= plan.stop
                if gapped:
                    cancel = "price gapped through stop before fill"
                else:
                    plan_fill = replace(plan, entry_ref=o)
                    eq = broker.equity(marks)
                    dec = risk.check(plan_fill, RiskState(eq, day_start, len(broker.positions), 0, killed, halted))
                    if dec.approved:
                        pos = broker.open(plan_fill, inst, pending["cluster_id"], pending["decision_time"], ts, o,
                                          dec.est_max_loss, cfg.risk.max_hold_min)
                        event(ts, "FILL", f"{inst} trade #{pos.trade_id} {pos.direction} {pos.qty:.6g} @ {pos.entry_price:.6g} "
                                          f"(stop {pos.stop:.6g}, target {pos.target:.6g}, modeled max loss ${dec.est_max_loss:.2f})")
                    else:
                        cancel = "fill-time risk re-check failed: " + "; ".join(dec.reasons)
            if cancel:
                event(ts, "ORDER_CANCELLED", f"{inst} cluster {pending['cluster_id']}: {cancel}")
            pending = None

        # 2. exits during the bar, 3. mark at close
        for inst in present:
            row = bars_now.loc[inst]
            t = broker.process_bar(inst, ts, now, float(row["open"]), float(row["high"]), float(row["low"]), float(row["close"]))
            if t:
                event(ts, "EXIT", f"{inst} trade #{t.trade_id} closed: {t.exit_reason} @ {t.exit_price:.6g}, "
                                  f"P&L ${t.pnl:.2f} ({t.r_multiple:+.2f}R)")
            marks[inst] = float(row["close"])
        eq = broker.equity(marks)
        equity_rows.append({"time": now, "virtual_equity": eq, "cash": broker.cash, "unrealized": eq - broker.cash,
                            "open_positions": len(broker.positions), "day_start_equity": day_start,
                            "halted": halted, "killed": killed})
        if not halted and eq <= day_start * (1 - cfg.risk.daily_loss_limit_pct / 100):
            halted = True
            event(now, "DAILY_HALT", f"virtual equity ${eq:.2f} hit the {cfg.risk.daily_loss_limit_pct}% daily loss "
                                     f"limit from ${day_start:.2f}; flatten at next open, no new orders today")

        # 4. decisions at the close
        candidates = []
        for inst in instruments:
            try:
                stop = idx.stop_reasons(inst, now, cfg.gate.max_price_staleness_min)
                active = [c for c in clusters_by_inst.get(inst, [])
                          if c["estimated_at"] < now and c["cluster_id"] not in retired]
                if not active:
                    status = "STOPPED" if stop else "IDLE"
                    log(f"inst:{inst}", ev_row(None, inst, "—", status, "; ".join(stop) or "no active estimated clusters",
                                               eq=eq, now=now))
                    continue
                for c in active:
                    if (now - c["estimated_at"]) > pd.Timedelta(minutes=cfg.gate.cluster_max_age_min):
                        retired[c["cluster_id"]] = "expired"
                        log(c["cluster_id"], ev_row(None, inst, c["cluster_id"], "RETIRED", "cluster estimate expired",
                                                    eq=eq, now=now), force=True)
                        continue
                    ev = evaluate_cluster(idx, c, now, cfg, stop)
                    candidates.append(ev)
            except Exception as exc:  # system error -> STOPPED, never a silent trade
                log(f"inst:{inst}", ev_row(None, inst, "—", "STOPPED", f"system error: {exc!r}", eq=eq, now=now), force=True)

        candidates.sort(key=lambda e: (e.gate.status != Status.ELIGIBLE, -(e.pull or 0.0)))
        for ev in candidates:
            c = ev.cluster
            action, veto, tier = "", "", None
            if ev.gate.status == Status.ELIGIBLE:
                tier = tier_for_burn(ev.burn, cfg.gate.min_burn)
                plan = risk.build_plan(ev.direction, ev.price, eq, tier)
                dec = risk.check(plan, RiskState(eq, day_start, len(broker.positions),
                                                 1 if pending else 0, killed, halted))
                if dec.approved:
                    pending = {"plan": plan, "instrument": c["instrument"], "cluster_id": c["cluster_id"],
                               "decision_time": now}
                    action = "PAPER_ORDER"
                    retired[c["cluster_id"]] = "paper-traded"
                    event(now, "ORDER", f"{c['instrument']} cluster {c['cluster_id']}: paper {ev.direction} order "
                                        f"for next open, tier {tier}, qty {plan.qty:.6g}")
                else:
                    action = "RISK_VETO"
                    veto = "; ".join(dec.reasons)
            log(c["cluster_id"], ev_row(ev, c["instrument"], c["cluster_id"], ev.gate.status.value,
                                        ev.gate.reason_text, action, veto, tier, eq, now),
                force=action == "PAPER_ORDER")
            if ev.burn is not None and ev.burn >= cfg.gate.retire_burn and c["cluster_id"] not in retired:
                retired[c["cluster_id"]] = "fully consumed"
                log(c["cluster_id"], ev_row(ev, c["instrument"], c["cluster_id"], "RETIRED",
                                            f"burn {ev.burn:.2f} >= {cfg.gate.retire_burn}: cluster consumed",
                                            eq=eq, now=now), force=True)

    trades = broker.trades_frame()
    if broker.positions:  # still open at end of data
        open_rows = [{"trade_id": p.trade_id, "instrument": p.instrument, "cluster_id": p.cluster_id,
                      "direction": p.direction, "qty": p.qty, "tier": p.tier, "decision_time": p.decision_time,
                      "entry_time": p.entry_time, "entry_price": p.entry_price, "stop": p.stop, "target": p.target,
                      "est_max_loss": p.est_max_loss, "exit_time": pd.NaT, "exit_price": np.nan,
                      "exit_reason": "OPEN at end of data", "fees": p.entry_fee, "pnl": np.nan, "r_multiple": np.nan}
                     for p in broker.positions.values()]
        trades = pd.concat([trades, pd.DataFrame(open_rows)], ignore_index=True) if len(trades) else pd.DataFrame(open_rows)

    dec_cols = list(ev_row(None, "", "", "", "").keys())
    return ReplayResult(
        run_id=run_id_for(md, cfg, kill_time), source_label=md.source_label, config=cfg, kill_time=kill_time,
        decisions=pd.DataFrame(decisions, columns=dec_cols),
        trades=trades,
        equity=pd.DataFrame(equity_rows),
        events=pd.DataFrame(events, columns=["time", "event", "detail"]),
    )


def cluster_board(idx: MarketIndex, cfg: LabConfig, now: pd.Timestamp) -> pd.DataFrame:
    """Point-in-time evaluation of every cluster known at `now` (gate only, no risk)."""
    rows = []
    for c in idx.clusters:
        if c["estimated_at"] >= now:
            continue
        stop = idx.stop_reasons(c["instrument"], now, cfg.gate.max_price_staleness_min)
        ev = evaluate_cluster(idx, c, now, cfg, stop)
        rows.append({
            "instrument": c["instrument"], "cluster_id": c["cluster_id"], "side": c["side"],
            "band": f"{c['price_low']:.6g} – {c['price_high']:.6g}", "est_cluster_usd": c["est_notional_usd"],
            "method": c.get("method"), "price": ev.price, "distance_pct": ev.distance_pct, "depth_usd": ev.depth_usd,
            "pull": ev.pull, "observed_usd": ev.observed_usd, "burn": ev.burn, "rate_ratio": ev.rate,
            "status": ev.gate.status.value, "reasons": ev.gate.reason_text,
        })
    df = pd.DataFrame(rows)
    if not df.empty:
        df = df.sort_values("pull", ascending=False, na_position="last").reset_index(drop=True)
    return df


def cascade_series(idx: MarketIndex, c: dict, cfg: LabConfig, end: pd.Timestamp) -> pd.DataFrame:
    """Burn and rate ratio at every bar close from the cluster's estimate time to `end`."""
    inst = c["instrument"]
    times = [pd.Timestamp(t) + idx.bar for t in idx.bars[inst]["timestamp"]]
    rows = []
    for now in times:
        if now <= c["estimated_at"] or now > end:
            continue
        ev = evaluate_cluster(idx, c, now, cfg)
        rows.append({"time": now, "burn": ev.burn, "rate_ratio": ev.rate, "current_flow_usd": ev.current_flow,
                     "peak_flow_usd": ev.peak_flow, "status": ev.gate.status.value})
    return pd.DataFrame(rows)


__all__ = ["PAPER_BANNER", "MarketIndex", "Evaluation", "evaluate_cluster", "run_replay", "ReplayResult",
           "cluster_board", "cascade_series", "run_id_for"]
