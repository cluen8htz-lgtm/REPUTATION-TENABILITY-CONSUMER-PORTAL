# LIQUIDATION LAB — paper trading only

A local research dashboard that studies liquidation clusters and how liquidation
cascades speed up and slow down on crypto perpetual markets.

**PAPER TRADING — SIMULATED RESULTS.** The app contains no exchange order endpoints,
no API keys, no wallet signing, no leverage and no withdrawals. It starts with $250 of
*virtual* equity. Nothing here shows that a trading edge exists. Not financial advice.

## Install and run

```bash
cd liquidation-lab
python3 -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
streamlit run app.py                                     # opens http://localhost:8501
python -m pytest -q                                      # 49 tests
```

Python 3.11+ is required. The app opens on **synthetic demo data**. Choose *Upload CSVs*
in the sidebar to use your own data.

## What's on screen

| Tab | Shows |
|---|---|
| LIQUIDATION MAP | Candles, **observed** liquidation prints (dots), **estimated** cluster bands (dashed), current price, paper entries and exits. Up to 8 instruments. |
| CLUSTER BOARD | Every known cluster ranked by *cluster pull*, with distance, depth, burn, rate ratio and gate status. |
| CASCADE METER | Burn and rate-ratio gauges with threshold marks, their history, and liquidation $ per minute against the peak. |
| DEPTH | Bid and ask depth. Gaps are missing data, not zero. |
| DECISION TRACE | Every candidate: skipped (WAIT), UNCLEAR, STOPPED, risk-vetoed and paper-traded, with reasons. Downloadable. |
| PAPER POSITIONS | Open and closed simulated trades. |
| VIRTUAL EQUITY | The equity curve, the daily loss-limit line, win/loss, fees and drawdown. |
| DATA QUALITY | Validation findings, data source, and the runs stored in the SQLite audit log. |
| SOL ILLUSTRATIVE | The source post's three checkpoints. These are quoted figures, not a backtest. |
| METHOD & LIMITS | Formulas, their weaknesses, and the simulation's limits. |

The **replay cursor** in the sidebar sets "now": every tab shows only what was known at
that time. The **KILL** button blocks all new virtual orders from the cursor onward and
flattens any open position at the next open.

## The measures

- **Cluster pull** = cluster $M ÷ (distance % × depth $M). Distance is floored at 0.05%.
  This is a ranking heuristic taken from the source post, not a probability.
- **Burn** = observed liquidated $ inside the band since the estimate ÷ estimated cluster $.
- **Rate ratio** = liquidated $ in the latest minute ÷ the largest minute in the lookback window.

A measure whose inputs are missing, or would divide by zero, shows **UNAVAILABLE** and the
gate returns **UNCLEAR**. A missing measure is never treated as zero.

**Gate.** The source post's thresholds (burn ≥ 0.80 and rate ratio ≤ 0.25) are optional
settings that can be switched off. Statuses are `ELIGIBLE` (paper consideration only),
`WAIT`, `UNCLEAR` and `STOPPED` (stale or missing price data, or a system error).

## Risk rules (deterministic; caps hard-coded in `lab/config.py`)

- Modeled loss is at most **1%** of virtual equity per position, including fees, spread and stop slippage.
- **3%** daily virtual loss limit from the day's starting equity. When it's hit, the open position is flattened and new orders are halted until the next UTC day.
- **No leverage**: notional never exceeds equity. **One** open position at a time.
- The risk engine recomputes the worst-case loss itself, then re-checks the order at fill time.
- Tier labels 0.5 / 1.0 / 1.5 use ⅓, ⅔ or all of the 1% cap. They never raise risk.
- A price gap can fill a stop beyond the stop price, so a realized loss can exceed the modeled 1%. The simulation shows this rather than hiding it.

## Fill model and timing (no look-ahead)

Decisions are made at each bar's **close**. They use only bars already closed, depth
snapshots already taken, and liquidation prints already **received**: a late print counts
from the time it arrived. Orders fill at the **next bar's open**, with half the spread
plus slippage applied against you. Stops, targets and gaps are handled bar by bar. When a
bar touches both the stop and the target, the stop is assumed to fill first.

## Your own data (CSV)

Put files named as below in the upload widgets, and give the data source a name. That
name is printed on every screen. Timestamps should be ISO-8601 in UTC. Prices are in
USD/USDT/USDC; rows in any other `quote_currency` are dropped.

| File | Required columns | Optional |
|---|---|---|
| `candles.csv` (required) | `timestamp, venue, symbol, open, high, low, close` | `volume, quote_currency, source` |
| `depth.csv` | `timestamp, venue, symbol, bid_depth_usd, ask_depth_usd` | `band_pct, quote_currency, source` |
| `liquidations.csv` | `timestamp, venue, symbol, side (long/short), price` + `notional_usd` or `qty` | `received_at, quote_currency, source` |
| `clusters.csv` (**estimates**) | `estimated_at, venue, symbol, side, price_low, price_high, est_notional_usd` | `cluster_id, method, quote_currency, source` |

`side` means whose positions are liquidated: `long` clusters sit below the price, `short`
clusters sit above it. An instrument with no liquidation prints at all counts as *no
coverage* (UNAVAILABLE), not as zero activity. Use data you are licensed to use, and
hold back separate periods for out-of-sample checks.

## Demo data

`data/demo/` holds **synthetic** CSVs: `python -m lab.demo --out data/demo`, seed 7. They
include deliberate data faults so every check has something to catch: 8 missing ETH bars,
zero BTC bid depth, a stretch of missing SOL depth, a duplicate print, a late print, and a
cluster of unknown size.

## Layout

```
app.py            Streamlit dashboard
lab/config.py     settings + hard safety caps
lab/data.py       CSV validation
lab/metrics.py    pull / burn / rate ratio
lab/gate.py       ELIGIBLE / WAIT / UNCLEAR / STOPPED
lab/risk.py       sizing and independent risk checks
lab/broker.py     simulated fills (no network code)
lab/engine.py     bar-by-bar replay
lab/trace.py      SQLite audit log (data/audit.sqlite)
lab/demo.py       synthetic data + SOL illustrative checkpoints
tests/            49 tests
```

Any later change involving live integrations needs a human decision and a separate review.
