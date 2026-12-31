from django.conf import settings
from django.db import models

from apps.core.models import TimeStampedModel


class ApprovalWorkflow(TimeStampedModel):
    """
    A named approval workflow, kept by administrators. ``steps`` is an ordered list of
    {level, name, people: [user ids], rule: one | all, due_days}; see ``chain`` for the levels.
    Empty ``change_classes`` / ``kinds`` / ``nodes`` = no restriction.
    """

    name = models.CharField(max_length=120, unique=True)
    description = models.CharField(max_length=300, blank=True)
    steps = models.JSONField(default=list)
    change_classes = models.JSONField(default=list, blank=True)
    kinds = models.JSONField(default=list, blank=True, help_text="As-Is / To-Be; empty = both")
    nodes = models.ManyToManyField("processes.ProcessNode", blank=True, related_name="approval_workflows")
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(default=False, help_text="Used when no other workflow fits")
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["is_default"], condition=models.Q(is_default=True), name="one_default_workflow")]

    def __str__(self) -> str:
        return self.name


class ApprovalRequest(models.Model):
    """Maker-checker request. The checker can never be the maker."""

    class EntityType(models.TextChoices):
        PROCESS_VERSION = "process_version", "Process model version"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        WITHDRAWN = "withdrawn", "Withdrawn"

    entity_type = models.CharField(max_length=30, choices=EntityType.choices)
    entity_pk = models.PositiveIntegerField()
    entity_label = models.CharField(max_length=200)
    process_code = models.CharField(max_length=20, blank=True, db_index=True)
    title = models.CharField(max_length=250)
    summary = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    submitted_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="approval_requests")
    submitted_label = models.CharField(max_length=150, blank=True)
    submitted_at = models.DateTimeField(auto_now_add=True)
    submit_comment = models.TextField(blank=True)
    change_class = models.CharField(
        max_length=12,
        default="major",
        help_text="editorial / minor / major / structural — decides which workflows can be used",
    )
    workflow = models.ForeignKey(ApprovalWorkflow, null=True, blank=True, on_delete=models.SET_NULL, related_name="requests")
    workflow_name = models.CharField(max_length=120, blank=True, help_text="As it was called when the request was made")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="approval_decisions"
    )
    decided_label = models.CharField(max_length=150, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_comment = models.TextField(blank=True)

    class Meta:
        ordering = ["-submitted_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["entity_type", "entity_pk"], condition=models.Q(status="pending"), name="one_pending_request_per_entity"
            ),
        ]

    def __str__(self) -> str:
        return f"#{self.pk} {self.title} ({self.status})"


class ApprovalStep(models.Model):
    """
    One step of the workflow, copied from it when the version is submitted.
    Steps are decided in order; the request is approved when every step is approved.
    """

    class Level(models.TextChoices):
        SUB_FUNCTION = "sub_function", "Sub-function"
        FUNCTION = "function", "Function"
        DOMAIN = "domain", "Domain (retired level)"
        ALL = "all", "Whole library"
        ANY = "any", "Any approver of the process"
        PEOPLE = "people", "Named people"

    class Rule(models.TextChoices):
        ONE = "one", "One person decides"
        ALL = "all", "Everybody named must approve"

    class Status(models.TextChoices):
        WAITING = "waiting", "Waiting"
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        SKIPPED = "skipped", "Skipped"
        CANCELLED = "cancelled", "Cancelled"

    request = models.ForeignKey(ApprovalRequest, on_delete=models.CASCADE, related_name="steps")
    order = models.PositiveSmallIntegerField()
    level = models.CharField(max_length=20, choices=Level.choices)
    scope_node = models.ForeignKey("processes.ProcessNode", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    scope_label = models.CharField(max_length=200, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.WAITING)
    decided_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    decided_label = models.CharField(max_length=150, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    comment = models.TextField(blank=True)
    name = models.CharField(max_length=120, blank=True, help_text="Given in the workflow, e.g. Quality review")
    people = models.JSONField(default=list, blank=True, help_text="User ids of a step with named people")
    rule = models.CharField(max_length=5, choices=Rule.choices, default=Rule.ONE)
    votes = models.JSONField(default=list, blank=True, help_text="Approvals of a step that needs several: {user, label, at, comment}")
    due_days = models.PositiveSmallIntegerField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["request_id", "order"]
        constraints = [models.UniqueConstraint(fields=["request", "order"], name="uniq_step_order")]

    def __str__(self) -> str:
        return f"#{self.request_id}.{self.order} {self.level} ({self.status})"
