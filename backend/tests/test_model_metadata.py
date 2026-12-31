"""Activity / task metadata inside BPMN (documentation + hub:* extension elements)."""

import pytest

from apps.processes import bpmn, bpmn_meta
from apps.processes.models import Activity, ProcessNode, ProcessVersion, Task


@pytest.mark.django_db
def test_export_embeds_metadata_and_stays_valid_bpmn(viewer):
    v = ProcessVersion.objects.get(process__code="PRO-SCM-15-028", kind="To-Be", status="Approved")
    plain = viewer.get(f"/api/v1/processes/versions/{v.pk}/export/")
    assert plain.status_code == 200 and plain.content.decode() == v.bpmn_xml  # as it is stored
    r = viewer.get(f"/api/v1/processes/versions/{v.pk}/export/", {"metadata": 1})
    assert r.status_code == 200 and "with-metadata" in r["Content-Disposition"]
    xml = r.content.decode()
    assert 'xmlns:hub="https://schemas.al-ayuni.com/process-hub/bpmn/1.0"' in xml
    assert "<bpmn:documentation>" in xml and "<hub:activity" in xml and "<hub:task" in xml
    model = bpmn.parse(xml)  # still a valid model for our own parser
    assert len(model.tasks) == 7
    meta = bpmn_meta.read(xml)
    ss = meta["T-028-SS"]
    assert ss["activity"]["control_point"].startswith("Control:")
    assert ss["tasks"][1]["is_control"] and ss["tasks"][1]["may_wait"] and ss["tasks"][1]["order"] == 2
    # exporting twice does not duplicate the metadata
    again = bpmn_meta.enrich(xml, v.process, list(v.process.activities.filter(in_current_model=True)), {})
    assert again.count("<hub:activity") == 7


@pytest.mark.django_db
def test_import_fills_details_and_tasks(lead, viewer):
    v = ProcessVersion.objects.get(process__code="PRO-SCM-15-028", kind="To-Be", status="Approved")
    xml = viewer.get(f"/api/v1/processes/versions/{v.pk}/export/", {"metadata": 1}).content.decode()
    pro = ProcessNode.objects.get(code="PRO")
    r = lead.post(
        "/api/v1/processes/nodes/", {"code": "PRO-SCM-15-090", "level": 3, "parent": pro.id, "name": "Run Sourcing Copy"}, format="json"
    )
    assert r.status_code == 201
    assert lead.post("/api/v1/processes/nodes/PRO-SCM-15-090/start-detailing/", {}, format="json").status_code == 201
    draft = ProcessVersion.objects.get(process__code="PRO-SCM-15-090")
    s = lead.put(f"/api/v1/processes/versions/{draft.pk}/model/", {"bpmn_xml": xml}, format="json")
    assert s.status_code == 200, s.content
    act = Activity.objects.get(process__code="PRO-SCM-15-090", task_id="T-028-SS")
    assert act.description.startswith("Justify") and act.control_point.startswith("Control:")
    assert Task.objects.filter(activity=act).count() == 2
    assert Task.objects.get(activity=act, order=2).escalation_rule.startswith("Remind")
    # details maintained in the Process Hub are not overwritten by a later save
    act.description = "Edited here"
    act.save()
    lead.put(f"/api/v1/processes/versions/{draft.pk}/model/", {"bpmn_xml": xml}, format="json")
    act.refresh_from_db()
    assert act.description == "Edited here" and Task.objects.filter(activity=act).count() == 2


def test_read_ignores_foreign_and_bad_xml():
    assert bpmn_meta.read("<not-bpmn") == {}
    xml = """<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
      xmlns:camunda="http://camunda.org/schema/1.0/bpmn"><bpmn:process id="P"><bpmn:task id="T1" name="Do it">
      <bpmn:extensionElements><camunda:properties/></bpmn:extensionElements></bpmn:task></bpmn:process></bpmn:definitions>"""
    assert bpmn_meta.read(xml) == {}
