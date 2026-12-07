"""LIQUIDATION LAB dashboard. PAPER TRADING — SIMULATED RESULTS.

Run:  streamlit run app.py
"""

from __future__ import annotations

import io
from pathlib import Path

import numpy as np
import pandas as pd
import plotly.graph_objects as go
import streamlit as st
from plotly.subplots import make_subplots

from lab import PAPER_BANNER
from lab.config import CostConfig, GateConfig, LabConfig, RiskConfig
from lab.data import MAX_INSTRUMENTS, load_frames
from lab.demo import DEMO_LABEL, demo_market_data, sol_illustrative
from lab.engine import MarketIndex, cascade_series, cluster_board, run_id_for, run_replay
from lab.trace import AuditStore

AUDIT_DB = Path(__file__).parent / "data" / "audit.sqlite"
TEMPLATE = "plotly_dark"
C_OBS, C_EST, C_LONG, C_SHORT, C_PRICE = "#ff6b6b", "#ffd166", "#06d6a0", "#ef476f", "#8ecae6"

st.set_page_config(page_title="LIQUIDATION LAB — paper trading", layout="wide", page_icon="🧪")
st.markdown(
    f"""<div style="background:#3a0d0d;border:1px solid #ff4d4d;padding:10px 16px;border-radius:6px;
    font-weight:700;letter-spacing:.06em;color:#ffb3b3;text-align:center">{PAPER_BANNER} · educational research ·
    no real orders, no exchange keys, no leverage</div>""",
    unsafe_allow_html=True,
)
st.title("LIQUIDATION LAB")


# ---------------------------------------------------------------- data ----
@st.cache_resource(show_spinner=False)
def _demo():
    return demo_market_data()


@st.cache_resource(show_spinner=False)
def _uploaded(blobs: tuple, label: str):
    frames = {name: (pd.read_csv(io.BytesIO(b)) if b else None) for name, b in blobs}
    return load_frames(frames, label)


@st.cache_resource(show_spinner=False)
def _index(_md, key: str):
    return MarketIndex(_md)


@st.cache_resource(show_spinner=False)
def _store():
    return AuditStore(AUDIT_DB)


with st.sidebar:
    st.header("Data")
    mode = st.radio("Source", ["Synthetic demo data", "Upload CSVs"], label_visibility="collapsed")
    if mode == "Upload CSVs":
        label = st.text_input("Data provider / source name (shown on every screen)", "")
        files = {n: st.file_uploader(f"{n}.csv", type="csv", key=f"up_{n}")
                 for n in ("candles", "depth", "liquidations", "clusters")}
        if not files["candles"] or not label.strip():
            st.info("Upload at least candles.csv and name the data source. See README for columns.")
            st.stop()
        try:
            md = _uploaded(tuple((n, f.getvalue() if f else None) for n, f in files.items()), label.strip())
        except ValueError as e:
            st.error(f"Data rejected: {e}")
            st.stop()
    else:
        md = _demo()

    st.header("Gate (optional thresholds)")
    st.caption("0.80 / 0.25 come from one unverified social-media post. Research settings, not validated.")
    thr_on = st.toggle("Enable thresholds", True)
    min_burn = st.slider("min burn", 0.1, 2.0, 0.80, 0.01)
    max_rate = st.slider("max rate ratio", 0.01, 1.0, 0.25, 0.01)
    lookback = st.slider("rate lookback (min)", 5, 240, 60, 5)

    st.header("Risk (hard-capped)")
    risk_pct = st.slider("max loss per position, % equity", 0.1, 1.0, 1.0, 0.1)
    daily_pct = st.slider("daily virtual loss limit, %", 0.5, 3.0, 3.0, 0.5)
    stop_pct = st.slider("stop distance, %", 0.3, 5.0, 1.5, 0.1)
    target_r = st.slider("target, R multiple", 0.5, 4.0, 1.5, 0.1)
    hold = st.slider("max hold (min)", 10, 600, 120, 10)
    st.caption("Leverage fixed at 1x · one open position · ceilings cannot be raised from the UI.")

    st.header("Costs")
    fee = st.number_input("taker fee (bps/side)", 0.0, 50.0, 5.0, 0.5)
    spread = st.number_input("spread (bps)", 0.0, 50.0, 4.0, 0.5)
    slip = st.number_input("slippage (bps)", 0.0, 50.0, 3.0, 0.5)
    stop_mult = st.number_input("stop slippage multiplier", 1.0, 10.0, 3.0, 0.5)

cfg = LabConfig(
    gate=GateConfig(thresholds_enabled=thr_on, min_burn=min_burn, max_rate_ratio=max_rate, rate_lookback_min=lookback),
    risk=RiskConfig(max_risk_per_trade_pct=risk_pct, daily_loss_limit_pct=daily_pct, stop_pct=stop_pct,
                    target_r=target_r, max_hold_min=hold),
    costs=CostConfig(fee_bps=fee, spread_bps=spread, slippage_bps=slip, stop_slippage_mult=stop_mult),
)
idx = _index(md, md.fingerprint())
bar = pd.Timedelta(minutes=md.bar_minutes)
t_min = md.candles["timestamp"].min() + bar
t_max = md.candles["timestamp"].max() + bar

# ------------------------------------------------------- replay cursor ----
if "cursor" not in st.session_state or not (t_min <= st.session_state.cursor <= t_max):
    st.session_state.cursor = t_max
st.session_state.setdefault("kill_time", None)

with st.sidebar:
    st.header("Replay")
    st.caption("Everything shown is as known at the cursor time: no look-ahead.")
    c1, c2, c3, c4 = st.columns(4)
    for col, (lbl, mins) in zip((c1, c2, c3, c4), (("−60", -60), ("−1", -1), ("+1", 1), ("+60", 60))):
        if col.button(lbl, width="stretch"):
            st.session_state.cursor = min(max(st.session_state.cursor + pd.Timedelta(minutes=mins), t_min), t_max)
    picked = st.slider("cursor (UTC)", t_min.to_pydatetime(), t_max.to_pydatetime(),
                       st.session_state.cursor.to_pydatetime(), step=pd.Timedelta(minutes=1).to_pytimedelta(),
                       format="MM-DD HH:mm")
    st.session_state.cursor = pd.Timestamp(picked).tz_convert("UTC") if pd.Timestamp(picked).tzinfo else pd.Timestamp(picked, tz="UTC")

    st.header("KILL switch")
    if st.session_state.kill_time is None:
        if st.button("⛔ KILL — block all virtual orders from cursor", type="primary", width="stretch"):
            st.session_state.kill_time = st.session_state.cursor
            st.rerun()
    else:
        st.error(f"KILL engaged at {st.session_state.kill_time:%m-%d %H:%M} UTC")
        if st.button("Reset KILL (human decision)", width="stretch"):
            st.session_state.kill_time = None
            st.rerun()

cursor: pd.Timestamp = st.session_state.cursor
kill_time = st.session_state.kill_time

runs = st.session_state.setdefault("runs", {})
rid = run_id_for(md, cfg, kill_time)
if rid not in runs:
    with st.spinner("Replaying..."):
        runs[rid] = run_replay(md, cfg, kill_time)
        if len(runs) > 20:
            runs.pop(next(iter(runs)))
res = runs[rid]
saved = _store().save(res)

# ------------------------------------------------- point-in-time views ----
dec = res.decisions[res.decisions["time"] <= cursor]
eqc = res.equity[res.equity["time"] <= cursor]
events = res.events[res.events["time"] <= cursor]
tr = res.trades.copy()
if len(tr):
    tr = tr[tr["entry_time"] <= cursor]
    is_open = tr["exit_time"].isna() | (tr["exit_time"] > cursor)
    open_tr, closed_tr = tr[is_open], tr[~is_open]
else:
    open_tr = closed_tr = tr
board = cluster_board(idx, cfg, cursor)

eq_now = float(eqc["virtual_equity"].iloc[-1]) if len(eqc) else cfg.risk.starting_equity
day_start = float(eqc["day_start_equity"].iloc[-1]) if len(eqc) else cfg.risk.starting_equity
halted = bool(eqc["halted"].iloc[-1]) if len(eqc) else False
killed = kill_time is not None and cursor > kill_time
stopped = [i for i in md.instruments if idx.stop_reasons(i, cursor, cfg.gate.max_price_staleness_min)]

st.caption(f"Data source: **{md.source_label}** · cursor **{cursor:%Y-%m-%d %H:%M} UTC** · run `{rid}` "
           f"{'saved to' if saved else 'already in'} audit log `data/audit.sqlite`")
k = st.columns(6)
k[0].metric("Virtual equity", f"${eq_now:,.2f}", f"{eq_now - cfg.risk.starting_equity:+.2f} vs $250 start")
day_pnl = eq_now - day_start
k[1].metric("Day P&L / limit", f"${day_pnl:+.2f}", f"limit −${day_start * cfg.risk.daily_loss_limit_pct / 100:.2f}",
            delta_color="off")
k[2].metric("Open positions", f"{len(open_tr)} / {cfg.risk.max_open_positions}")
k[3].metric("Risk status", "KILLED" if killed else ("HALTED" if halted else "ARMED"),
            "daily limit hit" if halted and not killed else "paper only", delta_color="off")
k[4].metric("Gate thresholds", "ON" if thr_on else "OFF", f"burn≥{min_burn:.2f} · rate≤{max_rate:.2f}", delta_color="off")
k[5].metric("Data", "OK" if not stopped else f"STOPPED: {len(stopped)}",
            ", ".join(s.split(':')[1] for s in stopped) or None, delta_color="off")

tabs = st.tabs(["LIQUIDATION MAP", "CLUSTER BOARD", "CASCADE METER", "DEPTH", "DECISION TRACE",
                "PAPER POSITIONS", "VIRTUAL EQUITY", "DATA QUALITY", "SOL ILLUSTRATIVE", "METHOD & LIMITS"])


def fmt_usd(x):
    return "UNAVAILABLE" if x is None or (isinstance(x, float) and np.isnan(x)) else f"${x:,.0f}"


# ------------------------------------------------------------- MAP --------
with tabs[0]:
    sel = st.multiselect("Instruments (max 8)", md.instruments, default=md.instruments[:MAX_INSTRUMENTS],
                         max_selections=MAX_INSTRUMENTS)
    window_h = st.slider("Window (hours before cursor)", 1, 24, 6)
    w0 = cursor - pd.Timedelta(hours=window_h)
    st.caption("Candles and ● observed liquidation prints are OBSERVED data. ▭ dashed bands are ESTIMATED "
               "cluster levels (never observed positions). ▲▼ paper entries, ✕ paper exits.")
    for inst in sel:
        c = md.candles[(md.candles.instrument == inst) & (md.candles.timestamp + bar <= cursor) & (md.candles.timestamp >= w0)]
        if c.empty:
            st.warning(f"{inst}: no price data in window")
            continue
        fig = go.Figure()
        fig.add_trace(go.Candlestick(x=c.timestamp, open=c.open, high=c.high, low=c.low, close=c.close,
                                     name="price (observed)", increasing_line_color=C_LONG, decreasing_line_color=C_SHORT))
        lq = md.liquidations[(md.liquidations.instrument == inst) & (md.liquidations.received_at < cursor)
                             & (md.liquidations.timestamp >= w0)]
        for side, col in (("long", C_OBS), ("short", "#c77dff")):
            s = lq[lq.side == side]
            if len(s):
                fig.add_trace(go.Scatter(
                    x=s.timestamp, y=s.price, mode="markers", name=f"OBSERVED {side} liquidations",
                    marker=dict(color=col, size=np.clip(np.sqrt(s.notional_usd) / 60, 3, 28), opacity=.55,
                                line=dict(width=0)),
                    hovertemplate="%{x}<br>%{y:.6g}<br>$%{customdata:,.0f}<extra>observed</extra>",
                    customdata=s.notional_usd))
        cl = md.clusters[(md.clusters.instrument == inst) & (md.clusters.estimated_at < cursor)]
        for _, r in cl.iterrows():
            fig.add_shape(type="rect", x0=max(r.estimated_at, w0), x1=cursor, y0=r.price_low, y1=r.price_high,
                          line=dict(color=C_EST, dash="dash", width=1), fillcolor=C_EST, opacity=.13)
            fig.add_annotation(x=cursor, y=r.price_high, text=f"EST {r.side} {fmt_usd(r.est_notional_usd)}",
                               showarrow=False, xanchor="right", yanchor="bottom", font=dict(color=C_EST, size=10))
        last = float(c.close.iloc[-1])
        fig.add_hline(y=last, line=dict(color=C_PRICE, dash="dot", width=1),
                      annotation_text=f"current {last:.6g}", annotation_font_color=C_PRICE)
        tt = tr[tr.instrument == inst] if len(tr) else tr
        if len(tt):
            fig.add_trace(go.Scatter(x=tt.entry_time, y=tt.entry_price, mode="markers", name="paper entry",
                                     marker=dict(symbol=["triangle-up" if d == "long" else "triangle-down" for d in tt.direction],
                                                 size=14, color="white")))
            ex = tt[tt.exit_time.notna() & (tt.exit_time <= cursor)]
            if len(ex):
                fig.add_trace(go.Scatter(x=ex.exit_time, y=ex.exit_price, mode="markers", name="paper exit",
                                         marker=dict(symbol="x", size=12, color="white"), text=ex.exit_reason))
        # keep the price readable: only clusters within 4% of the window's range set the axis;
        # farther ones are listed under the chart instead of squashing the candles
        lo_c, hi_c = c.low.min(), c.high.max()
        near = cl[(cl.price_high >= lo_c * 0.96) & (cl.price_low <= hi_c * 1.04)]
        far = cl.drop(near.index)
        ymin = min(lo_c, near.price_low.min() if len(near) else np.inf)
        ymax = max(hi_c, near.price_high.max() if len(near) else -np.inf)
        pad = (ymax - ymin) * 0.05
        fig.update_layout(template=TEMPLATE, height=420, title=f"{inst} · source: {md.source_label}",
                          xaxis_rangeslider_visible=False, yaxis_range=[ymin - pad, ymax + pad],
                          margin=dict(l=10, r=10, t=40, b=10), legend=dict(orientation="h", y=-0.12))
        st.plotly_chart(fig, width="stretch")
        if len(far):
            st.caption("Off-chart ESTIMATED clusters: " + "; ".join(
                f"{r.side} {r.price_low:.6g}–{r.price_high:.6g} ({fmt_usd(r.est_notional_usd)})" for r in far.itertuples()))

# ------------------------------------------------------ CLUSTER BOARD -----
with tabs[1]:
    st.caption("Ranked by cluster pull = cluster $M / (distance % × depth $M) — an illustrative heuristic, "
               "not a probability. All cluster sizes are ESTIMATES.")
    if board.empty:
        st.info("No estimated clusters known at the cursor time.")
    else:
        latest = dec[dec.cluster_id != "—"].groupby("cluster_id").tail(1).set_index("cluster_id")
        b = board.copy()
        b["engine_state"] = b.cluster_id.map(lambda cid: latest.status.get(cid, "") if len(latest) else "")
        b["last_action"] = b.cluster_id.map(lambda cid: latest.action.get(cid, "") if len(latest) else "")
        st.dataframe(
            b, width="stretch", hide_index=True,
            column_config={
                "est_cluster_usd": st.column_config.NumberColumn("est. cluster $ (ESTIMATED)", format="$%.0f"),
                "observed_usd": st.column_config.NumberColumn("observed liq $", format="$%.0f"),
                "depth_usd": st.column_config.NumberColumn("depth $ (toward cluster)", format="$%.0f"),
                "distance_pct": st.column_config.NumberColumn("distance %", format="%.2f"),
                "pull": st.column_config.NumberColumn("pull", format="%.3f"),
                "burn": st.column_config.NumberColumn("burn", format="%.2f"),
                "rate_ratio": st.column_config.NumberColumn("rate ratio", format="%.2f"),
                "price": st.column_config.NumberColumn("price", format="%.6g"),
            })
        st.caption("Empty / None cells = UNAVAILABLE (missing input or divide-by-zero), never zero.")

# ------------------------------------------------------ CASCADE METER -----
with tabs[2]:
    if board.empty:
        st.info("No clusters yet.")
    else:
        cid = st.selectbox("Cluster", board.cluster_id.tolist())
        c = next(x for x in idx.clusters if x["cluster_id"] == cid)
        row = board[board.cluster_id == cid].iloc[0]
        g1, g2, g3 = st.columns([1, 1, 2])
        for col, val, ttl, thr, rng in ((g1, row.burn, "BURN (observed / estimated)", min_burn, [0, 1.5]),
                                         (g2, row.rate_ratio, "RATE RATIO (latest min / peak)", max_rate, [0, 1])):
            ok = val is not None and not (isinstance(val, float) and np.isnan(val))
            fig = go.Figure(go.Indicator(
                mode="gauge+number", value=float(val) if ok else 0,
                number={"valueformat": ".2f", "font": {"color": "white" if ok else "#555"}},
                title={"text": ttl + ("" if ok else "<br><b>UNAVAILABLE</b>")},
                gauge={"axis": {"range": rng}, "bar": {"color": C_EST if ok else "#333"},
                       "threshold": {"line": {"color": "white", "width": 3}, "value": thr}}))
            fig.update_layout(template=TEMPLATE, height=260, margin=dict(l=20, r=20, t=60, b=10))
            col.plotly_chart(fig, width="stretch")
        g3.markdown(f"**Status at cursor:** `{row.status}`  \n{row.reasons}")
        g3.markdown(f"Cluster side: **{c['side']}** · band {c['price_low']:.6g}–{c['price_high']:.6g} · "
                    f"estimated size {fmt_usd(c['est_notional_usd'])} ({c.get('method')})")
        g3.caption("A falling rate can mean the cascade is slowing. It cannot prove a bottom.")
        ser = cascade_series(idx, c, cfg, cursor)
        if len(ser):
            fig = make_subplots(rows=2, cols=1, shared_xaxes=True, vertical_spacing=.06,
                                subplot_titles=("burn and rate ratio", "observed liquidation $ / minute (cluster side)"))
            fig.add_trace(go.Scatter(x=ser.time, y=ser.burn, name="burn", line=dict(color=C_EST)), 1, 1)
            fig.add_trace(go.Scatter(x=ser.time, y=ser.rate_ratio, name="rate ratio", line=dict(color=C_PRICE)), 1, 1)
            fig.add_hline(y=min_burn, line=dict(color=C_EST, dash="dot"), row=1, col=1)
            fig.add_hline(y=max_rate, line=dict(color=C_PRICE, dash="dot"), row=1, col=1)
            fig.add_trace(go.Bar(x=ser.time, y=ser.current_flow_usd, name="$ in latest minute", marker_color=C_OBS), 2, 1)
            fig.add_trace(go.Scatter(x=ser.time, y=ser.peak_flow_usd, name=f"peak minute ({lookback}m lookback)",
                                     line=dict(color="white", dash="dash")), 2, 1)
            fig.update_layout(template=TEMPLATE, height=520, margin=dict(l=10, r=10, t=40, b=10))
            st.plotly_chart(fig, width="stretch")

# -------------------------------------------------------------- DEPTH -----
with tabs[3]:
    st.caption("Order-book depth within the snapshot's band, OBSERVED. Gaps are missing data (not zero).")
    for inst in md.instruments:
        d = md.depth[(md.depth.instrument == inst) & (md.depth.timestamp < cursor)]
        if d.empty:
            st.warning(f"{inst}: no depth data")
            continue
        d = d.set_index("timestamp").reindex(pd.date_range(d.timestamp.min(), d.timestamp.max(), freq="1min"))
        fig = go.Figure()
        fig.add_trace(go.Scatter(x=d.index, y=d.bid_depth_usd, name="bid depth $", line=dict(color=C_LONG), connectgaps=False))
        fig.add_trace(go.Scatter(x=d.index, y=d.ask_depth_usd, name="ask depth $", line=dict(color=C_SHORT), connectgaps=False))
        fig.update_layout(template=TEMPLATE, height=240, title=f"{inst} · source: {md.source_label}",
                          margin=dict(l=10, r=10, t=40, b=10))
        st.plotly_chart(fig, width="stretch")

# ---------------------------------------------------- DECISION TRACE ------
with tabs[4]:
    st.caption("Every candidate is logged when its state changes (and every 15 min): skipped, unclear, "
               "vetoed and paper-traded. Stored in SQLite under the run id.")
    f1, f2, f3 = st.columns(3)
    st_f = f1.multiselect("status", sorted(dec.status.unique()), default=[])
    ac_f = f2.multiselect("action", sorted(a for a in dec.action.unique() if a), default=[])
    in_f = f3.multiselect("instrument", sorted(dec.instrument.unique()), default=[])
    v = dec
    if st_f:
        v = v[v.status.isin(st_f)]
    if ac_f:
        v = v[v.action.isin(ac_f)]
    if in_f:
        v = v[v.instrument.isin(in_f)]
    money = {c: st.column_config.NumberColumn(c, format="$%.0f") for c in
             ("est_cluster_usd", "observed_usd", "current_flow_usd", "peak_flow_usd", "depth_usd")}
    ratios = {c: st.column_config.NumberColumn(c, format="%.3f") for c in ("burn", "rate_ratio", "pull", "distance_pct")}
    st.dataframe(v.sort_values("time", ascending=False), width="stretch", hide_index=True, height=420,
                 column_config={**money, **ratios,
                                "price": st.column_config.NumberColumn("price", format="%.6g"),
                                "virtual_equity": st.column_config.NumberColumn("virtual equity", format="$%.2f")})
    st.download_button("Download trace CSV", v.to_csv(index=False), f"decision_trace_{rid}.csv", "text/csv")
    st.subheader("Risk & order events")
    st.dataframe(events.sort_values("time", ascending=False), width="stretch", hide_index=True)

# --------------------------------------------------- PAPER POSITIONS ------
with tabs[5]:
    st.subheader("Open (simulated)")
    if len(open_tr):
        o = open_tr.copy()
        o["mark"] = o.instrument.map(lambda i: float(md.candles[(md.candles.instrument == i)
                                                                 & (md.candles.timestamp + bar <= cursor)].close.iloc[-1]))
        o["unrealized"] = np.where(o.direction == "long", 1, -1) * o.qty * (o.mark - o.entry_price)
        st.dataframe(o[["trade_id", "instrument", "direction", "tier", "qty", "entry_time", "entry_price", "stop",
                        "target", "mark", "unrealized", "est_max_loss"]], width="stretch", hide_index=True)
    else:
        st.write("None.")
    st.subheader("Closed (simulated)")
    if len(closed_tr):
        st.dataframe(closed_tr[["trade_id", "instrument", "cluster_id", "direction", "tier", "qty", "decision_time",
                                "entry_time", "entry_price", "exit_time", "exit_price", "exit_reason", "fees",
                                "pnl", "r_multiple", "est_max_loss"]], width="stretch", hide_index=True)
    else:
        st.write("None.")
    st.caption("Tier labels 0.5 / 1.0 / 1.5 are demonstration labels: they scale the share of the 1% risk cap "
               "used (⅓, ⅔, all). They never add leverage.")

# --------------------------------------------------- VIRTUAL EQUITY -------
with tabs[6]:
    if len(eqc):
        fig = go.Figure()
        fig.add_trace(go.Scatter(x=eqc.time, y=eqc.virtual_equity, name="virtual equity", line=dict(color=C_PRICE)))
        fig.add_hline(y=cfg.risk.starting_equity, line=dict(color="#888", dash="dot"), annotation_text="$250 start")
        fig.add_trace(go.Scatter(x=eqc.time, y=eqc.day_start_equity * (1 - cfg.risk.daily_loss_limit_pct / 100),
                                 name="daily loss limit", line=dict(color=C_SHORT, dash="dash")))
        fig.update_layout(template=TEMPLATE, height=380, title=f"{PAPER_BANNER} · {md.source_label}",
                          margin=dict(l=10, r=10, t=40, b=10))
        st.plotly_chart(fig, width="stretch")
        dd = (eqc.virtual_equity / eqc.virtual_equity.cummax() - 1).min() * 100
        n = len(closed_tr)
        wins = int((closed_tr.pnl > 0).sum()) if n else 0
        m = st.columns(5)
        m[0].metric("Closed paper trades", n)
        m[1].metric("Wins / losses", f"{wins} / {n - wins}")
        m[2].metric("Net simulated P&L", f"${(closed_tr.pnl.sum() if n else 0):+.2f}")
        m[3].metric("Fees paid (sim.)", f"${(closed_tr.fees.sum() if n else 0):.2f}")
        m[4].metric("Max drawdown", f"{dd:.2f}%")
        st.warning("A handful of simulated trades on any dataset says nothing about a real edge. "
                   "Test on held-out periods of legally obtained data; do not cherry-pick runs.")

# ------------------------------------------------------ DATA QUALITY ------
with tabs[7]:
    st.markdown(f"**Source:** {md.source_label}  \n**Instruments:** {', '.join(md.instruments)}  \n"
                f"**Bar interval:** {md.bar_minutes} min  \n"
                f"**Liquidation stream:** {'present (OBSERVED)' if md.has_liquidation_stream else 'absent → burn/rate UNAVAILABLE'}  \n"
                f"**Cluster estimates:** {'present (ESTIMATED)' if md.has_cluster_estimates else 'absent'}")
    st.dataframe(pd.DataFrame([vars(i) for i in md.issues]), width="stretch", hide_index=True)
    if stopped:
        st.error("STOPPED at cursor: " + "; ".join(f"{i}: {idx.stop_reasons(i, cursor, cfg.gate.max_price_staleness_min)[0]}"
                                                    for i in stopped))
    st.subheader("Audit log runs")
    st.dataframe(_store().runs(), width="stretch", hide_index=True)

# --------------------------------------------------- SOL ILLUSTRATIVE -----
with tabs[8]:
    st.error("ILLUSTRATIVE ONLY. These figures ($41.7M cluster; burn/rate checkpoints) are quoted from a "
             "creator's social-media post. They are not verified price feeds and not a backtest.")
    st.dataframe(sol_illustrative(cfg), width="stretch", hide_index=True)
    st.caption("Expected with default thresholds: 0.31/0.99 → WAIT, 0.84/0.33 → WAIT, "
               "0.88/0.25 → eligible for paper consideration only if the risk checks pass. "
               "Sizing uses a placeholder $140 reference price and $250 virtual equity.")

# ---------------------------------------------------- METHOD & LIMITS -----
with tabs[9]:
    st.markdown("""
**Measures**
- **Cluster pull** = cluster $M / (distance % × book depth $M), distance floored at 0.05%. A ranking heuristic from the
  source post. Weaknesses: cluster sizes are estimates, depth is a snapshot that can vanish instantly, the floor is
  arbitrary, and the units are mixed. It is **not** a probability.
- **Burn** = observed liquidated $ inside the cluster band (since the estimate was made) ÷ estimated cluster $.
  UNAVAILABLE when the size estimate is missing/non-positive or the instrument has no liquidation coverage.
- **Rate ratio** = liquidated $ in the latest minute ÷ the largest minute in the lookback window. UNAVAILABLE when
  the window has no flow (no divide-by-zero). A falling rate may be a slowdown; it is not proof of a bottom.

**No look-ahead.** Decisions are made at bar close using bars already closed, depth snapshots already taken and
liquidation prints already *received* (late prints count only from their receipt time). Orders fill at the next open.

**Simulation limits.** Fills ignore queue position and market impact beyond the slippage setting. Stops can gap;
realized losses can exceed the modeled 1%. Liquidation feeds are often delayed, sampled or incomplete, and cluster
"heatmaps" are model outputs, not real positions.

**Not included, on purpose:** exchange order endpoints, API keys, wallet signing, leverage, withdrawals. Any later
live integration needs a human decision and a separate review.

Nothing here establishes an edge or guarantees profit. Not financial advice.
""")
