import re

from rest_framework import serializers

from apps.core.config import code_rule, reference_names

from . import access, bpmn, scoring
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


def model_summary(process) -> dict:
    """Live As-Is and To-Be versions plus any open draft — the 'versions at a glance' of a process."""
    out: dict = {"as_is": None, "to_be": None, "open": []}
    for v in sorted(process.versions.all(), key=lambda x: x.created_at):
        item = {"id": v.pk, "version": v.version, "status": v.status, "approved_at": v.approved_at}
        if v.status == ProcessVersion.Status.APPROVED:
            out["as_is" if v.kind == ProcessVersion.Kind.AS_IS else "to_be"] = item
        elif v.status in (ProcessVersion.Status.DRAFT, ProcessVersion.Status.IN_REVIEW):
            out["open"].append({**item, "kind": v.kind})
    return out


def _user(serializer):
    request = serializer.context.get("request")
    return getattr(request, "user", None)


def _sequences(serializer, process) -> dict[int, str]:
    """The numbers of the activities of a process, looked up once for each process of a list."""
    from . import standard

    known = serializer.context.setdefault("_sequences", {})
    if process.pk not in known:
        known[process.pk] = standard.sequence_map(list(process.activities.filter(in_current_model=True).order_by("order", "task_id")))
    return known[process.pk]


def _task_ids(process) -> set[str]:
    return set(process.activities.values_list("task_id", flat=True)) if process else set()


class ProcessNodeTreeSerializer(serializers.ModelSerializer):
    child_count = serializers.IntegerField(read_only=True, default=0)
    activity_count = serializers.IntegerField(read_only=True, default=0)
    detailed = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()

    class Meta:
        model = ProcessNode
        fields = [
            "detailed",
            "id",
            "code",
            "level",
            "parent",
            "name",
            "status",
            "order",
            "number",
            "owner",
            "child_count",
            "activity_count",
            "can_edit",
        ]

    def get_can_edit(self, obj) -> bool:
        user = _user(self)
        return bool(user and access.can_write_node(user, obj))

    def get_detailed(self, obj) -> bool:
        """L3 only: the L4 / L5 detailing has started (a model version exists)."""
        return obj.level == 3 and bool(getattr(obj, "version_count", 0))


class ProcessLinkField(serializers.SlugRelatedField):
    """Previous / next processes as L3 codes."""

    def get_queryset(self):
        return ProcessNode.objects.filter(level=3)


class ProcessNodeSerializer(serializers.ModelSerializer):
    next_processes = ProcessLinkField(slug_field="code", many=True, required=False)
    previous_processes = serializers.SerializerMethodField()
    previous_input = serializers.ListField(
        child=serializers.CharField(max_length=20), required=False, write_only=True, help_text="Previous L3 process codes"
    )
    links = serializers.SerializerMethodField()
    profile = serializers.SerializerMethodField()
    stage = serializers.SerializerMethodField()
    models = serializers.SerializerMethodField()
    can_delete = serializers.SerializerMethodField()
    parent_code = serializers.CharField(source="parent.code", read_only=True, default=None)
    path = serializers.SerializerMethodField()
    counts = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()
    priority = serializers.SerializerMethodField()
    governance = serializers.SerializerMethodField()
    to_be_outline = serializers.SerializerMethodField(help_text="The TO-BE activities as [{title, from, steps}]")

    class Meta:
        model = ProcessNode
        fields = [
            "id",
            "code",
            "level",
            "parent",
            "parent_code",
            "path",
            "name",
            "description",
            "owner",
            "status",
            "order",
            "number",
            "scope_exclusion",
            "start_trigger",
            "outcome",
            "next_processes",
            "previous_processes",
            "previous_input",
            "previous_note",
            "next_note",
            "links",
            "sme",
            "job_family",
            "sub_job_family",
            "entities",
            "domains",
            "max_level",
            "in_projects",
            "delivery_location",
            "to_be_activities",
            "to_be_outline",
            "source_name",
            "policies",
            "systems",
            "automation_level",
            "frequency",
            "volume",
            "scores",
            "priority",
            "governance",
            "profile",
            "stage",
            "counts",
            "can_edit",
            "can_delete",
            "models",
            "updated_at",
        ]
        read_only_fields = ["id", "updated_at", "source_name"]
        extra_kwargs = {
            "name": {"min_length": 3},
            "description": {"max_length": 4000},
            "to_be_activities": {"max_length": 8000},
        }

    def get_can_edit(self, obj) -> bool:
        user = _user(self)
        return bool(user and access.can_write_node(user, obj))

    def get_can_delete(self, obj) -> bool:
        user = _user(self)
        return bool(user and access.can_delete_node(user, obj) and not obj.children.exists() and not obj.versions.exists())

    def get_models(self, obj) -> dict | None:
        return model_summary(obj) if obj.level == 3 else None

    def get_to_be_outline(self, obj) -> list[dict]:
        from .activity_list import outline

        return outline(obj.to_be_activities)

    def get_priority(self, obj) -> dict | None:
        return obj.priority if obj.level == 3 else None

    def get_governance(self, obj) -> dict | None:
        from . import standard

        return standard.governance(obj) if obj.level == 3 and obj.pk else None

    def create(self, validated):
        prev = validated.pop("previous_input", None)
        obj = super().create(validated)
        if prev is not None:
            obj.previous_processes.set(prev)
        return obj

    def update(self, instance, validated):
        prev = validated.pop("previous_input", None)
        obj = super().update(instance, validated)
        if prev is not None:
            obj.previous_processes.set(prev)
        return obj

    def get_previous_processes(self, obj) -> list[str]:
        return list(obj.previous_processes.values_list("code", flat=True)) if obj.level == 3 else []

    def get_links(self, obj) -> dict | None:
        if obj.level != 3:
            return None

        def row(n):
            return {"code": n.code, "name": n.name}

        return {"previous": [row(n) for n in obj.previous_processes.all()], "next": [row(n) for n in obj.next_processes.all()]}

    def get_profile(self, obj) -> dict | None:
        from . import standard

        return standard.profile(obj) if obj.level == 3 else None

    def get_stage(self, obj) -> dict | None:
        from . import standard

        return standard.stage(obj) if obj.level == 3 and obj.pk else None

    def get_path(self, obj) -> list[dict]:
        return [{"code": n.code, "name": n.name, "level": n.level} for n in obj.ancestors()]

    def get_counts(self, obj) -> dict:
        if obj.level != 3:
            return {"children": obj.children.count()}
        from .models import Task

        return {
            "detailed": int(obj.versions.exists()),
            "activities": obj.activities.filter(in_current_model=True).count(),
            "tasks": Task.objects.filter(activity__process=obj, activity__in_current_model=True).count(),
            "measures": obj.measures.count(),
            "versions": obj.versions.count(),
            "risks": obj.risks.count(),
            "documents": obj.documents.count(),
        }

    def validate(self, attrs):
        from apps.hcm.models import BusinessUnit, JobFamily, SubJobFamily

        from . import standard

        if self.instance:
            # identity is fixed once created: codes are referenced by KPIs, services and history
            for field in ("code", "level"):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise serializers.ValidationError({field: f"The {field} cannot be changed after creation."})
        level = attrs.get("level", getattr(self.instance, "level", None))
        parent = attrs.get("parent", getattr(self.instance, "parent", None))
        code = attrs.get("code", getattr(self.instance, "code", ""))
        errors: dict[str, str] = {}
        if level == 1 and parent is not None:
            errors["parent"] = "An L1 function has no parent."
        elif level and level > 1 and (parent is None or parent.level != level - 1):
            errors["parent"] = f"An L{level} node must sit under an L{level - 1} node."
        if level is not None and code and not self.instance:
            pattern, hint = code_rule(level)
            if not re.fullmatch(pattern, code):
                errors["code"] = f"Use {hint}."
        if attrs.get("max_level") and attrs["max_level"] not in standard.MAX_LEVELS:
            errors["max_level"] = f"Choose one of: {', '.join(standard.MAX_LEVELS)}."
        systems = attrs.get("systems")
        if systems and (known_systems := reference_names("system")):
            unknown_systems = [x.strip() for x in systems.split(",") if x.strip() and x.strip() not in known_systems]
            if unknown_systems:
                errors["systems"] = f"Not in the executing systems list (Reference data): {', '.join(unknown_systems)}."
        nxt = attrs.get("next_processes")
        if nxt and self.instance and any(n.pk == self.instance.pk for n in nxt):
            errors["next_processes"] = "A process cannot hand over to itself."
        if "previous_input" in attrs:
            codes = attrs["previous_input"]
            found = list(ProcessNode.objects.filter(level=3, code__in=codes))
            if missing_codes := sorted(set(codes) - {n.code for n in found}):
                errors["previous_input"] = f"Unknown process(es): {', '.join(missing_codes)}."
            elif self.instance and any(n.pk == self.instance.pk for n in found):
                errors["previous_input"] = "A process cannot follow itself."
            attrs["previous_input"] = found
        owner = attrs.get("owner", getattr(self.instance, "owner", "")) or ""
        sme = attrs.get("sme", getattr(self.instance, "sme", "")) or ""
        if ("owner" in attrs or "sme" in attrs) and owner.strip() and owner.strip().lower() == sme.strip().lower():
            errors["sme"] = "The Process SME (group coordinator) must be a different person from the Process Owner."
        l3_fields = (
            "scope_exclusion",
            "start_trigger",
            "outcome",
            "sme",
            "entities",
            "domains",
            "max_level",
            "in_projects",
            "delivery_location",
            "to_be_activities",
            "policies",
            "systems",
            "automation_level",
            "frequency",
            "volume",
            "scores",
            "next_processes",
        )
        if level != 3:
            if l3_only := [f for f in l3_fields if attrs.get(f) not in (None, "", [], {})]:
                errors[l3_only[0]] = "Only L3 processes carry process attributes."
            if level == 1 and (attrs.get("job_family") or attrs.get("sub_job_family")):
                errors["job_family"] = "Job families are set on sub-functions and processes."
        if level != 1 and attrs.get("number") is not None:
            errors["number"] = "Only L1 functions carry a function number."
        for field, model, label in (("entities", BusinessUnit, "entity"), ("domains", None, "domain")):
            values = attrs.get(field)
            if values is None:
                continue
            if not isinstance(values, list) or not all(isinstance(v, str) for v in values):
                errors[field] = f"Choose {label} codes from the list."
                continue
            known = (
                set(model.objects.values_list("code", flat=True)) if model else {c for c, active in _reference_codes("domain") if active}
            )
            if unknown := [v for v in values if v not in known]:
                errors[field] = f"Unknown {label}(s): {', '.join(unknown)}. Allowed: {', '.join(sorted(known))}."
            elif len(set(values)) != len(values):
                errors[field] = f"Each {label} only once."
        if (problems := scoring.errors(attrs.get("scores"))) and "scores" in attrs:
            errors["scores"] = problems[0]
        elif "scores" in attrs:
            attrs["scores"] = scoring.clean(attrs.get("scores") or {})
        jf = attrs.get("job_family", getattr(self.instance, "job_family", ""))
        sjf = attrs.get("sub_job_family", getattr(self.instance, "sub_job_family", ""))
        if "job_family" in attrs and jf and not JobFamily.objects.filter(name=jf).exists():
            errors["job_family"] = "Choose a job family from the job architecture (HCM)."
        if "sub_job_family" in attrs and sjf:
            match = SubJobFamily.objects.filter(name=sjf).select_related("job_family").first()
            if not match:
                errors["sub_job_family"] = "Choose a sub job family from the job architecture (HCM)."
            elif jf and match.job_family.name != jf:
                errors["sub_job_family"] = f"{sjf} belongs to the {match.job_family.name} job family, not {jf}."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


def _reference_codes(category: str) -> list[tuple[str, bool]]:
    from apps.core.models import ReferenceItem

    return list(ReferenceItem.objects.filter(category=category).values_list("code", "is_active"))


class ProcessVersionListSerializer(serializers.ModelSerializer):
    process_code = serializers.CharField(source="process.code", read_only=True)
    based_on_label = serializers.SerializerMethodField()

    class Meta:
        model = ProcessVersion
        fields = [
            "id",
            "process",
            "process_code",
            "kind",
            "version",
            "status",
            "note",
            "based_on",
            "based_on_label",
            "approved_by",
            "approved_at",
            "created_at",
            "updated_at",
        ]

    def get_based_on_label(self, obj) -> str | None:
        return f"{obj.based_on.kind} v{obj.based_on.version}" if obj.based_on else None


class ProcessVersionDetailSerializer(ProcessVersionListSerializer):
    class Meta(ProcessVersionListSerializer.Meta):
        fields = ProcessVersionListSerializer.Meta.fields + ["bpmn_xml"]


class ProcessVersionCreateSerializer(serializers.ModelSerializer):
    """Upload / import a BPMN 2.0 model as a new Draft version."""

    class Meta:
        model = ProcessVersion
        fields = ["id", "process", "kind", "version", "note", "bpmn_xml", "status"]
        read_only_fields = ["id", "status"]
        validators: list = []  # uniqueness is checked below with a clearer message

    def validate_version(self, value):
        if not re.fullmatch(r"\d{1,3}\.\d{1,3}", value):
            raise serializers.ValidationError("Use major.minor, e.g. 1.0 or 2.1.")
        return value

    def validate_bpmn_xml(self, value):
        from .bpmn_file import prepare

        try:
            value, _drawn = prepare(value)
        except bpmn.BpmnError as exc:
            raise serializers.ValidationError(str(exc)) from exc
        return value

    def validate(self, attrs):
        process = attrs["process"]
        if process.level != 3:
            raise serializers.ValidationError({"process": "Models belong to an L3 process."})
        if process.versions.filter(kind=attrs["kind"], version=attrs["version"]).exists():
            raise serializers.ValidationError({"version": f"{attrs['kind']} v{attrs['version']} already exists for {process.code}."})
        if process.versions.filter(kind=attrs["kind"], status__in=["Draft", "In review"]).exists():
            raise serializers.ValidationError(
                {"kind": f"{process.code} already has an open {attrs['kind']} draft — edit that one instead."}
            )
        return attrs


class LaneRenameSerializer(serializers.Serializer):
    # "from" is a Python keyword, so the field is declared below
    to = serializers.CharField(max_length=150)

    def get_fields(self):
        fields = super().get_fields()
        fields["from"] = serializers.CharField(max_length=150)
        return fields


class BpmnSaveSerializer(serializers.Serializer):
    bpmn_xml = serializers.CharField(max_length=2 * 1024 * 1024, trim_whitespace=False)
    lane_renames = LaneRenameSerializer(many=True, required=False)
    base_xml = serializers.CharField(
        max_length=2 * 1024 * 1024,
        trim_whitespace=False,
        required=False,
        allow_blank=True,
        help_text="The model the editor started from: only details changed since it are written to the activities.",
    )


class NewDraftSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=500, required=False, allow_blank=True)


class TaskViewSerializer(serializers.Serializer):
    """A BPMN model in, its Tasks (L5) view out: the tasks in place of the activities."""

    bpmn_xml = serializers.CharField(max_length=2 * 1024 * 1024, trim_whitespace=False)
    kept = serializers.ListField(child=serializers.CharField(), read_only=True, help_text="Activities without tasks, shown as such")


class TaskSerializer(serializers.ModelSerializer):
    """L5 task — ten attributes (standard v2.0): sequence, description, performer, system screen, transaction,
    form, validation rules, evidence, escalation rule, frequency."""

    sequence = serializers.SerializerMethodField()
    activity_task_id = serializers.CharField(source="activity.task_id", read_only=True)
    process_code = serializers.CharField(source="activity.process.code", read_only=True)

    class Meta:
        model = Task
        fields = [
            "id",
            "activity",
            "activity_task_id",
            "process_code",
            "order",
            "sequence",
            "description",
            "performer",
            "system_screen",
            "transaction",
            "form_used",
            "validation_rules",
            "evidence_retained",
            "escalation_rule",
            "frequency",
            "is_control",
            "may_wait",
            "bpmn_type",
            "element_id",
            "updated_at",
        ]
        read_only_fields = ["id", "element_id", "updated_at"]

    def validate_bpmn_type(self, value):
        from .l5_diagram import L5_TYPES

        if value and value not in L5_TYPES:
            raise serializers.ValidationError(f"Use one of: {', '.join(L5_TYPES)} — or leave it empty.")
        return value

    def get_sequence(self, obj) -> str:
        seq = _sequences(self, obj.activity.process).get(obj.activity_id, "??")
        return f"{seq}.{obj.order:02d}"

    def validate_description(self, value):
        from apps.core.config import get_settings, word_list

        cfg = get_settings()["standard"]
        value = " ".join(value.split())
        if len(value) < 5:
            raise serializers.ValidationError("Describe the task: imperative verb + object + qualifier.")
        words = re.findall(r"[\w'’/-]+", value)
        if len(words) > cfg["task_max_words"]:
            raise serializers.ValidationError(f"Up to {cfg['task_max_words']} words — one action per task ({len(words)} now).")
        low = value.lower()
        for bad in word_list(cfg["forbidden_task_starts"]):
            if low.startswith(bad.lower()):
                raise serializers.ValidationError(f'Describe the work, not the screen: do not start with "{bad}".')
        return value

    def validate(self, attrs):
        get = lambda f: attrs.get(f, getattr(self.instance, f, "") if self.instance else "")  # noqa: E731
        errors = {}
        activity = attrs.get("activity", getattr(self.instance, "activity", None))
        if activity is not None and not activity.in_current_model:
            errors["activity"] = "This activity is no longer in the current model."
        if get("is_control") and not str(get("evidence_retained")).strip():
            errors["evidence_retained"] = "Name the evidence retained for a control task."
        if get("may_wait") and not str(get("escalation_rule")).strip():
            errors["escalation_rule"] = "Give an escalation rule wherever someone can wait."
        freq = attrs.get("frequency")
        if freq and (allowed := reference_names("frequency")) and freq not in allowed:
            errors["frequency"] = f"Choose one of: {', '.join(sorted(allowed))}."
        order = attrs.get("order")
        if order is not None and not 1 <= order <= 99:
            errors["order"] = "Between 1 and 99."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


class MeasureSerializer(serializers.ModelSerializer):
    process_code = serializers.CharField(source="process.code", read_only=True)
    kpi = serializers.SerializerMethodField(help_text="Code of the KPI in the Enterprise KPI library")

    def get_kpi(self, obj) -> str:
        entry = getattr(obj, "kpi", None)
        return entry.code if entry else ""

    class Meta:
        model = ProcessMeasure
        fields = [
            "id",
            "kpi",
            "process",
            "process_code",
            "kind",
            "name",
            "target",
            "unit",
            "data_source",
            "frequency",
            "order",
            "updated_at",
        ]
        read_only_fields = ["id", "updated_at"]

    def validate(self, attrs):
        process = attrs.get("process", getattr(self.instance, "process", None))
        kind = attrs.get("kind", getattr(self.instance, "kind", "KPI"))
        errors = {}
        if process is not None and process.level != 3:
            errors["process"] = "KPIs and SLAs belong to an L3 process."
        target = attrs.get("target", getattr(self.instance, "target", "") if self.instance else "")
        if kind == "KPI" and not str(target).strip():
            # Process profile: "key measures with target values and measurement frequency"
            errors["target"] = "A KPI needs a target value."
        freq = attrs.get("frequency")
        if freq and (allowed := reference_names("frequency")) and freq not in allowed:
            errors["frequency"] = f"Choose one of: {', '.join(sorted(allowed))}."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


class ActivitySerializer(serializers.ModelSerializer):
    process_code = serializers.CharField(source="process.code", read_only=True)
    automation_locked = serializers.BooleanField(read_only=True)
    sequence = serializers.SerializerMethodField()
    task_count = serializers.SerializerMethodField()
    handoff_to = serializers.SlugRelatedField(
        slug_field="code", queryset=ProcessNode.objects.filter(level=3), allow_null=True, required=False
    )

    class Meta:
        model = Activity
        fields = [
            "id",
            "process",
            "process_code",
            "task_id",
            "name",
            "bpmn_type",
            "lane",
            "parent_task",
            "parent_name",
            "order",
            "system",
            "automation",
            "automation_locked",
            "traceable",
            "steps",
            "data_in",
            "data_out",
            "in_current_model",
            "sequence",
            "description",
            "sla",
            "control_point",
            "decision_point",
            "decision_exits",
            "handoff_to",
            "task_count",
        ]
        # identity comes from the BPMN model and is not editable here
        read_only_fields = [
            "id",
            "process",
            "task_id",
            "name",
            "bpmn_type",
            "lane",
            "parent_task",
            "parent_name",
            "order",
            "in_current_model",
        ]

    def get_sequence(self, obj) -> str:
        return _sequences(self, obj.process).get(obj.pk, "—")

    def get_task_count(self, obj) -> int:
        return len(obj.tasks.all())

    def validate(self, attrs):
        errors = {}
        cp = attrs.get("control_point", "").strip()
        if cp and not cp.lower().startswith("control:"):
            errors["control_point"] = 'Write it as "Control: " + what is verified, e.g. Control: rate matches approved SCR.'
        dp = attrs.get("decision_point", "").strip()
        if dp and not dp.endswith("?"):
            errors["decision_point"] = "Write the decision as a question ending with “?”, e.g. Is amount within authority?"
        exits = attrs.get("decision_exits", getattr(self.instance, "decision_exits", "") if self.instance else "")
        if dp and not str(exits).strip():
            errors["decision_exits"] = "Name the exits of the decision, e.g. Yes → 05; No → 07."
        if self.instance and attrs.get("handoff_to") is not None and attrs["handoff_to"].pk == self.instance.process_id:
            errors["handoff_to"] = "Hand-offs go to another process."
        if errors:
            raise serializers.ValidationError(errors)
        if (
            attrs.get("system", "").strip() == ""
            and attrs.get("automation", getattr(self.instance, "automation", "")) in {"Assisted", "Automated"}
            and "system" in attrs
        ):
            raise serializers.ValidationError({"system": "Assisted and automated activities must name the system that runs them."})
        forced = Activity.FORCED_AUTOMATION.get(self.instance.bpmn_type) if self.instance else None
        if forced and attrs.get("automation") and attrs["automation"] != forced:
            raise serializers.ValidationError(
                {"automation": f"A BPMN {self.instance.bpmn_type} is always {forced}. Change the task type in the model instead."}
            )
        return attrs


class LaneSerializer(serializers.ModelSerializer):
    sub_job_family_name = serializers.CharField(source="sub_job_family.name", read_only=True, default=None)
    job_family = serializers.CharField(source="sub_job_family.job_family_id", read_only=True, default=None)
    job_family_name = serializers.CharField(source="sub_job_family.job_family.name", read_only=True, default=None)
    activity_count = serializers.SerializerMethodField()

    class Meta:
        model = Lane
        fields = [
            "id",
            "process",
            "name",
            "sub_job_family",
            "sub_job_family_name",
            "job_family",
            "job_family_name",
            "is_external",
            "order",
            "in_model",
            "activity_count",
            "task_count",
        ]
        read_only_fields = ["id", "in_model"]

    def get_activity_count(self, obj) -> int:
        return obj.process.activities.filter(lane__iexact=obj.name, in_current_model=True).count()

    task_count = serializers.SerializerMethodField()

    def get_task_count(self, obj) -> int:
        return Task.objects.filter(activity__process=obj.process, activity__in_current_model=True, performer__iexact=obj.name).count()

    def validate_name(self, value):
        value = " ".join(value.split())
        if len(value) < 2:
            raise serializers.ValidationError("Name the role (job function), e.g. AP Accountant.")
        return value

    def validate(self, attrs):
        process = attrs.get("process", getattr(self.instance, "process", None))
        if self.instance and "process" in attrs and attrs["process"] != self.instance.process:
            raise serializers.ValidationError({"process": "A lane cannot move to another process."})
        if process is not None and process.level != 3:
            raise serializers.ValidationError({"process": "Lanes belong to an L3 process."})
        name = attrs.get("name")
        if name and process is not None:
            clash = Lane.objects.filter(process=process, name__iexact=name)
            if self.instance:
                clash = clash.exclude(pk=self.instance.pk)
            if clash.exists():
                raise serializers.ValidationError({"name": "This process already has a lane with that name."})
        external = attrs.get("is_external", getattr(self.instance, "is_external", False))
        if external and attrs.get("sub_job_family"):
            raise serializers.ValidationError("An external lane cannot map to an internal sub job family.")
        return attrs


class RiskSerializer(serializers.ModelSerializer):
    rating = serializers.IntegerField(read_only=True)

    def validate_risk_id(self, value):
        if not re.fullmatch(r"R-[A-Z0-9-]{2,26}", value):
            raise serializers.ValidationError("Use R-<process>-nn, e.g. R-030-04.")
        return value

    def validate(self, attrs):
        process = attrs.get("process", getattr(self.instance, "process", None))
        errors = {}
        if process and process.level != 3:
            errors["process"] = "Risks belong to an L3 process."
        step = attrs.get("step")
        if step and step not in _task_ids(process):
            errors["step"] = f"{step} is not an activity of {process.code}."
        if not (attrs.get("title") or getattr(self.instance, "title", "")).strip():
            errors["title"] = "Describe the risk."
        ctype = attrs.get("control_type")
        if ctype and (allowed := reference_names("control_type")) and ctype not in allowed:
            errors["control_type"] = f"Choose one of: {', '.join(sorted(allowed))}."
        if attrs.get("status") == "Mitigated" and not (attrs.get("control") or getattr(self.instance, "control", "")):
            errors["control"] = "A mitigated risk needs the control that mitigates it."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs

    class Meta:
        model = Risk
        fields = [
            "id",
            "process",
            "risk_id",
            "title",
            "step",
            "owner",
            "likelihood",
            "impact",
            "rating",
            "control",
            "control_type",
            "status",
        ]


class ProcessDocumentSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProcessDocument
        fields = ["id", "process", "doc_id", "title", "doc_type", "version", "url", "step", "owner"]

    def validate_url(self, value):
        if value and not value.startswith("https://"):
            raise serializers.ValidationError("Only https:// links are allowed.")
        return value

    def validate(self, attrs):
        process = attrs.get("process", getattr(self.instance, "process", None))
        step = attrs.get("step")
        errors = {}
        if step and step not in _task_ids(process):
            errors["step"] = f"{step} is not an activity of {process.code}."
        dtype = attrs.get("doc_type")
        if dtype and (allowed := reference_names("document_type")) and dtype not in allowed:
            errors["doc_type"] = f"Choose one of: {', '.join(sorted(allowed))}."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


class DocumentTemplateSerializer(serializers.ModelSerializer):
    """``file`` is written only: a list of templates never carries the files."""

    file = serializers.FileField(write_only=True, required=False)

    class Meta:
        model = DocumentTemplate
        fields = ["id", "name", "description", "file", "file_name", "size", "placeholders", "notes", "is_active", "updated_at"]
        read_only_fields = ["file_name", "size", "placeholders", "notes", "updated_at"]

    def validate_name(self, value):
        value = " ".join(value.split())
        if DocumentTemplate.objects.filter(name__iexact=value).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError("Another template has this name.")
        return value

    def validate(self, attrs):
        from . import word_template

        upload = attrs.pop("file", None)
        if "is_active" not in self.initial_data:  # a form without the box would read as switched off
            attrs["is_active"] = self.instance.is_active if self.instance else True
        if upload is None:
            if self.instance is None:
                raise serializers.ValidationError({"file": "Attach the Word template (.docx)."})
            return attrs
        if not upload.name.lower().endswith(".docx"):
            raise serializers.ValidationError({"file": "Upload a Word document (.docx)."})
        if upload.size > word_template.MAX_FILE:
            raise serializers.ValidationError({"file": "The template is larger than 5 MB."})
        blob = upload.read()
        found = word_template.inspect(blob)
        name = re.sub(r"[^A-Za-z0-9._ ()-]+", "_", upload.name)[-200:]
        return attrs | {
            "file": blob,
            "file_name": name,
            "size": len(blob),
            "placeholders": found["fields"] + found["sections"],
            "notes": found["notes"],
        }
