from django.db.models import Count, Prefetch
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.core.config import get_settings
from apps.core.models import AuditEntry
from apps.core.permissions import ReadOnly
from apps.processes import access

from . import services
from .models import ApprovalRequest, ApprovalStep
from .serializers import ApprovalRequestSerializer, AuditEntrySerializer, DecisionSerializer


def _scope_by_process_code(qs, user):
    codes = access.visible_codes(user)
    return qs if codes is None else qs.filter(process_code__in=codes)


class ApprovalRequestViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Approval requests of the processes the user can see. ``?for_me=1`` = waiting for my decision."""

    queryset = ApprovalRequest.objects.prefetch_related(Prefetch("steps", queryset=ApprovalStep.objects.order_by("order")))
    serializer_class = ApprovalRequestSerializer
    filterset_fields = ["status", "entity_type", "process_code"]

    def get_queryset(self):
        return _scope_by_process_code(super().get_queryset(), self.request.user)

    def list(self, request, *args, **kwargs):
        if request.query_params.get("for_me"):
            qs = self.filter_queryset(self.get_queryset()).filter(status="pending")
            data = [r for r in self.get_serializer(qs, many=True).data if r["can_decide"]]
            return Response(data)
        return super().list(request, *args, **kwargs)

    def _decide(self, request, pk, approve):
        self.get_object()  # visibility
        data = DecisionSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        req = services.decide(int(pk), request.user, approve, data.validated_data["comment"])
        return Response(self.get_serializer(self.get_queryset().get(pk=req.pk)).data)

    @extend_schema(request=DecisionSerializer)
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._decide(request, pk, True)

    @extend_schema(request=DecisionSerializer)
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._decide(request, pk, False)

    @action(detail=True, methods=["post"])
    def withdraw(self, request, pk=None):
        self.get_object()
        req = services.withdraw(int(pk), request.user)
        return Response(self.get_serializer(self.get_queryset().get(pk=req.pk)).data)

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=True)
    def context(self, request, pk=None):
        """Decision context: the diff against the live model and the quality checks."""
        return Response(services.context(self.get_object()))

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=False)
    def stats(self, request):
        qs = self.get_queryset()
        pending = list(qs.filter(status="pending").values_list("submitted_at", flat=True))
        now = timezone.now()
        ages = [(now - at).total_seconds() / 86400 for at in pending]
        overdue_days = get_settings()["approvals"]["overdue_after_days"]
        for_me = [r for r in self.get_serializer(qs.filter(status="pending"), many=True).data if r["can_decide"]]
        return Response(
            {
                "by_status": {r["status"]: r["n"] for r in qs.values("status").annotate(n=Count("id"))},
                "pending_by_process": {
                    r["process_code"]: r["n"] for r in qs.filter(status="pending").values("process_code").annotate(n=Count("id"))
                },
                "for_me": len(for_me),
                "mine_pending": qs.filter(status="pending", submitted_by=request.user).count(),
                "oldest_pending_days": round(max(ages), 1) if ages else 0,
                "avg_pending_days": round(sum(ages) / len(ages), 1) if ages else 0,
                "overdue": sum(1 for a in ages if a > overdue_days),
                "overdue_after_days": overdue_days,
            }
        )


class AuditViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditEntry.objects.all().order_by("-at")
    serializer_class = AuditEntrySerializer
    permission_classes = [ReadOnly]
    filterset_fields = ["process_code", "entity_type", "action"]
    search_fields = ["summary", "actor_label", "entity_id"]

    def get_queryset(self):
        return _scope_by_process_code(super().get_queryset(), self.request.user)
