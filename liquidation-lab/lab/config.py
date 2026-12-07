"""Configuration with hard safety ceilings.

The ceilings below are constants, not settings: a config that tries to exceed
them is rejected with ValueError. Nothing (UI, file, language model) can raise
them at runtime.
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field

HARD_MAX_RISK_PER_TRADE_PCT = 1.0  # max modeled loss per position, % of virtual equity
HARD_MAX_DAILY_LOSS_PCT = 3.0  # daily virtual loss limit, % of the day's starting equity
HARD_MAX_OPEN_POSITIONS = 1
LEVERAGE = 1.0  # fixed: notional may never exceed virtual equity

TIER_LABELS = (0.5, 1.0, 1.5)  # demonstration labels only; see risk.tier_risk_fraction


@dataclass(frozen=True)
class GateConfig:
    # The source post's thresholds. OPTIONAL paper-research settings, not validated research.
    thresholds_enabled: bool = True
    min_burn: float = 0.80
    max_rate_ratio: float = 0.25
    rate_lookback_min: int = 60  # window used to find the "local peak" minute
    max_price_staleness_min: int = 3
    max_depth_staleness_min: int = 5
    cluster_max_age_min: int = 24 * 60
    retire_burn: float = 1.5  # cluster considered fully consumed above this burn
    min_distance_pct: float = 0.05  # floor on distance in the pull formula (avoids /0)
    band_tolerance_pct: float = 0.0  # widen a cluster band when matching prints

    def __post_init__(self) -> None:
        if self.min_burn <= 0:
            raise ValueError("min_burn must be > 0")
        if not 0 < self.max_rate_ratio <= 1:
            raise ValueError("max_rate_ratio must be in (0, 1]")
        if self.rate_lookback_min < 2:
            raise ValueError("rate_lookback_min must be >= 2")
        if self.min_distance_pct <= 0:
            raise ValueError("min_distance_pct must be > 0")


@dataclass(frozen=True)
class RiskConfig:
    starting_equity: float = 250.0
    max_risk_per_trade_pct: float = 1.0
    daily_loss_limit_pct: float = 3.0
    max_open_positions: int = 1
    stop_pct: float = 1.5  # stop distance from the reference price, %
    target_r: float = 1.5  # take-profit at this multiple of the stop distance
    max_hold_min: int = 120

    def __post_init__(self) -> None:
        if self.starting_equity <= 0:
            raise ValueError("starting_equity must be > 0")
        if not 0 < self.max_risk_per_trade_pct <= HARD_MAX_RISK_PER_TRADE_PCT:
            raise ValueError(f"max_risk_per_trade_pct must be in (0, {HARD_MAX_RISK_PER_TRADE_PCT}]")
        if not 0 < self.daily_loss_limit_pct <= HARD_MAX_DAILY_LOSS_PCT:
            raise ValueError(f"daily_loss_limit_pct must be in (0, {HARD_MAX_DAILY_LOSS_PCT}]")
        if not 1 <= self.max_open_positions <= HARD_MAX_OPEN_POSITIONS:
            raise ValueError(f"max_open_positions must be between 1 and {HARD_MAX_OPEN_POSITIONS}")
        if not 0 < self.stop_pct < 50:
            raise ValueError("stop_pct must be in (0, 50)")
        if self.target_r <= 0:
            raise ValueError("target_r must be > 0")
        if self.max_hold_min < 1:
            raise ValueError("max_hold_min must be >= 1")


@dataclass(frozen=True)
class CostConfig:
    fee_bps: float = 5.0  # taker fee per side
    spread_bps: float = 4.0  # full bid/ask spread; half is paid on each fill
    slippage_bps: float = 3.0  # adverse slippage on normal fills
    stop_slippage_mult: float = 3.0  # stops slip worse than normal fills

    def __post_init__(self) -> None:
        for name in ("fee_bps", "spread_bps", "slippage_bps"):
            if getattr(self, name) < 0:
                raise ValueError(f"{name} must be >= 0")
        if self.stop_slippage_mult < 1:
            raise ValueError("stop_slippage_mult must be >= 1")

    @property
    def fee_rate(self) -> float:
        return self.fee_bps / 1e4

    def adverse_rate(self, stop: bool = False) -> float:
        slip = self.slippage_bps * (self.stop_slippage_mult if stop else 1.0)
        return (self.spread_bps / 2 + slip) / 1e4


@dataclass(frozen=True)
class LabConfig:
    gate: GateConfig = field(default_factory=GateConfig)
    risk: RiskConfig = field(default_factory=RiskConfig)
    costs: CostConfig = field(default_factory=CostConfig)

    def to_json(self) -> str:
        return json.dumps(asdict(self), sort_keys=True)
