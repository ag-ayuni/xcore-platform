import re
from decimal import Decimal

from django.db import transaction
from rest_framework import serializers

from apps.processes import access
from apps.processes.models import ProcessMeasure, ProcessNode

from . import links, periods
from .models import Kpi, KpiFigure

LEVEL = {None: "enterprise", 1: "function", 2: "sub_function", 3: "process"}
CODE = re.compile(r"^[A-Z0-9][A-Z0-9._-]{1,29}$")


def places(kpi: Kpi) -> dict:
    """The function, sub-function and process a KPI belongs to."""
    out: dict = {"function": None, "sub_function": None, "process": None}
    node = kpi.node if kpi.node_id else None
    while node is not None:
        out[LEVEL[node.level]] = {"code": node.code, "name": node.name}
        node = node.parent if node.parent_id else None
    return out


class PlainNumber(serializers.DecimalField):
    """Numbers go out as numbers, not as “5.0000”."""

    def __init__(self, **kwargs):
        super().__init__(max_digits=20, decimal_places=4, **kwargs)

    def to_representation(self, value):
        return None if value is None else float(value)


class KpiSerializer(serializers.ModelSerializer):
    code = serializers.CharField(max_length=30, required=False, allow_blank=True)
    node = serializers.SlugRelatedField(slug_field="code", queryset=ProcessNode.objects.all(), allow_null=True, required=False)
    target = PlainNumber(allow_null=True, required=False)
    level = serializers.SerializerMethodField()
    function = serializers.SerializerMethodField()
    sub_function = serializers.SerializerMethodField()
    process = serializers.SerializerMethodField()
    target_text = serializers.SerializerMethodField()
    figures = serializers.SerializerMethodField(help_text="Number of recorded periods")
    off_profile = serializers.SerializerMethodField(help_text="A process KPI that is no longer on the profile of its process")
    can_edit = serializers.SerializerMethodField()

    class Meta:
        model = Kpi
        fields = [
            "id",
            "code",
            "name",
            "description",
            "formula",
            "node",
            "level",
            "function",
            "sub_function",
            "process",
            "unit",
            "direction",
            "interval",
            "rollup",
            "target",
            "target_text",
            "tolerance",
            "owner",
            "data_source",
            "is_active",
            "is_sample",
            "figures",
            "off_profile",
            "can_edit",
            "updated_at",
        ]
        read_only_fields = ["id", "is_sample", "updated_at"]

    def _place(self, obj, key):
        if getattr(obj, "_places", None) is None:
            obj._places = places(obj)
        return obj._places[key]

    def get_level(self, obj) -> str:
        return LEVEL[obj.node.level if obj.node_id else None]

    def get_function(self, obj) -> dict | None:
        return self._place(obj, "function")

    def get_sub_function(self, obj) -> dict | None:
        return self._place(obj, "sub_function")

    def get_process(self, obj) -> dict | None:
        return self._place(obj, "process")

    def get_target_text(self, obj) -> str:
        # a target that is not a number stays as it was written on the profile
        return links.target_text(obj) or (obj.measure.target if obj.measure_id else "")

    def get_figures(self, obj) -> int:
        n = getattr(obj, "figure_count", None)
        return obj.figures.count() if n is None else n

    def get_off_profile(self, obj) -> bool:
        return bool(obj.node_id and obj.node.level == 3 and not obj.measure_id)

    def get_can_edit(self, obj) -> bool:
        request = self.context.get("request")
        return bool(request) and access.can_write_node(request.user, obj.node if obj.node_id else None)

    def validate_code(self, value):
        value = value.strip().upper()
        if not value:
            return self.instance.code if self.instance else ""
        if not CODE.match(value):
            raise serializers.ValidationError("Use 2–30 letters, digits, dots, dashes or underscores.")
        if Kpi.objects.filter(code=value).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError("Another KPI has this code.")
        return value

    def validate_name(self, value):
        return " ".join(value.split())

    def validate(self, attrs):
        old = self.instance
        node = attrs.get("node", old.node if old else None)
        errors = {}
        if old and "node" in attrs and attrs["node"] != old.node and LEVEL[3] in (self.get_level(old), LEVEL[node.level if node else None]):
            errors["node"] = "A KPI of a process stays with its process. Add a new KPI instead."
        if (
            old
            and "interval" in attrs
            and attrs["interval"] != old.interval
            and old.figures.filter(is_sample=False).exclude(actual=None, target=None).exists()
        ):
            errors["interval"] = "Figures are recorded already. Delete them before changing how often they are recorded."
        target = attrs.get("target", old.target if old else None)
        written = bool(old and old.target is None and old.measure_id and old.measure.target)  # a target in words
        if node is not None and node.level == 3 and target is None and not written:
            errors["target"] = "A KPI of a process needs a target value."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs

    @transaction.atomic
    def create(self, validated):
        node = validated.get("node")
        validated["code"] = validated.get("code") or links.next_code()
        if node is None or node.level != 3:
            return super().create(validated)
        # it stands on the profile of the process as well: made there, then completed here
        draft = Kpi(**validated)
        measure = ProcessMeasure.objects.create(
            process=node,
            kind=ProcessMeasure.Kind.KPI,
            name=draft.name,
            unit=draft.unit,
            target=links.target_text(draft),
            data_source=draft.data_source,
            frequency=links.FREQUENCY.get(draft.interval, ""),
            order=node.measures.count(),
            created_by=validated.get("created_by"),
            updated_by=validated.get("updated_by"),
        )
        kpi = Kpi.objects.get(measure=measure)
        for f, v in validated.items():
            setattr(kpi, f, v)
        kpi.save()
        return kpi

    @transaction.atomic
    def update(self, instance, validated):
        before = Kpi.objects.get(pk=instance.pk)
        if "interval" in validated and validated["interval"] != before.interval:
            instance.figures.all().delete()  # only sample figures or empty rows can be left here
        validated["is_sample"] = False  # a sample KPI that somebody works on is theirs
        kpi = super().update(instance, validated)
        kpi._places = None
        if {"name", "unit", "data_source", "direction", "target"} & set(validated):
            links.write_back(kpi, before, validated.get("updated_by"))
        return kpi


class FigureSerializer(serializers.ModelSerializer):
    period = serializers.SerializerMethodField()
    label = serializers.SerializerMethodField()
    actual = PlainNumber(allow_null=True)
    target = PlainNumber(allow_null=True)
    updated_by = serializers.CharField(source="updated_by.display_name", default="", read_only=True)

    class Meta:
        model = KpiFigure
        fields = ["period", "label", "actual", "target", "note", "is_sample", "updated_at", "updated_by"]

    def _period(self, obj) -> periods.Period:
        return periods.Period(self.context["kpi"].interval, obj.year, obj.number)

    def get_period(self, obj) -> str:
        return self._period(obj).key

    def get_label(self, obj) -> str:
        return self._period(obj).label


class FigureInput(serializers.Serializer):
    """One period. Without target and actual (and note) the period is cleared."""

    period = serializers.CharField(max_length=20)
    actual = PlainNumber(allow_null=True, required=False)
    target = PlainNumber(allow_null=True, required=False)
    note = serializers.CharField(max_length=300, allow_blank=True, required=False)

    def validate_period(self, value) -> periods.Period:
        kpi = self.context["kpi"]
        p = periods.parse(value)
        if p is None:
            raise serializers.ValidationError(f"“{value}” is not a period. Write for example 2026-Q1.")
        if p.by != kpi.interval:
            raise serializers.ValidationError(
                f"{kpi.code} is recorded {kpi.get_interval_display().lower()}; “{value}” is not such a period."
            )
        return p


def save_figures(kpi: Kpi, rows: list[dict], user) -> tuple[int, int]:
    """Write validated rows. Fields that are not in a row stay as they are. Returns (saved, cleared)."""
    have = {(f.year, f.number): f for f in kpi.figures.all()}
    saved = cleared = 0
    for r in rows:
        p: periods.Period = r["period"]
        fig = have.get((p.year, p.number))
        new = fig is None
        if fig is None:
            fig = KpiFigure(kpi=kpi, year=p.year, number=p.number, created_by=user)
        before = (fig.actual, fig.target, fig.note)
        for f in ("actual", "target", "note"):
            if f in r:
                setattr(fig, f, r[f])
        if fig.actual is None and fig.target is None and not fig.note:
            if not new:
                fig.delete()
                del have[(p.year, p.number)]
                cleared += 1
            continue
        if fig.actual is not None and fig.target is None and new and "target" not in r:
            fig.target = kpi.target  # kept with the figure: a new target later does not rewrite the past
        if not new and same(before, (fig.actual, fig.target, fig.note)):
            continue
        fig.is_sample = False
        fig.updated_by = user
        fig.save()
        have[(p.year, p.number)] = fig
        saved += 1
    return saved, cleared


def same(a: tuple, b: tuple) -> bool:
    def number(v):
        return Decimal(v) if isinstance(v, int | float | Decimal) else v

    return tuple(map(number, a)) == tuple(map(number, b))
