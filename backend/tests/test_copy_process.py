"""Full copy of a process: profile, roles, model, activities, details, tasks, KPIs, risks, documents, links."""

import pytest

from apps.processes import bpmn_meta
from apps.processes.models import Activity, Lane, ProcessNode, ProcessVersion, Task

SRC = "ACM-FIN-13-066"
NEW = "ACM-FIN-13-120"


@pytest.mark.django_db
def test_full_copy(lead):
    src = ProcessNode.objects.get(code=SRC)
    body = {"code": NEW, "name": "Create the AP invoices for subcontract services", "parent": "ACM"}
    r = lead.post(f"/api/v1/processes/nodes/{SRC}/copy/", body, format="json")
    assert r.status_code == 201, r.content
    new = ProcessNode.objects.get(code=NEW)
    assert new.parent.code == "ACM" and new.name == body["name"]
    # profile
    for f in ("description", "owner", "sme", "start_trigger", "outcome", "entities", "scores", "systems", "frequency"):
        assert getattr(new, f) == getattr(src, f), f
    assert set(new.next_processes.values_list("code", flat=True)) == set(src.next_processes.values_list("code", flat=True))
    assert set(new.previous_processes.values_list("code", flat=True)) == set(src.previous_processes.values_list("code", flat=True))
    # roles
    assert sorted(Lane.objects.filter(process=new).values_list("name", "sub_job_family")) == sorted(
        Lane.objects.filter(process=src).values_list("name", "sub_job_family")
    )
    # model: a v1.0 To-Be draft with the new code in its ids, the new name on the pool
    v = ProcessVersion.objects.get(process=new, kind="To-Be")
    assert v.status == "Draft" and v.version == "1.0"
    assert SRC not in v.bpmn_xml and f'id="T-{NEW}-01"' in v.bpmn_xml and f'name="{body["name"]}"' in v.bpmn_xml
    # activities, details and tasks
    src_acts = {a.task_id.replace(SRC, NEW): a for a in Activity.objects.filter(process=src, in_current_model=True)}
    new_acts = {a.task_id: a for a in Activity.objects.filter(process=new, in_current_model=True)}
    assert set(src_acts) == set(new_acts)
    for tid, a in new_acts.items():
        s = src_acts[tid]
        assert (a.name, a.lane, a.description, a.sla, a.system, a.decision_point) == (
            s.name,
            s.lane,
            s.description,
            s.sla,
            s.system,
            s.decision_point,
        )
        assert list(a.tasks.order_by("order").values_list("description", flat=True)) == list(
            s.tasks.order_by("order").values_list("description", flat=True)
        )
        assert [t["description"] for t in bpmn_meta.read(v.bpmn_xml)[tid]["tasks"]] == list(
            a.tasks.order_by("order").values_list("description", flat=True)
        )
    # KPIs / SLAs, risks, documents
    assert new.measures.count() == src.measures.count() and new.risks.count() == src.risks.count()
    assert new.documents.count() == src.documents.count()
    # the source is untouched, and the copy is independent
    t = Task.objects.filter(activity__process=new).first()
    assert lead.patch(f"/api/v1/processes/tasks/{t.pk}/", {"description": "Changed in the copy"}, format="json").status_code == 200
    assert not Task.objects.filter(activity__process=src, description="Changed in the copy").exists()
    assert ProcessVersion.objects.filter(process=src).count() == 1


@pytest.mark.django_db
def test_copy_options_and_rules(lead, viewer):
    body = {"code": NEW, "name": "Lean copy", "parent": "ACM", "parts": {"measures": False, "risks": False, "links": False}}
    r = lead.post(f"/api/v1/processes/nodes/{SRC}/copy/", body, format="json")
    assert r.status_code == 201, r.content
    new = ProcessNode.objects.get(code=NEW)
    assert not new.measures.exists() and not new.risks.exists() and not new.next_processes.exists()
    assert new.activities.exists()
    # the code must be free and follow the rule; a sub-function is needed; viewers cannot copy
    again = lead.post(f"/api/v1/processes/nodes/{SRC}/copy/", body, format="json")
    assert again.status_code == 409 and again.json()["error"]["code"] == "code_taken"
    bad = lead.post(f"/api/v1/processes/nodes/{SRC}/copy/", {**body, "code": "X1"}, format="json")
    assert bad.status_code == 409 and bad.json()["error"]["code"] == "bad_code"
    assert (
        lead.post(f"/api/v1/processes/nodes/{SRC}/copy/", {**body, "code": "ACM-FIN-13-121", "parent": "FIN"}, format="json").status_code
        == 409
    )
    assert viewer.post(f"/api/v1/processes/nodes/{SRC}/copy/", {**body, "code": "ACM-FIN-13-122"}, format="json").status_code in (403, 409)
