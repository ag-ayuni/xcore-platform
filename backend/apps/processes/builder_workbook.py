"""
Model builder template — one Excel file per process to describe its roles, activities and tasks without BPMN.

Download it (filled with what the process already has), complete it, upload it: the Process Hub checks every row,
generates the BPMN model and fills the roles, activities and tasks (``generator.generate_model``).

Sheets: How to fill · Process · Roles · Activities · Tasks · Lists
"""

from __future__ import annotations

import io

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

from apps.core.exceptions import DomainError
from apps.core.uploads import check_workbook, plain_text

from . import generator
from .l5_diagram import L5_TYPES
from .models import ProcessNode

# every step type: activities, intermediate events and end events (BPMN 2.0)
TYPES = (
    [label for _tag, label in generator.ACTIVITY_KINDS.values()]
    + [label for _tag, _d, label in generator.EVENT_KINDS.values()]
    + [label for _tag, _d, label in generator.END_KINDS.values()]
)
MARKERS = list(generator.MARKERS.values())
GATEWAYS = [label for _tag, label in generator.GATEWAYS.values()]
JOINS = [g for g in GATEWAYS if not g.startswith("Event")]
BOUNDARY = list(generator.BOUNDARY_KINDS.values())
STARTS = [label for _d, label in generator.START_KINDS.values()]
ENDS = [label for _t, _d, label in generator.END_KINDS.values()]
YES_NO = ["Yes", "No"]

ROLE_COLS = [
    ("name", "Role name *", 34, "A job function, never a person — e.g. Quantity Surveyor"),
    ("kind", "Kind *", 18, "Al-Ayuni role or External party"),
    ("sub_job_family", "Sub job family", 44, "Pick from the list (Al-Ayuni roles)"),
]
ACT_COLS = [
    ("seq", "No. *", 7, "01, 02 … in the order the work flows"),
    ("name", "Step name *", 38, "Activity: verb + object — e.g. Approve payment certificate · Event: e.g. Wait 2 days"),
    ("role", "Role (who does it) *", 30, "A role from the Roles sheet"),
    (
        "type",
        "Type *",
        24,
        "Activity (User / System / Manual / Script / Business rule / Send / Receive task, Call activity, Sub-process) or an event (Timer, Message, Signal … or an End event)",
    ),
    ("description", "Description", 44, "How the work flows — what is done and passed on"),
    ("system", "System", 20, "Application used — required for System task"),
    ("data_in", "Input", 26, "What comes in"),
    ("data_out", "Output", 26, "What goes out"),
    ("sla", "SLA", 16, "e.g. ≤ 1 working day"),
    ("control_point", "Control point", 32, "Control: what is verified"),
    ("decision_point", "Decision question", 30, "A question ending with ? — draws a gateway after the step"),
    ("gateway", "Gateway type", 22, "Exclusive (one path, default) · Inclusive (one or more) · Parallel (all) · Event-based · Complex"),
    ("decision_exits", "Paths (exits)", 26, "e.g. Yes → 04; No → 02  ·  parallel: 03, 04  (step numbers, or end)"),
    ("next", "Then go to", 11, "Only when the next step is not the row below: a step number, end, or none"),
    ("join", "Join before", 16, "Paths meet here: Parallel / Inclusive / Exclusive gateway before the step"),
    ("marker", "Marker", 20, "Loop · Multi-instance (parallel) · Multi-instance (sequential)"),
    (
        "boundary_type",
        "Boundary event",
        15,
        "On the activity's border: Timer, Error, Escalation, Message, Signal, Conditional, Compensation",
    ),
    ("boundary_label", "Boundary label", 20, "e.g. 2 working days"),
    ("boundary_target", "Boundary goes to", 13, "Step number or end"),
    ("boundary_interrupting", "Interrupting", 12, "Yes (default): stops the activity · No: runs alongside"),
    ("partner", "Message partner", 20, "External party (own pool) the step sends to / receives from"),
    ("note", "Note (annotation)", 28, "Text annotation drawn above the step"),
    ("traceable", "Traceable", 11, "Yes when the step leaves a timestamp in a system"),
    ("task_id", "Activity ID (keep)", 18, "Filled by the Process Hub for existing activities — leave it, or empty for new ones"),
]
L5_LABELS = [label for tag, label in generator.ACTIVITY_KINDS.values() if tag in L5_TYPES]
TASK_COLS = [
    ("activity", "Activity No. *", 12, "The No. of the activity on the Activities sheet"),
    ("description", "Task description *", 44, "Imperative verb + object + qualifier, ≤ 25 words"),
    ("performer", "Performer (role) *", 28, "Who does this step (Roles sheet) — its swimlane in the L5 diagram of the activity"),
    ("system_screen", "System screen", 30, "System > menu > screen"),
    ("transaction", "Transaction", 18, ""),
    ("form_used", "Form used", 18, ""),
    ("validation_rules", "Validation rules", 34, "Each business rule once"),
    ("is_control", "Control task", 12, "Yes when the task verifies something"),
    ("evidence_retained", "Evidence retained", 26, "Required for a control task"),
    ("may_wait", "Someone may wait", 14, "Yes when someone can wait on this task"),
    ("escalation_rule", "Escalation rule", 30, "Required when someone may wait"),
    ("frequency", "Frequency", 16, ""),
    ("bpmn_type", "Task type", 18, "User, System, Manual … — empty: same as the activity"),
]

HEAD = PatternFill("solid", fgColor="0F2A4A")
HINT = PatternFill("solid", fgColor="EAF2FB")
REQ = PatternFill("solid", fgColor="FFF4E0")


def _header(ws, cols):
    for i, (_k, title, width, hint) in enumerate(cols, start=1):
        c = ws.cell(row=1, column=i, value=title)
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = HEAD
        c.alignment = Alignment(vertical="center", wrap_text=True)
        h = ws.cell(row=2, column=i, value=hint)
        h.font = Font(italic=True, size=9, color="44546A")
        h.fill = HINT
        h.alignment = Alignment(wrap_text=True, vertical="top")
        ws.column_dimensions[c.column_letter].width = width
    ws.row_dimensions[1].height = 30
    ws.row_dimensions[2].height = 42
    ws.freeze_panes = "A3"


def _list(ws, ref: str, formula: str, prompt: str = ""):
    dv = DataValidation(type="list", formula1=formula, allow_blank=True, showErrorMessage=True)
    dv.error = "Choose a value from the list."
    if prompt:
        dv.prompt = prompt
        dv.showInputMessage = True
    ws.add_data_validation(dv)
    dv.add(ref)


def export_template(process: ProcessNode) -> bytes:
    from apps.core.config import reference_names
    from apps.hcm.models import SubJobFamily

    spec = generator.spec_from_process(process)
    wb = Workbook()
    guide = wb.active
    guide.title = "How to fill"
    lines = [
        (f"Business Process Hub · model builder — {process.code} {process.name}", True),
        ("", False),
        ("Describe the process here; the Process Hub draws the BPMN model for you and fills the roles, activities and tasks.", False),
        ("", False),
        ("1. Process — the trigger (what starts it) and the outcome (what it delivers).", False),
        ("2. Roles — one row per role. Each role becomes a swimlane. Al-Ayuni roles: pick the sub job family.", False),
        ("3. Activities — one row per activity, in the order the work flows (01, 02 …). One role per activity:", False),
        ("   when the work passes to another role, start a new activity. Name = verb + object.", False),
        ("   A decision: write the question (ending with ?) and the paths, e.g.  Yes → 04; No → 02  (or → end).", False),
        ("   Full BPMN 2.0: Type can also be an event (Timer, Message, Signal, Conditional, Escalation … or an End", False),
        ("   event: Error, Terminate …); Gateway type (Exclusive / Inclusive / Parallel / Event-based / Complex) with", False),
        ("   Join before where paths meet; Marker (loop / multi-instance); a Boundary event on an activity (e.g. Timer", False),
        ("   2 days → 07, not interrupting); a Message partner (own pool, message flow); a Note (annotation).", False),
        ("4. Tasks — the L5 steps of each activity: activity No., task, performer (role) and system screen.", False),
        ("", False),
        ("Columns marked * are required. Grey hint rows (row 2) are ignored on import.", False),
        ("Upload on the process: Activities & tasks → Model builder → Excel template → Upload. Use “Check only” first.", False),
        ("The upload replaces the model of the To-Be draft (a new draft is started from the approved version if needed).", False),
        ("Keep the Activity ID column for existing activities so their details and history stay linked.", False),
    ]
    for i, (text, bold) in enumerate(lines, start=1):
        c = guide.cell(row=i, column=1, value=text)
        c.font = Font(bold=bold, size=14 if bold else 11, color="0F2A4A" if bold else "1F2937")
    guide.column_dimensions["A"].width = 120

    ws = wb.create_sheet("Process")
    ws["A1"], ws["B1"] = "Item", "Value"
    for c in ("A1", "B1"):
        ws[c].font = Font(bold=True, color="FFFFFF")
        ws[c].fill = HEAD
    ws["A2"], ws["B2"] = "Process", f"{process.code} · {process.name}"
    ws["A3"], ws["B3"] = "Trigger (start event)", spec["trigger"]
    ws["A4"], ws["B4"] = "Outcome (end event)", spec["outcome"]
    start_label = generator.START_KINDS.get(spec.get("start_event") or "none", generator.START_KINDS["none"])[1]
    end_key = "end" if (spec.get("end_event") or "none") == "none" else f"end-{spec['end_event']}"
    end_label = generator.END_KINDS.get(end_key, generator.END_KINDS["end"])[2]
    ws["A5"], ws["B5"] = "Start event type", start_label
    ws["A6"], ws["B6"] = "End event type", end_label
    ws["A7"], ws["B7"] = "Show inputs / outputs as data objects", "Yes" if spec.get("show_data_objects") else "No"
    ws["A8"], ws["B8"] = "External partners (own pools)", ", ".join(spec.get("partners") or [])
    ws["A9"], ws["B9"] = "Start message comes from (partner)", spec.get("start_partner", "")
    ws["A10"], ws["B10"] = "End message goes to (partner)", spec.get("end_partner", "")
    ws.column_dimensions["A"].width = 36
    ws.column_dimensions["B"].width = 80
    for r in range(3, 11):
        ws.cell(row=r, column=2).fill = REQ

    # lists
    lists = wb.create_sheet("Lists")
    sjfs = list(SubJobFamily.objects.select_related("job_family").order_by("name"))
    heads = ["Sub job family", "Type", "Yes/No", "Kind", "Frequency", "Marker", "Gateway", "Join", "Boundary", "Start", "End", "Task type"]
    for i, h in enumerate(heads, start=1):
        lists.cell(row=1, column=i, value=h)
    for col, values in ((6, MARKERS), (7, GATEWAYS), (8, JOINS), (9, BOUNDARY), (10, STARTS), (11, ENDS), (12, L5_LABELS)):
        for i, v in enumerate(values, start=2):
            lists.cell(row=i, column=col, value=v)
    for i, s in enumerate(sjfs, start=2):
        lists.cell(row=i, column=1, value=f"{s.code} · {s.name}")
    for i, t in enumerate(TYPES, start=2):
        lists.cell(row=i, column=2, value=t)
    for i, t in enumerate(YES_NO, start=2):
        lists.cell(row=i, column=3, value=t)
    for i, t in enumerate(["Al-Ayuni role", "External party"], start=2):
        lists.cell(row=i, column=4, value=t)
    freqs = sorted(reference_names("frequency"))
    for i, t in enumerate(freqs, start=2):
        lists.cell(row=i, column=5, value=t)
    sjf_label = {s.code: f"{s.code} · {s.name}" for s in sjfs}

    roles = wb.create_sheet("Roles")
    _header(roles, ROLE_COLS)
    for i, r in enumerate(spec["roles"], start=3):
        roles.cell(row=i, column=1, value=r["name"])
        roles.cell(row=i, column=2, value="External party" if r["external"] else "Al-Ayuni role")
        roles.cell(row=i, column=3, value=sjf_label.get(r["sub_job_family"] or "", ""))
    _list(ws, "B5", f"=Lists!$J$2:$J${len(STARTS) + 1}")
    _list(ws, "B6", f"=Lists!$K$2:$K${len(ENDS) + 1}")
    _list(ws, "B7", "=Lists!$C$2:$C$3")
    _list(roles, "B3:B200", "=Lists!$D$2:$D$3")
    _list(roles, "C3:C200", f"=Lists!$A$2:$A${max(2, len(sjfs) + 1)}")

    acts = wb.create_sheet("Activities")
    _header(acts, ACT_COLS)
    for i, a in enumerate(spec["activities"], start=3):
        kind = a.get("type") or "user"
        b = a.get("boundary") or {}
        values = {
            **a,
            "seq": f"{i - 2:02d}",
            "type": _kind_label(kind),
            "traceable": "Yes" if a.get("traceable") else "No",
            "gateway": generator.GATEWAYS[a["gateway"]][1] if a.get("gateway") else "",
            "join": generator.GATEWAYS[a["join"]][1] if a.get("join") else "",
            "marker": generator.MARKERS.get(a.get("marker") or "none", "") if a.get("marker") not in (None, "none") else "",
            "boundary_type": generator.BOUNDARY_KINDS.get(b.get("type", ""), "") if b else "",
            "boundary_label": b.get("label", ""),
            "boundary_target": b.get("target", ""),
            "boundary_interrupting": ("Yes" if b.get("interrupting", True) else "No") if b else "",
        }
        for j, (key, *_r) in enumerate(ACT_COLS, start=1):
            acts.cell(row=i, column=j, value=values.get(key, ""))
    _list(acts, "C3:C300", "=Roles!$A$3:$A$200", "Pick the role (Roles sheet)")
    col = {key: i for i, (key, *_r) in enumerate(ACT_COLS, start=1)}

    def letter(key: str) -> str:
        return acts.cell(row=1, column=col[key]).column_letter

    _list(acts, f"{letter('type')}3:{letter('type')}300", f"=Lists!$B$2:$B${len(TYPES) + 1}")
    _list(acts, f"{letter('gateway')}3:{letter('gateway')}300", f"=Lists!$G$2:$G${len(GATEWAYS) + 1}")
    _list(acts, f"{letter('join')}3:{letter('join')}300", f"=Lists!$H$2:$H${len(JOINS) + 1}")
    _list(acts, f"{letter('marker')}3:{letter('marker')}300", f"=Lists!$F$2:$F${len(MARKERS) + 1}")
    _list(acts, f"{letter('boundary_type')}3:{letter('boundary_type')}300", f"=Lists!$I$2:$I${len(BOUNDARY) + 1}")
    for key in ("boundary_interrupting", "traceable"):
        _list(acts, f"{letter(key)}3:{letter(key)}300", "=Lists!$C$2:$C$3")

    tasks = wb.create_sheet("Tasks")
    _header(tasks, TASK_COLS)
    row = 3
    for n, a in enumerate(spec["activities"], start=1):
        for t in a.get("tasks", []):
            values = {
                **t,
                "activity": f"{n:02d}",
                "is_control": "Yes" if t["is_control"] else "No",
                "may_wait": "Yes" if t["may_wait"] else "No",
                "bpmn_type": next((label for tag, label in generator.ACTIVITY_KINDS.values() if tag == t.get("bpmn_type")), ""),
            }
            for j, (key, *_r) in enumerate(TASK_COLS, start=1):
                tasks.cell(row=row, column=j, value=values.get(key, ""))
            row += 1
    _list(tasks, "A3:A2000", "=Activities!$A$3:$A$300", "The activity No.")
    _list(tasks, "C3:C2000", "=Roles!$A$3:$A$200", "Pick the performer (Roles sheet)")
    _list(tasks, "H3:H2000", "=Lists!$C$2:$C$3")
    _list(tasks, "J3:J2000", "=Lists!$C$2:$C$3")
    _list(tasks, "M3:M2000", f"=Lists!$L$2:$L${len(L5_LABELS) + 1}")
    if freqs:
        _list(tasks, "L3:L2000", f"=Lists!$E$2:$E${len(freqs) + 1}")
    for sheet in (acts, tasks, roles):
        for col in sheet.iter_cols(min_row=3, max_row=3):
            for c in col:
                c.alignment = Alignment(vertical="top", wrap_text=True)
    wb.move_sheet("Lists", offset=10)
    lists.sheet_state = "hidden"
    out = io.BytesIO()
    for ws in wb:
        plain_text(ws)
    wb.save(out)
    return out.getvalue()


def _kind_label(kind: str) -> str:
    if kind in generator.ACTIVITY_KINDS:
        return generator.ACTIVITY_KINDS[kind][1]
    meta = generator.EVENT_KINDS.get(kind) or generator.END_KINDS.get(kind)
    return meta[2] if meta else kind


def _text(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip()


def _yes(v) -> bool:
    return _text(v).lower() in {"yes", "y", "true", "1", "x", "✓"}


def _rows(ws, cols):
    """(row number, {key: value}) for the data rows (from row 3), skipping empty rows."""
    keys = [k for k, *_ in cols]
    for r, values in enumerate(ws.iter_rows(min_row=3, max_col=len(cols), values_only=True), start=3):
        rec = {k: values[i] if i < len(values) else None for i, k in enumerate(keys)}
        if any(_text(v) for v in rec.values()):
            yield r, rec


def read_template(process: ProcessNode, file_obj) -> tuple[dict, list[dict]]:
    """Excel → (spec, problems). Problems point at sheet / row / column."""
    check_workbook(file_obj)
    try:
        wb = load_workbook(file_obj, data_only=True, read_only=True)
    except Exception as exc:  # noqa: BLE001
        raise DomainError("This is not an Excel workbook (.xlsx).", code="bad_file") from exc
    missing = [n for n in ("Roles", "Activities", "Tasks") if n not in wb.sheetnames]
    if missing:
        raise DomainError(
            f"This is not the model builder template (missing sheet {', '.join(missing)}). Download it from the process first.",
            code="bad_template",
        )
    problems: list[dict] = []

    def bad(sheet, row, column, message):
        problems.append({"sheet": sheet, "row": row, "column": column, "message": message})

    trigger = outcome = start_event = end_event = start_partner = end_partner = ""
    show_data = False
    partners: list[str] = []
    if "Process" in wb.sheetnames:
        for row in wb["Process"].iter_rows(min_row=2, max_col=2, values_only=True):
            label = _text(row[0]).lower()
            value = _text(row[1]) if len(row) > 1 else ""
            if label.startswith("trigger"):
                trigger = value
            elif label.startswith("outcome"):
                outcome = value
            elif label.startswith("start event"):
                start_event = value
            elif label.startswith("end event"):
                end_event = value.lower().replace(" end event", "").replace("end event", "none").strip() or "none"
            elif label.startswith("show inputs"):
                show_data = _yes(value)
            elif label.startswith("external partners"):
                partners = [p.strip() for p in value.split(",") if p.strip()]
            elif label.startswith("start message"):
                start_partner = value
            elif label.startswith("end message"):
                end_partner = value

    roles = []
    for r, rec in _rows(wb["Roles"], ROLE_COLS):
        name = _text(rec["name"])
        if not name:
            bad("Roles", r, "Role name", "Required.")
            continue
        kind = _text(rec["kind"]).lower()
        sjf = _text(rec["sub_job_family"]).split("·")[0].strip()
        roles.append({"name": name, "external": kind.startswith("external"), "sub_job_family": sjf or None})
    role_names = {x["name"].lower() for x in roles}

    activities: list[dict] = []
    by_no: dict[str, dict] = {}
    for r, rec in _rows(wb["Activities"], ACT_COLS):
        name = _text(rec["name"])
        kind = _text(rec["type"]) or "User task"
        key = generator.KIND_FROM_LABEL.get(kind.lower())
        if key is None:
            bad("Activities", r, "Type", f"“{kind}” — pick a type from the list.")
        is_activity = key is None or generator.kind_group(key) == "activity"
        if not name and is_activity:
            bad("Activities", r, "Step name", "Required.")
            continue
        role = _text(rec["role"])
        if not role and is_activity:
            bad("Activities", r, "Role", f"“{name}” needs a role.")
        elif role and role.lower() not in role_names:
            bad("Activities", r, "Role", f"“{role}” is not on the Roles sheet.")
        no = generator._seq_key(_text(rec["seq"])) if _text(rec["seq"]) else f"{len(activities) + 1:02d}"
        if no in by_no:
            bad("Activities", r, "No.", f"Number {no} is used twice.")
        a = {
            "row": r,
            "no": no,
            "task_id": _text(rec["task_id"]),
            "name": name,
            "role": role,
            "type": kind,
            "traceable": _yes(rec["traceable"]),
            "gateway": _text(rec["gateway"]),
            "join": _text(rec["join"]),
            "marker": _text(rec["marker"]),
            "next": _text(rec["next"]),
            "partner": _text(rec["partner"]),
            "note": _text(rec["note"]),
            "boundary": (
                {
                    "type": _text(rec["boundary_type"]) or "Timer",
                    "label": _text(rec["boundary_label"]),
                    "target": _text(rec["boundary_target"]) or "end",
                    "interrupting": _text(rec["boundary_interrupting"]) or "Yes",
                }
                if _text(rec["boundary_type"]) or _text(rec["boundary_label"])
                else None
            ),
            "tasks": [],
            **{k: _text(rec[k]) for k in generator.ACTIVITY_DETAILS},
        }
        activities.append(a)
        by_no[no] = a
    # activities are generated in the order of their numbers
    activities.sort(key=lambda a: (len(a["no"]), a["no"]))
    renumber = {a["no"]: f"{i:02d}" for i, a in enumerate(activities, start=1)}

    def remap(target: str) -> str:
        key = generator._seq_key(target)
        return "end" if key == "end" else renumber.get(key, target)

    def remap_exits(text: str) -> str:
        parts = [f"{label} → {remap(target)}".strip() for label, target in generator.parse_exits(text)]
        return "; ".join(parts) if parts else text

    for a in activities:
        a["decision_exits"] = remap_exits(a["decision_exits"])
        if a["next"] and a["next"].lower() not in ("none", "end"):
            a["next"] = remap(a["next"])
        if a["boundary"]:
            a["boundary"]["target"] = remap(a["boundary"]["target"])

    for r, rec in _rows(wb["Tasks"], TASK_COLS):
        no = generator._seq_key(_text(rec["activity"]))
        act = by_no.get(no)
        if act is None:
            bad("Tasks", r, "Activity No.", f"No activity {_text(rec['activity']) or '(empty)'} on the Activities sheet.")
            continue
        desc = _text(rec["description"])
        if not desc:
            bad("Tasks", r, "Task description", "Required.")
            continue
        performer = _text(rec["performer"]) or act["role"]
        if performer.lower() not in role_names:
            bad("Tasks", r, "Performer", f"“{performer}” is not on the Roles sheet.")
        task = {k: _text(rec[k]) for k in generator.TASK_FIELDS}
        task.update(performer=performer, is_control=_yes(rec["is_control"]), may_wait=_yes(rec["may_wait"]))
        if _text(rec.get("bpmn_type")):
            task["bpmn_type"] = _text(rec["bpmn_type"])
        act["tasks"].append(task)

    spec = {
        "trigger": trigger,
        "outcome": outcome,
        "start_event": start_event,
        "end_event": end_event,
        "show_data_objects": show_data,
        "partners": partners,
        "start_partner": start_partner,
        "end_partner": end_partner,
        "roles": roles,
        "activities": activities,
    }
    # the generator's own checks, mapped back to rows
    _clean, more = generator.normalise(process, spec)
    for p in more:
        where = p["where"]
        row = None
        if where.startswith(("Activity ", "Step ")):
            idx = int(where.split()[1].split("·")[0]) - 1 if where.split()[1][:2].isdigit() else -1
            if 0 <= idx < len(activities):
                row = activities[idx]["row"]
        bad("Activities" if "task" not in where else "Tasks", row, p["field"], f"{where}: {p['message']}")
    return spec, problems
