"""
Platform settings with defaults. Stored as one JSON row (SystemSetting) and edited on the System settings
page; every key has a default so a fresh installation works without configuration.
"""

from __future__ import annotations

import copy
import re

from django.core.cache import cache

CACHE_KEY = "xcore:settings"
APPROVAL_LEVELS = ("sub_function", "function", "all")
CHANGE_CLASSES = ("editorial", "minor", "major", "structural")

DEFAULTS: dict = {
    "organization": {
        "name": "Al-Ayuni Investment & Contracting",
        "short_name": "Al-Ayuni",
        "platform_name": "X-Core Process Hub",
        "tagline": "Business Process Index & Governance",
        "support_email": "",
    },
    "approvals": {
        # ordered chain of approval steps for a process model version, from the closest scope outwards
        "chain": ["sub_function", "function"],
        "skip_levels_without_approver": True,
        "distinct_approver_per_step": True,
        "global_approvers_can_act_on_any_step": True,
        "overdue_after_days": 5,
        "require_comment_on_approval": False,
        # change control (standard v2.0, lifecycle): the chain used for each change class; an empty
        # list falls back to "chain". Editorial → steward, minor → process owner, major → owner and SME,
        # structural → group leader / head of department, then a library-wide approver.
        "class_chains": {
            "editorial": ["sub_function"],
            "minor": ["sub_function"],
            "major": ["sub_function", "function"],
            "structural": ["sub_function", "function", "all"],
        },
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
}
LEVEL_KEYS = {1: "function", 2: "sub_function", 3: "process"}


def _merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        elif k in out:
            out[k] = v
    return out


def get_settings() -> dict:
    data = cache.get(CACHE_KEY)
    if data is None:
        from .models import SystemSetting

        row = SystemSetting.objects.first()
        data = sanitize(_merge(DEFAULTS, row.data if row else {}))
        cache.set(CACHE_KEY, data, 60)
    return data


def sanitize(data: dict) -> dict:
    """Settings saved by older versions: the domain level is gone from approval chains (v3.0)."""
    ap = data["approvals"]
    if isinstance(ap.get("chain"), list) and "domain" in ap["chain"]:
        ap["chain"] = [c for c in ap["chain"] if c != "domain"] or list(DEFAULTS["approvals"]["chain"])
    for k, v in list((ap.get("class_chains") or {}).items()):
        if isinstance(v, list) and "domain" in v:
            ap["class_chains"][k] = [c for c in v if c != "domain"]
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
    cache.delete(CACHE_KEY)
    return merged


def validate(data: dict) -> None:
    from rest_framework.exceptions import ValidationError

    errors: dict[str, str] = {}
    chain = data["approvals"]["chain"]
    if not isinstance(chain, list) or not chain or any(c not in APPROVAL_LEVELS for c in chain) or len(set(chain)) != len(chain):
        errors["approvals.chain"] = f"Choose one or more distinct levels from {', '.join(APPROVAL_LEVELS)}."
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
        except (re.error, TypeError):
            errors[f"codes.{key}"] = "Not a valid regular expression."
    for cls, ch in (data["approvals"].get("class_chains") or {}).items():
        if cls not in CHANGE_CLASSES or not isinstance(ch, list) or any(c not in APPROVAL_LEVELS for c in ch) or len(set(ch)) != len(ch):
            errors[f"approvals.class_chains.{cls}"] = "Use distinct approval levels."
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
    if not str(data["organization"]["name"]).strip():
        errors["organization.name"] = "Required."
    if errors:
        raise ValidationError(errors)


def code_rule(level: int) -> tuple[str, str]:
    codes = get_settings()["codes"]
    key = LEVEL_KEYS[level]
    return codes[key], codes[f"{key}_hint"]


def chain_for(change_class: str) -> list[str]:
    cfg = get_settings()["approvals"]
    return (cfg.get("class_chains") or {}).get(change_class) or cfg["chain"]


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
