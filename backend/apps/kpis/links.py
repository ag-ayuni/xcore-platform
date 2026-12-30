"""
The KPIs on the process profiles are part of the library.

A KPI of a process exists once for the user and twice in the database: as ``ProcessMeasure`` (profile, SOP, Excel register) and as
``Kpi`` (definition for the figures). Whatever is changed on the profile arrives here through the signals below, and a change in the
library is written to the profile by ``write_back``. When a KPI leaves a profile its figures are kept; it is found again under its
name when it comes back (the Excel register replaces the KPIs of a process as a whole).
"""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

from django.db.models import Max, Q
from django.db.models.functions import Length
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils import timezone

from apps.processes.models import ProcessMeasure

from .models import Kpi, plain

TARGET = re.compile(r"^\s*(<=|>=|≤|≥|<|>|=)?\s*(-?\d[\d,]*(?:\.\d+)?)\s*(.*)$", re.S)
INTERVAL = {"quarterly": Kpi.Interval.QUARTER, "semi-annual": Kpi.Interval.HALF, "annually": Kpi.Interval.YEAR, "annual": Kpi.Interval.YEAR}
FREQUENCY = {Kpi.Interval.MONTH: "Monthly", Kpi.Interval.QUARTER: "Quarterly", Kpi.Interval.YEAR: "Annually"}


def read_target(text: str) -> tuple[str | None, Decimal | None, str]:
    """“≤ 5 working days” → (lower, 5, “working days”). Nothing is read from a text without a leading number."""
    m = TARGET.match(text or "")
    if not m:
        return None, None, ""
    try:
        value = Decimal(m[2].replace(",", ""))
    except InvalidOperation:  # pragma: no cover - the pattern only lets numbers through
        return None, None, ""
    if abs(value) >= Decimal(10) ** 16:
        return None, None, ""
    sign = m[1] or ""
    direction = Kpi.Direction.LOWER if sign in ("<", "<=", "≤") else Kpi.Direction.HIGHER if sign in (">", ">=", "≥") else None
    return direction, round(value, 4), m[3].strip()


def target_text(kpi: Kpi) -> str:
    if kpi.target is None:
        return ""
    sign = "≤" if kpi.direction == Kpi.Direction.LOWER else "≥"
    return f"{sign} {plain(kpi.target)}{'' if kpi.unit in ('', '%') else ' '}{kpi.unit}".strip()


def next_code() -> str:
    used = Kpi.objects.filter(code__regex=r"^KPI-[0-9]+$").annotate(n=Length("code"))
    longest = used.aggregate(m=Max("n"))["m"]
    last = used.filter(n=longest).aggregate(m=Max("code"))["m"] if longest else "KPI-0"
    return f"KPI-{int(last[4:]) + 1:03d}"


def orphans() -> Q:
    """KPIs that left the profile of their process."""
    return Q(node__level=3, measure__isnull=True)


def _facts(measure: ProcessMeasure) -> dict:
    direction, value, rest = read_target(measure.target)
    out = {"name": measure.name, "data_source": measure.data_source, "unit": measure.unit or rest[:40]}
    if value is not None:
        out["target"] = value
    if direction:
        out["direction"] = direction
    return out


def link(measure: ProcessMeasure) -> Kpi | None:
    """The library entry of a KPI on a process profile; made when it is not there yet."""
    kpi = Kpi.objects.filter(measure=measure).first()
    if measure.kind != ProcessMeasure.Kind.KPI:
        if kpi:
            Kpi.objects.filter(pk=kpi.pk).update(measure=None, updated_at=timezone.now())
        return None
    kpi = kpi or Kpi.objects.filter(orphans(), node=measure.process, name__iexact=measure.name).order_by("pk").first()
    facts = _facts(measure)
    if kpi is None:
        return Kpi.objects.create(
            code=next_code(),
            node=measure.process,
            measure=measure,
            interval=INTERVAL.get(measure.frequency.strip().lower(), Kpi.Interval.MONTH),
            created_by=measure.created_by,
            updated_by=measure.updated_by,
            **facts,
        )
    facts["measure"] = measure
    if any(getattr(kpi, f) != v for f, v in facts.items()):
        Kpi.objects.filter(pk=kpi.pk).update(**facts, updated_at=timezone.now())
        for f, v in facts.items():
            setattr(kpi, f, v)
    return kpi


@receiver(post_save, sender=ProcessMeasure, dispatch_uid="kpi_of_measure")
def _measure_saved(sender, instance, raw=False, **_kwargs):
    if not raw:  # a restore brings its own library
        link(instance)


def write_back(kpi: Kpi, before: Kpi, user=None) -> None:
    """A change in the library reaches the process profile."""
    m = kpi.measure
    if m is None:
        return
    m.name, m.unit, m.data_source = kpi.name, kpi.unit, kpi.data_source
    if kpi.target is not None and (before.direction, before.target, before.unit) != (kpi.direction, kpi.target, kpi.unit):
        m.target = target_text(kpi)
    m.updated_by = user
    m.save()
