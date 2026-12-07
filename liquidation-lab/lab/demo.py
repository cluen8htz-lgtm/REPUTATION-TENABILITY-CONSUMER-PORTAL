"""SYNTHETIC demo data and the source post's ILLUSTRATIVE SOL checkpoints.

Nothing here is market data. Instruments carry a DEMO venue, every row has
source = SYNTHETIC-DEMO, and the generator is seeded so runs are reproducible.

Run `python -m lab.demo --out data/demo` to write the CSVs.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

from .config import GateConfig, LabConfig
from .data import MarketData, load_frames
from .gate import evaluate_gate
from .risk import RiskEngine, RiskState, tier_for_burn

SOURCE = "SYNTHETIC-DEMO"
DEMO_LABEL = "SYNTHETIC DEMO DATA (generated, not market data)"
START = pd.Timestamp("2026-01-05 00:00", tz="UTC")
MINUTES = 720  # 12 hours of 1-minute bars


def _cascade_profile(n: int, peak_at: int, rise: float = 4.0, decay: float = 5.0) -> np.ndarray:
    k = np.arange(n, dtype=float)
    up = np.exp(-(((k - peak_at) / rise) ** 2))
    down = np.exp(-(k - peak_at) / decay)
    return np.where(k <= peak_at, up, down)


def generate(seed: int = 7) -> dict[str, pd.DataFrame]:
    rng = np.random.default_rng(seed)
    t = START + pd.to_timedelta(np.arange(MINUTES), unit="min")
    specs = {
        "SOL-PERP": dict(p0=140.0, vol=0.0009, depth=2.5e6),
        "BTC-PERP": dict(p0=60000.0, vol=0.0005, depth=40e6),
        "ETH-PERP": dict(p0=3000.0, vol=0.0007, depth=12e6),
    }
    # (instrument, start minute, length, side, peak $/min, est. size factor, after-move per min)
    cascades = [
        ("SOL-PERP", 230, 40, "long", 2.2e6, 0.92, +0.0006),   # exhausts, then rebounds
        ("SOL-PERP", 520, 40, "long", 1.8e6, 0.90, -0.0005),   # exhausts, then keeps falling
        ("ETH-PERP", 400, 30, "short", 1.5e6, 0.50, -0.0002),  # only half burned -> WAIT
    ]
    candles, depth, liqs, clusters = [], [], [], []
    for sym, s in specs.items():
        rets = rng.normal(0, s["vol"], MINUTES)
        prof_by_min = np.zeros(MINUTES)
        side_by_min = np.array([""] * MINUTES, dtype=object)
        for (csym, st, n, side, peak, _, after) in cascades:
            if csym != sym:
                continue
            prof = _cascade_profile(n, peak_at=8)
            sign = -1 if side == "long" else 1
            rets[st:st + n] += sign * 0.004 * prof          # price runs into the cluster
            rets[st + n:st + n + 60] += after              # what happens afterwards
            prof_by_min[st:st + n] = prof * peak
            side_by_min[st:st + n] = side
        close = s["p0"] * np.exp(np.cumsum(rets))
        open_ = np.r_[s["p0"], close[:-1]]
        wick = np.abs(rng.normal(0, s["vol"] * 0.6, MINUTES))
        high = np.maximum(open_, close) * (1 + wick)
        low = np.minimum(open_, close) * (1 - wick)
        vol = rng.lognormal(10, 0.5, MINUTES) + prof_by_min / 50
        candles.append(pd.DataFrame({"timestamp": t, "venue": "DEMO", "symbol": sym, "open": open_, "high": high,
                                     "low": low, "close": close, "volume": vol, "quote_currency": "USD",
                                     "source": SOURCE}))
        thin = 1 - 0.6 * (prof_by_min / max(prof_by_min.max(), 1))
        bid = s["depth"] * rng.uniform(0.85, 1.15, MINUTES) * np.where(side_by_min == "long", thin, 1)
        ask = s["depth"] * rng.uniform(0.85, 1.15, MINUTES) * np.where(side_by_min == "short", thin, 1)
        depth.append(pd.DataFrame({"timestamp": t, "venue": "DEMO", "symbol": sym, "bid_depth_usd": bid,
                                   "ask_depth_usd": ask, "band_pct": 1.0, "quote_currency": "USD",
                                   "source": SOURCE}))
        # background prints: small, random side, near price
        for m in np.flatnonzero(rng.random(MINUTES) < 0.25):
            side = rng.choice(["long", "short"])
            px = close[m] * (1 + rng.normal(0, 0.002))
            ts = t[m] + pd.Timedelta(seconds=int(rng.integers(0, 60)))
            liqs.append((ts, ts, sym, side, px, float(rng.lognormal(9, 0.8))))
        # cascades and their (ESTIMATED) clusters
        for k, (csym, st, n, side, peak, size_factor, _) in enumerate(cascades):
            if csym != sym:
                continue
            window = slice(st, st + n)
            lo, hi = float(low[window].min()), float(high[window].max())
            total = 0.0
            for m in range(st, st + n):
                usd = prof_by_min[m]
                if usd < 1000:
                    continue
                for part in rng.dirichlet(np.ones(4)) * usd:
                    ts = t[m] + pd.Timedelta(seconds=int(rng.integers(0, 60)))
                    px = float(np.clip(rng.uniform(low[m], high[m]), lo, hi))
                    liqs.append((ts, ts, sym, side, px, float(part)))
                    total += part
            est_at = t[max(st - 90, 0)]
            clusters.append({"estimated_at": est_at, "venue": "DEMO", "symbol": sym, "side": side,
                             "price_low": lo, "price_high": hi,
                             "est_notional_usd": total * size_factor if side == "long" else total / size_factor,
                             "cluster_id": f"{sym}-{side}-{k}", "method": "synthetic heatmap estimate",
                             "source": SOURCE})
        # a cluster far from price that never trades
        clusters.append({"estimated_at": t[60], "venue": "DEMO", "symbol": sym, "side": "long",
                         "price_low": s["p0"] * 0.90, "price_high": s["p0"] * 0.91,
                         "est_notional_usd": s["depth"] * 4, "cluster_id": f"{sym}-long-far",
                         "method": "synthetic heatmap estimate", "source": SOURCE})
    # a cluster with an unknown size -> burn UNAVAILABLE
    clusters.append({"estimated_at": t[30], "venue": "DEMO", "symbol": "BTC-PERP", "side": "short",
                     "price_low": 60600.0, "price_high": 60900.0, "est_notional_usd": np.nan,
                     "cluster_id": "BTC-PERP-short-unknown-size", "method": "synthetic heatmap estimate",
                     "source": SOURCE})

    liq = pd.DataFrame(liqs, columns=["timestamp", "received_at", "symbol", "side", "price", "notional_usd"])
    liq.insert(1, "venue", "DEMO")
    liq["qty"] = liq["notional_usd"] / liq["price"]
    liq["quote_currency"] = "USD"
    liq["source"] = SOURCE

    candles_df = pd.concat(candles, ignore_index=True)
    depth_df = pd.concat(depth, ignore_index=True)

    # Deliberate data-quality problems, so the checks have something to catch:
    gap = (candles_df["symbol"] == "ETH-PERP") & candles_df["timestamp"].between(t[300], t[307])
    candles_df = candles_df[~gap]                                          # 8 missing ETH bars -> STOPPED
    zero = (depth_df["symbol"] == "BTC-PERP") & depth_df["timestamp"].between(t[100], t[104])
    depth_df.loc[zero, "bid_depth_usd"] = 0.0                              # zero depth -> pull UNAVAILABLE
    hole = (depth_df["symbol"] == "SOL-PERP") & depth_df["timestamp"].between(t[600], t[615])
    depth_df.loc[hole, ["bid_depth_usd", "ask_depth_usd"]] = np.nan        # missing depth, not zero
    liq = pd.concat([liq, liq.iloc[[5]]], ignore_index=True)               # one duplicate print
    late_idx = liq.index[(liq["symbol"] == "SOL-PERP") & (liq["side"] == "long")][10]
    liq.loc[late_idx, "received_at"] = liq.loc[late_idx, "timestamp"] + pd.Timedelta(minutes=3)  # late print

    return {"candles": candles_df, "depth": depth_df, "liquidations": liq.sort_values("timestamp"),
            "clusters": pd.DataFrame(clusters)}


def demo_market_data(seed: int = 7) -> MarketData:
    return load_frames(generate(seed), DEMO_LABEL)


# ---------------------------------------------------------------------------
# The source post's SOL example. ILLUSTRATIVE figures quoted from a creator's
# post, not verified price feeds. Not a backtest.
SOL_ILLUSTRATIVE_CLUSTER_USD = 41.7e6
SOL_ILLUSTRATIVE_CHECKPOINTS = [(0.31, 0.99), (0.84, 0.33), (0.88, 0.25)]
SOL_ILLUSTRATIVE_PRICE = 140.0  # placeholder reference price for sizing only


def sol_illustrative(cfg: LabConfig | None = None) -> pd.DataFrame:
    cfg = cfg or LabConfig(gate=GateConfig(thresholds_enabled=True))
    risk = RiskEngine(cfg.risk, cfg.costs)
    eq = cfg.risk.starting_equity
    rows = []
    for burn, rate in SOL_ILLUSTRATIVE_CHECKPOINTS:
        g = evaluate_gate(burn, rate, cfg.gate)
        verdict, veto, qty, loss = g.status.value, "", None, None
        if g.status.value == "ELIGIBLE":
            tier = tier_for_burn(burn, cfg.gate.min_burn)
            plan = risk.build_plan("long", SOL_ILLUSTRATIVE_PRICE, eq, tier)
            dec = risk.check(plan, RiskState(eq, eq))
            if dec.approved:
                verdict = "ELIGIBLE for paper consideration (risk checks pass)"
                qty, loss = plan.qty, dec.est_max_loss
            else:
                verdict, veto = "RISK VETO", "; ".join(dec.reasons)
        rows.append({"cluster_usd": SOL_ILLUSTRATIVE_CLUSTER_USD,
                     "observed_usd (= burn x cluster)": burn * SOL_ILLUSTRATIVE_CLUSTER_USD,
                     "burn": burn, "rate_ratio": rate, "gate": g.status.value, "verdict": verdict,
                     "reasons": g.reason_text, "risk_veto": veto, "paper_qty": qty, "modeled_max_loss_usd": loss})
    return pd.DataFrame(rows)


def main() -> None:
    ap = argparse.ArgumentParser(description="Write SYNTHETIC demo CSVs")
    ap.add_argument("--out", default="data/demo")
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    for name, df in generate(a.seed).items():
        df.to_csv(out / f"{name}.csv", index=False)
    (out / "README.txt").write_text(
        "SYNTHETIC DEMO DATA: generated by lab/demo.py (seed %d). Not market data.\n"
        "It deliberately contains data problems: missing ETH bars, zero BTC depth, missing SOL depth,\n"
        "a duplicate liquidation print, a late print, and a cluster with an unknown size.\n" % a.seed)
    print(f"wrote synthetic demo CSVs to {out}")


if __name__ == "__main__":
    main()
