"""Access matrix: Modeler / Approver / Viewer on the whole library, an L1 function or an L2 sub-function."""

import pytest

from apps.processes.models import AccessGrant, ProcessNode

PW = "Cost-Modeler-Passw0rd!"


def _codes(client):
    return {n["code"] for n in client.get("/api/v1/processes/nodes/tree/").json()}


@pytest.mark.django_db
def test_scoped_users_see_their_scope_and_ancestors(modeler, viewer_scm, viewer):
    assert _codes(modeler) == {"SCM", "PRO", "PRO-SCM-15-028", "PRO-SCM-15-030"}
    assert modeler.get("/api/v1/processes/nodes/CBC/").status_code == 404
    scm_subs = set(ProcessNode.objects.filter(parent__code="SCM").values_list("code", flat=True))
    assert _codes(viewer_scm) == {"SCM", *scm_subs, "PRO-SCM-15-028", "PRO-SCM-15-030"}
    assert len(scm_subs) == 11  # the Reference sheet: 11 SCM sub-functions
    assert len(_codes(viewer)) == 20 + 99 + 2 + 8  # global viewer: functions, sub-functions, demo and AP processes


@pytest.mark.django_db
def test_viewers_and_approvers_cannot_write(viewer, viewer_scm, approver_pro):
    for c in (viewer, viewer_scm, approver_pro):
        assert c.patch("/api/v1/processes/nodes/PRO-SCM-15-030/", {"description": "x"}, format="json").status_code == 403


@pytest.mark.django_db
def test_can_edit_flags(modeler):
    tree = {n["code"]: n for n in modeler.get("/api/v1/processes/nodes/tree/").json()}
    assert tree["PRO"]["can_edit"] and tree["PRO-SCM-15-030"]["can_edit"]
    assert not tree["SCM"]["can_edit"]


@pytest.mark.django_db
def test_modeler_adds_process_in_scope_only(modeler, construction_modeler):
    pro = ProcessNode.objects.get(code="PRO")
    r = modeler.post(
        "/api/v1/processes/nodes/",
        {"code": "PRO-SCM-15-031", "level": 3, "parent": pro.id, "name": "Manage Supplier Returns"},
        format="json",
    )
    assert r.status_code == 201, r.content
    assert modeler.get("/api/v1/processes/activities/", {"process__code": "PRO-SCM-15-031"}).json() == []  # no model yet
    d = modeler.post("/api/v1/processes/nodes/PRO-SCM-15-031/start-detailing/", {}, format="json")
    assert d.status_code == 201, d.content
    acts = modeler.get("/api/v1/processes/activities/", {"process__code": "PRO-SCM-15-031"}).json()
    assert [a["task_id"] for a in acts] == ["T-PRO-SCM-15-031-01"] and acts[0]["task_count"] == 0  # tasks are optional
    cbc = ProcessNode.objects.get(code="CBC")
    body = {"code": "CBC-CCL-01-001", "level": 3, "parent": cbc.id, "name": "Manage Cost Reports"}
    assert modeler.post("/api/v1/processes/nodes/", body, format="json").status_code == 403
    assert construction_modeler.post("/api/v1/processes/nodes/", body, format="json").status_code == 201


@pytest.mark.django_db
def test_modeler_cannot_edit_ancestors_or_delete_scope_root(modeler):
    assert modeler.patch("/api/v1/processes/nodes/SCM/", {"description": "x"}, format="json").status_code == 403
    assert modeler.patch("/api/v1/processes/nodes/PRO/", {"description": "Procurement ops"}, format="json").status_code == 200
    assert modeler.delete("/api/v1/processes/nodes/PRO/").status_code == 403


@pytest.mark.django_db
def test_new_nodes_inherit_access(admin_client, client_for):
    """A grant on a function covers sub-functions added later."""
    scm = ProcessNode.objects.get(code="SCM")
    assert (
        admin_client.post(
            "/api/v1/processes/nodes/", {"code": "WHX", "level": 2, "parent": scm.id, "name": "Warehousing X"}, format="json"
        ).status_code
        == 201
    )
    assert "WHX" in _codes(client_for("viewer.scm"))
    assert "WHX" not in _codes(client_for("modeler.procurement"))


@pytest.mark.django_db
def test_only_global_modelers_add_functions(modeler, lead, admin_client):
    body = {"code": "NEW", "level": 1, "name": "New Function", "number": 21}
    assert modeler.post("/api/v1/processes/nodes/", body, format="json").status_code == 403
    assert lead.post("/api/v1/processes/nodes/", body, format="json").status_code == 201
    assert admin_client.post("/api/v1/processes/nodes/", {**body, "code": "NEWX"}, format="json").status_code == 201


@pytest.mark.django_db
def test_delete_can_be_reserved_to_admins(lead, admin_client):
    pro = ProcessNode.objects.get(code="PRO")
    lead.post("/api/v1/processes/nodes/", {"code": "PRO-SCM-15-077", "level": 3, "parent": pro.id, "name": "Temp process"}, format="json")
    from apps.processes.models import ProcessVersion

    ProcessVersion.objects.filter(process__code="PRO-SCM-15-077").delete()
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["modelling"]["allow_modelers_to_delete"] = False
    assert admin_client.put("/api/v1/settings/", {"settings": s}, format="json").status_code == 200
    assert lead.delete("/api/v1/processes/nodes/PRO-SCM-15-077/").status_code == 403
    assert admin_client.delete("/api/v1/processes/nodes/PRO-SCM-15-077/").status_code == 204


@pytest.mark.django_db
def test_risks_respect_scope_and_reference_data(modeler, construction_modeler):
    p = ProcessNode.objects.get(code="PRO-SCM-15-030")
    body = {"process": p.id, "risk_id": "R-030-09", "title": "Late approval", "step": "T-030-02", "likelihood": 2, "impact": 3}
    assert construction_modeler.post("/api/v1/processes/risks/", body, format="json").status_code in (403, 400)
    assert modeler.post("/api/v1/processes/risks/", body, format="json").status_code == 201
    bad = modeler.post("/api/v1/processes/risks/", {**body, "risk_id": "R-030-10", "control_type": "Magic"}, format="json")
    assert bad.status_code == 400 and "control_type" in bad.json()["error"]["details"]


@pytest.mark.django_db
def test_node_validation_uses_settings_and_reference(lead, admin_client):
    pro = ProcessNode.objects.get(code="PRO")
    r = lead.post(
        "/api/v1/processes/nodes/",
        {"code": "bad code", "level": 3, "parent": pro.id, "name": "Valid name", "entities": ["MARS"]},
        format="json",
    )
    assert r.status_code == 400 and {"code", "entities"} <= set(r.json()["error"]["details"])
    url = "/api/v1/processes/nodes/PRO-SCM-15-030/"
    assert lead.patch(url, {"domains": ["XYZ"]}, format="json").status_code == 400
    assert lead.patch(url, {"systems": "Oracle Fusion Procurement, SAP"}, format="json").status_code == 400
    assert lead.patch(url, {"domains": ["COS"]}, format="json").status_code == 200
    # a new domain added as reference data becomes valid
    admin_client.post("/api/v1/reference/items/", {"category": "domain", "code": "DIG", "name": "Digital"}, format="json")
    assert lead.patch(url, {"domains": ["COS", "DIG"]}, format="json").status_code == 200
    # code rule comes from System settings
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["codes"]["process"] = r"P-\d{4}"
    s["codes"]["process_hint"] = "P-NNNN"
    assert admin_client.put("/api/v1/settings/", {"settings": s}, format="json").status_code == 200
    assert (
        lead.post(
            "/api/v1/processes/nodes/", {"code": "PRO-SCM-15-099", "level": 3, "parent": pro.id, "name": "Old style"}, format="json"
        ).status_code
        == 400
    )
    assert (
        lead.post(
            "/api/v1/processes/nodes/", {"code": "P-0001", "level": 3, "parent": pro.id, "name": "New style"}, format="json"
        ).status_code
        == 201
    )


@pytest.mark.django_db
def test_admin_manages_users_and_grants(admin_client, lead):
    r = admin_client.post(
        "/api/v1/auth/users/",
        {
            "username": "cost.team",
            "display_name": "Cost team",
            "password": PW,
            "grants_input": [{"role": "modeler", "scope": "CBC"}, {"role": "viewer", "scope": "SCM"}, {"role": "approver", "scope": None}],
        },
        format="json",
    )
    assert r.status_code == 201, r.content
    levels = {(g["role"], g["scope_level"]) for g in r.json()["grants"]}
    assert levels == {("modeler", "sub_function"), ("viewer", "function"), ("approver", "all")}
    uid = r.json()["id"]
    r = admin_client.patch(f"/api/v1/auth/users/{uid}/", {"grants_input": [{"role": "viewer", "scope": ""}]}, format="json")
    assert r.status_code == 200 and [g["scope_level"] for g in r.json()["grants"]] == ["all"]
    assert AccessGrant.objects.filter(user_id=uid).count() == 1
    bad = admin_client.post(
        "/api/v1/auth/users/",
        {"username": "x.y", "display_name": "x", "password": PW, "grants_input": [{"role": "modeler", "scope": "PRO-SCM-15-030"}]},
        format="json",
    )
    assert bad.status_code == 400  # processes are not a scope
    unknown = admin_client.post(
        "/api/v1/auth/users/",
        {"username": "x.z", "display_name": "x", "password": PW, "grants_input": [{"role": "modeler", "scope": "NOPE"}]},
        format="json",
    )
    assert unknown.status_code == 400
    assert lead.get("/api/v1/auth/users/").status_code == 403


@pytest.mark.django_db
def test_single_grant_and_node_access_list(admin_client, lead):
    r = admin_client.post("/api/v1/auth/grants/", {"user": "global.viewer", "role": "modeler", "scope": "CPM"}, format="json")
    assert r.status_code == 201, r.content
    who = admin_client.get("/api/v1/processes/nodes/CPM/access/").json()
    assert {w["user"] for w in who["modeler"]} >= {"global.viewer", "modeler.construction", "process.lead"}
    direct = next(w for w in who["modeler"] if w["user"] == "global.viewer")
    assert direct["inherited"] is False
    assert next(w for w in who["modeler"] if w["user"] == "modeler.construction")["inherited"] is True
    assert admin_client.delete(f"/api/v1/auth/grants/{r.json()['id']}/").status_code == 204
    assert lead.post("/api/v1/auth/grants/", {"user": "global.viewer", "role": "modeler", "scope": "CPM"}, format="json").status_code == 403


@pytest.mark.django_db
def test_me_lists_grants(modeler):
    me = modeler.get("/api/v1/auth/me/").json()
    assert me["can_model"] and not me["can_approve"] and not me["sees_all"]
    assert me["grants"][0]["path"] == "SCM › PRO" and me["grants"][0]["scope_level"] == "sub_function"


@pytest.mark.django_db
def test_reference_and_settings_admin_only(viewer, admin_client):
    assert viewer.get("/api/v1/reference/items/", {"category": "system"}).status_code == 200
    assert viewer.post("/api/v1/reference/items/", {"category": "system", "code": "SAP", "name": "SAP"}, format="json").status_code == 403
    assert viewer.get("/api/v1/settings/").status_code == 200
    assert viewer.put("/api/v1/settings/", {"settings": {}}, format="json").status_code == 403
    assert viewer.get("/api/v1/system-info/").status_code == 403
    info = admin_client.get("/api/v1/system-info/").json()
    assert info["counts"]["grants"] == 11 or info["counts"]["grants"] >= 9
    bad = admin_client.post("/api/v1/reference/items/", {"category": "system", "code": "bad code", "name": "x"}, format="json")
    assert bad.status_code == 400
    dup = admin_client.post("/api/v1/reference/items/", {"category": "domain", "code": "COS2", "name": "Corporate Support"}, format="json")
    assert dup.status_code == 400
    cats = admin_client.get("/api/v1/reference-categories/").json()
    assert {c["id"] for c in cats} >= {"system", "domain", "document_type"}
    assert not {"criticality", "department", "business_objective"} & {c["id"] for c in cats}
    bad_settings = admin_client.put("/api/v1/settings/", {"settings": {"approvals": {"submitter_may_choose": "moon"}}}, format="json")
    assert bad_settings.status_code == 400


@pytest.mark.django_db
def test_hcm_lists_admin_maintained(viewer, admin_client):
    assert viewer.post("/api/v1/hcm/business-units/", {"code": "NEW-BU", "name": "New BU"}, format="json").status_code == 403
    assert admin_client.post("/api/v1/hcm/business-units/", {"code": "NEW-BU", "name": "New BU"}, format="json").status_code == 201
