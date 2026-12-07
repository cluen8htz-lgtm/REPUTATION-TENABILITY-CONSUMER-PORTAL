"""Confidence gate. Turns measurements into a status with explicit reasons.

  STOPPED   price data missing/stale or a system error: nothing is evaluated
  UNCLEAR   a required measurement is unavailable or data quality is poor
  WAIT      measurements exist but the (optional) thresholds are not met, or are switched off
  ELIGIBLE  thresholds met: eligible for PAPER consideration, still subject to risk checks
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum

from .config import GateConfig


class Status(str, Enum):
    ELIGIBLE = "ELIGIBLE"
    WAIT = "WAIT"
    UNCLEAR = "UNCLEAR"
    STOPPED = "STOPPED"


@dataclass
class GateResult:
    status: Status
    reasons: list[str] = field(default_factory=list)

    @property
    def reason_text(self) -> str:
        return "; ".join(self.reasons)


def evaluate_gate(burn: float | None, rate: float | None, cfg: GateConfig,
                  stop_reasons: list[str] | None = None,
                  quality_reasons: list[str] | None = None) -> GateResult:
    if stop_reasons:
        return GateResult(Status.STOPPED, list(stop_reasons))
    unclear = list(quality_reasons or [])
    if burn is None:
        unclear.append("burn UNAVAILABLE (no reliable cluster size or no liquidation coverage)")
    if rate is None:
        unclear.append("rate ratio UNAVAILABLE (no liquidation flow in lookback window)")
    if unclear:
        return GateResult(Status.UNCLEAR, unclear)
    if not cfg.thresholds_enabled:
        return GateResult(Status.WAIT, ["thresholds switched off: research display only"])
    reasons = []
    if burn < cfg.min_burn:
        reasons.append(f"burn {burn:.2f} < {cfg.min_burn:.2f}")
    if rate > cfg.max_rate_ratio:
        reasons.append(f"rate ratio {rate:.2f} > {cfg.max_rate_ratio:.2f} (cascade not decelerated enough)")
    if reasons:
        return GateResult(Status.WAIT, reasons)
    return GateResult(Status.ELIGIBLE, [f"burn {burn:.2f} >= {cfg.min_burn:.2f} and rate ratio {rate:.2f} "
                                        f"<= {cfg.max_rate_ratio:.2f}: eligible for paper consideration only"])
