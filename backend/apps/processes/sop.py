"""
Standard Operating Procedure (SOP) for an L3 process, generated as a Word document from what X-Core holds:
the process profile, roles, the working To-Be model (with its diagram), every L4 activity and L5 task, the
controls, KPIs / SLAs, risks, documents and the version history.

Layout (ISO-style SOP): document control · 1 Purpose · 2 Scope · 3 Definitions · 4 References · 5 Roles and
responsibilities · 6 Process overview (with the diagram) · 7 Procedure · 8 Controls and risks · 9 Performance
measures · 10 Records · 11 Revision history · approval.
"""

from __future__ import annotations

import io
import re
from datetime import date
from pathlib import Path

from docx import Document
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

from apps.core.config import get_settings

from .models import Activity, ProcessNode, ProcessVersion

BRAND = RGBColor(0x0B, 0x3B, 0x5C)
ACCENT = RGBColor(0xA8, 0x7B, 0x2D)
MUTED = RGBColor(0x5B, 0x67, 0x78)
HEAD_FILL = "0B3B5C"
ZEBRA_FILL = "F3F6F9"
LOGO = Path(__file__).with_name("assets") / "al-ayuni-logo.png"

# abbreviations explained when they appear in the procedure
GLOSSARY = {
    "AP": "Accounts Payable",
    "AR": "Accounts Receivable",
    "BPMN": "Business Process Model and Notation 2.0 — the notation of the process diagram",
    "DOA": "Delegation of Authority — who may approve what, up to which amount",
    "ERP": "Enterprise Resource Planning system",
    "GL": "General Ledger",
    "GRN": "Goods Received Note",
    "IPA": "Interim Payment Application (subcontractor)",
    "IPC": "Interim Payment Certificate",
    "KPI": "Key Performance Indicator",
    "PO": "Purchase Order",
    "PR": "Purchase Requisition",
    "SLA": "Service Level — the time allowed for a step",
    "SOP": "Standard Operating Procedure",
    "VAT": "Value Added Tax",
    "ZATCA": "Zakat, Tax and Customs Authority",
}
TYPE_LABEL = {
    "userTask": "User task — done by a person in a system",
    "serviceTask": "System task — done by the system",
    "manualTask": "Manual task — done outside any system",
    "scriptTask": "Script task — automated script",
    "businessRuleTask": "Business rule — decided by a rule",
    "sendTask": "Send task — sends a message",
    "receiveTask": "Receive task — waits for a message",
    "callActivity": "Call activity — runs another process",
    "subProcess": "Sub-process",
    "task": "Task",
}


# --------------------------------------------------------------------------------------------- helpers
def _shade(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tc_pr.append(shd)


def _repeat_header(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    tr_pr.append(el)


def _field(paragraph, instr: str) -> None:
    """A Word field (page numbers)."""
    run = paragraph.add_run()
    for kind, text in (("begin", None), (None, instr), ("separate", None), (None, "1"), ("end", None)):
        if kind:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
            run._r.append(el)
        elif text == instr:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = instr
            run._r.append(el)
        else:
            run._r.append(OxmlElement("w:t"))
            run._r[-1].text = text


def _widths(table, widths: list[float]) -> None:
    """Fixed column widths (Word and LibreOffice both honour a fixed layout with a column grid)."""
    table.autofit = False
    tbl_pr = table._tbl.tblPr
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tbl_pr.append(layout)
    grid = table._tbl.tblGrid
    for i, col in enumerate(grid.findall(qn("w:gridCol"))):
        if i < len(widths):
            col.set(qn("w:w"), str(int(Cm(widths[i]).twips)))
    for row in table.rows:
        for i, w in enumerate(widths):
            if i < len(row.cells):
                row.cells[i].width = Cm(w)


def _table(doc, head: list[str], rows: list[list[str]], widths: list[float] | None = None):
    t = doc.add_table(rows=1, cols=len(head))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(head):
        cell = t.rows[0].cells[i]
        cell.text = ""
        run = cell.paragraphs[0].add_run(h)
        run.bold = True
        run.font.size = Pt(9)
        run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        _shade(cell, HEAD_FILL)
    _repeat_header(t.rows[0])
    for r, values in enumerate(rows):
        cells = t.add_row().cells
        for i, v in enumerate(values):
            cells[i].text = ""
            run = cells[i].paragraphs[0].add_run(str(v or "—"))
            run.font.size = Pt(9)
            if r % 2:
                _shade(cells[i], ZEBRA_FILL)
    _widths(t, widths or [17.0 / len(head)] * len(head))
    doc.add_paragraph()
    return t


def _kv(doc, pairs: list[tuple[str, str]], widths=(5.0, 12.0)):
    t = doc.add_table(rows=0, cols=2)
    t.style = "Table Grid"
    for k, v in pairs:
        cells = t.add_row().cells
        cells[0].text = ""
        run = cells[0].paragraphs[0].add_run(k)
        run.bold = True
        run.font.size = Pt(9)
        _shade(cells[0], ZEBRA_FILL)
        cells[1].text = ""
        cells[1].paragraphs[0].add_run(str(v or "—")).font.size = Pt(9)
    _widths(t, list(widths))
    doc.add_paragraph()
    return t


def _para(doc, text: str, *, bold_prefix: str = "", muted: bool = False, size: float = 10):
    p = doc.add_paragraph()
    if bold_prefix:
        r = p.add_run(bold_prefix)
        r.bold = True
        r.font.size = Pt(size)
    r = p.add_run(text if text or bold_prefix else "—")
    r.font.size = Pt(size)
    if muted:
        r.font.color.rgb = MUTED
    return p


def _bullets(doc, items: list[str]) -> None:
    for item in items:
        p = doc.add_paragraph(style="List Bullet")
        p.add_run(item).font.size = Pt(10)


def _heading(doc, text: str, level: int = 1):
    h = doc.add_heading(text, level=level)
    for run in h.runs:
        run.font.color.rgb = BRAND if level == 1 else ACCENT
    return h


def _styles(doc) -> None:
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")
    for name, size in (("Heading 1", 14), ("Heading 2", 11.5), ("Title", 24)):
        st = doc.styles[name]
        st.font.name = "Calibri"
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = BRAND


def _abbreviations(texts: list[str]) -> list[tuple[str, str]]:
    blob = " ".join(t for t in texts if t)
    found = [(k, v) for k, v in GLOSSARY.items() if re.search(rf"\b{re.escape(k)}s?\b", blob)]
    return sorted(found)


# --------------------------------------------------------------------------------------------- build
def build(process: ProcessNode, user, diagram_png: bytes | None = None, include_tasks: bool = True) -> tuple[bytes, str]:
    """The SOP as a .docx (bytes) and its file name."""
    from . import services, standard

    org = get_settings()["organization"]
    version = services.working_version(process)
    as_of = date.today().isoformat()
    sop_no = f"SOP-{process.code}"
    status = (
        "Approved"
        if version and version.status == ProcessVersion.Status.APPROVED
        else f"{version.status} — not yet approved"
        if version
        else "Draft — no model yet"
    )
    acts: list[Activity] = standard._activities(process)  # noqa: SLF001 — same ordering as the quality checks
    seq = standard.sequence_map(acts)
    lanes = list(process.lanes.filter(in_model=True).select_related("sub_job_family").order_by("order", "name"))
    chain = process.ancestors()
    fn = chain[0] if chain else None
    sub = chain[-1] if len(chain) > 1 else None

    doc = Document()
    _styles(doc)
    section = doc.sections[0]
    section.orientation = WD_ORIENT.PORTRAIT
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    for side in ("left_margin", "right_margin"):
        setattr(section, side, Cm(2))
    section.top_margin, section.bottom_margin = Cm(2.2), Cm(2)

    # header / footer on every page
    header = section.header.paragraphs[0]
    header.text = ""
    if LOGO.exists():
        header.add_run().add_picture(str(LOGO), height=Cm(1.0))
    hr = header.add_run(f"   {org['name']} · Standard Operating Procedure · {sop_no}")
    hr.font.size = Pt(8)
    hr.font.color.rgb = MUTED
    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fr = footer.add_run(f"{sop_no} · {status} · generated {as_of} by {org.get('platform_name', 'X-Core')} · page ")
    fr.font.size = Pt(8)
    fr.font.color.rgb = MUTED
    _field(footer, "PAGE")

    # ---- title block
    kicker = doc.add_paragraph()
    kr = kicker.add_run("STANDARD OPERATING PROCEDURE")
    kr.bold = True
    kr.font.size = Pt(9)
    kr.font.color.rgb = ACCENT
    doc.add_paragraph(process.name, style="Title")
    _para(doc, f"{sop_no} · Process ID {process.code}", muted=True)

    _heading(doc, "Document control", 1)
    _kv(
        doc,
        [
            ("SOP number", sop_no),
            ("Process", f"{process.code} · {process.name}"),
            ("Function › Sub-function", " › ".join(f"{n.code} · {n.name}" for n in (fn, sub) if n)),
            ("Process owner", process.owner),
            ("Process SME", process.sme),
            ("Model version", f"{version.kind} v{version.version}" if version else "—"),
            ("Status", status),
            ("Effective date", version.approved_at.date().isoformat() if version and version.approved_at else "On approval"),
            ("Prepared by", getattr(user, "display_name", "") or getattr(user, "username", "")),
            ("Generated", as_of),
        ],
    )

    # ---- 1 Purpose
    _heading(doc, "1. Purpose")
    _para(doc, process.description or f"This procedure describes how to {process.name[:1].lower()}{process.name[1:]}.")

    # ---- 2 Scope
    _heading(doc, "2. Scope")
    _para(doc, process.scope_exclusion or "—")
    _kv(
        doc,
        [
            ("Starts when", process.start_trigger),
            ("Ends when", process.outcome),
            ("Applies to entities", ", ".join(process.entities or [])),
            ("Applies in projects", {True: "Yes", False: "No"}.get(process.in_projects, "—")),
            ("Delivery location", process.delivery_location),
        ],
    )

    # ---- 3 Definitions
    _heading(doc, "3. Definitions and abbreviations")
    texts = [process.description, process.scope_exclusion, process.policies, process.name]
    for a in acts:
        texts += [a.name, a.description, a.control_point, a.decision_point, a.data_in, a.data_out, a.sla]
        texts += [t.description for t in a.tasks.all()]
    abbr = _abbreviations(texts) + [("SOP", GLOSSARY["SOP"]), ("SLA", GLOSSARY["SLA"])]
    abbr = sorted(dict(abbr).items())
    _table(doc, ["Term", "Meaning"], [[k, v] for k, v in abbr], widths=[3, 14])

    # ---- 4 References
    _heading(doc, "4. References")
    refs = [p.strip() for p in re.split(r"[;\n]", process.policies or "") if p.strip()]
    docs = list(process.documents.all())
    _bullets(doc, refs or ["—"])
    links = []
    for prev in process.previous_processes.all():
        links.append(f"Previous process: {prev.code} · {prev.name}")
    if process.previous_note:
        links.append(f"Previous: {process.previous_note}")
    for nxt in process.next_processes.all():
        links.append(f"Next process: {nxt.code} · {nxt.name}")
    if process.next_note:
        links.append(f"Next: {process.next_note}")
    if links:
        _para(doc, "", bold_prefix="Related processes")
        _bullets(doc, links)
    if docs:
        _para(doc, "", bold_prefix="Documents")
        _table(doc, ["ID", "Document", "Type", "Version", "Owner"], [[d.doc_id, d.title, d.doc_type, d.version, d.owner] for d in docs])

    # ---- 5 Roles and responsibilities
    _heading(doc, "5. Roles and responsibilities")
    rows = [
        ["Process owner", process.owner or "—", "Accountable for the process, its performance and this SOP; approves changes."],
        ["Process SME", process.sme or "—", "Keeps the procedure accurate; first point of contact for questions."],
    ]
    for lane in lanes:
        mine = [f"{seq.get(a.pk, '')} {a.name}" for a in acts if a.lane.lower() == lane.name.lower()]
        job = lane.sub_job_family.name if lane.sub_job_family_id else ("External party" if lane.is_external else "")
        rows.append([lane.name, job or "—", "Performs: " + "; ".join(mine) if mine else "—"])
    _table(doc, ["Role", "Job family / party", "Responsibilities"], rows, widths=[4.5, 4, 8.5])

    # ---- 6 Process overview
    _heading(doc, "6. Process overview")
    _kv(
        doc,
        [
            ("Trigger", process.start_trigger),
            ("Outcome", process.outcome),
            ("Frequency · volume", " · ".join(x for x in (process.frequency, process.volume) if x)),
            ("Executing systems", process.systems),
            ("Automation level", process.automation_level),
            ("Activities · tasks", f"{len(acts)} activities (L4) · {sum(a.tasks.count() for a in acts)} tasks (L5)"),
        ],
    )
    if diagram_png:
        # the diagram gets a landscape page of its own
        wide = doc.add_section(WD_SECTION.NEW_PAGE)
        wide.orientation = WD_ORIENT.LANDSCAPE
        wide.page_width, wide.page_height = Cm(29.7), Cm(21)
        _para(doc, "", bold_prefix="Process diagram (BPMN 2.0)")
        doc.add_picture(io.BytesIO(diagram_png), width=Cm(25.5))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
        back = doc.add_section(WD_SECTION.NEW_PAGE)
        back.orientation = WD_ORIENT.PORTRAIT
        back.page_width, back.page_height = Cm(21), Cm(29.7)
    _para(doc, "", bold_prefix="Flow of activities")
    _table(
        doc,
        ["#", "Activity", "Role", "System", "SLA"],
        [[seq.get(a.pk, ""), a.name, a.lane, a.system, a.sla] for a in acts],
        widths=[1, 7, 4, 3, 2],
    )

    # ---- 7 Procedure
    _heading(doc, "7. Procedure")
    for a in acts:
        n = seq.get(a.pk, "")
        _heading(doc, f"7.{int(n) if n.isdigit() else n} {a.name}", 2)
        _para(doc, a.description or "—")
        pairs = [
            ("Performed by", a.lane),
            ("Type", TYPE_LABEL.get(a.bpmn_type, a.bpmn_type)),
            ("System", a.system),
            ("Input", a.data_in),
            ("Output", a.data_out),
            ("Service level (SLA)", a.sla),
        ]
        if a.control_point:
            pairs.append(("Control", a.control_point))
        if a.decision_point:
            pairs.append(("Decision", f"{a.decision_point}  {a.decision_exits}".strip()))
        if a.handoff_to_id:
            pairs.append(("Hands over to", f"{a.handoff_to.code} · {a.handoff_to.name}"))
        _kv(doc, [(k, v) for k, v in pairs if v])
        tasks = list(a.tasks.order_by("order"))
        if include_tasks and tasks:
            _table(
                doc,
                ["Step", "Task", "Performer", "System / screen", "Checks", "Evidence"],
                [
                    [
                        f"{n}.{t.order:02d}",
                        t.description + (" (control)" if t.is_control else ""),
                        t.performer or a.lane,
                        t.system_screen or t.transaction,
                        t.validation_rules,
                        t.evidence_retained,
                    ]
                    for t in tasks
                ],
                widths=[1.4, 5.2, 2.8, 3.2, 2.8, 2.6],
            )
            escalations = [f"{n}.{t.order:02d}: {t.escalation_rule}" for t in tasks if t.escalation_rule]
            if escalations:
                _para(doc, "", bold_prefix="Escalation")
                _bullets(doc, escalations)

    # ---- 8 Controls and risks
    _heading(doc, "8. Controls and risks")
    controls = [[seq.get(a.pk, ""), a.name, a.control_point] for a in acts if a.control_point]
    controls += [
        [f"{seq.get(a.pk, '')}.{t.order:02d}", t.description, t.evidence_retained] for a in acts for t in a.tasks.all() if t.is_control
    ]
    _table(doc, ["Step", "Activity / task", "Control · evidence"], controls or [["—", "No control recorded", ""]], widths=[1.6, 8, 7.4])
    risks = list(process.risks.all())
    if risks:
        _table(
            doc,
            ["Risk", "Description", "Step", "L × I", "Control", "Owner"],
            [[r.risk_id, r.title, r.step, f"{r.likelihood} × {r.impact}", r.control, r.owner] for r in risks],
        )

    # ---- 9 Performance
    _heading(doc, "9. Performance measures")
    measures = list(process.measures.order_by("kind", "order"))
    _table(
        doc,
        ["Type", "Measure", "Target", "Data source", "Frequency"],
        [[m.kind, m.name, m.target, m.data_source, m.frequency] for m in measures] or [["—", "None recorded", "", "", ""]],
        widths=[1.4, 6, 3, 4.4, 2.2],
    )

    # ---- 10 Records
    _heading(doc, "10. Records")
    records = sorted({t.evidence_retained for a in acts for t in a.tasks.all() if t.evidence_retained})
    _bullets(doc, records or ["—"])

    # ---- 11 Revision history
    _heading(doc, "11. Revision history")
    versions = list(process.versions.order_by("created_at"))
    _table(
        doc,
        ["Model", "Version", "Status", "Date", "Note"],
        [[v.kind, v.version, v.status, (v.approved_at or v.created_at).date().isoformat(), v.note] for v in versions]
        or [["—", "—", "—", as_of, "First issue"]],
        widths=[2, 1.6, 2.4, 2.6, 8.4],
    )

    # ---- approval
    _heading(doc, "Approval")
    _table(
        doc,
        ["", "Name / position", "Signature", "Date"],
        [
            ["Prepared by", getattr(user, "display_name", "") or "", "", ""],
            ["Reviewed by (Process SME)", process.sme, "", ""],
            ["Approved by (Process owner)", process.owner, "", ""],
        ],
        widths=[4, 6, 4, 3],
    )

    buf = io.BytesIO()
    doc.save(buf)
    name = f"{sop_no}_{re.sub(r'[^A-Za-z0-9]+', '_', process.name)[:60].strip('_')}.docx"
    return buf.getvalue(), name
