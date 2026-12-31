from django.db.models import Count, Max, Q
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.core import answers
from apps.core.audit import AuditedViewSetMixin
from apps.core.exceptions import DomainError
from apps.core.permissions import AdminWriteOrReadOnly, IsAdministrator
from apps.core.progress import answer

from . import access, bpmn, documents, facts, generator, services, standard
from .access import BranchScopedMixin, require_write
from .models import (
    Activity,
    DocumentTemplate,
    Lane,
    ProcessDocument,
    ProcessMeasure,
    ProcessNode,
    ProcessVersion,
    Risk,
    Task,
)
from .serializers import (
    ActivitySerializer,
    BpmnSaveSerializer,
    DocumentTemplateSerializer,
    LaneSerializer,
    MeasureSerializer,
    NewDraftSerializer,
    ProcessDocumentSerializer,
    ProcessNodeSerializer,
    ProcessNodeTreeSerializer,
    ProcessVersionCreateSerializer,
    ProcessVersionDetailSerializer,
    ProcessVersionListSerializer,
    RiskSerializer,
    TaskSerializer,
    TaskViewSerializer,
)


def processes_in_domain(code: str) -> list[int]:
    """L3 processes whose Applicable Domain list holds ``code`` (portable across PostgreSQL and SQLite)."""
    return [pk for pk, doms in ProcessNode.objects.filter(level=3).values_list("pk", "domains") if code in (doms or [])]


def _require_edit(request):
    if not access.can_model_anywhere(request.user):
        raise DomainError("You need the Modeler role to change content.", code="forbidden")


class ProcessNodeViewSet(BranchScopedMixin, AuditedViewSetMixin, viewsets.ModelViewSet):
    """L1–L3 of the Business Process Index. Lookup by code (e.g. /processes/nodes/ACM-FIN-13-066/)."""

    audit_entity = "process_node"
    branch_field = ""
    lookup_field = "code"
    queryset = ProcessNode.objects.select_related("parent__parent").prefetch_related(
        facts.light_versions(), "measures", "next_processes", "previous_processes"
    )
    serializer_class = ProcessNodeSerializer
    filterset_fields = ["level", "parent", "parent__code", "status", "automation_level", "frequency", "delivery_location"]
    search_fields = ["code", "name", "description", "owner"]

    read_actions = ("sop",)  # generating a document only reads the process

    def get_throttles(self):
        if self.request.method == "POST" and self.action == "sop":
            self.throttle_scope = "documents"
        return super().get_throttles()

    def get_serializer_class(self):
        return ProcessNodeTreeSerializer if self.action == "tree" else ProcessNodeSerializer

    def perform_update(self, serializer):
        # editing a node needs write access to the node itself, and to the new parent if it moves
        require_write(self.request.user, serializer.instance, "this node")
        new_parent = serializer.validated_data.get("parent", serializer.instance.parent)
        if new_parent != serializer.instance.parent:
            require_write(self.request.user, new_parent, "the new parent")
        AuditedViewSetMixin.perform_update(self, serializer)

    def check_object_permissions(self, request, obj):
        viewsets.ModelViewSet.check_object_permissions(self, request, obj)
        if request.method == "DELETE":
            from apps.core.config import get_settings

            if not access.is_admin(request.user) and not get_settings()["modelling"]["allow_modelers_to_delete"]:
                raise access.PermissionDenied("Deleting nodes is reserved to administrators (System settings).")
            if not access.can_delete_node(request.user, obj):
                raise access.PermissionDenied("You can delete only nodes below the scope you were granted, not its root.")
        elif request.method not in ("GET", "HEAD", "OPTIONS") and self.action not in self.read_actions:
            require_write(request.user, obj, "this node")

    def perform_create(self, serializer):
        parent = serializer.validated_data.get("parent")
        require_write(self.request.user, parent, "this branch")
        if "order" not in self.request.data:
            siblings = ProcessNode.objects.filter(parent=parent)
            serializer.validated_data["order"] = (siblings.aggregate(m=Max("order"))["m"] or 0) + 10
        AuditedViewSetMixin.perform_create(self, serializer)
        access.reset_cache(self.request.user)  # the new node joins the user's branch
        services.on_node_created(serializer.instance, self.request.user)

    def perform_destroy(self, instance):
        if instance.children.exists() or instance.versions.exists():
            raise DomainError("Retire the node instead: it still has children or model versions.", code="in_use")
        super().perform_destroy(instance)

    @extend_schema(responses=ProcessNodeTreeSerializer(many=True))
    @action(detail=False)
    def tree(self, request):
        """Flat list for the repository tree; the client nests it by `parent`."""
        return answers.kept(request, "tree", lambda: self._tree(request))

    def _tree(self, request) -> list:
        counts = {
            "child_count": ProcessNode.objects.exclude(status=ProcessNode.Status.RETIRED)
            .order_by()
            .values_list("parent_id")
            .annotate(n=Count("pk")),
            "activity_count": Activity.objects.filter(in_current_model=True).order_by().values_list("process_id").annotate(n=Count("pk")),
            "version_count": ProcessVersion.objects.order_by().values_list("process_id").annotate(n=Count("pk")),
        }
        counts = {name: dict(rows) for name, rows in counts.items()}  # grouped once each, not joined together
        shown = [f.name for f in ProcessNode._meta.concrete_fields if f.name in ProcessNodeTreeSerializer.Meta.fields]
        qs = list(self.get_queryset().prefetch_related(None).select_related(None).only(*shown))
        for node in qs:
            for name, rows in counts.items():
                setattr(node, name, rows.get(node.pk, 0))
        return ProcessNodeTreeSerializer(qs, many=True, context={"request": request}).data

    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["post"], url_path="start-detailing")
    def start_detailing(self, request, code=None):
        """
        Start the L4 / L5 detailing: {role?, activity?, task?, from_list?} → To-Be v1.0 draft with an initial model (start →
        one activity in one swimlane → end) and, if given, its first L5 task. With {"from_list": true} the activities
        are the TO-BE activities of the process.
        """
        _require_edit(request)
        node = self.get_object()
        require_write(request.user, node, "this process")
        data = request.data if isinstance(request.data, dict) else {}
        result = services.start_detailing(
            node, request.user, data.get("role", ""), data.get("activity", ""), data.get("task", ""), data.get("from_list") is True
        )
        return Response(result, status=201)

    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["get", "post"], url_path="model-from-list")
    def model_from_list(self, request, code=None):
        """
        The model from the TO-BE activities of the process. GET ?style=listed | enhanced: its description for the model builder and
        its BPMN, without saving. POST {style: listed | enhanced | both, role?}: a new To-Be draft; an open draft is kept as an
        earlier version. The activities, roles, details and tasks follow the new draft.
        """
        from . import list_model

        node = self.get_object()
        if request.method == "GET":
            style = request.query_params.get("style") or list_model.ENHANCED
            if style not in (list_model.LISTED, list_model.ENHANCED):
                raise DomainError("Choose the style: listed or enhanced.", code="bad_style")
            spec = list_model.spec(node, style)
            drawn = generator.preview(node, spec, with_tasks=True)
            listed = spec if style == list_model.LISTED else list_model.spec(node, list_model.LISTED)
            return Response(
                {
                    "style": style,
                    "designed": spec.pop("designed", False),
                    "summary": "" if style == list_model.LISTED else list_model.summary(listed, spec),
                    "steps": list_model.steps_of(node),
                    "spec": spec,
                    "bpmn_xml": drawn.get("bpmn_xml", ""),
                    "problems": drawn["problems"],
                    "warnings": drawn["warnings"],
                }
            )
        _require_edit(request)
        require_write(request.user, node, "this process")
        data = request.data if isinstance(request.data, dict) else {}
        out = list_model.generate(node, request.user, str(data.get("style") or list_model.ENHANCED), str(data.get("role") or ""))
        return Response(out, status=201)

    @extend_schema(request=OpenApiTypes.OBJECT, responses=ProcessNodeSerializer)
    @action(detail=True, methods=["post"])
    def copy(self, request, code=None):
        """
        Full copy of a process as a new one to adapt: {code, name, parent (sub-function code), parts: {as_is,
        measures, risks, documents, links}}. Profile, roles, the To-Be model with every activity, detail and L5 task
        are always copied; the models of the copy are v1.0 drafts.
        """
        _require_edit(request)
        source = self.get_object()
        data = request.data if isinstance(request.data, dict) else {}
        parent = ProcessNode.objects.filter(code=str(data.get("parent") or source.parent.code), level=2).first()
        if parent is None:
            raise DomainError("Choose the L2 sub-function the copy belongs to.", code="bad_parent")
        require_write(request.user, parent, "the sub-function of the copy")
        node = services.copy_process(
            source,
            request.user,
            code=str(data.get("code") or ""),
            name=str(data.get("name") or ""),
            parent=parent,
            parts=data.get("parts") if isinstance(data.get("parts"), dict) else None,
        )
        return Response(ProcessNodeSerializer(node, context={"request": request}).data, status=201)

    @extend_schema(
        request=OpenApiTypes.OBJECT,
        responses={(200, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"): OpenApiTypes.BINARY},
    )
    @action(detail=True, methods=["post"], parser_classes=[JSONParser, MultiPartParser])
    def sop(self, request, code=None):
        """
        Standard Operating Procedure (Word) of a process, from its profile, roles, working model, activities and
        tasks. As JSON: {diagram_png?: "data:image/png;base64,…", include_tasks?: true}. As a form: any number of PNG
        files ``diagram_l4`` (activities) and ``diagram_l5`` (tasks), one page each, and ``include_tasks``. Optional:
        ``classification``, printed on every page; ``template``: full, short, work_instruction or template:<id> of an
        uploaded Word template (default: the one of System settings).
        """
        import base64
        import binascii

        node = self.get_object()
        if node.level != ProcessNode.Level.PROCESS:
            raise DomainError("SOPs are generated for L3 processes.", code="not_process")
        data = request.data if isinstance(request.data, dict) else {}
        diagrams = {"L4": [], "L5": []}
        raw = str(data.get("diagram_png") or "")
        if raw:
            raw = raw.split(",", 1)[-1]
            try:
                diagrams["L4"].append(base64.b64decode(raw, validate=True))
            except (binascii.Error, ValueError) as exc:
                raise DomainError("The diagram image is not valid.", code="bad_image") from exc
        files = [(level, f) for level, key in (("L4", "diagram_l4"), ("L5", "diagram_l5")) for f in request.FILES.getlist(key)]
        if len(files) > 40 or sum(f.size for _level, f in files) > 40 * 1024 * 1024:
            raise DomainError("The diagram images are too large.", code="too_large")
        for level, f in files:
            diagrams[level].append(f.read())
        from docx.image.image import Image as DocxImage

        for png in (*diagrams["L4"], *diagrams["L5"]):
            if not png.startswith(b"\x89PNG\r\n\x1a\n"):
                raise DomainError("The diagram image must be a PNG.", code="bad_image")
            try:
                DocxImage.from_blob(png)
            except Exception as exc:  # noqa: BLE001 — any parse failure means an unusable image
                raise DomainError("The diagram image is not a valid PNG.", code="bad_image") from exc
        include = str(data.get("include_tasks", True)).lower() not in ("false", "0", "no")
        content, name = documents.build_sop(
            node, request.user, diagrams, include, str(data.get("classification") or ""), str(data.get("template") or "")
        )
        from apps.core import audit

        audit.record(request.user, "export", "process_node", node.pk, f"Generated the SOP of {node.code}", process_code=node.code)
        return documents.download(content, name)

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=True, url_path="sop-check")
    def sop_check(self, request, code=None):
        """What the SOP of this process would leave open: {"gaps": [{what, where}]}."""
        from . import sop

        node = self.get_object()
        if node.level != ProcessNode.Level.PROCESS:
            raise DomainError("SOPs are generated for L3 processes.", code="not_process")
        return Response({"gaps": sop.gaps(node)})

    # ---------------------------------------------------------------- model builder (no BPMN skills needed)
    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=True, url_path="model-spec")
    def model_spec(self, request, code=None):
        """The process as roles, activities and tasks — the starting point of the model builder."""
        from . import generator

        return Response(generator.spec_from_process(self.get_object()))

    @extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["post"], url_path="generate-model")
    def generate_model(self, request, code=None):
        """
        Generate the BPMN model from {spec: {trigger, outcome, roles[], activities[{name, role, type, …, tasks[]}]}}.
        With "preview": true nothing is saved — the result holds the BPMN and any problems.
        """
        from . import generator

        _require_edit(request)
        node = self.get_object()
        spec = request.data.get("spec") if isinstance(request.data, dict) else None
        if not isinstance(spec, dict):
            raise DomainError("Send the process as {spec: {roles, activities}}.", code="no_spec")
        if request.data.get("preview"):
            result = generator.preview(node, spec, with_tasks=True)
            result.pop("spec", None)
            return Response(result)
        return Response(generator.generate_model(node, spec, request.user, source="the model builder"), status=201)

    @extend_schema(responses={(200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"): OpenApiTypes.BINARY})
    @action(detail=True, url_path="builder-template")
    def builder_template(self, request, code=None):
        """Excel model builder template for this process, filled with what it already has."""
        from . import builder_workbook

        node = self.get_object()
        if node.level != ProcessNode.Level.PROCESS:
            raise DomainError("The model builder template is for L3 processes.", code="not_process")
        response = HttpResponse(
            builder_workbook.export_template(node),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        response["Content-Disposition"] = f'attachment; filename="Process-Hub_model_builder_{node.code}.xlsx"'
        return response

    @extend_schema(
        request={"multipart/form-data": {"type": "object", "properties": {"file": {"type": "string", "format": "binary"}}}},
        parameters=[OpenApiParameter("check_only", bool, description="Check and preview without saving")],
        responses=OpenApiTypes.OBJECT,
    )
    @action(detail=True, methods=["post"], url_path="builder-import", parser_classes=[MultiPartParser])
    def builder_import(self, request, code=None):
        """Upload the filled model builder template: check it, then generate the model, roles, activities and tasks."""
        from . import builder_workbook, generator

        _require_edit(request)
        node = self.get_object()
        f = request.FILES.get("file")
        if f is None:
            raise DomainError("Attach the filled template as 'file'.", code="no_file")
        if f.size > 10 * 1024 * 1024:
            raise DomainError("The workbook is larger than 10 MB.", code="too_large")
        if not f.name.lower().endswith(".xlsx"):
            raise DomainError("Upload the .xlsx model builder template.", code="bad_file")
        spec, problems = builder_workbook.read_template(node, f)
        summary = {
            "roles": len(spec["roles"]),
            "activities": len(spec["activities"]),
            "tasks": sum(len(a["tasks"]) for a in spec["activities"]),
            "decisions": sum(1 for a in spec["activities"] if a.get("decision_point")),
        }
        if problems:
            return Response({"ok": False, "problems": problems, "summary": summary}, status=400)
        check = str(request.query_params.get("check_only", "")).lower() in {"1", "true", "yes"}
        if check:
            preview = generator.preview(node, spec, with_tasks=True)
            return Response({"ok": True, "problems": [], "summary": summary, "bpmn_xml": preview.get("bpmn_xml")})
        result = generator.generate_model(node, spec, request.user, source=f"the Excel template {f.name[:60]}")
        return Response({"ok": True, "problems": [], "summary": summary, "result": result}, status=201)

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=False, url_path="data-quality")
    def data_quality_overview(self, request):
        """The data quality percentage of the library, of every function and of every sub-function that you can see. Reads only."""
        from . import data_quality

        return answers.kept(request, "data-quality-overview", lambda: data_quality.overview(request.user))

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=True, url_path="data-quality")
    def data_quality(self, request, code=None):
        """
        The data quality check of a process, or of every process below a function or sub-function that you can see: completeness,
        validity and relevance of the TO-BE activities, duplicates, consistency and integrity. Reads only. The single activities are
        listed for a process; for a function or sub-function they are in the Excel report.
        """
        from . import data_quality

        node = self.get_object()

        def check() -> dict:
            out = data_quality.run(node, request.user)
            if node.level != ProcessNode.Level.PROCESS:
                out.pop("activities")
                out.pop("context")
            return out

        return answers.kept(request, "data-quality", check, node.code)

    @extend_schema(responses={(200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"): OpenApiTypes.BINARY})
    @action(detail=True, url_path="data-quality/excel")
    def data_quality_excel(self, request, code=None):
        """The data quality check as an Excel report: summary, processes, findings and every activity with its result."""
        from apps.core import audit

        from . import data_quality, data_quality_workbook

        node = self.get_object()
        out = data_quality.run(node, request.user)
        name = f"Data_quality_{node.shown}_{timezone.localdate():%Y-%m-%d}.xlsx"
        audit.record(
            request.user, "export", "process_node", node.pk, f"Exported the data quality check of {node.shown}", process_code=node.code
        )
        return documents.download(data_quality_workbook.build(out, request.user), name)

    @action(detail=True)
    def quality(self, request, code=None):
        return Response(services.quality_checklist(self.get_object()))

    @action(detail=True)
    def sod(self, request, code=None):
        return Response(services.sod_conflicts(self.get_object()))

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=False, url_path="l3-template")
    def l3_template(self, request):
        """The process profile: attributes (required / recommended, definition, format, example) and scoring criteria."""
        return Response(standard.template())

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=False)
    def index(self, request):
        """Business Process Index: every L3 process the user can see, with its hierarchy and model status."""
        return answers.kept(request, "index", self._index)

    def _index(self) -> list:
        from .serializers import model_summary

        qs = (
            self.get_queryset()
            .filter(level=3)
            .prefetch_related(None)
            .prefetch_related(facts.light_versions())
            .defer(*facts.LONG_TEXTS)
            .order_by("code")
        )
        known = facts.for_processes()
        rows = []
        for p in qs:
            sub = p.parent
            fn = sub.parent if sub else None
            known_p = known.get(p.pk)
            if known_p is None:  # deleted while this list was being made
                continue
            summary = model_summary(p)
            gov = standard.governance(p)
            rows.append(
                {
                    "code": p.code,
                    "name": p.name,
                    "status": p.status,
                    "function": {"code": fn.code, "name": fn.name, "number": fn.number} if fn else None,
                    "sub_function": {"code": sub.code, "name": sub.name} if sub else None,
                    "owner": p.owner,
                    "sme": p.sme,
                    "job_family": p.job_family,
                    "sub_job_family": p.sub_job_family,
                    "entities": p.entities,
                    "domains": p.domains,
                    "in_projects": p.in_projects,
                    "delivery_location": p.delivery_location,
                    "systems": p.systems,
                    "automation_level": p.automation_level,
                    "frequency": p.frequency,
                    "volume": p.volume,
                    "priority": p.priority,
                    "state": gov["state"],
                    "version": gov["version"],
                    "doc_status": gov["status"],
                    "status_date": gov["status_date"],
                    "models": summary,
                    "activities": known_p["activities"],
                    "risks": known_p["risks"],
                    "documents": known_p["documents"],
                    "main_data_complete": known_p["percent"],
                    "missing": known_p["missing"],
                    "tasks": known_p["tasks"],
                    "kpis": known_p["kpis"],
                    "stage": known_p["stage"],
                    "checks_failing": known_p["checks_failing"],
                    "checks_total": known_p["checks_total"],
                    "updated_at": p.updated_at,
                }
            )
        return rows

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=False)
    def organization(self, request):
        """
        The organization structure: business units and domains (from the applicability of each process), functions,
        sub-functions and processes the user can see.
        """
        from . import organization

        return answers.kept(request, "organization", lambda: organization.build(self.get_queryset()))

    @action(detail=True, url_path="access")
    def access_list(self, request, code=None):
        """Who can model, approve and view this node — directly, inherited from above, or on the whole library."""
        node = self.get_object()
        return Response({role: access.users_with(role, node) for role in access.ALL_ROLES})

    @action(detail=True)
    def history(self, request, code=None):
        from apps.core.models import AuditEntry

        self.get_object()  # visibility check
        rows = AuditEntry.objects.filter(process_code=code).order_by("-at")[:200]
        return Response([{"at": r.at, "by": r.actor_label, "action": r.action, "what": r.summary} for r in rows])


class ProcessVersionViewSet(
    BranchScopedMixin,
    AuditedViewSetMixin,
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    audit_entity = "process_version"
    read_actions = ("task_view",)  # draws a view of a model, changes nothing
    queryset = ProcessVersion.objects.select_related("process", "based_on")
    filterset_fields = ["process", "process__code", "kind", "status"]

    def get_serializer_class(self):
        if self.action == "create":
            return ProcessVersionCreateSerializer
        return ProcessVersionDetailSerializer if self.action == "retrieve" else ProcessVersionListSerializer

    def perform_create(self, serializer):
        """Create a model version from an uploaded / pasted BPMN file (always a Draft)."""
        _require_edit(self.request)
        serializer.validated_data["status"] = ProcessVersion.Status.DRAFT
        super().perform_create(serializer)
        services.sync_if_working(serializer.instance)

    def perform_destroy(self, instance):
        if instance.status != ProcessVersion.Status.DRAFT:
            raise DomainError("Only drafts can be discarded; approved versions are kept for traceability.", code="not_draft")
        services.discard(instance, self.request.user, super().perform_destroy)

    @extend_schema(request=NewDraftSerializer, responses=ProcessVersionListSerializer)
    @action(detail=True, methods=["post"], url_path="new-draft")
    def new_draft(self, request, pk=None):
        _require_edit(request)
        """
        Start a new draft from a version. From an open draft: it is kept as an earlier version. From an earlier version: work goes on
        from there, and the open draft becomes the earlier version.
        """
        data = NewDraftSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        draft = services.new_draft(self.get_object(), request.user, data.validated_data.get("note", ""))
        return Response(ProcessVersionListSerializer(draft).data, status=201)

    @extend_schema(request=BpmnSaveSerializer, responses=ProcessVersionListSerializer)
    @action(detail=True, methods=["put"], url_path="model")
    def save_model(self, request, pk=None):
        _require_edit(request)
        from . import bpmn_file

        data = BpmnSaveSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            xml, _drawn = bpmn_file.prepare(data.validated_data["bpmn_xml"])
            version = services.save_model(
                self.get_object(),
                xml,
                request.user,
                data.validated_data.get("lane_renames"),
                base_xml=data.validated_data.get("base_xml") or None,
            )
        except bpmn.BpmnError as exc:
            raise DomainError(str(exc), code="invalid_bpmn") from exc
        return Response(ProcessVersionListSerializer(version).data)

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        """Maker step: send a draft for approval: {change_class?, workflow?: id, comment?}. Without ``workflow`` the proposed one is used."""
        _require_edit(request)
        from apps.governance import services as gov

        version = self.get_object()
        try:
            bpmn.parse(version.bpmn_xml)
        except bpmn.BpmnError as exc:
            raise DomainError(str(exc), code="invalid_bpmn") from exc
        req = gov.submit_process_version(
            version,
            request.user,
            str(request.data.get("comment") or ""),
            str(request.data.get("change_class") or ""),
            services.int_or_none(request.data.get("workflow")),
        )
        return Response({"approval_request": req.pk, "status": version.status}, status=201)

    @extend_schema(parameters=[OpenApiParameter("metadata", bool, description="Embed activity and task metadata")])
    @action(detail=True)
    def export(self, request, pk=None):
        """The BPMN 2.0 file; with ?metadata=1 the activity / task details are embedded (documentation + hub:*)."""
        from . import bpmn_meta

        version = self.get_object()
        xml = version.bpmn_xml
        suffix = ""
        if str(request.query_params.get("metadata", "")).lower() in {"1", "true", "yes"}:
            process = version.process
            acts = list(
                process.activities.filter(in_current_model=True)
                .select_related("handoff_to")
                .prefetch_related("tasks")
                .order_by("order", "task_id")
            )
            # an approved model is exported as it was approved: only the details are added
            draw = version.status == ProcessVersion.Status.DRAFT
            xml = bpmn_meta.enrich(xml, process, acts, standard.sequence_map(acts), draw_tasks=draw)
            suffix = "_with-metadata"
        name = f"{version.process.code}_{version.kind}_v{version.version}{suffix}.bpmn".replace(" ", "_")
        response = HttpResponse(xml, content_type="application/xml; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{name}"'
        response["X-Content-Type-Options"] = "nosniff"
        return response

    @extend_schema(request=TaskViewSerializer, responses=TaskViewSerializer)
    @action(detail=False, methods=["post"], url_path="task-view")
    def task_view(self, request):
        """The Tasks (L5) view of the given BPMN model: its tasks in place of the activities (nothing is saved)."""
        from .task_view import task_view

        data = TaskViewSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            bpmn.parse(data.validated_data["bpmn_xml"])
            return Response(task_view(data.validated_data["bpmn_xml"]))
        except bpmn.BpmnError as exc:
            raise DomainError(str(exc), code="invalid_bpmn") from exc

    @extend_schema(
        request={"multipart/form-data": {"type": "object", "properties": {"file": {"type": "string", "format": "binary"}}}},
        responses=OpenApiTypes.OBJECT,
    )
    @action(detail=False, methods=["post"], url_path="read-file", parser_classes=[MultiPartParser])
    def read_file(self, request):
        """
        Read a model file before importing it — BPMN 2.0 of any tool (.bpmn, .xml) or a Visio drawing (.vsdx, .vsdm):
        {"pages": [{name, bpmn_xml, tasks, lanes, flows, notes} or {name, error}]}. Nothing is saved.
        """
        from . import bpmn_file

        f = request.FILES.get("file")
        if f is not None and str(f.name).lower().endswith((".vsdx", ".vsdm", ".vsd")):
            return self.convert_visio(request)
        _require_edit(request)
        if f is None:
            raise DomainError("Attach the model as 'file'.", code="no_file")
        if f.size > 2 * bpmn.MAX_BPMN_BYTES:  # UTF-16 takes two bytes for a letter
            raise DomainError("The BPMN file is larger than 2 MB.", code="too_large")
        try:
            return Response({"pages": [bpmn_file.read(f.read(), str(request.data.get("title") or "Model")[:200])]})
        except bpmn.BpmnError as exc:
            raise DomainError(str(exc), code="invalid_bpmn") from exc

    @extend_schema(
        request={"multipart/form-data": {"type": "object", "properties": {"file": {"type": "string", "format": "binary"}}}},
        responses=OpenApiTypes.OBJECT,
    )
    @action(detail=False, methods=["post"], url_path="convert-visio", parser_classes=[MultiPartParser])
    def convert_visio(self, request):
        """
        Read a Visio drawing (.vsdx, .vsdm) as BPMN 2.0: {"pages": [{name, bpmn_xml, tasks, lanes, flows, notes}
        or {name, error}]}. Nothing is saved: create a model version with the XML of the page you want.
        """
        from . import visio

        _require_edit(request)
        f = request.FILES.get("file")
        if f is None:
            raise DomainError("Attach the Visio drawing as 'file'.", code="no_file")
        if f.size > visio.MAX_BYTES:
            raise DomainError(f"The Visio file is larger than {visio.MAX_BYTES // 1024 // 1024} MB.", code="too_large")
        try:
            return Response({"pages": visio.convert(f.read(), str(request.data.get("title") or "")[:200])})
        except visio.VisioError as exc:
            raise DomainError(str(exc), code="invalid_visio") from exc

    @extend_schema(parameters=[OpenApiParameter("a", int), OpenApiParameter("b", int)])
    @action(detail=False)
    def compare(self, request):
        """Activity-level diff between two versions of the same process (a = base, b = target)."""
        try:
            a = self.get_queryset().get(pk=int(request.query_params.get("a", 0)))
            b = self.get_queryset().get(pk=int(request.query_params.get("b", 0)))
        except (ValueError, ProcessVersion.DoesNotExist) as exc:
            raise DomainError("Choose two existing versions to compare.", code="not_found") from exc
        if a.process_id != b.process_id:
            raise DomainError("Both versions must belong to the same process.", code="different_process")
        try:
            return Response(services.compare_versions(a, b))
        except bpmn.BpmnError as exc:
            raise DomainError(str(exc), code="invalid_bpmn") from exc

    @action(detail=True)
    def parsed(self, request, pk=None):
        """Activities and lanes found in this model (used by the diff and the Activities tab)."""
        try:
            model = bpmn.parse(self.get_object().bpmn_xml)
        except bpmn.BpmnError as exc:
            raise DomainError(str(exc), code="invalid_bpmn") from exc
        return Response({"lanes": model.lanes, "tasks": [t.__dict__ for t in model.tasks], "sub_processes": model.sub_processes})


class ActivityViewSet(
    BranchScopedMixin,
    AuditedViewSetMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """L4 activities. Created/renamed only by syncing the approved To-Be model; enrichment is editable."""

    audit_entity = "activity"
    serializer_class = ActivitySerializer
    filterset_fields = ["process", "process__code", "automation", "traceable", "in_current_model", "lane", "system"]
    search_fields = ["task_id", "name", "system", "description"]

    queryset = Activity.objects.select_related("process__parent__parent", "handoff_to").prefetch_related("tasks")

    def get_queryset(self):
        qs = super().get_queryset()
        if value := self.request.query_params.get("domain"):
            qs = qs.filter(process_id__in=processes_in_domain(value))
        for param, field in (
            ("function", "process__parent__parent__code"),
            ("sub_function", "process__parent__code"),
        ):
            if value := self.request.query_params.get(param):
                qs = qs.filter(**{field: value})
        return qs

    def _label(self, instance):
        return instance.task_id

    def perform_update(self, serializer):
        super().perform_update(serializer)
        services.write_back_process(serializer.instance.process)  # the model shows the new details

    @action(detail=False)
    def heatmap(self, request):
        """Automation & traceability heat map rows (Activity automation map)."""
        qs = self.filter_queryset(self.get_queryset()).filter(in_current_model=True)
        rows = {}
        for a in qs:
            key = a.process.code
            row = rows.setdefault(
                key,
                {
                    "process": key,
                    "name": a.process.name,
                    "Manual": 0,
                    "Workflow": 0,
                    "Assisted": 0,
                    "Automated": 0,
                    "traceable": 0,
                    "total": 0,
                },
            )
            row[a.automation] += 1
            row["traceable"] += a.traceable
            row["total"] += 1
        return Response(list(rows.values()))


class LaneViewSet(BranchScopedMixin, AuditedViewSetMixin, viewsets.ModelViewSet):
    """Lanes (roles) of a process: synced from the BPMN model, and maintained here — add, rename, map, remove."""

    audit_entity = "lane"
    queryset = Lane.objects.select_related("process", "sub_job_family__job_family")
    serializer_class = LaneSerializer
    filterset_fields = ["process", "process__code", "sub_job_family", "is_external"]

    def perform_update(self, serializer):
        old = serializer.instance.name
        super().perform_update(serializer)
        lane = serializer.instance
        if lane.name != old:
            # keep activities and their L5 performers on the renamed role, and the swimlane in the model
            Activity.objects.filter(process=lane.process, lane=old).update(lane=lane.name, updated_at=timezone.now())
            Task.objects.filter(activity__process=lane.process, performer=old).update(performer=lane.name, updated_at=timezone.now())
            services.rename_lane_in_model(lane.process, old, lane.name)

    def perform_destroy(self, instance):
        if Activity.objects.filter(process=instance.process, lane=instance.name, in_current_model=True).exists():
            raise DomainError("Move the activities of this lane to another lane in the model first.", code="in_use")
        if Task.objects.filter(
            activity__process=instance.process, activity__in_current_model=True, performer__iexact=instance.name
        ).exists():
            raise DomainError("This role still performs L5 tasks. Give those tasks another performer first.", code="in_use")
        super().perform_destroy(instance)


class RiskViewSet(BranchScopedMixin, AuditedViewSetMixin, viewsets.ModelViewSet):
    audit_entity = "risk"
    queryset = Risk.objects.select_related("process")
    serializer_class = RiskSerializer
    filterset_fields = ["process", "process__code", "status", "control_type"]


class ProcessDocumentViewSet(BranchScopedMixin, AuditedViewSetMixin, viewsets.ModelViewSet):
    audit_entity = "document"
    queryset = ProcessDocument.objects.select_related("process")
    serializer_class = ProcessDocumentSerializer
    filterset_fields = ["process", "process__code"]


class TaskViewSet(BranchScopedMixin, AuditedViewSetMixin, viewsets.ModelViewSet):
    """L5 tasks of an L4 activity (standard v2.0: one performer, one system, one sitting)."""

    audit_entity = "task"
    branch_field = "activity__process"
    queryset = Task.objects.select_related("activity__process")
    serializer_class = TaskSerializer
    filterset_fields = ["activity", "activity__process__code", "is_control"]

    def _label(self, instance):
        return f"{instance.activity.task_id}.{instance.order:02d}"

    # every change to an L5 task is written to the activity in the working model
    def perform_create(self, serializer):
        super().perform_create(serializer)
        services.write_back_process(serializer.instance.activity.process)

    def perform_update(self, serializer):
        super().perform_update(serializer)
        services.write_back_process(serializer.instance.activity.process)

    def perform_destroy(self, instance):
        process = instance.activity.process
        super().perform_destroy(instance)
        services.write_back_process(process)

    @extend_schema(request=OpenApiTypes.OBJECT, responses=TaskSerializer(many=True))
    @action(detail=False, methods=["post"])
    def reorder(self, request):
        """Body: {"activity": id, "order": [task ids in the new order]}."""
        act = Activity.objects.select_related("process").filter(pk=request.data.get("activity")).first()
        if act is None:
            raise DomainError("Unknown activity.", code="not_found")
        require_write(request.user, act.process)
        order = request.data.get("order")
        if not isinstance(order, list) or not all(isinstance(i, int) or str(i).isdecimal() for i in order):
            raise DomainError("Send every task of the activity exactly once.", code="bad_order")
        ids = [int(i) for i in order]
        tasks = {t.pk: t for t in act.tasks.all()}
        if set(ids) != set(tasks):
            raise DomainError("Send every task of the activity exactly once.", code="bad_order")
        for i, pk in enumerate(ids, start=1):
            if tasks[pk].order != i:
                tasks[pk].order = i
                tasks[pk].save(update_fields=["order", "updated_at"])
        services.write_back_process(act.process)
        return Response(TaskSerializer(act.tasks.order_by("order"), many=True).data)


class MeasureViewSet(BranchScopedMixin, AuditedViewSetMixin, viewsets.ModelViewSet):
    """KPIs and SLAs of an L3 process."""

    audit_entity = "measure"
    queryset = ProcessMeasure.objects.select_related("process", "kpi")
    serializer_class = MeasureSerializer
    filterset_fields = ["process", "process__code", "kind"]


class WorkbookViewSet(viewsets.ViewSet):
    """Excel template of the modelling standard: download filled with your processes, or upload it back."""

    parser_classes = [MultiPartParser]

    @extend_schema(
        parameters=[OpenApiParameter("process", str, description="L3 codes, comma-separated (default: all you can see)")],
        responses={(200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"): OpenApiTypes.BINARY},
    )
    def list(self, request):
        from . import workbook

        codes = [c.strip() for c in (request.query_params.get("process") or "").split(",") if c.strip()]
        data = workbook.export_workbook(request.user, codes or None)
        name = f"Process-Hub_L3-L5_{'_'.join(codes) if codes and len(codes) <= 3 else 'register'}.xlsx"
        response = HttpResponse(data, content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        response["Content-Disposition"] = f'attachment; filename="{name}"'
        return response

    @extend_schema(
        request={"multipart/form-data": {"type": "object", "properties": {"file": {"type": "string", "format": "binary"}}}},
        responses=OpenApiTypes.OBJECT,
    )
    def create(self, request):
        from apps.core import audit

        from . import workbook

        _require_edit(request)
        f = request.FILES.get("file")
        if f is None:
            raise DomainError("Attach the .xlsx workbook as 'file'.", code="no_file")
        if f.size > 10 * 1024 * 1024:
            raise DomainError("The workbook is larger than 10 MB.", code="too_large")
        if not f.name.lower().endswith(".xlsx"):
            raise DomainError("Upload an .xlsx workbook (the Process Hub template).", code="bad_file")
        dry = str(request.query_params.get("dry_run", "")).lower() in {"1", "true", "yes"}

        def finish(result):
            if result["ok"] and not dry:
                u = result["updated"]
                audit.record(
                    request.user,
                    "import",
                    "workbook",
                    f.name[:60],
                    f"Imported L3–L5 workbook: {u['processes']} processes, {u['activities']} activities, {u['tasks']} tasks, {u['measures']} KPIs/SLAs",
                )
            return result

        return answer(request, workbook.import_steps(request.user, f, dry), finish, lambda result: 200 if result["ok"] else 400)


class SearchViewSet(viewsets.ViewSet):
    """Global search across the library (header search box)."""

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def list(self, request):
        q = (request.query_params.get("q") or "").strip()[:80]
        if len(q) < 2:
            return Response([])
        nodes = ProcessNode.objects.filter(Q(code__icontains=q) | Q(name__icontains=q))
        acts = Activity.objects.filter(Q(task_id__icontains=q) | Q(name__icontains=q), in_current_model=True).select_related("process")
        if (ids := access.visible_node_ids(request.user)) is not None:
            nodes, acts = nodes.filter(id__in=ids), acts.filter(process_id__in=ids)
        nodes, acts = nodes[:10], acts[:10]
        return Response(
            [{"type": "process", "code": n.code, "name": n.name, "level": n.level} for n in nodes]
            + [{"type": "activity", "code": a.task_id, "name": a.name, "process": a.process.code} for a in acts]
        )


class DocumentTemplateViewSet(AuditedViewSetMixin, viewsets.ModelViewSet):
    """
    Word templates of the organization for SOPs. Everyone signed in sees which can be chosen; administrators upload and
    keep them. Upload as a form: ``file`` (.docx), ``name``, ``description``.
    """

    audit_entity = "document_template"
    queryset = DocumentTemplate.objects.defer("file")
    serializer_class = DocumentTemplateSerializer
    permission_classes = [AdminWriteOrReadOnly]
    parser_classes = [JSONParser, MultiPartParser]
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        return qs if access.is_admin(self.request.user) else qs.filter(is_active=True)

    def perform_destroy(self, instance):
        documents.forget_template(instance, self.request.user)
        super().perform_destroy(instance)

    @extend_schema(responses={(200, "application/octet-stream"): OpenApiTypes.BINARY})
    @action(detail=True, permission_classes=[IsAdministrator])
    def download(self, request, pk=None):
        """The template as it was uploaded."""
        row = self.get_object()
        return documents.download(bytes(row.file), row.file_name)

    @extend_schema(responses={(200, "application/octet-stream"): OpenApiTypes.BINARY})
    @action(detail=False, permission_classes=[IsAdministrator])
    def starter(self, request):
        """A template with every placeholder in place, to adapt in Word."""
        from . import word_template

        return documents.download(word_template.starter(), "SOP_template_to_adapt.docx")

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=False)
    def choices(self, request):
        """What an SOP can be generated with, and the placeholders a Word template can hold."""
        return Response(documents.choices())
