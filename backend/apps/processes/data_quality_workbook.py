"""The data quality check as an Excel report, for reference and for working through the findings."""

from __future__ import annotations

import io

from django.utils import timezone
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from apps.core.uploads import plain_text

from .data_quality import AREAS, grade

FONT = "Arial"
NAVY = "0B3D66"
HEAD = PatternFill("solid", fgColor=NAVY)
TONE = {
    "good": PatternFill("solid", fgColor="DCFCE7"),
    "fair": PatternFill("solid", fgColor="FEF3C7"),
    "bad": PatternFill("solid", fgColor="FEE2E2"),
    "calm": PatternFill("solid", fgColor="EEF2F7"),
}
GRADE = {"Good": "good", "Fair": "fair", "Needs attention": "bad"}
SEVERITY = {"high": ("High", "bad"), "medium": ("Medium", "fair"), "low": ("Low", "calm")}
STATUS = {"related": ("Related", "good"), "general": ("General wording", "calm"), "check": ("To check", "bad")}
LINE = Border(bottom=Side(style="thin", color="E2E8F0"))


def _table(ws, top: int, heads: list[tuple[str, int]], rows: list[list], tones: dict[int, list[str]] | None = None) -> int:
    """A styled table from row ``top``. ``tones``: column → tone of each row. Returns the row after it."""
    for i, (head, width) in enumerate(heads, start=1):
        c = ws.cell(top, i, head)
        c.fill, c.font = HEAD, Font(name=FONT, bold=True, color="FFFFFF", size=10)
        c.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[get_column_letter(i)].width = max(width, ws.column_dimensions[get_column_letter(i)].width or 0)
    ws.row_dimensions[top].height = 26
    for r, row in enumerate(rows):
        for i, v in enumerate(row, start=1):
            c = ws.cell(top + 1 + r, i, v)
            c.font = Font(name=FONT, size=10)
            c.alignment = Alignment(wrap_text=True, vertical="top")
            c.border = LINE
            if tones and i in tones:
                c.fill = TONE[tones[i][r]]
    return top + 1 + len(rows)


def _sheet(wb, title: str, heads, rows, tones=None):
    ws = wb.create_sheet(title)
    end = _table(ws, 1, heads, rows, tones)
    ws.freeze_panes = "C2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(heads))}{max(end - 1, 1)}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = "1:1"
    return ws


def _fit(x: dict) -> list:
    return [x["text"], STATUS[x["status"]][0], x["match"], x["closer"]]


def build(out: dict, user) -> bytes:
    node, t = out["node"], out["totals"]
    wb = Workbook()
    ws = wb.active
    ws.title = "Summary"
    ws.sheet_view.showGridLines = False
    level = {1: "Function", 2: "Sub-function", 3: "Process"}[node["level"]]

    def line(row: int, text, bold=False, size=10, color="1F2937") -> None:
        c = ws.cell(row, 1, text)
        c.font = Font(name=FONT, bold=bold, size=size, color=color)

    line(1, "Data quality check", True, 16, NAVY)
    line(2, f"{level} {node['shown']} · {node['name']}", True, 12)
    who = getattr(user, "display_name", "") or user.get_username()
    line(3, f"Checked on {timezone.localtime(out['checked_at']):%d %B %Y, %H:%M} by {who}", color="5B6B80")
    row = 5
    facts = [
        ("Data quality", out["percent"] / 100),
        ("Result", out["grade"]),
        ("Context match", "–" if out["match"] is None else out["match"] / 100),
        ("Processes checked", t["processes"]),
        ("  Good (90 and more)", t["good"]),
        ("  Fair (70 to 89)", t["fair"]),
        ("  Needs attention (below 70)", t["attention"]),
        ("Without TO-BE activities", t["without_list"]),
        ("TO-BE activities checked", t["steps"]),
        ("  Related to their process", t["related"]),
        ("  General wording, says nothing about where it belongs", t["general"]),
        ("  To check: may belong elsewhere", t["check"]),
        ("Findings: high", t["high"]),
        ("Findings: medium", t["medium"]),
        ("Findings: low", t["low"]),
    ]
    for label, value in facts:
        a, b = ws.cell(row, 1, label), ws.cell(row, 2, value)
        a.font, b.font = Font(name=FONT, size=10), Font(name=FONT, size=10, bold=True)
        a.border = b.border = LINE
        b.alignment = Alignment(horizontal="left")
        if isinstance(value, float):
            b.number_format = "0.0%"
        row += 1
    if out["grade"]:
        ws.cell(6, 2).fill = TONE[GRADE[out["grade"]]]
    for text in out["alerts"]:
        row += 1
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=5)
        c = ws.cell(row, 1, text)
        c.fill, c.font = TONE["bad"], Font(name=FONT, size=10, bold=True, color="991B1B")
        c.alignment = Alignment(wrap_text=True, vertical="center")
        ws.row_dimensions[row].height = 44
    row += 2
    row = _table(
        ws,
        row,
        [("Area", 62), ("In order", 18)],
        [[a["area"], a["percent"] / 100] for a in out["areas"]],
        {2: [GRADE[grade(a["percent"])] for a in out["areas"]]},
    )
    for i in range(len(out["areas"])):
        ws.cell(row - 1 - i, 2).number_format = "0.0%"
    row += 1
    checks = [c for c in out["checks"] if c["checked"]]
    row = _table(
        ws,
        row,
        [("Check", 62), ("Area", 18), ("Weight", 12), ("Processes checked", 14), ("In order", 12)],
        [[c["label"], c["area"], SEVERITY[c["severity"]][0], c["checked"], c["passed"]] for c in checks],
        {5: ["good" if c["passed"] == c["checked"] else "fair" if c["passed"] >= 0.5 * c["checked"] else "bad" for c in checks]},
    )
    row += 1
    for text in (
        "The score is the share of checks in order, weighted high 3, medium 2, low 1; without a TO-BE list of its own a process scores 50 at most. The check changes nothing in the library.",
        "Whether activities, details and tasks belong to their process is worked out by comparing words. It points to what is worth a look; a person decides.",
        "Context match: the parts that fit among those that say something, averaged over TO-BE activities, process details, model activities and tasks.",
    ):
        line(row, text, color="5B6B80")
        row += 1

    if out["groups"]:
        ws = _sheet(
            wb,
            "Sub-functions",
            [("Code", 12), ("Sub-function", 48), ("Data quality", 13), ("Result", 16), ("Processes", 11), ("Good", 8), ("Fair", 8)]
            + [("Needs attention", 11), ("High findings", 11)]
            + [(a, 14) for a in AREAS],
            [
                [g["shown"], g["name"], g["percent"] / 100, g["grade"]]
                + [g["size"][k] for k in ("processes", "good", "fair", "attention", "high")]
                + [next((a["percent"] / 100 for a in g["areas"] if a["area"] == area), None) for area in AREAS]
                for g in out["groups"]
            ],
            {4: [GRADE[g["grade"]] for g in out["groups"]]},
        )
        for line_ in ws.iter_rows(min_row=2):
            for cell in (line_[2], *line_[9:]):
                cell.number_format = "0.0%"
    rows = out["processes"]
    _sheet(
        wb,
        "Processes",
        [
            ("Process ID", 18),
            ("Process", 54),
            ("Sub-function", 34),
            ("Score", 9),
            ("Context match, %", 10),
            ("Result", 16),
            ("Activities", 11),
            ("To check", 10),
            ("High", 8),
            ("Medium", 9),
            ("Low", 8),
            ("Has a model", 12),
        ],
        [
            [
                r["code"],
                r["name"],
                f"{r['sub_function']['code']} - {r['sub_function']['name']}",
                r["score"],
                r["match"],
                r["grade"],
                r["steps"],
                r["to_check"],
                r["high"],
                r["medium"],
                r["low"],
                "Yes" if r["modelled"] else "No",
            ]
            for r in rows
        ],
        {6: [GRADE[r["grade"]] for r in rows]},
    )
    found = sorted(
        out["findings"],
        key=lambda f: ({"high": 0, "medium": 1, "low": 2}[f["severity"]], AREAS.index(f["area"]), f["code"], f["step"] or 0),
    )
    _sheet(
        wb,
        "Findings",
        [
            ("Process ID", 18),
            ("Process", 44),
            ("Weight", 10),
            ("Area", 15),
            ("Check", 40),
            ("Step", 7),
            ("Activity", 56),
            ("Finding", 64),
            ("Decision / comment", 30),
        ],
        [
            [f["code"], f["process"], SEVERITY[f["severity"]][0], f["area"], f["label"], f["step"], f["text"], f["detail"], ""]
            for f in found
        ],
        {3: [SEVERITY[f["severity"]][1] for f in found]},
    )
    steps = out["activities"]
    _sheet(
        wb,
        "TO-BE activities",
        [
            ("Process ID", 18),
            ("Process", 44),
            ("Step", 7),
            ("Activity", 74),
            ("Belongs to the process?", 18),
            ("Words shared, %", 12),
            ("Words fit better", 38),
        ],
        [[s["code"], s["process"], s["no"], s["text"], STATUS[s["status"]][0], s["match"], s["closer"]] for s in steps],
        {5: [STATUS[s["status"]][1] for s in steps]},
    )
    if out["context"]:
        fits = [["Process details", "", d["field"], *_fit(d)] for d in out["context"]["details"]]
        fits += [["Tasks", t["activity"], t["no"], *_fit(t)] for t in out["context"]["tasks"]]
        _sheet(
            wb,
            "Details and tasks",
            [("Part", 18), ("Activity", 44), ("Field / task", 22), ("Text", 74), ("Belongs to the process?", 18), ("Words shared, %", 12)]
            + [("Words fit better", 38)],
            fits,
            {5: [STATUS[x["status"]][1] for x in (*out["context"]["details"], *out["context"]["tasks"])]},
        )
    for sheet in wb:
        plain_text(sheet)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
