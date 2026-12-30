"""
The KPI library as an Excel file.

  KPIs     one row per KPI. A row with a known code changes that KPI, a row without a code adds one.
  Figures  one row per KPI and period. The rows of this year are there already, to be filled in.

An import is checked as a whole: with one error nothing is saved. It never deletes: a row that is left out and an empty cell on
the Figures sheet change nothing.
"""

from __future__ import annotations

import datetime as dt
import io

from django.db import transaction
from django.utils import timezone
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from apps.core.exceptions import DomainError
from apps.core.uploads import check_workbook, plain_text
from apps.processes import access
from apps.processes.models import ProcessNode
from apps.processes.workbook import CALC_FILL, HEAD_FILL, HEAD_FONT, REQ_FILL

from . import periods
from .models import Kpi
from .serializers import LEVEL, FigureInput, KpiSerializer, save_figures

LEVEL_LABEL = {"enterprise": "Enterprise", "function": "Function", "sub_function": "Sub-function", "process": "Process"}
NUMBER = {"enterprise": None, "function": 1, "sub_function": 2, "process": 3}
KPI_COLUMNS = [
    ("KPI Code", "code", False, "Empty for a new KPI", 14),
    ("KPI Name", "name", True, "What is measured", 46),
    ("Level", "level", True, "Enterprise, Function, Sub-function or Process", 16),
    ("Applies To", "node", False, "Code of the function, sub-function or process; empty for Enterprise", 18),
    ("Definition", "description", False, "What it means", 40),
    ("Formula", "formula", False, "How it is calculated", 36),
    ("Unit", "unit", False, "%, days, SAR …", 16),
    ("Better When", "direction", True, "Higher or Lower", 14),
    ("Recorded", "interval", True, "Monthly, Quarterly, Semi-annual or Annual", 16),
    ("Longer Periods", "rollup", True, "Average, Total or Latest of the recorded figures", 16),
    ("Target", "target", False, "A number, for one recorded period", 12),
    ("Owner", "owner", False, "Position title", 30),
    ("Data Source", "data_source", False, "System or report", 36),
    ("Active", "is_active", False, "Yes or No", 10),
]
FIGURE_COLUMNS = [
    ("KPI Code", "code", True, "From the KPIs sheet", 14),
    ("KPI Name", "_name", False, "Read-only", 46),
    ("Unit", "_unit", False, "Read-only", 16),
    ("Period", "period", True, "2026-M01, 2026-Q1, 2026-H1 or 2026", 14),
    ("Target", "target", False, "A number; empty = the target of the KPI", 12),
    ("Actual", "actual", False, "A number", 12),
    ("Note", "note", False, "Up to 300 characters", 46),
]
WORDS = {
    "direction": {"higher": "higher", "higher is better": "higher", "lower": "lower", "lower is better": "lower"},
    "interval": {
        **{label.lower(): value for value, label in Kpi.Interval.choices},
        "month": "month",
        "quarter": "quarter",
        "half-year": "half",
        "half year": "half",
        "semi annual": "half",
        "semiannual": "half",
        "annually": "year",
        "yearly": "year",
        "year": "year",
    },
    "rollup": {**{label.lower(): value for value, label in Kpi.Rollup.choices}, "sum": "total", "last": "last"},
}


def _head(ws, columns) -> None:
    for i, (head, attr, req, text, width) in enumerate(columns, start=1):
        c = ws.cell(1, i, head)
        read_only = attr.startswith("_")
        c.fill = CALC_FILL if read_only else REQ_FILL if req else HEAD_FILL
        c.font = Font(bold=True, color="0B3D66") if read_only else HEAD_FONT
        c.alignment = Alignment(wrap_text=True, vertical="center")
        h = ws.cell(2, i, text)
        h.font = Font(italic=True, color="5B6B80", size=9)
        h.alignment = Alignment(wrap_text=True, vertical="top")
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.row_dimensions[1].height = 24
    ws.row_dimensions[2].height = 40
    ws.freeze_panes = "C3"


def _choice(ws, columns, attr: str, values: list[str]) -> None:
    letter = get_column_letter(next(i for i, c in enumerate(columns, start=1) if c[1] == attr))
    dv = DataValidation(type="list", formula1=f'"{",".join(values)}"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(f"{letter}3:{letter}2000")


def _number(v):
    return None if v is None else (int(v) if v == int(v) else float(v))


def export(kpis, user) -> bytes:
    kpis = list(kpis.prefetch_related("figures"))
    wb = Workbook()
    ws = wb.active
    ws.title = "Read Me"
    for text, bold in [
        ("Enterprise KPI library", True),
        ("KPIs: one row per KPI. Leave the code empty to add a KPI. Gold headers are required.", False),
        ("Figures: one row per KPI and period, with its target and actual. The periods of this year are there already.", False),
        ("Write numbers only, without the unit: 98 for 98 %, 5 for 5 days.", False),
        ("Periods: 2026-M01 (January), 2026-Q1, 2026-H1 or 2026, as often as the KPI is recorded.", False),
        ("Quarters, half-years and years are added up by the application: average, total or latest figure, as chosen for the KPI.", False),
        ("Import the file on the Enterprise KPI Library page. It is checked first; with one error nothing is saved.", False),
        ("An empty cell or a row that is left out changes nothing. A figure is deleted on the page of its KPI.", False),
    ]:
        ws.append([text])
        ws.cell(ws.max_row, 1).font = Font(bold=bold, size=14 if bold else 11, color="0B3D66" if bold else "1F2937")
    ws.column_dimensions["A"].width = 120

    ks = wb.create_sheet("KPIs")
    _head(ks, KPI_COLUMNS)
    fs = wb.create_sheet("Figures")
    _head(fs, FIGURE_COLUMNS)
    year = timezone.localdate().year
    for k in kpis:
        node = k.node if k.node_id else None
        ks.append(
            [
                k.code,
                k.name,
                LEVEL_LABEL[LEVEL[node.level if node else None]],
                node.shown if node else "",
                k.description,
                k.formula,
                k.unit,
                k.direction.capitalize(),
                k.get_interval_display(),
                k.get_rollup_display(),
                _number(k.target),
                k.owner,
                k.data_source,
                "Yes" if k.is_active else "No",
            ]
        )
        if k.is_sample:
            continue  # samples are there to be looked at, not to come back as real figures
        have = {(f.year, f.number): f for f in k.figures.all() if not f.is_sample}
        wanted = {(year, n) for n in range(1, periods.per_year(k.interval) + 1)} if k.is_active else set()
        for y, n in sorted(have.keys() | wanted):
            f = have.get((y, n))
            fs.append(
                [
                    k.code,
                    k.name,
                    k.unit,
                    periods.Period(k.interval, y, n).key,
                    _number(f.target) if f else None,
                    _number(f.actual) if f else None,
                    f.note if f else "",
                ]
            )
    _choice(ks, KPI_COLUMNS, "level", list(LEVEL_LABEL.values()))
    _choice(ks, KPI_COLUMNS, "direction", ["Higher", "Lower"])
    _choice(ks, KPI_COLUMNS, "interval", [str(label) for _v, label in Kpi.Interval.choices])
    _choice(ks, KPI_COLUMNS, "rollup", [str(label) for _v, label in Kpi.Rollup.choices])
    _choice(ks, KPI_COLUMNS, "is_active", ["Yes", "No"])
    for sheet in (ks, fs):
        for r in sheet.iter_rows(min_row=3):
            for c in r:
                c.alignment = Alignment(wrap_text=True, vertical="top")
    if fs.max_row > 2:
        fs.auto_filter.ref = f"A1:{get_column_letter(len(FIGURE_COLUMNS))}{fs.max_row}"
    for sheet in wb:
        plain_text(sheet)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------- import
class _Undo(Exception):
    pass


def _rows(wb, name: str, columns) -> list[tuple[int, dict]]:
    sheet = next((n for n in wb.sheetnames if n.strip().lower() == name.lower()), None)
    if sheet is None:
        return []
    ws = wb[sheet]
    heads = {str(c.value or "").strip().lower(): c.column - 1 for c in ws[1]}
    missing = [h for h, _a, req, *_ in columns if req and h.lower() not in heads]
    if missing:
        raise DomainError(f'Sheet "{name}" is missing column(s): {", ".join(missing)}.', code="bad_template")
    help_row = {text for _h, _a, _r, text, _w in columns}
    out = []
    for cells in ws.iter_rows(min_row=2):
        values = [c.value for c in cells]
        if all(v in (None, "") for v in values):
            continue
        if cells[0].row == 2 and any(v in help_row for v in values):
            continue
        rec = {}
        for head, attr, *_ in columns:
            i = heads.get(head.lower())
            if i is None or i >= len(cells):
                continue
            v = cells[i].value
            if isinstance(v, int | float) and not isinstance(v, bool) and "%" in str(cells[i].number_format):
                v = round(v * 100, 6)  # “98%” typed into Excel is stored as 0.98
            rec[attr] = v.strip() if isinstance(v, str) else v
        out.append((cells[0].row, rec))
    return out


def _amount(v):
    if v in (None, ""):
        return None
    return v if isinstance(v, int | float) else str(v).replace(",", "").strip()


def _say(detail) -> str:
    if isinstance(detail, dict):
        return "; ".join(f"{k}: {_say(v)}" for k, v in detail.items())
    return " ".join(map(str, detail)) if isinstance(detail, list) else str(detail)


def _node(level: str, code) -> ProcessNode | None | str:
    """The node of a row, None for the whole company, or what is wrong."""
    text = str(code or "").strip().split(" - ")[0].upper()
    key = next((k for k, label in LEVEL_LABEL.items() if label.lower() == level.strip().lower()), None)
    if key is None:
        return f"Level: choose one of {', '.join(LEVEL_LABEL.values())}."
    if key == "enterprise":
        return "Applies To: leave it empty for an Enterprise KPI." if text else None
    if not text:
        return f"Applies To: write the code of the {LEVEL_LABEL[key].lower()}."
    for n in ProcessNode.objects.filter(level=NUMBER[key], code__istartswith=text):
        if n.shown.upper() == text:
            return n
    return f"Applies To: there is no {LEVEL_LABEL[key].lower()} {text}."


def load(file_obj, kpis, request, dry_run: bool = False) -> dict:
    user = request.user
    check_workbook(file_obj)
    try:
        wb = load_workbook(file_obj, data_only=True)
    except Exception as exc:
        raise DomainError("This is not a readable .xlsx workbook.", code="bad_file") from exc
    kpi_rows, figure_rows = _rows(wb, "KPIs", KPI_COLUMNS), _rows(wb, "Figures", FIGURE_COLUMNS)
    if not kpi_rows and not figure_rows:
        raise DomainError("The workbook has no rows on the sheets “KPIs” and “Figures”. Use the template.", code="empty")
    out = {"created": 0, "updated": 0, "figures": 0, "errors": [], "dry_run": dry_run}

    def wrong(sheet: str, row: int, detail) -> None:
        out["errors"].append({"sheet": sheet, "row": row, "message": _say(detail)})

    known = {k.code: k for k in kpis}
    try:
        with transaction.atomic():
            for r, rec in kpi_rows:
                _kpi_row(r, rec, known, request, out, wrong)
            by_kpi: dict[str, list[dict]] = {}
            for r, rec in figure_rows:
                kpi = known.get(str(rec.get("code") or "").strip().upper())
                if kpi is None:
                    wrong("Figures", r, f"There is no KPI {rec.get('code') or 'without a code'}.")
                    continue
                period = rec.get("period")
                if isinstance(period, dt.datetime | dt.date):  # “2026-01” that Excel turned into a date
                    period = periods.of_date(kpi.interval, period).key
                # an empty cell says nothing: somebody may have recorded that period since the file was downloaded
                given = {"actual": _amount(rec.get("actual")), "target": _amount(rec.get("target")), "note": rec.get("note") or None}
                data = {"period": str(period or "")} | {k: v if k != "note" else str(v) for k, v in given.items() if v is not None}
                ser = FigureInput(data=data, context={"kpi": kpi})
                if not ser.is_valid():
                    wrong("Figures", r, ser.errors)
                    continue
                row = dict(ser.validated_data)
                if any(row["period"] == x["period"] for x in by_kpi.get(kpi.code, [])):
                    wrong("Figures", r, f"{kpi.code} {row['period'].key} is there twice.")
                    continue
                by_kpi.setdefault(kpi.code, []).append(row)
                if len(by_kpi[kpi.code]) == 1 and not access.can_write_node(user, kpi.node if kpi.node_id else None):
                    row["_locked"] = r
            for code, rows in by_kpi.items():
                locked = rows[0].pop("_locked", None)
                saved, _none = save_figures(known[code], rows, user)
                if locked and saved:
                    wrong("Figures", locked, f"You need the Modeler role to change the figures of {code}.")
                out["figures"] += saved
            if out["errors"] or dry_run:
                raise _Undo
    except _Undo:
        if out["errors"]:
            out["created"] = out["updated"] = out["figures"] = 0
    out["ok"] = not out["errors"]
    return out


def _kpi_row(r: int, rec: dict, known: dict[str, Kpi], request, out: dict, wrong) -> None:
    code = str(rec.get("code") or "").strip().upper()
    kpi = known.get(code)
    node = _node(str(rec.get("level") or ""), rec.get("node"))
    if isinstance(node, str):
        return wrong("KPIs", r, node)
    data: dict = {"code": code, "node": node.code if node else None}
    for attr in ("name", "description", "formula", "unit", "owner", "data_source"):
        if attr in rec:
            data[attr] = str(rec[attr] or "")
    for attr, words in WORDS.items():
        text = str(rec.get(attr) or "").strip()
        if text.lower() not in words:
            head = next(c[0] for c in KPI_COLUMNS if c[1] == attr)
            help_text = next(c[3] for c in KPI_COLUMNS if c[1] == attr)
            return wrong("KPIs", r, f"{head}: “{text}” is not one of the choices. {help_text}.")
        data[attr] = words[text.lower()]
    if "target" in rec:
        data["target"] = _amount(rec["target"])
    if rec.get("is_active") not in (None, ""):
        data["is_active"] = str(rec["is_active"]).strip().lower() in {"yes", "y", "true", "1"}
    ser = KpiSerializer(kpi, data=data, context={"request": request})
    if not ser.is_valid():
        return wrong("KPIs", r, ser.errors)
    if kpi and all(getattr(kpi, f) == v for f, v in ser.validated_data.items()):
        return None
    for place in {kpi.node if kpi else node, node}:
        if not access.can_write_node(request.user, place):
            return wrong("KPIs", r, "You need the Modeler role on what this KPI applies to (the whole library for KPIs of the company).")
    if kpi:
        known[kpi.code] = ser.save(updated_by=request.user)
        out["updated"] += 1
    else:
        kpi = ser.save(created_by=request.user, updated_by=request.user)
        known[kpi.code] = kpi
        out["created"] += 1
    return None
