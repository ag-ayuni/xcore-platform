"""Building blocks of the Word documents the Process Hub writes: tables, headings, contents, page headers, fields."""

from __future__ import annotations

import io
from pathlib import Path

from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from docx.text.run import Run

BRAND = RGBColor(0x0B, 0x3B, 0x5C)
ACCENT = RGBColor(0xA8, 0x7B, 0x2D)
MUTED = RGBColor(0x5B, 0x67, 0x78)
HEAD_FILL = "0B3B5C"
ZEBRA_FILL = "F3F6F9"
WARN = RGBColor(0xB4, 0x23, 0x18)
OPEN = "To be completed"
WIDTH = 17.0  # cm of text on a portrait page
LOGO = Path(__file__).with_name("assets") / "al-ayuni-logo.png"


# --------------------------------------------------------------------------------------------- helpers
def shade(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tc_pr.append(shd)


def repeat_header(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    tr_pr.append(el)


def field(paragraph, instr: str, size: float = 8) -> None:
    """A Word field (page numbers): one run per part, as Word writes it, so that its format holds everywhere."""
    parts = field_parts(instr)
    text = OxmlElement("w:r")
    text.append(OxmlElement("w:t"))
    text[-1].text = "1"
    for r in (*parts, text, field_end()):
        paragraph._p.append(r)
        font = Run(r, paragraph).font
        font.size, font.color.rgb = Pt(size), MUTED


def set_widths(table, widths: list[float]) -> None:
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


TABLE_ORDER = ["tblStyle", "tblW", "jc", "tblInd", "tblBorders", "shd", "tblLayout", "tblCellMar", "tblLook"]


def in_order(doc) -> None:
    """Word reads the properties of a table in the order of the standard only."""
    roots = [
        doc.element,
        *(part._element for s in doc.sections for part in (s.header, s.footer, s.first_page_footer) if not part.is_linked_to_previous),
    ]
    for root in roots:
        for props in root.iter(qn("w:tblPr")):
            last = {}
            for el in props:  # one of each: the last one said
                last[el.tag.rsplit("}", 1)[-1]] = el
            for el in list(props):
                props.remove(el)
            for name in sorted(last, key=lambda n: TABLE_ORDER.index(n) if n in TABLE_ORDER else len(TABLE_ORDER)):
                props.append(last[name])


def no_split(row) -> None:
    """A row stays on one page."""
    row._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))


def margins(table, top: int = 50, side: int = 90) -> None:
    mar = OxmlElement("w:tblCellMar")
    for edge, v in (("top", top), ("left", side), ("bottom", top), ("right", side)):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:w"), str(v))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    table._tbl.tblPr.append(mar)


def borders(table, color: str = "C9D2DC", inside: bool = True) -> None:
    box = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", *(("insideH", "insideV") if inside else ())):
        el = OxmlElement(f"w:{edge}")
        for k, v in (("val", "single"), ("sz", "4"), ("space", "0"), ("color", color)):
            el.set(qn(f"w:{k}"), v)
        box.append(el)
    table._tbl.tblPr.append(box)


def write(cell, text, *, bold: bool = False, size: float = 9.5, color: RGBColor | None = None) -> None:
    """Text of a cell; each line its own paragraph; what is still open in grey italics."""
    for i, line in enumerate(str(text or "—").split("\n")):
        p = cell.paragraphs[0] if i == 0 else cell.add_paragraph()
        p.paragraph_format.space_after = Pt(0)
        run = p.add_run(line)
        run.bold, run.font.size = bold, Pt(size)
        if color is not None:
            run.font.color.rgb = color
        if line == OPEN:
            run.italic = True
            run.font.color.rgb = MUTED


def gap(doc, size: float = 6) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = Pt(size)


def table(doc, head: list[str], rows: list[list[str]], widths: list[float]):
    t = doc.add_table(rows=1, cols=len(head))
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    borders(t)
    for i, h in enumerate(head):
        write(t.rows[0].cells[i], h, bold=True, color=RGBColor(0xFF, 0xFF, 0xFF))
        shade(t.rows[0].cells[i], HEAD_FILL)
        t.rows[0].cells[i].paragraphs[0].paragraph_format.keep_with_next = True
    repeat_header(t.rows[0])
    for r, values in enumerate(rows):
        row = t.add_row()
        no_split(row)
        for i, v in enumerate(values):
            write(row.cells[i], v)
            if r % 2:
                shade(row.cells[i], ZEBRA_FILL)
    margins(t)
    set_widths(t, widths)
    gap(doc)
    return t


def kv(doc, pairs: list[tuple[str, str]], columns: int = 1, label: float = 4.2, keep: bool = False):
    """Label and value; ``columns`` = 2 puts two pairs on a row, ``keep`` holds the table on the page of what follows."""
    t = doc.add_table(rows=0, cols=2 * columns)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT
    borders(t)
    value = WIDTH / columns - label
    for start in range(0, len(pairs), columns):
        row = t.add_row()
        no_split(row)
        part = pairs[start : start + columns]
        for i, (k, v) in enumerate(part):
            write(row.cells[2 * i], k, bold=True)
            shade(row.cells[2 * i], ZEBRA_FILL)
            write(row.cells[2 * i + 1], v)
        if len(part) < columns:  # the last value takes the rest of the row
            row.cells[2 * len(part) - 1].merge(row.cells[2 * columns - 1])
        for c in row.cells:
            c.paragraphs[0].paragraph_format.keep_with_next = keep or start + columns < len(pairs)
    margins(t)
    set_widths(t, [label, value] * columns)
    gap(doc)
    doc.paragraphs[-1].paragraph_format.keep_with_next = keep
    return t


def para(doc, text: str, *, bold_prefix: str = "", muted: bool = False, size: float = 11):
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


def bullets(doc, items: list[str]) -> None:
    for item in items:
        p = doc.add_paragraph(style="List Bullet")
        p.add_run(item).font.size = Pt(11)
        p.paragraph_format.space_after = Pt(2)


def bookmark(paragraph, name: str, number: int) -> None:
    for tag in ("w:bookmarkStart", "w:bookmarkEnd"):
        el = OxmlElement(tag)
        el.set(qn("w:id"), str(number))
        if tag == "w:bookmarkStart":
            el.set(qn("w:name"), name)
            paragraph._p.insert(1 if paragraph._p.pPr is not None else 0, el)
        else:
            paragraph._p.append(el)


class Book:
    """The headings, numbered and linked from the contents."""

    def __init__(self, doc):
        self.doc, self.items = doc, []

    def heading(self, text: str, level: int = 1):
        h = self.doc.add_heading(text, level=level)
        name = f"_Toc{100000 + len(self.items)}"
        bookmark(h, name, len(self.items) + 1)
        self.items.append((level, text, name))
        return h

    def contents(self, at) -> None:
        """
        The table of contents, before the paragraph ``at``: a real Word field that is already filled. Page numbers are
        left out (\\n) because only Word can work them out; the entries are links.
        """
        lines = []
        many = len(self.items) > 26  # a long procedure: closer lines, so that the contents stay on their page
        for level, text, name in self.items:
            p = at.insert_paragraph_before(style="Normal")
            p.paragraph_format.left_indent = Cm(0.7 * (level - 1))
            if many:
                p.paragraph_format.line_spacing = 1.0
            p.paragraph_format.space_after = Pt(0 if many else 1 if level > 1 else 3)
            link = OxmlElement("w:hyperlink")
            link.set(qn("w:anchor"), name)
            link.set(qn("w:history"), "1")
            run = p.add_run(text)
            run.font.size = Pt((11 if level == 1 else 10) - many)
            run.font.color.rgb = BRAND if level == 1 else MUTED
            p._p.append(link)
            link.append(run._r)
            lines.append(p)
        if lines:
            first = lines[0]._p
            where = 1 if first.pPr is not None else 0
            for k, el in enumerate(field_parts('TOC \\o "1-2" \\h \\n')):
                first.insert(where + k, el)
            lines[-1]._p.append(field_end())


def field_parts(instr: str) -> list:
    out = []
    for kind in ("begin", None, "separate"):
        r = OxmlElement("w:r")
        if kind:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
        else:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = f" {instr} "
        r.append(el)
        out.append(r)
    return out


def field_end():
    r = OxmlElement("w:r")
    el = OxmlElement("w:fldChar")
    el.set(qn("w:fldCharType"), "end")
    r.append(el)
    return r


def styles(doc) -> None:
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")
    normal.paragraph_format.space_after = Pt(6)
    for name, size, color, before in (("Heading 1", 15, BRAND, 16), ("Heading 2", 12, ACCENT, 12), ("Title", 26, BRAND, 0)):
        st = doc.styles[name]
        st.font.name = "Calibri"
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = color
        fonts = st.element.get_or_add_rPr().get_or_add_rFonts()
        for k in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme"):
            fonts.attrib.pop(qn(f"w:{k}"), None)  # else Word uses the font of the theme
        st.paragraph_format.space_before = Pt(before)
        st.paragraph_format.space_after = Pt(5)
        st.paragraph_format.keep_with_next = True
    for border in doc.styles["Title"].element.iter(qn("w:pBdr")):
        border.getparent().remove(border)
        break


def day(d) -> str:
    return f"{d.day} {d:%B %Y}" if d else ""


def portrait(section) -> None:
    section.orientation = WD_ORIENT.PORTRAIT
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    section.left_margin = section.right_margin = Cm(2)
    section.top_margin, section.bottom_margin = Cm(3.2), Cm(2)


def save(doc) -> bytes:
    """The file, with the details Word insists on."""
    for zoom in doc.settings.element.iter(qn("w:zoom")):
        zoom.set(qn("w:percent"), "100")
    in_order(doc)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
