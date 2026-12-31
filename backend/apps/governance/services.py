"""Maker-checker workflow for process model versions, with a configurable multi-level approval chain."""

from __future__ import annotations

from django.db import transaction
from django.utils import timezone

from apps.core import audit
from apps.core.config import get_settings
from apps.core.exceptions import DomainError
from apps.notifications import events
from apps.processes import services as process_services
from apps.processes.models import ProcessVersion

from . import chain, workflows
from .models import ApprovalRequest, ApprovalStep

ET = ApprovalRequest.EntityType


def _label(user) -> str:
    return (getattr(user, "display_name", "") or user.get_username()) if getattr(user, "is_authenticated", False) else str(user or "system")


@transaction.atomic
def submit_process_version(
    version: ProcessVersion, user, comment: str = "", change_class: str = "", workflow: int | None = None, *, enforce: bool = True
) -> ApprovalRequest:
    from apps.processes import standard

    if version.status != ProcessVersion.Status.DRAFT:
        raise DomainError("Only a Draft version can be submitted.", code="not_draft")
    process = version.process
    cfg = get_settings()["modelling"]
    if (
        cfg["require_as_is_before_to_be"]
        and version.kind == ProcessVersion.Kind.TO_BE
        and not process.versions.filter(kind=ProcessVersion.Kind.AS_IS, status=ProcessVersion.Status.APPROVED).exists()
    ):
        raise DomainError("Approve the As-Is model before submitting a To-Be (System settings).", code="as_is_first")
    if enforce and cfg["require_complete_main_data_to_submit"]:
        missing = process_services.missing_main_data(process)
        if missing:
            raise DomainError(f"Complete the L3 profile first: {', '.join(missing)}.", code="incomplete", details={"missing": missing})
    if enforce and get_settings()["standard"]["enforce_on_submit"]:
        failing = standard.blocking(process)
        if failing:
            raise DomainError(
                "Fix the modelling-standard checks first: " + "; ".join(f"{c['level']} {c['label']} ({c['detail']})" for c in failing),
                code="standard_checks",
                details={"checks": failing},
            )
    change_class = workflows.check_class(change_class)
    flow = workflows.choose(process, change_class, version.kind, workflow)
    if ApprovalRequest.objects.filter(entity_type=ET.PROCESS_VERSION, entity_pk=version.pk, status=ApprovalRequest.Status.PENDING).exists():
        raise DomainError("This version is already waiting for approval.", code="already_pending")
    version.status = ProcessVersion.Status.IN_REVIEW
    version.save(update_fields=["status", "updated_at"])
    req = ApprovalRequest.objects.create(
        entity_type=ET.PROCESS_VERSION,
        entity_pk=version.pk,
        entity_label=f"{process.code} {version.kind} v{version.version}",
        process_code=process.code,
        title=f"Approve {version.kind} v{version.version} of {process.code} {process.name}",
        summary=version.note,
        submitted_by=user if getattr(user, "is_authenticated", False) else None,
        submitted_label=_label(user),
        submit_comment=comment[:1000],
        change_class=change_class,
        workflow=flow,
        workflow_name=flow.name,
    )
    chain.build_steps(req, process, flow.steps)
    audit.record(
        user, "submit", ET.PROCESS_VERSION, version.pk, f"Submitted for approval ({flow.name}): {req.title}", process_code=process.code
    )
    events.approval_requested(req)
    return req


def _process_of(req: ApprovalRequest):
    version = ProcessVersion.objects.select_related("process").filter(pk=req.entity_pk).first()
    return version, (version.process if version else None)


@transaction.atomic
def decide(req_id: int, user, approve: bool, comment: str = "") -> ApprovalRequest:
    req = ApprovalRequest.objects.select_for_update().get(pk=req_id)
    step = chain.current_step(req)
    version, process = _process_of(req)
    people = chain.Directory()
    allowed, reason = chain.can_act(user, req, step, process, people)
    if not allowed:
        raise DomainError(reason, code="not_allowed")
    if not approve and not comment.strip():
        raise DomainError("Give a reason when rejecting.", code="reason_required")
    if approve and get_settings()["approvals"]["require_comment_on_approval"] and not comment.strip():
        raise DomainError("Add a short note on what you checked (System settings).", code="comment_required")
    now = timezone.now()
    if approve and step.rule == ApprovalStep.Rule.ALL:
        step.votes = [*step.votes, {"user": user.pk, "label": _label(user), "at": now.isoformat(), "comment": comment[:1000]}]
    done = not approve or chain.complete(step, req, process, user.pk, people)
    if done:
        step.status = ApprovalStep.Status.APPROVED if approve else ApprovalStep.Status.REJECTED
        step.decided_by, step.decided_label, step.decided_at, step.comment = user, _label(user), now, comment[:1000]
    step.save()
    audit.record(
        user,
        "approve" if approve else "reject",
        req.entity_type,
        req.entity_pk,
        f"{'Approved' if approve else 'Rejected'} step {step.order} ({step.name or step.scope_label}): {req.title}",
        process_code=req.process_code,
    )
    if not done:
        return req  # the others named in this step still have to approve
    if not approve:
        req.steps.filter(status=ApprovalStep.Status.WAITING).update(status=ApprovalStep.Status.CANCELLED)
        if version and version.status == ProcessVersion.Status.IN_REVIEW:
            version.status = ProcessVersion.Status.DRAFT
            version.save(update_fields=["status", "updated_at"])
        _close(req, ApprovalRequest.Status.REJECTED, user, comment)
        events.decided(req)
    elif chain.advance(req):
        if version:
            process_services.apply_approval(ProcessVersion.objects.select_for_update().get(pk=version.pk), _label(user))
        _close(req, ApprovalRequest.Status.APPROVED, user, comment)
        events.decided(req)
    else:
        events.approval_requested(req)  # the next step
    return req


def _close(req: ApprovalRequest, status: str, user, comment: str) -> None:
    req.status = status
    req.decided_by, req.decided_label, req.decided_at, req.decision_comment = user, _label(user), timezone.now(), comment[:1000]
    req.save()


@transaction.atomic
def withdraw(req_id: int, user) -> ApprovalRequest:
    req = ApprovalRequest.objects.select_for_update().get(pk=req_id)
    if req.status != ApprovalRequest.Status.PENDING:
        raise DomainError("Only pending requests can be withdrawn.", code="already_decided")
    if req.submitted_by_id != user.pk and not (user.is_superuser or getattr(user, "role", "") == "admin"):
        raise DomainError("Only the submitter can withdraw a request.", code="forbidden")
    version, _ = _process_of(req)
    events.withdrawn(req, chain.current_step(req))
    if version and version.status == ProcessVersion.Status.IN_REVIEW:
        version.status = ProcessVersion.Status.DRAFT
        version.save(update_fields=["status", "updated_at"])
    req.steps.filter(status__in=[ApprovalStep.Status.WAITING, ApprovalStep.Status.PENDING]).update(status=ApprovalStep.Status.CANCELLED)
    req.status = ApprovalRequest.Status.WITHDRAWN
    req.save(update_fields=["status"])
    audit.record(user, "withdraw", req.entity_type, req.entity_pk, f"Withdrew: {req.title}", process_code=req.process_code)
    return req


def is_overdue(req: ApprovalRequest, step: ApprovalStep | None, now, default_days: int) -> bool:
    """The current step waits longer than its own time, or longer than the general one of System settings."""
    if step is None:
        return False
    return (now - (step.started_at or req.submitted_at)).total_seconds() / 86400 > (step.due_days or default_days)


def context(req: ApprovalRequest) -> dict:
    """What the approver decides on: the change against the live model and the quality checks."""
    out: dict = {"entity_type": req.entity_type}
    version, process = _process_of(req)
    if not version:
        return out
    live = process_services.current_version(process, version.kind)
    base = version.based_on or live
    out["version"] = {
        "id": version.pk,
        "label": f"{version.kind} v{version.version}",
        "status": version.status,
        "note": version.note,
        "kind": version.kind,
    }
    out["live"] = {"id": live.pk, "label": f"{live.kind} v{live.version}"} if live else None
    out["diff"] = None
    if base and base.pk != version.pk:
        try:
            out["diff"] = process_services.compare_versions(base, version)
        except Exception:  # noqa: BLE001 — an unparsable draft still shows the request
            out["diff"] = None
    out["quality"] = process_services.quality_checklist(process)
    return out
