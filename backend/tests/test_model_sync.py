"""Two-way sync between the BPMN model and the L4 activities / L5 tasks of a process."""

import pytest

from apps.processes import bpmn_meta
from apps.processes.models import Activity, Lane, ProcessVersion, Task

CODE = "ACM-FIN-13-066"


def _draft():
    return ProcessVersion.objects.get(process__code=CODE, kind="To-Be", status="Draft")


def _meta(task_id):
    return bpmn_meta.read(_draft().bpmn_xml)[task_id]


def _save(client, xml, base=None):
    body = {"bpmn_xml": xml}
    if base is not None:
        body["base_xml"] = base
    r = client.put(f"/api/v1/processes/versions/{_draft().pk}/model/", body, format="json")
    assert r.status_code == 200, r.content
    return r


@pytest.mark.django_db
def test_the_model_carries_every_detail_and_task(lead):
    """The generated draft holds the activity details and L5 tasks (documentation + X-Core metadata)."""
    for act in Activity.objects.filter(process__code=CODE, in_current_model=True):
        m = _meta(act.task_id)
        assert m["documentation"] == act.description
        assert [t["description"] for t in m["tasks"]] == list(act.tasks.order_by("order").values_list("description", flat=True))
        if act.sla:
            assert m["activity"]["sla"] == act.sla


@pytest.mark.django_db
def test_activity_and_task_edits_reach_the_model(lead):
    act = Activity.objects.get(process__code=CODE, task_id=f"T-{CODE}-03")  # validate and submit
    r = lead.patch(f"/api/v1/processes/activities/{act.pk}/", {"description": "Validate the invoice.", "sla": "Same day"}, format="json")
    assert r.status_code == 200, r.content
    m = _meta(act.task_id)
    assert m["documentation"] == "Validate the invoice." and m["activity"]["sla"] == "Same day"

    # the gateway question after an activity follows its decision point
    gate = Activity.objects.get(process__code=CODE, task_id=f"T-{CODE}-01")
    assert (
        lead.patch(f"/api/v1/processes/activities/{gate.pk}/", {"decision_point": "All documents in place?"}, format="json").status_code
        == 200
    )
    assert 'name="All documents in place?"' in _draft().bpmn_xml
    assert _meta(gate.task_id)["activity"]["decision_point"] == "All documents in place?"

    # L5 tasks: add, change, reorder, delete — the model follows each time
    r = lead.post("/api/v1/processes/tasks/", {"activity": act.pk, "description": "Attach the GRN", "order": 9}, format="json")
    assert r.status_code == 201, r.content
    new_id = r.json()["id"]
    assert "Attach the GRN" in [t["description"] for t in _meta(act.task_id)["tasks"]]
    assert lead.patch(f"/api/v1/processes/tasks/{new_id}/", {"description": "Attach the GRN and the PO"}, format="json").status_code == 200
    assert "Attach the GRN and the PO" in [t["description"] for t in _meta(act.task_id)["tasks"]]
    ids = list(act.tasks.order_by("order").values_list("pk", flat=True))
    ids = [new_id] + [i for i in ids if i != new_id]
    assert lead.post("/api/v1/processes/tasks/reorder/", {"activity": act.pk, "order": ids}, format="json").status_code == 200
    assert _meta(act.task_id)["tasks"][0]["description"] == "Attach the GRN and the PO"
    assert lead.delete(f"/api/v1/processes/tasks/{new_id}/").status_code == 204
    assert "Attach the GRN and the PO" not in [t["description"] for t in _meta(act.task_id)["tasks"]]


@pytest.mark.django_db
def test_model_edits_reach_the_activities_and_tasks(lead):
    act = Activity.objects.get(process__code=CODE, task_id=f"T-{CODE}-02")
    first_task = act.tasks.order_by("order").first()
    xml = _draft().bpmn_xml
    edited = xml.replace(
        f"<bpmn:documentation>{act.description}</bpmn:documentation>", "<bpmn:documentation>Edited in the model.</bpmn:documentation>", 1
    )
    edited = edited.replace(f">{first_task.description}</xcore:task>", ">Edited task text</xcore:task>", 1)
    start = edited.index(f'id="{act.task_id}"')
    at = edited.index(f'sla="{act.sla}"', start)
    edited = edited[:at] + 'sla="Within 1 working day"' + edited[at + len(f'sla="{act.sla}"') :]
    assert edited.count("Edited") == 2 and "Within 1 working day" in edited
    _save(lead, edited, base=xml)
    act.refresh_from_db()
    assert act.description == "Edited in the model." and act.sla == "Within 1 working day"
    assert act.tasks.order_by("order").first().description == "Edited task text"
    # the gateway question drawn in the model becomes the decision point of the activity before it
    gate = Activity.objects.get(process__code=CODE, task_id=f"T-{CODE}-01")
    xml = _draft().bpmn_xml
    _save(lead, xml.replace(f'name="{gate.decision_point}"', 'name="Complete and matched?"'), base=xml)
    gate.refresh_from_db()
    assert gate.decision_point == "Complete and matched?"


@pytest.mark.django_db
def test_a_stale_editor_does_not_undo_activity_edits(lead):
    """The modeler had the diagram open, someone edited details meanwhile: saving the diagram keeps those edits."""
    base = _draft().bpmn_xml
    act = Activity.objects.get(process__code=CODE, task_id=f"T-{CODE}-02")
    assert (
        lead.patch(
            f"/api/v1/processes/activities/{act.pk}/", {"description": "Newer text from the Activities tab."}, format="json"
        ).status_code
        == 200
    )
    Task.objects.create(activity=act, order=99, description="Task added meanwhile")
    # the modeler only renamed an activity on the old copy of the diagram
    stale = base.replace(f'name="{act.name}"', 'name="Create and match the supplier invoice"', 1)
    _save(lead, stale, base=base)
    act.refresh_from_db()
    assert act.name == "Create and match the supplier invoice"
    assert act.description == "Newer text from the Activities tab."
    assert act.tasks.filter(description="Task added meanwhile").exists()
    # and the saved model shows both: the new name and the newer details
    m = _meta(act.task_id)
    assert m["documentation"] == "Newer text from the Activities tab."
    assert "Task added meanwhile" in [t["description"] for t in m["tasks"]]


@pytest.mark.django_db
def test_builder_and_role_rename_reach_the_model(lead):
    spec = lead.get(f"/api/v1/processes/nodes/{CODE}/model-spec/").json()
    target = next(a for a in spec["activities"] if a.get("tasks"))
    target["tasks"].append({"description": "Check the VAT number"})
    r = lead.post(f"/api/v1/processes/nodes/{CODE}/generate-model/", {"spec": spec}, format="json")
    assert r.status_code in (200, 201), r.content
    act = Activity.objects.get(process__code=CODE, task_id=target["task_id"])
    assert act.tasks.filter(description="Check the VAT number").exists()
    assert "Check the VAT number" in [t["description"] for t in _meta(act.task_id)["tasks"]]

    lane = Lane.objects.get(process__code=CODE, name="Accountant, AP and AR")
    r = lead.patch(f"/api/v1/processes/lanes/{lane.pk}/", {"name": "AP Accountant"}, format="json")
    assert r.status_code == 200, r.content
    xml = _draft().bpmn_xml
    assert 'name="AP Accountant"' in xml and 'name="Accountant, AP and AR"' not in xml
    assert Activity.objects.filter(process__code=CODE, lane="AP Accountant", in_current_model=True).exists()
