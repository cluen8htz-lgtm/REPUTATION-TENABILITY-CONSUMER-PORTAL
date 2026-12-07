"""Deterministic, independent risk checks for virtual orders.

These checks are plain arithmetic. They take no advice from the gate, the UI or
any language model, and they recompute the worst-case loss themselves instead of
trusting the number carried on the plan.

Note: the modeled loss assumes the stop fills at the stop price plus stop slippage.
A price gap can fill beyond it; the paper broker simulates that, so realized
losses can exceed the 1% model. That is reported, not hidden.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from .config import LEVERAGE, TIER_LABELS, CostConfig, RiskConfig


def tier_for_burn(burn: float | None, min_burn: float) -> float | None:
    """Demonstration tier label from burn strength (0.5 / 1.0 / 1.5)."""
    if burn is None or burn < min_burn:
        return None
    if burn < min_burn + 0.10:
        return TIER_LABELS[0]
    if burn < min_burn + 0.20:
        return TIER_LABELS[1]
    return TIER_LABELS[2]


def tier_risk_fraction(tier: float) -> float:
    """Share of the per-trade risk cap a tier may use. The top tier (1.5) uses 100%
    of the cap; a tier can never raise risk above the cap."""
    return min(1.0, max(0.0, tier / max(TIER_LABELS)))


def fill_price(ref: float, buying: bool, costs: CostConfig, stop: bool = False) -> float:
    adv = costs.adverse_rate(stop=stop)
    return ref * (1 + adv) if buying else ref * (1 - adv)


@dataclass(frozen=True)
class OrderPlan:
    direction: str  # "long" or "short" (short = 1x, no leverage)
    entry_ref: float
    stop: float
    target: float
    qty: float
    tier: float

    @property
    def notional(self) -> float:
        return self.qty * self.entry_ref


@dataclass
class RiskState:
    equity: float
    day_start_equity: float
    open_positions: int = 0
    pending_orders: int = 0
    killed: bool = False
    day_halted: bool = False


@dataclass
class RiskDecision:
    approved: bool
    reasons: list[str] = field(default_factory=list)
    est_max_loss: float | None = None


class RiskEngine:
    def __init__(self, risk: RiskConfig, costs: CostConfig):
        self.risk = risk
        self.costs = costs

    def estimated_max_loss(self, direction: str, entry_ref: float, stop: float, qty: float) -> float:
        long = direction == "long"
        entry_fill = fill_price(entry_ref, buying=long, costs=self.costs)
        stop_fill = fill_price(stop, buying=not long, costs=self.costs, stop=True)
        move = (entry_fill - stop_fill) if long else (stop_fill - entry_fill)
        fees = self.costs.fee_rate * qty * (entry_fill + stop_fill)
        return qty * move + fees

    def build_plan(self, direction: str, entry_ref: float, equity: float, tier: float) -> OrderPlan | None:
        if direction not in ("long", "short") or not (math.isfinite(entry_ref) and entry_ref > 0) or equity <= 0:
            return None
        long = direction == "long"
        s = self.risk.stop_pct / 100
        stop = entry_ref * (1 - s) if long else entry_ref * (1 + s)
        dist = abs(entry_ref - stop)
        target = entry_ref + self.risk.target_r * dist if long else entry_ref - self.risk.target_r * dist
        unit_loss = self.estimated_max_loss(direction, entry_ref, stop, 1.0)
        if unit_loss <= 0:
            return None
        budget = equity * self.risk.max_risk_per_trade_pct / 100 * tier_risk_fraction(tier)
        qty = budget / unit_loss
        entry_fill = fill_price(entry_ref, buying=long, costs=self.costs)
        max_qty = equity * LEVERAGE / (entry_fill * (1 + self.costs.fee_rate))  # no leverage
        qty = min(qty, max_qty)
        return OrderPlan(direction, entry_ref, stop, target, qty, tier)

    def check(self, plan: OrderPlan | None, state: RiskState) -> RiskDecision:
        reasons: list[str] = []
        if state.killed:
            reasons.append("KILL switch engaged: no new virtual orders")
        if state.day_halted:
            reasons.append("daily virtual loss limit reached: halted until next UTC day")
        if state.open_positions + state.pending_orders >= self.risk.max_open_positions:
            reasons.append(f"max open positions ({self.risk.max_open_positions}) reached")
        if state.equity <= 0:
            reasons.append("virtual equity is not positive")
        if plan is None or not (math.isfinite(plan.qty) and plan.qty > 0):
            reasons.append("no valid order plan")
            return RiskDecision(False, reasons)

        loss = self.estimated_max_loss(plan.direction, plan.entry_ref, plan.stop, plan.qty)
        long = plan.direction == "long"
        if (long and plan.stop >= plan.entry_ref) or (not long and plan.stop <= plan.entry_ref):
            reasons.append("stop is on the wrong side of entry")
        entry_fill = fill_price(plan.entry_ref, buying=long, costs=self.costs)
        if plan.qty * entry_fill > state.equity * LEVERAGE * (1 + 1e-9):
            reasons.append("notional exceeds virtual equity (leverage is not allowed)")
        cap = state.equity * self.risk.max_risk_per_trade_pct / 100
        if loss > cap * (1 + 1e-9):
            reasons.append(f"estimated loss ${loss:.2f} exceeds {self.risk.max_risk_per_trade_pct}% cap ${cap:.2f}")
        day_limit = state.day_start_equity * self.risk.daily_loss_limit_pct / 100
        day_loss = max(0.0, state.day_start_equity - state.equity)
        if day_loss + loss > day_limit * (1 + 1e-9):
            reasons.append(f"would risk breaching daily loss limit (${day_loss:.2f} lost + ${loss:.2f} > ${day_limit:.2f})")
        return RiskDecision(not reasons, reasons, loss)
