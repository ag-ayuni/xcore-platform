from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.core.models import TimeStampedModel

from . import periods


class Kpi(TimeStampedModel):
    """
    One entry of the Enterprise KPI library: what is measured, for whom, and which way is better.

    ``node`` says what it belongs to: a function, a sub-function, a process, or (empty) the whole company. A KPI of a process is
    the same thing as the KPI on its profile (``measure``); see links.py.
    """

    class Direction(models.TextChoices):
        HIGHER = "higher", "Higher is better"
        LOWER = "lower", "Lower is better"

    class Interval(models.TextChoices):
        MONTH = periods.MONTH, "Monthly"
        QUARTER = periods.QUARTER, "Quarterly"
        HALF = periods.HALF, "Semi-annual"
        YEAR = periods.YEAR, "Annual"

    class Rollup(models.TextChoices):
        AVERAGE = "average", "Average"
        TOTAL = "total", "Total"
        LAST = "last", "Latest"

    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    formula = models.CharField(max_length=500, blank=True, help_text="How it is calculated")
    node = models.ForeignKey(
        "processes.ProcessNode", null=True, blank=True, on_delete=models.CASCADE, related_name="kpis", help_text="Empty: whole company"
    )
    measure = models.OneToOneField(
        "processes.ProcessMeasure", null=True, blank=True, on_delete=models.SET_NULL, related_name="kpi", editable=False
    )
    unit = models.CharField(max_length=40, blank=True)
    direction = models.CharField(max_length=6, choices=Direction.choices, default=Direction.HIGHER)
    interval = models.CharField(
        max_length=7, choices=Interval.choices, default=Interval.QUARTER, help_text="How often a figure is recorded"
    )
    rollup = models.CharField(
        max_length=7, choices=Rollup.choices, default=Rollup.AVERAGE, help_text="How figures add up to a longer period"
    )
    target = models.DecimalField(max_digits=20, decimal_places=4, null=True, blank=True, help_text="For one recorded period")
    tolerance = models.PositiveSmallIntegerField(
        default=10, validators=[MinValueValidator(0), MaxValueValidator(100)], help_text="Percent off target that still counts as near"
    )
    owner = models.CharField(max_length=150, blank=True, help_text="Position title")
    data_source = models.CharField(max_length=200, blank=True)
    is_active = models.BooleanField(default=True)
    is_sample = models.BooleanField(default=False, editable=False)

    class Meta:
        ordering = ["code"]
        verbose_name = "KPI"

    def __str__(self) -> str:
        return f"{self.code} {self.name}"

    def audit_process_code(self) -> str:
        return self.node.code if self.node_id else ""


class KpiFigure(TimeStampedModel):
    """Target and actual of one period; the length of the period is the ``interval`` of the KPI."""

    kpi = models.ForeignKey(Kpi, on_delete=models.CASCADE, related_name="figures")
    year = models.PositiveSmallIntegerField()
    number = models.PositiveSmallIntegerField(default=1, help_text="Month 1–12, quarter 1–4, half-year 1–2 or 1")
    actual = models.DecimalField(max_digits=20, decimal_places=4, null=True, blank=True)
    target = models.DecimalField(max_digits=20, decimal_places=4, null=True, blank=True)
    note = models.CharField(max_length=300, blank=True)
    is_sample = models.BooleanField(default=False)

    class Meta:
        ordering = ["kpi", "year", "number"]
        constraints = [models.UniqueConstraint(fields=["kpi", "year", "number"], name="one_figure_per_period")]

    def __str__(self) -> str:
        return f"{self.kpi.code} {self.year}/{self.number}"


def plain(value: Decimal | None) -> str:
    """5.0000 → “5”, 97.5000 → “97.5”."""
    if value is None:
        return ""
    text = f"{Decimal(value):f}"
    return (text.rstrip("0").rstrip(".") if "." in text else text) or "0"
