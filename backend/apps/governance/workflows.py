"""Approval workflows: which one a submission uses, and the checks on their definition."""

from __future__ import annotations

from django.db import transaction

from apps.core.config import CHANGE_CLASSES, get_settings
from apps.core.exceptions import DomainError
from apps.processes.models import ProcessNode

from . import chain
from .models import ApprovalStep, ApprovalWorkflow

MAX_STEPS = 10
KINDS = ("As-Is", "To-Be")
LEVELS = [c for c in ApprovalStep.Level.values if c != "domain"]

DEFAULTS = [
    ("Short approval", "One step, for small changes.", ["editorial", "minor"], ["sub_function"], False),
    ("Standard approval", "The sub-function, then the function.", ["major"], ["sub_function", "function"], True),
    ("Full approval", "Up to the approvers of the whole library.", ["structural"], ["sub_function", "function", "all"], False),
]


def as_steps(levels: list[str]) -> list[dict]:
    return [{"level": x, "name": "", "people": [], "rule": "one", "due_days": None} for x in levels]


def ensure() -> None:
    """There is always a workflow to submit with."""
    if ApprovalWorkflow.objects.filter(is_active=True, is_default=True).exists():
        return
    with transaction.atomic():
        first = ApprovalWorkflow.objects.filter(is_active=True).order_by("order", "id").first()
        if first:
            ApprovalWorkflow.objects.filter(pk=first.pk).update(is_default=True)
            return
        for i, (name, text, classes, levels, default) in enumerate(DEFAULTS, start=1):
            ApprovalWorkflow.objects.get_or_create(
                name=name,
                defaults={
                    "description": text,
                    "change_classes": classes,
                    "steps": as_steps(levels),
                    "is_default": default,
                    "order": i * 10,
                },
            )


def clean_steps(raw) -> list[dict]:
    """The steps as they are stored. Raises ValueError with a message for the person who edits them."""
    from apps.accounts.models import User

    if not isinstance(raw, list) or not raw:
        raise ValueError("Add at least one approval step.")
    if len(raw) > MAX_STEPS:
        raise ValueError(f"A workflow has at most {MAX_STEPS} steps.")
    out = []
    for i, s in enumerate(raw, start=1):
        if not isinstance(s, dict) or s.get("level") not in LEVELS:
            raise ValueError(f"Step {i}: choose who decides.")
        level, people = s["level"], []
        if level == "people":
            people = list(dict.fromkeys(p for p in s.get("people") or [] if isinstance(p, int) and not isinstance(p, bool)))
            known = set(User.objects.filter(pk__in=people, is_active=True, is_api_client=False).values_list("pk", flat=True))
            people = [p for p in people if p in known]
            if not people:
                raise ValueError(f"Step {i}: name at least one active user.")
            if len(people) > 20:
                raise ValueError(f"Step {i}: name at most 20 people.")
        elif any(o["level"] == level for o in out):
            raise ValueError(f"Step {i}: “{chain.LABEL[level]}” is already a step of this workflow.")
        due = None if s.get("due_days") in (None, "") else s["due_days"]
        if due is not None and (not isinstance(due, int) or isinstance(due, bool) or not 1 <= due <= 90):
            raise ValueError(f"Step {i}: the time allowed is 1 to 90 days.")
        rule = "all" if level == "people" and s.get("rule") == "all" else "one"
        out.append({"level": level, "name": str(s.get("name") or "").strip()[:120], "people": people, "rule": rule, "due_days": due})
    return out


def options(process: ProcessNode, change_class: str, kind: str = "To-Be") -> list[ApprovalWorkflow]:
    """
    The workflows a submission can use, the proposed one first. Workflows set for the process, its sub-function or its
    function replace the general ones: the closest scope wins, so nobody can go around a stricter rule of their area.
    """
    ensure()
    branch = [process.pk, *(n.pk for n in reversed(process.ancestors()))]
    depth = {pk: len(branch) - i for i, pk in enumerate(branch)}
    fits: dict[int, list[ApprovalWorkflow]] = {}
    everything = list(ApprovalWorkflow.objects.filter(is_active=True).prefetch_related("nodes").order_by("order", "id"))
    for w in everything:
        if w.change_classes and change_class not in w.change_classes:
            continue
        if w.kinds and kind not in w.kinds:
            continue
        nodes = [n.pk for n in w.nodes.all()]
        level = max((depth.get(pk, 0) for pk in nodes), default=0)
        if nodes and not level:
            continue
        fits.setdefault(level, []).append(w)
    found = fits[max(fits)] if fits else [w for w in everything if w.is_default]
    found.sort(key=lambda w: (not w.change_classes, not w.kinds, not w.is_default, w.order, w.pk))
    return found if get_settings()["approvals"]["submitter_may_choose"] else found[:1]


def choose(process: ProcessNode, change_class: str, kind: str, wanted: int | None) -> ApprovalWorkflow:
    found = options(process, change_class, kind)
    if wanted is None:
        return found[0]
    for w in found:
        if w.pk == wanted:
            return w
    raise DomainError("This workflow cannot be used for this process and change class. Choose one from the list.", code="workflow")


def describe(planned: list[chain.Planned], d: chain.Directory) -> list[dict]:
    """The planned steps for the screen."""
    return [
        {
            "order": i,
            "level": p.level,
            "name": p.name,
            "scope_label": p.label,
            "rule": p.rule,
            "due_days": p.due_days,
            "skipped": p.status == ApprovalStep.Status.SKIPPED,
            "people": d.names_of(p.deciders),
            "problem": p.problem,
            "hint": p.hint,
        }
        for i, p in enumerate(planned, start=1)
    ]


def check_class(change_class: str) -> str:
    change_class = change_class or get_settings()["approvals"]["default_change_class"]
    if change_class not in CHANGE_CLASSES:
        raise DomainError(f"Change class must be one of {', '.join(CHANGE_CLASSES)}.", code="change_class")
    return change_class
