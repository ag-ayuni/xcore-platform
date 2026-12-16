"""
Approval chain for process model versions.

The chain is configured in System settings (``approvals.chain``), e.g. ``["sub_function", "function"]``.
For each level the step is decided by an Approver whose grant sits **exactly on that ancestor** of the
process (the sub-function, the function) or on the *whole library* for the ``all`` level.

* Levels with nobody holding the Approver role there are skipped (``skip_levels_without_approver``).
* Approvers on the whole library (and administrators) may act on any step
  (``global_approvers_can_act_on_any_step``) — the escalation path.
* If every level is skipped the request gets one step that any Approver covering the process can decide.
* The submitter never approves; with ``distinct_approver_per_step`` nobody approves two steps.
"""

from __future__ import annotations

from apps.core.config import get_settings
from apps.processes import access
from apps.processes.models import AccessGrant, ProcessNode

from .models import ApprovalRequest, ApprovalStep

LEVEL_INDEX = {"function": 1, "sub_function": 2}
LABEL = dict(ApprovalStep.Level.choices)


def ancestor_at(process: ProcessNode, level: str) -> ProcessNode | None:
    if level == "all":
        return None
    want = LEVEL_INDEX.get(level)
    if want is None:
        return None
    return next((n for n in [*process.ancestors(), process] if n.level == want), None)


def approvers_for(level: str, node: ProcessNode | None) -> list[int]:
    qs = AccessGrant.objects.filter(role=AccessGrant.Role.APPROVER, user__is_active=True)
    qs = qs.filter(node__isnull=True) if level == "all" else qs.filter(node=node)
    return list(qs.values_list("user_id", flat=True))


def build_steps(req: ApprovalRequest, process: ProcessNode) -> list[ApprovalStep]:
    from apps.core.config import chain_for

    cfg = get_settings()["approvals"]
    steps: list[ApprovalStep] = []
    for level in chain_for(req.change_class):
        node = ancestor_at(process, level)
        if level != "all" and node is None:
            continue
        has_approver = bool(approvers_for(level, node))
        label = "Whole library" if level == "all" else f"{LABEL[level]} {node.code} · {node.name}"
        status = ApprovalStep.Status.WAITING if has_approver or not cfg["skip_levels_without_approver"] else ApprovalStep.Status.SKIPPED
        steps.append(ApprovalStep(request=req, order=len(steps) + 1, level=level, scope_node=node, scope_label=label, status=status))
    if not any(s.status == ApprovalStep.Status.WAITING for s in steps):
        steps.append(
            ApprovalStep(
                request=req,
                order=len(steps) + 1,
                level=ApprovalStep.Level.ANY,
                scope_node=process,
                scope_label=f"Any approver of {process.code}",
                status=ApprovalStep.Status.WAITING,
            )
        )
    first = next(s for s in steps if s.status == ApprovalStep.Status.WAITING)
    first.status = ApprovalStep.Status.PENDING
    return ApprovalStep.objects.bulk_create(steps)


def current_step(req: ApprovalRequest) -> ApprovalStep | None:
    return req.steps.filter(status=ApprovalStep.Status.PENDING).order_by("order").first()


def can_act(user, req: ApprovalRequest, step: ApprovalStep | None, process: ProcessNode | None) -> tuple[bool, str]:
    """(allowed, reason) — the reason is shown to the user when they cannot decide."""
    if req.status != ApprovalRequest.Status.PENDING or step is None:
        return False, "This request has been decided."
    if req.submitted_by_id and req.submitted_by_id == user.pk:
        return False, "You submitted this request — another approver must decide (maker-checker)."
    cfg = get_settings()["approvals"]
    if cfg["distinct_approver_per_step"] and req.steps.filter(status=ApprovalStep.Status.APPROVED, decided_by=user).exists():
        return False, "You already approved an earlier step — the next step needs a different approver."
    if cfg["global_approvers_can_act_on_any_step"] and access.has_global(user, access.APPROVER):
        return True, ""
    if step.level == ApprovalStep.Level.ANY:
        ok = process is not None and access.can_approve_node(user, process)
    elif step.level == ApprovalStep.Level.ALL:
        ok = access.has_global(user, access.APPROVER)
    else:
        ok = user.pk in approvers_for(step.level, step.scope_node)
    return (True, "") if ok else (False, f"Waiting for an Approver of {step.scope_label}.")


def advance(req: ApprovalRequest) -> bool:
    """Move to the next waiting step. Returns True when every step is done (request approved)."""
    nxt = req.steps.filter(status=ApprovalStep.Status.WAITING).order_by("order").first()
    if nxt is None:
        return True
    nxt.status = ApprovalStep.Status.PENDING
    nxt.save(update_fields=["status"])
    return False


def eligible_user_ids(step: ApprovalStep) -> set[int]:
    ids = set(
        AccessGrant.objects.filter(role=AccessGrant.Role.APPROVER, node__isnull=True, user__is_active=True).values_list(
            "user_id", flat=True
        )
    )
    if step.level == ApprovalStep.Level.ANY and step.scope_node:
        chain = [step.scope_node, *step.scope_node.ancestors()]
        ids |= set(
            AccessGrant.objects.filter(role=AccessGrant.Role.APPROVER, node__in=chain, user__is_active=True).values_list(
                "user_id", flat=True
            )
        )
    elif step.level not in (ApprovalStep.Level.ALL, ApprovalStep.Level.ANY):
        ids |= set(approvers_for(step.level, step.scope_node))
    return ids
