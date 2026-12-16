from rest_framework import serializers

from apps.core.models import AuditEntry

from . import chain
from .models import ApprovalRequest, ApprovalStep


class ApprovalStepSerializer(serializers.ModelSerializer):
    level_label = serializers.CharField(source="get_level_display", read_only=True)

    class Meta:
        model = ApprovalStep
        fields = ["id", "order", "level", "level_label", "scope_label", "status", "decided_label", "decided_at", "comment"]
        read_only_fields = fields


class ApprovalRequestSerializer(serializers.ModelSerializer):
    steps = ApprovalStepSerializer(many=True, read_only=True)
    can_decide = serializers.SerializerMethodField()
    decide_hint = serializers.SerializerMethodField()
    current_step = serializers.SerializerMethodField()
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
            "decided_label",
            "decided_at",
            "decision_comment",
            "steps",
            "current_step",
            "can_decide",
            "decide_hint",
            "is_mine",
        ]
        read_only_fields = fields

    def _eval(self, obj) -> tuple[bool, str]:
        cache = self.context.setdefault("_can", {})
        if obj.pk not in cache:
            from apps.processes.models import ProcessVersion

            user = self.context["request"].user
            step = next((s for s in obj.steps.all() if s.status == ApprovalStep.Status.PENDING), None)
            version = ProcessVersion.objects.select_related("process").filter(pk=obj.entity_pk).first()
            cache[obj.pk] = chain.can_act(user, obj, step, version.process if version else None)
        return cache[obj.pk]

    def get_can_decide(self, obj) -> bool:
        return self._eval(obj)[0]

    def get_decide_hint(self, obj) -> str:
        return self._eval(obj)[1]

    def get_current_step(self, obj) -> int | None:
        step = next((s for s in obj.steps.all() if s.status == ApprovalStep.Status.PENDING), None)
        return step.order if step else None

    def get_is_mine(self, obj) -> bool:
        return obj.submitted_by_id == self.context["request"].user.pk


class DecisionSerializer(serializers.Serializer):
    comment = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")


class AuditEntrySerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditEntry
        fields = ["id", "at", "actor_label", "action", "entity_type", "entity_id", "process_code", "summary", "changes"]
