"""
Read a Microsoft Visio drawing (.vsdx / .vsdm) as a BPMN 2.0 model.

Works for the drawings people make for processes: Basic and Cross-Functional Flowcharts, Visio's own BPMN Diagram
template and the BPMN add-ins that name their shapes after BPMN, plus files other tools export as .vsdx.

* What a shape is comes from its Shape Data (BPMN template), its category (swimlanes), the name of its master
  (Process, Decision, Start/End …) and, failing that, its outline and its place in the flow.
* Connectors give the flow: from the shapes they are glued to, else from the shapes their ends touch.
* The drawing keeps its arrangement. It is only spread out where the BPMN shapes need more room; vertical swimlanes
  are turned into horizontal ones.
* Whatever could not be read is reported in ``notes``, never dropped in silence.
"""

from __future__ import annotations

import io
import math
import posixpath
import re
import statistics
import zipfile
from dataclasses import dataclass, field
from xml.etree import ElementTree as ET  # noqa: S405 — only used to build elements; files are read by defusedxml

from defusedxml import ElementTree as SafeET
from defusedxml.common import DefusedXmlException

from . import bpmn

MAX_BYTES = 15 * 1024 * 1024
MAX_XML = 40 * 1024 * 1024  # unpacked, all parts that are read
MAX_PAGES = 40
MAX_SHAPES = 3000
MAX_STEPS = 600  # shapes and lines of one process, far beyond what can be read

_V = "{http://schemas.microsoft.com/office/visio/2012/main}"
_R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
DI_NS = "http://www.omg.org/spec/DD/20100524/DI"
_B, _BD, _DC, _WP = f"{{{bpmn.BPMN_NS}}}", f"{{{bpmn.BPMNDI_NS}}}", f"{{{bpmn.DC_NS}}}", f"{{{DI_NS}}}waypoint"


class VisioError(ValueError):
    pass


# ================================================================== reading the file
@dataclass
class Shape:
    id: str
    el: object
    base: object  # the same shape in its master, or None
    master: str  # name of the master, lower case, without Visio's ".12" suffix
    parent: Shape | None = None
    children: list = field(default_factory=list)
    x0: float = 0  # box on the page, in inches; y grows downwards
    y0: float = 0
    x1: float = 0
    y1: float = 0
    matrix: tuple = (1, 0, 0, 1, 0, 0)

    @property
    def w(self) -> float:
        return self.x1 - self.x0

    @property
    def h(self) -> float:
        return self.y1 - self.y0

    @property
    def cx(self) -> float:
        return (self.x0 + self.x1) / 2

    @property
    def cy(self) -> float:
        return (self.y0 + self.y1) / 2

    def cell(self, name: str) -> str | None:
        for source in (self.el, self.base):
            if source is not None:
                for c in source.findall(f"{_V}Cell"):
                    if c.get("N") == name and c.get("V") is not None:
                        return c.get("V")
        return None

    def num(self, name: str, default: float = 0.0) -> float:
        try:
            value = float(self.cell(name))
        except TypeError, ValueError:
            return default
        return value if math.isfinite(value) else default

    def rows(self, section: str) -> dict[str, str]:
        """{row name in lower case: value} of Shape Data ("Property") or the User section."""
        out: dict[str, str] = {}
        for source in (self.base, self.el):
            if source is None:
                continue
            for s in source.findall(f"{_V}Section"):
                if s.get("N") != section:
                    continue
                for row in s.findall(f"{_V}Row"):
                    for c in row.findall(f"{_V}Cell"):
                        if c.get("N") == "Value" and c.get("V") is not None:
                            blank = c.get("F") == "No Formula" and c.get("V") == "0"
                            out[(row.get("N") or "").lower()] = "" if blank else c.get("V")
        return out

    @property
    def text(self) -> str:
        for source in (self.el, self.base):
            t = source.find(f"{_V}Text") if source is not None else None
            if t is not None:
                return clean("".join(t.itertext()))
        return ""

    def deep_text(self) -> str:
        """Its text, else that of the first shape inside it that has one."""
        if self.text:
            return self.text
        for c in self.children:
            if found := c.deep_text():
                return found
        return ""

    def all(self):
        yield self
        for c in self.children:
            yield from c.all()

    @property
    def is_line(self) -> bool:
        return self.cell("BeginX") is not None and self.cell("EndX") is not None


def clean(text: str | None) -> str:
    return " ".join((text or "").replace("\u2028", " ").replace("\ufffc", " ").split())


def _master_name(name: str) -> str:
    return re.sub(r"\.\d+$", "", (name or "").strip()).lower()


@dataclass
class Page:
    name: str
    shapes: list[Shape]
    glue: dict[str, dict[str, str]]  # connector id → {"BeginX": shape id, "EndX": shape id}


class _File:
    def __init__(self, data: bytes):
        if data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
            raise VisioError(
                "This is an older Visio file (.vsd). Open it in Visio, choose File › Save As › Visio Drawing (.vsdx), and import that file."
            )
        if len(data) > MAX_BYTES:
            raise VisioError(f"The Visio file is larger than {MAX_BYTES // 1024 // 1024} MB.")
        try:
            self.zip = zipfile.ZipFile(io.BytesIO(data))
            self.names = set(self.zip.namelist())
        except (zipfile.BadZipFile, ValueError, OSError) as exc:
            raise VisioError("This is not a Visio drawing (.vsdx).") from exc
        self.read = 0
        self.masters: dict[str, tuple[str, object]] = {}

    def xml(self, name: str):
        try:
            info = self.zip.getinfo(name)
            self.read += info.file_size
            if self.read > MAX_XML:
                raise VisioError("The drawing is too large to import. Save the pages you need in a file of their own.")
            with self.zip.open(info) as part:
                raw = part.read(info.file_size + 1)
            return SafeET.fromstring(raw, forbid_dtd=True)
        except KeyError as exc:
            raise VisioError("This is not a Visio drawing (.vsdx).") from exc
        except (DefusedXmlException, SafeET.ParseError, zipfile.BadZipFile, OSError, RuntimeError, NotImplementedError, EOFError) as exc:
            raise VisioError("The Visio file is damaged and cannot be read.") from exc
        except Exception as exc:
            if type(exc).__name__ == "error":  # zlib.error
                raise VisioError("The Visio file is damaged and cannot be read.") from exc
            raise

    def rels(self, part: str) -> dict[str, str]:
        folder, name = posixpath.split(part)
        rels = f"{folder}/_rels/{name}.rels"
        if rels not in self.names:
            return {}
        return {r.get("Id"): posixpath.normpath(posixpath.join(folder, r.get("Target", ""))).lstrip("/") for r in self.xml(rels)}

    def load(self) -> list[Page]:
        if "visio/pages/pages.xml" not in self.names:
            raise VisioError("This is not a Visio drawing (.vsdx).")
        index = "visio/masters/masters.xml"
        if index in self.names:
            rels = self.rels(index)
            for m in self.xml(index).findall(f"{_V}Master"):
                rel = m.find(f"{_V}Rel")
                target = rels.get(rel.get(f"{_R}id")) if rel is not None else None
                root = self.xml(target) if target in self.names else None
                name = _master_name(m.get("NameU") or m.get("Name") or "")
                self.masters[m.get("ID")] = (name, root)
        pages = []
        index = "visio/pages/pages.xml"
        rels = self.rels(index)
        listed = [p for p in self.xml(index).findall(f"{_V}Page") if p.get("Background") not in ("1", "true")]
        for p in listed[:MAX_PAGES]:
            rel = p.find(f"{_V}Rel")
            target = rels.get(rel.get(f"{_R}id")) if rel is not None else None
            if target not in self.names:
                continue
            root = self.xml(target)
            count = [0]
            shapes = [self._shape(s, None, None, count) for s in root.findall(f"{_V}Shapes/{_V}Shape")]
            glue: dict[str, dict[str, str]] = {}
            for c in root.iter(f"{_V}Connect"):
                if c.get("FromCell") in ("BeginX", "EndX", "BeginY", "EndY"):
                    glue.setdefault(c.get("FromSheet"), {}).setdefault(c.get("FromCell")[:-1] + "X", c.get("ToSheet"))
            pages.append(Page(clean(p.get("Name") or p.get("NameU")) or "Page", [s for s in shapes if s.cell("Visible") != "0"], glue))
        return pages

    def _shape(self, el, parent: Shape | None, master_root, count: list) -> Shape:
        count[0] += 1
        if count[0] > MAX_SHAPES:
            raise VisioError("The page has too many shapes to import. Save the process in a file of its own.")
        base, name, inside = None, "", master_root
        if el.get("Master") in self.masters:
            name, inside = self.masters[el.get("Master")]
            base = inside.find(f"{_V}Shapes/{_V}Shape") if inside is not None else None
        elif el.get("MasterShape") and master_root is not None:
            base = next((s for s in master_root.iter(f"{_V}Shape") if s.get("ID") == el.get("MasterShape")), None)
        shape = Shape(el.get("ID") or "", el, base, name or _master_name(el.get("NameU") or el.get("Name") or ""), parent)
        w, h = abs(shape.num("Width")), abs(shape.num("Height"))
        lx, ly = shape.num("LocPinX", w / 2), shape.num("LocPinY", h / 2)
        if shape.num("Width") < 0:
            lx = -lx if lx < 0 else lx
        angle = shape.num("Angle")
        c, s = math.cos(angle), math.sin(angle)
        fx = -1 if shape.cell("FlipX") == "1" else 1
        fy = -1 if shape.cell("FlipY") == "1" else 1
        # local → parent: flip and turn about the local pin, then put the pin in place
        a, b, cc, d = c * fx, s * fx, -s * fy, c * fy
        e = shape.num("PinX") - (a * lx + cc * ly)
        f = shape.num("PinY") - (b * lx + d * ly)
        local = (a, b, cc, d, e, f)
        shape.matrix = _times(parent.matrix, local) if parent else local
        corners = [_apply(shape.matrix, x, y) for x, y in ((0, 0), (w, 0), (0, h), (w, h))]
        shape.x0, shape.x1 = min(p[0] for p in corners), max(p[0] for p in corners)
        shape.y0, shape.y1 = min(-p[1] for p in corners), max(-p[1] for p in corners)
        shape.children = [self._shape(k, shape, inside, count) for k in el.findall(f"{_V}Shapes/{_V}Shape")]
        return shape


def _times(m: tuple, n: tuple) -> tuple:
    a, b, c, d, e, f = m
    p, q, r, s, t, u = n
    return (a * p + c * q, b * p + d * q, a * r + c * s, b * r + d * s, a * t + c * u + e, b * t + d * u + f)


def _apply(m: tuple, x: float, y: float) -> tuple[float, float]:
    return m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]


# ================================================================== what a shape is
@dataclass
class Node:
    shape: Shape
    kind: str  # task, gateway, event, ref, data, note, sub (expanded sub-process)
    tag: str = ""
    name: str = ""
    trigger: str = ""
    id: str = ""
    doc: str = ""
    lane: Shape | None = None
    pool: Shape | None = None
    inside: Node | None = None  # the expanded sub-process around it
    attached: Node | None = None
    throwing: bool = False
    x: float = 0  # centre and size on the BPMN drawing
    y: float = 0
    w: float = 100
    h: float = 80


@dataclass
class Link:
    a: Node | Shape
    b: Node | Shape
    name: str = ""
    kind: str = ""  # "", message, association
    path: list = field(default_factory=list)


TASKS = {
    "service": "serviceTask",
    "user": "userTask",
    "manual": "manualTask",
    "script": "scriptTask",
    "send": "sendTask",
    "receive": "receiveTask",
    "business rule": "businessRuleTask",
    "businessrule": "businessRuleTask",
}
GATEWAYS = (
    ("parallel", "parallelGateway"),
    ("inclusive", "inclusiveGateway"),
    ("complex", "complexGateway"),
    ("event", "eventBasedGateway"),
)
TRIGGERS = {
    "message": "messageEventDefinition",
    "timer": "timerEventDefinition",
    "error": "errorEventDefinition",
    "escalation": "escalationEventDefinition",
    "cancel": "cancelEventDefinition",
    "compensation": "compensateEventDefinition",
    "conditional": "conditionalEventDefinition",
    "signal": "signalEventDefinition",
    "terminate": "terminateEventDefinition",
    "link": "linkEventDefinition",
}
SKIP = re.compile(
    r"\b(title|border|background|backgrounds|legend|separator|phase|phase list|swimlane list|section header|scale|theme\w*|"
    r"solid|clock|reverse|sled|external data|page number|currency|company|classic|hyperlink|guide)\b|^itptheme|^bpmn (legend|title)"
)
POOL = re.compile(r"\bcff container\b|\bpool\b|\bparticipant\b|functional band container")
LANE = re.compile(r"\b(swim ?lane|lane|functional band|band)\b|swimlane")
NOTE = re.compile(r"annotation|callout|comment|\bnote\b|\btext\b|textblock")
DATA = re.compile(r"\b(data|document|multi-?document|database|data ?store|data ?object|stored data|paper tape|card|file|message)\b")
REF = re.compile(r"(on|off)-?page (reference|connector)|\bcircle connector\b")
SUB = re.compile(r"sub-?process|predefined process")
START_END = re.compile(r"start ?/ ?end|terminator|start or end|terminatorblock")
MESSAGE_LINE = re.compile(r"message flow")
LINK_LINE = re.compile(r"association")


def _data(s: Shape) -> dict[str, str]:
    return {re.sub(r"[^a-z]", "", k): v.strip() for k, v in s.rows("Property").items() if v and v.strip()}


def _outline(s: Shape) -> str:
    """ "diamond", "ellipse" or "" from the geometry, for shapes without a telling name."""
    for source in (s.el, s.base):
        if source is None:
            continue
        for g in source.findall(f"{_V}Section"):
            if g.get("N") != "Geometry":
                continue
            rows = g.findall(f"{_V}Row")
            if any(r.get("T") in ("Ellipse", "RelEllipse") for r in rows):
                return "ellipse"
            points = []
            for r in rows:
                if r.get("T") not in ("MoveTo", "LineTo", "RelMoveTo", "RelLineTo"):
                    points = []
                    break
                c = {k.get("N"): k.get("V") for k in r.findall(f"{_V}Cell")}
                try:
                    x, y = float(c.get("X", "nan")), float(c.get("Y", "nan"))
                except ValueError:
                    x = y = math.nan
                rel = r.get("T").startswith("Rel")
                points.append((x if rel else x / (abs(s.num("Width")) or 1), y if rel else y / (abs(s.num("Height")) or 1)))
            corners = {(round(x * 2), round(y * 2)) for x, y in points if math.isfinite(x) and math.isfinite(y)}
            if corners == {(0, 1), (1, 0), (2, 1), (1, 2)}:
                return "diamond"
    return ""


def _pool(n: Node | Shape) -> Shape | None:
    """The pool a step stands in; a pool itself when a line goes to the pool."""
    if isinstance(n, Shape):
        return n
    return getattr(n.lane, "pool", None) or n.pool


class _Converter:
    def __init__(self, page: Page, title: str):
        self.page, self.title = page, title
        self.notes: list[str] = []
        self.nodes: list[Node] = []
        self.lanes: list[Shape] = []
        self.pools: list[Shape] = []
        self.links: list[Link] = []
        self.owner: dict[str, Node | Shape] = {}  # any shape id → the node or pool it belongs to
        self.turned = False

    # ------------------------------------------------------------ sorting the shapes
    def build(self) -> dict:
        lines: list[Shape] = []
        for s in self.page.shapes:
            self._sort(s, lines)
        self._containers()
        loose = self._connect(lines)
        self._roles()
        self._places()
        texts = self._leftovers()
        if len(self.nodes) > MAX_STEPS or len(self.links) > MAX_STEPS:
            raise VisioError("The page has too many shapes to import as one process. Save the process in a page of its own.")
        if not any(n.kind in ("task", "sub") for n in self.nodes):
            raise VisioError("No process steps were found on this page.")
        if loose:
            self.notes.append(f"{loose} line(s) do not reach a shape at both ends and were left out: draw them again in the model.")
        if texts:
            self.notes.append(
                "Text outside the flow was left out: " + "; ".join(f"“{t[:60]}”" for t in texts[:5]) + ("; …" if len(texts) > 5 else ".")
            )
        busy = {id(_pool(n)) for n in self.nodes if n.kind == "task"}
        if len(busy) > 1:
            self.notes.append(
                f"The page has {len(busy)} pools with steps, so {len(busy)} processes: keep one process per model where you can, "
                "and show the others as a pool without steps."
            )
        xml = self._layout_and_write()
        return {
            "bpmn_xml": xml,
            "tasks": len(bpmn.parse(xml).tasks),
            "lanes": len(self.lanes),
            "flows": sum(1 for x in self.links if not x.kind),
            "notes": self.notes,
        }

    def _sort(self, s: Shape, lines: list[Shape]) -> None:
        data, users = _data(s), s.rows("User")
        cats = {c.strip().lower() for c in users.get("msvshapecategories", "").split(";")}
        name = s.master
        words = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name.rsplit("com.lucidchart.", 1)[-1])
        if s.is_line and "swimlane" not in cats and not LANE.search(words):
            if not SKIP.search(words):
                lines.append(s)
            return
        if "phase" in cats or "cff list" in cats:
            return
        if "cff container" in cats or (POOL.search(words) and "lane" not in words):
            self.pools.append(s)
            self.owner.update({c.id: s for c in s.all()})
            return
        if "swimlane" in cats or LANE.search(words) or re.fullmatch(r"pool ?/ ?lane", words):
            self.lanes.append(s)
            self.owner.update({c.id: s for c in s.all()})
            for c in s.children:  # some tools keep the steps inside the group of their lane
                if c.master and c.el.get("Master"):
                    self._sort(c, lines)
            return
        if SKIP.search(words):
            return
        node = self._node(s, words, data)
        if node is None:
            if s.children:  # a plain group: what it is made of counts
                own = s.text
                for c in s.children:
                    self._sort(c, lines)
                if own:
                    self.nodes.append(Node(s, "text", name=own))
            elif s.text:
                self.nodes.append(Node(s, "text", name=s.text))
                self.owner[s.id] = self.nodes[-1]
            else:
                self.nodes.append(Node(s, "blank"))
                self.owner[s.id] = self.nodes[-1]
            return
        self.nodes.append(node)
        self.owner.update({c.id: node for c in s.all()})

    def _node(self, s: Shape, words: str, data: dict) -> Node | None:
        text = s.deep_text()
        doc = next(
            (data[k] for k in ("bpmndocumentation", "documentation", "description", "comment", "comments", "notes") if data.get(k)), ""
        )
        node = Node(s, "", name=text, doc=doc if doc != text else "")
        activity = data.get("bpmnactivitytype", "").lower()
        event = data.get("bpmneventtype", "").lower()
        gate = " ".join(data.get(k, "") for k in ("bpmngatewaytype", "bpmnexclusivetype")).lower()
        trigger = " ".join(data.get(k, "") for k in ("bpmntriggerorresult", "bpmntrigger", "bpmnresult")).strip().lower()
        trigger = "" if trigger == "none" else trigger
        parts = " ".join(" ".join(c.rows("Property").values()) + " " + (c.el.get("NameU") or "") for c in s.all() if c is not s).lower()

        if gate.strip() or re.search(r"gateway|decision|diamond", words):
            node.kind, node.tag = "gateway", "exclusiveGateway"
            said = gate if gate.strip() else words + " " + (text.lower() if "gateway" in text.lower() else "")
            for word, tag in GATEWAYS:
                if re.search(rf"\b{word}\b", said) and not (word == "event" and "exclusive" in said and "event" not in gate):
                    node.tag = tag
                    break
            return node
        if event or re.search(r"\bevent\b", words) or words in ("start", "end", "intermediate") or START_END.search(words):
            node.kind = "event"
            said = event or words
            if not START_END.search(words):
                node.tag = "startEvent" if "start" in said else "endEvent" if "end" in said else "intermediate"
            for word, tag in TRIGGERS.items():
                if re.search(rf"\b{word}", trigger or f"{words} {text.lower() if 'event' in text.lower() else ''}"):
                    node.trigger = tag
                    break
            node.throwing = "throw" in f"{words} {data.get('bpmneventdirection', '')}".lower()
            return node
        if REF.search(words):
            node.kind = "ref"
            return node
        if "call activity" in words:
            expanded = "expanded" in words and "collapsed" not in words  # its steps are on the page: show them
            node.kind, node.tag = ("sub", "subProcess") if expanded else ("task", "callActivity")
            return node
        if SUB.search(words) or "sub" in activity:
            expanded = ("expanded" in words or data.get("bpmniscollapsed", "").lower() in ("0", "false")) and "collapsed" not in words
            node.kind, node.tag = ("sub", "subProcess") if expanded else ("task", "subProcess")
            return node
        if activity or re.search(r"\btask\b|\bactivity\b", words):
            node.kind, node.tag = "task", "task"
            said = data.get("bpmntasktype", "").lower() or words
            drawn = re.search(r"task_(\w+?)\.", parts)
            for word, tag in TASKS.items():
                if re.search(rf"\b{word}\b", said) or (drawn and drawn[1].replace("_", " ").startswith(word)):
                    node.tag = tag
                    break
            return node
        if NOTE.search(words):
            if not text:
                return None
            node.kind = "note" if re.search(r"annotation|callout|comment|\bnote\b", words) else "text"
            return node
        if re.search(r"manual (operation|input)", words):
            node.kind, node.tag = "task", "manualTask" if "operation" in words else "userTask"
            return node
        if DATA.search(words) and "process" not in words:
            node.kind = "data"
            node.tag = "dataStoreReference" if re.search(r"database|store|stored", words) else "dataObjectReference"
            return node
        if re.search(r"process|step|operation|preparation|delay|\bbox\b|rectangle|square|\bblock\b", words):
            node.kind, node.tag = "task", "task"
            return node if text else None
        outline = _outline(s)
        if outline and text and not s.children:
            node.kind, node.tag = ("gateway", "exclusiveGateway") if outline == "diamond" else ("event", "")
            node.shape = s
            node.trigger = ""
            return node if outline == "diamond" else None
        return None

    # ------------------------------------------------------------ swimlanes and pools
    def _containers(self) -> None:
        def around(a: Shape, b: Shape) -> bool:
            return a is not b and a.x0 - 0.05 <= b.cx <= a.x1 + 0.05 and a.y0 - 0.05 <= b.cy <= a.y1 + 0.05 and a.w * a.h > b.w * b.h

        # "Pool / Lane" of the BPMN template: around others it is the pool, otherwise a lane
        for s in list(self.lanes):
            if any(around(s, o) for o in self.lanes) and not any(around(p, s) for p in self.pools):
                self.lanes.remove(s)
                self.pools.append(s)
        side = sum(1 for a in self.lanes for b in self.lanes if a is not b and abs(a.cy - b.cy) < min(a.h, b.h) / 2)
        below = sum(1 for a in self.lanes for b in self.lanes if a is not b and abs(a.cx - b.cx) < min(a.w, b.w) / 2)
        self.turned = side > below or (len(self.lanes) == 1 and self.lanes[0].h > self.lanes[0].w * 1.3)

        def smallest(boxes: list[Shape], s: Shape) -> Shape | None:
            inside = [b for b in boxes if b.x0 - 0.02 <= s.cx <= b.x1 + 0.02 and b.y0 - 0.02 <= s.cy <= b.y1 + 0.02]
            return min(inside, key=lambda b: b.w * b.h, default=None)

        subs = [n for n in self.nodes if n.kind == "sub"]
        for n in self.nodes:
            n.lane, n.pool = smallest(self.lanes, n.shape), smallest(self.pools, n.shape)
            wide = [m for m in subs if m is not n and around(m.shape, n.shape)]
            n.inside = min(wide, key=lambda m: m.shape.w * m.shape.h, default=None)
        full = {id(n.inside) for n in self.nodes if n.inside is not None}
        for n in subs:
            if id(n) not in full:
                n.kind = "task"  # nothing in it: one step
        for n in self.nodes:
            while n.inside is not None and n.inside.kind != "sub":
                n.inside = n.inside.inside
        for s in self.lanes:
            s.pool = smallest([p for p in self.pools if around(p, s)], s)

    # ------------------------------------------------------------ connectors
    def _connect(self, lines: list[Shape]) -> int:
        loose = 0
        for s in lines:
            glue = self.page.glue.get(s.id, {})
            path = self._path(s)
            ends = []
            for key, point in (("BeginX", path[0]), ("EndX", path[-1])):
                hit = self.owner.get(glue.get(key, ""))
                if hit is None or hit in self.lanes or (isinstance(hit, Node) and hit.kind in ("text", "blank", "sub") and key not in glue):
                    hit = self._near(point) or (hit if hit not in self.lanes else None)
                ends.append(hit)
            a, b = ends
            if a is None or b is None or a is b:
                if a is not None or b is not None or glue or self._arrow(s) != "none":
                    loose += 1
                continue
            name = s.deep_text()
            if self._arrow(s) == "back":
                a, b, path = b, a, path[::-1]
            kind = "message" if MESSAGE_LINE.search(s.master) else "association" if LINK_LINE.search(s.master) else ""
            self.links.append(Link(a, b, name, kind, path))
        return loose

    @staticmethod
    def _arrow(s: Shape) -> str:
        begin, end = s.cell("BeginArrow") or "0", s.cell("EndArrow") or "0"
        return "back" if begin != "0" and end == "0" else "none" if begin == end == "0" else "on"

    def _path(self, s: Shape) -> list[tuple[float, float]]:
        ends = [(s.num("BeginX"), -s.num("BeginY")), (s.num("EndX"), -s.num("EndY"))]
        if s.parent is not None:
            ends = [(p[0], -p[1]) for p in (_apply(s.parent.matrix, x, -y) for x, y in ends)]
        points = []
        for g in s.el.findall(f"{_V}Section"):
            if g.get("N") != "Geometry" or points:
                continue
            for r in g.findall(f"{_V}Row"):
                c = {k.get("N"): k.get("V") for k in r.findall(f"{_V}Cell")}
                if r.get("T") not in ("MoveTo", "LineTo", "ArcTo", "EllipticalArcTo"):
                    continue
                try:
                    x, y = _apply(s.matrix, float(c["X"]), float(c["Y"]))
                except KeyError, ValueError, TypeError:
                    points = []
                    break
                points.append((x, -y))
        near = points and all(math.dist(p, q) < 0.3 for p, q in ((points[0], ends[0]), (points[-1], ends[1])))
        return points if near and len(points) > 1 else ends

    def _near(self, p: tuple[float, float]):
        best, best_d = None, 0.16
        for n in self.nodes:
            if n.kind == "sub":
                continue
            s = n.shape
            d = math.hypot(max(s.x0 - p[0], 0, p[0] - s.x1), max(s.y0 - p[1], 0, p[1] - s.y1))
            if d < best_d - 1e-6 or (d < 0.16 and best is not None and abs(d - best_d) < 1e-6 and s.w * s.h < best.shape.w * best.shape.h):
                best, best_d = n, d
        return best

    # ------------------------------------------------------------ roles in the flow
    def _io(self, n: Node) -> tuple[list[Link], list[Link]]:
        flows = [x for x in self.links if not x.kind]
        return [x for x in flows if x.b is n], [x for x in flows if x.a is n]

    def _roles(self) -> None:
        # a step in the flow is a step, whatever it is drawn with
        drawn_as_data = 0
        for n in self.nodes:
            into, out = self._io(n)
            if n.kind in ("text", "blank") and (into or out):
                shape = _outline(n.shape)
                if shape == "diamond":
                    n.kind, n.tag = "gateway", "exclusiveGateway"
                elif shape == "ellipse":
                    n.kind = "event"
                elif n.name:
                    n.kind, n.tag = "task", "task"
            elif n.kind == "data" and into and out and n.name:
                steps = [x for x in (*into, *out) if isinstance(x.a, Node) and isinstance(x.b, Node)]
                if len(steps) >= 2:
                    n.kind, n.tag = "task", "task"
                    drawn_as_data += 1
        if drawn_as_data:
            self.notes.append(
                f"{drawn_as_data} document or data shape(s) stand in the flow itself and became activities: check their names."
            )
        self._captions()
        self._references()
        for n in self.nodes:
            if n.kind != "event":
                continue
            into, out = self._io(n)
            if n.tag == "intermediate" or (n.tag == "startEvent" and into) or (n.tag == "endEvent" and out):
                n.attached = self._border(n) if not into else None
                n.tag = "boundaryEvent" if n.attached else "intermediateThrowEvent" if n.throwing else "intermediateCatchEvent"
                if n.tag == "intermediateCatchEvent" and not n.trigger:
                    n.tag = "intermediateThrowEvent"  # the only one BPMN allows without a trigger
            elif not n.tag:
                said = n.name.lower()
                if into and out:  # a rounded box in the middle of the flow is a step
                    n.kind, n.tag = "task", "task"
                elif into or (not out and re.search(r"\b(end|stop|finish)", said)):
                    n.tag = "endEvent"
                else:
                    n.tag = "startEvent"
        self._kinds()
        self._triggers()
        if not any(n.tag == "startEvent" for n in self.nodes):
            self.notes.append("The page has no start event: add one before the first activity.")
        if not any(n.tag == "endEvent" for n in self.nodes):
            self.notes.append("The page has no end event: add one after the last activity.")
        if not self.lanes:
            self.notes.append("The page has no swimlanes: choose the role of each activity after the import.")

    def _captions(self) -> None:
        """A text standing next to a start, end or document without a name is its name."""
        for n in self.nodes:
            if n.name or n.kind not in ("event", "ref", "data"):
                continue
            s, best, best_d = n.shape, None, 0.45
            for m in self.nodes:
                if m.kind != "text" or not m.name or len(m.name) > 60 or self._io(m) != ([], []):
                    continue
                t = m.shape
                d = math.hypot(max(t.x0 - s.cx, 0, s.cx - t.x1), max(t.y0 - s.cy, 0, s.cy - t.y1))
                if d < best_d:
                    best, best_d = m, d
            if best is not None:
                n.name = best.name
                self.nodes = [m for m in self.nodes if m is not best]

    def _triggers(self) -> None:
        """Messages, deadlines and event-based gateways the drawing shows without naming them."""
        for x in self.links:
            if x.kind != "message":
                continue
            for n, catches in ((x.a, False), (x.b, True)):
                if isinstance(n, Node) and n.kind == "event" and not n.trigger:
                    if n.tag == "intermediateThrowEvent":
                        n.tag = "intermediateCatchEvent" if catches else n.tag
                    elif n.tag != ("startEvent" if catches else "endEvent"):
                        continue
                    n.trigger = "messageEventDefinition"
        plain = [n for n in self.nodes if n.tag == "intermediateThrowEvent" and not n.trigger]
        for n in plain:
            if re.search(r"\b\d+ ?(min|hour|day|week|month|hr)|\bdeadline\b|\btime ?out\b", n.name.lower()):
                n.tag, n.trigger = "intermediateCatchEvent", "timerEventDefinition"
        for n in self.nodes:
            after = [x.b for x in self._io(n)[1]] if n.tag == "exclusiveGateway" else []
            if len(after) > 1 and all(isinstance(m, Node) and m.tag == "intermediateCatchEvent" and m.trigger for m in after):
                n.tag = "eventBasedGateway"
        unknown = sum(1 for n in self.nodes if n.kind == "event" and n.tag.startswith("intermediate") and not n.trigger)
        unknown += sum(1 for n in self.nodes if n.tag == "boundaryEvent" and not n.trigger)
        if unknown:
            self.notes.append(f"{unknown} intermediate event(s) do not say what they wait for or send: choose the type in the model.")

    def _references(self) -> None:
        """On-page references with the same text are one point of the flow; the others start or end it."""
        refs = [n for n in self.nodes if n.kind == "ref"]
        for n in refs:
            into, out = self._io(n)
            if not into:
                continue
            twin = next((m for m in refs if m is not n and m.name and m.name == n.name and self._io(m)[1] and not self._io(m)[0]), None)
            if twin is not None and not out:
                for x in into:
                    for y in self._io(twin)[1]:
                        self.links.append(Link(x.a, y.b, x.name or y.name))
                self.links = [x for x in self.links if x.b is not n and x.a is not twin]
                self.nodes = [m for m in self.nodes if m is not n and m is not twin]
        for n in self.nodes:
            if n.kind == "ref":
                into, out = self._io(n)
                if into and out:
                    n.kind, n.tag = "gateway", "exclusiveGateway"
                elif into or out:
                    n.kind, n.tag = "event", "endEvent" if into else "startEvent"

    def _border(self, n: Node) -> Node | None:
        """The activity on whose border an event sits."""
        s = n.shape
        for m in self.nodes:
            t = m.shape
            if m.kind not in ("task", "sub"):
                continue
            gap = max(t.x0 - s.cx, s.cx - t.x1, t.y0 - s.cy, s.cy - t.y1)
            if abs(gap) < max(s.w, s.h) / 2 + 0.02:
                return m
        return None

    def _kinds(self) -> None:
        """Sequence flow, message flow or association, from what a line joins."""
        kept, odd = [], 0
        for x in self.links:
            a, b = x.a, x.b
            soft = [n for n in (a, b) if isinstance(n, Node) and n.kind in ("data", "note", "text", "blank")]
            if soft:
                other = b if soft[0] is a else a
                if len(soft) == 2 or not isinstance(other, Node) or any(n.kind == "blank" for n in soft):
                    odd += 1
                    continue
                for n in soft:
                    if n.kind == "text":
                        n.kind = "note"
                x.kind = "association"
                if other.kind != "task" and soft[0].kind == "data":
                    x.kind = "plain"
            elif isinstance(a, Shape) or isinstance(b, Shape) or _pool(a) is not _pool(b):
                if _pool(a) is _pool(b):
                    odd += 1
                    continue
                x.kind = "message"
            elif x.kind == "message" or a.inside is not b.inside:
                if a.inside is not b.inside:
                    # BPMN: a flow may not cross the border of a sub-process; it belongs to the sub-process itself
                    while a.inside is not None and a.inside is not b.inside and a.inside is not b:
                        a = a.inside
                    while b.inside is not None and b.inside is not a.inside and b.inside is not a:
                        b = b.inside
                    if a is b or a.inside is not b.inside or any(y.a is a and y.b is b for y in kept):
                        odd += 1
                        continue
                    x.a, x.b, x.path = a, b, []
                x.kind = ""
            elif x.kind == "association":
                odd += 1
                continue
            if not x.kind and (b.tag in ("startEvent", "boundaryEvent") or a.tag == "endEvent"):
                odd += 1
                continue
            kept.append(x)
        self.links = kept
        if odd:
            self.notes.append(f"{odd} connection(s) have no meaning in BPMN and were left out: check the flow.")

    def _leftovers(self) -> list[str]:
        tied = {id(n) for x in self.links for n in (x.a, x.b)}
        left = [n for n in self.nodes if n.kind in ("text", "ref") and id(n) not in tied]
        alone = [n for n in self.nodes if n.kind == "data" and id(n) not in tied]
        self.nodes = [n for n in self.nodes if n.kind not in ("text", "blank", "ref")]
        for n in alone:
            if not n.name:
                self.nodes.remove(n)
        return [n.name for n in left if n.name]

    def _places(self) -> None:
        """A step outside every lane goes to the nearest one; say so."""
        moved = 0
        for n in self.nodes:
            if self.lanes and n.lane is None and n.kind in ("task", "gateway", "event", "sub") and n.pool is None:
                s = n.shape
                n.lane = min(
                    self.lanes,
                    key=lambda t: math.hypot(max(t.x0 - s.cx, 0, s.cx - t.x1), max(t.y0 - s.cy, 0, s.cy - t.y1)),
                )
                moved += n.kind == "task"
        if moved:
            self.notes.append(f"{moved} step(s) stand outside the swimlanes and were given to the nearest one: check their roles.")

    # ------------------------------------------------------------ the BPMN drawing
    def _layout_and_write(self) -> str:
        turn = (lambda x, y: (y, x)) if self.turned else (lambda x, y: (x, y))
        for i, n in enumerate(self.nodes, start=1):
            n.id = f"{_PREFIX.get(n.kind, 'Node')}_V{re.sub(r'[^0-9A-Za-z]', '', n.shape.id) or i}"
        steps = [n for n in self.nodes if n.kind != "sub"]
        big = [n for n in steps if n.kind == "task"]
        size = {id(n): turn(n.shape.w, n.shape.h) for n in self.nodes}
        # one inch of the drawing in pixels: a usual step becomes a usual BPMN box
        unit = 110 / max(0.2, statistics.median(turn(n.shape.w, n.shape.h)[0] for n in big)) if big else 110
        for n in steps:
            w, h = size[id(n)]
            if n.kind == "task":
                lines = _lines(n.name, 100)
                n.w, n.h = 100 if lines <= 4 else 140, 80 if _lines(n.name, 100 if lines <= 4 else 140) <= 4 else 100
            elif n.kind == "gateway":
                n.w = n.h = 50
            elif n.kind == "event":
                n.w = n.h = 36
            elif n.kind == "data":
                n.w, n.h = (50, 50) if n.tag == "dataStoreReference" else (36, 50)
            else:
                n.w = min(220, max(100, w * unit))
                n.h = 16 * _lines(n.name, n.w - 10) + 14
        spots = {id(n): turn(n.shape.cx, n.shape.cy) for n in self.nodes}
        sx = sy = min(160.0, max(60.0, unit))
        free = [n for n in steps if n.attached is None]
        for i, a in enumerate(free):
            for b in free[i + 1 :]:
                dx, dy = abs(spots[id(a)][0] - spots[id(b)][0]), abs(spots[id(a)][1] - spots[id(b)][1])
                ga = 24 if a.kind == "task" and b.kind == "task" else 12
                need_x, need_y = (a.w + b.w) / 2 + 30 + ga / 2, (a.h + b.h) / 2 + 26
                row = dy < (size[id(a)][1] + size[id(b)][1]) / 2
                column = dx < (size[id(a)][0] + size[id(b)][0]) / 2
                if row and dx > 0.05 and not (column and dy > dx):
                    sx = max(sx, min(420.0, need_x / dx))
                elif column and dy > 0.05:
                    sy = max(sy, min(420.0, need_y / dy))
        rows = {id(s): turn(s.y0, s.y1) and ((s.x0, s.x1) if self.turned else (s.y0, s.y1)) for s in (*self.lanes, *self.pools)}
        for n in free:
            if n.lane is not None:
                top, bottom = rows[id(n.lane)]
                for d in (spots[id(n)][1] - top, bottom - spots[id(n)][1]):
                    if d > 0.05:
                        sy = max(sy, min(420.0, (n.h / 2 + 14) / d))
        x_min = min(p[0] - size[k][0] / 2 for k, p in spots.items())
        y_min = min([p[1] - size[k][1] / 2 for k, p in spots.items()] + [r[0] for r in rows.values()])
        left, top = 160.0, 60.0
        content = left + 30 + (30 if self.pools else 0) + 40
        fx = lambda x: content + (x - x_min) * sx  # noqa: E731
        fy = lambda y: top + (y - y_min) * sy  # noqa: E731
        for n in self.nodes:
            n.x, n.y = fx(spots[id(n)][0]), fy(spots[id(n)][1])
            if n.kind == "sub":
                n.w, n.h = size[id(n)][0] * sx, size[id(n)][1] * sy
        self._tidy(free)
        for n in sorted((m for m in self.nodes if m.kind == "sub"), key=lambda m: m.w * m.h):
            inner = [m for m in self.nodes if m.inside is n]
            x0 = min([n.x - n.w / 2, *(m.x - m.w / 2 - 20 for m in inner)])
            x1 = max([n.x + n.w / 2, *(m.x + m.w / 2 + 20 for m in inner)])
            y0 = min([n.y - n.h / 2, *(m.y - m.h / 2 - 34 for m in inner)])
            y1 = max([n.y + n.h / 2, *(m.y + m.h / 2 + 30 for m in inner)])
            n.x, n.y, n.w, n.h = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
        self._borders(turn)
        right = max(n.x + n.w / 2 for n in self.nodes) + 60
        to = lambda p: (fx(turn(*p)[0]), fy(turn(*p)[1]))  # noqa: E731
        return _Writer(self, {k: (fy(r[0]), fy(r[1])) for k, r in rows.items()}, left, right, to).xml()

    def _borders(self, turn) -> None:
        for n in self.nodes:
            if n.attached is not None:  # on the border of the box as it is now
                a, s, t = n.attached, n.shape, n.attached.shape
                rx, ry = turn((s.cx - t.cx) / (t.w or 1), (s.cy - t.cy) / (t.h or 1))
                rx, ry = max(-0.5, min(0.5, rx)), max(-0.5, min(0.5, ry))
                if abs(rx) > abs(ry):
                    rx = math.copysign(0.5, rx)
                else:
                    ry = math.copysign(0.5, ry)
                n.x, n.y = a.x + rx * a.w, a.y + ry * a.h

    def _tidy(self, nodes: list[Node]) -> None:
        """Steps drawn by hand almost on one line are put on one line, so that the arrows run straight."""
        flow = sorted((n for n in nodes if n.kind in ("task", "gateway", "event")), key=lambda n: n.y)
        row: list[Node] = []
        for n in [*flow, None]:
            if row and (n is None or n.y - row[0].y > 9 or n.lane is not row[0].lane):
                mid = statistics.median(m.y for m in row)
                for m in row:
                    m.y = mid
                row = []
            if n is not None:
                row.append(n)


_PREFIX = {"task": "Activity", "gateway": "Gateway", "event": "Event", "data": "Data", "note": "Note", "sub": "SubProcess"}


def _lines(text: str, width: float) -> int:
    room, lines, used = max(6, width / 6.2), 1, 0
    for word in text.split() or [""]:
        if used and used + len(word) > room:
            lines, used = lines + 1, 0
        used += len(word) + 1
    return lines


# ================================================================== writing BPMN
class _Writer:
    def __init__(self, c: _Converter, rows: dict, left: float, right: float, to):
        self.c, self.rows, self.left, self.right, self.to = c, rows, left, right, to
        ET.register_namespace("bpmn", bpmn.BPMN_NS)
        ET.register_namespace("bpmndi", bpmn.BPMNDI_NS)
        ET.register_namespace("dc", bpmn.DC_NS)
        ET.register_namespace("di", DI_NS)
        self.root = ET.Element(
            f"{_B}definitions",
            {
                "id": "Definitions_visio",
                "targetNamespace": "http://al-ayuni.com/process-hub",
                "exporter": "Business Process Hub (Visio import)",
            },
        )
        self.shapes: list = []
        self.edges: list = []

    def xml(self) -> str:
        c = self.c
        pools = self._pools()
        plane_of = "Process_1"
        if pools:
            plane_of = "Collaboration_1"
            self.collab = ET.SubElement(self.root, f"{_B}collaboration", {"id": plane_of})
        processes: dict = {}
        self.home: dict[int, object] = {}
        # lines that can stay as drawn come first; the others find their way around them
        self.ways: dict[int, list] = {}
        for x in c.links:
            if way := self._drawn(x):
                self.ways[id(x)] = way
        for x in c.links:
            if id(x) not in self.ways:
                self.ways[id(x)] = self._route(x)
        for i, pool in enumerate(pools or [{"name": "", "nodes": c.nodes, "lanes": [], "box": None}], start=1):
            has = bool(pool["nodes"])
            if pools:
                attrs = {"id": f"Pool_{i}", "name": pool["name"]}
                if has:
                    attrs["processRef"] = f"Process_{i}"
                pool["el"] = ET.SubElement(self.collab, f"{_B}participant", attrs)
                x0, y0, x1, y1 = pool["box"]
                self._shape(attrs["id"], x0, y0, x1 - x0, y1 - y0, isHorizontal="true")
            if has:
                processes[i] = self._process(i, pool)
        named = {id(p["shape"]): f"Pool_{i}" for i, p in enumerate(pools, start=1) if p.get("shape") is not None}
        self._links(named)
        for p in processes.values():
            self.root.append(p)
        diagram = ET.SubElement(self.root, f"{_BD}BPMNDiagram", {"id": "Diagram_1"})
        plane = ET.SubElement(diagram, f"{_BD}BPMNPlane", {"id": "Plane_1", "bpmnElement": plane_of})
        plane.extend([*self.shapes, *self.edges])
        ET.indent(self.root)
        return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(self.root, encoding="unicode")

    def _pools(self) -> list[dict]:
        """Every pool with its lanes and steps; lanes without a pool get one named after the page."""
        c, found = self.c, []
        lane_pool = lambda s: getattr(s, "pool", None)  # noqa: E731
        homes = {id(n): (lane_pool(n.lane) if n.lane is not None and lane_pool(n.lane) is not None else n.pool) for n in c.nodes}
        for p in c.pools:
            lanes = [s for s in c.lanes if lane_pool(s) is p]
            nodes = [n for n in c.nodes if homes[id(n)] is p]
            y0, y1 = self.rows[id(p)]
            ys = [v for s in lanes for v in self.rows[id(s)]]
            if ys:  # the title bar of the pool is drawn at its side in BPMN
                y0, y1 = min(ys), max(ys)
            name = p.deep_text() or c.title
            found.append({"name": name, "shape": p, "lanes": lanes, "nodes": nodes, "box": (self.left, y0, self.right, y1)})
        rest = [s for s in c.lanes if lane_pool(s) is None]
        loose = [n for n in c.nodes if homes[id(n)] is None]
        flow = [n for n in loose if n.kind not in ("note", "data")]
        if rest or (found and flow):
            ys = [v for s in rest for v in self.rows[id(s)]]
            ys += [v for n in ([] if rest else flow) for v in (n.y - n.h / 2 - 30, n.y + n.h / 2 + 30)]
            found.append({"name": c.title, "shape": None, "lanes": rest, "nodes": loose, "box": (self.left, min(ys), self.right, max(ys))})
        elif found and loose:  # notes and documents beside the pools belong to the first one with steps
            (next((p for p in found if p["nodes"]), found[0]))["nodes"].extend(loose)
        found.sort(key=lambda p: p["box"][1])
        return found

    def _process(self, i: int, pool: dict):
        process = ET.Element(f"{_B}process", {"id": f"Process_{i}", "isExecutable": "false"})
        if pool["lanes"]:
            lane_set = ET.SubElement(process, f"{_B}laneSet", {"id": f"LaneSet_{i}"})
            lanes = sorted(pool["lanes"], key=lambda s: self.rows[id(s)][0])
            x0, py0, x1, py1 = pool["box"]
            edges = [py0, *((self.rows[id(a)][1] + self.rows[id(b)][0]) / 2 for a, b in zip(lanes, lanes[1:], strict=False)), py1]
            for k, s in enumerate(lanes):
                name = s.deep_text() or s.rows("User").get("visheadingtext", "") or f"Lane {k + 1}"
                if len(lanes) == 1 and pool["name"] and re.fullmatch(r"(swim)?lane ?\d*|function", name.strip(), re.IGNORECASE):
                    name = pool["name"]  # the only lane, never named: the pool says who it is
                lane = ET.SubElement(lane_set, f"{_B}lane", {"id": f"Lane_{i}_{k + 1}", "name": clean(name)})
                for n in pool["nodes"]:
                    if n.lane is s and n.inside is None and n.kind in ("task", "gateway", "event", "sub"):
                        ET.SubElement(lane, f"{_B}flowNodeRef").text = n.id
                self._shape(lane.get("id"), x0 + 30, edges[k], x1 - x0 - 30, edges[k + 1] - edges[k], isHorizontal="true")
        mine = {id(n) for n in pool["nodes"]}
        for n in sorted(pool["nodes"], key=lambda n: n.kind != "sub"):
            self.home[id(n)] = process
        made: dict[int, object] = {}
        for n in sorted(pool["nodes"], key=lambda n: -n.w * n.h if n.kind == "sub" else 1):
            box = made.get(id(n.inside)) if n.inside is not None and id(n.inside) in mine else None
            made[id(n)] = self._node(process if box is None else box, n)
        self.made = {**getattr(self, "made", {}), **made}
        return process

    def _node(self, container, n: Node):
        self.home[id(n)] = container
        if n.kind == "note":
            el = ET.SubElement(container, f"{_B}textAnnotation", {"id": n.id})
            ET.SubElement(el, f"{_B}text").text = n.name
        else:
            if n.tag == "dataObjectReference":
                ET.SubElement(container, f"{_B}dataObject", {"id": f"{n.id}_object"})
            el = ET.SubElement(container, f"{_B}{n.tag or 'task'}", {"id": n.id})
            if n.name:
                el.set("name", n.name)
            if n.tag == "dataObjectReference":
                el.set("dataObjectRef", f"{n.id}_object")
            if n.attached is not None:
                el.set("attachedToRef", n.attached.id)
                if "non-interrupting" in n.name.lower():
                    el.set("cancelActivity", "false")
            if n.doc:
                ET.SubElement(el, f"{_B}documentation").text = n.doc
            if n.kind == "event" and n.trigger:
                d = ET.SubElement(el, f"{_B}{n.trigger}", {"id": f"{n.id}_def"})
                if n.trigger == "conditionalEventDefinition":
                    ET.SubElement(d, f"{_B}condition")
        extra = {"isMarkerVisible": "true"} if n.tag == "exclusiveGateway" else {}
        if n.kind == "sub":
            extra["isExpanded"] = "true"
        elif n.tag == "subProcess":
            extra["isExpanded"] = "false"
        shape = self._shape(n.id, n.x - n.w / 2, n.y - n.h / 2, n.w, n.h, **extra)
        if n.name and n.kind in ("gateway", "event", "data"):
            self._label(shape, n)
        return el

    def _label(self, shape, n: Node) -> None:
        """The name of a gateway or event on a side without an arrow."""
        sides = set()
        for x in self.c.links:
            way = self.ways[id(x)]
            for end, p, q in ((x.a, way[0], way[1]), (x.b, way[-1], way[-2])):
                if end is n:
                    dx, dy = q[0] - p[0], q[1] - p[1]
                    sides.add(("r" if dx > 0 else "l") if abs(dx) > abs(dy) else ("b" if dy > 0 else "t"))
        w = 90
        h = 14 * _lines(n.name, w)
        y = n.y + n.h / 2 + 5 if "b" not in sides else n.y - n.h / 2 - h - 5
        x = n.x - w / 2
        if "b" in sides and "t" in sides:
            x, y = n.x + n.w / 2 + 2 if "r" not in sides else n.x + 14, n.y - n.h / 2 - h + 4
        if n.attached is not None:  # beside the event, outside the box it sits on
            x, y = n.x + 22, n.y + 4
        label = ET.SubElement(shape, f"{_BD}BPMNLabel")
        ET.SubElement(label, f"{_DC}Bounds", {"x": _n(x), "y": _n(y), "width": _n(w), "height": _n(h)})

    def _shape(self, ref: str, x: float, y: float, w: float, h: float, **extra):
        shape = ET.Element(f"{_BD}BPMNShape", {"id": f"{ref}_di", "bpmnElement": ref, **extra})
        ET.SubElement(shape, f"{_DC}Bounds", {"x": _n(x), "y": _n(y), "width": _n(w), "height": _n(h)})
        self.shapes.append(shape)
        return shape

    # ------------------------------------------------------------ connections
    def _links(self, pools: dict) -> None:
        for i, x in enumerate(self.c.links, start=1):
            a = pools.get(id(x.a)) if isinstance(x.a, Shape) else x.a.id
            b = pools.get(id(x.b)) if isinstance(x.b, Shape) else x.b.id
            if not a or not b:
                continue
            ref = f"Flow_{i}"
            attrs = {"id": ref, "sourceRef": a, "targetRef": b}
            if x.name and x.kind in ("", "message"):
                attrs["name"] = x.name
            if x.kind == "message":
                ET.SubElement(self.collab, f"{_B}messageFlow", attrs)
            elif x.kind == "association" and "data" in (x.a.kind, x.b.kind):
                out = x.b.kind == "data"
                step, item = (x.a, x.b) if out else (x.b, x.a)
                el = self.made[id(step)]
                assoc = ET.SubElement(el, f"{_B}{'dataOutputAssociation' if out else 'dataInputAssociation'}", {"id": ref})
                if out:
                    ET.SubElement(assoc, f"{_B}targetRef").text = item.id
                else:
                    ET.SubElement(assoc, f"{_B}sourceRef").text = item.id
                    prop = ET.Element(f"{_B}property", {"id": f"{ref}_in", "name": "__targetRef_placeholder"})
                    el.insert(list(el).index(assoc), prop)
                    ET.SubElement(assoc, f"{_B}targetRef").text = prop.get("id")
            elif x.kind in ("association", "plain"):
                ET.SubElement(self.home[id(x.a)], f"{_B}association", attrs)
            else:
                ET.SubElement(self.home[id(x.a)], f"{_B}sequenceFlow", attrs)
                src, tgt = self.made[id(x.a)], self.made[id(x.b)]
                for el, tag in ((src, "outgoing"), (tgt, "incoming")):
                    mark = ET.Element(f"{_B}{tag}")
                    mark.text = ref
                    at = sum(
                        1
                        for k in el
                        if k.tag in (f"{_B}documentation", f"{_B}incoming") or (tag == "outgoing" and k.tag == f"{_B}outgoing")
                    )
                    el.insert(at, mark)
            edge = ET.Element(f"{_BD}BPMNEdge", {"id": f"{ref}_di", "bpmnElement": ref})
            way = self.ways[id(x)]
            for px, py in way:
                ET.SubElement(edge, _WP, {"x": _n(px), "y": _n(py)})
            if attrs.get("name"):  # beside the start of the line, where a decision is read
                (px, py), (qx, qy) = way[0], way[1]
                w = min(90, 6.2 * len(x.name) + 8)
                h = 14 * _lines(x.name, w)
                if abs(qx - px) > abs(qy - py):
                    lx, ly = (px + 4 if qx > px else px - w - 4), py - h - 3
                else:
                    lx, ly = px + 5, (py + 5 if qy > py else py - h - 5)
                label = ET.SubElement(edge, f"{_BD}BPMNLabel")
                ET.SubElement(label, f"{_DC}Bounds", {"x": _n(lx), "y": _n(ly), "width": _n(w), "height": _n(h)})
            self.edges.append(edge)

    def _box(self, end) -> tuple[float, float, float, float]:
        if isinstance(end, Node):
            return end.x - end.w / 2, end.y - end.h / 2, end.x + end.w / 2, end.y + end.h / 2
        shape = next(p for p in self.c.pools if p is end)
        y0, y1 = self.rows[id(shape)]
        return self.left, y0, self.right, y1

    def _drawn(self, x: Link) -> list[tuple[float, float]]:
        """The line as it is in the drawing, when it is square and nothing stands in its way."""
        points = [self.to(p) for p in x.path] if len(x.path) > 1 else []
        if len(points) < 2 or not all(abs(p[0] - q[0]) < 6 or abs(p[1] - q[1]) < 6 for p, q in zip(points, points[1:], strict=False)):
            return []
        points = self._dock(points, self._box(x.a), self._box(x.b), x)
        return points if points and not self._hits(points, x) else []

    def _route(self, x: Link) -> list[tuple[float, float]]:
        a, b = self._box(x.a), self._box(x.b)
        ways = [self._simple(a, b, k) for k in range(4)] + self._around(a, b)
        return min(ways, key=lambda w: (self._hits(w, x) * 3 + self._shared(w), len(w)))

    def _shared(self, points: list) -> int:
        """How often a way would run on top of a line that is already there."""
        found = 0
        for way in self.ways.values():
            for p, q in zip(way, way[1:], strict=False):
                for u, v in zip(points, points[1:], strict=False):
                    for i in (0, 1):  # both level, or both upright, at the same height
                        k = 1 - i
                        if abs(p[i] - q[i]) < 1 and abs(u[i] - v[i]) < 1 and abs(p[i] - u[i]) < 5:
                            found += min(max(p[k], q[k]), max(u[k], v[k])) - max(min(p[k], q[k]), min(u[k], v[k])) > 8
        return found

    def _hits(self, points: list, x: Link) -> int:
        found = 0
        for n in self.c.nodes:
            if n is x.a or n is x.b or n.kind in ("sub", "note"):
                continue
            x0, y0, x1, y1 = self._box(n)
            for p, q in zip(points, points[1:], strict=False):
                found += min(p[0], q[0]) < x1 - 1 and max(p[0], q[0]) > x0 + 1 and min(p[1], q[1]) < y1 - 1 and max(p[1], q[1]) > y0 + 1
        return found

    def _around(self, a: tuple, b: tuple) -> list[list[tuple[float, float]]]:
        """Longer ways, for when something stands in all the short ones."""
        if a[2] - a[0] > 1000 or b[2] - b[0] > 1000:
            return []
        ax, ay, bx, by = (a[0] + a[2]) / 2, (a[1] + a[3]) / 2, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        boxes = [(self._box(n), n) for n in self.c.nodes if n.kind != "sub"]
        ways = []
        # under or over what stands in the row, then into the near side of the target
        x0, x1 = min(ax, bx), max(ax, bx)
        row = [(o, n) for o, n in boxes if o[0] < x1 and o[2] > x0 and o[1] < a[3] and o[3] > a[1]]
        low = max([a[3], *(o[3] + (0 if n.kind == "task" or not n.name else 32) for o, n in row)]) + 12
        high = min([a[1], *(o[1] for o, _n2 in row)]) - 12
        side, gap = (b[0], -20) if ax < bx else (b[2], 20)
        for y, start in ((low, a[3]), (high, a[1])):
            ways.append([(ax, start), (ax, y), (side + gap, y), (side + gap, by), (side, by)])
        # out at the side, then into the top, the bottom or the same side
        down = ay < by
        mid = (a[3] + b[1]) / 2 if down else (a[1] + b[3]) / 2
        for edge, out in ((a[2], 20), (a[0], -20)):
            ways.append([(edge, ay), (edge + out, ay), (edge + out, mid), (bx, mid), (bx, b[1] if down else b[3])])
        right, left = max(a[2], b[2]) + 24, min(a[0], b[0]) - 24
        ways.append([(a[2], ay), (right, ay), (right, by), (b[2], by)])
        ways.append([(a[0], ay), (left, ay), (left, by), (b[0], by)])
        return ways

    @staticmethod
    def _simple(a: tuple, b: tuple, way: int) -> list[tuple[float, float]]:
        ax, ay, bx, by = (a[0] + a[2]) / 2, (a[1] + a[3]) / 2, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        if a[2] - a[0] > 1000 or b[2] - b[0] > 1000:  # to or from a whole pool: straight up or down
            x = bx if a[2] - a[0] > 1000 else ax
            return [(x, a[3] if ay < by else a[1]), (x, b[1] if ay < by else b[3])]
        if way == 0:
            if abs(ay - by) < 6 and (a[2] < b[0] or b[2] < a[0]):
                return [(a[2], ay), (b[0], ay)] if ax < bx else [(a[0], ay), (b[2], ay)]
            if b[0] - a[2] > 16:
                mid = b[0] - max(12, min(22, (b[0] - a[2]) / 2))
                return [(a[2], ay), (mid, ay), (mid, by), (b[0], by)]
            down = ay < by
            if abs(ax - bx) < 6:
                return [(ax, a[3] if down else a[1]), (ax, b[1] if down else b[3])]
            mid = ((a[3] + b[1]) / 2) if down else ((a[1] + b[3]) / 2)
            return [(ax, a[3] if down else a[1]), (ax, mid), (bx, mid), (bx, b[1] if down else b[3])]
        if way == 1:
            down = ay < by
            return [(ax, a[3] if down else a[1]), (ax, by), (b[0] if ax < bx else b[2], by)]
        low = max(a[3], b[3]) + 18 if way == 2 else min(a[1], b[1]) - 18
        return [(ax, a[3] if way == 2 else a[1]), (ax, low), (bx, low), (bx, b[3] if way == 2 else b[1])]

    def _dock(self, points: list, a: tuple, b: tuple, x: Link) -> list[tuple[float, float]]:
        """The line as drawn, its ends moved to the border of the boxes as they are now."""
        # exact right angles
        flat = [abs(p[1] - q[1]) <= abs(p[0] - q[0]) for p, q in zip(points, points[1:], strict=False)]
        runs: list[list] = []
        for p, q, f in zip(points, points[1:], flat, strict=False):
            if math.dist(p, q) < 1:
                continue
            level = (p[1] + q[1]) / 2 if f else (p[0] + q[0]) / 2
            if runs and runs[-1][0] == f:
                continue
            runs.append([f, level])
        if not runs:
            return []
        for run, box, end in ((runs[0], a, x.a), (runs[-1], b, x.b)):
            lo, hi, mid = (box[1], box[3], (box[1] + box[3]) / 2) if run[0] else (box[0], box[2], (box[0] + box[2]) / 2)
            exact = isinstance(end, Node) and end.kind in ("gateway", "event")
            run[1] = mid if exact or abs(run[1] - mid) < 12 else min(hi - 10, max(lo + 10, run[1]))
        if len(runs) == 1:
            f, level = runs[0]
            for box, end in ((a, x.a), (b, x.b)):
                if isinstance(end, Node) and end.kind in ("gateway", "event"):
                    level = (box[1] + box[3]) / 2 if f else (box[0] + box[2]) / 2
            inside = all((box[1] + 2 < level < box[3] - 2) if f else (box[0] + 2 < level < box[2] - 2) for box in (a, b))
            if not inside:
                return []
            forward = (a[0] + a[2] < b[0] + b[2]) if f else (a[1] + a[3] < b[1] + b[3])
            if f:
                return [(a[2] if forward else a[0], level), (b[0] if forward else b[2], level)]
            return [(level, a[3] if forward else a[1]), (level, b[1] if forward else b[3])]
        corners = []
        for one, two in zip(runs, runs[1:], strict=False):
            corners.append((two[1], one[1]) if one[0] else (one[1], two[1]))

        def border(run, box, towards):
            if run[0]:
                return (box[2] if towards[0] > (box[0] + box[2]) / 2 else box[0], run[1])
            return (run[1], box[3] if towards[1] > (box[1] + box[3]) / 2 else box[1])

        first, last = border(runs[0], a, corners[0]), border(runs[-1], b, corners[-1])
        for box, c in ((a, corners[0]), (b, corners[-1])):  # a bend inside a box that has grown
            if box[0] - 4 < c[0] < box[2] + 4 and box[1] - 4 < c[1] < box[3] + 4:
                return []
        return [first, *corners, last]


def _n(v: float) -> str:
    return f"{round(v, 1):g}"


# ================================================================== entry point
def convert(data: bytes, title: str = "") -> list[dict]:
    """[{"name": page, "bpmn_xml", "tasks", "lanes", "flows", "notes"} or {"name", "error"}] for every page of a drawing."""
    pages = _File(data).load()
    out = []
    for page in pages:
        many = len(pages) > 1 and not re.fullmatch(r"(page|seite|صفحة)[- ]?\d*", page.name, re.IGNORECASE)
        try:
            out.append({"name": page.name, **_Converter(page, clean(title) or (page.name if many else "Process")).build()})
        except (VisioError, bpmn.BpmnError) as exc:
            out.append({"name": page.name, "error": str(exc)})
    if not any("bpmn_xml" in p for p in out):
        raise VisioError(
            "No process steps were found in this drawing. Use the flowchart, cross-functional flowchart or BPMN shapes of Visio."
        )
    return out
