"""
Platform settings with defaults. Stored as one JSON row (SystemSetting) and edited on the System settings
page; every key has a default so a fresh installation works without configuration.
"""

from __future__ import annotations

import copy
import re
import threading

from django.core.signals import request_finished, request_started

CHANGE_CLASSES = ("editorial", "minor", "major", "structural")

# the stage of the platform project, shown in the header of every page (in the order a project goes through them)
PROJECT_STAGES = ("development", "testing", "uat", "preproduction", "pilot", "hypercare", "live", "maintenance")

DEFAULTS: dict = {
    "organization": {
        "name": "Al-Ayuni Investment & Contracting",
        "short_name": "Al-Ayuni",
        "platform_name": "Business Process Hub",
        "tagline": "Business Process Index & Governance",
        "support_email": "",
        "stage": "development",
    },
    "approvals": {
        # the workflows themselves are rows of governance.ApprovalWorkflow
        "submitter_may_choose": True,  # when several workflows fit; otherwise the proposed one is used
        "skip_levels_without_approver": True,
        "distinct_approver_per_step": True,
        "global_approvers_can_act_on_any_step": True,
        "overdue_after_days": 5,
        "require_comment_on_approval": False,
        "default_change_class": "major",
    },
    "modelling": {
        "require_as_is_before_to_be": False,
        "require_complete_main_data_to_submit": True,
        "default_review_months": 12,
        "allow_modelers_to_delete": True,
    },
    # Al-Ayuni Corporate Process Modelling Standard v2.0 — thresholds of the L3 / L4 / L5 checks
    "standard": {
        "enforce_on_submit": True,  # block submission while a required check fails
        "l3_name_min_words": 3,
        "l3_name_max_words": 7,
        "activities_min": 5,
        "activities_max": 15,
        "tasks_max_per_activity": 15,
        "task_max_words": 25,
        "require_kpi": True,
        "require_sla": False,  # SLA is recommended in the process profile
        "require_tasks_for_every_activity": False,
        "approved_verbs": (
            "Accept, Acknowledge, Allocate, Analyse, Approve, Archive, Assess, Assign, Attach, Calculate, Cancel, "
            "Capture, Check, Close, Code, Collect, Compare, Confirm, Consolidate, Control, Create, Define, Deliver, "
            "Deploy, Develop, Enter, Escalate, Evaluate, Execute, Forecast, Generate, Handle, Identify, Inspect, Install, Issue, "
            "Maintain, Manage, Match, Measure, Mobilise, Monitor, Negotiate, Notify, Obtain, Onboard, Pay, Perform, "
            "Plan, Post, Prepare, Process, Procure, Produce, Provision, Publish, Receive, Reconcile, Record, Register, "
            "Release, Renew, Report, Request, Resolve, Retrieve, Return, Review, Run, Schedule, Select, Send, Settle, "
            "Sign, Submit, Test, Track, Transfer, Transport, Update, Upload, Validate, Verify"
        ),
        "forbidden_task_starts": "Click, Scroll, Press, Tick, Go to, Navigate",
    },
    "codes": {
        "function": r"[A-Z]{2,6}",
        "sub_function": r"[A-Z]{2,6}",
        "process": r"[A-Z]{2,6}-[A-Z]{2,6}-\d{2}-\d{3}",
        "function_hint": "2–6 upper-case letters, e.g. FIN",
        "sub_function_hint": "2–6 upper-case letters, e.g. ACM",
        "process_hint": "SubFunction-Function-Function#-Sequence, e.g. ACM-FIN-13-066",
    },
    # what can be generated as a document, and where the buttons are shown
    "documents": {
        "sop_enabled": True,
        "sop_layouts": ["full", "short", "work_instruction"],  # built-in templates people can choose
        "sop_default": "full",  # one of them, or "template:<id>" of an uploaded Word template
    },
}
SOP_LAYOUTS = ("full", "short", "work_instruction")
LEVEL_KEYS = {1: "function", 2: "sub_function", 3: "process"}


def _merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        elif k in out:
            out[k] = v
    return out


_request = threading.local()  # the settings of the request this thread is answering


def _start_request(**_kw) -> None:
    _request.data, _request.active = None, True


def _end_request(**_kw) -> None:
    _request.data, _request.active = None, False


request_started.connect(_start_request, dispatch_uid="hub-settings-start")
request_finished.connect(_end_request, dispatch_uid="hub-settings-end")


def get_settings() -> dict:
    """
    Read once for each request. They are not kept longer: the application runs as several processes, and a change made
    through one of them must hold in all of them at once.
    """
    data = getattr(_request, "data", None)
    if data is None:
        from .models import SystemSetting

        row = SystemSetting.objects.order_by("pk").first()
        data = sanitize(_merge(DEFAULTS, row.data if row else {}))
        if getattr(_request, "active", False):
            _request.data = data
    return data


def sanitize(data: dict) -> dict:
    """Settings saved by older versions: codes of the retired domain level."""
    for key in list(data["codes"]):
        if key.startswith("domain"):
            data["codes"].pop(key)
    return data


def save_settings(new: dict, user) -> dict:
    from .models import SystemSetting

    merged = sanitize(_merge(DEFAULTS, new))
    validate(merged)
    row = SystemSetting.objects.first() or SystemSetting()
    row.data = merged
    row.updated_by = user
    row.save()
    _request.data = None
    return merged


def _wrong_types(data: dict, base: dict | None = None, prefix: str = "") -> dict[str, str]:
    """Every value keeps the type of its default (a yes / no stays one), whatever a client sends."""
    names = {bool: "yes or no", int: "a whole number", str: "text", list: "a list", dict: "a group of settings"}
    out: dict[str, str] = {}
    for key, default in (DEFAULTS if base is None else base).items():
        value = data.get(key)
        if type(value) is not type(default):
            out[f"{prefix}{key}"] = f"Must be {names[type(default)]}."
        elif isinstance(default, dict):
            out |= _wrong_types(value, default, f"{prefix}{key}.")
    return out


def validate(data: dict) -> None:
    from rest_framework.exceptions import ValidationError

    errors = _wrong_types(data)
    if errors:
        raise ValidationError(errors)
    days = data["approvals"]["overdue_after_days"]
    if not isinstance(days, int) or not 1 <= days <= 90:
        errors["approvals.overdue_after_days"] = "Between 1 and 90 days."
    months = data["modelling"]["default_review_months"]
    if not isinstance(months, int) or not 1 <= months <= 60:
        errors["modelling.default_review_months"] = "Between 1 and 60 months."
    for key in ("function", "sub_function", "process"):
        pattern = data["codes"][key]
        try:
            re.compile(pattern)
        except re.error, TypeError:
            errors[f"codes.{key}"] = "Not a valid regular expression."
    if data["approvals"].get("default_change_class") not in CHANGE_CLASSES:
        errors["approvals.default_change_class"] = f"One of {', '.join(CHANGE_CLASSES)}."
    st = data["standard"]
    for key, lo, hi in (
        ("l3_name_min_words", 1, 20),
        ("l3_name_max_words", 1, 30),
        ("activities_min", 1, 50),
        ("activities_max", 1, 100),
        ("tasks_max_per_activity", 1, 100),
        ("task_max_words", 5, 100),
    ):
        if not isinstance(st[key], int) or not lo <= st[key] <= hi:
            errors[f"standard.{key}"] = f"Between {lo} and {hi}."
    if not errors and (st["l3_name_min_words"] > st["l3_name_max_words"] or st["activities_min"] > st["activities_max"]):
        errors["standard"] = "Minimums must not exceed maximums."
    docs = data["documents"]
    if not isinstance(docs["sop_layouts"], list) or any(x not in SOP_LAYOUTS for x in docs["sop_layouts"]):
        errors["documents.sop_layouts"] = f"Choose from {', '.join(SOP_LAYOUTS)}."
    if not re.fullmatch(rf"{'|'.join(SOP_LAYOUTS)}|template:\d+", str(docs["sop_default"])):
        errors["documents.sop_default"] = "Choose one of the templates."
    if data["organization"]["stage"] not in PROJECT_STAGES:
        errors["organization.stage"] = f"One of {', '.join(PROJECT_STAGES)}."
    if not str(data["organization"]["name"]).strip():
        errors["organization.name"] = "Required."
    if errors:
        raise ValidationError(errors)


def code_rule(level: int) -> tuple[str, str]:
    codes = get_settings()["codes"]
    key = LEVEL_KEYS[level]
    return codes[key], codes[f"{key}_hint"]


def word_list(text: str) -> list[str]:
    return [w.strip() for w in str(text or "").split(",") if w.strip()]


def reference_names(category: str) -> set[str]:
    from .models import ReferenceItem

    return set(ReferenceItem.objects.filter(category=category, is_active=True).values_list("name", flat=True))


# Starter reference lists (loaded by migration core.0002 on a fresh installation; edit them on the
# Reference data page). Values are (code, name, description).
DEFAULT_REFERENCE: dict[str, list[tuple[str, str, str]]] = {
    "system": [
        ("ORA-FUSION", "Oracle Fusion", "Oracle Fusion Cloud ERP (Financials, Procurement, Projects, SCM)"),
        ("ORA-UNIFIER", "Oracle Unifier", "Project controls and contract administration"),
        ("TEKWIN", "Tekwin", ""),
        ("CANDY", "Candy", "Estimating and project cost control"),
        ("ORA-PROC", "Oracle Fusion Procurement", ""),
        ("ORA-SRC", "Oracle Fusion Sourcing", ""),
        ("ORA-AP", "Payables", "Oracle Fusion Payables"),
        ("ORA-PPM", "Oracle Fusion PPM", "Project Portfolio Management"),
        ("ORA-HCM", "Oracle Fusion HCM", ""),
        ("SUP-PORTAL", "Supplier Portal", ""),
        ("P6", "Primavera P6", "Planning and scheduling"),
        ("M365", "Microsoft 365", "SharePoint, Teams, Outlook"),
    ],
    "document_type": [
        ("POLICY", "Policy", ""),
        ("PROCEDURE", "Procedure", ""),
        ("WI", "Work instruction", ""),
        ("FORM", "Form / template", ""),
        ("DOA", "Delegation of authority", ""),
        ("SLA", "Service level agreement", ""),
    ],
    "control_type": [
        ("PREVENTIVE", "Preventive", "Stops the risk event before it happens"),
        ("DETECTIVE", "Detective", "Finds the risk event after it happens"),
        ("CORRECTIVE", "Corrective", "Limits the impact after detection"),
    ],
    "domain": [
        ("CON", "Construction", ""),
        ("CSP", "Construction Support", ""),
        ("PMG", "Project Management", ""),
        ("PMS", "Project Management Support", ""),
        ("COS", "Corporate Support", ""),
        ("CMG", "Corporate Management & Governance", ""),
    ],
    "frequency": [
        ("PER-TXN", "Per transaction", ""),
        ("DAILY", "Daily", ""),
        ("WEEKLY", "Weekly", ""),
        ("MONTHLY", "Monthly", ""),
        ("QUARTERLY", "Quarterly", ""),
        ("ANNUAL", "Annually", ""),
        ("AD-HOC", "As required", ""),
    ],
    "external_party": [
        ("SUPPLIER", "Supplier", ""),
        ("SUBCON", "Subcontractor", ""),
        ("CLIENT", "Client", ""),
        ("CONSULTANT", "Consultant", ""),
        ("AUTHORITY", "Government authority", ""),
    ],
}


def seed_reference(model=None) -> int:
    """Create the starter lists where a category is still empty. Returns the number of items created."""
    if model is None:
        from .models import ReferenceItem as model  # noqa: N813
    created = 0
    for category, items in DEFAULT_REFERENCE.items():
        if model.objects.filter(category=category).exists():
            continue
        for order, (code, name, desc) in enumerate(items, start=1):
            model.objects.create(category=category, code=code, name=name, description=desc, order=order * 10)
            created += 1
    return created
