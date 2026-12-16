import pytest

from apps.processes import bpmn
from apps.processes.models import Activity

EVIL = """<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"><bpmn:process id="p"><bpmn:task id="t" name="&e;"/></bpmn:process></bpmn:definitions>"""


def test_bpmn_parser_blocks_xxe():
    with pytest.raises(bpmn.BpmnError):
        bpmn.parse(EVIL)


def test_bpmn_parser_requires_definitions():
    with pytest.raises(bpmn.BpmnError):
        bpmn.parse("<root/>")


@pytest.mark.django_db
def test_tree_and_detail(editor):
    tree = editor.get("/api/v1/processes/nodes/tree/").json()
    assert {n["code"] for n in tree} >= {"FIN", "ACM", "SCM", "PRO", "PRO-SCM-15-030", "PRO-SCM-15-028", "ACM-FIN-13-066"}
    assert not [n for n in tree if n["level"] == 0]  # no domain level
    assert {n["number"] for n in tree if n["level"] == 1} == set(range(1, 21))
    detail = editor.get("/api/v1/processes/nodes/PRO-SCM-15-030/").json()
    assert [p["code"] for p in detail["path"]] == ["SCM", "PRO"]
    assert detail["counts"]["activities"] >= 18


@pytest.mark.django_db
def test_activities_follow_approved_tobe(editor):
    acts = editor.get("/api/v1/processes/activities/", {"process__code": "PRO-SCM-15-030"}).json()
    ids = {a["task_id"] for a in acts}
    assert "T-030-16" in ids and "A-030-01" not in ids  # To-Be, not As-Is


@pytest.mark.django_db
def test_service_task_automation_is_locked(editor):
    a = Activity.objects.get(task_id="T-030-02")
    assert a.bpmn_type == "serviceTask" and a.automation == "Automated"
    r = editor.patch(f"/api/v1/processes/activities/{a.pk}/", {"automation": "Manual"}, format="json")
    assert r.status_code == 400


@pytest.mark.django_db
def test_lanes_map_to_sub_job_families(editor):
    lanes = {lk["name"]: lk for lk in editor.get("/api/v1/processes/lanes/", {"process__code": "PRO-SCM-15-028"}).json()}
    assert lanes["Procurement Operations & Sourcing"]["sub_job_family"] == "SCM-01"
    assert lanes["Supplier"]["is_external"] is True


@pytest.mark.django_db
def test_quality_sod(editor):
    q = editor.get("/api/v1/processes/nodes/PRO-SCM-15-030/quality/").json()
    assert {c["id"] for c in q} >= {"l3_profile", "l4_size", "l5_performer", "asis", "tobe", "sod"}
    sod = editor.get("/api/v1/processes/nodes/PRO-SCM-15-030/sod/").json()
    assert any(r["rule"].startswith("T-030-02") for r in sod)


@pytest.mark.django_db
def test_only_one_open_draft(editor):
    versions = editor.get("/api/v1/processes/versions/", {"process__code": "PRO-SCM-15-030", "kind": "To-Be", "status": "Approved"}).json()
    r = editor.post(f"/api/v1/processes/versions/{versions[0]['id']}/new-draft/", {}, format="json")
    assert r.status_code == 409  # 3.1 is already in review


@pytest.mark.django_db
def test_export_bpmn(editor):
    v = editor.get("/api/v1/processes/versions/", {"process__code": "PRO-SCM-15-028"}).json()[0]
    r = editor.get(f"/api/v1/processes/versions/{v['id']}/export/")
    assert r.status_code == 200 and b"bpmn:definitions" in r.content


@pytest.mark.django_db
def test_add_child_nodes_and_starter_model(editor):
    pro = editor.get("/api/v1/processes/nodes/PRO/").json()
    r = editor.post(
        "/api/v1/processes/nodes/",
        {"code": "PRO-SCM-15-031", "level": 3, "parent": pro["id"], "name": "Manage Supplier Returns"},
        format="json",
    )
    assert r.status_code == 201, r.content
    assert editor.get("/api/v1/processes/versions/", {"process__code": "PRO-SCM-15-031"}).json() == []
    tree = {n["code"]: n for n in editor.get("/api/v1/processes/nodes/tree/").json()}
    assert tree["PRO-SCM-15-031"]["detailed"] is False and tree["PRO-SCM-15-030"]["detailed"] is True
    d = editor.post(
        "/api/v1/processes/nodes/PRO-SCM-15-031/start-detailing/",
        {"role": "Buyer", "activity": "Receive the return request", "task": "Record the return reason"},
        format="json",
    )
    assert d.status_code == 201, d.content
    versions = editor.get("/api/v1/processes/versions/", {"process__code": "PRO-SCM-15-031"}).json()
    assert versions[0]["status"] == "Draft" and versions[0]["version"] == "1.0"
    acts = editor.get("/api/v1/processes/activities/", {"process__code": "PRO-SCM-15-031"}).json()
    assert [(a["name"], a["lane"], a["task_count"]) for a in acts] == [("Receive the return request", "Buyer", 1)]
    again = editor.post("/api/v1/processes/nodes/PRO-SCM-15-031/start-detailing/", {}, format="json")
    assert again.status_code == 409  # only once
    # wrong level under the parent is rejected
    bad = editor.post("/api/v1/processes/nodes/", {"code": "XX-1", "level": 2, "parent": pro["id"], "name": "x"}, format="json")
    assert bad.status_code == 400
    tree = {n["code"]: n for n in editor.get("/api/v1/processes/nodes/tree/").json()}
    assert tree["PRO"]["child_count"] == 3


@pytest.mark.django_db
def test_compare_versions(editor):
    vs = {
        f"{v['kind']} {v['version']}": v["id"]
        for v in editor.get("/api/v1/processes/versions/", {"process__code": "PRO-SCM-15-030"}).json()
    }
    d = editor.get("/api/v1/processes/versions/compare/", {"a": vs["As-Is 2.0"], "b": vs["To-Be 3.0"]}).json()
    assert d["added"] and d["removed"]


@pytest.mark.django_db
def test_overview_coverage_and_work(viewer, approver_pro):
    data = viewer.get("/api/v1/overview/").json()
    assert data["sees_all"] and data["nodes"] == {"1": 20, "2": 99, "3": 10}
    scm = next(d for d in data["functions"] if d["code"] == "SCM")
    assert scm["processes"] == 2 and scm["as_is"] == 2 and scm["to_be"] == 2
    fin = next(d for d in data["functions"] if d["code"] == "FIN")
    assert fin["processes"] == 8 and fin["to_be"] == 0
    journey = {j["name"]: j["count"] for j in data["journey"]}
    assert journey["In the index"] == 10 and journey["Detailing (L4 / L5)"] >= 10 and journey["Approved To-Be"] == 2
    assert fin["detailed"] == 8 and "waves" not in data and "domains" not in data
    assert data["approvals"]["pending"] == 1 and data["approvals"]["for_me"] == 0
    assert approver_pro.get("/api/v1/overview/").json()["approvals"]["for_me"] == 1


@pytest.mark.django_db
def test_process_index(viewer, viewer_scm, construction_modeler):
    rows = viewer.get("/api/v1/processes/nodes/index/").json()
    by = {r["code"]: r for r in rows}
    assert {c for c in by if c.startswith("PRO-")} == {"PRO-SCM-15-028", "PRO-SCM-15-030"}
    assert len([c for c in by if c.startswith("ACM-FIN-13-")]) == 8
    r = by["PRO-SCM-15-030"]
    assert r["function"]["code"] == "SCM" and r["function"]["number"] == 15 and r["sub_function"]["code"] == "PRO"
    assert r["domains"] == ["CSP", "PMS", "COS"] and r["entities"] == ["HLD", "ISB", "EQP", "PRD"]
    assert r["priority"]["percent"] is not None and "wave" not in r["priority"]
    assert r["state"] == "To-Be" and r["version"] == "v3.1" and r["doc_status"] == "In Review"
    assert r["models"]["as_is"]["version"] == "2.0" and r["models"]["to_be"]["version"] == "3.0"
    assert r["models"]["open"][0]["version"] == "3.1" and r["models"]["open"][0]["status"] == "In review"
    assert 0 <= r["main_data_complete"] <= 100
    assert len(viewer_scm.get("/api/v1/processes/nodes/index/").json()) == 2
    assert construction_modeler.get("/api/v1/processes/nodes/index/").json() == []


@pytest.mark.django_db
def test_node_detail_has_model_summary(viewer):
    d = viewer.get("/api/v1/processes/nodes/PRO-SCM-15-028/").json()
    assert d["models"]["as_is"]["version"] == "1.0" and d["models"]["to_be"]["version"] == "2.0"
    assert d["can_edit"] is False and d["can_delete"] is False
