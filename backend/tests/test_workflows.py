"""Approval workflows: chosen by the submitter, set by administrators, and always with somebody who can decide."""

import pytest

from apps.accounts.models import User
from apps.governance.models import ApprovalRequest, ApprovalWorkflow
from apps.processes.models import AccessGrant, ProcessNode, ProcessVersion

P = "PRO-SCM-15-028"
API = "/api/v1/governance"


def step(level, **more):
    return {"level": level, "name": "", "people": [], "rule": "one", "due_days": None, **more}


def person(username, role="approver", node=None):
    u = User.objects.create_user(username, password="Test-Passw0rd-123!", display_name=username.title())
    if role:
        AccessGrant.objects.create(user=u, role=role, node=ProcessNode.objects.get(code=node) if node else None)
    return u


def flow(admin_client, name, steps, **more):
    r = admin_client.post(f"{API}/workflows/", {"name": name, "steps": steps, **more}, format="json")
    assert r.status_code == 201, r.content
    return r.json()


@pytest.fixture
def draft(modeler):
    v = ProcessVersion.objects.get(process__code=P, kind="To-Be", status="Approved")
    return modeler.post(f"/api/v1/processes/versions/{v.pk}/new-draft/", {}, format="json").json()["id"]


def submit(client, draft, **data):
    return client.post(f"/api/v1/processes/versions/{draft}/submit/", data, format="json")


def options(client, draft, cls="major"):
    r = client.get(f"{API}/workflows/options/?version={draft}&change_class={cls}")
    assert r.status_code == 200, r.content
    return r.json()


@pytest.mark.django_db
def test_settings_of_earlier_versions_become_workflows(viewer):
    rows = {w["name"]: w for w in viewer.get(f"{API}/workflows/").json()}
    assert set(rows) == {"Short approval", "Standard approval", "Full approval"}
    assert rows["Standard approval"]["is_default"] and rows["Short approval"]["change_classes"] == ["editorial", "minor"]
    assert [s["level"] for s in rows["Full approval"]["steps"]] == ["sub_function", "function", "all"]


@pytest.mark.django_db
def test_only_administrators_keep_workflows(modeler, viewer, admin_client):
    body = {"name": "Mine", "steps": [step("any")]}
    pk = ApprovalWorkflow.objects.first().pk
    for c in (modeler, viewer):
        assert c.post(f"{API}/workflows/", body, format="json").status_code == 403
        assert c.patch(f"{API}/workflows/{pk}/", {"name": "x"}, format="json").status_code == 403
        assert c.delete(f"{API}/workflows/{pk}/").status_code == 403
        assert c.get(f"{API}/workflows/people/").status_code == 403
        assert c.post(f"{API}/workflows/preview/", {"process": P, "steps": [step("any")]}, format="json").status_code == 403
    assert admin_client.post(f"{API}/workflows/", body, format="json").status_code == 201


@pytest.mark.django_db
@pytest.mark.parametrize(
    "steps",
    [
        [],
        "x",
        [step("moon")],
        [step("domain")],
        [step("function"), step("function")],
        [step("people")],
        [step("people", people=[999999])],
        [step("people", people=["1; drop table"])],
        [step("function", due_days=0)],
        [step("function", due_days=True)],
        [step("any")] * 11,
    ],
)
def test_wrong_steps_are_refused(admin_client, steps):
    assert admin_client.post(f"{API}/workflows/", {"name": "Bad", "steps": steps}, format="json").status_code == 400


@pytest.mark.django_db
def test_there_is_always_exactly_one_active_default(admin_client):
    d = ApprovalWorkflow.objects.get(is_default=True)
    assert admin_client.delete(f"{API}/workflows/{d.pk}/").status_code == 409
    assert admin_client.patch(f"{API}/workflows/{d.pk}/", {"is_active": False}, format="json").status_code == 400
    assert admin_client.patch(f"{API}/workflows/{d.pk}/", {"is_default": False}, format="json").status_code == 400
    new = flow(admin_client, "New default", [step("any")], is_default=True)
    assert list(ApprovalWorkflow.objects.filter(is_default=True).values_list("pk", flat=True)) == [new["id"]]
    assert admin_client.delete(f"{API}/workflows/{d.pk}/").status_code == 204
    assert admin_client.post(f"{API}/workflows/", {"name": "new DEFAULT", "steps": [step("any")]}, format="json").status_code == 400


@pytest.mark.django_db
def test_the_submitter_chooses_and_the_chosen_workflow_runs(modeler, admin_client, draft, client_for):
    quality = person("quality", "viewer")
    w = flow(admin_client, "Quality first", [step("people", name="Quality review", people=[quality.pk], due_days=2), step("sub_function")])
    got = options(modeler, draft)
    assert [o["name"] for o in got["options"]] == ["Standard approval", "Quality first"] and got["may_choose"]
    assert got["options"][1]["steps"][0]["people"] == ["Quality"]
    assert submit(modeler, draft, workflow=w["id"], change_class="major").status_code == 201
    req = ApprovalRequest.objects.get(process_code=P, status="pending")
    assert req.workflow_name == "Quality first"
    row = modeler.get(f"{API}/approvals/{req.pk}/").json()
    assert row["waiting_for"] == ["Quality"] and row["steps"][0]["name"] == "Quality review" and not row["can_decide"]
    # a viewer who is named may decide this step, and only this one
    q = client_for("quality")
    r = q.post(f"{API}/approvals/{req.pk}/approve/", {"comment": "Fine"}, format="json")
    assert r.status_code == 200, r.content
    assert r.json()["current_step"] == 2 and not r.json()["can_decide"]
    assert q.post(f"{API}/approvals/{req.pk}/approve/", {}, format="json").status_code == 409
    assert client_for("approver.procurement").post(f"{API}/approvals/{req.pk}/approve/", {}, format="json").status_code == 200
    assert ProcessVersion.objects.get(pk=draft).status == "Approved"


@pytest.mark.django_db
def test_a_workflow_that_does_not_fit_cannot_be_forced(modeler, admin_client, draft):
    short = ApprovalWorkflow.objects.get(name="Short approval")
    assert submit(modeler, draft, workflow=short.pk, change_class="major").status_code == 409
    assert submit(modeler, draft, workflow="abc", change_class="major").status_code == 409
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["approvals"]["submitter_may_choose"] = False
    assert admin_client.put("/api/v1/settings/", {"settings": s}, format="json").status_code == 200
    other = flow(admin_client, "Other", [step("any")])
    assert [o["name"] for o in options(modeler, draft)["options"]] == ["Standard approval"]
    assert submit(modeler, draft, workflow=other["id"], change_class="major").status_code == 409


@pytest.mark.django_db
def test_the_closest_scope_wins(modeler, admin_client, draft):
    flow(admin_client, "Supply chain", [step("function")], nodes=["SCM"])
    assert [o["name"] for o in options(modeler, draft)["options"]] == ["Supply chain"]
    flow(admin_client, "This process", [step("any")], nodes=[P])
    flow(admin_client, "Finance", [step("function")], nodes=["FIN"])
    flow(admin_client, "As-Is only", [step("any")], nodes=[P], kinds=["As-Is"])
    assert [o["name"] for o in options(modeler, draft)["options"]] == ["This process"]
    assert submit(modeler, draft, workflow=ApprovalWorkflow.objects.get(name="Standard approval").pk).status_code == 409


@pytest.mark.django_db
def test_everybody_named_must_approve(modeler, admin_client, draft, client_for):
    a, b = person("anna", "viewer"), person("ben", "viewer")
    w = flow(admin_client, "Committee", [step("people", name="Committee", people=[a.pk, b.pk], rule="all")])
    assert submit(modeler, draft, workflow=w["id"]).status_code == 201
    req = ApprovalRequest.objects.get(process_code=P, status="pending")
    url = f"{API}/approvals/{req.pk}"
    r = client_for("anna").post(f"{url}/approve/", {"comment": "ok"}, format="json").json()
    assert r["status"] == "pending" and r["waiting_for"] == ["Ben"] and [v["label"] for v in r["steps"][0]["votes"]] == ["Anna"]
    assert client_for("anna").post(f"{url}/approve/", {}, format="json").status_code == 409  # not twice
    r = client_for("ben").post(f"{url}/reject/", {"comment": "No"}, format="json").json()
    assert r["status"] == "rejected" and ProcessVersion.objects.get(pk=draft).status == "Draft"
    # again, and both approve
    submit(modeler, draft, workflow=w["id"])
    req = ApprovalRequest.objects.get(process_code=P, status="pending")
    for n in ("ben", "anna"):
        r = client_for(n).post(f"{API}/approvals/{req.pk}/approve/", {}, format="json")
    assert r.json()["status"] == "approved" and ProcessVersion.objects.get(pk=draft).status == "Approved"


@pytest.mark.django_db
def test_a_workflow_never_gives_access(modeler, admin_client, draft, client_for):
    """A named person who cannot see the process is not asked and cannot decide."""
    x = person("outsider", "viewer", "FIN")
    w = flow(admin_client, "Outsider", [step("people", people=[x.pk]), step("sub_function")])
    o = next(o for o in options(modeler, draft)["options"] if o["name"] == "Outsider")
    assert o["steps"][0]["skipped"] and not o["blocked"]
    submit(modeler, draft, workflow=w["id"])
    req = ApprovalRequest.objects.get(process_code=P, status="pending")
    assert client_for("outsider").get(f"{API}/approvals/{req.pk}/").status_code == 404
    assert client_for("outsider").post(f"{API}/approvals/{req.pk}/approve/", {}, format="json").status_code in (403, 404)


@pytest.mark.django_db
def test_a_step_without_approver_stops_the_submission_when_skipping_is_off(modeler, admin_client, draft):
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["approvals"]["skip_levels_without_approver"] = False
    admin_client.put("/api/v1/settings/", {"settings": s}, format="json")
    AccessGrant.objects.filter(role="approver", node__code="SCM").delete()
    assert options(modeler, draft)["options"][0]["blocked"]
    r = submit(modeler, draft, change_class="major")
    assert r.status_code == 409 and "Nobody can decide" in r.json()["error"]["message"]
    assert ProcessVersion.objects.get(pk=draft).status == "Draft"  # nothing half done


@pytest.mark.django_db
def test_two_steps_with_the_same_single_person_are_caught_before_submitting(modeler, admin_client, draft):
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["approvals"]["global_approvers_can_act_on_any_step"] = False
    admin_client.put("/api/v1/settings/", {"settings": s}, format="json")
    solo = person("solo", "viewer")
    w = flow(admin_client, "Twice", [step("people", name="A", people=[solo.pk]), step("people", name="B", people=[solo.pk])])
    r = submit(modeler, draft, workflow=w["id"])
    assert r.status_code == 409 and "different person" in r.json()["error"]["message"]
    s["approvals"]["distinct_approver_per_step"] = False
    admin_client.put("/api/v1/settings/", {"settings": s}, format="json")
    assert submit(modeler, draft, workflow=w["id"]).status_code == 201


@pytest.mark.django_db
def test_changing_a_workflow_leaves_requests_under_way_alone(modeler, admin_client, draft):
    w = ApprovalWorkflow.objects.get(name="Standard approval")
    submit(modeler, draft, change_class="major")
    req = ApprovalRequest.objects.get(process_code=P, status="pending")
    admin_client.patch(f"{API}/workflows/{w.pk}/", {"name": "Renamed", "steps": [step("any")]}, format="json")
    row = modeler.get(f"{API}/approvals/{req.pk}/").json()
    assert row["workflow_name"] == "Standard approval" and [s["level"] for s in row["steps"]] == ["sub_function", "function"]
    assert next(x for x in admin_client.get(f"{API}/workflows/").json() if x["id"] == w.pk)["pending"] >= 1


@pytest.mark.django_db
def test_options_and_preview_do_not_show_what_the_caller_may_not_change(viewer, construction_modeler, admin_client, draft):
    assert viewer.get(f"{API}/workflows/options/?version={draft}").status_code == 403
    assert construction_modeler.get(f"{API}/workflows/options/?version={draft}").status_code in (403, 404, 409)
    r = admin_client.post(f"{API}/workflows/preview/", {"process": P, "steps": [step("sub_function")]}, format="json")
    assert r.status_code == 200 and r.json()["steps"][0]["people"]


@pytest.mark.django_db
def test_the_queue_does_not_get_slower_with_every_request(modeler, admin_client, django_assert_max_num_queries):
    nodes = ProcessNode.objects.filter(level=3)[:40]
    for n in nodes:
        r = ApprovalRequest.objects.create(
            entity_type="process_version", entity_pk=100000 + n.pk, entity_label="x", process_code=n.code, title="t"
        )
        r.steps.create(order=1, level="any", scope_node=n, status="pending")
    with django_assert_max_num_queries(12):
        assert len(admin_client.get(f"{API}/approvals/").json()) > 5
    with django_assert_max_num_queries(12):
        admin_client.get(f"{API}/approvals/stats/")


@pytest.mark.django_db
def test_who_is_asked_leaves_out_those_who_approved_before(modeler, admin_client, draft, client_for):
    """The only approver of the sub-function also sits in the committee: a stand-in decides the second step."""
    only = User.objects.get(username="approver.procurement")
    w = flow(admin_client, "Overlap", [step("people", people=[only.pk]), step("sub_function")])
    planned = next(o for o in options(modeler, draft)["options"] if o["name"] == "Overlap")
    assert "stands in" in planned["steps"][1]["hint"] and not planned["blocked"]
    submit(modeler, draft, workflow=w["id"])
    req = ApprovalRequest.objects.get(process_code=P, status="pending")
    r = client_for("approver.procurement").post(f"{API}/approvals/{req.pk}/approve/", {}, format="json").json()
    assert not r["can_decide"] and only.display_name not in r["waiting_for"] and r["waiting_for"]
