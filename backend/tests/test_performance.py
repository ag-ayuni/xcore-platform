"""
What keeps the application quick with many people and a large library: the number of queries does not grow with the library, and
figures that are kept in memory are never older than the data.
"""

import pytest
from django.test import Client

from apps.processes import facts, standard
from apps.processes.models import Activity, ProcessMeasure, ProcessNode, Task

PAGES = [
    "/overview/",
    "/processes/nodes/tree/",
    "/processes/nodes/index/",
    "/processes/nodes/organization/",
    "/governance/approvals/",
    "/processes/nodes/FIN/data-quality/",
]


def count(client, path, django_assert_max_num_queries) -> int:
    client.get(f"/api/v1{path}")  # warm
    with django_assert_max_num_queries(100) as ctx:
        assert client.get(f"/api/v1{path}").status_code == 200
    return len(ctx.captured_queries)


@pytest.mark.django_db
@pytest.mark.parametrize("path", PAGES)
def test_queries_do_not_grow_with_the_library(viewer, path, django_assert_max_num_queries):
    before = count(viewer, path, django_assert_max_num_queries)
    parent = ProcessNode.objects.get(code="ACM")
    for i in range(30):
        p = ProcessNode.objects.create(code=f"ACM-FIN-13-{700 + i}", name="Handle one more case", level=3, parent=parent)
        ProcessMeasure.objects.create(process=p, name="Cases", target="1")
        a = Activity.objects.create(process=p, task_id=f"T{i}", name="Check the case")
        Task.objects.create(activity=a, description="Check it")
    assert count(viewer, path, django_assert_max_num_queries) <= before


def same_as_fresh():
    kept = facts.for_processes()
    facts._kept.clear()
    fresh = facts.for_processes()
    assert kept.keys() == fresh.keys()
    for pk in fresh:
        assert kept[pk] == fresh[pk], ProcessNode.objects.get(pk=pk).code


@pytest.mark.django_db
def test_kept_figures_follow_every_kind_of_change(lead, admin_client, viewer):
    code = "ACM-FIN-13-095"
    node = ProcessNode.objects.get(code=code)
    same_as_fresh()
    api = "/api/v1/processes"

    def ok(r, *codes):
        assert r.status_code in (codes or (200, 201, 204)), r.content[:300]
        same_as_fresh()
        return r

    ok(lead.patch(f"{api}/nodes/{code}/", {"owner": ""}, format="json"))
    ok(lead.patch(f"{api}/nodes/{code}/", {"previous_input": ["PRO-SCM-15-030"]}, format="json"))
    m = ok(lead.post(f"{api}/measures/", {"process": node.pk, "kind": "KPI", "name": "Cases", "target": "5"}, format="json")).json()
    ok(lead.delete(f"{api}/measures/{m['id']}/"))
    a = Activity.objects.filter(process=node, in_current_model=True).first()
    t = ok(lead.post(f"{api}/tasks/", {"activity": a.pk, "description": "Check the amount twice"}, format="json")).json()
    ok(lead.patch(f"{api}/tasks/{t['id']}/", {"is_control": True, "evidence_retained": "Log"}, format="json"))
    ok(lead.delete(f"{api}/tasks/{t['id']}/"))
    lane = node.lanes.filter(in_model=True).first()
    ok(lead.patch(f"{api}/lanes/{lane.pk}/", {"name": "Renamed role"}, format="json"))
    spec = lead.get(f"{api}/nodes/{code}/model-spec/").json()
    spec["activities"] = spec["activities"][:-1]
    lead.post(f"{api}/nodes/{code}/generate-model/", {"spec": spec}, format="json")
    same_as_fresh()
    ok(lead.post(f"{api}/nodes/{code}/copy/", {"code": "ACM-FIN-13-777", "name": "Copy of the process"}, format="json"))
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["standard"]["activities_min"] = 9
    ok(admin_client.put("/api/v1/settings/", {"settings": s}, format="json"))


@pytest.mark.django_db
def test_kept_figures_are_the_checks_of_the_process(viewer):
    rows = {r["code"]: r for r in viewer.get("/api/v1/processes/nodes/index/").json()}
    for p in ProcessNode.objects.filter(level=3):
        checks = standard.checks(p)
        row = rows[p.code]
        assert row["checks_failing"] == sum(1 for c in checks if c["required"] and not c["ok"])
        assert row["main_data_complete"] == standard.profile(p)["percent"] and row["stage"] == standard.stage(p, checks)
        assert row["tasks"] == Task.objects.filter(activity__process=p, activity__in_current_model=True).count()


@pytest.mark.django_db
def test_a_session_is_not_written_with_every_request(demo):
    from apps.accounts.models import User

    c = Client()
    c.force_login(User.objects.get(username="global.viewer"), backend="django.contrib.auth.backends.ModelBackend")
    first = c.get("/api/v1/auth/me/")
    assert first.status_code == 200 and "xcore_session" in first.cookies  # the end of the session moved
    again = c.get("/api/v1/auth/me/")
    assert again.status_code == 200 and "xcore_session" not in again.cookies
    s = c.session
    s["_seen"] = 0
    s.save()
    assert "xcore_session" in c.get("/api/v1/auth/me/").cookies


@pytest.mark.django_db
def test_changed_settings_hold_at_once_in_every_server_process(admin_client):
    """Another process of the application writes the row: the next request here must see it."""
    from apps.core.models import SystemSetting

    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["organization"]["tagline"] = "New"
    SystemSetting.objects.all().delete()
    SystemSetting.objects.create(data=s)
    assert admin_client.get("/api/v1/settings/").json()["settings"]["organization"]["tagline"] == "New"


@pytest.mark.django_db
def test_long_lists_are_sent_compressed(viewer):
    url = "/api/v1/processes/nodes/index/"
    plain = viewer.get(url)
    packed = viewer.get(url, HTTP_ACCEPT_ENCODING="gzip")
    assert "Content-Encoding" not in plain and packed["Content-Encoding"] == "gzip"
    assert len(packed.content) < len(plain.content) / 3
    book = viewer.get("/api/v1/processes/workbook/", HTTP_ACCEPT_ENCODING="gzip")
    assert book.status_code == 200 and "Content-Encoding" not in book  # an Excel file is compressed already
