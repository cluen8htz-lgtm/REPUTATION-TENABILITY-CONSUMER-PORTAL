"""Paper broker: simulated fills only. There is no network code in this module.

Fill model (per 1x position, no leverage):
  * entries fill at the next bar's OPEN plus half-spread + slippage (adverse)
  * a stop fills at the stop price with stop slippage, or at the bar OPEN if price
    gapped through the stop (the fill is then worse than intended)
  * a target fills at the target price, or at the OPEN if price gapped beyond it
  * if a bar touches both stop and target, the stop is assumed to fill first
  * time exits fill at the bar CLOSE
  * taker fees are charged on every fill
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

import pandas as pd

from .config import CostConfig
from .risk import OrderPlan, fill_price


@dataclass
class Position:
    trade_id: int
    instrument: str
    cluster_id: str
    direction: str
    qty: float
    tier: float
    decision_time: pd.Timestamp
    entry_time: pd.Timestamp
    entry_price: float
    entry_fee: float
    stop: float
    target: float
    est_max_loss: float
    hold_until: pd.Timestamp

    @property
    def sign(self) -> int:
        return 1 if self.direction == "long" else -1

    def unrealized(self, mark: float) -> float:
        return self.sign * self.qty * (mark - self.entry_price)


@dataclass
class ClosedTrade:
    trade_id: int
    instrument: str
    cluster_id: str
    direction: str
    qty: float
    tier: float
    decision_time: pd.Timestamp
    entry_time: pd.Timestamp
    entry_price: float
    stop: float
    target: float
    est_max_loss: float
    exit_time: pd.Timestamp
    exit_price: float
    exit_reason: str
    fees: float
    pnl: float  # net of fees

    @property
    def r_multiple(self) -> float:
        return self.pnl / self.est_max_loss if self.est_max_loss else float("nan")


class PaperBroker:
    def __init__(self, costs: CostConfig, starting_equity: float):
        self.costs = costs
        self.cash = starting_equity  # realized virtual equity
        self.positions: dict[str, Position] = {}
        self.closed: list[ClosedTrade] = []
        self._next_id = 1

    def open(self, plan: OrderPlan, instrument: str, cluster_id: str, decision_time: pd.Timestamp,
             bar_time: pd.Timestamp, bar_open: float, est_max_loss: float, max_hold_min: int) -> Position:
        long = plan.direction == "long"
        price = fill_price(bar_open, buying=long, costs=self.costs)
        fee = self.costs.fee_rate * plan.qty * price
        self.cash -= fee
        pos = Position(self._next_id, instrument, cluster_id, plan.direction, plan.qty, plan.tier,
                       decision_time, bar_time, price, fee, plan.stop, plan.target, est_max_loss,
                       bar_time + pd.Timedelta(minutes=max_hold_min))
        self._next_id += 1
        self.positions[instrument] = pos
        return pos

    def close(self, instrument: str, time: pd.Timestamp, ref_price: float, reason: str,
              stop_like: bool = False) -> ClosedTrade:
        pos = self.positions.pop(instrument)
        long = pos.direction == "long"
        price = fill_price(ref_price, buying=not long, costs=self.costs, stop=stop_like)
        fee = self.costs.fee_rate * pos.qty * price
        gross = pos.unrealized(price)
        self.cash += gross - fee
        trade = ClosedTrade(pos.trade_id, pos.instrument, pos.cluster_id, pos.direction, pos.qty, pos.tier,
                            pos.decision_time, pos.entry_time, pos.entry_price, pos.stop, pos.target,
                            pos.est_max_loss, time, price, reason, pos.entry_fee + fee,
                            gross - pos.entry_fee - fee)
        self.closed.append(trade)
        return trade

    def process_bar(self, instrument: str, time: pd.Timestamp, bar_end: pd.Timestamp,
                    o: float, h: float, low: float, c: float) -> ClosedTrade | None:
        pos = self.positions.get(instrument)
        if pos is None:
            return None
        if pos.direction == "long":
            if o <= pos.stop:
                return self.close(instrument, time, o, "STOP (gap through stop)", stop_like=True)
            if low <= pos.stop:
                return self.close(instrument, time, pos.stop, "STOP", stop_like=True)
            if o >= pos.target:
                return self.close(instrument, time, o, "TARGET (gap)")
            if h >= pos.target:
                return self.close(instrument, time, pos.target, "TARGET")
        else:
            if o >= pos.stop:
                return self.close(instrument, time, o, "STOP (gap through stop)", stop_like=True)
            if h >= pos.stop:
                return self.close(instrument, time, pos.stop, "STOP", stop_like=True)
            if o <= pos.target:
                return self.close(instrument, time, o, "TARGET (gap)")
            if low <= pos.target:
                return self.close(instrument, time, pos.target, "TARGET")
        if bar_end >= pos.hold_until:
            return self.close(instrument, time, c, "TIME")
        return None

    def equity(self, marks: dict[str, float]) -> float:
        return self.cash + sum(p.unrealized(marks.get(i, p.entry_price)) for i, p in self.positions.items())

    def trades_frame(self) -> pd.DataFrame:
        if not self.closed:
            return pd.DataFrame(columns=list(ClosedTrade.__dataclass_fields__) + ["r_multiple"])
        df = pd.DataFrame([asdict(t) for t in self.closed])
        df["r_multiple"] = [t.r_multiple for t in self.closed]
        return df
