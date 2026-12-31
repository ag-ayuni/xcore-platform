"""Multi-level approval chain: sub-function → function (System settings), maker-checker, rejection."""

import pytest

from apps.core.models import AuditEntry
from apps.governance.models import ApprovalRequest
from apps.processes.models import Activity, ProcessNode, ProcessVersion


def _req():
    return ApprovalRequest.objects.get(entity_type="process_version", status="pending")


def _url(req, action):
    return f"/api/v1/governance/approvals/{req.pk}/{action}/"


@pytest.mark.django_db
def test_chain_built_from_settings(viewer):
    req = _req()
    data = viewer.get(f"/api/v1/governance/approvals/{req.pk}/").json()
    assert [(s["level"], s["status"]) for s in data["steps"]] == [("sub_function", "pending"), ("function", "waiting")]
    assert data["current_step"] == 1 and "PRO" in data["steps"][0]["scope_label"]
    assert data["can_decide"] is False


@pytest.mark.django_db
def test_two_step_approval_retires_previous_and_syncs(approver_pro, approver_scm):
    req = _req()
    # function approver must wait for the sub-function step
    assert approver_scm.post(_url(req, "approve"), {}, format="json").status_code == 409
    assert approver_pro.post(_url(req, "approve"), {"comment": "ok"}, format="json").status_code == 200
    assert ProcessVersion.objects.get(process__code="PRO-SCM-15-030", kind="To-Be", version="3.1").status == "In review"
    assert approver_pro.post(_url(req, "approve"), {}, format="json").status_code == 409  # not on SCM step
    r = approver_scm.post(_url(req, "approve"), {"comment": "ok"}, format="json")
    assert r.status_code == 200, r.content
    v31 = ProcessVersion.objects.get(process__code="PRO-SCM-15-030", kind="To-Be", version="3.1")
    v30 = ProcessVersion.objects.get(process__code="PRO-SCM-15-030", kind="To-Be", version="3.0")
    assert v31.status == "Approved" and v30.status == "Retired"
    assert Activity.objects.filter(process__code="PRO-SCM-15-030", in_current_model=True).exists()
    assert ApprovalRequest.objects.get(pk=req.pk).status == "approved"


@pytest.mark.django_db
def test_for_me_lists_only_decidable(approver_pro, approver_scm, viewer):
    assert len(approver_pro.get("/api/v1/governance/approvals/", {"for_me": 1}).json()) == 1
    assert approver_scm.get("/api/v1/governance/approvals/", {"for_me": 1}).json() == []
    assert viewer.get("/api/v1/governance/approvals/", {"for_me": 1}).json() == []


@pytest.mark.django_db
def test_global_approver_can_act_and_distinct_per_step(lead):
    req = _req()
    assert lead.post(_url(req, "approve"), {}, format="json").status_code == 200
    # same person cannot approve two steps of the same request
    assert lead.post(_url(req, "approve"), {}, format="json").status_code == 409


@pytest.mark.django_db
def test_maker_cannot_check(lead, client_for):
    p = ProcessNode.objects.get(code="PRO-SCM-15-028")
    v = ProcessVersion.objects.get(process=p, kind="To-Be", status="Approved")
    r = lead.post(f"/api/v1/processes/versions/{v.pk}/new-draft/", {}, format="json")
    assert r.status_code == 201, r.content
    assert lead.post(f"/api/v1/processes/versions/{r.json()['id']}/submit/", {"comment": "go"}, format="json").status_code in (200, 201)
    req = ApprovalRequest.objects.get(process_code="PRO-SCM-15-028", status="pending")
    assert lead.post(_url(req, "approve"), {}, format="json").status_code == 409
    assert client_for("approver.procurement").post(_url(req, "approve"), {}, format="json").status_code == 200


@pytest.mark.django_db
def test_reject_needs_reason_and_returns_to_draft(approver_pro):
    req = _req()
    assert approver_pro.post(_url(req, "reject"), {}, format="json").status_code == 409
    assert approver_pro.post(_url(req, "reject"), {"comment": "lanes incomplete"}, format="json").status_code == 200
    assert ProcessVersion.objects.get(pk=req.entity_pk).status == "Draft"
    statuses = {s.level: s.status for s in ApprovalRequest.objects.get(pk=req.pk).steps.all()}
    assert statuses == {"sub_function": "rejected", "function": "cancelled"}


@pytest.mark.django_db
def test_levels_without_approver_are_skipped(admin_client, lead, client_for):
    """Construction: approver on CCL (function) only; the CBC sub-function step is skipped."""
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["standard"]["enforce_on_submit"] = False
    assert admin_client.put("/api/v1/settings/", {"settings": s}, format="json").status_code == 200
    cbc = ProcessNode.objects.get(code="CBC")
    r = client_for("modeler.construction").post(
        "/api/v1/processes/nodes/",
        {
            "code": "CBC-CCL-01-002",
            "level": 3,
            "parent": cbc.id,
            "name": "Manage Cost Reports",
            "owner": "Cost Control Group Leader",
            "sme": "Senior Cost Engineer",
            "start_trigger": "Month end",
            "outcome": "Cost report issued",
            "description": "Monthly cost report.",
            "previous_note": "None",
            "next_note": "None",
            "job_family": "Project Control",
            "sub_job_family": "Cost Control",
            "entities": ["ISB"],
            "domains": ["CSP"],
            "in_projects": True,
            "delivery_location": "Onshore",
            "systems": "Oracle Fusion PPM",
            "automation_level": "Partially Automated",
            "scores": dict.fromkeys(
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
                3,
            ),
        },
        format="json",
    )
    assert r.status_code == 201, r.content
    started = client_for("modeler.construction").post("/api/v1/processes/nodes/CBC-CCL-01-002/start-detailing/", {}, format="json")
    assert started.status_code == 201, started.content
    v = ProcessVersion.objects.get(process__code="CBC-CCL-01-002")
    s = client_for("modeler.construction").post(f"/api/v1/processes/versions/{v.pk}/submit/", {}, format="json")
    assert s.status_code == 409 and "KPIs" in s.json()["error"]["message"]  # L3 profile still needs a KPI
    from apps.processes.models import ProcessMeasure

    ProcessMeasure.objects.create(process=v.process, name="Report on time", target="100 %", data_source="Fusion PPM")
    s = client_for("modeler.construction").post(f"/api/v1/processes/versions/{v.pk}/submit/", {}, format="json")
    assert s.status_code in (200, 201), s.content
    req = ApprovalRequest.objects.get(process_code="CBC-CCL-01-002")
    assert [(x.level, x.status) for x in req.steps.order_by("order")] == [("sub_function", "skipped"), ("function", "pending")]
    assert client_for("approver.construction").post(_url(req, "approve"), {}, format="json").status_code == 200
    assert ProcessVersion.objects.get(pk=v.pk).status == "Approved"


@pytest.mark.django_db
def test_incomplete_main_data_blocks_submit(lead):
    pro = ProcessNode.objects.get(code="PRO")
    lead.post("/api/v1/processes/nodes/", {"code": "PRO-SCM-15-040", "level": 3, "parent": pro.id, "name": "Thin process"}, format="json")
    lead.post("/api/v1/processes/nodes/PRO-SCM-15-040/start-detailing/", {}, format="json")
    v = ProcessVersion.objects.get(process__code="PRO-SCM-15-040")
    r = lead.post(f"/api/v1/processes/versions/{v.pk}/submit/", {}, format="json")
    assert r.status_code == 409 and "Process Owner" in r.json()["error"]["message"]


@pytest.mark.django_db
def test_approval_context_and_stats(approver_pro):
    req = _req()
    ctx = approver_pro.get(_url(req, "context")).json()
    assert ctx["version"]["label"] == "To-Be v3.1"
    assert ctx["diff"]["base"]["label"] == "To-Be v3.0"
    stats = approver_pro.get("/api/v1/governance/approvals/stats/").json()
    assert stats["by_status"]["pending"] == 1 and stats["for_me"] == 1


@pytest.mark.django_db
def test_audit_trail_sorts_on_the_server(admin_client):
    AuditEntry.objects.bulk_create(
        AuditEntry(actor_label=who, action="update", entity_type="process", entity_id=str(i), summary=f"Orderprobe {i}")
        for i, who in enumerate(["Zain", "Adam", "Maya"] * 4)
    )

    def page(n, **query):
        return admin_client.get("/api/v1/governance/audit/", {"page": n, "page_size": 5, "action": "update", **query}).json()["results"]

    names = [r["actor_label"] for n in (1, 2) for r in page(n, ordering="actor_label", search="Orderprobe")]
    assert names == sorted(names) and names[0] == "Adam"
    assert page(1, ordering="-actor_label", search="Orderprobe")[0]["actor_label"] == "Zain"
    # equal values: no entry twice, none left out
    ids = [r["id"] for n in (1, 2, 3) for r in page(n, ordering="action", search="Orderprobe")]
    assert len(ids) == len(set(ids)) == 12
    # a field that is not offered changes nothing
    assert page(1, ordering="changes") == page(1)
