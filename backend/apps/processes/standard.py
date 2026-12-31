"""
Al-Ayuni Corporate Process Modelling Standard — the process profile, L4 activities and L5 tasks.

* ``profile(process)``  — the process profile attributes in eight blocks, Mandatory / Recommended, with fill state.
* ``checks(process)``   — the L3 / L4 / L5 tests and "top checks before you submit".
* ``stage(process)``    — where the process is in the lifecycle (Identify → … → Improve).

Gate (Read Me of the template): no L4 detailing until every Mandatory L3 attribute is filled and an owner is named.
Thresholds (5–15 activities, 25 words per task …) come from System settings → Modelling standard.
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass

from apps.core.config import get_settings, word_list

from . import scoring
from .models import Activity, ProcessNode, ProcessVersion


@dataclass(frozen=True)
class Attr:
    key: str
    label: str
    block: str
    required: bool
    definition: str = ""
    fmt: str = ""
    example: str = ""
    derived: bool = False  # calculated or taken from the model versions — not typed in


# The columns of the Processes sheet, in order (Mandatory = required).
PROFILE: tuple[Attr, ...] = (
    Attr(
        "code",
        "Process ID (Code)",
        "A",
        True,
        "Unique hierarchical ID following the process landscape numbering.",
        "Sub-function-Function-Function#-Sequence",
        "ACM-FIN-13-066",
    ),
    Attr("name", "Standard Process Name", "A", True, "Verb + object, one outcome, 3 to 7 words.", "Free text", "Process Invoice Payment"),
    Attr(
        "function",
        "Function",
        "A",
        True,
        "Higher-level process group it belongs to (L1).",
        "List of functions",
        "FIN - Finance",
        derived=True,
    ),
    Attr(
        "sub_function",
        "Sub-Function",
        "A",
        True,
        "Parent-level process group it belongs to (L2).",
        "List of sub-functions",
        "ACM - Accounting Management",
        derived=True,
    ),
    Attr(
        "description",
        "Description / Purpose",
        "A",
        True,
        "What the process achieves and why it exists.",
        "Free text, 2–5 sentences",
        "Receive, validate, match and approve supplier invoices for payment.",
    ),
    Attr(
        "scope_exclusion",
        "Scope & Exclusion",
        "A",
        False,
        "Explicit start and end of scope boundaries and exclusions.",
        "Free text",
        "In: invoice receipt to approved for payment. Out: payment run.",
    ),
    Attr(
        "start_trigger",
        "Trigger (start) - Input",
        "B",
        True,
        "Business event that starts the process.",
        "Event phrase",
        "Supplier invoice received",
    ),
    Attr(
        "outcome",
        "Outcome (end) - Output",
        "B",
        True,
        "Result(s) when the process completes.",
        "Event phrase",
        "Invoice approved for payment",
    ),
    Attr(
        "previous",
        "Previous Process",
        "B",
        False,
        "The predecessor process providing input to this process.",
        "Process IDs",
        "ACM-FIN-13-065",
    ),
    Attr(
        "next", "Next Process", "B", False, "The successor process which uses the outcome of this process.", "Process IDs", "ACM-FIN-13-068"
    ),
    Attr(
        "to_be_activities",
        "TO-BE Activities",
        "B",
        False,
        "The steps of the process as listed in the Process Data Bank; the start for its L4 activities.",
        "One step per line",
        "1. Receive the request",
    ),
    Attr("sme", "Process SME", "C", True, "Responsible for process documentation, reviews and maintenance.", "Name (Group Coordinator)"),
    Attr(
        "owner",
        "Process Owner",
        "C",
        True,
        "Accountable for the definition, approval, performance and improvement of the process.",
        "Name (Functional Head / Group Leader)",
    ),
    Attr("job_family", "Job Family", "C", True, "Job family executing the process.", "List: job family", "Finance"),
    Attr("sub_job_family", "Sub-Job Family", "C", True, "Sub job family executing the process.", "List: sub job family", "Accounting"),
    Attr(
        "kpis",
        "KPIs",
        "D",
        True,
        "Key measures with target values and measurement frequency.",
        "Process KPIs",
        "Working days from create to accounting <= 5 working days",
    ),
    Attr("slas", "SLA", "D", False, "Terms for a single service.", "SLAs", "Completed within 5 working days"),
    Attr("frequency", "Frequency", "D", False, "How often the process runs.", "Period", "Daily"),
    Attr("volume", "Volume", "D", False, "How many records are involved per run.", "Number with unit", "50 invoices / day"),
    Attr("entities", "Applicable Entities", "E", True, "Entities where the process applies.", "HLD, ISB, EQP, PRD", "ISB, EQP"),
    Attr(
        "domains", "Applicable Domain", "E", True, "Domain(s) the process serves.", "Applicable domains", "Project Management Support (PMS)"
    ),
    Attr(
        "max_level",
        "Max Level",
        "E",
        False,
        "Highest organization level the process reaches.",
        "Holding (L1) / BU (L2) / Business Unit (L2) / Project (L3)",
        "Project (L3)",
    ),
    Attr("in_projects", "Applicable in Projects", "E", True, "Is it applicable in projects?", "Yes / No", "Yes"),
    Attr(
        "delivery_location",
        "Offshore / Onshore",
        "E",
        True,
        "Location where most of the activities can be executed.",
        "Onshore / Offshore",
        "Offshore",
    ),
    Attr(
        "policies",
        "Policies and Regulations",
        "E",
        False,
        "Linked policies, standards, regulations, laws.",
        "Text",
        "Procurement Policy v4; VAT regulation",
    ),
    Attr(
        "systems",
        "Executing Systems",
        "F",
        True,
        "Applications supporting the process (one or more).",
        "Applicable systems",
        "Oracle Fusion, Oracle Unifier, Tekwin",
    ),
    Attr(
        "automation_level",
        "Automation Level",
        "F",
        True,
        "Current automation status.",
        "Manual / Partially Automated / Fully Automated",
        "Partially Automated",
    ),
    *(
        Attr(f"score_{c.key}", f"{c.label} ({round(c.weight * 100)}%)", "G", True, c.guidance, "1–5 (higher is better)")
        for c in scoring.CRITERIA
    ),
    Attr(
        "priority",
        "Prioritization Score (Weighted)",
        "G",
        True,
        "Weighted score of the ten criteria.",
        "Percentage (calculated)",
        "89%",
        derived=True,
    ),
    Attr(
        "state",
        "State (As-Is / To-Be)",
        "H",
        True,
        "Which perspective the current model represents.",
        "As-Is / To-Be",
        "To-Be",
        derived=True,
    ),
    Attr("version", "Version", "H", True, "Version number of the current model.", "Text", "v1.2", derived=True),
    Attr("doc_status", "Status", "H", True, "Workflow status.", "Draft → In Review → Approved → Retired", "Draft", derived=True),
    Attr("status_date", "Last Status Date", "H", True, "Date of the last status change.", "Date", "01/01/2027", derived=True),
)
MAX_LEVELS = ("Holding (L1)", "BU (L2)", "Business Unit (L2)", "Project (L3)")
BLOCKS = {
    "A": "Identity",
    "B": "Boundaries",
    "C": "Ownership",
    "D": "Performance",
    "E": "Applicability",
    "F": "Systems",
    "G": "Prioritization",
    "H": "Governance",
}
STAGES = ("Identify", "Define L3", "Model L4", "Detail L5", "Review and approve", "Publish", "Execute and monitor", "Improve")


def current_model(process: ProcessNode) -> ProcessVersion | None:
    """The version the L3 record describes: the latest To-Be (else As-Is) that is open or approved."""
    versions = [v for v in process.versions.all() if v.status not in (ProcessVersion.Status.RETIRED, ProcessVersion.Status.SUPERSEDED)]
    if not versions:
        versions = list(process.versions.all())
    if not versions:
        return None
    to_be = [v for v in versions if v.kind == ProcessVersion.Kind.TO_BE]
    pool = to_be or versions
    return max(pool, key=lambda v: (v.updated_at or v.created_at, v.pk))


def governance(process: ProcessNode) -> dict:
    """State, Version, Status and Last Status Date (process profile columns AL–AO), from the model versions."""
    v = current_model(process)
    if v is None:
        return {"state": "", "version": "", "status": "", "status_date": None, "version_id": None}
    status = "In Review" if v.status == ProcessVersion.Status.IN_REVIEW else v.status
    if process.status == ProcessNode.Status.RETIRED:
        status = "Retired"
    when = v.approved_at if v.status == ProcessVersion.Status.APPROVED and v.approved_at else (v.updated_at or v.created_at)
    return {"state": v.kind, "version": f"v{v.version}", "status": status, "status_date": when, "version_id": v.pk}


def _cfg() -> dict:
    return get_settings()["standard"]


def _value(process: ProcessNode, key: str) -> bool:
    """Is attribute ``key`` filled for the process?"""
    if key == "previous":
        return bool(process.previous_note.strip()) or bool(process.previous_processes.all())
    if key == "next":
        return bool(process.next_note.strip()) or bool(process.next_processes.all())
    if key == "function":
        return bool(process.parent and process.parent.parent)
    if key == "sub_function":
        return bool(process.parent)
    if key == "kpis":
        return any(m.kind == "KPI" for m in process.measures.all())
    if key == "slas":
        return any(m.kind == "SLA" for m in process.measures.all())
    if key.startswith("score_"):
        return key[6:] in scoring.clean(process.scores)
    if key == "priority":
        return process.priority["percent"] is not None
    if key in ("state", "version", "doc_status", "status_date"):
        return bool(process.versions.all())
    if key == "in_projects":
        return process.in_projects is not None
    value = getattr(process, key, "")
    return bool(value.strip() if isinstance(value, str) else value)


def profile(process: ProcessNode) -> dict:
    attrs = [
        {"key": a.key, "label": a.label, "block": a.block, "required": a.required, "derived": a.derived, "filled": _value(process, a.key)}
        for a in PROFILE
    ]
    blocks = []
    for b, title in BLOCKS.items():
        items = [a for a in attrs if a["block"] == b]
        blocks.append({"id": b, "title": title, "filled": sum(a["filled"] for a in items), "total": len(items)})
    filled = sum(a["filled"] for a in attrs)
    return {
        "attributes": attrs,
        "blocks": blocks,
        "filled": filled,
        "total": len(attrs),
        "percent": round(100 * filled / len(attrs)),
        "missing_required": [a["label"] for a in attrs if a["required"] and not a["filled"] and not a["derived"]],
        "governance": governance(process),
        "priority": process.priority,
    }


def missing_required(process: ProcessNode) -> list[str]:
    """Mandatory attributes people still have to fill (calculated ones follow from the others)."""
    return [a.label for a in PROFILE if a.required and not a.derived and not _value(process, a.key)]


def template() -> dict:
    """The process profile: attribute definitions, blocks and the scoring criteria (for forms and help)."""
    return {
        "attributes": [
            {
                "key": a.key,
                "label": a.label,
                "block": a.block,
                "required": a.required,
                "definition": a.definition,
                "format": a.fmt,
                "example": a.example,
                "derived": a.derived,
            }
            for a in PROFILE
        ],
        "blocks": [{"id": k, "title": v} for k, v in BLOCKS.items()],
        "criteria": scoring.catalogue(),
        "frequency_score": scoring.FREQUENCY_SCORE,
        "choices": {
            "delivery_location": [c for c, _ in ProcessNode.Location.choices],
            "automation_level": [c for c, _ in ProcessNode.AutomationLevel.choices],
            "frequency": [c for c, _ in ProcessNode.Frequency.choices],
            "max_level": list(MAX_LEVELS),
        },
    }


# --------------------------------------------------------------------- helpers
def _words(text: str) -> list[str]:
    return re.findall(r"[\w'’/-]+", text or "")


def _starts_with_verb(text: str, verbs: set[str]) -> bool:
    w = _words(text)
    return bool(w) and w[0].capitalize() in verbs


def _activities(process: ProcessNode) -> list[Activity]:
    if "activities" in getattr(process, "_prefetched_objects_cache", {}):  # a list of processes loads them in one go
        return sorted((a for a in process.activities.all() if a.in_current_model), key=lambda a: (a.order, a.task_id))
    return list(process.activities.filter(in_current_model=True).prefetch_related("tasks").order_by("order", "task_id"))


def sequence_map(acts: list[Activity]) -> dict[int, str]:
    """Activity sequence numbers 01, 02 … in flow order (left to right)."""
    return {a.pk: f"{i:02d}" for i, a in enumerate(acts, start=1)}


def _short(items: list[str], n: int = 6) -> str:
    return ", ".join(items[:n]) + (f" … (+{len(items) - n})" if len(items) > n else "")


# --------------------------------------------------------------------- checks
def checks(process: ProcessNode) -> list[dict]:
    cfg = _cfg()
    modelling = get_settings()["modelling"]
    verbs = {v.capitalize() for v in word_list(cfg["approved_verbs"])}
    forbidden = [f.lower() for f in word_list(cfg["forbidden_task_starts"])]
    acts = _activities(process)
    seq = sequence_map(acts)
    tasks = [t for a in acts for t in a.tasks.all()]
    measures = list(process.measures.all())
    kpis = [m for m in measures if m.kind == "KPI"]
    out: list[dict] = []

    def add(cid, level, label, ok, detail="", required=True):
        out.append({"id": cid, "level": level, "label": label, "ok": bool(ok), "detail": detail, "required": required})

    # ---------------- L3
    missing = missing_required(process)
    add(
        "l3_profile",
        "L3",
        "Process profile: every required field is filled",
        not missing,
        _short(missing) or "Complete",
        required=modelling["require_complete_main_data_to_submit"],
    )
    n = len(_words(process.name))
    given = bool(process.source_name) and process.name == process.source_name  # as in the Process Data Bank: accepted as it is
    add(
        "l3_name_length",
        "L3",
        f"Name has {cfg['l3_name_min_words']}–{cfg['l3_name_max_words']} words",
        given or cfg["l3_name_min_words"] <= n <= cfg["l3_name_max_words"],
        f"{n} words",
        required=False,
    )
    add("l3_name_verb", "L3", "Name is verb + object", given or _starts_with_verb(process.name, verbs), process.name, required=False)
    owner, sme = process.owner.strip().lower(), process.sme.strip().lower()
    add(
        "l3_owner_sme",
        "L3",
        "Process owner and SME are named, and are different people",
        owner and sme and owner != sme,
        f"{process.owner or '—'} / {process.sme or '—'}",
    )
    prio = process.priority
    add(
        "l3_scores",
        "L3",
        "All ten prioritization criteria are scored (1–5)",
        prio["percent"] is not None,
        f"{prio['percent']}%"
        if prio["percent"] is not None
        else f"{prio['scored']} of {prio['total']} scored, {prio['so_far'] or 0}% so far",
    )
    bad_kpis = [k.name for k in kpis if not k.target.strip()]
    add(
        "l3_kpi",
        "L3",
        "KPIs have a target value",
        (kpis or not cfg["require_kpi"]) and not bad_kpis,
        "No KPI yet" if not kpis else (_short(bad_kpis) or f"{len(kpis)} KPI(s)"),
        required=cfg["require_kpi"] or bool(bad_kpis),
    )
    has_sla = any(m.kind == "SLA" for m in measures)
    add("l3_sla", "L3", "At least one SLA", has_sla, "" if has_sla else "No SLA yet", required=cfg["require_sla"])
    add(
        "l3_prev_next",
        "L3",
        "Previous and next process confirmed",
        _value(process, "previous") and _value(process, "next"),
        "Link the processes or add a note",
        required=False,
    )

    # ---------------- L4
    lo, hi = cfg["activities_min"], cfg["activities_max"]
    add("l4_size", "L4", f"{lo} to {hi} activities", lo <= len(acts) <= hi, f"{len(acts)} activities")
    no_role = [seq[a.pk] for a in acts if not a.lane.strip()]
    add("l4_role", "L4", "One role per activity (every activity sits in a lane)", not no_role, _short(no_role))
    bad_names = [
        f"{seq[a.pk]} {a.name}"
        for a in acts
        if not _starts_with_verb(a.name, verbs) or re.match(r"^(step\s*\d|click|press)\b", a.name.strip(), re.I)
    ]
    add(
        "l4_naming",
        "L4",
        "Activity names are verb + object (the work, not the screen)",
        not bad_names,
        _short(bad_names, 4),
        required=False,
    )
    incomplete = [seq[a.pk] for a in acts if not (a.description.strip() and a.data_in.strip() and a.data_out.strip() and a.system.strip())]
    add("l4_attributes", "L4", "Activities have description, input, output and system", not incomplete, _short(incomplete), required=False)
    mismatch = []
    for prev, cur in zip(acts, acts[1:], strict=False):
        if prev.data_out.strip() and cur.data_in.strip() and prev.data_out.strip().lower() != cur.data_in.strip().lower():
            mismatch.append(f"{seq[prev.pk]}→{seq[cur.pk]}")
    add("l4_handoff", "L4", "Input matches the previous activity's output", not mismatch, _short(mismatch), required=False)
    bad_ctrl = [seq[a.pk] for a in acts if a.control_point.strip() and not a.control_point.strip().lower().startswith("control:")]
    add("l4_control_naming", "L4", 'Control points read "Control: what is verified"', not bad_ctrl, _short(bad_ctrl))
    bad_dec = [
        seq[a.pk] for a in acts if a.decision_point.strip() and not (a.decision_point.strip().endswith("?") and a.decision_exits.strip())
    ]
    add("l4_decisions", "L4", "Decisions are questions with criteria and exits", not bad_dec, _short(bad_dec))

    # ---------------- L5
    without = [seq[a.pk] for a in acts if not a.tasks.all()]
    add(
        "l5_coverage",
        "L5",
        "Every activity is detailed into L5 tasks",
        not without,
        _short(without),
        required=cfg["require_tasks_for_every_activity"],
    )
    too_many = [seq[a.pk] for a in acts if len(a.tasks.all()) > cfg["tasks_max_per_activity"]]
    add("l5_size", "L5", f"At most {cfg['tasks_max_per_activity']} tasks per activity", not too_many, _short(too_many))

    def tseq(t):
        return f"{seq.get(t.activity_id, '??')}.{t.order:02d}"

    no_perf = [tseq(t) for t in tasks if not (t.performer.strip() and t.system_screen.strip())]
    add("l5_performer", "L5", "One performer and one system per task", not no_perf, _short(no_perf))
    wordy = [tseq(t) for t in tasks if len(_words(t.description)) > cfg["task_max_words"]]
    clicky = [tseq(t) for t in tasks if any(t.description.strip().lower().startswith(f) for f in forbidden)]
    add(
        "l5_wording",
        "L5",
        f"Imperative, one action, up to {cfg['task_max_words']} words (no click / scroll)",
        not wordy and not clicky,
        _short(wordy + clicky),
    )
    not_imperative = [tseq(t) for t in tasks if not _starts_with_verb(t.description, verbs)]
    add("l5_verb", "L5", "Tasks start with an approved imperative verb", not not_imperative, _short(not_imperative), required=False)
    rules = Counter(r.strip().lower() for t in tasks for r in t.validation_rules.splitlines() if r.strip())
    repeated = [r for r, c in rules.items() if c > 1]
    add("l5_rules_once", "L5", "Each business rule is stated once", not repeated, _short(repeated, 3), required=False)
    no_evidence = [tseq(t) for t in tasks if t.is_control and not t.evidence_retained.strip()]
    add("l5_evidence", "L5", "Evidence named for every control task", not no_evidence, _short(no_evidence))
    no_esc = [tseq(t) for t in tasks if t.may_wait and not t.escalation_rule.strip()]
    add("l5_escalation", "L5", "Escalation rule wherever someone can wait", not no_esc, _short(no_esc))
    return out


def blocking(process: ProcessNode) -> list[dict]:
    return [c for c in checks(process) if c["required"] and not c["ok"]]


def stage(process: ProcessNode, check_list: list[dict] | None = None) -> dict:
    versions = list(process.versions.all())
    approved_tobe = any(v.kind == ProcessVersion.Kind.TO_BE and v.status == ProcessVersion.Status.APPROVED for v in versions)
    in_review = any(v.status == ProcessVersion.Status.IN_REVIEW for v in versions)
    draft = any(v.status == ProcessVersion.Status.DRAFT for v in versions)
    cl = {c["id"]: c for c in (check_list if check_list is not None else checks(process))}

    def ok(*ids):
        return all(cl[i]["ok"] for i in ids if i in cl)

    if approved_tobe:
        idx = 7 if (draft or in_review) else 6
    elif in_review:
        idx = 4
    elif not ok("l3_profile"):
        idx = 1
    elif not ok("l4_size", "l4_role"):
        idx = 2
    elif not ok("l5_coverage", "l5_performer"):
        idx = 3
    else:
        idx = 4
    return {"index": idx, "name": STAGES[idx], "stages": list(STAGES)}
