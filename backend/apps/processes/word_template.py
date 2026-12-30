"""
SOPs in the organization's own Word template.

An administrator uploads a .docx with placeholders in double braces. ``{{process_name}}`` and the other *fields* can stand
anywhere: in text, tables, text boxes, headers and footers. A *section* such as ``{{procedure}}`` stands alone in a paragraph
of the page body and is replaced by its tables and text, in the styles of the template. The template keeps its own cover,
logo, headings, headers and footers.

An uploaded file is opened by everyone who receives the SOP, so anything active in it is refused or removed: macros, embedded
objects, content loaded from elsewhere, and DDE fields.
"""

from __future__ import annotations

import io
import re
import zipfile
from copy import deepcopy

from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt
from docx.text.paragraph import Paragraph

from apps.core.exceptions import DomainError

from . import docx_kit as kit
from .sop import FULL, LAYOUTS, Sop

MAX_FILE = 5 * 1024 * 1024
MAX_UNPACKED = 60 * 1024 * 1024
MAX_PARTS = 500
MARK = re.compile(r"\{\{\s*([A-Za-z0-9_]+)(?:\s+(\d{1,2}(?:\.\d{1,2})?))?\s*\}\}")

FIELDS = {
    "sop_number": "SOP number, e.g. SOP-ACM-FIN-13-066",
    "process_id": "Process ID",
    "process_name": "Name of the process",
    "function": "L1 function",
    "sub_function": "L2 sub-function",
    "version": "Version of the model",
    "status": "Approved, or DRAFT, not approved",
    "effective_date": "Date of approval",
    "next_review": "Next review",
    "process_owner": "Process owner",
    "process_sme": "Process SME",
    "prepared_by": "Who prepared the model",
    "approved_by": "Who approved the model",
    "classification": "Classification chosen when generating",
    "organization": "Name of the organization",
    "date": "Date the document was generated",
}
SECTIONS = {
    **{key: title for key, title in FULL if key != "overview"},
    "overview": "Trigger, outcome, systems and the list of steps",
    "needs": "What is needed before the first step (work instruction)",
    "history": "Revision history",
    "sign_off": "Signature table and the approvals given in the Process Hub",
    "diagram_l4": "Process diagram: activities, on landscape pages",
    "diagram_l5": "Process diagram: tasks, on landscape pages",
}


# --------------------------------------------------------------------------------------------- reading a template
def open_safely(blob: bytes):
    """The template as a document. Raises DomainError for anything that is not a plain Word document."""
    if len(blob) > MAX_FILE:
        raise DomainError("The template is larger than 5 MB.", code="too_large")
    try:
        with zipfile.ZipFile(io.BytesIO(blob)) as z:
            parts = z.infolist()
            if len(parts) > MAX_PARTS or sum(p.file_size for p in parts) > MAX_UNPACKED:
                raise DomainError("The template holds far more data than a document needs.", code="too_large")
            names = {p.filename.lower() for p in parts}
            if "word/document.xml" not in names:
                raise DomainError("This is not a Word document (.docx).", code="bad_template")
            if any(n.endswith(("vbaproject.bin", "vbadata.xml")) or "/activex/" in n or "/embeddings/" in n for n in names):
                raise DomainError(
                    "The template has macros or embedded objects. Save it as a plain .docx without them.", code="bad_template"
                )
            for p in parts:  # refuse a document type: entity tricks
                if p.filename.lower().endswith((".xml", ".rels")) and b"<!DOCTYPE" in z.read(p)[:4096]:
                    raise DomainError("The template is not a normal Word document.", code="bad_template")
        doc = Document(io.BytesIO(blob))
    except DomainError:
        raise
    except Exception as exc:  # noqa: BLE001 — whatever a damaged file causes
        raise DomainError("The file cannot be read as a Word document (.docx).", code="bad_template") from exc
    for part in doc.part.package.iter_parts():
        for rel_id, rel in list(part.rels.items()):
            if not rel.is_external or rel.reltype.endswith("/hyperlink"):
                continue
            if rel.reltype.endswith("/attachedTemplate"):  # normal in company documents, and not needed here
                part.rels.pop(rel_id)
                continue
            raise DomainError(
                "The template loads content from another place (a linked picture or object). Embed it instead.", code="bad_template"
            )
    for el in doc.settings.element.findall(qn("w:attachedTemplate")):
        doc.settings.element.remove(el)
    for root in _roots(doc):
        code = "".join(x.text or "" for x in root.iter(qn("w:instrText")))
        if re.search(r"\b(DDE|DDEAUTO|INCLUDETEXT|INCLUDEPICTURE|IMPORT)\b", code, re.I):
            raise DomainError("The template has a field that loads content from another place. Remove it.", code="bad_template")
    return doc


def _roots(doc) -> list:
    out = [doc.element.body]
    for s in doc.sections:
        for part in (s.header, s.footer, s.first_page_header, s.first_page_footer, s.even_page_header, s.even_page_footer):
            if not part.is_linked_to_previous:
                out.append(part._element)
    return out


def _text(p) -> str:
    return "".join(t.text or "" for t in p.iter(qn("w:t")))


def inspect(blob: bytes) -> dict:
    """What a template holds: {"fields", "sections", "notes"}. Raises DomainError when it cannot work."""
    doc = open_safely(blob)
    fields, sections, notes = [], [], []
    body = doc.element.body
    for root in _roots(doc):
        for p in root.iter(qn("w:p")):
            text = _text(p)
            for m in MARK.finditer(text):
                key = m.group(1).lower()
                if key in FIELDS:
                    fields.append(key)
                elif key not in SECTIONS:
                    notes.append(f"{{{{{m.group(1)}}}}} is not a known placeholder: it stays in the document as it is.")
                elif p.getparent() is not body or MARK.sub("", text).strip():
                    raise DomainError(
                        f"{{{{{key}}}}} must stand alone in a paragraph of the page body, not in a table, header or sentence.",
                        code="bad_template",
                    )
                else:
                    sections.append(key)
    if "procedure" not in sections:
        raise DomainError("Add {{procedure}} in a paragraph of its own: it is where the steps go.", code="bad_template")
    for key in sorted({k for k in sections if sections.count(k) > 1}):
        raise DomainError(f"{{{{{key}}}}} is in the template twice. Keep one.", code="bad_template")
    if "status" not in fields:
        notes.append("There is no {{status}}: until the model is approved, “DRAFT, not approved” is added at the top of every page.")
    if "version" not in fields:
        notes.append("There is no {{version}}: readers cannot see which version they hold.")
    return {"fields": sorted(set(fields)), "sections": sections, "notes": list(dict.fromkeys(notes))}


# --------------------------------------------------------------------------------------------- filling it
def _replace(p, values: dict[str, str]) -> None:
    """Put the values in a paragraph. Word cuts text into pieces anywhere, so a placeholder can span several of them."""
    while True:
        nodes = list(p.iter(qn("w:t")))
        text = "".join(t.text or "" for t in nodes)
        m = next((m for m in MARK.finditer(text) if m.group(1).lower() in values), None)
        if m is None:
            return
        value, pos = values[m.group(1).lower()], 0
        for t in nodes:
            old = t.text or ""
            start, end = pos, pos + len(old)
            pos = end
            if end <= m.start() or start >= m.end():
                continue
            keep_before = old[: max(0, m.start() - start)]
            keep_after = old[max(0, m.end() - start) :] if end > m.end() else ""
            t.text = keep_before + (value if start <= m.start() else "") + keep_after
            t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")


def _values(sop: Sop) -> dict[str, str]:
    level = {n.level: n for n in sop.chain}
    name = lambda n: f"{n.shown} {n.name}" if n else ""  # noqa: E731
    months = sop.cfg["modelling"]["default_review_months"]
    raw = {
        "sop_number": sop.info["no"],
        "process_id": sop.process.code,
        "process_name": sop.process.name,
        "function": name(level.get(1)),
        "sub_function": name(level.get(2)),
        "version": sop.number,
        "status": sop.info["state"],
        "effective_date": kit.day(sop.effective) or "On approval",
        "next_review": kit.day(sop.review_on) or f"{months} months after approval",
        "process_owner": sop.process.owner or kit.OPEN,
        "process_sme": sop.process.sme or kit.OPEN,
        "prepared_by": sop.author or kit.OPEN,
        "approved_by": (sop.version.approved_by if sop.approved else "") or "Not approved yet",
        "classification": sop.classification,
        "organization": sop.org["name"],
        "date": kit.day(_today()),
    }
    # a value that looks like a placeholder must not be filled in again
    return {k: str(v).replace("{{", "{ {") for k, v in raw.items()}


def _today():
    from datetime import date

    return date.today()


def _need_styles(doc) -> None:
    """The styles the sections use. A template may lack them: Word only stores the ones that were used."""
    for style, size in (("Heading 1", 15), ("Heading 2", 12), ("List Bullet", 11), ("Title", 26)):
        if style in {s.name for s in doc.styles}:
            continue
        st = doc.styles.add_style(style, WD_STYLE_TYPE.PARAGRAPH)
        st.base_style = doc.styles["Normal"] if "Normal" in {s.name for s in doc.styles} else None
        st.font.size, st.font.bold = Pt(size), style != "List Bullet"
        if style.startswith("Heading"):
            st.paragraph_format.keep_with_next = True


def _governing(body, p):
    """The page set-up that holds for a paragraph of the body."""
    el = p
    while el is not None:
        found = el if el.tag == qn("w:sectPr") else el.find(f"{qn('w:pPr')}/{qn('w:sectPr')}")
        if found is not None:
            return found
        el = el.getnext()
    return body.sectPr


def _size(sect) -> tuple[int, int, int, int]:
    """Page width and height, left + right and top + bottom margins, in twips."""
    pg, mar = sect.find(qn("w:pgSz")), sect.find(qn("w:pgMar"))
    num = lambda el, k, d: int(float(el.get(qn(f"w:{k}"), d))) if el is not None else d  # noqa: E731
    return (
        num(pg, "w", 11906),
        num(pg, "h", 16838),
        num(mar, "left", 1134) + num(mar, "right", 1134),
        abs(num(mar, "top", 1134)) + abs(num(mar, "bottom", 1134)),
    )


def _fit(elements, factor: float) -> None:
    """Tables are laid out for a text width of 17 cm; the page of the template may be narrower or wider."""
    for root in elements:
        for el in [*root.iter(qn("w:gridCol")), *root.iter(qn("w:tcW")), *root.iter(qn("w:tblW"))]:
            w = el.get(qn("w:w"))
            if w and w.isdigit() and int(w) and el.get(qn("w:type"), "dxa") == "dxa":
                el.set(qn("w:w"), str(round(int(w) * factor)))


def _heading_number(p) -> str:
    """“6” when the text above the placeholder is “6. Procedure”."""
    el = p.getprevious()
    while el is not None:
        if el.tag == qn("w:p") and _text(el).strip():
            m = re.match(r"\s*(\d{1,2}(?:\.\d{1,2})?)[.)\s]", _text(el))
            return m.group(1) if m else ""
        el = el.getprevious()
    return ""


def _landscape(body, p, doc, title: str, images: list[bytes], about: str) -> None:
    """The drawings on landscape pages between the pages of the template, with its headers and footers."""
    from docx.image.image import Image

    sect = _governing(body, p)
    w, h, _side, _top = _size(sect)
    wide = w > h
    page_w, page_h, side, top = (w, h, _side, _top) if wide else (h, w, _side, _top)
    room_w, room_h = (page_w - side) / 567, (page_h - top) / 567 - 1.6  # cm, less the line above the drawing

    def closing(set_up) -> None:
        para = OxmlElement("w:p")
        para.get_or_add_pPr().append(set_up)
        p.addprevious(para)

    def plain(set_up):
        """A later part of the same document: no title page, no new page numbers."""
        for tag in ("w:titlePg", "w:pgNumType", "w:type"):
            for el in set_up.findall(qn(tag)):
                set_up.remove(el)
        return set_up

    if not wide:
        closing(deepcopy(sect))
    for i, png in enumerate(images, start=1):
        part = f" (part {i} of {len(images)})" if len(images) > 1 else ""
        head = kit.para(doc, "", bold_prefix=f"{title}{part}")
        head.paragraph_format.keep_with_next = True
        if i > 1 or wide:
            head.paragraph_format.page_break_before = True
        img = Image.from_blob(png)
        shape = doc.add_picture(io.BytesIO(png), width=Cm(min(room_w, room_h * img.px_width / img.px_height)))
        shape._inline.docPr.set("descr", f"{title}{part} of {about}, drawn in BPMN 2.0. The same steps are written in the procedure.")
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
        for el in (head._p, doc.paragraphs[-1]._p):
            p.addprevious(el)
    if not wide:
        turned = plain(deepcopy(sect))
        size = turned.find(qn("w:pgSz"))
        if size is None:
            size = OxmlElement("w:pgSz")
            turned.append(size)
        size.set(qn("w:w"), str(page_w))
        size.set(qn("w:h"), str(page_h))
        size.set(qn("w:orient"), "landscape")
        closing(turned)
        plain(sect)


def fill(
    blob: bytes, process, user, diagrams: dict | None = None, include_tasks: bool = True, classification: str = ""
) -> tuple[bytes, str]:
    """The SOP of a process in an uploaded template."""
    doc = open_safely(blob)
    _need_styles(doc)
    sop = Sop(process, user, include_tasks=include_tasks, classification=classification, kind=LAYOUTS["full"]["kind"])
    sop.attach(doc)
    sop.own_layout = False
    sop.diagrams = diagrams or {}
    body = doc.element.body
    values = _values(sop)

    places: list[tuple] = []
    for p in list(body.iterchildren(qn("w:p"))):
        m = MARK.fullmatch(_text(p).strip())
        if m and m.group(1).lower() in SECTIONS:
            key = m.group(1).lower()
            places.append((p, key))
            if key == "procedure":
                sop.section = m.group(2) or _heading_number(p)
    used_status = any("{{" in _text(p) and "status" in _text(p).lower() for r in _roots(doc) for p in r.iter(qn("w:p")))
    for root in _roots(doc):
        for p in root.iter(qn("w:p")):
            if "{{" in _text(p):
                _replace(p, values)

    for p, key in places:
        if key in ("diagram_l4", "diagram_l5"):
            images = sop.diagrams.get(key[-2:].upper())
            if images:
                _landscape(body, p, doc, f"Process diagram: {'activities' if key == 'diagram_l4' else 'tasks'}", images, process.name)
            else:
                kit.para(doc, "The diagram was left out when this document was generated.", muted=True)
                p.addprevious(doc.paragraphs[-1]._p)
        else:
            before = set(body.iterchildren())
            getattr(sop, key)()  # key is one of SECTIONS
            made = [el for el in body.iterchildren() if el not in before]
            w, _h, side, _top = _size(_governing(body, p))
            _fit(made, (w - side) / 567 / kit.WIDTH)
            for el in made:
                p.addprevious(el)
        holds = p.find(f"{qn('w:pPr')}/{qn('w:sectPr')}")
        if holds is None:
            body.remove(p)
        else:  # the paragraph also ends a part of the document
            for r in p.findall(qn("w:r")):
                p.remove(r)
    for st in ("Heading 1", "Heading 2"):
        _plain_numbers(sop, doc.styles[st])
    if not sop.approved and not used_status:
        _stamp(doc, sop.info["state"])
    for begin in body.iter(qn("w:fldChar")):  # a table of contents is refreshed when Word opens the file
        if begin.get(qn("w:fldCharType")) == "begin":
            begin.set(qn("w:dirty"), "true")
    return kit.save(doc), sop.file_name()


def _plain_numbers(sop: Sop, style) -> None:
    """Our step headings carry their number; a style that numbers by itself would print a second one."""
    if style.element.find(f"{qn('w:pPr')}/{qn('w:numPr')}") is None:
        return
    for _level, _title, name in sop.book.items:
        for mark in sop.doc.element.body.iter(qn("w:bookmarkStart")):
            if mark.get(qn("w:name")) == name:
                ppr = mark.getparent().get_or_add_pPr()
                num = OxmlElement("w:numPr")
                zero = OxmlElement("w:numId")
                zero.set(qn("w:val"), "0")
                num.append(zero)
                ppr.insert(1 if ppr.find(qn("w:pStyle")) is not None else 0, num)


def _stamp(doc, text: str) -> None:
    """The state of an unapproved SOP at the top of every page of a template that does not show it."""
    even = doc.settings.odd_and_even_pages_header_footer
    for n, s in enumerate(doc.sections):
        parts = [(s.header, True), (s.first_page_header, s.different_first_page_header_footer), (s.even_page_header, even)]
        for part, shown in parts:
            if not shown or (n and part.is_linked_to_previous):  # the header of the part before it holds here too
                continue
            part.is_linked_to_previous = False
            first = part._element.find(qn("w:p"))
            new = OxmlElement("w:p")
            if first is None:
                part._element.append(new)
            else:
                part._element.insert(0, new)
            p = Paragraph(new, part)
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            run = p.add_run(text)
            run.bold, run.font.size, run.font.color.rgb = True, Pt(10), kit.WARN


# --------------------------------------------------------------------------------------------- a template to start from
def starter() -> bytes:
    """A template with every placeholder in place: change its look in Word and upload it."""
    doc = Document()
    kit.styles(doc)
    kit.portrait(doc.sections[0])
    section = doc.sections[0]
    head = section.header
    t = head.add_table(1, 3, Cm(kit.WIDTH))
    kit.borders(t)
    kit.margins(t, 40, 90)
    if kit.LOGO.exists():
        t.rows[0].cells[0].paragraphs[0].add_run().add_picture(str(kit.LOGO), height=Cm(1.05))
    kit.write(t.rows[0].cells[1], "Standard Operating Procedure\n{{process_name}}")
    kit.write(t.rows[0].cells[2], "{{sop_number}}\nVersion {{version}} · {{status}}\n{{classification}}", size=8.5)
    kit.set_widths(t, [2.4, kit.WIDTH - 7.6, 5.2])
    head._element.remove(head.paragraphs[0]._p)
    head.add_paragraph()
    foot = section.footer.paragraphs[0]
    foot.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for text, code in (("{{organization}} · Printed copies are not controlled · Page ", "PAGE"), (" of ", "NUMPAGES")):
        run = foot.add_run(text)
        run.font.size, run.font.color.rgb = Pt(8), kit.MUTED
        kit.field(foot, code)
    doc.add_paragraph("{{process_name}}", style="Title")
    kit.kv(
        doc,
        [
            ("SOP number", "{{sop_number}}"),
            ("Version", "{{version}}"),
            ("Status", "{{status}}"),
            ("Effective date", "{{effective_date}}"),
            ("Next review", "{{next_review}}"),
            ("Function", "{{function}}"),
            ("Sub-function", "{{sub_function}}"),
            ("Process owner", "{{process_owner}}"),
            ("Process SME", "{{process_sme}}"),
        ],
    )
    doc.add_paragraph("{{sign_off}}")
    doc.add_paragraph("{{history}}")
    for n, (key, title) in enumerate(FULL, start=1):
        doc.add_paragraph(f"{n}. {title}", style="Heading 1")
        doc.add_paragraph(f"{{{{{key}}}}}")
        if key == "overview":
            doc.add_paragraph("{{diagram_l4}}")
    doc.add_paragraph("Appendix A. Task diagrams", style="Heading 1")
    doc.add_paragraph("{{diagram_l5}}")
    return kit.save(doc)
