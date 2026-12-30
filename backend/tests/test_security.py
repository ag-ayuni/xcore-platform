"""Weaknesses found in the v3.16 security review stay closed."""

import io
import re
import zipfile

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import Workbook, load_workbook
from rest_framework.test import APIClient, APIRequestFactory

from apps.core.net import client_ip
from apps.processes.models import ProcessNode

CODE = "ACM-FIN-13-066"
WORKBOOK = "/api/v1/processes/workbook/"
TEMPLATE = f"/api/v1/processes/nodes/{CODE}/builder-template/"


def _request(**headers):
    return APIRequestFactory().get("/", REMOTE_ADDR="10.1.1.1", **headers)


@pytest.mark.parametrize(
    ("proxies", "chain", "expected"),
    [
        (1, "6.6.6.6, 203.0.113.7", "203.0.113.7"),  # nginx appends the caller; the rest is the caller's word
        (3, "6.6.6.6, 203.0.113.7, 172.71.150.145, 10.192.163.192", "203.0.113.7"),  # Render
        (3, "203.0.113.7, 172.71.150.145, 10.192.163.192", "203.0.113.7"),
        (1, "<script>", "10.1.1.1"),
        (3, "6.6.6.6", "10.1.1.1"),
    ],
)
def test_client_address(settings, proxies, chain, expected):
    settings.XCORE = {**settings.XCORE, "PROXY_COUNT": proxies, "TRUST_PROXY_HEADER": True}
    assert client_ip(_request(HTTP_X_FORWARDED_FOR=chain, HTTP_X_REAL_IP="6.6.6.6")) == expected


def test_client_address_without_proxy(settings):
    settings.XCORE = {**settings.XCORE, "TRUST_PROXY_HEADER": False}
    assert client_ip(_request(HTTP_X_FORWARDED_FOR="6.6.6.6")) == "10.1.1.1"


@pytest.mark.django_db
@pytest.mark.parametrize("url", ["/api/v1/auth/login/", "/api/v1/auth/token/"])
def test_sign_in_is_limited_per_account_from_any_address(demo, monkeypatch, url):
    from django.core.cache import cache

    from apps.accounts.throttles import SignInAccountThrottle

    cache.clear()
    monkeypatch.setattr(SignInAccountThrottle, "THROTTLE_RATES", {"login_account": "4/min"})
    body = {"username": "process.lead", "password": "wrong"}
    codes = [APIClient().post(url, body, format="json", HTTP_X_FORWARDED_FOR=f"198.51.100.{i}").status_code for i in range(6)]
    assert codes == [400] * 4 + [429] * 2
    other = APIClient().post(url, {**body, "username": "global.viewer"}, format="json")
    assert other.status_code == 400
    cache.clear()


def test_rate_limits_count_the_real_address(settings):
    assert settings.REST_FRAMEWORK["NUM_PROXIES"] == settings.XCORE["PROXY_COUNT"]


@pytest.mark.django_db
def test_api_docs_load_nothing_from_other_sites(viewer):
    page = viewer.get("/api/v1/docs/")
    html = page.content.decode()
    assert page.status_code == 200 and "http://" not in html and "https://" not in html
    assert "script-src 'self'" in page["Content-Security-Policy"]
    assert "<script>" not in html  # the policy allows no inline scripts


@pytest.mark.django_db
def test_exports_hold_no_formulas_typed_by_people(viewer, lead):
    node = ProcessNode.objects.get(code=CODE)
    evil = '=HYPERLINK("http://example.com","Open")'
    act = node.activities.filter(in_current_model=True).first()
    ProcessNode.objects.filter(pk=node.pk).update(description=evil)
    type(act).objects.filter(pk=act.pk).update(system=evil)
    seen = 0
    for url in (f"{WORKBOOK}?process={CODE}", TEMPLATE):
        data = viewer.get(url).content
        for ws in load_workbook(io.BytesIO(data)):
            for row in ws.iter_rows():
                for c in row:
                    seen += c.value == evil
                    assert c.data_type != "f" or str(c.value).startswith("=IF(COUNT("), (ws.title, c.coordinate, c.value)
    assert seen >= 3  # the text itself is still there
    file = SimpleUploadedFile("x.xlsx", viewer.get(f"{WORKBOOK}?process={CODE}").content)
    r = lead.post(WORKBOOK, {"file": file}, format="multipart")
    assert r.status_code == 200, r.content[:400]
    node.refresh_from_db()
    assert node.description == evil  # export and import keep it word for word


@pytest.mark.django_db
def test_workbooks_that_unpack_to_a_huge_size_are_refused(lead):
    small = io.BytesIO()
    Workbook().save(small)
    bomb = io.BytesIO()
    with zipfile.ZipFile(small) as src, zipfile.ZipFile(bomb, "w", zipfile.ZIP_DEFLATED) as out:
        for name in src.namelist():
            out.writestr(name, src.read(name))
        out.writestr("xl/worksheets/sheet9.xml", b"0" * (40 * 1024 * 1024))
    assert len(bomb.getvalue()) < 200_000
    for url in (WORKBOOK, f"/api/v1/processes/nodes/{CODE}/builder-import/"):
        for body, code in ((bomb.getvalue(), "too_large"), (b"PK not a zip", "bad_file")):
            r = lead.post(url, {"file": SimpleUploadedFile("big.xlsx", body)}, format="multipart")
            assert r.status_code == 409 and r.json()["error"]["code"] == code


@pytest.mark.django_db
def test_reorder_with_nonsense_is_a_clean_error(lead):
    act = ProcessNode.objects.get(code=CODE).activities.filter(tasks__isnull=False).first()
    for order in ("abc", ["x"], None, [{"a": 1}]):
        r = lead.post("/api/v1/processes/tasks/reorder/", {"activity": act.pk, "order": order}, format="json")
        assert r.status_code == 409


@pytest.mark.django_db
def test_every_endpoint_needs_a_sign_in(demo):
    """Walks through the whole API description, so that a new endpoint cannot be forgotten."""
    from drf_spectacular.generators import SchemaGenerator
    from rest_framework.test import APIClient

    schema = SchemaGenerator().get_schema(request=None, public=True)
    open_to_all = {"/api/v1/health/", "/api/v1/auth/login/", "/api/v1/auth/token/", "/api/v1/auth/csrf/"}
    anonymous, seen = APIClient(), 0
    for path, ops in schema["paths"].items():
        if path in open_to_all:
            continue
        url = re.sub(r"\{[^}]+\}", "1", path)
        for method in set(ops) & {"get", "post", "put", "patch", "delete"}:
            r = getattr(anonymous, method)(url, {}, format="json")
            assert r.status_code in (401, 403), (method, path, r.status_code)
            seen += 1
    assert seen > 120


@pytest.mark.django_db
def test_a_viewer_changes_nothing(viewer):
    from drf_spectacular.generators import SchemaGenerator

    from apps.governance.models import ApprovalWorkflow
    from apps.processes.models import Activity, Lane, ProcessNode, ProcessVersion, Task

    schema = SchemaGenerator().get_schema(request=None, public=True)
    ids = {
        "versions": ProcessVersion.objects.first().pk,
        "activities": Activity.objects.first().pk,
        "lanes": Lane.objects.first().pk,
        "tasks": Task.objects.first().pk,
        "workflows": ApprovalWorkflow.objects.first().pk,
    }
    reads = (
        "/sop/",
        "/usage/track/",
        "/task-view/",
        "/read-file/",
        "/convert-visio/",
        "/auth/",
        "/approve/",
        "/reject/",
    )
    node = ProcessNode.objects.get(code="ACM-FIN-13-095")
    for path, ops in schema["paths"].items():
        if any(x in path for x in reads):
            continue
        group = path.split("/api/v1/")[1].split("/")[1] if path.count("/") > 5 else ""
        url = path.replace("{code}", node.code).replace("{id}", str(ids.get(group, 1)))
        url = re.sub(r"\{[^}]+\}", "1", url)
        for method in set(ops) & {"post", "put", "patch", "delete"}:
            r = getattr(viewer, method)(url, {}, format="json")
            assert r.status_code in (403, 404, 405, 409, 415), (method, path, r.status_code)
    assert ProcessNode.objects.filter(pk=node.pk).exists() and ApprovalWorkflow.objects.count() == 3
