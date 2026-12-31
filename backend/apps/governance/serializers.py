from rest_framework import serializers

from apps.core.config import CHANGE_CLASSES
from apps.core.models import AuditEntry
from apps.processes.models import ProcessNode

from . import chain, workflows
from .models import ApprovalRequest, ApprovalStep, ApprovalWorkflow


class ApprovalStepSerializer(serializers.ModelSerializer):
    level_label = serializers.CharField(source="get_level_display", read_only=True)
    votes = serializers.SerializerMethodField(help_text="Approvals given so far in a step that needs everybody named")

    class Meta:
        model = ApprovalStep
        fields = [
            "id",
            "order",
            "level",
            "level_label",
            "name",
            "scope_label",
            "rule",
            "due_days",
            "started_at",
            "status",
            "votes",
            "decided_label",
            "decided_at",
            "comment",
        ]
        read_only_fields = fields

    def get_votes(self, obj) -> list[dict]:
        return [{k: v.get(k, "") for k in ("label", "at", "comment")} for v in obj.votes or []]


class ApprovalRequestSerializer(serializers.ModelSerializer):
    steps = ApprovalStepSerializer(many=True, read_only=True)
    can_decide = serializers.SerializerMethodField()
    decide_hint = serializers.SerializerMethodField()
    current_step = serializers.SerializerMethodField()
    waiting_for = serializers.SerializerMethodField(help_text="Names of the people whose decision is awaited")
    is_mine = serializers.SerializerMethodField()

    class Meta:
        model = ApprovalRequest
        fields = [
            "id",
            "entity_type",
            "entity_pk",
            "entity_label",
            "process_code",
            "title",
            "summary",
            "status",
            "submitted_label",
            "submitted_at",
            "submit_comment",
            "change_class",
            "workflow_name",
            "decided_label",
            "decided_at",
            "decision_comment",
            "steps",
            "current_step",
            "waiting_for",
            "can_decide",
            "decide_hint",
            "is_mine",
        ]
        read_only_fields = fields

    def _people(self) -> chain.Directory:
        """One directory and one look-up of the processes for the whole list."""
        ctx = self.context
        if "_directory" not in ctx:
            ctx["_directory"] = chain.Directory()
            ctx["_processes"] = {n.code: n for n in ctx["_directory"].nodes.values()}
        return ctx["_directory"]

    def _eval(self, obj) -> tuple[bool, str]:
        cache = self.context.setdefault("_can", {})
        if obj.pk not in cache:
            d = self._people()
            process = self.context["_processes"].get(obj.process_code)
            cache[obj.pk] = chain.can_act(self.context["request"].user, obj, chain.current_step(obj), process, d)
        return cache[obj.pk]

    def get_can_decide(self, obj) -> bool:
        return self._eval(obj)[0]

    def get_decide_hint(self, obj) -> str:
        return self._eval(obj)[1]

    def get_current_step(self, obj) -> int | None:
        step = chain.current_step(obj)
        return step.order if step else None

    def get_waiting_for(self, obj) -> list[str]:
        step = chain.current_step(obj) if obj.status == ApprovalRequest.Status.PENDING else None
        if step is None:
            return []
        d = self._people()
        process = self.context["_processes"].get(obj.process_code)
        return d.names_of(chain.awaited(obj, step, process, d))

    def get_is_mine(self, obj) -> bool:
        return obj.submitted_by_id == self.context["request"].user.pk


class WorkflowSerializer(serializers.ModelSerializer):
    nodes = serializers.SlugRelatedField(slug_field="code", many=True, required=False, queryset=ProcessNode.objects.all())
    pending = serializers.IntegerField(read_only=True, default=0, help_text="Requests under way that started with it")

    class Meta:
        model = ApprovalWorkflow
        fields = ["id", "name", "description", "steps", "change_classes", "kinds", "nodes", "is_active", "is_default", "order", "pending"]

        extra_kwargs = {"is_default": {"validators": []}}  # the view moves the default from one to the other
        validators = []

    def validate_name(self, value):
        value = " ".join(value.split())
        if ApprovalWorkflow.objects.filter(name__iexact=value).exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError("Another workflow has this name.")
        return value

    def validate_steps(self, value):
        try:
            return workflows.clean_steps(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def _subset(self, value, allowed, what):
        if not isinstance(value, list) or any(v not in allowed for v in value):
            raise serializers.ValidationError(f"Choose {what} from {', '.join(allowed)}.")
        chosen = [v for v in allowed if v in value]
        return [] if len(chosen) == len(allowed) else chosen  # all of them = no restriction

    def validate_change_classes(self, value):
        return self._subset(value, CHANGE_CLASSES, "change classes")

    def validate_kinds(self, value):
        return self._subset(value, workflows.KINDS, "models")

    def validate(self, attrs):
        merged = {k: attrs.get(k, getattr(self.instance, k, None)) for k in ("is_active", "is_default")}
        if merged["is_active"] is None:
            merged["is_active"] = True
        if merged["is_default"] and not merged["is_active"]:
            raise serializers.ValidationError(
                {"is_active": "The default workflow cannot be switched off. Make another one the default first."}
            )
        if self.instance and self.instance.is_default and attrs.get("is_default") is False:
            raise serializers.ValidationError({"is_default": "Make another workflow the default instead."})
        return attrs


class DecisionSerializer(serializers.Serializer):
    comment = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")


class PreviewSerializer(serializers.Serializer):
    process = serializers.SlugRelatedField(slug_field="code", queryset=ProcessNode.objects.filter(level=3))
    steps = serializers.JSONField()


class AuditEntrySerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditEntry
        fields = ["id", "at", "actor_label", "action", "entity_type", "entity_id", "process_code", "summary", "changes"]
