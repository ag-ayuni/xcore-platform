"""Model builder — full BPMN 2.0 notation: activity types, markers, events, boundary events, gateways and joins,
data objects, annotations, partner pools and message flows; and reading a model back (round trip)."""

import io

import pytest
from defusedxml import ElementTree as ET

from apps.processes import bpmn, builder_workbook, generator
from apps.processes.models import Activity, ProcessNode

B = "{http://www.omg.org/spec/BPMN/20100524/MODEL}"

SPEC = {
    "trigger": "Invoice received",
    "outcome": "Invoice paid",
    "start_event": "message",
    "end_event": "none",
    "show_data_objects": True,
    "partners": ["Supplier portal"],
    "start_partner": "Supplier portal",
    "roles": [{"name": "AP Accountant"}, {"name": "Project Manager"}, {"name": "Treasury"}],
    "activities": [
        {
            "name": "Register invoice",
            "role": "AP Accountant",
            "type": "user",
            "data_in": "Supplier invoice",
            "data_out": "Invoice record",
            "note": "Within 1 day",
        },
        {"name": "Match invoice", "role": "AP Accountant", "type": "Business rule task", "gateway": "parallel", "decision_exits": "03, 04"},
        {"name": "Check budget", "role": "AP Accountant", "type": "script", "next": "05"},
        {
            "name": "Approve invoice",
            "role": "Project Manager",
            "type": "user",
            "marker": "loop",
            "boundary": {"type": "timer", "label": "3 days", "interrupting": False, "target": "05"},
        },
        {
            "name": "Release payment",
            "role": "Treasury",
            "type": "send",
            "join": "parallel",
            "partner": "Supplier portal",
            "marker": "sequential",
        },
        {"name": "Wait for value date", "role": "Treasury", "type": "Timer event (wait)"},
        {
            "name": "Confirm payment",
            "role": "Treasury",
            "type": "receive",
            "gateway": "exclusive",
            "decision_point": "Paid",
            "decision_exits": "Yes → end; No → 08",
        },
        {"name": "Payment failed", "role": "Treasury", "type": "end-error"},
        {"name": "Archive", "role": "Treasury", "type": "subprocess", "next": "end"},
    ],
}


def _new(lead, code):
    pro = ProcessNode.objects.get(code="PRO")
    r = lead.post("/api/v1/processes/nodes/", {"code": code, "level": 3, "parent": pro.id, "name": "Pay Suppliers"}, format="json")
    assert r.status_code == 201, r.content
    return ProcessNode.objects.get(code=code)


def _tags(xml: str) -> dict[str, list]:
    root = ET.fromstring(xml.encode())
    out: dict[str, list] = {}
    for el in root.iter():
        out.setdefault(el.tag.replace(B, ""), []).append(el)
    return out


@pytest.mark.django_db
def test_full_notation_is_generated(lead):
    node = _new(lead, "PRO-SCM-15-096")
    result = generator.preview(node, SPEC)
    assert result["ok"], result["problems"]
    tags = _tags(result["bpmn_xml"])
    for tag in ("userTask", "businessRuleTask", "scriptTask", "sendTask", "receiveTask", "subProcess", "intermediateCatchEvent"):
        assert tag in tags, tag
    assert len(tags["parallelGateway"]) == 2  # split + join
    assert "exclusiveGateway" in tags
    assert tags["boundaryEvent"][0].get("cancelActivity") == "false"
    assert "timerEventDefinition" in tags and "errorEventDefinition" in tags and "messageEventDefinition" in tags
    assert "standardLoopCharacteristics" in tags
    assert tags["multiInstanceLoopCharacteristics"][0].get("isSequential") == "true"
    assert {"dataObjectReference", "dataInputAssociation", "dataOutputAssociation", "textAnnotation"} <= set(tags)
    assert len(tags["participant"]) == 2 and len(tags["messageFlow"]) == 2  # send task + message start
    # activities only (no events) become L4 activities, numbered in flow order
    model = bpmn.parse(result["bpmn_xml"])
    assert [t.name for t in model.tasks] == [
        "Register invoice",
        "Match invoice",
        "Check budget",
        "Approve invoice",
        "Release payment",
        "Confirm payment",
        "Archive",
    ]
    assert next(t for t in model.tasks if t.name == "Archive").bpmn_type == "subProcess"


@pytest.mark.django_db
def test_generate_and_read_back(lead):
    node = _new(lead, "PRO-SCM-15-097")
    r = lead.post(f"/api/v1/processes/nodes/{node.code}/generate-model/", {"spec": SPEC}, format="json")
    assert r.status_code == 201, r.content
    body = r.json()
    assert body["activities"] == 7 and body["partners"] == 1 and body["gateways"] == 3
    assert Activity.objects.get(process=node, name="Check budget").automation == "Automated"  # script task
    spec = lead.get(f"/api/v1/processes/nodes/{node.code}/model-spec/").json()
    assert spec["start_event"] == "message" and spec["partners"] == ["Supplier portal"] and spec["show_data_objects"]
    assert spec["start_partner"] == "Supplier portal"
    by_name = {a["name"]: a for a in spec["activities"]}
    assert by_name["Wait for value date"]["type"] == "timer"
    assert by_name["Payment failed"]["type"] == "end-error"
    assert by_name["Match invoice"]["gateway"] == "parallel"
    assert by_name["Release payment"]["join"] == "parallel" and by_name["Release payment"]["marker"] == "sequential"
    assert by_name["Approve invoice"]["boundary"]["interrupting"] is False
    assert by_name["Register invoice"]["note"] == "Within 1 day"
    # the read-back description generates again without problems
    again = lead.post(f"/api/v1/processes/nodes/{node.code}/generate-model/", {"spec": spec, "preview": True}, format="json").json()
    assert again["ok"], again["problems"]


@pytest.mark.django_db
def test_excel_template_carries_the_notation(lead):
    node = _new(lead, "PRO-SCM-15-098")
    r = lead.post(f"/api/v1/processes/nodes/{node.code}/generate-model/", {"spec": SPEC}, format="json")
    assert r.status_code == 201
    data = builder_workbook.export_template(node)
    spec, problems = builder_workbook.read_template(node, io.BytesIO(data))
    assert problems == []
    kinds = [a["type"] for a in spec["activities"]]
    assert "Timer event (wait)" in kinds and "Error end event" in kinds
    assert spec["start_event"].startswith("Message") and spec["partners"] == ["Supplier portal"]
    result = generator.preview(node, spec)
    assert result["ok"], result["problems"]
    assert "boundaryEvent" in result["bpmn_xml"] and "parallelGateway" in result["bpmn_xml"]


@pytest.mark.django_db
def test_notation_problems_are_reported(lead):
    node = _new(lead, "PRO-SCM-15-099")
    spec = {
        "roles": [{"name": "Clerk"}],
        "activities": [
            {"name": "Check", "role": "Clerk", "type": "user", "marker": "sideways", "next": "42"},
            {"name": "Wait", "role": "Clerk", "type": "timer", "boundary": {"type": "timer"}},
            {"name": "Decide", "role": "Clerk", "gateway": "event", "decision_exits": "→ 01; → 02"},
        ],
    }
    r = generator.preview(node, spec)
    assert not r["ok"]
    fields = {p["field"] for p in r["problems"]}
    assert {"marker", "next", "boundary"} <= fields
