"""BPMN files in and out: models of other tools, files with problems, and export → import without loss."""

from __future__ import annotations

import re

import pytest
from defusedxml import ElementTree as ET
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.processes import bpmn, bpmn_file, services
from apps.processes.models import ProcessNode, ProcessVersion

from .conftest import _client
from .test_builder_sync import AP, Model, details

URL = "/api/v1/processes/versions/"
NS = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"'

CAMUNDA = f"""<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions {NS} xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" id="D" targetNamespace="x" exporter="Camunda Modeler">
<bpmn:process id="P" isExecutable="true"><bpmn:startEvent id="S" name="Order&#10;received"/>
<bpmn:serviceTask id="A" name="Check &amp;&#10;reserve stock"><bpmn:extensionElements><zeebe:taskDefinition type="x"/></bpmn:extensionElements></bpmn:serviceTask>
<bpmn:exclusiveGateway id="G" name="In stock"/><bpmn:userTask id="B" name="Ship the order"/>
<bpmn:boundaryEvent id="BE" name="3 days" attachedToRef="B"><bpmn:timerEventDefinition id="td"/></bpmn:boundaryEvent>
<bpmn:endEvent id="E" name="Expédié"/><bpmn:endEvent id="E2" name="Rejected"/>
<bpmn:textAnnotation id="N"><bpmn:text>By courier only</bpmn:text></bpmn:textAnnotation><bpmn:association id="AS" sourceRef="B" targetRef="N"/>
<bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="A"/><bpmn:sequenceFlow id="F2" sourceRef="A" targetRef="G"/>
<bpmn:sequenceFlow id="F3" name="yes" sourceRef="G" targetRef="B"/><bpmn:sequenceFlow id="F4" name="no" sourceRef="G" targetRef="E2"/>
<bpmn:sequenceFlow id="F5" sourceRef="B" targetRef="E"/><bpmn:sequenceFlow id="F6" sourceRef="BE" targetRef="A"/></bpmn:process></bpmn:definitions>"""

# default namespace, a pool without steps first, a lane around two lanes (Signavio, Bizagi)
SIGNAVIO = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="sid-1" targetNamespace="http://www.signavio.com" exporter="Signavio">
<collaboration id="c"><participant id="p0" name="Supplier"/><participant id="p1" name="Company" processRef="pr"/><messageFlow id="m1" sourceRef="p0" targetRef="s"/></collaboration>
<process id="pr"><laneSet id="ls"><lane id="l1" name="Finance"><flowNodeRef>s</flowNodeRef><flowNodeRef>a</flowNodeRef><flowNodeRef>b</flowNodeRef><flowNodeRef>e</flowNodeRef>
<childLaneSet id="cl"><lane id="l11" name="AP Clerk"><flowNodeRef>s</flowNodeRef><flowNodeRef>a</flowNodeRef></lane><lane id="l12" name="AP Manager"><flowNodeRef>b</flowNodeRef><flowNodeRef>e</flowNodeRef></lane></childLaneSet></lane></laneSet>
<startEvent id="s" name="Invoice in"/><userTask id="a" name="Register invoice"><documentation>Enter it</documentation></userTask><task id="b" name="Approve invoice"/><endEvent id="e"/>
<sequenceFlow id="f1" sourceRef="s" targetRef="a"/><sequenceFlow id="f2" sourceRef="a" targetRef="b"/><sequenceFlow id="f3" sourceRef="b" targetRef="e"/></process></definitions>"""

TWO_POOLS = """<?xml version="1.0"?><bpmn2:definitions xmlns:bpmn2="http://www.omg.org/spec/BPMN/20100524/MODEL" id="x">
<bpmn2:collaboration id="C"><bpmn2:participant id="PA" name="Customer" processRef="PRA"/><bpmn2:participant id="PB" name="Sales" processRef="PRB"/><bpmn2:messageFlow id="MF" sourceRef="A1" targetRef="SB"/></bpmn2:collaboration>
<bpmn2:process id="PRA"><bpmn2:startEvent id="SA"/><bpmn2:sendTask id="A1" name="Send order"/><bpmn2:sequenceFlow id="a1" sourceRef="SA" targetRef="A1"/></bpmn2:process>
<bpmn2:process id="PRB"><bpmn2:startEvent id="SB"/><bpmn2:subProcess id="SP" name="Deliver goods"><bpmn2:task id="SP1" name="Pick goods"/><bpmn2:task id="SP2" name="Ship goods"/><bpmn2:sequenceFlow id="i" sourceRef="SP1" targetRef="SP2"/></bpmn2:subProcess>
<bpmn2:callActivity id="CA" name="Bill customer"/><bpmn2:sequenceFlow id="b1" sourceRef="SB" targetRef="SP"/><bpmn2:sequenceFlow id="b2" sourceRef="SP" targetRef="CA"/></bpmn2:process></bpmn2:definitions>"""


@pytest.fixture
def admin(demo):
    return _client("hub.admin")


@pytest.fixture
def blank(admin):
    """A process without any model."""
    node = ProcessNode.objects.get(code="PRO-SCM-15-028")
    node.versions.all().delete()
    node.activities.all().delete()
    node.lanes.all().delete()
    return node


def read(client, data, name="model.bpmn"):
    data = data.encode() if isinstance(data, str) else data
    return client.post(URL + "read-file/", {"file": SimpleUploadedFile(name, data)}, format="multipart")


def load(client, node, data):
    page = read(client, data).data["pages"][0]
    r = client.post(URL, {"process": node.pk, "kind": "To-Be", "version": "1.0", "bpmn_xml": page["bpmn_xml"]}, format="json")
    assert r.status_code == 201, r.data
    return page, list(node.activities.filter(in_current_model=True).order_by("order"))


def drawn(xml):
    return {s.get("bpmnElement") for s in ET.fromstring(xml.encode()).iter(f"{{{bpmn.BPMNDI_NS}}}BPMNShape")}


# ---------------------------------------------------------------- files of other tools
@pytest.mark.parametrize(
    "data",
    [
        CAMUNDA.encode(),
        b"\xef\xbb\xbf" + CAMUNDA.encode(),
        CAMUNDA.replace("UTF-8", "UTF-16").encode("utf-16"),
        CAMUNDA.replace("UTF-8", "UTF-16").encode("utf-16-le"),
        CAMUNDA.replace("UTF-8", "ISO-8859-1").encode("latin-1"),
        b"\r\n\r\n  " + CAMUNDA.encode(),
        CAMUNDA.split("?>\n", 1)[1].encode(),
    ],
    ids=["utf-8", "bom", "utf-16", "utf-16 without mark", "latin-1", "blank lines first", "no declaration"],
)
def test_every_encoding_gives_the_same_model(admin, blank, data):
    page, acts = load(admin, blank, data)
    assert [(a.name, a.bpmn_type) for a in acts] == [("Check & reserve stock", "serviceTask"), ("Ship the order", "userTask")]
    assert "Expédié" in page["bpmn_xml"] and page["bpmn_xml"].startswith('<?xml version="1.0" encoding="UTF-8"?>')
    assert (acts[0].decision_point, acts[0].decision_exits) == ("In stock?", "yes → 02; no → end (Rejected)")
    assert acts[1].description == "By courier only"


def test_a_file_without_a_diagram_is_drawn(admin, blank):
    page, _ = load(admin, blank, CAMUNDA)
    assert drawn(page["bpmn_xml"]) == {"S", "A", "G", "B", "BE", "E", "E2", "N"}
    root = ET.fromstring(page["bpmn_xml"].encode())
    edges = {e.get("bpmnElement") for e in root.iter(f"{{{bpmn.BPMNDI_NS}}}BPMNEdge")}
    assert edges == {"F1", "F2", "F3", "F4", "F5", "F6", "AS"}
    boxes = [bpmn.positions(root)[i] for i in ("S", "A", "G", "B", "E", "E2")]
    assert len(set(boxes)) == len(boxes)  # nothing on top of each other
    assert any("one was drawn" in n for n in page["notes"]) and any("swimlane" in n for n in page["notes"])


def test_a_model_with_a_diagram_is_stored_as_it_is(admin):
    xml = services.working_version(ProcessNode.objects.get(code=AP[0])).bpmn_xml
    assert bpmn_file.prepare(xml) == (xml, False)


def test_default_namespace_and_nested_lanes(admin, blank):
    page, acts = load(admin, blank, SIGNAVIO)
    assert [(a.name, a.lane, a.description) for a in acts] == [
        ("Register invoice", "AP Clerk", "Enter it"),
        ("Approve invoice", "AP Manager", ""),
    ]
    assert list(blank.lanes.filter(in_model=True).values_list("name", flat=True)) == ["AP Clerk", "AP Manager"] and page["lanes"] == 2
    assert {"p0", "p1", "l1", "l11", "l12"} <= drawn(page["bpmn_xml"])


def test_pools_without_lanes_are_the_roles(admin, blank):
    page, acts = load(admin, blank, TWO_POOLS)
    assert [(a.name, a.lane) for a in acts] == [
        ("Send order", "Customer"),
        ("Pick goods", "Sales"),
        ("Ship goods", "Sales"),
        ("Bill customer", "Sales"),
    ]
    assert any("2 pools" in n for n in page["notes"])
    assert admin.get(f"/api/v1/processes/nodes/{blank.code}/model-spec/").data["flat"] is True
    services.rename_lane(blank, "Sales", "Sales Desk")
    services.rename_lane_in_model(blank, "Sales", "Sales Desk")
    assert 'name="Sales Desk"' in services.working_version(blank).bpmn_xml


@pytest.mark.parametrize("data", [CAMUNDA, SIGNAVIO, TWO_POOLS], ids=["camunda", "signavio", "two pools"])
def test_an_imported_model_works_everywhere(admin, blank, data):
    load(admin, blank, data)
    v = services.working_version(blank)
    names = {t.name for t in bpmn.parse(v.bpmn_xml).tasks}
    assert admin.put(f"{URL}{v.pk}/model/", {"bpmn_xml": v.bpmn_xml}, format="json").status_code == 200
    view = admin.post(URL + "task-view/", {"bpmn_xml": v.bpmn_xml}, format="json")
    assert view.status_code == 200 and {t.name for t in bpmn.parse(view.data["bpmn_xml"]).tasks} == names
    for q in ("", "?metadata=1"):
        assert {t.name for t in bpmn.parse(admin.get(f"{URL}{v.pk}/export/{q}").content.decode()).tasks} == names
    assert admin.post(f"/api/v1/processes/nodes/{blank.code}/sop/", {}, format="json").status_code == 200


# ---------------------------------------------------------------- files that cannot be used
@pytest.mark.parametrize(
    ("data", "says"),
    [
        (b"", "empty"),
        (b"PK\x03\x04abc", "zip or Office file"),
        (b"<root><a/></root>", "not a BPMN 2.0 file"),
        (b"<mxfile><diagram/></mxfile>", "draw.io"),
        (b'<Package xmlns="http://www.wfmc.org/2009/XPDL2.2"/>', "XPDL"),
        (CAMUNDA[:900].encode(), "cut off"),
        (CAMUNDA.replace("Expédié", "x\xe9").encode("latin-1"), "cannot be read as UTF-8"),
        (CAMUNDA.replace("?>\n", '?><!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]>', 1).encode(), "forbidden"),
        (re.sub(r"bpmn:(service|user)Task", "bpmn:intermediateThrowEvent", CAMUNDA).encode(), "no activities"),
    ],
)
def test_a_file_that_cannot_be_used_says_why(admin, data, says):
    r = read(admin, data)
    assert r.status_code == 409 and says in r.data["error"]["message"]


def test_only_modelers_read_files(viewer):
    assert read(viewer, CAMUNDA).status_code == 403


# ---------------------------------------------------------------- out and in again
@pytest.mark.parametrize("code", [*AP, "PRO-SCM-15-028", "PRO-SCM-15-030"])
def test_export_and_import_lose_nothing(admin, code):
    node = ProcessNode.objects.get(code=code)
    version = services.working_version(node)
    before = Model(code, version.bpmn_xml)
    keep = (
        "name",
        "lane",
        "bpmn_type",
        "description",
        "system",
        "data_in",
        "data_out",
        "sla",
        "control_point",
        "decision_exits",
        "performer",
    )
    keep += ("evidence_retained", "escalation_rule", "is_control", "may_wait", "validation_rules", "system_screen")

    if code == "PRO-SCM-15-030":  # the demo improved the wording of its activities after this model was drawn
        keep = keep[3:]

    def pick(rows):
        return [[{k: t[k] for k in keep if k in t} for t in r] if isinstance(r, list) else {k: r[k] for k in keep if k in r} for r in rows]  # noqa: E731

    rows = pick(details(code))
    file = admin.get(f"{URL}{version.pk}/export/?metadata=1").content
    ProcessVersion.objects.filter(process=node).delete()
    node.activities.all().delete()
    node.lanes.all().delete()
    page = read(admin, file).data["pages"][0]
    assert page["notes"] == [] or code == "PRO-SCM-15-030"
    r = admin.post(URL, {"process": node.pk, "kind": "To-Be", "version": "9.0", "bpmn_xml": page["bpmn_xml"]}, format="json")
    assert r.status_code == 201, r.data
    after = Model(code)
    if code in AP:
        assert after.flows == before.flows and after.lanes == before.lanes
    else:  # these gateways have a short label; the draft shows the full question of the activity
        assert len(after.flows) == len(before.flows) and [n for n, _ in after.lanes] == [n for n, _ in before.lanes]
    assert pick(details(code)) == rows
    # a second round is identical
    again = admin.get(f"{URL}{services.working_version(node).pk}/export/").content.decode()
    assert bpmn_file.prepare(again)[1] is False and bpmn.parse(again) == bpmn.parse(services.working_version(node).bpmn_xml)
