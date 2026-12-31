"""Final L3 template and the modelling standard: L3 profile, scores, L4 attributes, L5 tasks, checks, change classes, Excel."""

import io

import pytest
from openpyxl import load_workbook

from apps.governance.models import ApprovalRequest
from apps.processes.models import Activity, ProcessMeasure, ProcessNode, ProcessVersion, Task


def _act(code, task_id):
    return Activity.objects.get(process__code=code, task_id=task_id)


@pytest.mark.django_db
def test_profile_blocks_and_stage(viewer):
    d = viewer.get("/api/v1/processes/nodes/PRO-SCM-15-028/").json()
    prof = d["profile"]
    assert [b["id"] for b in prof["blocks"]] == ["A", "B", "C", "D", "E", "F", "G", "H"]
    assert prof["total"] == 42 and not prof["missing_required"]  # the process profile
    assert prof["governance"]["state"] == "To-Be" and prof["governance"]["status"] == "Approved"
    assert d["priority"]["percent"] == 73.0 and "wave" not in d["priority"]
    assert d["links"]["next"] == [{"code": "PRO-SCM-15-030", "name": "Manage Purchase Order Lifecycle"}]
    assert d["stage"]["name"] == "Execute and monitor"
    assert d["counts"]["tasks"] >= 13
    d30 = viewer.get("/api/v1/processes/nodes/PRO-SCM-15-030/").json()
    assert d30["previous_processes"] == ["PRO-SCM-15-028"] and d30["stage"]["name"] == "Improve"


@pytest.mark.django_db
def test_checks_report_l3_l4_l5(viewer):
    checks = {c["id"]: c for c in viewer.get("/api/v1/processes/nodes/PRO-SCM-15-030/quality/").json()}
    assert checks["l4_size"]["ok"] is False and checks["l4_size"]["required"] and "19" in checks["l4_size"]["detail"]
    assert checks["l3_kpi"]["ok"] is True and checks["l3_scores"]["ok"] is True
    assert checks["l4_decisions"]["ok"] is True  # the paths are read from the gateways of the model
    assert {c["level"] for c in checks.values()} == {"L3", "L4", "L5", "Model"}
    ok28 = viewer.get("/api/v1/processes/nodes/PRO-SCM-15-028/quality/").json()
    assert all(c["ok"] for c in ok28 if c["required"])


@pytest.mark.django_db
def test_submit_blocked_by_standard_until_fixed(modeler, approver_pro):
    req = ApprovalRequest.objects.get(status="pending")
    assert modeler.post(f"/api/v1/governance/approvals/{req.pk}/withdraw/", {}, format="json").status_code == 200
    v = ProcessVersion.objects.get(pk=req.entity_pk)
    r = modeler.post(f"/api/v1/processes/versions/{v.pk}/submit/", {}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "standard_checks"
    failing = {c["id"] for c in r.json()["error"]["details"]["checks"]}
    assert "l4_size" in failing


@pytest.mark.django_db
def test_task_rules(modeler, construction_modeler):
    act = _act("PRO-SCM-15-030", "T-030-02")
    url = "/api/v1/processes/tasks/"
    base = {"activity": act.pk, "order": 5, "performer": "Buyer", "system_screen": "Oracle Fusion > Purchase Orders"}
    assert modeler.post(url, {**base, "description": "Click the release button"}, format="json").status_code == 400
    long = "Enter " + " ".join(["value"] * 30)
    assert modeler.post(url, {**base, "description": long}, format="json").status_code == 400
    r = modeler.post(url, {**base, "description": "Verify the agreed rate", "is_control": True}, format="json")
    assert r.status_code == 400 and "evidence_retained" in r.json()["error"]["details"]
    r = modeler.post(url, {**base, "description": "Obtain the release approval", "may_wait": True}, format="json")
    assert r.status_code == 400 and "escalation_rule" in r.json()["error"]["details"]
    ok = modeler.post(
        url,
        {**base, "description": "Verify the agreed rate", "is_control": True, "evidence_retained": "Approval log", "frequency": "Daily"},
        format="json",
    )
    assert ok.status_code == 201, ok.content
    assert ok.json()["sequence"] == "02.05"
    assert construction_modeler.post(url, {**base, "description": "Verify the agreed rate"}, format="json").status_code in (403, 404)
    ids = list(act.tasks.order_by("-order").values_list("id", flat=True))
    rr = modeler.post(f"{url}reorder/", {"activity": act.pk, "order": ids}, format="json")
    assert rr.status_code == 200 and rr.json()[0]["id"] == ids[0]


@pytest.mark.django_db
def test_activity_and_measure_rules(modeler):
    act = _act("PRO-SCM-15-030", "T-030-10")
    url = f"/api/v1/processes/activities/{act.pk}/"
    assert modeler.patch(url, {"control_point": "Check criticality"}, format="json").status_code == 400
    assert modeler.patch(url, {"decision_point": "Critical order"}, format="json").status_code == 400
    assert (
        modeler.patch(url, {"decision_point": "Is the order critical?", "decision_exits": ""}, format="json").status_code == 400
    )  # exits missing
    r = modeler.patch(
        url,
        {
            "decision_point": "Is the order critical?",
            "decision_exits": "Yes → 11; No → 12",
            "sla": "Same day",
            "handoff_to": "PRO-SCM-15-028",
        },
        format="json",
    )
    assert r.status_code == 200 and r.json()["handoff_to"] == "PRO-SCM-15-028" and r.json()["sequence"] == "12"
    p = ProcessNode.objects.get(code="PRO-SCM-15-030")
    bad = modeler.post("/api/v1/processes/measures/", {"process": p.pk, "kind": "KPI", "name": "OTD"}, format="json")
    assert bad.status_code == 400 and set(bad.json()["error"]["details"]) == {"target"}  # data source is optional
    sla = modeler.post("/api/v1/processes/measures/", {"process": p.pk, "kind": "SLA", "name": "Ack time"}, format="json")
    assert sla.status_code == 201


@pytest.mark.django_db
def test_l3_profile_rules(modeler):
    r = modeler.patch("/api/v1/processes/nodes/PRO-SCM-15-030/", {"sme": "Head of Procurement Operations"}, format="json")
    assert r.status_code == 400 and "sme" in r.json()["error"]["details"]  # SME and owner must differ
    r = modeler.patch("/api/v1/processes/nodes/PRO-SCM-15-030/", {"delivery_location": "Moon base"}, format="json")
    assert r.status_code == 400
    r = modeler.patch("/api/v1/processes/nodes/PRO-SCM-15-030/", {"automation_level": "Magic"}, format="json")
    assert r.status_code == 400
    r = modeler.patch("/api/v1/processes/nodes/PRO-SCM-15-030/", {"next_processes": ["PRO-SCM-15-030"]}, format="json")
    assert r.status_code == 400
    r = modeler.patch(
        "/api/v1/processes/nodes/PRO-SCM-15-030/",
        {"next_processes": ["PRO-SCM-15-028"], "scope_exclusion": "In: requisition. Out: payment."},
        format="json",
    )
    assert r.status_code == 200 and r.json()["next_processes"] == ["PRO-SCM-15-028"]
    r = modeler.patch("/api/v1/processes/nodes/PRO-SCM-15-028/", {"previous_input": ["PRO-SCM-15-030"]}, format="json")
    assert r.status_code == 200 and r.json()["previous_processes"] == ["PRO-SCM-15-030"]


@pytest.mark.django_db
def test_change_class_selects_chain(lead, admin_client):
    p = ProcessNode.objects.get(code="PRO-SCM-15-028")
    v = ProcessVersion.objects.get(process=p, kind="To-Be", status="Approved")
    draft = lead.post(f"/api/v1/processes/versions/{v.pk}/new-draft/", {}, format="json").json()
    r = lead.post(f"/api/v1/processes/versions/{draft['id']}/submit/", {"change_class": "editorial"}, format="json")
    assert r.status_code == 201, r.content
    req = ApprovalRequest.objects.get(process_code="PRO-SCM-15-028", status="pending")
    assert req.change_class == "editorial" and [s.level for s in req.steps.all()] == ["sub_function"]
    lead.post(f"/api/v1/governance/approvals/{req.pk}/withdraw/", {}, format="json")
    r = lead.post(f"/api/v1/processes/versions/{draft['id']}/submit/", {"change_class": "structural"}, format="json")
    req = ApprovalRequest.objects.get(process_code="PRO-SCM-15-028", status="pending")
    assert [(s.level, s.status) for s in req.steps.order_by("order")] == [
        ("sub_function", "pending"),
        ("function", "waiting"),
        ("all", "waiting"),
    ]
    assert lead.post(f"/api/v1/processes/versions/{draft['id']}/submit/", {"change_class": "huge"}, format="json").status_code == 409


@pytest.mark.django_db
def test_workbook_round_trip(modeler):
    r = modeler.get("/api/v1/processes/workbook/", {"process": "PRO-SCM-15-028"})
    assert r.status_code == 200
    wb = load_workbook(io.BytesIO(r.content))
    assert wb.sheetnames == [
        "Read Me",
        "Processes",
        "L4 Activities",
        "L5 Tasks",
        "L3 Checklist",
        "Reference",
        "Scoring Criteria",
        "Lists",
        "Dictionary",
    ]
    l3 = wb["Processes"]
    heads = {c.value: c.column for c in l3[1] if c.value}
    assert l3.cell(3, heads["Process ID (Code)"]).value == "Required" and l3.cell(3, heads["Scope & Exclusion"]).value == "Recommended"
    assert l3.cell(6, heads["Process ID (Code)"]).value == "PRO-SCM-15-028"
    assert str(l3.cell(6, heads["Prioritization Score (Weighted)"]).value).startswith("=IF(COUNT(")
    l3.cell(6, heads["Policies and Regulations"]).value = "DoA Procurement"
    l3.cell(6, heads["Applicable Domain"]).value = "Construction Support (CSP); Corporate Support (COS)"
    l3.cell(6, heads["Executing Systems"]).value = "fusion, Supplier Portal"  # matched to the systems list
    l3.cell(6, heads["Financial Impact (15%)"]).value = 5
    # a new process in the same register
    for k, v in {
        "Process ID (Code)": "PRO-SCM-15-050",
        "Standard Process Name": "Manage Supplier Returns",
        "Sub-Function": "PRO - Procurement Operations",
        "Process Owner": "Head of Procurement Operations",
        "KPIs": "Return cycle time <= 5 days",
        "Applicable Entities": "ISB, EQP",
        "Applicable in Projects": "Yes",
        "Previous Process": "PRO-SCM-15-030",
    }.items():
        l3.cell(7, heads[k]).value = v
    l5 = wb["L5 Tasks"]
    h5 = [c.value for c in l5[1]]
    first = next(row for row in l5.iter_rows(min_row=3) if row[1].value == "T-028-01")
    first[h5.index("Task Description")].value = "Review the sourcing need against the approved category plan"
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    buf.name = "register.xlsx"
    res = modeler.post("/api/v1/processes/workbook/", {"file": buf}, format="multipart")
    assert res.status_code == 200, res.content
    out = res.json()
    assert out["updated"]["tasks"] >= 13 and out["updated"]["processes"] == 1 and out["created"]["processes"] == 1
    assert Task.objects.filter(activity__task_id="T-028-01", description__contains="approved category plan").exists()
    p = ProcessNode.objects.get(code="PRO-SCM-15-028")
    assert p.policies == "DoA Procurement" and p.domains == ["CSP", "COS"] and p.scores["financial_impact"] == 5
    assert p.systems == "Oracle Fusion, Supplier Portal"
    assert ProcessMeasure.objects.filter(process__code="PRO-SCM-15-028").count() == 3  # unchanged KPI text kept
    new = ProcessNode.objects.get(code="PRO-SCM-15-050")
    assert new.parent.code == "PRO" and new.entities == ["ISB", "EQP"] and new.in_projects is True
    assert [m.target for m in new.measures.all()] == ["<= 5 days"] and list(new.previous_processes.values_list("code", flat=True)) == [
        "PRO-SCM-15-030"
    ]
    assert new.versions.count() == 0  # detailing starts on request


@pytest.mark.django_db
def test_workbook_errors_roll_back(modeler, construction_modeler):
    r = modeler.get("/api/v1/processes/workbook/", {"process": "PRO-SCM-15-028"})
    wb = load_workbook(io.BytesIO(r.content))
    l5 = wb["L5 Tasks"]
    heads = [c.value for c in l5[1]]
    row = list(l5.iter_rows(min_row=3))[0]
    row[heads.index("Task Description")].value = "Click save"
    before = Task.objects.filter(activity__process__code="PRO-SCM-15-028").count()
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    buf.name = "bad.xlsx"
    res = modeler.post("/api/v1/processes/workbook/", {"file": buf}, format="multipart")
    assert res.status_code == 400 and res.json()["errors"][0]["sheet"] == "L5 Tasks"
    assert Task.objects.filter(activity__process__code="PRO-SCM-15-028").count() == before
    buf.seek(0)
    res = construction_modeler.post("/api/v1/processes/workbook/", {"file": buf}, format="multipart")
    assert res.status_code == 400 and "no Modeler access" in res.json()["errors"][0]["message"]


@pytest.mark.django_db
def test_standard_settings_validation(admin_client):
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["standard"]["activities_min"] = 20
    assert admin_client.put("/api/v1/settings/", {"settings": s}, format="json").status_code == 400
    s["standard"]["activities_min"] = 3
    s["documents"]["sop_layouts"] = ["fancy"]
    assert admin_client.put("/api/v1/settings/", {"settings": s}, format="json").status_code == 400


@pytest.mark.django_db
def test_lanes_add_rename_remove(modeler, viewer):
    from apps.processes.models import Lane

    p = ProcessNode.objects.get(code="PRO-SCM-15-028")
    r = modeler.post("/api/v1/processes/lanes/", {"process": p.pk, "name": "Legal Advisor", "sub_job_family": "SCM-01"}, format="json")
    assert r.status_code == 201, r.content
    assert modeler.post("/api/v1/processes/lanes/", {"process": p.pk, "name": "legal advisor"}, format="json").status_code == 400
    assert viewer.post("/api/v1/processes/lanes/", {"process": p.pk, "name": "X Role"}, format="json").status_code == 403
    lane = Lane.objects.get(process=p, name="Technical Engineering")
    rr = modeler.patch(f"/api/v1/processes/lanes/{lane.pk}/", {"name": "Technical Evaluation Team"}, format="json")
    assert rr.status_code == 200
    assert _act("PRO-SCM-15-028", "T-028-05").lane == "Technical Evaluation Team"
    assert modeler.delete(f"/api/v1/processes/lanes/{lane.pk}/").status_code == 409  # still has activities
    assert modeler.delete(f"/api/v1/processes/lanes/{r.json()['id']}/").status_code == 204


@pytest.mark.django_db
def test_prioritization_scores(modeler, viewer):
    url = "/api/v1/processes/nodes/PRO-SCM-15-030/"
    assert modeler.patch(url, {"scores": {"business_impact": 6}}, format="json").status_code == 400
    assert modeler.patch(url, {"scores": {"moonshot": 3}}, format="json").status_code == 400
    r = modeler.patch(url, {"scores": {"business_impact": 5, "financial_impact": 5}}, format="json")
    assert r.status_code == 200 and r.json()["priority"] == {"percent": None, "so_far": 30.0, "scored": 2, "total": 10}
    full = dict.fromkeys(
        (
            "business_impact",
            "financial_impact",
            "control_compliance",
            "frequency",
            "volume",
            "manual_effort",
            "system_enablement",
            "automation_potential",
            "data_quality",
            "integration_simplicity",
        ),
        2,
    )
    r = modeler.patch(url, {"scores": full}, format="json")
    assert r.json()["priority"]["percent"] == 40.0
    r = modeler.patch(url, {"scores": {**full, "business_impact": 1}}, format="json")
    assert r.json()["priority"]["percent"] == 37.0
    tpl = viewer.get("/api/v1/processes/nodes/l3-template/").json()
    assert len(tpl["criteria"]) == 10 and round(sum(c["weight"] for c in tpl["criteria"]), 6) == 1
    assert len(tpl["attributes"]) == 42 and tpl["choices"]["automation_level"][1] == "Partially Automated"
    ov = viewer.get("/api/v1/overview/").json()
    assert sum(s["count"] for s in ov["stages"]) == 9 and ov["tasks"] > 0
