"""Business Process Hub: project stage in the settings, and models / backups made under the former name."""

import pytest

from apps.core.config import DEFAULTS
from apps.processes import bpmn_meta
from apps.processes.models import Activity, ProcessVersion

CODE = "ACM-FIN-13-066"
OLD, NEW = "https://schemas.al-ayuni.com/xcore/bpmn/1.0", "https://schemas.al-ayuni.com/process-hub/bpmn/1.0"


def _old(xml):
    return xml.replace(NEW, OLD).replace("xmlns:hub=", "xmlns:xcore=").replace("<hub:", "<xcore:").replace("</hub:", "</xcore:")


@pytest.mark.django_db
def test_project_stage_is_development_until_changed(admin_client, viewer):
    data = viewer.get("/api/v1/settings/").json()["settings"]
    assert data["organization"]["stage"] == "development" and data["organization"]["platform_name"] == "Business Process Hub"
    data["organization"]["stage"] = "hypercare"
    assert viewer.put("/api/v1/settings/", {"settings": data}, format="json").status_code == 403
    r = admin_client.put("/api/v1/settings/", {"settings": data}, format="json")
    assert r.status_code == 200, r.content
    assert viewer.get("/api/v1/settings/").json()["settings"]["organization"]["stage"] == "hypercare"
    data["organization"]["stage"] = "party"
    assert admin_client.put("/api/v1/settings/", {"settings": data}, format="json").status_code == 400
    assert DEFAULTS["organization"]["stage"] == "development"


@pytest.mark.django_db
def test_models_made_under_the_former_name_still_work(lead):
    draft = ProcessVersion.objects.get(process__code=CODE, status="Draft")
    xml = draft.bpmn_xml
    old = _old(xml)
    assert "xcore" in old and "xcore" not in xml.lower() and bpmn_meta.read(old) == bpmn_meta.read(xml)
    # an editor that was open during the upgrade saves its model
    act = Activity.objects.get(process__code=CODE, task_id=f"T-{CODE}-02")
    before = list(act.tasks.values_list("pk", "description"))
    edited = old.replace(f"<bpmn:documentation>{act.description}</bpmn:documentation>", "<bpmn:documentation>Edited.</bpmn:documentation>")
    r = lead.put(f"/api/v1/processes/versions/{draft.pk}/model/", {"bpmn_xml": edited, "base_xml": old}, format="json")
    assert r.status_code == 200, r.content
    act.refresh_from_db()
    draft.refresh_from_db()
    assert act.description == "Edited." and list(act.tasks.values_list("pk", "description")) == before
    assert "xcore" not in draft.bpmn_xml.lower() and "<hub:activity" in draft.bpmn_xml
