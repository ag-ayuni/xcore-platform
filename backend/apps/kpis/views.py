from django.db import transaction
from django.db.models import Count, Exists, Max, Min, OuterRef, Q
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from apps.core import audit
from apps.core.exceptions import DomainError
from apps.processes import access

from . import links, periods, rollup, sample
from .models import Kpi, KpiFigure
from .serializers import FigureInput, FigureSerializer, KpiSerializer, save_figures

MOST_PERIODS = 60
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def visible_kpis(user):
    """
    The KPIs of the functions, sub-functions and processes a user has a role on. The KPIs of the whole company are for people whose
    access covers the whole library.
    """
    qs = Kpi.objects.exclude(links.orphans() & ~Exists(KpiFigure.objects.filter(kpi=OuterRef("pk"))))
    if access.visible_node_ids(user) is None:
        return qs
    covered = set().union(*(access.covered_ids(user, role) or set() for role in access.ALL_ROLES))
    return qs.filter(node_id__in=covered)


def _period(text: str, name: str) -> periods.Period:
    p = periods.parse(text)
    if p is None:
        raise serializers.ValidationError({name: f"“{text}” is not a period. Write for example 2026-Q1."})
    return p


class KpiViewSet(viewsets.ModelViewSet):
    """The Enterprise KPI library."""

    serializer_class = KpiSerializer
    queryset = Kpi.objects.all()
    lookup_field = "code"
    lookup_value_regex = r"[A-Z0-9][A-Z0-9._-]*"
    filterset_fields = ["interval", "direction", "is_active"]
    http_method_names = ["get", "post", "put", "patch", "delete", "head", "options"]

    def get_queryset(self):
        return visible_kpis(self.request.user).select_related("node__parent__parent", "measure").annotate(figure_count=Count("figures"))

    # ------------------------------------------------------------------ change
    def _log(self, kpi: Kpi, what: str, summary: str, changes: dict | None = None):
        audit.record(self.request.user, what, "kpi", kpi.code, summary, process_code=kpi.audit_process_code(), changes=changes)

    def perform_create(self, serializer):
        user = self.request.user
        self._require(serializer.validated_data.get("node"))
        kpi = serializer.save(created_by=user, updated_by=user)
        self._log(kpi, "create", f"Created KPI {kpi}")

    def perform_update(self, serializer):
        self._require(serializer.instance.node)
        if "node" in serializer.validated_data:
            self._require(serializer.validated_data["node"])
        changed = {k: str(v)[:200] for k, v in serializer.validated_data.items() if getattr(serializer.instance, k) != v}
        kpi = serializer.save(updated_by=self.request.user)
        self._log(kpi, "update", f"Updated KPI {kpi}: {', '.join(changed) or 'no change'}", changed)

    @transaction.atomic
    def perform_destroy(self, instance):
        self._require(instance.node)
        text, code, figures = str(instance), instance.audit_process_code(), instance.figures.count()
        key, measure = instance.code, instance.measure
        instance.delete()
        if measure is not None:
            measure.delete()
        audit.record(self.request.user, "delete", "kpi", key, f"Deleted KPI {text} with {figures} figures", process_code=code)

    def _require(self, node):
        if not access.can_write_node(self.request.user, node):
            raise PermissionDenied(
                "KPIs of the whole company are changed by people with the Modeler role on the whole library."
                if node is None
                else f"You need the Modeler role on {node.shown} to change its KPIs."
            )

    # ------------------------------------------------------------------ figures
    @extend_schema(responses=FigureSerializer(many=True), request=FigureInput(many=True))
    @action(detail=True, methods=["get", "put"], pagination_class=None, filterset_fields=[])
    def figures(self, request, code=None):
        """The recorded figures. PUT writes the periods that are sent and leaves the others alone."""
        kpi = self.get_object()
        context = {"kpi": kpi, "request": request}
        if request.method == "PUT":
            self._require(kpi.node)
            ser = FigureInput(data=request.data, many=True, context=context)
            ser.is_valid(raise_exception=True)
            keys = [r["period"] for r in ser.validated_data]
            if len(keys) != len(set(keys)):
                raise DomainError("A period is sent twice.", code="twice")
            with transaction.atomic():
                saved, cleared = save_figures(kpi, ser.validated_data, request.user)
                if saved or cleared:
                    self._log(
                        kpi,
                        "update",
                        f"Figures of KPI {kpi}: {saved} saved, {cleared} cleared",
                        {
                            r["period"].key: f"actual {r.get('actual', '·')} / target {r.get('target', '·')}"
                            for r in ser.validated_data[:40]
                        },
                    )
        rows = kpi.figures.select_related("updated_by").order_by("year", "number")
        return Response(FigureSerializer(rows, many=True, context=context).data)

    @extend_schema(
        parameters=[
            OpenApiParameter("by", str, enum=list(periods.MONTHS), description="Length of the periods (default: quarter)"),
            OpenApiParameter("from", str, description="First period, e.g. 2026-Q1 (default: the first of this year)"),
            OpenApiParameter("to", str, description="Last period (default: the last of this year)"),
            OpenApiParameter("codes", str, description="KPI codes, comma-separated (default: all active KPIs you can see)"),
        ],
        responses=OpenApiTypes.OBJECT,
    )
    @action(detail=False, methods=["get"], pagination_class=None, filterset_fields=[])
    def board(self, request):
        """Actual, target and attainment of the KPIs per month, quarter, half-year or year."""
        by = request.query_params.get("by") or periods.QUARTER
        if by not in periods.MONTHS:
            raise serializers.ValidationError({"by": f"Choose one of: {', '.join(periods.MONTHS)}."})
        year = timezone.localdate().year
        first = _period(request.query_params.get("from") or periods.Period(by, year).key, "from")
        last = _period(request.query_params.get("to") or periods.Period(by, year, periods.per_year(by)).key, "to")
        if first.by != by or last.by != by:
            raise serializers.ValidationError({"from": f"“from” and “to” must be a {by} each."})
        if first.index > last.index:
            first, last = last, first
        if last.index - first.index >= MOST_PERIODS:
            raise serializers.ValidationError({"to": f"Ask for up to {MOST_PERIODS} periods."})
        wanted = periods.span(first, last)
        seen = visible_kpis(request.user)
        codes = [c.strip().upper() for c in (request.query_params.get("codes") or "").split(",") if c.strip()]
        kpis = list(seen.filter(code__in=codes) if codes else seen.filter(is_active=True))
        figures: dict[int, list[KpiFigure]] = {}
        for f in KpiFigure.objects.filter(kpi__in=kpis, year__gte=first.year, year__lte=last.year).order_by("year", "number"):
            figures.setdefault(f.kpi_id, []).append(f)
        years = KpiFigure.objects.filter(kpi__in=seen, actual__isnull=False).aggregate(a=Min("year"), b=Max("year"))
        return Response(
            {
                "by": by,
                "periods": [{"key": p.key, "label": p.label, "closed": p.end < timezone.localdate()} for p in wanted],
                "years": [years["a"], years["b"]] if years["a"] else [],
                "today": periods.of_date(by, timezone.localdate()).key,
                "samples": KpiFigure.objects.filter(Q(is_sample=True) | Q(kpi__is_sample=True), kpi__in=seen).exists(),
                "rows": [{"code": k.code, "cells": rollup.row(k, figures.get(k.pk, []), wanted)} for k in kpis],
            }
        )

    # ------------------------------------------------------------------ sample figures
    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    @action(detail=False, methods=["delete"])
    def sample(self, request):
        """Remove the sample KPIs and figures that an earlier version could add."""
        if not access.is_admin(request.user):
            raise PermissionDenied("Sample figures are removed by administrators.")
        out = sample.remove()
        audit.record(request.user, "delete", "kpi", "samples", f"Removed the sample KPIs ({out['kpis']}) and figures ({out['figures']})")
        return Response(out)

    # ------------------------------------------------------------------ Excel
    @extend_schema(methods=["GET"], responses={(200, XLSX): OpenApiTypes.BINARY})
    @extend_schema(
        methods=["POST"],
        parameters=[OpenApiParameter("dry_run", bool, description="Check the file without saving")],
        request={"multipart/form-data": {"type": "object", "properties": {"file": {"type": "string", "format": "binary"}}}},
        responses=OpenApiTypes.OBJECT,
    )
    @action(detail=False, methods=["get", "post"], parser_classes=[MultiPartParser], pagination_class=None, filterset_fields=[])
    def workbook(self, request):
        """The library with its figures as an Excel file: download, fill in, import again."""
        from . import workbook

        if request.method == "GET":
            response = HttpResponse(workbook.export(self.get_queryset(), request.user), content_type=XLSX)
            response["Content-Disposition"] = 'attachment; filename="Enterprise_KPI_library.xlsx"'
            return response
        if not access.can_model_anywhere(request.user):
            raise PermissionDenied("Importing KPIs needs the Modeler role.")
        f = request.FILES.get("file")
        if f is None:
            raise DomainError("Attach the .xlsx workbook as 'file'.", code="no_file")
        if f.size > 10 * 1024 * 1024:
            raise DomainError("The workbook is larger than 10 MB.", code="too_large")
        if not f.name.lower().endswith(".xlsx"):
            raise DomainError("Upload an .xlsx workbook (the KPI template).", code="bad_file")
        dry = str(request.query_params.get("dry_run", "")).lower() in {"1", "true", "yes"}
        out = workbook.load(f, self.get_queryset(), request, dry)
        if out["ok"] and not dry:
            audit.record(
                request.user,
                "import",
                "kpi",
                f.name[:60],
                f"Imported KPI workbook: {out['created']} KPIs added, {out['updated']} changed, {out['figures']} figures",
            )
        return Response(out, status=200 if out["ok"] else 400)
