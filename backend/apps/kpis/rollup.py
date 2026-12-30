"""
Figures of a KPI for any period length.

A figure is recorded once per ``interval``. A longer period adds its figures up by the rule of the KPI: their average, their total
or the latest one. The target follows the same rule over the *same* periods, so an unfinished year is compared with the target up
to that point and not with that of the whole year. A period shorter than the interval has no figure.

*Attainment* is the percentage of the target that was reached, so that KPIs with different units can be compared: 100 is on
target and more is better, also where a lower figure is better (8 days against a target of 10 is 120).
"""

from __future__ import annotations

from .models import Kpi, KpiFigure
from .periods import MONTHS, Period

GOOD, NEAR, OFF = "good", "near", "off"


def attainment(direction: str, actual: float | None, target: float | None) -> float | None:
    if actual is None or target is None or target == 0:
        return None
    gap = (actual - target) / abs(target)
    return round(max(0.0, 100 * (1 + (gap if direction == Kpi.Direction.HIGHER else -gap))), 1)


def status(kpi: Kpi, actual: float | None, target: float | None) -> str:
    if actual is None or target is None:
        return ""
    reached = actual >= target if kpi.direction == Kpi.Direction.HIGHER else actual <= target
    if reached:
        return GOOD
    share = attainment(kpi.direction, actual, target)
    return NEAR if share is not None and share >= 100 - kpi.tolerance else OFF


def _join(rule: str, values: list[float]) -> float | None:
    if not values:
        return None
    if rule == Kpi.Rollup.TOTAL:
        return sum(values)
    return values[-1] if rule == Kpi.Rollup.LAST else sum(values) / len(values)


def cell(kpi: Kpi, figures: dict[tuple[int, int], KpiFigure], period: Period) -> dict | None:
    """None: the period is shorter than what is recorded."""
    if MONTHS[kpi.interval] > MONTHS[period.by]:
        return None
    parts = period.parts(kpi.interval)
    rows = [figures.get((p.year, p.number)) for p in parts]
    have = [f for f in rows if f is not None and f.actual is not None]
    actual = _join(kpi.rollup, [float(f.actual) for f in have])
    default = kpi.target
    wanted = [f.target if f is not None and f.target is not None else default for f in (have or rows)]
    target = None if any(t is None for t in wanted) else _join(kpi.rollup, [float(t) for t in wanted])
    return {
        "period": period.key,
        "actual": None if actual is None else round(actual, 4),
        "target": None if target is None else round(target, 4),
        "attainment": attainment(kpi.direction, actual, target),
        "status": status(kpi, actual, target),
        "have": len(have),
        "of": len(parts),
        "sample": any(f.is_sample for f in have),
    }


def row(kpi: Kpi, figures, wanted: list[Period]) -> list[dict | None]:
    by_period = {(f.year, f.number): f for f in figures}
    return [cell(kpi, by_period, p) for p in wanted]
