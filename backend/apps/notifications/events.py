"""
Which event sends an e-mail to whom.

The approval services call these functions inside their transaction. Everything happens after the commit, and a problem
here is logged and never reaches the person who submitted or decided.
"""

from __future__ import annotations

import logging
from contextlib import contextmanager
from functools import partial

from django.db import transaction

from . import service
from .models import EVENTS, EmailMessageLog, EmailSettings
from .templates import layout, subject

log = logging.getLogger(__name__)
MUTED = False


@contextmanager
def muted():
    """No messages about what happens inside (the demo data creates requests that nobody should be told about)."""
    global MUTED
    MUTED = True
    try:
        yield
    finally:
        MUTED = False


def _after_commit(event: str, fn, *args) -> None:
    if not MUTED:
        transaction.on_commit(partial(_run, event, fn, *args), robust=True)


def _run(event: str, fn, *args) -> None:
    row = EmailSettings.load()
    if row.enabled and row.events.get(event, EVENTS[event]["default"]):
        fn(event, row, *args)


def _queue(event: str, req, users, title: str, intro: str, facts, *, quote: str = "", link=None) -> None:
    """One message for each person: nobody sees the addresses of the others, and each result is known."""
    text, html = layout(title, intro, facts, quote=quote, link=link)
    seen, out = set(), []
    for user in users:
        address = (user.email or "").strip()
        if not address or address.lower() in seen or not user.is_active or user.is_api_client:
            continue
        seen.add(address.lower())
        out.append(EmailMessageLog(event=event, to=address, subject=subject(title), text=text, html=html, process_code=req.process_code))
    service.queue(out)


def _name(req) -> str:
    from apps.processes.models import ProcessNode

    name = ProcessNode.objects.filter(code=req.process_code).values_list("name", flat=True).first()
    return f"{req.process_code} {name}" if name else req.process_code


def _model(req) -> str:
    return req.entity_label.removeprefix(req.process_code).strip()


def _url(row: EmailSettings, path: str, label: str) -> tuple[str, str] | None:
    return (label, row.app_url.rstrip("/") + path) if row.app_url else None


def approvers_of(req, step) -> list:
    """
    The people whose decision is awaited. Library-wide approvers may act on every step, but get the message only when
    the step has nobody else.
    """
    from apps.accounts.models import User
    from apps.governance import chain
    from apps.governance.services import _process_of

    if step is None:
        return []
    _, process = _process_of(req)
    d = chain.Directory()
    ids = chain.awaited(req, step, process, d)
    ids = ids & d.approvers.get(None, set()) or ids  # of the stand-ins, the approvers before the administrators
    return list(User.objects.filter(pk__in=ids, is_active=True))


# ---------------------------------------------------------------- the events
def approval_requested(req) -> None:
    _after_commit("approval_requested", _approval_requested, req.pk)


def _approval_requested(event, row, pk) -> None:
    from apps.governance import chain
    from apps.governance.models import ApprovalRequest

    req = ApprovalRequest.objects.get(pk=pk)
    step = chain.current_step(req)
    if req.status != "pending" or step is None:
        return
    _queue(
        event,
        req,
        approvers_of(req, step),
        f"Approval needed: {_model(req)} of {_name(req)}",
        "A process model waits for your decision.",
        [
            ("Process", _name(req)),
            ("Model", _model(req)),
            ("Submitted by", req.submitted_label),
            ("Your step", f"{step.name} · {step.scope_label}" if step.name else step.scope_label),
            *([("Workflow", req.workflow_name)] if req.workflow_name else []),
            ("Change", req.change_class.capitalize()),
        ],
        quote=req.submit_comment,
        link=_url(row, "/approvals", "Review the request"),
    )


def decided(req) -> None:
    _after_commit("approved" if req.status == "approved" else "rejected", _decided, req.pk)
    if req.status == "approved":
        _after_commit("published", _published, req.pk)


def _decided(event, row, pk) -> None:
    from apps.governance.models import ApprovalRequest

    req = ApprovalRequest.objects.select_related("submitted_by").get(pk=pk)
    if not req.submitted_by:
        return
    approved = event == "approved"
    _queue(
        event,
        req,
        [req.submitted_by],
        f"{'Approved' if approved else 'Rejected'}: {_model(req)} of {_name(req)}",
        "Your model is approved. It is the approved version now."
        if approved
        else "Your model was not approved. It is a draft again: correct it and submit it again.",
        [("Process", _name(req)), ("Model", _model(req)), ("Decided by", req.decided_label)],
        quote=req.decision_comment,
        link=_url(row, f"/library/{req.process_code}", "Open the process"),
    )


def _published(event, row, pk) -> None:
    from apps.accounts.models import User
    from apps.governance.models import ApprovalRequest
    from apps.governance.services import _process_of
    from apps.processes.models import AccessGrant

    req = ApprovalRequest.objects.get(pk=pk)
    _, process = _process_of(req)
    if process is None:
        return
    nodes = [process.pk, *(n.pk for n in process.ancestors())]
    ids = AccessGrant.objects.filter(node_id__in=nodes, role__in=["viewer", "modeler"]).values_list("user_id", flat=True)
    _queue(
        event,
        req,
        User.objects.filter(pk__in=set(ids), is_active=True).exclude(pk=req.submitted_by_id),
        f"New approved model: {_model(req)} of {_name(req)}",
        "A process in your area has a new approved model.",
        [("Process", _name(req)), ("Model", _model(req))],
        link=_url(row, f"/library/{req.process_code}", "Open the process"),
    )


def withdrawn(req, step) -> None:
    """``step``: the step that was waiting (the caller cancels it)."""
    if MUTED or not EmailSettings.load().enabled:
        return
    try:
        with transaction.atomic():  # a database error here must not undo the withdrawal
            ids = [u.pk for u in approvers_of(req, step)]
    except Exception:
        log.exception("No e-mail about the withdrawal of request %s", req.pk)
        return
    if ids:
        _after_commit("withdrawn", _withdrawn, req.pk, ids)


def _withdrawn(event, row, pk, ids) -> None:
    from apps.accounts.models import User
    from apps.governance.models import ApprovalRequest

    req = ApprovalRequest.objects.get(pk=pk)
    _queue(
        event,
        req,
        User.objects.filter(pk__in=ids),
        f"Withdrawn: {_model(req)} of {_name(req)}",
        "This request was withdrawn. You do not need to decide it any more.",
        [("Process", _name(req)), ("Model", _model(req)), ("Submitted by", req.submitted_label)],
    )
