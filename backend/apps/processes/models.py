"""
Business Process Library — the Al-Ayuni Business Process Index.

Hierarchy  L1 function → L2 sub-function → L3 process → L4 activity → L5 task.
L1–L3 are ProcessNode rows (the initial index is loaded from the Reference sheet of the process profile template:
20 functions, 99 sub-functions). Domains are not a level any more: they are an attribute of each L3 process
(Applicable Domain), like the applicable entities. L4 activities come from the BPMN 2.0 model of the working
To-Be version and are enriched here (system, automation, data); lanes are roles linked to sub job families.

The L3 attributes are the process profile: Mandatory / Recommended per column, the ten 1–5 prioritization
scores with their weights, and the weighted prioritization score (see ``scoring``).
"""

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.core.models import TimeStampedModel

from . import scoring


def shown_code(code: str) -> str:
    """
    A code identifies one node, also in addresses. Where the Process Data Bank uses a code twice, the function gets the key
    ``PDM~1`` and is shown as PDM.
    """
    return code.split("~", 1)[0]


class ProcessNode(TimeStampedModel):
    class Level(models.IntegerChoices):
        FUNCTION = 1, "L1 · Function"
        SUB_FUNCTION = 2, "L2 · Sub-function"
        PROCESS = 3, "L3 · Process"

    class Status(models.TextChoices):
        ACTIVE = "Active", "Active"
        DRAFT = "Draft", "Draft"
        RETIRED = "Retired", "Retired"

    class Location(models.TextChoices):
        ONSHORE = "Onshore", "Onshore"
        OFFSHORE = "Offshore", "Offshore"

    class AutomationLevel(models.TextChoices):
        MANUAL = "Manual", "Manual"
        PARTIAL = "Partially Automated", "Partially Automated"
        FULL = "Fully Automated", "Fully Automated"

    class Frequency(models.TextChoices):
        DAILY = "Daily", "Daily"
        WEEKLY = "Weekly", "Weekly"
        MONTHLY = "Monthly", "Monthly"
        QUARTERLY = "Quarterly", "Quarterly"
        SEMI_ANNUAL = "Semi-annual", "Semi-annual"
        ANNUAL = "Annual", "Annual"
        EVENT = "Event-Driven", "Event-Driven"

    code = models.CharField(max_length=20, unique=True)
    level = models.PositiveSmallIntegerField(choices=Level.choices)
    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="children")
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    owner = models.CharField(max_length=150, blank=True, help_text="Process Owner (Functional Head / Group Leader)")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)
    order = models.PositiveIntegerField(default=0)
    number = models.PositiveSmallIntegerField(null=True, blank=True, help_text="Function # (L1), e.g. 13 for Finance")
    # L2: the job architecture that executes the sub-function (Reference sheet); default for its processes
    # L3: the process profile attributes ------------------------------------------------------------------------
    scope_exclusion = models.TextField(blank=True, help_text="Scope start / end and exclusions")
    start_trigger = models.CharField(max_length=250, blank=True, help_text="Trigger (start) - input: business event")
    outcome = models.CharField(max_length=250, blank=True, help_text="Outcome (end) - output: result when it completes")
    next_processes = models.ManyToManyField("self", symmetrical=False, blank=True, related_name="previous_processes")
    previous_note = models.CharField(max_length=250, blank=True, help_text="Previous process outside the library, or why there is none")
    next_note = models.CharField(max_length=250, blank=True, help_text="Next process outside the library, or why there is none")
    sme = models.CharField(max_length=250, blank=True, help_text="Process SME (Group Coordinator)")
    job_family = models.CharField(max_length=120, blank=True)
    sub_job_family = models.CharField(max_length=150, blank=True)
    entities = models.JSONField(default=list, blank=True, help_text="Applicable entities: HLD, ISB, EQP, PRD")
    domains = models.JSONField(default=list, blank=True, help_text="Applicable domain codes (Reference data: domains)")
    in_projects = models.BooleanField(null=True, blank=True, help_text="Applicable in projects")
    delivery_location = models.CharField(max_length=10, choices=Location.choices, blank=True, help_text="Offshore / Onshore")
    max_level = models.CharField(max_length=30, blank=True, help_text="Highest organization level the process reaches")
    to_be_activities = models.TextField(blank=True, help_text="TO-BE activities, one step per line, optionally under headings")
    source_name = models.CharField(max_length=200, blank=True, help_text="The name as the Process Data Bank gives it")
    policies = models.TextField(blank=True, help_text="Policies and regulations")
    systems = models.CharField(max_length=250, blank=True, help_text="Executing systems, comma separated")
    automation_level = models.CharField(max_length=30, choices=AutomationLevel.choices, blank=True)
    frequency = models.CharField(max_length=20, choices=Frequency.choices, blank=True)
    volume = models.CharField(max_length=120, blank=True, help_text="Number with unit, e.g. 50 invoices / day")
    scores = models.JSONField(default=dict, blank=True, help_text="Prioritization scores 1–5 by criterion key")

    class Meta:
        ordering = ["level", "order", "code"]
        indexes = [models.Index(fields=["level", "order", "code"], name="node_level_order")]

    def __str__(self) -> str:
        return f"{self.shown} · {self.name}"

    @property
    def shown(self) -> str:
        """The code as people write it. The Process Data Bank gives PDM to a function and to a sub-function: see ``shown_code``."""
        return shown_code(self.code)

    def audit_process_code(self) -> str:
        return self.code

    def ancestors(self) -> list[ProcessNode]:
        chain, node = [], self.parent
        while node is not None:
            chain.insert(0, node)
            node = node.parent
        return chain

    def function_node(self) -> ProcessNode:
        chain = self.ancestors()
        return chain[0] if chain else self

    @property
    def priority(self) -> dict:
        return scoring.priority(self.scores)


class LibrarySource(models.Model):
    """An edition of the Process Data Bank that was applied to the library (each edition once)."""

    name = models.CharField(max_length=200)
    checksum = models.CharField(max_length=64, unique=True)
    processes = models.PositiveIntegerField(default=0)
    added = models.PositiveIntegerField(default=0)
    updated = models.PositiveIntegerField(default=0)
    applied_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-applied_at"]

    def __str__(self) -> str:
        return self.name


class ProcessVersion(TimeStampedModel):
    class Kind(models.TextChoices):
        AS_IS = "As-Is", "As-Is"
        TO_BE = "To-Be", "To-Be"

    class Status(models.TextChoices):
        DRAFT = "Draft", "Draft"
        IN_REVIEW = "In review", "In review"
        APPROVED = "Approved", "Approved"
        RETIRED = "Retired", "Retired"
        SUPERSEDED = "Superseded", "Superseded"  # an earlier draft, kept to be compared

    process = models.ForeignKey(ProcessNode, on_delete=models.CASCADE, related_name="versions", limit_choices_to={"level": 3})
    kind = models.CharField(max_length=10, choices=Kind.choices)
    version = models.CharField(max_length=10)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    note = models.TextField(blank=True)
    bpmn_xml = models.TextField()
    based_on = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="derived")
    approved_by = models.CharField(max_length=150, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["process__code", "kind", "-created_at"]
        constraints = [models.UniqueConstraint(fields=["process", "kind", "version"], name="uniq_process_kind_version")]

    def __str__(self) -> str:
        return f"{self.process.code} {self.kind} v{self.version} ({self.status})"

    def save(self, *args, **kwargs):
        from .bpmn import modernise

        self.bpmn_xml = modernise(self.bpmn_xml or "")
        super().save(*args, **kwargs)

    @property
    def key(self) -> str:
        return f"{self.process.code}__{self.kind}__{self.version}"

    def audit_process_code(self) -> str:
        return self.process.code


class DocumentTemplate(TimeStampedModel):
    """A Word template of the organization for generated SOPs (see ``word_template``)."""

    name = models.CharField(max_length=120, unique=True)
    description = models.CharField(max_length=300, blank=True)
    file_name = models.CharField(max_length=200)
    file = models.BinaryField()
    size = models.PositiveIntegerField(default=0)
    placeholders = models.JSONField(default=list, blank=True)
    notes = models.JSONField(default=list, blank=True, help_text="What to look at, found when it was uploaded")
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Lane(models.Model):
    """A BPMN lane = a sub job family (Oracle Fusion HCM) or an external party."""

    process = models.ForeignKey(ProcessNode, on_delete=models.CASCADE, related_name="lanes")
    name = models.CharField(max_length=150)
    sub_job_family = models.ForeignKey("hcm.SubJobFamily", null=True, blank=True, on_delete=models.SET_NULL, related_name="lanes")
    is_external = models.BooleanField(default=False)
    order = models.PositiveSmallIntegerField(default=0)
    in_model = models.BooleanField(default=True, help_text="The lane is drawn in the working To-Be model")

    class Meta:
        ordering = ["process__code", "order", "name"]
        constraints = [models.UniqueConstraint(fields=["process", "name"], name="uniq_process_lane")]

    def __str__(self) -> str:
        return f"{self.process.code} · {self.name}"

    def audit_process_code(self) -> str:
        return self.process.code


class Activity(TimeStampedModel):
    """L4 activity: identity comes from the BPMN model, the rest is maintained here."""

    class Automation(models.TextChoices):
        MANUAL = "Manual", "Manual"
        WORKFLOW = "Workflow", "Workflow"
        ASSISTED = "Assisted", "Assisted"
        AUTOMATED = "Automated", "Automated"

    FORCED_AUTOMATION = {
        "serviceTask": Automation.AUTOMATED,
        "scriptTask": Automation.AUTOMATED,
        "businessRuleTask": Automation.AUTOMATED,
        "manualTask": Automation.MANUAL,
    }

    process = models.ForeignKey(ProcessNode, on_delete=models.CASCADE, related_name="activities")
    task_id = models.CharField(max_length=40)
    name = models.CharField(max_length=250)
    bpmn_type = models.CharField(max_length=40, default="task")
    lane = models.CharField(max_length=150, blank=True)
    parent_task = models.CharField(max_length=40, blank=True, help_text="Enclosing sub-process id")
    parent_name = models.CharField(max_length=250, blank=True)
    order = models.PositiveSmallIntegerField(default=0)
    system = models.CharField(max_length=120, blank=True)
    automation = models.CharField(max_length=20, choices=Automation.choices, default=Automation.MANUAL)
    traceable = models.BooleanField(default=False, help_text="Leaves a timestamp in a system (needed to measure KPIs)")
    steps = models.TextField(blank=True)
    data_in = models.CharField(max_length=250, blank=True, help_text="L4 Input")
    data_out = models.CharField(max_length=250, blank=True, help_text="L4 Output")
    in_current_model = models.BooleanField(default=True)
    # ---- L4 attributes (standard v2.0): sequence (derived), name, role (lane), system, description, input,
    # output, SLA, control point, decision point
    description = models.TextField(blank=True)
    sla = models.CharField(max_length=120, blank=True)
    control_point = models.CharField(max_length=250, blank=True, help_text='"Control: " + what is verified')
    decision_point = models.CharField(max_length=250, blank=True, help_text="A question ending with ?")
    decision_exits = models.CharField(max_length=250, blank=True, help_text="Outcomes of the decision, e.g. Yes → 05; No → 07")
    handoff_to = models.ForeignKey(
        ProcessNode,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="handoffs_in",
        help_text="Hand-off to another L3 (a link, not a copy)",
    )

    class Meta:
        ordering = ["process__code", "order", "task_id"]
        verbose_name_plural = "activities"
        constraints = [models.UniqueConstraint(fields=["process", "task_id"], name="uniq_process_task")]

    def __str__(self) -> str:
        return f"{self.task_id} · {self.name}"

    @property
    def automation_locked(self) -> bool:
        return self.bpmn_type in self.FORCED_AUTOMATION

    def save(self, *args, **kwargs):
        forced = self.FORCED_AUTOMATION.get(self.bpmn_type)
        if forced:
            self.automation = forced
        super().save(*args, **kwargs)

    def audit_process_code(self) -> str:
        return self.process.code


class Risk(TimeStampedModel):
    class ControlType(models.TextChoices):
        PREVENTIVE = "Preventive", "Preventive"
        DETECTIVE = "Detective", "Detective"
        CORRECTIVE = "Corrective", "Corrective"

    class Status(models.TextChoices):
        OPEN = "Open", "Open"
        MITIGATED = "Mitigated", "Mitigated"
        ACCEPTED = "Accepted", "Accepted"

    process = models.ForeignKey(ProcessNode, on_delete=models.CASCADE, related_name="risks")
    risk_id = models.CharField(max_length=30, unique=True)
    title = models.CharField(max_length=250)
    step = models.CharField(max_length=40, blank=True, help_text="Activity task id")
    owner = models.CharField(max_length=150, blank=True)
    likelihood = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    impact = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    control = models.CharField(max_length=300, blank=True)
    control_type = models.CharField(max_length=40, blank=True, help_text="From reference data (control types)")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)

    class Meta:
        ordering = ["process__code", "risk_id"]

    @property
    def rating(self) -> int:
        return self.likelihood * self.impact

    def __str__(self) -> str:
        return self.risk_id

    def audit_process_code(self) -> str:
        return self.process.code


class ProcessDocument(TimeStampedModel):
    process = models.ForeignKey(ProcessNode, on_delete=models.CASCADE, related_name="documents")
    doc_id = models.CharField(max_length=30)
    title = models.CharField(max_length=250)
    doc_type = models.CharField(max_length=60, blank=True)
    version = models.CharField(max_length=20, blank=True)
    url = models.URLField(blank=True)
    step = models.CharField(max_length=40, blank=True)
    owner = models.CharField(max_length=150, blank=True)

    class Meta:
        ordering = ["process__code", "doc_id"]
        constraints = [models.UniqueConstraint(fields=["process", "doc_id"], name="uniq_process_doc")]

    def __str__(self) -> str:
        return f"{self.doc_id} · {self.title}"

    def audit_process_code(self) -> str:
        return self.process.code


class AccessGrant(models.Model):
    """
    One line of the access matrix: a user holds a role on a scope.

    Scope = ``node`` (a domain, function or sub-function and everything below it) or ``node = None`` for
    the *whole library*. Grants are inherited downwards, so nodes added later are covered automatically.
    """

    class Role(models.TextChoices):
        MODELER = "modeler", "Modeler"
        APPROVER = "approver", "Approver"
        VIEWER = "viewer", "Viewer"

    user = models.ForeignKey("accounts.User", on_delete=models.CASCADE, related_name="access_grants")
    role = models.CharField(max_length=20, choices=Role.choices)
    node = models.ForeignKey(
        ProcessNode,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="access_grants",
        limit_choices_to={"level__in": [1, 2]},
        help_text="Empty = the whole library",
    )
    note = models.CharField(max_length=200, blank=True)
    granted_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["user__username", "role", "node__code"]
        constraints = [
            models.UniqueConstraint(fields=["user", "role", "node"], name="uniq_grant_on_node"),
            models.UniqueConstraint(fields=["user", "role"], condition=models.Q(node__isnull=True), name="uniq_global_grant"),
        ]

    SCOPE_LEVELS = {None: "all", 1: "function", 2: "sub_function"}

    @property
    def scope_level(self) -> str:
        return self.SCOPE_LEVELS[self.node.level if self.node_id else None]

    def __str__(self) -> str:
        return f"{self.user} · {self.get_role_display()} @ {self.node.shown if self.node_id else 'the whole library'}"


class ProcessMeasure(TimeStampedModel):
    """KPI or SLA of an L3 process (process profile columns KPIs and SLA). KPIs need a target value."""

    class Kind(models.TextChoices):
        KPI = "KPI", "KPI"
        SLA = "SLA", "SLA"

    process = models.ForeignKey(ProcessNode, on_delete=models.CASCADE, related_name="measures")
    kind = models.CharField(max_length=3, choices=Kind.choices, default=Kind.KPI)
    name = models.CharField(max_length=200)
    target = models.CharField(max_length=120, blank=True)
    unit = models.CharField(max_length=40, blank=True)
    data_source = models.CharField(max_length=200, blank=True)
    frequency = models.CharField(max_length=40, blank=True)
    order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["process__code", "kind", "order", "id"]

    def __str__(self) -> str:
        return f"{self.process.code} {self.kind} {self.name}"

    def audit_process_code(self) -> str:
        return self.process.code


class Task(TimeStampedModel):
    """L5 task: how one person does one step of an L4 activity — one performer, one system (standard v2.0)."""

    activity = models.ForeignKey(Activity, on_delete=models.CASCADE, related_name="tasks")
    order = models.PositiveSmallIntegerField(default=1)
    description = models.CharField(max_length=300, help_text="Imperative verb + object + qualifier, up to 25 words")
    performer = models.CharField(max_length=150, blank=True)
    system_screen = models.CharField(max_length=200, blank=True)
    transaction = models.CharField(max_length=150, blank=True)
    form_used = models.CharField(max_length=150, blank=True)
    validation_rules = models.TextField(blank=True)
    evidence_retained = models.CharField(max_length=250, blank=True)
    escalation_rule = models.CharField(max_length=250, blank=True)
    frequency = models.CharField(max_length=60, blank=True)
    is_control = models.BooleanField(default=False, help_text="Control task: evidence must be named")
    may_wait = models.BooleanField(default=False, help_text="Someone can wait on this task: escalation must be given")
    bpmn_type = models.CharField(max_length=40, blank=True, help_text="How it is drawn: userTask, serviceTask … Empty = like its activity")
    element_id = models.CharField(max_length=80, blank=True, help_text="Its box in the L5 diagram of the activity (set by the Process Hub)")

    class Meta:
        ordering = ["activity__process__code", "activity__order", "order", "id"]

    def __str__(self) -> str:
        return f"{self.activity.task_id}.{self.order:02d} {self.description[:40]}"

    def audit_process_code(self) -> str:
        return self.activity.process.code
