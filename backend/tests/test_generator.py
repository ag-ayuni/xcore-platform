"""Model builder: generate the BPMN model from roles / activities / tasks (wizard and Excel template)."""

import io

import pytest
from openpyxl import load_workbook

from apps.processes import bpmn
from apps.processes.models import Activity, Lane, ProcessNode, ProcessVersion, Task

SPEC = {
    "trigger": "Payment application received",
    "outcome": "Certificate paid",
    "roles": [{"name": "Subcontractor", "external": True}, {"name": "Quantity Surveyor"}, {"name": "Project Manager"}],
    "activities": [
        {"name": "Submit payment application", "role": "Subcontractor", "type": "user"},
        {
            "name": "Verify measured quantities",
            "role": "Quantity Surveyor",
            "type": "user",
            "system": "Oracle Fusion",
            "description": "Compare the application with the site record",
            "decision_point": "Are the quantities correct",
            "decision_exits": "Yes → 03; No → 01",
            "tasks": [
                {"description": "Compare quantities with the site record", "system_screen": "Fusion > Progress"},
                {
                    "description": "Confirm the measured quantities",
                    "is_control": True,
                    "evidence_retained": "Signed measurement sheet",
                },
            ],
        },
        {"name": "Approve payment certificate", "role": "Project Manager", "type": "manual"},
        {"name": "Post invoice to AP", "role": "Accounts Payable", "type": "system", "system": "Oracle Fusion"},
    ],
}


def _new(lead, code):
    pro = ProcessNode.objects.get(code="PRO")
    r = lead.post("/api/v1/processes/nodes/", {"code": code, "level": 3, "parent": pro.id, "name": "Pay Subcontractors"}, format="json")
    assert r.status_code == 201, r.content
    assert lead.post(f"/api/v1/processes/nodes/{code}/start-detailing/", {}, format="json").status_code == 201
    return code


@pytest.mark.django_db
def test_generate_model_fills_roles_activities_tasks(lead):
    code = _new(lead, "PRO-SCM-15-093")
    prev = lead.post(f"/api/v1/processes/nodes/{code}/generate-model/", {"spec": SPEC, "preview": True}, format="json")
    assert prev.status_code == 200 and prev.json()["ok"], prev.content
    assert ProcessVersion.objects.get(process__code=code).bpmn_xml.count("<bpmn:userTask") == 1  # preview saved nothing
    r = lead.post(f"/api/v1/processes/nodes/{code}/generate-model/", {"spec": SPEC}, format="json")
    assert r.status_code == 201, r.content
    body = r.json()
    assert body["activities"] == 4 and body["roles"] == 4 and body["tasks"] == 2 and body["gateways"] == 1
    version = ProcessVersion.objects.get(pk=body["version"])
    model = bpmn.parse(version.bpmn_xml)
    assert model.lanes == ["Subcontractor", "Quantity Surveyor", "Project Manager", "Accounts Payable"]
    assert [t.name for t in model.tasks][:2] == ["Submit payment application", "Verify measured quantities"]
    assert "exclusiveGateway" in version.bpmn_xml and 'name="No"' in version.bpmn_xml
    acts = {a.name: a for a in Activity.objects.filter(process__code=code, in_current_model=True)}
    verify = acts["Verify measured quantities"]
    assert verify.lane == "Quantity Surveyor" and verify.system == "Oracle Fusion"
    assert verify.decision_point == "Are the quantities correct?"
    assert acts["Post invoice to AP"].automation == "Automated" and acts["Approve payment certificate"].automation == "Manual"
    tasks = list(Task.objects.filter(activity=verify).order_by("order"))
    assert [t.performer for t in tasks] == ["Quantity Surveyor"] * 2 and tasks[1].is_control
    assert Lane.objects.get(process__code=code, name="Subcontractor").is_external
    # generating again replaces the draft; activities keep their ids
    ids = {acts[n].task_id for n in acts}
    again = lead.post(f"/api/v1/processes/nodes/{code}/generate-model/", {"spec": SPEC}, format="json")
    assert again.status_code == 201
    assert set(Activity.objects.filter(process__code=code, in_current_model=True).values_list("task_id", flat=True)) == ids


@pytest.mark.django_db
def test_problems_and_warnings(lead):
    code = _new(lead, "PRO-SCM-15-094")
    spec = {
        "roles": [],
        "activities": [
            {"name": "Check", "role": "", "type": "robot"},
            {"name": "Decide", "role": "Manager", "decision_point": "Ok?", "decision_exits": "Yes → nowhere; No → end"},
        ],
    }
    r = lead.post(f"/api/v1/processes/nodes/{code}/generate-model/", {"spec": spec, "preview": True}, format="json").json()
    assert not r["ok"]
    fields = {p["field"] for p in r["problems"]}
    assert {"role", "type"} <= fields
    spec["activities"][0].update(role="Clerk", type="user")
    r = lead.post(f"/api/v1/processes/nodes/{code}/generate-model/", {"spec": spec, "preview": True}, format="json").json()
    assert r["ok"] and r["warnings"] and "nowhere" in r["warnings"][0]["message"]
    assert "exclusiveGateway" not in r["bpmn_xml"]


@pytest.mark.django_db
def test_generate_refused_while_in_review(lead):
    r = lead.post("/api/v1/processes/nodes/PRO-SCM-15-030/generate-model/", {"spec": SPEC}, format="json")
    assert r.status_code == 409 and "review" in r.content.decode()


@pytest.mark.django_db
def test_viewer_cannot_generate(viewer):
    r = viewer.post("/api/v1/processes/nodes/PRO-SCM-15-028/generate-model/", {"spec": SPEC}, format="json")
    assert r.status_code in (403, 409)


@pytest.mark.django_db
def test_excel_template_round_trip(lead):
    r = lead.get("/api/v1/processes/nodes/PRO-SCM-15-028/builder-template/")
    assert r.status_code == 200 and "model_builder_PRO-SCM-15-028" in r["Content-Disposition"]
    wb = load_workbook(io.BytesIO(r.content))
    assert {"Process", "Roles", "Activities", "Tasks"} <= set(wb.sheetnames)
    assert wb["Activities"].cell(row=3, column=2).value  # filled with the current activities
    upload = io.BytesIO(r.content)
    upload.name = "builder.xlsx"
    check = lead.post("/api/v1/processes/nodes/PRO-SCM-15-028/builder-import/?check_only=1", {"file": upload}, format="multipart")
    assert check.status_code == 200, check.content
    assert check.json()["summary"]["activities"] == 7 and check.json()["bpmn_xml"].startswith("<?xml")
    # a broken row is reported with its sheet and row
    wb["Tasks"].cell(row=3, column=1, value="99")
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    buf.name = "builder.xlsx"
    bad = lead.post("/api/v1/processes/nodes/PRO-SCM-15-028/builder-import/", {"file": buf}, format="multipart")
    assert bad.status_code == 400
    problem = bad.json()["problems"][0]
    assert problem["sheet"] == "Tasks" and problem["row"] == 3
    # a good file generates the model in a new draft
    wb["Tasks"].cell(row=3, column=1, value="01")
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    buf.name = "builder.xlsx"
    ok = lead.post("/api/v1/processes/nodes/PRO-SCM-15-028/builder-import/", {"file": buf}, format="multipart")
    assert ok.status_code == 201, ok.content
    assert ProcessVersion.objects.filter(process__code="PRO-SCM-15-028", status="Draft").exists()
    assert Activity.objects.filter(process__code="PRO-SCM-15-028", in_current_model=True).count() == 7


@pytest.mark.django_db
def test_imported_bpmn_from_another_tool_fills_details(lead):
    code = _new(lead, "PRO-SCM-15-095")
    draft = ProcessVersion.objects.get(process__code=code)
    xml = """<?xml version="1.0"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D">
 <bpmn:collaboration id="C"><bpmn:participant id="P1" processRef="P"/></bpmn:collaboration>
 <bpmn:process id="P">
  <bpmn:laneSet id="LS"><bpmn:lane id="L1" name="Supplier"><bpmn:flowNodeRef>T1</bpmn:flowNodeRef></bpmn:lane>
   <bpmn:lane id="L2" name="Buyer"><bpmn:flowNodeRef>T2</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
  <bpmn:startEvent id="S"/>
  <bpmn:userTask id="T1" name="Send invoice">
   <bpmn:dataOutputAssociation id="A1"><bpmn:targetRef>DO1</bpmn:targetRef></bpmn:dataOutputAssociation></bpmn:userTask>
  <bpmn:userTask id="T2" name="Check invoice">
   <bpmn:dataInputAssociation id="A2"><bpmn:sourceRef>DO1</bpmn:sourceRef></bpmn:dataInputAssociation></bpmn:userTask>
  <bpmn:dataObjectReference id="DO1" name="Supplier invoice"/>
  <bpmn:exclusiveGateway id="G" name="Invoice correct"/>
  <bpmn:endEvent id="E"/>
  <bpmn:textAnnotation id="N"><bpmn:text>Match invoice to PO and receipt</bpmn:text></bpmn:textAnnotation>
  <bpmn:association id="AS" sourceRef="T2" targetRef="N"/>
  <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="T1"/><bpmn:sequenceFlow id="F2" sourceRef="T1" targetRef="T2"/>
  <bpmn:sequenceFlow id="F3" sourceRef="T2" targetRef="G"/>
  <bpmn:sequenceFlow id="F4" name="Yes" sourceRef="G" targetRef="E"/><bpmn:sequenceFlow id="F5" name="No" sourceRef="G" targetRef="T1"/>
 </bpmn:process></bpmn:definitions>"""
    r = lead.put(f"/api/v1/processes/versions/{draft.pk}/model/", {"bpmn_xml": xml}, format="json")
    assert r.status_code == 200, r.content
    send = Activity.objects.get(process__code=code, task_id="T1")
    check = Activity.objects.get(process__code=code, task_id="T2")
    assert send.data_out == "Supplier invoice" and check.data_in == "Supplier invoice"
    assert check.description == "Match invoice to PO and receipt"
    assert check.decision_point == "Invoice correct?" and check.decision_exits == "Yes → end; No → 01"
    assert Lane.objects.get(process__code=code, name="Supplier").is_external
