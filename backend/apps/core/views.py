from django.db import connection
from django.db.models import Count, Sum
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import answers


class HealthView(APIView):
    """Liveness/readiness probe for Docker and load balancers. Reveals nothing but ok/fail."""

    permission_classes = [AllowAny]
    authentication_classes: list = []
    throttle_classes: list = []

    @extend_schema(responses={200: dict})
    def get(self, request):
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
            return Response({"status": "ok"})
        except Exception:  # noqa: BLE001 — never leak DB errors
            return Response({"status": "unavailable"}, status=503)


class OverviewView(APIView):
    """Landing-page figures, limited to what the user can see."""

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        from apps.accounts.models import User
        from apps.core.models import AuditEntry
        from apps.governance.models import ApprovalStep

        latest = list(AuditEntry.objects.order_by("-pk").values_list("pk", flat=True)[:12])
        people = User.objects.filter(is_active=True).aggregate(n=Count("pk"), ids=Sum("pk"))
        return answers.kept(
            request, "overview", lambda: self._figures(request), latest, people, answers.state([ApprovalStep]), personal=True
        )

    def _figures(self, request) -> dict:
        from apps.core.models import AuditEntry
        from apps.governance import chain
        from apps.governance.models import ApprovalRequest
        from apps.processes import access, facts
        from apps.processes.models import Activity, ProcessNode, ProcessVersion, Task
        from apps.processes.standard import PROFILE

        def counts(qs, field):
            return {row[field]: row["n"] for row in qs.values(field).annotate(n=Count("id"))}

        user = request.user
        ids = access.visible_node_ids(user)
        codes = access.visible_codes(user)
        nodes = ProcessNode.objects.all() if ids is None else ProcessNode.objects.filter(id__in=ids)
        procs = list(
            nodes.filter(level=3)
            .exclude(status=ProcessNode.Status.RETIRED)  # kept for the record, not part of the library in use
            .select_related("parent__parent")
            .prefetch_related(facts.light_versions())
            .only("code", "level", "status", "automation_level", "parent__parent__code")
        )
        known = facts.for_processes()
        acts = Activity.objects.filter(in_current_model=True, process__in=nodes)
        versions = ProcessVersion.objects.filter(process__in=nodes)
        approvals = ApprovalRequest.objects.all() if codes is None else ApprovalRequest.objects.filter(process_code__in=codes)
        audit = AuditEntry.objects.all() if codes is None else AuditEntry.objects.filter(process_code__in=codes)

        # coverage per L1 function: processes with an approved As-Is / To-Be
        cov: dict[int, dict] = {}
        for d in nodes.filter(level=1).order_by("order", "code"):
            cov[d.pk] = {"code": d.code, "name": d.name, "processes": 0, "complete": 0, "detailed": 0, "as_is": 0, "to_be": 0}
        from apps.processes import standard

        complete_total = 0
        stage_counts = dict.fromkeys(standard.STAGES, 0)
        ready = 0
        automation_levels: dict[str, int] = {}
        # the journey of a process: in the index → profile complete → detailing (L4 / L5) → in review → approved
        journey = {"In the index": 0, "Profile complete": 0, "Detailing (L4 / L5)": 0, "In review": 0, "Approved To-Be": 0}
        buckets = {"0–49%": 0, "50–79%": 0, "80–99%": 0, "100%": 0}
        for p in procs:
            f = known.get(p.pk)
            if f is None:  # deleted while this page was being made
                continue
            stage_counts[f["stage"]["name"]] += 1
            ready += not f["checks_failing"]
            automation_levels[p.automation_level or "Not set"] = automation_levels.get(p.automation_level or "Not set", 0) + 1
            pct = f["percent"]
            buckets["100%" if pct == 100 else "80–99%" if pct >= 80 else "50–79%" if pct >= 50 else "0–49%"] += 1
            dom = p.parent.parent if p.parent else None
            approved = {v.kind for v in p.versions.all() if v.status == ProcessVersion.Status.APPROVED}
            done = not f["missing"]
            complete_total += done
            statuses = {v.status for v in p.versions.all()}
            detailed = bool(statuses)
            journey["In the index"] += 1
            journey["Profile complete"] += done
            journey["Detailing (L4 / L5)"] += detailed
            journey["In review"] += ProcessVersion.Status.IN_REVIEW in statuses
            journey["Approved To-Be"] += ProcessVersion.Kind.TO_BE in approved
            if dom and dom.pk in cov:
                row = cov[dom.pk]
                row["processes"] += 1
                row["complete"] += done
                row["detailed"] += detailed
                row["as_is"] += ProcessVersion.Kind.AS_IS in approved
                row["to_be"] += ProcessVersion.Kind.TO_BE in approved

        pending = list(approvals.filter(status="pending").prefetch_related("steps"))
        for_me = 0
        if pending:
            people = chain.Directory()
            by_code = {n.code: n for n in people.nodes.values()}
            for req in pending:
                for_me += chain.can_act(user, req, chain.current_step(req), by_code.get(req.process_code), people)[0]
        writable = access.writable_node_ids(user)
        drafts = versions.filter(status=ProcessVersion.Status.DRAFT)
        my_drafts = drafts.count() if writable is None else drafts.filter(process_id__in=writable).count()
        if not access.can_model_anywhere(user):
            my_drafts = 0

        return {
            "sees_all": ids is None,
            "nodes": {str(k): v for k, v in counts(nodes.exclude(status=ProcessNode.Status.RETIRED), "level").items()},
            "versions": counts(versions, "status"),
            "versions_by_kind": counts(versions.filter(status=ProcessVersion.Status.APPROVED), "kind"),
            "activities": acts.count(),
            "main_data": {"complete": complete_total, "total": len(procs), "fields": len(PROFILE)},
            "functions": [row for row in cov.values() if row["processes"]] or list(cov.values())[:8],
            "stages": [{"name": k, "count": v} for k, v in stage_counts.items()],
            "ready": ready,
            "journey": [{"name": k, "count": v} for k, v in journey.items()],
            "automation_levels": automation_levels,
            "profile_buckets": buckets,
            "automation": counts(acts, "automation"),
            "tasks": Task.objects.filter(activity__in=acts).count(),
            "approvals_by_status": counts(approvals, "status"),
            "approvals": {
                "pending": len(pending),
                "for_me": for_me,
                "mine": approvals.filter(status="pending", submitted_by=user).count(),
            },
            "my_drafts": my_drafts,
            "recent": list(audit.exclude(process_code="").order_by("-at").values("at", "actor_label", "summary", "process_code")[:8]),
        }


# ---------------------------------------------------------------------- reference data & settings
from django.conf import settings as dj_settings  # noqa: E402
from django.utils import timezone  # noqa: E402
from rest_framework import serializers as drf_serializers  # noqa: E402
from rest_framework import viewsets  # noqa: E402
from rest_framework.decorators import action  # noqa: E402
from rest_framework.parsers import MultiPartParser  # noqa: E402

from .audit import AuditedViewSetMixin, record  # noqa: E402
from .config import DEFAULTS, get_settings, save_settings  # noqa: E402
from .exceptions import DomainError  # noqa: E402
from .models import (  # noqa: E402
    AuditEntry,
    Backup,
    ReferenceItem,  # noqa: E402
)
from .permissions import AdminWriteOrReadOnly, IsAdministrator  # noqa: E402
from .progress import answer  # noqa: E402


class ReferenceItemSerializer(drf_serializers.ModelSerializer):
    category_label = drf_serializers.CharField(source="get_category_display", read_only=True)

    class Meta:
        model = ReferenceItem
        fields = ["id", "category", "category_label", "code", "name", "description", "is_active", "order", "updated_at"]
        read_only_fields = ["id", "updated_at"]

    def validate_code(self, value):
        import re

        if not re.fullmatch(r"[A-Z0-9][A-Z0-9_-]{0,39}", value):
            raise drf_serializers.ValidationError("Use upper-case letters, digits, '-' or '_' (max 40).")
        return value

    def validate_name(self, value):
        if len(value.strip()) < 2:
            raise drf_serializers.ValidationError("At least 2 characters.")
        return value.strip()


class ReferenceItemViewSet(AuditedViewSetMixin, viewsets.ModelViewSet):
    """Reference data lists (systems, criticality, document types …): everyone reads, administrators maintain."""

    queryset = ReferenceItem.objects.all()
    serializer_class = ReferenceItemSerializer
    permission_classes = [AdminWriteOrReadOnly]
    audit_entity = "reference"
    filterset_fields = ["category", "is_active"]
    search_fields = ["code", "name", "description"]


class CategoriesView(APIView):
    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        from django.db.models import Count as _Count

        counts = {r["category"]: r["n"] for r in ReferenceItem.objects.values("category").annotate(n=_Count("id"))}
        return Response([{"id": k, "label": v, "count": counts.get(k, 0)} for k, v in ReferenceItem.Category.choices])


class SettingsView(APIView):
    """System settings: every signed-in user reads them (forms use the code rules); administrators change them."""

    permission_classes = [AdminWriteOrReadOnly]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response({"settings": get_settings(), "defaults": DEFAULTS})

    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    def put(self, request):
        data = request.data.get("settings") if isinstance(request.data, dict) else None
        if not isinstance(data, dict):
            raise drf_serializers.ValidationError({"settings": "Send the settings object."})
        saved = save_settings(data, request.user)
        record(request.user, "update", "settings", "system", "Updated system settings")
        return Response({"settings": saved, "defaults": DEFAULTS})


class SystemInfoView(APIView):
    """Read-only facts for the System settings page (administrators)."""

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        import django
        from django.conf import settings as dj

        from apps.accounts.models import User
        from apps.governance.models import ApprovalRequest
        from apps.processes.models import AccessGrant, ProcessNode, ProcessVersion

        from .permissions import is_admin

        if not is_admin(request.user):
            return Response({"detail": "Administrators only."}, status=403)
        return Response(
            {
                "version": dj.XCORE.get("VERSION", ""),
                "django": django.get_version(),
                "database": dj.DATABASES["default"]["ENGINE"].rsplit(".", 1)[-1],
                "debug": dj.DEBUG,
                "session_hours": round(dj.SESSION_COOKIE_AGE / 3600, 1),
                "password_min_length": next(
                    (v.get("OPTIONS", {}).get("min_length") for v in dj.AUTH_PASSWORD_VALIDATORS if "MinimumLength" in v["NAME"]), None
                ),
                "lockout": {
                    "failures": dj.AXES_FAILURE_LIMIT,
                    "cool_off_minutes": int(dj.AXES_COOLOFF_TIME.total_seconds() // 60)
                    if hasattr(dj.AXES_COOLOFF_TIME, "total_seconds")
                    else dj.AXES_COOLOFF_TIME,
                },
                "counts": {
                    "users": User.objects.filter(is_active=True).count(),
                    "grants": AccessGrant.objects.count(),
                    "nodes": ProcessNode.objects.count(),
                    "versions": ProcessVersion.objects.count(),
                    "approvals": ApprovalRequest.objects.count(),
                    "reference_items": ReferenceItem.objects.count(),
                },
            }
        )


# ---------------------------------------------------------------------- backup & restore
class BackupSerializer(drf_serializers.ModelSerializer):
    kind_label = drf_serializers.CharField(source="get_kind_display", read_only=True)
    compatible = drf_serializers.SerializerMethodField()
    problems = drf_serializers.SerializerMethodField()

    class Meta:
        model = Backup
        fields = [
            "id",
            "created_at",
            "created_by",
            "kind",
            "kind_label",
            "note",
            "app_version",
            "counts",
            "size",
            "sha256",
            "restored_at",
            "compatible",
            "problems",
        ]
        read_only_fields = fields

    def get_problems(self, obj) -> list[str]:
        from .backup import compatibility

        return compatibility({"schema": obj.schema})

    def get_compatible(self, obj) -> bool:
        return not self.get_problems(obj)


@extend_schema_view(destroy=extend_schema(responses={204: None}))
@extend_schema(parameters=[OpenApiParameter("id", int, OpenApiParameter.PATH)])
class BackupViewSet(viewsets.ViewSet):
    """Backups of all application data (administrators): create, download, upload, restore, delete."""

    serializer_class = BackupSerializer

    permission_classes = [IsAdministrator]

    def _qs(self):
        from .models import Backup

        return Backup.objects.defer("file")

    def _get(self, pk):
        from .models import Backup

        obj = Backup.objects.filter(pk=pk).first()
        if obj is None:
            raise DomainError("Backup not found.", code="not_found")
        return obj

    @extend_schema(parameters=[], responses=OpenApiTypes.OBJECT)
    def list(self, request):
        from .backup import counts, schema_state

        return Response(
            {
                "backups": BackupSerializer(self._qs(), many=True).data,
                "current": {"counts": counts(), "schema": schema_state(), "app_version": dj_settings.XCORE.get("VERSION", "")},
            }
        )

    @extend_schema(parameters=[], request=OpenApiTypes.OBJECT, responses=BackupSerializer)
    def create(self, request):
        """With the header ``X-Progress: 1`` the answer tells the progress line by line (NDJSON), the backup at the end."""
        from .backup import create_steps

        note = str(request.data.get("note", ""))[:250]
        label = request.user.get_username()

        def finish(obj):
            text = f"Created backup {obj.pk} ({obj.size // 1024} KB){': ' + note if note else ''}"
            record(request.user, "backup", "backup", obj.pk, text)
            return BackupSerializer(obj).data

        return answer(request, create_steps(label, note), finish, lambda _: 201)

    def destroy(self, request, pk=None):
        obj = self._get(pk)
        obj.delete()
        record(request.user, "delete", "backup", pk, f"Deleted backup {pk}")
        return Response(status=204)

    @extend_schema(responses={(200, "application/zip"): OpenApiTypes.BINARY})
    @action(detail=True)
    def download(self, request, pk=None):
        from django.http import HttpResponse

        obj = self._get(pk)
        name = f"process-hub-backup_{obj.created_at:%Y%m%d-%H%M}_{obj.pk}.zip"
        response = HttpResponse(bytes(obj.file), content_type="application/zip")
        response["Content-Disposition"] = f'attachment; filename="{name}"'
        record(request.user, "download", "backup", obj.pk, f"Downloaded backup {obj.pk}")
        return response

    @extend_schema(
        request={"multipart/form-data": {"type": "object", "properties": {"file": {"type": "string", "format": "binary"}}}},
        responses=BackupSerializer,
    )
    @extend_schema(parameters=[])
    @action(detail=False, methods=["post"], parser_classes=[MultiPartParser])
    def upload(self, request):
        from .backup import MAX_BACKUP_BYTES, read, save_record

        f = request.FILES.get("file")
        if f is None:
            raise DomainError("Attach the backup .zip file as 'file'.", code="no_file")
        if f.size > MAX_BACKUP_BYTES:
            raise DomainError("The backup file is larger than 200 MB.", code="too_large")
        blob = f.read()
        manifest, _data = read(blob)
        obj = save_record(blob, manifest, "uploaded", f"Uploaded {f.name[:200]}")
        record(request.user, "upload", "backup", obj.pk, f"Uploaded backup file {f.name[:80]}")
        return Response(BackupSerializer(obj).data, status=201)

    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["post"])
    def restore(self, request, pk=None):
        """With the header ``X-Progress: 1`` the answer tells the progress line by line (NDJSON), the result at the end."""
        from .backup import restore_steps

        if request.data.get("confirm") != "RESTORE":
            raise DomainError("Type RESTORE to confirm: all current data will be replaced.", code="confirm")
        obj = self._get(pk)
        actor = request.user.get_username()

        def finish(result):
            obj.restored_at = timezone.now()
            obj.save(update_fields=["restored_at"])
            # the audit trail was replaced too — record the restore in the restored data
            AuditEntry.objects.create(
                actor=None,
                actor_label=actor,
                action="restore",
                entity_type="backup",
                entity_id=str(obj.pk),
                summary=f"Restored backup {obj.pk} of {obj.created_at:%Y-%m-%d %H:%M} (safety copy {result['safety_backup']})",
            )
            return result

        return answer(request, restore_steps(bytes(obj.file), actor), finish)


# ---------------------------------------------------------------- adoption & usage analytics
class UsageTrackSerializer(drf_serializers.Serializer):
    page = drf_serializers.CharField(max_length=200)


class UsageTrackView(APIView):
    """The app reports the page a person opens (counted per user and day)."""

    permission_classes = [IsAuthenticated]
    throttle_classes: list = []

    @extend_schema(request=UsageTrackSerializer, responses={204: None})
    def post(self, request):
        from .usage import page_key, track

        data = UsageTrackSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        if not getattr(request.user, "is_api_client", False):
            track(request.user, "page", page_key(data.validated_data["page"]))
        return Response(status=204)


class AnalyticsView(APIView):
    """Adoption & usage analytics for administrators (?days=7|30|90|180)."""

    permission_classes = [IsAdministrator]

    @extend_schema(parameters=[OpenApiParameter("days", int)], responses=OpenApiTypes.OBJECT)
    def get(self, request):
        from .usage import analytics

        try:
            days = int(request.query_params.get("days", 30))
        except ValueError:
            days = 30
        if days not in (7, 30, 90, 180):
            raise DomainError("Choose 7, 30, 90 or 180 days.", code="days")
        return Response(analytics(days))
