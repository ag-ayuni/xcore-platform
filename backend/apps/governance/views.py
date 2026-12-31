from collections import Counter

from django.db import transaction
from django.db.models import Count, Prefetch, Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.audit import AuditedViewSetMixin
from apps.core.config import get_settings
from apps.core.exceptions import DomainError
from apps.core.models import AuditEntry
from apps.core.permissions import AdminWriteOrReadOnly, IsAdministrator, ReadOnly
from apps.processes import access
from apps.processes.models import ProcessVersion

from . import chain, services, workflows
from .models import ApprovalRequest, ApprovalStep, ApprovalWorkflow
from .serializers import (
    ApprovalRequestSerializer,
    AuditEntrySerializer,
    DecisionSerializer,
    PreviewSerializer,
    WorkflowSerializer,
)


def _scope_by_process_code(qs, user):
    codes = access.visible_codes(user)
    return qs if codes is None else qs.filter(process_code__in=codes)


class ApprovalRequestViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """
    Approval requests of the processes the user can see. ``?for_me=1`` = waiting for my decision. Without ``?page=`` the list
    holds every open request and the latest 200 decided ones.
    """

    DECIDED = 200

    queryset = ApprovalRequest.objects.prefetch_related(Prefetch("steps", queryset=ApprovalStep.objects.order_by("order")))
    serializer_class = ApprovalRequestSerializer
    filterset_fields = ["status", "entity_type", "process_code"]

    def get_permissions(self):
        # a workflow can name people without the Approver role; chain.can_act decides who may act on which step
        return [IsAuthenticated()] if self.action in ("approve", "reject") else super().get_permissions()

    def get_queryset(self):
        return _scope_by_process_code(super().get_queryset(), self.request.user)

    def list(self, request, *args, **kwargs):
        if request.query_params.get("for_me"):
            qs = self.filter_queryset(self.get_queryset()).filter(status="pending")
            data = [r for r in self.get_serializer(qs, many=True).data if r["can_decide"]]
            return Response(data)
        if "page" in request.query_params:
            return super().list(request, *args, **kwargs)
        # the approvals page: everything that is open, and the latest decisions (older ones: ?page=)
        qs = self.filter_queryset(self.get_queryset())
        done = qs.exclude(status="pending").order_by("-submitted_at").values_list("pk", flat=True)[: self.DECIDED]
        return Response(self.get_serializer(qs.filter(Q(status="pending") | Q(pk__in=list(done))), many=True).data)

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
        pending = list(qs.filter(status="pending"))
        now = timezone.now()
        ages = [(now - r.submitted_at).total_seconds() / 86400 for r in pending]
        overdue_days = get_settings()["approvals"]["overdue_after_days"]
        steps = [(r, chain.current_step(r)) for r in pending]
        overdue = sum(1 for r, st in steps if services.is_overdue(r, st, now, overdue_days))
        for_me = [r for r in self.get_serializer(pending, many=True).data if r["can_decide"]]
        return Response(
            {
                "by_status": {r["status"]: r["n"] for r in qs.values("status").annotate(n=Count("id"))},
                "pending_by_process": {
                    r["process_code"]: r["n"] for r in qs.filter(status="pending").values("process_code").annotate(n=Count("id"))
                },
                "for_me": len(for_me),
                "mine_pending": sum(1 for r in pending if r.submitted_by_id == request.user.pk),
                "oldest_pending_days": round(max(ages), 1) if ages else 0,
                "avg_pending_days": round(sum(ages) / len(ages), 1) if ages else 0,
                "overdue": overdue,
                "overdue_after_days": overdue_days,
            }
        )


class WorkflowViewSet(AuditedViewSetMixin, viewsets.ModelViewSet):
    """
    Approval workflows. Everyone signed in can read them; administrators keep them. ``steps`` = ordered list of
    {level: sub_function | function | all | any | people, name, people: [user ids], rule: one | all, due_days}.
    A change applies to new submissions; requests under way keep the steps they started with.
    """

    audit_entity = "approval_workflow"
    queryset = ApprovalWorkflow.objects.prefetch_related("nodes")
    serializer_class = WorkflowSerializer
    permission_classes = [AdminWriteOrReadOnly]
    pagination_class = None

    def get_queryset(self):
        return super().get_queryset().annotate(pending=Count("requests", filter=Q(requests__status="pending"), distinct=True))

    def list(self, request, *args, **kwargs):
        workflows.ensure()
        return super().list(request, *args, **kwargs)

    def _save(self, method, serializer):
        with transaction.atomic():
            if serializer.validated_data.get("is_default"):  # only one can be the default
                ApprovalWorkflow.objects.filter(is_default=True).exclude(pk=getattr(serializer.instance, "pk", None)).update(
                    is_default=False
                )
            method(serializer)

    def perform_create(self, serializer):
        self._save(super().perform_create, serializer)

    def perform_update(self, serializer):
        self._save(super().perform_update, serializer)

    def perform_destroy(self, instance):
        if instance.is_default:
            raise DomainError("This is the default workflow. Make another one the default before you delete it.", code="default_workflow")
        super().perform_destroy(instance)

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=False, permission_classes=[IsAdministrator])
    def people(self, request):
        """Users who can be named in a step, with what they can see."""
        d = chain.Directory()
        rows = [
            {
                "id": pk,
                "name": name,
                "scope": "Whole library"
                if pk in d.admins or None in d.scopes.get(pk, ())
                else ", ".join(sorted(d.nodes[n].shown for n in d.scopes.get(pk, ()) if n in d.nodes)),
            }
            for pk, name in d.names.items()
        ]
        twice = {n for n, k in Counter(r["name"] for r in rows).items() if k > 1}
        for r in rows:
            if r["name"] in twice:
                r["name"] = f"{r['name']} [{d.usernames[r['id']]}]"
        return Response(sorted(rows, key=lambda r: r["name"].lower()))

    @extend_schema(request=PreviewSerializer, responses=OpenApiTypes.OBJECT)
    @action(detail=False, methods=["post"], permission_classes=[IsAdministrator])
    def preview(self, request):
        """Try steps on a process without saving: who would decide each step."""
        data = PreviewSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            steps = workflows.clean_steps(data.validated_data["steps"])
        except ValueError as exc:
            raise DomainError(str(exc), code="steps") from exc
        d = chain.Directory()
        return Response({"steps": workflows.describe(chain.plan(steps, data.validated_data["process"], None, d), d)})

    @extend_schema(
        parameters=[OpenApiParameter("version", int, required=True), OpenApiParameter("change_class", str)],
        responses=OpenApiTypes.OBJECT,
    )
    @action(detail=False, permission_classes=[IsAuthenticated])
    def options(self, request):
        """The workflows the caller can submit a version with, the proposed one first, and who decides each step."""
        from apps.processes.services import int_or_none

        ids = access.visible_node_ids(request.user)
        versions = ProcessVersion.objects.select_related("process__parent__parent").defer("bpmn_xml")
        versions = versions if ids is None else versions.filter(process_id__in=ids)
        version = versions.filter(pk=int_or_none(request.query_params.get("version")) or 0).first()
        if version is None:
            raise DomainError("The version was not found.", code="not_found")
        access.require_write(request.user, version.process, "this process")
        change_class = workflows.check_class(request.query_params.get("change_class", ""))
        d = chain.Directory()
        out = []
        for w in workflows.options(version.process, change_class, version.kind):
            steps = workflows.describe(chain.plan(w.steps, version.process, request.user.pk, d), d)
            out.append(
                {
                    "id": w.pk,
                    "name": w.name,
                    "description": w.description,
                    "steps": steps,
                    "blocked": next((s["problem"] for s in steps if s["problem"] and not s["skipped"]), ""),
                }
            )
        return Response({"options": out, "may_choose": get_settings()["approvals"]["submitter_may_choose"]})


class AuditViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditEntry.objects.all().order_by("-at")
    serializer_class = AuditEntrySerializer
    permission_classes = [ReadOnly]
    filterset_fields = ["process_code", "entity_type", "action"]
    search_fields = ["summary", "actor_label", "entity_id"]
    ordering_fields = ["at", "actor_label", "action", "entity_type", "process_code", "summary"]

    def get_queryset(self):
        return _scope_by_process_code(super().get_queryset(), self.request.user)

    def filter_queryset(self, queryset):
        """Many entries share a name or an action: the latest first among them, so that no page repeats or skips one."""
        rows = super().filter_queryset(queryset)
        return rows.order_by(*[f for f in rows.query.order_by if f != "-at"], "-at", "-id")
