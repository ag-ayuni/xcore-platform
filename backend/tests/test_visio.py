"""Import of Visio drawings (.vsdx): the drawings are written here, with the parts and cells Visio itself writes."""

import io
import zipfile
from xml.sax.saxutils import escape

import pytest
from defusedxml import ElementTree as ET

from apps.processes import bpmn, visio
from apps.processes.models import Activity, Lane, ProcessVersion

NS = "http://schemas.microsoft.com/office/visio/2012/main"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
B = "{http://www.omg.org/spec/BPMN/20100524/MODEL}"
DI = "{http://www.omg.org/spec/BPMN/20100524/DI}"
DC = "{http://www.omg.org/spec/DD/20100524/DC}"
URL = "/api/v1/processes/versions/convert-visio/"
CATEGORIES = {"CFF Container": "CFF Container;DoNotContain", "Swimlane": "Swimlane;DoNotContain", "Separator": "Phase;DoNotContain"}


class Drawing:
    """A small .vsdx: masters by name, shapes with their size in the master, connectors glued or not."""

    def __init__(self):
        self.masters: list[str] = []
        self.pages: list[tuple[str, list[str], list[str]]] = []
        self.page("Page-1")

    def page(self, name):
        self.pages.append((name, [], []))
        self.next = 1

    def _master(self, name):
        if name not in self.masters:
            self.masters.append(name)
        return self.masters.index(name) + 1

    def shape(self, master, x, y, w=1.0, h=0.75, text="", data=None):
        i, self.next = self.next, self.next + 1
        rows = "".join(f"<Row N='{k}'><Cell N='Value' V='{escape(v)}'/></Row>" for k, v in (data or {}).items())
        section = f"<Section N='Property'>{rows}</Section>" if rows else ""
        link = f" Master='{self._master(master)}'" if master else ""
        self.pages[-1][1].append(
            f"<Shape ID='{i}' Type='Shape'{link}><Cell N='PinX' V='{x}'/><Cell N='PinY' V='{y}'/><Cell N='Width' V='{w}'/>"
            f"<Cell N='Height' V='{h}'/>{section}<Text>{escape(text)}</Text></Shape>"
        )
        return i, x, y

    def line(self, a, b, text="", glue=True, master="Dynamic connector"):
        i, self.next = self.next, self.next + 1
        (ia, ax, ay), (ib, bx, by) = a, b
        self.pages[-1][1].append(
            f"<Shape ID='{i}' Type='Shape' Master='{self._master(master)}'><Cell N='PinX' V='{(ax + bx) / 2}'/><Cell N='PinY' V='{(ay + by) / 2}'/>"
            f"<Cell N='BeginX' V='{ax}'/><Cell N='BeginY' V='{ay}'/><Cell N='EndX' V='{bx}'/><Cell N='EndY' V='{by}'/>"
            f"<Cell N='EndArrow' V='4'/><Text>{escape(text)}</Text></Shape>"
        )
        if glue:
            for cell, to in (("BeginX", ia), ("EndX", ib)):
                self.pages[-1][2].append(f"<Connect FromSheet='{i}' FromCell='{cell}' ToSheet='{to}' ToCell='PinX'/>")

    def bytes(self, extra=""):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:

            def index(folder, tag, names):
                rows = "".join(
                    f"<{tag} ID='{i}' NameU='{escape(n)}' Name='{escape(n)}'><Rel r:id='rId{i}'/></{tag}>" for i, n in enumerate(names, 1)
                )
                z.writestr(f"visio/{folder}/{folder}.xml", f"{extra}<{tag}s xmlns='{NS}' xmlns:r='{REL}'>{rows}</{tag}s>")
                one = folder[:-1]
                rels = "".join(f"<Relationship Id='rId{i}' Target='{one}{i}.xml' Type='x'/>" for i in range(1, len(names) + 1))
                z.writestr(f"visio/{folder}/_rels/{folder}.xml.rels", f"<Relationships xmlns='{PKG}'>{rels}</Relationships>")

            index("masters", "Master", self.masters)
            index("pages", "Page", [p[0] for p in self.pages])
            for i, name in enumerate(self.masters, 1):
                cat = CATEGORIES.get(name)
                user = f"<Section N='User'><Row N='msvShapeCategories'><Cell N='Value' V='{cat}'/></Row></Section>" if cat else ""
                z.writestr(
                    f"visio/masters/master{i}.xml",
                    f"<MasterContents xmlns='{NS}'><Shapes><Shape ID='5' Type='Shape'>{user}</Shape></Shapes></MasterContents>",
                )
            for i, (_name, shapes, connects) in enumerate(self.pages, 1):
                z.writestr(
                    f"visio/pages/page{i}.xml",
                    f"<PageContents xmlns='{NS}'><Shapes>{''.join(shapes)}</Shapes><Connects>{''.join(connects)}</Connects></PageContents>",
                )
        return buf.getvalue()


def swimlanes(vertical=False, glue=True):
    """Start → Prepare → Approved? → Pay → End, with a way back; two roles and a document."""
    d = Drawing()
    at = (lambda x, y: (10 - y, 10 - x)) if vertical else (lambda x, y: (x, y))
    size = (lambda w, h: {"w": h, "h": w}) if vertical else (lambda w, h: {"w": w, "h": h})
    d.shape("CFF Container", *at(5, 5), **size(10, 4), text="Pay a supplier")
    d.shape("Swimlane", *at(5, 6), **size(10, 2), text="Accountant")
    d.shape("Swimlane", *at(5, 4), **size(10, 2), text="Supervisor")
    d.shape("Separator", *at(5, 5), **size(10, 4), text="Phase 1")
    start = d.shape("Start/End", *at(1, 6), text="Invoice received")
    prepare = d.shape("Process", *at(3, 6), text="Prepare payment")
    ask = d.shape("Decision", *at(5, 4), text="Approved?")
    pay = d.shape("Process", *at(7, 6), text="Pay supplier")
    end = d.shape("Start/End", *at(9, 6), text="Supplier paid")
    doc = d.shape("Document", *at(3, 5.35), h=0.3, text="Payment file")
    d.line(start, prepare, glue=glue)
    d.line(prepare, ask, glue=glue)
    d.line(ask, pay, "Yes", glue=glue)
    d.line(ask, prepare, "No", glue=glue)
    d.line(pay, end, glue=glue)
    d.line(prepare, doc, glue=glue)
    return d


def _names(xml):
    root = ET.fromstring(xml.encode())
    names = {e.get("id"): e.get("name") for e in root.iter() if e.get("id")}
    flows = {(names[f.get("sourceRef")], f.get("name"), names[f.get("targetRef")]) for f in root.iter(f"{B}sequenceFlow")}
    lanes = {n.get("name"): {names[r.text] for r in n.findall(f"{B}flowNodeRef")} for n in root.iter(f"{B}lane")}
    return root, names, flows, lanes


def _sound(xml):
    bpmn.parse(xml)
    root = ET.fromstring(xml.encode())
    ids = [e.get("id") for e in root.iter() if e.get("id")]
    assert len(ids) == len(set(ids))
    drawn = {e.get("bpmnElement") for e in root.iter() if e.get("bpmnElement")}
    for el in root.iter():
        for ref in ("sourceRef", "targetRef", "processRef", "attachedToRef", "bpmnElement"):
            assert el.get(ref) is None or el.get(ref) in ids
        if el.tag.endswith(("Flow", "Event", "Gateway", "task", "Task")) and el.tag.startswith(B):
            assert el.get("id") in drawn


@pytest.mark.parametrize("vertical", [False, True])
def test_cross_functional_flowchart(vertical):
    [page] = visio.convert(swimlanes(vertical).bytes(), "Ignored: the drawing has a title")
    xml = page["bpmn_xml"]
    _sound(xml)
    root, names, flows, lanes = _names(xml)
    assert (page["tasks"], page["lanes"], page["flows"]) == (2, 2, 5)
    assert [p.get("name") for p in root.iter(f"{B}participant")] == ["Pay a supplier"]
    assert lanes == {"Accountant": {"Invoice received", "Prepare payment", "Pay supplier", "Supplier paid"}, "Supervisor": {"Approved?"}}
    assert flows == {
        ("Invoice received", None, "Prepare payment"),
        ("Prepare payment", None, "Approved?"),
        ("Approved?", "Yes", "Pay supplier"),
        ("Approved?", "No", "Prepare payment"),
        ("Pay supplier", None, "Supplier paid"),
    }
    assert [e.get("name") for e in root.iter(f"{B}startEvent")] == ["Invoice received"]
    assert [e.get("name") for e in root.iter(f"{B}endEvent")] == ["Supplier paid"]
    assert len(list(root.iter(f"{B}dataOutputAssociation"))) == 1
    # every step is drawn inside its swimlane, lanes are level and nothing overlaps
    box = {}
    for s in root.iter(f"{DI}BPMNShape"):
        b = s.find(f"{DC}Bounds")
        box[names.get(s.get("bpmnElement"))] = tuple(float(b.get(k)) for k in ("x", "y", "width", "height"))
    for lane, steps in lanes.items():
        lx, ly, lw, lh = box[lane]
        assert lw > lh
        for step in steps:
            x, y, w, h = box[step]
            assert lx < x and x + w < lx + lw and ly < y and y + h < ly + lh
    assert box["Invoice received"][0] < box["Prepare payment"][0] < box["Pay supplier"][0] < box["Supplier paid"][0]


def test_lines_that_are_not_glued_and_loose_ends():
    d = swimlanes(glue=False)
    [page] = visio.convert(d.bytes())
    assert page["flows"] == 5
    d.line((0, 1, 6), (0, 8, 1), glue=False)
    [page] = visio.convert(d.bytes())
    assert page["flows"] == 5 and any("do not reach" in n for n in page["notes"])


def test_bpmn_template_of_visio():
    d = Drawing()
    start = d.shape("Start Event", 1, 5, 0.3, 0.3, "Order", {"BpmnEventType": "Start", "BpmnTriggerOrResult": "Message"})
    check = d.shape("Task", 3, 5, text="Check stock", data={"BpmnActivityType": "Task", "BpmnTaskType": "Service"})
    split = d.shape("Gateway", 5, 5, 0.4, 0.4, data={"BpmnGatewayType": "Parallel"})
    pack = d.shape("Collapsed Sub-Process", 7, 6, text="Pack", data={"BpmnActivityType": "Sub-Process", "BpmnDocumentation": "In the box"})
    bill = d.shape("Task", 7, 4, text="Bill", data={"BpmnActivityType": "Task", "BpmnTaskType": "User"})
    wait = d.shape("Intermediate Event", 9, 4, 0.3, 0.3, "", {"BpmnEventType": "Intermediate", "BpmnTriggerOrResult": "Timer"})
    end = d.shape("End Event", 11, 5, 0.3, 0.3, "Done", {"BpmnEventType": "End", "BpmnTriggerOrResult": "None"})
    for a, b in ((start, check), (check, split), (split, pack), (split, bill), (bill, wait), (wait, end), (pack, end)):
        d.line(a, b, master="Sequence Flow")
    [page] = visio.convert(d.bytes(), "Sell")
    _sound(page["bpmn_xml"])
    root = ET.fromstring(page["bpmn_xml"].encode())
    kinds = {t.name: t.bpmn_type for t in bpmn.parse(page["bpmn_xml"]).tasks}
    assert kinds == {"Check stock": "serviceTask", "Pack": "subProcess", "Bill": "userTask"}
    assert len(list(root.iter(f"{B}parallelGateway"))) == 1
    assert root.find(f".//{B}startEvent/{B}messageEventDefinition") is not None
    assert root.find(f".//{B}intermediateCatchEvent/{B}timerEventDefinition") is not None
    assert root.find(f".//{B}endEvent")[-1].tag == f"{B}incoming"
    assert root.findtext(f".//{B}subProcess/{B}documentation") == "In the box"
    assert any("no swimlanes" in n for n in page["notes"])


def test_pages_and_files_that_cannot_be_read():
    d = swimlanes()
    d.page("Cover")
    d.shape("", 5, 5, text="Procurement manual")
    pages = visio.convert(d.bytes())
    assert pages[0]["tasks"] == 2 and "error" in pages[1] and pages[1]["name"] == "Cover"
    empty = Drawing()
    empty.shape("", 5, 5, text="Only a text")
    bomb = "<!DOCTYPE x [<!ENTITY a 'aaaa'>]>"
    good = swimlanes().bytes()
    for bad in (
        b"",
        b"PK\x03\x04junk",
        good[: len(good) // 2],
        swimlanes().bytes(extra=bomb),
        empty.bytes(),
        b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1old",
    ):
        with pytest.raises(visio.VisioError):
            visio.convert(bad)


@pytest.mark.django_db
def test_import_through_the_api(lead, viewer):
    from django.core.files.uploadedfile import SimpleUploadedFile

    def send(client, data=None, name="Payments.vsdx"):
        body = swimlanes().bytes() if data is None else data
        return client.post(URL, {"file": SimpleUploadedFile(name, body), "title": "x"}, format="multipart")

    assert send(viewer).status_code == 403
    assert send(lead, b"nothing").status_code == 409
    old = send(lead, b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"0" * 100, "old.vsd")
    assert old.status_code == 409 and ".vsdx" in old.json()["error"]["message"]
    before = ProcessVersion.objects.count()
    r = send(lead)
    assert r.status_code == 200 and ProcessVersion.objects.count() == before
    draft = ProcessVersion.objects.get(process__code="ACM-FIN-13-066", kind="To-Be", status="Draft")
    r = lead.put(f"/api/v1/processes/versions/{draft.pk}/model/", {"bpmn_xml": r.json()["pages"][0]["bpmn_xml"]}, format="json")
    assert r.status_code == 200, r.content
    acts = Activity.objects.filter(process__code="ACM-FIN-13-066", in_current_model=True).order_by("order")
    assert [(a.name, a.lane) for a in acts] == [("Prepare payment", "Accountant"), ("Pay supplier", "Accountant")]
    assert {"Accountant", "Supervisor"} <= set(
        Lane.objects.filter(process__code="ACM-FIN-13-066", in_model=True).values_list("name", flat=True)
    )
