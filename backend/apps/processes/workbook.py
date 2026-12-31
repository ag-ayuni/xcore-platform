"""
Excel process register of the Al-Ayuni Business Process Index.

Sheets: Read Me · Processes · L4 Activities · L5 Tasks · L3 Checklist · Reference · Scoring Criteria · Lists.
``export_workbook`` writes the register filled with the processes a user can see; ``import_workbook`` reads it
back (all-or-nothing, every row validated by the API serializers).

Processes sheet: row 1 column names, row 2 definitions, row 3 Required / Recommended,
row 4 format, row 5 example — data from row 6, columns B to AO.

Import rules
* Processes updates the process with that Process ID, or **creates** it under the Sub-Function given (the code
  must follow the numbering rule). KPIs and SLA (one per line) replace the measures when the text changed.
  The Prioritization Score and the governance columns (State, Version, Status, Last Status Date) are calculated.
* L4 Activities updates the attributes of activities that exist in the current model (matched on Activity ID,
  else on Activity Sequence) — activities themselves come from the BPMN model.
* L5 Tasks replaces the tasks of every activity that appears in the sheet.
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass, field

from django.db import transaction
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from apps.core.exceptions import DomainError
from apps.core.models import ReferenceItem
from apps.core.progress import Job, Step, drain, portion
from apps.core.uploads import check_workbook, plain_text
from apps.hcm.models import BusinessUnit

from . import access, scoring, standard
from .models import Activity, ProcessMeasure, ProcessNode, Task
from .serializers import ActivitySerializer, ProcessNodeSerializer, TaskSerializer

HEAD_FILL = PatternFill("solid", fgColor="0B3D66")
REQ_FILL = PatternFill("solid", fgColor="B8892F")
CALC_FILL = PatternFill("solid", fgColor="E8EEF5")
HEAD_FONT = Font(color="FFFFFF", bold=True)
YES = {"y", "yes", "true", "1", "x", "✓"}
FIRST_COL = 2  # column B, as in the template
DATA_ROW = 6

# process profile columns: (header, attribute, profile key for definition / Mandatory / format / example)
L3_COLUMNS: list[tuple[str, str]] = [
    ("Process ID (Code)", "code"),
    ("Standard Process Name", "name"),
    ("Function", "function"),
    ("Sub-Function", "sub_function"),
    ("Description / Purpose", "description"),
    ("Scope & Exclusion", "scope_exclusion"),
    ("Trigger (start) - Input", "start_trigger"),
    ("Outcome (end) - Output", "outcome"),
    ("Previous Process", "previous"),
    ("Next Process", "next"),
    ("TO-BE Activities", "to_be_activities"),
    ("Process SME", "sme"),
    ("Process Owner", "owner"),
    ("Job Family", "job_family"),
    ("Sub-Job Family", "sub_job_family"),
    ("KPIs", "kpis"),
    ("SLA", "slas"),
    ("Applicable Entities", "entities"),
    ("Applicable Domain", "domains"),
    ("Max Level", "max_level"),
    ("Applicable in Projects", "in_projects"),
    ("Offshore / Onshore", "delivery_location"),
    ("Policies and Regulations", "policies"),
    ("Executing Systems", "systems"),
    ("Automation Level", "automation_level"),
    ("Frequency", "frequency"),
    ("Volume", "volume"),
    *((f"{c.label} ({round(c.weight * 100)}%)", f"score_{c.key}") for c in scoring.CRITERIA),
    ("Prioritization Score (Weighted)", "priority"),
    ("State (As-Is / To-Be)", "state"),
    ("Version", "version"),
    ("Status", "doc_status"),
    ("Last Status Date", "status_date"),
]
CALCULATED = {"priority", "state", "version", "doc_status", "status_date"}
# header spellings people meet in copies of the template → attribute
ALIASES = {
    "sub-job familly": "sub_job_family",
    "volume  (9%)": "score_volume",
    "volume (9%)": "score_volume",
    "transaction volume (9%)": "score_volume",
    "automation level/potential (10%)": "score_automation_potential",
    "data availability and quality (5%)": "score_data_quality",
    "process id": "code",
    "process name": "name",
}
KPI_RE = re.compile(r"^(.*?)\s*(<=|>=|≤|≥|<|>|=)\s*(.+)$")
L4_COLUMNS = [
    ("Process ID", "process", True, "L3 ID"),
    ("Activity ID", "task_id", True, "Key: BPMN task id (read-only)"),
    ("Activity Sequence", "sequence", True, "01, 02 … in flow order (read-only)"),
    ("Activity Name", "name", True, "Verb + object — from the BPMN model (read-only)"),
    ("Role", "lane", True, "BPMN lane = job role (read-only)"),
    ("System", "system", True, "Application used"),
    ("Activity Description", "description", True, "HOW the work flows"),
    ("Input", "data_in", True, "Should match the previous activity's output"),
    ("Output", "data_out", True, "What is passed on"),
    ("SLA", "sla", False, "e.g. ≤ 1 working day"),
    ("Control Point", "control_point", False, '"Control: " + what is verified'),
    ("Decision Point", "decision_point", False, "A question ending with ?"),
    ("Decision Exits", "decision_exits", False, "e.g. Yes → 05; No → 07"),
    ("Hand-off to Process", "handoff_to", False, "L3 ID of another process (a link, not a copy)"),
    ("Automation", "automation", False, "Manual / Workflow / Assisted / Automated"),
    ("Traceable", "traceable", False, "Y if the step leaves a timestamp in a system"),
]
L5_COLUMNS = [
    ("Process ID", "process", True, "L3 ID"),
    ("Activity ID", "activity", True, "BPMN task id of the L4 activity"),
    ("Activity Sequence", "_aseq", False, "Read-only"),
    ("Task Sequence", "order", True, "NN.MM or just MM — the order inside the activity"),
    ("Task Description", "description", True, "Imperative verb + object + qualifier, ≤ 25 words"),
    ("Performer", "performer", True, "One role"),
    ("System Screen", "system_screen", True, "System > menu > screen"),
    ("Transaction", "transaction", False, "Transaction or workflow"),
    ("Form Used", "form_used", False, "Form or template"),
    ("Validation Rules", "validation_rules", False, "Each business rule once; one per line"),
    ("Evidence Retained", "evidence_retained", False, "Required for control tasks"),
    ("Escalation Rule", "escalation_rule", False, "Required wherever someone can wait"),
    ("Frequency", "frequency", False, "From Lists › Frequencies"),
    ("Control Task", "is_control", False, "Y / N"),
    ("Someone May Wait", "may_wait", False, "Y / N"),
]
LIST_CATEGORIES = ["system", "domain", "frequency", "document_type", "control_type"]


def _norm(text) -> str:
    return " ".join(str(text or "").replace("\n", " ").split()).strip().lower()


def _style_header(ws, columns):
    for i, (head, _attr, req, help_text) in enumerate(columns, start=1):
        c = ws.cell(row=1, column=i, value=head)
        c.fill = REQ_FILL if req else HEAD_FILL
        c.font = HEAD_FONT
        c.alignment = Alignment(wrap_text=True, vertical="center")
        h = ws.cell(row=2, column=i, value=help_text)
        h.font = Font(italic=True, color="5B6B80", size=9)
        h.alignment = Alignment(wrap_text=True, vertical="top")
        ws.column_dimensions[get_column_letter(i)].width = max(14, min(42, len(head) + 8))
    ws.freeze_panes = "C3"
    ws.row_dimensions[1].height = 30
    ws.row_dimensions[2].height = 42


def _yn(v) -> str:
    return "Y" if v else ""


def _visible_processes(user, codes: list[str] | None):
    qs = ProcessNode.objects.filter(level=3).select_related("parent__parent").order_by("code")
    if (ids := access.visible_node_ids(user)) is not None:
        qs = qs.filter(id__in=ids)
    if codes:
        qs = qs.filter(code__in=codes)
    return qs.prefetch_related("versions", "measures", "risks", "documents", "next_processes", "previous_processes", "activities__tasks")


def measure_text(process: ProcessNode, kind: str) -> str:
    """KPIs / SLA as the template writes them: one per line, e.g. "Working days from create to accounting <= 5 working days"."""
    lines = []
    for m in process.measures.all():
        if m.kind == kind:
            lines.append(" ".join(x for x in (m.name, m.target) if x).strip())
    return "\n".join(lines)


def _domain_label(codes: list[str], names: dict[str, str]) -> str:
    return "; ".join(f"{names.get(c, c)} ({c})" for c in codes)


def _l3_row(p: ProcessNode, domain_names: dict[str, str]) -> list:
    sub = p.parent
    fn = sub.parent if sub else None
    gov = standard.governance(p)
    sc = scoring.clean(p.scores)
    pr = p.priority
    values = {
        "code": p.code,
        "name": p.name,
        "function": f"{fn.shown} - {fn.name}" if fn else "",
        "sub_function": f"{sub.code} - {sub.name}" if sub else "",
        "previous": "; ".join(n.code for n in p.previous_processes.all()) or p.previous_note,
        "next": "; ".join(n.code for n in p.next_processes.all()) or p.next_note,
        "kpis": measure_text(p, "KPI"),
        "slas": measure_text(p, "SLA"),
        "entities": ", ".join(p.entities or []),
        "domains": _domain_label(p.domains or [], domain_names),
        "in_projects": "" if p.in_projects is None else ("Yes" if p.in_projects else "No"),
        "priority": (pr["so_far"] / 100) if pr["so_far"] is not None else "",
        "state": gov["state"],
        "version": gov["version"],
        "doc_status": gov["status"],
        "status_date": gov["status_date"].date() if gov["status_date"] else "",
    }
    for c in scoring.CRITERIA:
        values[f"score_{c.key}"] = sc.get(c.key, "")
    return [values[a] if a in values else getattr(p, a, "") for _h, a in L3_COLUMNS]


def _write_final_l3(ws, processes, domain_names: dict[str, str]) -> None:
    attrs = {a.key: a for a in standard.PROFILE}
    ws.column_dimensions["A"].width = 3
    for i, (head, attr) in enumerate(L3_COLUMNS):
        col = FIRST_COL + i
        meta = attrs.get(attr)
        cell = ws.cell(1, col, head)
        cell.fill = CALC_FILL if attr in CALCULATED else (REQ_FILL if meta and meta.required else HEAD_FILL)
        cell.font = Font(bold=True, color="0B3D66" if attr in CALCULATED else "FFFFFF")
        cell.alignment = Alignment(wrap_text=True, vertical="center")
        for row, text in (
            (2, meta.definition if meta else ""),
            (3, "Required" if meta and meta.required else "Recommended"),
            (4, meta.fmt if meta else ""),
            (5, meta.example if meta else ""),
        ):
            c = ws.cell(row, col, text)
            c.font = Font(
                italic=row != 3, bold=row == 3, color="5B6B80" if row != 3 else ("B8892F" if text == "Required" else "5B6B80"), size=9
            )
            c.alignment = Alignment(wrap_text=True, vertical="top")
        width = 12 if attr.startswith("score_") else 16 if attr in CALCULATED else 26
        ws.column_dimensions[get_column_letter(col)].width = max(width, min(40, len(head) // 2 + 8))
    ws.row_dimensions[1].height = 48
    ws.row_dimensions[2].height = 70
    ws.freeze_panes = ws.cell(DATA_ROW, FIRST_COL + 2)
    first_score = FIRST_COL + next(i for i, (_h, a) in enumerate(L3_COLUMNS) if a.startswith("score_"))
    prio_col = FIRST_COL + next(i for i, (_h, a) in enumerate(L3_COLUMNS) if a == "priority")
    for r, p in enumerate(processes, start=DATA_ROW):
        for i, v in enumerate(_l3_row(p, domain_names)):
            c = ws.cell(r, FIRST_COL + i, v)
            c.alignment = Alignment(wrap_text=True, vertical="top")
        # the weighted score stays live in Excel when people change a score; a criterion without a score adds nothing yet
        terms = "+".join(f"{get_column_letter(first_score + k)}{r}*{c.weight}" for k, c in enumerate(scoring.CRITERIA))
        rng = f"{get_column_letter(first_score)}{r}:{get_column_letter(first_score + len(scoring.CRITERIA) - 1)}{r}"
        ws.cell(r, prio_col, f'=IF(COUNT({rng})=0,"",({terms})/5)').number_format = "0.0%"


def _write_reference(wb, domain_names: dict[str, str]) -> None:
    ref = wb.create_sheet("Reference")
    ref.append(
        ["Domain Name", "Domain Code", "", "Function #", "Function", "Code", "Standard Sub Function", "Sub-Job Family", "Job Family"]
    )
    left = [[n, c] for c, n in domain_names.items()] + [[], ["Entity Name", "Entity Code"]]
    left += [[b.name, b.code] for b in BusinessUnit.objects.order_by("code")]
    right = []
    for fn in ProcessNode.objects.filter(level=1).order_by("order", "code"):
        right.append([fn.number or "", fn.name, fn.shown, "", "", ""])
        for sub in fn.children.filter(level=2).order_by("order", "code"):
            right.append(["", "", sub.code, sub.name, sub.sub_job_family, sub.job_family])
    for i in range(max(len(left), len(right))):
        lrow = left[i] if i < len(left) else []
        rrow = right[i] if i < len(right) else []
        ref.append([*(lrow + [""] * (2 - len(lrow))), "", *rrow])
    for i, w in enumerate((32, 12, 3, 10, 32, 8, 46, 34, 30), start=1):
        ref.column_dimensions[get_column_letter(i)].width = w
        ref.cell(1, i).font = HEAD_FONT
        ref.cell(1, i).fill = HEAD_FILL if i != 3 else PatternFill()
    ref.freeze_panes = "A2"


def _write_scoring(wb) -> None:
    sc = wb.create_sheet("Scoring Criteria")
    sc.append(["Criterion", "Weight", "Score 1", "Score 2", "Score 3", "Score 4", "Score 5", "Guidance"])
    for c in scoring.CRITERIA:
        sc.append([c.label, c.weight, *c.levels, c.guidance])
    sc.append(["Total Weight", scoring.TOTAL_WEIGHT])
    sc.append([])
    sc.append(["Prioritization Score", "Σ(score × weight) / (5 × total weight)"])
    sc.append(["Tie-break", "Business / Strategic Impact, then Financial Impact"])
    sc.append(["Frequency score", "Daily 5 · Weekly 4 · Monthly 3 · Quarterly 2 · Semi-annual / Annual 1"])
    for i, w in enumerate((30, 9, 13, 13, 13, 13, 13, 70), start=1):
        sc.column_dimensions[get_column_letter(i)].width = w
        sc.cell(1, i).font = HEAD_FONT
        sc.cell(1, i).fill = HEAD_FILL


def _write_readme(ws) -> None:
    ws.title = "Read Me"
    lines = [
        ("Al-Ayuni Business Process Index — process register", True),
        ("", False),
        ("Hierarchy: L1 Function → L2 Sub-function → L3 Process (Reference sheet). Domains are an attribute of the process.", False),
        ("Process ID: SubFunctionCode-FunctionCode-Function#-Sequence, e.g. ACM-FIN-13-066.", False),
        (
            "Processes: row 1 names, row 2 definitions, row 3 Required / Recommended, row 4 format, row 5 example. Enter data from row 6.",
            False,
        ),
        ("Gold headers are required; blue ones are recommended; light columns are calculated by the application.", False),
        ('KPIs and SLA: one per line, e.g. "Working days from create to accounting <= 5 working days".', False),
        ('Applicable Entities: codes separated by commas (HLD, ISB, EQP, PRD). Applicable Domain: "Name (CODE)" separated by ;.', False),
        ("Scores: 1–5 per criterion (Scoring Criteria sheet). The Prioritization Score is calculated.", False),
        ("Complete the required fields of a process before detailing its activities.", False),
        ("Importing a row with a new Process ID creates the process under its Sub-Function.", False),
    ]
    for text, bold in lines:
        ws.append([text])
        ws.cell(ws.max_row, 1).font = Font(bold=bold, size=14 if bold else 11, color="0B3D66" if bold else "1F2937")
    ws.column_dimensions["A"].width = 130


def export_workbook(user, codes: list[str] | None = None) -> bytes:
    processes = list(_visible_processes(user, codes))
    domain_names = dict(ReferenceItem.objects.filter(category="domain").order_by("order", "name").values_list("code", "name"))
    wb = Workbook()
    _write_readme(wb.active)
    ws = wb.create_sheet("Processes")
    _write_final_l3(ws, processes, domain_names)
    l4 = wb.create_sheet("L4 Activities")
    _style_header(l4, L4_COLUMNS)
    l5 = wb.create_sheet("L5 Tasks")
    _style_header(l5, L5_COLUMNS)
    chk = wb.create_sheet("L3 Checklist")
    chk.append(["Process ID", "Level", "Check", "Required", "Result", "Detail"])

    for p in processes:
        cl = standard.checks(p)
        acts = sorted([a for a in p.activities.all() if a.in_current_model], key=lambda a: (a.order, a.task_id))
        seq = standard.sequence_map(acts)
        for a in acts:
            l4.append(
                [
                    p.code,
                    a.task_id,
                    seq[a.pk],
                    a.name,
                    a.lane,
                    a.system,
                    a.description,
                    a.data_in,
                    a.data_out,
                    a.sla,
                    a.control_point,
                    a.decision_point,
                    a.decision_exits,
                    a.handoff_to.code if a.handoff_to_id else "",
                    a.automation,
                    _yn(a.traceable),
                ]
            )
            for t in a.tasks.all():
                l5.append(
                    [
                        p.code,
                        a.task_id,
                        seq[a.pk],
                        f"{seq[a.pk]}.{t.order:02d}",
                        t.description,
                        t.performer,
                        t.system_screen,
                        t.transaction,
                        t.form_used,
                        t.validation_rules,
                        t.evidence_retained,
                        t.escalation_rule,
                        t.frequency,
                        _yn(t.is_control),
                        _yn(t.may_wait),
                    ]
                )
        for c in cl:
            chk.append([p.code, c["level"], c["label"], _yn(c["required"]), "Pass" if c["ok"] else "Fail", c["detail"]])
    for i in range(1, 7):
        chk.cell(1, i).fill = HEAD_FILL
        chk.cell(1, i).font = HEAD_FONT
        chk.column_dimensions[get_column_letter(i)].width = 18
    chk.freeze_panes = "B2"
    chk.column_dimensions["C"].width = 60
    chk.column_dimensions["F"].width = 50

    _write_reference(wb, domain_names)
    _write_scoring(wb)

    # ---- Lists (reference data + the fixed lists of the template) and drop-downs
    from apps.hcm.models import JobFamily, SubJobFamily

    lists = wb.create_sheet("Lists")
    labels = dict(ReferenceItem.Category.choices)
    columns: list[tuple[str, list[str]]] = [
        (
            labels.get(cat, cat),
            list(ReferenceItem.objects.filter(category=cat, is_active=True).order_by("order", "name").values_list("name", flat=True)),
        )
        for cat in LIST_CATEGORIES
    ]
    columns += [
        ("Functions", [f"{n.shown} - {n.name}" for n in ProcessNode.objects.filter(level=1).order_by("order", "code")]),
        ("Sub-functions", [f"{n.code} - {n.name}" for n in ProcessNode.objects.filter(level=2).order_by("parent__order", "order", "code")]),
        ("Job families", list(JobFamily.objects.order_by("name").values_list("name", flat=True))),
        ("Sub job families", list(SubJobFamily.objects.order_by("name").values_list("name", flat=True))),
        ("Yes / No", ["Yes", "No"]),
        ("Offshore / Onshore", [c for c, _ in ProcessNode.Location.choices]),
        ("Automation levels", [c for c, _ in ProcessNode.AutomationLevel.choices]),
        ("Process frequencies", [c for c, _ in ProcessNode.Frequency.choices]),
        ("Scores", ["1", "2", "3", "4", "5"]),
    ]
    ranges: dict[str, str] = {}
    for col, (title, names) in enumerate(columns, start=1):
        lists.cell(1, col, title).font = Font(bold=True)
        for r, name in enumerate(names, start=2):
            lists.cell(r, col, name)
        lists.column_dimensions[get_column_letter(col)].width = 30
        if names:
            ranges[title] = f"Lists!${get_column_letter(col)}$2:${get_column_letter(col)}${len(names) + 1}"

    def dropdown(sheet, col: int, title: str, first_row: int):
        if title not in ranges:
            return
        dv = DataValidation(type="list", formula1=ranges[title], allow_blank=True)
        sheet.add_data_validation(dv)
        letter = get_column_letter(col)
        dv.add(f"{letter}{first_row}:{letter}2000")

    col_of = {a: FIRST_COL + i for i, (_h, a) in enumerate(L3_COLUMNS)}
    dropdown(ws, col_of["function"], "Functions", DATA_ROW)
    dropdown(ws, col_of["sub_function"], "Sub-functions", DATA_ROW)
    dropdown(ws, col_of["job_family"], "Job families", DATA_ROW)
    dropdown(ws, col_of["sub_job_family"], "Sub job families", DATA_ROW)
    dropdown(ws, col_of["in_projects"], "Yes / No", DATA_ROW)
    dropdown(ws, col_of["delivery_location"], "Offshore / Onshore", DATA_ROW)
    dropdown(ws, col_of["automation_level"], "Automation levels", DATA_ROW)
    dropdown(ws, col_of["frequency"], "Process frequencies", DATA_ROW)
    for c in scoring.CRITERIA:
        dropdown(ws, col_of[f"score_{c.key}"], "Scores", DATA_ROW)
    dropdown(l5, next(i for i, c in enumerate(L5_COLUMNS, start=1) if c[1] == "frequency"), labels["frequency"], 3)

    # ---- Dictionary of the L4 / L5 sheets
    d = wb.create_sheet("Dictionary")
    d.append(["Sheet", "Attribute", "Required", "Rule / guidance"])
    for a in standard.PROFILE:
        d.append(["Processes", a.label, "Required" if a.required else "Recommended", f"{a.definition} Format: {a.fmt}".strip()])
    for sheet_name, cols in (("L4 Activities", L4_COLUMNS), ("L5 Tasks", L5_COLUMNS)):
        for head, _a, req, help_text in cols:
            d.append([sheet_name, head, _yn(req), help_text])
    for i, w in enumerate((18, 34, 12, 90), start=1):
        d.cell(1, i).fill = HEAD_FILL
        d.cell(1, i).font = HEAD_FONT
        d.column_dimensions[get_column_letter(i)].width = w

    buf = io.BytesIO()
    ours = next(i for i, (_h, a) in enumerate(L3_COLUMNS) if a == "priority")
    for ws in wb:
        plain_text(ws, keep=(get_column_letter(FIRST_COL + ours),) if ws.title == "Processes" else ())
    wb.save(buf)
    return buf.getvalue()


# ======================================================================= import
@dataclass
class ImportResult:
    created: int = 0
    processes: int = 0
    measures: int = 0
    activities: int = 0
    tasks: int = 0
    errors: list[dict] = field(default_factory=list)
    dry_run: bool = False

    def as_dict(self) -> dict:
        return {
            "created": {"processes": self.created},
            "updated": {"processes": self.processes, "measures": self.measures, "activities": self.activities, "tasks": self.tasks},
            "errors": self.errors,
            "dry_run": self.dry_run,
            "ok": not self.errors,
        }


class _Rollback(Exception):
    pass


def _rows(wb, name: str, columns) -> list[tuple[int, dict]]:
    if name not in wb.sheetnames:
        return []
    ws = wb[name]
    heads = [str(c.value or "").strip() for c in ws[1]]
    index = {h: i for i, h in enumerate(heads)}
    missing = [h for h, _a, req, _x in columns if req and h not in index]
    if missing:
        raise DomainError(f'Sheet "{name}" is missing column(s): {", ".join(missing)}.', code="bad_template")
    out = []
    for r, row in enumerate(ws.iter_rows(min_row=3, values_only=True), start=3):
        if not any(v not in (None, "") for v in row):
            continue
        rec = {}
        for head, attr, _req, _x in columns:
            i = index.get(head)
            v = row[i] if i is not None and i < len(row) else None
            rec[attr] = "" if v is None else (str(v).strip() if not isinstance(v, bool | int | float) else v)
        out.append((r, rec))
    return out


def _err(result: ImportResult, sheet: str, row: int, detail) -> None:
    if isinstance(detail, dict):
        msg = "; ".join(f"{k}: {' '.join(map(str, v)) if isinstance(v, list) else v}" for k, v in detail.items())
    else:
        msg = str(detail)
    result.errors.append({"sheet": sheet, "row": row, "message": msg})


def _final_l3_rows(wb) -> list[tuple[int, dict]]:
    """Rows of the Processes sheet as {attribute: value}; finds the columns by their names (row 1)."""
    name = next((n for n in wb.sheetnames if _norm(n) in ("processes", "final l3", "l3 register")), None)
    if name is None:
        return []
    ws = wb[name]
    by_name = {_norm(h): a for h, a in L3_COLUMNS} | ALIASES
    cols: dict[str, int] = {}
    for c in ws[1]:
        key = _norm(c.value)
        attr = by_name.get(key) or next((a for h, a in L3_COLUMNS if key and _norm(h).startswith(key)), None)
        if attr and attr not in cols:
            cols[attr] = c.column - 1
    if "code" not in cols:
        raise DomainError(f'Sheet "{name}" has no "Process ID (Code)" column in row 1.', code="bad_template")
    marker = ws.cell(3, cols["code"] + 1).value
    start = DATA_ROW if _norm(marker) in ("required", "mandatory", "recommended") else 3
    out = []
    for r, row in enumerate(ws.iter_rows(min_row=start, values_only=True), start=start):
        code = row[cols["code"]] if cols["code"] < len(row) else None
        if code in (None, ""):
            continue
        rec = {}
        for attr, i in cols.items():
            v = row[i] if i < len(row) else None
            rec[attr] = "" if v is None else (v if isinstance(v, bool | int | float) else str(v).strip())
        out.append((r, rec))
    return out


def _tokens(text, seps=r"[;,\n]") -> list[str]:
    return [t.strip() for t in re.split(seps, str(text or "")) if t.strip()]


def _node_code(text) -> str:
    """'ACM - Accounting Management' → 'ACM'."""
    return str(text or "").split(" - ", 1)[0].strip().upper()


def _parse_measures(text, kind: str) -> list[dict]:
    out = []
    for line in [x.strip(" •-\t") for x in str(text or "").splitlines() if x.strip()]:
        m = KPI_RE.match(line) if kind == "KPI" else None
        if m and m.group(1).strip():
            name, target = m.group(1).strip(), f"{m.group(2)} {m.group(3).strip()}"
        else:
            name, target = line, ""
        out.append({"kind": kind, "name": name[:150], "target": target[:120]})
    return out


def _l3_data(rec: dict, result, r: int, lookups: dict) -> tuple[dict, dict] | None:
    """Processes row → (serializer data, links/measures). Returns None after recording an error."""
    data: dict = {}
    for attr in (
        "name",
        "description",
        "scope_exclusion",
        "start_trigger",
        "outcome",
        "sme",
        "owner",
        "job_family",
        "sub_job_family",
        "policies",
        "automation_level",
        "frequency",
        "volume",
        "delivery_location",
        "max_level",
        "to_be_activities",
    ):
        if attr in rec:
            data[attr] = str(rec[attr]).strip()
    if "entities" in rec:
        ent = []
        for t in _tokens(rec["entities"]):
            ent.append(lookups["entities"].get(t.lower(), t.upper()))
        data["entities"] = ent
    if "domains" in rec:
        doms = []
        for t in _tokens(rec["domains"]):
            m = re.search(r"\(([A-Z]{2,6})\)\s*$", t)
            doms.append(m.group(1) if m else lookups["domains"].get(t.lower(), t.upper()))
        data["domains"] = list(dict.fromkeys(doms))
    if "in_projects" in rec:
        v = _norm(rec["in_projects"])
        data["in_projects"] = None if v == "" else v in YES
    if "systems" in rec:
        names = []
        for t in _tokens(rec["systems"]):
            key = t.lower()
            names.append(lookups["systems"].get(key) or next((n for k, n in lookups["systems"].items() if k.endswith(" " + key)), t))
        data["systems"] = ", ".join(dict.fromkeys(names))
    scores = {}
    for c in scoring.CRITERIA:
        v = rec.get(f"score_{c.key}")
        if v not in (None, ""):
            scores[c.key] = int(v) if isinstance(v, int | float) and float(v).is_integer() else v
    if any(f"score_{c.key}" in rec for c in scoring.CRITERIA):
        data["scores"] = scores
    extra = {"kpis": rec.get("kpis"), "slas": rec.get("slas"), "previous": rec.get("previous"), "next": rec.get("next")}
    return data, extra


def _links(process: ProcessNode, text, result, sheet: str, r: int) -> tuple[list[ProcessNode], str] | None:
    """'ACM-FIN-13-065; ACM-FIN-13-064' → linked processes; any other text is kept as the note."""
    if text is None:
        return None
    tokens = _tokens(text, r"[;,\n]")
    codes = [t for t in tokens if re.fullmatch(r"[A-Z0-9-]{5,20}", t) and "-" in t]
    found = {n.code: n for n in ProcessNode.objects.filter(level=3, code__in=codes)}
    unknown = [c for c in codes if c not in found]
    if unknown and len(unknown) == len(tokens):
        return [], "; ".join(unknown)[:250]
    note = "; ".join(t for t in tokens if t not in found)[:250]
    return [n for c, n in found.items() if n.pk != process.pk], note


def _same(act: Activity, data: dict) -> bool:
    """
    Nothing in the row differs from the activity: it is left alone. A register that comes back unchanged is always accepted, also
    where an activity does not meet a rule yet (the data quality check reports that).
    """
    now = {k: getattr(act, k) for k in data if k != "handoff_to"} | {"handoff_to": act.handoff_to.code if act.handoff_to_id else None}
    return all(str("" if v is None else v).strip() == str("" if now[k] is None else now[k]).strip() for k, v in data.items())


def import_workbook(user, file_obj, dry_run: bool = False) -> dict:
    return drain(import_steps(user, file_obj, dry_run))


def import_steps(user, file_obj, dry_run: bool = False) -> Job:
    """Check every row of the register and, unless ``dry_run``, save them all together; returns the result."""
    yield Step("read", 0)
    check_workbook(file_obj)
    try:
        wb = load_workbook(file_obj, data_only=True, read_only=False)
    except Exception as exc:  # noqa: BLE001 — any parse failure is a user error
        raise DomainError("This is not a readable .xlsx workbook.", code="bad_file") from exc
    result = ImportResult(dry_run=dry_run)
    ctx = {"request": type("R", (), {"user": user})()}
    procs: dict[str, ProcessNode] = {}

    def process(code: str, sheet: str, row: int) -> ProcessNode | None:
        code = str(code).strip()
        if code in procs:
            return procs[code]
        p = ProcessNode.objects.filter(code=code, level=3).first()
        if p is None:
            _err(result, sheet, row, f"Unknown process {code or '(empty)'} — add it in the Process Repository first.")
            return None
        if not access.can_write_node(user, p):
            _err(result, sheet, row, f"You have no Modeler access on {code}.")
            return None
        procs[code] = p
        return p

    try:
        with transaction.atomic():
            # ---- Processes
            from . import services

            lookups = {
                "entities": {n.lower(): c for c, n in BusinessUnit.objects.values_list("code", "name")},
                "domains": {n.lower(): c for c, n in ReferenceItem.objects.filter(category="domain").values_list("code", "name")},
                "systems": {n.lower(): n for n in ReferenceItem.objects.filter(category="system").values_list("name", flat=True)},
            }
            sheets = (_final_l3_rows(wb), _rows(wb, "L4 Activities", L4_COLUMNS), _rows(wb, "L5 Tasks", L5_COLUMNS))
            total, done = sum(map(len, sheets)), 0
            for r, rec in sheets[0]:
                done += 1
                yield Step("processes", portion(15, 95, done, total), done, len(sheets[0]))
                code = str(rec["code"]).strip()
                parsed = _l3_data(rec, result, r, lookups)
                if parsed is None:
                    continue
                data, extra = parsed
                p = ProcessNode.objects.filter(code=code).first()
                if p is not None and p.level != 3:
                    _err(result, "Processes", r, f"{code} is an L{p.level} node, not a process.")
                    continue
                if p is None:
                    parent = ProcessNode.objects.filter(level=2, code=_node_code(rec.get("sub_function"))).first()
                    if parent is None:
                        _err(
                            result, "Processes", r, f"New process {code}: give an existing Sub-Function (e.g. ACM - Accounting Management)."
                        )
                        continue
                    if not access.can_write_node(user, parent):
                        _err(result, "Processes", r, f"You have no Modeler access on {parent.code} to add {code}.")
                        continue
                    ser = ProcessNodeSerializer(data={**data, "code": code, "level": 3, "parent": parent.pk}, context=ctx)
                    if not ser.is_valid():
                        _err(result, "Processes", r, ser.errors)
                        continue
                    p = ser.save(created_by=user if getattr(user, "is_authenticated", False) else None)
                    services.on_node_created(p, user)
                    procs[code] = p
                    result.created += 1
                else:
                    p = process(code, "Processes", r)
                    if p is None:
                        continue
                    ser = ProcessNodeSerializer(p, data=data, partial=True, context=ctx)
                    if not ser.is_valid():
                        _err(result, "Processes", r, ser.errors)
                        continue
                    ser.save()
                    result.processes += 1
                for key, rel, note_field in (("previous", "previous_processes", "previous_note"), ("next", "next_processes", "next_note")):
                    if key not in rec:
                        continue
                    links = _links(p, extra[key], result, "Processes", r)
                    if links is not None:
                        getattr(p, rel).set(links[0])
                        setattr(p, note_field, links[1])
                p.save(update_fields=["previous_note", "next_note"])
                for key, kind in (("kpis", "KPI"), ("slas", "SLA")):
                    if key not in rec or str(extra[key] or "").strip() == measure_text(p, kind).strip():
                        continue  # unchanged text keeps the measures (with their units and data sources)
                    ProcessMeasure.objects.filter(process=p, kind=kind).delete()
                    for i, m in enumerate(_parse_measures(extra[key], kind)):
                        ProcessMeasure.objects.create(process=p, order=i, **m)
                        result.measures += 1
            # ---- L4 Activities
            touched_models: set[str] = set()
            for n, (r, rec) in enumerate(sheets[1], start=1):
                done += 1
                yield Step("activities", portion(15, 95, done, total), n, len(sheets[1]))
                p = process(rec["process"], "L4 Activities", r)
                if p is None:
                    continue
                act = _find_activity(p, rec["task_id"], rec.get("sequence"))
                if act is None:
                    _err(
                        result, "L4 Activities", r, f"No activity {rec['task_id'] or rec.get('sequence')} in the current model of {p.code}."
                    )
                    continue
                data = {
                    k: rec[k]
                    for k in ("system", "description", "data_in", "data_out", "sla", "control_point", "decision_point", "decision_exits")
                }
                data["handoff_to"] = rec["handoff_to"] or None
                if rec.get("automation"):
                    data["automation"] = rec["automation"]
                data["traceable"] = str(rec.get("traceable", "")).strip().lower() in YES
                if _same(act, data):
                    result.activities += 1
                    continue
                ser = ActivitySerializer(act, data=data, partial=True, context=ctx)
                if not ser.is_valid():
                    _err(result, "L4 Activities", r, ser.errors)
                    continue
                ser.save()
                result.activities += 1
                touched_models.add(p.code)
            # ---- L5 Tasks
            cleared_acts: set[int] = set()
            for n, (r, rec) in enumerate(sheets[2], start=1):
                done += 1
                yield Step("tasks", portion(15, 95, done, total), n, len(sheets[2]))
                p = process(rec["process"], "L5 Tasks", r)
                if p is None:
                    continue
                act = _find_activity(p, rec["activity"], rec.get("_aseq"))
                if act is None:
                    _err(result, "L5 Tasks", r, f"No activity {rec['activity']} in the current model of {p.code}.")
                    continue
                if act.pk not in cleared_acts:
                    Task.objects.filter(activity=act).delete()
                    cleared_acts.add(act.pk)
                order = str(rec["order"]).split(".")[-1].strip()
                data = {
                    **{
                        k: rec[k]
                        for k in (
                            "description",
                            "performer",
                            "system_screen",
                            "transaction",
                            "form_used",
                            "validation_rules",
                            "evidence_retained",
                            "escalation_rule",
                            "frequency",
                        )
                    },
                    "activity": act.pk,
                    "order": int(float(order)) if re.fullmatch(r"\d+(\.0)?", order) else 0,
                    "is_control": str(rec.get("is_control", "")).strip().lower() in YES,
                    "may_wait": str(rec.get("may_wait", "")).strip().lower() in YES,
                }
                ser = TaskSerializer(data=data, context=ctx)
                if not ser.is_valid():
                    _err(result, "L5 Tasks", r, ser.errors)
                    continue
                ser.save()
                result.tasks += 1
                touched_models.add(p.code)
            if result.errors or dry_run:
                raise _Rollback
            # the working draft of every process whose activities or tasks changed shows them in its model
            from . import services

            for n, code in enumerate(sorted(touched_models)):
                yield Step("models", portion(95, 100, n, len(touched_models)), n, len(touched_models))
                node = ProcessNode.objects.filter(code=code).first()
                if node is not None:
                    services.write_back_process(node)
    except _Rollback:
        if result.errors:
            result.created = result.processes = result.measures = result.activities = result.tasks = 0
    return result.as_dict()


def _find_activity(process: ProcessNode, task_id, sequence) -> Activity | None:
    acts = sorted(process.activities.filter(in_current_model=True), key=lambda a: (a.order, a.task_id))
    if task_id:
        for a in acts:
            if a.task_id == str(task_id).strip():
                return a
    seq = str(sequence or "").strip()
    if seq.isdigit():
        i = int(seq) - 1
        if 0 <= i < len(acts):
            return acts[i]
    return None
