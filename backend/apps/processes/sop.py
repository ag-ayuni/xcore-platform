"""
Standard Operating Procedure (SOP) of an L3 process as a Word document, written from what the Process Hub holds: the
process profile, roles, the working To-Be model, every L4 activity and L5 task, controls, measures, risks, documents
and versions.

The layout follows the usual guidance for documented procedures (ISO 10013: title, purpose, scope, responsibility and
authority, description of the activities, records, appendices, with review, approval and revision status; ISO 9001 7.5:
identification, format, review and approval, control of changes):

  cover        title, number, version, status, dates, owner, and the approvals
  front        document control, revision history, contents
  1 Purpose · 2 Scope · 3 Definitions · 4 References · 5 Responsibility and authority · 6 Process overview (diagram)
  7 Procedure · 8 Controls and risks · 9 Exceptions and escalation · 10 Performance measures · 11 Records
  12 Review and change of this SOP · Appendix A (task diagrams)

Nothing is made up: what the Process Hub does not hold is marked “To be completed”, and ``gaps`` lists it beforehand.
"""

from __future__ import annotations

import io
import re
from datetime import date
from functools import partial

from docx import Document
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Cm, Pt

from apps.core.config import get_settings

from . import docx_kit as kit
from .docx_kit import ACCENT, BRAND, LOGO, MUTED, OPEN, WARN, WIDTH
from .models import Activity, ProcessNode, ProcessVersion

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
    "RFx": "Request for information, proposal or quotation (RFI, RFP, RFQ)",
    "SLA": "Service Level Agreement — the time allowed for a step or the process",
    "SOP": "Standard Operating Procedure",
    "VAT": "Value Added Tax",
    "ZATCA": "Zakat, Tax and Customs Authority",
}


def _abbreviations(texts: list[str]) -> tuple[list[tuple[str, str]], list[str]]:
    """
    The abbreviations used and their meaning, from the glossary or from the text itself (“technical comparison sheet
    (TCS)”), and those that nobody explains.
    """
    blob = " ".join(t for t in texts if t)
    found = {k: v for k, v in GLOSSARY.items() if re.search(rf"\b{re.escape(k)}s?\b", blob, re.I if len(k) > 3 else 0)}
    if "DOA" not in found and re.search(r"\bDoA\b", blob):
        found["DOA"] = GLOSSARY["DOA"]
    for m in re.finditer(r"((?:[A-Za-z][\w-]*[ ]+){2,6})\(([A-Z]{2,6})\)", blob):
        words, short = m.group(1).split(), m.group(2)
        long = words[-len(short) :]
        if short not in found and "".join(w[0] for w in long).upper() == short:
            found[short] = " ".join(long)[:1].upper() + " ".join(long)[1:]
    plain = {*found, "TBD", "ID", "OK", "PDF", "II", "III", "IV", "VS"}
    open_ = sorted(set(re.findall(r"\b[A-Z]{3,6}\b", blob)) - plain)
    return sorted(found.items()), open_


def _texts(process: ProcessNode, acts: list) -> list[str]:
    out = [process.description, process.scope_exclusion, process.policies, process.name, process.start_trigger, process.outcome]
    for a in acts:
        out += [a.name, a.lane, a.description, a.control_point, a.decision_point, a.data_in, a.data_out, a.sla]
        for t in a.tasks.all():
            out += [t.description, t.validation_rules, t.evidence_retained, t.escalation_rule]
    return out


def _what(text: str) -> str:
    """The description of a step without what imported models repeat in it: “(3)”, “Steps: …”, “Role: …”, a duration."""
    lines = [x.strip() for x in re.sub(r"^\s*\(\d+\)\s*", "", text or "").split("\n")]
    return "\n".join(x for x in lines if x and not re.match(r"(steps?|roles?|typical duration)\s*:", x, re.I))


def _scope(text: str) -> list[tuple[str, str]]:
    """“In: … Out: …” as two rows; any other text as it is."""
    m = re.fullmatch(r"\s*In(?:cluded|cludes)?\s*:\s*(.+?)[\s.;]*\bOut(?:\s+of\s+scope)?\s*:\s*(.+?)\s*", text or "", re.S | re.I)
    up = lambda x: x[:1].upper() + x[1:]  # noqa: E731
    return [("Included", up(m.group(1).strip())), ("Not included", up(m.group(2).strip().rstrip(".")))] if m else []


# --------------------------------------------------------------------------------------------- facts
def _approvals(version) -> list[list[str]]:
    """Who approved this version in the Process Hub, step by step."""
    from apps.governance.models import ApprovalRequest

    if version is None or version.status != ProcessVersion.Status.APPROVED:
        return []
    req = (
        ApprovalRequest.objects.filter(entity_type="process_version", entity_pk=version.pk, status="approved")
        .prefetch_related("steps")
        .order_by("-decided_at")
        .first()
    )
    steps = [s for s in req.steps.all() if s.status == "approved"] if req else []
    return [[s.scope_label, s.decided_label, kit.day(s.decided_at)] for s in steps]


def _months_later(d: date, months: int) -> date:
    import calendar

    y, m = divmod(d.month - 1 + months, 12)
    return date(d.year + y, m + 1, min(d.day, calendar.monthrange(d.year + y, m + 1)[1]))


def gaps(process: ProcessNode) -> list[dict]:
    """What the SOP would leave open or weak: [{"what", "where"}], most important first."""
    from . import services, standard

    version = services.working_version(process)
    acts = standard._activities(process)  # noqa: SLF001
    seq = standard.sequence_map(acts)
    out: list[dict] = []

    def need(ok, what: str, where: str) -> None:
        if not ok:
            out.append({"what": what, "where": where})

    details = "Process Details"
    lists = "Activities (L4) & Tasks (L5)"
    some = lambda rows: ", ".join(seq[a.pk] for a in rows[:8]) + (" …" if len(rows) > 8 else "")  # noqa: E731
    need(version, "The process has no model, so the SOP has no procedure.", "Model")
    if version and version.status != ProcessVersion.Status.APPROVED:
        need(False, f"{version.kind} v{version.version} is not approved: the SOP is marked as a draft.", "Approvals")
    for value, name in (
        (process.description, "the purpose (description)"),
        (process.scope_exclusion, "the scope and exclusions"),
        (process.owner, "the process owner"),
        (process.sme, "the process SME"),
        (process.policies, "the policies and regulations"),
        (process.start_trigger and process.outcome, "the trigger and the outcome"),
    ):
        need(str(value or "").strip(), f"Not filled in: {name}.", details)
    need(process.measures.filter(kind="KPI").exists(), "No KPI is recorded.", details)
    for missing, name in (
        ([a for a in acts if not a.description.strip()], "a description"),
        ([a for a in acts if not a.lane.strip()], "a role"),
        ([a for a in acts if not (a.data_in.strip() and a.data_out.strip())], "input and output"),
        ([a for a in acts if not a.tasks.all()], "tasks (work steps)"),
    ):
        need(not missing, f"Activities without {name}: {some(missing)}.", lists)
    texts = _texts(process, acts)
    need(
        not re.search(r"\bTBD\b", " ".join(x for x in texts if x)),
        "“TBD” still stands in the texts of the process.",
        f"{details} or {lists}",
    )
    unknown = _abbreviations(texts)[1]
    need(not unknown, f"Abbreviations without a meaning in section 3: {', '.join(unknown[:12])}.", lists)
    if acts:
        need(
            any(t.evidence_retained.strip() for a in acts for t in a.tasks.all()),
            "No task names the evidence it keeps, so the list of records is empty.",
            lists,
        )
        need(False, "Retention periods of the records are not kept in the Process Hub: fill them in in the document.", "The Word document")
    return out


# --------------------------------------------------------------------------------------------- pages
def running_head(section, info: dict, width: float, *, first: bool = False) -> None:
    """The control header and footer of a page: what it is, which version, which page of how many."""
    section.different_first_page_header_footer = first
    section.header.is_linked_to_previous = section.footer.is_linked_to_previous = False
    section.header_distance, section.footer_distance = Cm(1.0), Cm(0.9)
    head = section.header
    t = head.add_table(1, 3, Cm(width))
    kit.borders(t)
    kit.margins(t, 40, 90)
    logo, title, control = t.rows[0].cells
    if LOGO.exists():
        logo.paragraphs[0].add_run().add_picture(str(LOGO), height=Cm(1.05))
    logo.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
    kit.write(title, f"{info['kind']}\n{info['name']}", size=9.5)
    title.paragraphs[0].runs[0].font.color.rgb = MUTED
    title.paragraphs[-1].runs[0].bold = True
    kit.write(control, f"{info['no']}\nVersion {info['version']} · {info['state']}\n{info['date']}", size=8.5)
    if not info["approved"]:
        control.paragraphs[1].runs[0].bold = True
        control.paragraphs[1].runs[0].font.color.rgb = WARN
    for c in t.rows[0].cells:
        c.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    kit.set_widths(t, [2.4, width - 2.4 - 5.2, 5.2])
    head._element.remove(head.paragraphs[0]._p)  # the empty paragraph above the table
    head.add_paragraph().paragraph_format.space_after = Pt(0)
    foots = [section.footer]
    if first:
        section.first_page_footer.is_linked_to_previous = False
        foots.append(section.first_page_footer)
    for foot in foots:
        p = foot.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for text, field in (
            (f"{info['label']}Printed copies are not controlled; the valid version is in the {info['platform']}. · Page ", "PAGE"),
            (" of ", "NUMPAGES"),
        ):
            run = p.add_run(text)
            run.font.size, run.font.color.rgb = Pt(8), MUTED
            kit.field(p, field)


def diagram_pages(doc, info: dict, title: str, images: list[bytes], heading=None, back: bool = True) -> None:
    """The drawings on landscape pages of their own, one image per page, as large as the page allows."""
    from docx.image.image import Image

    wide = doc.add_section(WD_SECTION.NEW_PAGE)
    wide.orientation = WD_ORIENT.LANDSCAPE
    wide.page_width, wide.page_height = Cm(29.7), Cm(21)
    running_head(wide, info, 25.7)
    if heading:
        heading()
    for i, png in enumerate(images, start=1):
        part = f" (part {i} of {len(images)})" if len(images) > 1 else ""
        p = kit.para(doc, "", bold_prefix=f"{title}{part}")
        p.paragraph_format.page_break_before = i > 1
        p.paragraph_format.keep_with_next = True
        img = Image.from_blob(png)
        width = min(25.5, (12.4 if heading and i == 1 else 13.6) * img.px_width / img.px_height)
        shape = doc.add_picture(io.BytesIO(png), width=Cm(width))
        shape._inline.docPr.set(
            "descr", f"{title}{part} of {info['name']}, drawn in BPMN 2.0. The same steps are written in the procedure."
        )
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    if back:
        kit.portrait(doc.add_section(WD_SECTION.NEW_PAGE))
        running_head(doc.sections[-1], info, WIDTH)


def _what_next(row: dict | None, acts_by_id: dict, at) -> tuple[str, list[str]]:
    """(lead-in, lines) that say what happens after a step."""
    if not row or not row["paths"]:
        return "", []

    def goes(p: dict) -> str:
        wait = f"after “{'”, “'.join(p['via'])}”, " if p["via"] else ""
        a = acts_by_id.get(p["to"])
        if a is not None:
            return f"{wait}go to {at(a)} {a.name}"
        return f"{wait}the procedure ends: {p['end']}" if p["end"] != "End of the process" else f"{wait}the procedure ends"

    up = lambda x: x[:1].upper() + x[1:]  # noqa: E731
    if row["gateway"]:
        together = {
            "parallelGateway": "Continue with all of these at the same time",
            "inclusiveGateway": "Continue with every one that applies",
        }
        lead = row["question"] or together.get(row["gateway"], "Decide")
        if row["question"] and row["gateway"] in together:
            lead = f"{row['question']} ({together[row['gateway']].lower()})"
        return lead, [f"{p['label']}: {goes(p)}." if p["label"] else f"{up(goes(p))}." for p in row["paths"]]
    return "", [f"{up(goes(p))}." for p in row["paths"]]


# --------------------------------------------------------------------------------------------- templates
FULL = [
    ("purpose", "Purpose"),
    ("scope", "Scope"),
    ("definitions", "Definitions and abbreviations"),
    ("references", "References"),
    ("responsibility", "Responsibility and authority"),
    ("overview", "Process overview"),
    ("procedure", "Procedure"),
    ("controls", "Controls and risks"),
    ("exceptions", "Exceptions and escalation"),
    ("measures", "Performance measures"),
    ("records", "Records"),
    ("review", "Review and change of this SOP"),
]
LAYOUTS: dict[str, dict] = {
    "full": {
        "name": "Full SOP",
        "hint": "The complete procedure after ISO 10013: cover, document control, 12 sections, diagrams. For issue and audit.",
        "kind": "Standard Operating Procedure",
        "prefix": "SOP",
        "sections": FULL,
    },
    "short": {
        "name": "Short procedure",
        "hint": "A few pages without cover: purpose, scope, responsibilities, procedure, exceptions, records, approval.",
        "kind": "Procedure",
        "prefix": "SOP",
        "sections": [
            ("purpose", "Purpose"),
            ("scope", "Scope"),
            ("responsibility", "Responsibilities"),
            ("procedure", "Procedure"),
            ("exceptions", "Exceptions and escalation"),
            ("records", "Records"),
        ],
    },
    "work_instruction": {
        "name": "Work instruction",
        "hint": "For the people who do the work: what is needed, every step with its screen and check, what to do when it waits.",
        "kind": "Work Instruction",
        "prefix": "WI",
        "sections": [
            ("needs", "What you need"),
            ("procedure", "What to do"),
            ("exceptions", "When something goes wrong"),
            ("records", "What to keep"),
        ],
    },
}


class Sop:
    """The content of an SOP. Each method writes one section into ``self.doc``; a layout says which, and in what order."""

    def __init__(
        self, process: ProcessNode, user, *, include_tasks: bool = True, classification: str = "", kind: str = "", prefix: str = "SOP"
    ):
        from . import bpmn_meta, services, standard

        self.process, self.include_tasks = process, include_tasks
        self.cfg = get_settings()
        self.org = self.cfg["organization"]
        self.version = version = services.working_version(process)
        self.approved = bool(version and version.status == ProcessVersion.Status.APPROVED)
        self.effective = version.approved_at.date() if self.approved and version.approved_at else None
        self.review_on = _months_later(self.effective, self.cfg["modelling"]["default_review_months"]) if self.effective else None
        self.number = version.version if version else "0.0"
        self.platform = self.org.get("platform_name") or "Business Process Hub"
        self.classification = " ".join(classification.split())[:40]
        self.info = {
            "kind": kind or LAYOUTS["full"]["kind"],
            "no": f"{prefix}-{process.code}",
            "name": process.name,
            "version": self.number,
            "approved": self.approved,
            "state": "Approved" if self.approved else "DRAFT, not approved",
            "date": f"Effective {kit.day(self.effective)}" if self.effective else f"Generated {kit.day(date.today())}",
            "platform": self.platform,
            "label": f"{self.classification} · " if self.classification else "",
        }
        self.acts: list[Activity] = standard._activities(process)  # noqa: SLF001 — same ordering as the quality checks
        self.seq = standard.sequence_map(self.acts)
        self.by_id = {a.task_id: a for a in self.acts}
        self.steps = bpmn_meta.next_steps(version.bpmn_xml) if version and version.bpmn_xml else {}
        self.lanes = list(process.lanes.filter(in_model=True).select_related("sub_job_family").order_by("order", "name"))
        self.chain = process.ancestors()
        author = (version.created_by if version and version.created_by_id else None) or user
        self.author = getattr(author, "display_name", "") or getattr(author, "username", "")
        self.diagrams: dict[str, list[bytes]] = {}
        self.own_layout = True  # False in an uploaded template, whose pages are arranged by its author
        self.section = "7"  # the number of the procedure in the document; "" = its steps are 1, 2, 3 …
        self.doc = self.book = self.contents_at = None

    def attach(self, doc) -> None:
        """The document to write into."""
        self.doc, self.book = doc, kit.Book(doc)
        props = doc.core_properties
        props.title = f"{self.info['no']} {self.process.name}"
        props.subject = self.info["kind"]
        props.author = self.author or self.org["name"]
        props.version = self.number
        props.keywords = f"SOP, {self.process.code}, {self.info['state']}"
        props.comments = f"Generated by the {self.platform}"

    def at(self, a: Activity) -> str:
        """The number of an activity in the document: 7.2 is activity 02 of the Process Hub."""
        n = int(self.seq[a.pk])
        return f"{self.section}.{n}" if self.section else str(n)

    def step(self, a: Activity, t) -> str:
        """The number of a work step: 7.2.1 is task 02.01. Without the work steps: its activity."""
        return f"{self.at(a)}.{t.order}" if self.include_tasks else self.at(a)

    def file_name(self) -> str:
        name = re.sub(r"[^A-Za-z0-9]+", "_", self.process.name)[:60].strip("_")
        return f"{self.info['no']}_{name}_v{self.number}{'' if self.approved else '_DRAFT'}.docx"

    # ------------------------------------------------------------------------------------- front
    def title_block(self) -> None:
        """The head of the documents without a cover."""
        kicker = kit.para(self.doc, "", bold_prefix=self.info["kind"].upper(), size=10)
        kicker.runs[0].font.color.rgb = ACCENT
        self.doc.add_paragraph(self.process.name, style="Title")
        kit.kv(
            self.doc,
            [
                ("Number", self.info["no"]),
                ("Version", self.number),
                ("Status", "Approved" if self.approved else "Draft, not approved. Do not use it for work."),
                ("Effective date", kit.day(self.effective) or "On approval"),
                ("Process owner", self.process.owner or OPEN),
                ("Next review", kit.day(self.review_on) or f"{self.cfg['modelling']['default_review_months']} months after approval"),
                *([("Classification", self.classification)] if self.classification else []),
            ],
            columns=2,
            label=3.0,
        )

    def needs(self) -> None:
        """Work instruction: what a person needs before the first step."""
        unique = lambda rows: list(dict.fromkeys(x.strip() for x in rows if x and x.strip()))  # noqa: E731
        tasks = [(a, t) for a in self.acts for t in a.tasks.all()]
        systems = unique([a.system for a in self.acts] + [re.split(r"\s*>\s*", t.system_screen)[0] for _a, t in tasks]) or unique(
            self.process.systems.split(",")
        )
        forms = unique(t.form_used for _a, t in tasks)
        rows = [
            ("Start when", self.process.start_trigger or OPEN),
            ("Result", self.process.outcome or OPEN),
            ("Who does it", "\n".join(lane.name for lane in self.lanes) or OPEN),
            ("Systems", "\n".join(systems) or OPEN),
            *([("Forms", "\n".join(forms))] if forms else []),
            ("Ask", self.process.sme or OPEN),
        ]
        kit.kv(self.doc, rows)

    def cover(self) -> None:
        """Title page: what it is, its state, and who prepares, reviews and approves it."""
        if LOGO.exists():
            self.doc.add_picture(str(LOGO), height=Cm(2.4))
        kit.para(self.doc, self.org["name"], muted=True)
        kicker = kit.para(self.doc, "", bold_prefix=self.info["kind"].upper(), size=12)
        kicker.paragraph_format.space_before = Pt(34)
        kicker.runs[0].font.color.rgb = ACCENT
        self.doc.add_paragraph(self.process.name, style="Title")
        kit.gap(self.doc, 14)
        kit.kv(
            self.doc,
            [
                ("SOP number", self.info["no"]),
                ("Version", self.number),
                ("Status", "Approved" if self.approved else "Draft, not approved. Do not use it for work."),
                ("Effective date", kit.day(self.effective) or "On approval"),
                ("Next review", kit.day(self.review_on) or f"{self.cfg['modelling']['default_review_months']} months after approval"),
                ("Process owner", self.process.owner or OPEN),
                *([("Classification", self.classification)] if self.classification else []),
            ],
        )
        self.sign_off()

    def sign_off(self) -> None:
        """Who prepared, reviewed and approves it, and the approvals given in the Process Hub."""
        title = kit.para(self.doc, "", bold_prefix="Review and approval", size=12)
        title.paragraph_format.space_before = Pt(18)
        title.paragraph_format.keep_with_next = True
        title.runs[0].font.color.rgb = BRAND
        signed = kit.table(
            self.doc,
            ["Role", "Name and position", "Signature", "Date"],
            [
                ["Prepared by", self.author or OPEN, " ", " "],
                ["Reviewed by\n(process SME)", self.process.sme or OPEN, " ", " "],
                ["Approved by\n(process owner)", self.process.owner or OPEN, " ", " "],
            ],
            [3.6, 6.4, 4.2, 2.8],
        )
        for row in signed.rows[1:]:
            row.height = Cm(1.25)
        if done := _approvals(self.version):
            kit.para(
                self.doc, "", bold_prefix=f"Approved electronically in the {self.platform}", size=10
            ).paragraph_format.keep_with_next = True
            kit.table(self.doc, ["Approval step", "Approved by", "Date"], done, [8, 5.4, 3.6])

    def control(self) -> None:
        """What the document is based on."""
        head = kit.para(self.doc, "", bold_prefix="Document control", size=15)
        head.paragraph_format.page_break_before = True
        head.runs[0].font.color.rgb = BRAND
        kit.kv(
            self.doc,
            [
                ("Process", f"{self.process.code} {self.process.name}"),
                ("Function", " › ".join(f"{n.shown} {n.name}" for n in self.chain)),
                (
                    "Based on",
                    f"{self.version.kind} model v{self.version.version} ({self.version.status.lower()}) in the {self.platform}"
                    if self.version
                    else "No model yet",
                ),
                ("Prepared", f"{kit.day(date.today())}, from the data recorded in the {self.platform}"),
            ],
        )

    def history(self) -> None:
        """Every version of the model."""
        head = kit.para(self.doc, "", bold_prefix="Revision history", size=12)
        head.paragraph_format.keep_with_next = True
        head.runs[0].font.color.rgb = BRAND
        history = self.process.versions.filter(kind=ProcessVersion.Kind.TO_BE).select_related("created_by").order_by("-created_at")
        kit.table(
            self.doc,
            ["Version", "Date", "Status", "What changed", "Prepared by", "Approved by"],
            [
                [
                    v.version,
                    kit.day(v.approved_at or v.created_at),
                    v.status,
                    v.note or OPEN,
                    (v.created_by.display_name or v.created_by.username) if v.created_by_id else "",
                    v.approved_by,
                ]
                for v in history
            ]
            or [["—", kit.day(date.today()), "Draft", "First issue", self.author, ""]],
            [1.5, 2.9, 1.8, 6.4, 2.2, 2.2],
        )

    def contents(self) -> None:
        """Filled at the end, when every heading is known."""
        head = kit.para(self.doc, "", bold_prefix="Contents", size=12)
        head.runs[0].font.color.rgb = BRAND
        self.contents_at = self.doc.add_paragraph()  # filled at the end, when every heading is known

    def purpose(self) -> None:
        kit.para(
            self.doc, self.process.description or f"This procedure describes how to {self.process.name[:1].lower()}{self.process.name[1:]}."
        )

    def scope(self) -> None:
        parts = _scope(self.process.scope_exclusion)
        if self.process.scope_exclusion and not parts:
            kit.para(self.doc, self.process.scope_exclusion)
        where = {True: "Yes", False: "No"}.get(self.process.in_projects)
        kit.kv(
            self.doc,
            [
                *parts,
                ("Starts when", self.process.start_trigger or OPEN),
                ("Ends when", self.process.outcome or OPEN),
                *([("Applies to entities", ", ".join(self.process.entities))] if self.process.entities else []),
                *([("Applies in projects", where)] if where else []),
                *([("Performed", self.process.delivery_location)] if self.process.delivery_location else []),
            ],
        )

    def definitions(self) -> None:
        terms = dict(_abbreviations(_texts(self.process, self.acts))[0]) | {k: GLOSSARY[k] for k in ("SOP", "SLA", "KPI", "BPMN")}
        kit.table(self.doc, ["Term", "Meaning"], [[k, v] for k, v in sorted(terms.items())], [3, 14])

    def references(self) -> None:
        refs = [p.strip() for p in re.split(r"[;\n]", self.process.policies or "") if p.strip()]
        kit.para(self.doc, "", bold_prefix="Policies and regulations").paragraph_format.keep_with_next = True
        kit.bullets(self.doc, refs or [OPEN])
        links = [f"Before this procedure: {p.code} {p.name}" for p in self.process.previous_processes.all()]
        links += [f"Before this procedure: {self.process.previous_note}"] if self.process.previous_note else []
        links += [f"After this procedure: {n.code} {n.name}" for n in self.process.next_processes.all()]
        links += [f"After this procedure: {self.process.next_note}"] if self.process.next_note else []
        handed = {a.handoff_to_id: a.handoff_to for a in self.acts if a.handoff_to_id}
        links += [f"Handed over to: {p.code} {p.name}" for p in handed.values()]
        if links:
            kit.para(self.doc, "", bold_prefix="Related procedures").paragraph_format.keep_with_next = True
            kit.bullets(self.doc, links)
        docs = list(self.process.documents.all())
        if docs:
            kit.para(self.doc, "", bold_prefix="Related documents").paragraph_format.keep_with_next = True
            rows = [[d.doc_id, d.title, d.doc_type, d.version, d.owner] for d in docs]
            kit.table(self.doc, ["Number", "Title", "Type", "Version", "Owner"], rows, [2.8, 6.4, 2.8, 1.8, 3.2])

    def responsibility(self) -> None:
        rows = [
            [
                "Process owner",
                self.process.owner or OPEN,
                "Accountable for the process and its results. Approves this SOP and every change to it.",
            ],
            ["Process SME", self.process.sme or OPEN, "Keeps this SOP correct, reviews it, and answers questions about it."],
        ]
        for lane in self.lanes:
            job = lane.sub_job_family.name if lane.sub_job_family_id else ("External party" if lane.is_external else "")
            does = [f"{self.at(a)} {a.name}" for a in self.acts if a.lane.lower() == lane.name.lower()]
            helps = [
                f"{self.step(a, t)} {t.description}"
                for a in self.acts
                if a.lane.lower() != lane.name.lower()
                for t in a.tasks.all()
                if t.performer.lower() == lane.name.lower()
            ]
            text = "\n".join([*does, *(["Takes part in:"] if helps else []), *helps])
            rows.append([lane.name, job, text or "—"])
        kit.table(self.doc, ["Role", "Position or job family", "Responsible for"], rows, [4.2, 4.2, 8.6])
        decide = [[f"{self.at(a)}", a.lane, a.decision_point] for a in self.acts if a.decision_point]
        if decide:
            kit.para(self.doc, "", bold_prefix="Who decides").paragraph_format.keep_with_next = True
            kit.table(self.doc, ["Step", "Role", "Decision"], decide, [1.6, 5.2, 10.2])

    def overview(self) -> None:
        kit.kv(
            self.doc,
            [
                ("Trigger", self.process.start_trigger or OPEN),
                ("Outcome", self.process.outcome or OPEN),
                *(
                    [("Frequency and volume", " · ".join(x for x in (self.process.frequency, self.process.volume) if x))]
                    if self.process.frequency or self.process.volume
                    else []
                ),
                *([("Systems", self.process.systems)] if self.process.systems else []),
            ],
        )
        if self.acts:
            kit.table(
                self.doc,
                ["Step", "Activity", "Role", "System", "Time allowed"],
                [[f"{self.at(a)}", a.name, a.lane, a.system, a.sla] for a in self.acts],
                [1.3, 5.7, 3.7, 3.6, 2.7],
            )
        where = [
            x
            for x in (
                "the diagram on the next page" if self.diagrams.get("L4") else "",
                "the task diagrams in Appendix A" if self.diagrams.get("L5") else "",
            )
            if x
        ]
        if where:
            at = f": see {' and '.join(where)}" if self.own_layout else " in this document"
            kit.para(self.doc, f"The flow is also drawn in BPMN 2.0{at}.")

    def procedure(self) -> None:
        if not self.acts:
            kit.para(self.doc, "The process has no activities yet.")
        often = {t.frequency for a in self.acts for t in a.tasks.all()} if self.include_tasks else set()
        same = often.pop() if len(often) == 1 else ""
        if self.acts and same:
            kit.para(self.doc, f"Every step is done: {same[:1].lower()}{same[1:]}.")
        for a in self.acts:
            self.book.heading(f"{self.at(a)} {a.name}", 2)
            if text := _what(a.description):
                kit.para(self.doc, text).paragraph_format.keep_with_next = True
            facts = [("Responsible", a.lane), ("Time allowed", a.sla), ("Input", a.data_in), ("Output", a.data_out), ("System", a.system)]
            facts = [(k, v) for k, v in facts if v]
            if a.control_point:
                facts.append(("Control", re.sub(r"^\s*control\s*:\s*", "", a.control_point, flags=re.I).strip()))
            if facts:
                facts[-1] = (facts[-1][0], facts[-1][1][:1].upper() + facts[-1][1][1:])
                kit.kv(self.doc, facts, columns=2, label=2.7, keep=True)
            tasks = list(a.tasks.order_by("order"))
            if self.include_tasks and tasks:
                rows = []
                for t in tasks:
                    screen = "\n".join(
                        x
                        for x in (
                            t.system_screen,
                            t.transaction and f"Transaction: {t.transaction}",
                            t.form_used and f"Form: {t.form_used}",
                        )
                        if x
                    )
                    check = [
                        t.validation_rules,
                        t.evidence_retained and f"Keep: {t.evidence_retained}",
                        t.frequency and not same and f"Frequency: {t.frequency}",
                    ]
                    action = t.description + ("\nControl step" if t.is_control else "")
                    rows.append([self.step(a, t), action, t.performer or a.lane, screen, "\n".join(x for x in check if x)])
                table = kit.table(self.doc, ["Step", "What to do", "Who", "Where", "Check and evidence"], rows, [1.3, 5.6, 2.8, 3.7, 3.6])
                for t, row in zip(tasks, table.rows[1:], strict=True):
                    if t.is_control:
                        for run in row.cells[1].paragraphs[-1].runs:
                            run.bold, run.font.color.rgb = True, ACCENT
            lead, lines = _what_next(self.steps.get(a.task_id), self.by_id, self.at)
            if a.handoff_to_id:
                lines = [*lines, f"Hand over to {a.handoff_to.code} {a.handoff_to.name}."]
            if lead:
                kit.para(self.doc, f" {lead}", bold_prefix="Decision:").paragraph_format.keep_with_next = True
                kit.bullets(self.doc, lines)
            elif lines:
                kit.para(self.doc, f" {' '.join(lines)}", bold_prefix="Next:")

    def controls(self) -> None:
        controls = []
        for a in self.acts:
            own = re.sub(r"^\s*control\s*:\s*", "", a.control_point, flags=re.I).strip()
            if own:
                controls.append([f"{self.at(a)}", own[:1].upper() + own[1:], a.lane, ""])
            controls += [
                [self.step(a, t), t.description, t.performer or a.lane, t.evidence_retained] for t in a.tasks.all() if t.is_control
            ]
        if controls:
            kit.table(self.doc, ["Step", "Control", "Role", "Evidence"], controls, [1.5, 7.1, 3.8, 4.6])
        else:
            kit.para(self.doc, "No control is recorded.")
        risks = list(self.process.risks.all())
        if risks:
            rows = []
            for r in risks:
                at = self.by_id.get(r.step)
                rows.append(
                    [
                        r.risk_id,
                        r.title,
                        f"{self.at(at)}" if at else r.step,
                        f"{r.likelihood} × {r.impact} = {r.likelihood * r.impact}",
                        r.control,
                        r.owner,
                    ]
                )
            kit.para(self.doc, "", bold_prefix="Risks").paragraph_format.keep_with_next = True
            kit.table(self.doc, ["Number", "Risk", "Step", "Likelihood × impact", "Control", "Owner"], rows, [2.3, 4.2, 1.3, 2.4, 4.2, 2.6])

    def exceptions(self) -> None:
        late = [[self.step(a, t), t.description, t.escalation_rule] for a in self.acts for t in a.tasks.all() if t.escalation_rule]
        if late:
            kit.table(self.doc, ["Step", "When this waits", "Do this"], late, [1.5, 7.1, 8.4])
        kit.para(
            self.doc,
            f"When a step cannot be done as written, stop and ask the process SME{f' ({self.process.sme})' if self.process.sme else ''}. "
            f"Only the process owner{f' ({self.process.owner})' if self.process.owner else ''} can allow a deviation; record it with its reason.",
        )

    def measures(self) -> None:
        neat = lambda x: (x or "").replace("<=", "≤").replace(">=", "≥")  # noqa: E731
        measures = [[m.kind, m.name, neat(m.target), m.data_source, m.frequency] for m in self.process.measures.order_by("kind", "order")]
        if measures:
            kit.table(self.doc, ["Type", "Measure", "Target", "Data source", "Measured"], measures, [1.4, 5.4, 3.2, 4.6, 2.4])
        else:
            kit.para(self.doc, "No measure is recorded.")

    def records(self) -> None:
        kept: dict[str, dict] = {}
        for a in self.acts:
            for t in a.tasks.all():
                if t.evidence_retained:
                    row = kept.setdefault(t.evidence_retained, {"steps": [], "where": []})
                    row["steps"].append(self.step(a, t))
                    place = re.split(r"\s*>\s*", t.system_screen)[0].strip() or a.system
                    if place and place not in row["where"]:
                        row["where"].append(place)
        if kept:
            rows = [[k, ", ".join(v["steps"]), ", ".join(v["where"]) or OPEN, OPEN] for k, v in kept.items()]
            kit.table(self.doc, ["Record", "Made in step", "Kept in", "Keep for"], rows, [7.2, 2.6, 4.2, 3.0])
        else:
            kit.para(self.doc, "No record is named yet.")

    def review(self) -> None:
        months = self.cfg["modelling"]["default_review_months"]
        kit.bullets(
            self.doc,
            [
                f"The process SME reviews this SOP at least every {months} months, and earlier when the process, a system, a policy or a regulation changes"
                + (f". The next review is due on {kit.day(self.review_on)}." if self.review_on else "."),
                f"Changes are made in the {self.platform}, approved there, and this SOP is generated again with a new version number.",
            ],
        )


def build(
    process: ProcessNode,
    user,
    diagrams: dict[str, list[bytes]] | None = None,
    include_tasks: bool = True,
    classification: str = "",
    layout: str = "full",
) -> tuple[bytes, str]:
    """An SOP in one of the built-in layouts (.docx) and its file name; diagrams = {"L4": [png, …], "L5": [png, …]}."""
    spec = LAYOUTS[layout]
    full = layout == "full"
    sop = Sop(
        process,
        user,
        include_tasks=include_tasks or layout == "work_instruction",
        classification=classification,
        kind=spec["kind"],
        prefix=spec["prefix"],
    )
    sop.diagrams = diagrams or {}
    doc = Document()
    kit.styles(doc)
    sop.attach(doc)
    kit.portrait(doc.sections[0])
    running_head(doc.sections[0], sop.info, WIDTH, first=full)
    if full:
        sop.cover()
        sop.control()
        sop.history()
        sop.contents()
    else:
        sop.title_block()
    for n, (key, _title) in enumerate(spec["sections"], start=1):
        if key == "procedure":
            sop.section = str(n)
    for n, (key, title) in enumerate(spec["sections"], start=1):
        heading = sop.book.heading(f"{n}. {title}")
        if full and n == 1:
            heading.paragraph_format.page_break_before = True
        getattr(sop, key)()
        if full and key == "overview" and sop.diagrams.get("L4"):
            diagram_pages(doc, sop.info, "Process diagram: activities", sop.diagrams["L4"])
    if layout == "short":
        sop.sign_off()
        sop.history()
    if full and sop.diagrams.get("L5"):
        diagram_pages(
            doc, sop.info, "Process diagram: tasks", sop.diagrams["L5"], lambda: sop.book.heading("Appendix A. Task diagrams"), back=False
        )
    elif not full:
        for level, title in (("L4", "Process diagram: activities"), ("L5", "Process diagram: tasks")):
            if images := sop.diagrams.get(level):
                first = level == "L4" or not sop.diagrams.get("L4")
                head = partial(sop.book.heading, "Appendix. Process diagram") if first else None
                diagram_pages(doc, sop.info, title, images, head, back=False)
    if full:
        sop.book.contents(sop.contents_at)
        sop.contents_at._p.getparent().remove(sop.contents_at._p)
    return kit.save(doc), sop.file_name()
