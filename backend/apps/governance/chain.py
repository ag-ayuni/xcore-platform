"""
Who decides the steps of an approval.

A workflow (``ApprovalWorkflow``) is an ordered list of steps. When a model version is submitted its steps are copied into
``ApprovalStep`` rows, so that changing a workflow later never changes a request that is already on its way.

Each step is decided by
* ``sub_function`` / ``function`` — an Approver whose grant sits exactly on that ancestor of the process;
* ``all``    — an Approver on the whole library;
* ``any``    — any Approver whose grant covers the process;
* ``people`` — the people named in the step: one of them, or all of them (``rule``). A workflow never widens access: a named
  person counts only while the access matrix lets them see the process.

* The submitter never approves.
* A step without any approver is skipped, or stops the submission (``skip_levels_without_approver``). A step whose only
  approver is the submitter stays: somebody who may stand in decides it.
* Approvers on the whole library and administrators can stand in on any step (``global_approvers_can_act_on_any_step``).
* With ``distinct_approver_per_step`` nobody approves two steps; people who are named and must *all* approve are exempt.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from apps.core.config import get_settings
from apps.core.exceptions import DomainError
from apps.processes.models import AccessGrant, ProcessNode

from .models import ApprovalRequest, ApprovalStep

LEVEL_INDEX = {"function": 1, "sub_function": 2}
LABEL = dict(ApprovalStep.Level.choices)
S = ApprovalStep.Status
Level = ApprovalStep.Level


class Directory:
    """Every grant and active account, read once: the checks below run for many requests without a query each."""

    def __init__(self):
        from apps.accounts.models import User

        self.names: dict[int, str] = {}
        self.usernames: dict[int, str] = {}
        self.admins: set[int] = set()
        self.approvers: dict[int | None, set[int]] = {}
        self.scopes: dict[int, set[int | None]] = {}  # any role: what the person can see
        for u in User.objects.filter(is_active=True, is_api_client=False).only("id", "username", "display_name", "role", "is_superuser"):
            self.names[u.pk], self.usernames[u.pk] = u.display_name or u.username, u.username
            if u.is_admin:
                self.admins.add(u.pk)
        for user_id, role, node_id in AccessGrant.objects.values_list("user_id", "role", "node_id"):
            if user_id not in self.names:
                continue
            self.scopes.setdefault(user_id, set()).add(node_id)
            if role == AccessGrant.Role.APPROVER:
                self.approvers.setdefault(node_id, set()).add(user_id)
        self.nodes = {n.pk: n for n in ProcessNode.objects.only("id", "parent_id", "code", "name", "level")}

    def branch(self, process) -> list[int]:
        """The process and everything above it."""
        out, node = [], self.nodes.get(process.pk) if process else None
        while node is not None:
            out.append(node.pk)
            node = self.nodes.get(node.parent_id)
        return out

    def sees(self, user_id: int, process) -> bool:
        scopes = self.scopes.get(user_id, set())
        return user_id in self.admins or None in scopes or bool(scopes.intersection(self.branch(process)))

    @property
    def stand_ins(self) -> set[int]:
        return self.admins | self.approvers.get(None, set())

    def own(self, level: str, node_id: int | None, process, people=()) -> set[int]:
        """Who the step is meant for (without the people who may stand in)."""
        if level == Level.PEOPLE:
            return {u for u in people if u in self.names and self.sees(u, process)}
        if level == Level.ALL:
            return set(self.approvers.get(None, set()))
        if level == Level.ANY:
            return set().union(*(self.approvers.get(n, set()) for n in [None, *self.branch(process)]))
        return set(self.approvers.get(node_id, set())) if node_id else set()

    def names_of(self, ids) -> list[str]:
        return sorted(self.names[i] for i in ids if i in self.names)


def ancestor_at(process: ProcessNode, level: str) -> ProcessNode | None:
    want = LEVEL_INDEX.get(level)
    return next((n for n in [*process.ancestors(), process] if n.level == want), None) if want else None


# --------------------------------------------------------------------------------------------- planning
@dataclass
class Planned:
    level: str
    name: str = ""
    node: ProcessNode | None = None
    label: str = ""
    people: list[int] = field(default_factory=list)
    rule: str = "one"
    due_days: int | None = None
    status: str = S.WAITING
    deciders: set[int] = field(default_factory=set)
    stand_in: bool = False  # nobody but the library-wide approvers and administrators
    problem: str = ""
    hint: str = ""


def plan(steps: list[dict], process: ProcessNode, submitter_id: int | None, d: Directory | None = None) -> list[Planned]:
    """The steps of a workflow for one process: who decides each, what is skipped, and what cannot work."""
    d = d or Directory()
    cfg = get_settings()["approvals"]
    out: list[Planned] = []
    for raw in steps:
        level = raw.get("level", "")
        node = ancestor_at(process, level)
        if level in LEVEL_INDEX and node is None:
            continue
        people = [int(p) for p in raw.get("people") or []] if level == Level.PEOPLE else []
        p = Planned(
            level=level,
            name=str(raw.get("name") or "").strip(),
            node=node or (process if level == Level.ANY else None),
            people=people,
            rule="all" if level == Level.PEOPLE and raw.get("rule") == "all" else "one",
            due_days=raw.get("due_days") or None,
        )
        own = d.own(level, node.pk if node else None, process, people)
        p.deciders = own - {submitter_id}
        p.label = _label(p, process, d)
        if own and not p.deciders:  # only the submitter: the step stays, somebody else has to stand in
            p.deciders, p.stand_in = d.stand_ins - {submitter_id} if _open_to_stand_ins(level) else set(), True
            if not p.deciders:
                p.problem = f"You are the only person who can decide “{p.name or p.label}”. An administrator must name another one."
        elif not own and cfg["skip_levels_without_approver"]:
            p.status, p.problem = S.SKIPPED, "Nobody can decide this step, so it is skipped."
        elif not own:
            p.problem = f"Nobody can decide “{p.name or p.label}”. An administrator must name an approver first."
        out.append(p)
    if not any(p.status == S.WAITING for p in out):
        p = Planned(level=Level.ANY, node=process, label=f"Any approver of {process.code}")
        p.deciders = d.own(Level.ANY, None, process) - {submitter_id}
        if not p.deciders:
            p.deciders, p.stand_in = d.admins - {submitter_id}, True
        if not p.deciders:
            p.problem = "Nobody else can approve this process. An administrator must name an approver first."
        out.append(p)
    if cfg["distinct_approver_per_step"]:
        _distinct(out, d.stand_ins - {submitter_id} if cfg["global_approvers_can_act_on_any_step"] else set())
    return out


def _label(p: Planned, process: ProcessNode, d: Directory) -> str:
    if p.level == Level.PEOPLE:
        names = d.names_of(p.people)
        shown = ", ".join(names[:3]) + (f" and {len(names) - 3} more" if len(names) > 3 else "")
        return (f"All of: {shown}" if p.rule == "all" and len(names) > 1 else shown or "Named people")[:200]
    if p.level == Level.ALL:
        return "Whole library"
    if p.level == Level.ANY:
        return f"Any approver of {process.code}"
    return f"{LABEL[p.level]} {p.node.shown} · {p.node.name}"[:200]


def _distinct(steps: list[Planned], stand_ins: set[int]) -> None:
    """Mark the first step that is left without a person when nobody may approve twice (bipartite matching)."""
    taken: dict[int, int] = {}  # person -> step
    used: set[int] = set()  # voted in an earlier step where everybody named must approve
    pools: dict[int, set[int]] = {}

    def place(i: int, seen: set[int]) -> bool:
        for u in pools[i] - seen:
            seen.add(u)
            if u not in taken or place(taken[u], seen):
                taken[u] = i
                return True
        return False

    for i, p in enumerate(steps):
        if p.status != S.WAITING or p.problem:
            continue
        if p.rule == "all":
            used |= p.deciders
            continue
        pools[i] = p.deciders - used
        if place(i, set()):
            continue
        pools[i] = (p.deciders | stand_ins) - used
        if place(i, set()):
            p.hint = "Whoever can decide this step already approves an earlier one, so a library-wide approver or administrator stands in."
        else:
            p.problem = f"“{p.name or p.label}” needs a different person from the earlier steps, and there is nobody else."


def build_steps(req: ApprovalRequest, process: ProcessNode, steps: list[dict]) -> list[ApprovalStep]:
    from django.utils import timezone

    planned = plan(steps, process, req.submitted_by_id)
    problem = next((p.problem for p in planned if p.problem and p.status == S.WAITING), "")
    if problem:
        raise DomainError(problem, code="no_approver")
    rows = [
        ApprovalStep(
            request=req,
            order=i,
            level=p.level,
            name=p.name[:120],
            scope_node=p.node,
            scope_label=p.label,
            people=p.people,
            rule=p.rule,
            due_days=p.due_days,
            status=p.status,
        )
        for i, p in enumerate(planned, start=1)
    ]
    first = next(s for s in rows if s.status == S.WAITING)
    first.status, first.started_at = S.PENDING, timezone.now()
    return ApprovalStep.objects.bulk_create(rows)


# --------------------------------------------------------------------------------------------- deciding
def current_step(req: ApprovalRequest) -> ApprovalStep | None:
    return next((s for s in sorted(req.steps.all(), key=lambda s: s.order) if s.status == S.PENDING), None)


def voted(step: ApprovalStep) -> set[int]:
    return {v.get("user") for v in step.votes or []} | ({step.decided_by_id} if step.decided_by_id else set())


def deciders(step: ApprovalStep, process, submitter_id: int | None, d: Directory) -> set[int]:
    """Whose decision the step waits for."""
    return d.own(step.level, step.scope_node_id, process, step.people) - {submitter_id} - voted(step)


def can_act(user, req: ApprovalRequest, step: ApprovalStep | None, process, d: Directory | None = None) -> tuple[bool, str]:
    """(allowed, reason) — the reason is shown to the user when they cannot decide."""
    if req.status != ApprovalRequest.Status.PENDING or step is None:
        return False, "This request has been decided."
    if req.submitted_by_id and req.submitted_by_id == user.pk:
        return False, "You submitted this request — another approver must decide (maker-checker)."
    if user.pk in voted(step):
        return False, "Your approval of this step is recorded. It waits for the other people named in it."
    d = d or Directory()
    if user.pk not in d.names or not d.sees(user.pk, process):
        return False, "You cannot see this process."
    if user.pk in approved_before(req, step):
        return False, "You already approved an earlier step — the next step needs a different approver."
    if user.pk in deciders(step, process, req.submitted_by_id, d) or can_stand_in(user, step, d):
        return True, ""
    return False, f"Waiting for {'' if step.level == Level.PEOPLE else 'an Approver of '}{step.scope_label}."


def _open_to_stand_ins(level: str) -> bool:
    return level in (Level.ANY, Level.ALL) or get_settings()["approvals"]["global_approvers_can_act_on_any_step"]


def can_stand_in(user, step: ApprovalStep, d: Directory) -> bool:
    return user.pk in d.stand_ins and _open_to_stand_ins(step.level)


def approved_before(req: ApprovalRequest, step: ApprovalStep) -> set[int]:
    """People who may not decide this step because they approved an earlier one."""
    if step.rule == "all" or not get_settings()["approvals"]["distinct_approver_per_step"]:
        return set()
    return set().union(*(voted(s) for s in req.steps.all() if s.status == S.APPROVED))


def awaited(req: ApprovalRequest, step: ApprovalStep, process, d: Directory) -> set[int]:
    """The people to ask: those the step is meant for, or the stand-ins when there is nobody else."""
    out = approved_before(req, step) | {req.submitted_by_id}
    own = deciders(step, process, req.submitted_by_id, d) - out
    return own or (d.stand_ins - out if _open_to_stand_ins(step.level) else set())


def complete(step: ApprovalStep, req: ApprovalRequest, process, by_id: int, d: Directory) -> bool:
    """After an approval by ``by_id`` (already in ``votes``): is the step done?"""
    if step.rule != "all" or by_id not in step.people:  # a stand-in decides for everybody
        return True
    return not deciders(step, process, req.submitted_by_id, d)


def advance(req: ApprovalRequest) -> bool:
    """Move to the next waiting step. Returns True when every step is done (request approved)."""
    from django.utils import timezone

    nxt = req.steps.filter(status=S.WAITING).order_by("order").first()
    if nxt is None:
        return True
    nxt.status, nxt.started_at = S.PENDING, timezone.now()
    nxt.save(update_fields=["status", "started_at"])
    return False
