"""Building a process from lists and from the model: the two stay the same thing."""

import pytest

from apps.processes import bpmn
from apps.processes.models import Activity, Lane, ProcessVersion, Task

B = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"'


def _model(lanes: dict[str, list[str]], order: list[str], names: dict[str, str] | None = None) -> str:
    """A small model: start → order[...] → end, each activity in the lane given."""
    names = names or {}
    lane_xml = "".join(
        f'<bpmn:lane id="L{i}" name="{name}">' + "".join(f"<bpmn:flowNodeRef>{t}</bpmn:flowNodeRef>" for t in ids) + "</bpmn:lane>"
        for i, (name, ids) in enumerate(lanes.items())
    )
    # the activities are written in reverse to prove the order comes from the flow, not the file
    tasks = "".join(f'<bpmn:userTask id="{t}" name="{names.get(t, t)}"/>' for t in reversed(order))
    chain = ["S", *order, "E"]
    flows = "".join(f'<bpmn:sequenceFlow id="F{i}" sourceRef="{a}" targetRef="{b}"/>' for i, (a, b) in enumerate(zip(chain, chain[1:])))
    return (
        f'<?xml version="1.0"?><bpmn:definitions {B} id="D"><bpmn:collaboration id="C"><bpmn:participant id="P1" processRef="P"/>'
        f'</bpmn:collaboration><bpmn:process id="P"><bpmn:laneSet id="LS">{lane_xml}</bpmn:laneSet><bpmn:startEvent id="S"/>'
        f'{tasks}<bpmn:endEvent id="E"/>{flows}</bpmn:process></bpmn:definitions>'
    )


def test_activities_are_numbered_in_flow_order():
    xml = _model({"Buyer": ["T-1", "T-2", "T-3"]}, ["T-2", "T-3", "T-1"])
    assert [t.task_id for t in bpmn.parse(xml).tasks] == ["T-2", "T-3", "T-1"]


def _new_process(lead, code="PRO-SCM-15-091"):
    from apps.processes.models import ProcessNode

    pro = ProcessNode.objects.get(code="PRO")
    r = lead.post("/api/v1/processes/nodes/", {"code": code, "level": 3, "parent": pro.id, "name": "Build Test"}, format="json")
    assert r.status_code == 201, r.content
    assert lead.post(f"/api/v1/processes/nodes/{code}/start-detailing/", {}, format="json").status_code == 201
    return ProcessVersion.objects.get(process__code=code)


@pytest.mark.django_db
def test_draft_after_approval_drives_activities_and_roles(lead):
    """With an approved To-Be, saving the open draft updates the activity list and the roles (working version)."""
    approved = ProcessVersion.objects.get(process__code="PRO-SCM-15-028", kind="To-Be", status="Approved")
    r = lead.post(f"/api/v1/processes/versions/{approved.pk}/new-draft/", {}, format="json")
    assert r.status_code == 201
    draft = ProcessVersion.objects.get(pk=r.json()["id"])
    xml = _model({"Buyer": ["T-028-01", "T-NEW"], "Consultant": []}, ["T-028-01", "T-NEW"], {"T-NEW": "Review comments"})
    s = lead.put(f"/api/v1/processes/versions/{draft.pk}/model/", {"bpmn_xml": xml}, format="json")
    assert s.status_code == 200, s.content
    live = Activity.objects.filter(process__code="PRO-SCM-15-028", in_current_model=True)
    assert set(live.values_list("task_id", flat=True)) == {"T-028-01", "T-NEW"}
    assert live.get(task_id="T-NEW").order == 2
    lanes = {lane.name: lane.in_model for lane in Lane.objects.filter(process__code="PRO-SCM-15-028")}
    assert lanes["Buyer"] and lanes["Consultant"]
    assert not any(v for k, v in lanes.items() if k not in {"Buyer", "Consultant"})  # old swimlanes flagged
    # discarding the draft brings back the approved model
    d = lead.delete(f"/api/v1/processes/versions/{draft.pk}/")
    assert d.status_code == 204
    assert Activity.objects.filter(process__code="PRO-SCM-15-028", in_current_model=True).count() == 7
    assert Lane.objects.get(process__code="PRO-SCM-15-028", name="Buyer").in_model is False


@pytest.mark.django_db
def test_renaming_a_swimlane_keeps_its_mapping_activities_and_performers(lead):
    draft = _new_process(lead)
    xml = _model({"Site Engineer": ["T-1"]}, ["T-1"])
    assert lead.put(f"/api/v1/processes/versions/{draft.pk}/model/", {"bpmn_xml": xml}, format="json").status_code == 200
    lane = Lane.objects.get(process__code="PRO-SCM-15-091", name="Site Engineer")
    lane.is_external = True
    lane.save()
    act = Activity.objects.get(process__code="PRO-SCM-15-091", task_id="T-1")
    Task.objects.create(activity=act, order=1, description="Record the quantities", performer="Site Engineer")
    renamed = xml.replace('name="Site Engineer"', 'name="Project Engineer"')
    r = lead.put(
        f"/api/v1/processes/versions/{draft.pk}/model/",
        {"bpmn_xml": renamed, "lane_renames": [{"from": "Site Engineer", "to": "Project Engineer"}]},
        format="json",
    )
    assert r.status_code == 200, r.content
    lane.refresh_from_db()
    assert lane.name == "Project Engineer" and lane.is_external and lane.in_model
    assert not Lane.objects.filter(process__code="PRO-SCM-15-091", name="Site Engineer").exists()
    act.refresh_from_db()
    assert act.lane == "Project Engineer"
    assert Task.objects.get(activity=act).performer == "Project Engineer"
    # the role list shows how many tasks each role performs
    roles = lead.get("/api/v1/processes/lanes/", {"process__code": "PRO-SCM-15-091"}).json()
    roles = roles["results"] if isinstance(roles, dict) else roles
    pe = next(r for r in roles if r["name"] == "Project Engineer")
    assert pe["task_count"] == 1 and pe["activity_count"] == 1


@pytest.mark.django_db
def test_rename_to_a_role_already_in_use_is_refused(lead):
    draft = _new_process(lead, "PRO-SCM-15-092")
    xml = _model({"A": ["T-1"], "B": ["T-2"]}, ["T-1", "T-2"])
    lead.put(f"/api/v1/processes/versions/{draft.pk}/model/", {"bpmn_xml": xml}, format="json")
    r = lead.put(
        f"/api/v1/processes/versions/{draft.pk}/model/",
        {"bpmn_xml": xml, "lane_renames": [{"from": "A", "to": "B"}]},
        format="json",
    )
    assert r.status_code == 409 and "already a role" in r.content.decode()
    assert Activity.objects.get(process__code="PRO-SCM-15-092", task_id="T-1").lane == "A"  # nothing changed
