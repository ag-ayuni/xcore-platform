"""API access accounts and tokens; adoption & usage analytics."""

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import ApiToken, User
from apps.core.models import UsageDaily

PW = "Api-Client-Passw0rd!77"


def _bearer(token):
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    return c


@pytest.mark.django_db
def test_create_api_account_and_use_its_token(admin_client, lead):
    body = {
        "username": "api.powerbi",
        "display_name": "Power BI reports",
        "job_title": "Read the index for dashboards",
        "password": PW,
        "grants_input": [{"role": "viewer", "scope": "FIN"}],
        "expires_days": 30,
    }
    assert lead.post("/api/v1/auth/api-clients/", body, format="json").status_code == 403  # administrators only
    r = admin_client.post("/api/v1/auth/api-clients/", body, format="json")
    assert r.status_code == 201, r.content
    token = r.json()["token"]
    assert token.startswith("xct_") and len(token) > 50
    row = ApiToken.objects.get(user__username="api.powerbi")
    assert token not in row.digest and row.expires_at is not None  # only the digest is stored
    # the token reads within the account's scope
    c = _bearer(token)
    codes = {n["code"] for n in c.get("/api/v1/processes/nodes/tree/").json()}
    assert "ACM-FIN-13-066" in codes and "PRO-SCM-15-030" not in codes
    assert c.patch("/api/v1/processes/nodes/ACM-FIN-13-066/", {"description": "x"}, format="json").status_code == 403
    assert c.get("/api/v1/auth/users/").status_code == 403
    assert UsageDaily.objects.filter(user__username="api.powerbi", kind="api").exists()
    # API accounts never sign in to the browser and are not listed as people
    assert APIClient().post("/api/v1/auth/login/", {"username": "api.powerbi", "password": PW}, format="json").status_code in (
        400,
        403,
    )
    assert "api.powerbi" not in {u["username"] for u in admin_client.get("/api/v1/auth/users/").json()}
    # a bad or revoked token is refused
    assert _bearer(token[:-2] + "xx").get("/api/v1/processes/nodes/tree/").status_code in (401, 403)
    client = r.json()
    rv = admin_client.post(f"/api/v1/auth/api-clients/{client['id']}/tokens/{row.pk}/revoke/", {}, format="json")
    assert rv.status_code == 200 and rv.json()["status"] == "revoked"
    assert c.get("/api/v1/processes/nodes/tree/").status_code in (401, 403)


@pytest.mark.django_db
def test_token_with_username_and_password_and_rotation(admin_client):
    r = admin_client.post("/api/v1/auth/api-clients/", {"username": "api.erp", "display_name": "ERP", "password": PW}, format="json").json()
    anon = APIClient()
    bad = anon.post("/api/v1/auth/token/", {"username": "api.erp", "password": "wrong-password"}, format="json")
    assert bad.status_code == 400
    ok = anon.post("/api/v1/auth/token/", {"username": "api.erp", "password": PW}, format="json")
    assert ok.status_code == 201 and ok.json()["token_type"] == "Bearer"
    assert _bearer(ok.json()["token"]).get("/api/v1/processes/nodes/index/").status_code == 200  # default: viewer, whole library
    # people cannot get tokens
    assert anon.post("/api/v1/auth/token/", {"username": "global.viewer", "password": "x"}, format="json").status_code == 400
    new = admin_client.post(f"/api/v1/auth/api-clients/{r['id']}/tokens/", {"name": "Rotation", "expires_days": 0}, format="json")
    assert new.status_code == 201 and new.json()["expires_at"] is None
    # disabling the account revokes its tokens
    admin_client.patch(f"/api/v1/auth/api-clients/{r['id']}/", {"is_active": False}, format="json")
    assert not ApiToken.objects.filter(user__username="api.erp", revoked_at__isnull=True).exists()
    assert admin_client.delete(f"/api/v1/auth/api-clients/{r['id']}/").status_code == 204
    assert not User.objects.filter(username="api.erp").exists()


@pytest.mark.django_db
def test_usage_tracking_and_analytics(client_for, admin_client, viewer):
    assert viewer.post("/api/v1/usage/track/", {"page": "/library/ACM-FIN-13-066"}, format="json").status_code == 204
    viewer.post("/api/v1/usage/track/", {"page": "/index"}, format="json")
    viewer.post("/api/v1/usage/track/", {"page": "/index"}, format="json")
    assert UsageDaily.objects.get(user__username="global.viewer", key="index").count == 2
    client_for("process.lead").patch("/api/v1/processes/nodes/ACM-FIN-13-066/", {"volume": "60 invoices / day"}, format="json")
    assert viewer.get("/api/v1/usage/analytics/").status_code == 403
    a = admin_client.get("/api/v1/usage/analytics/", {"days": 30}).json()
    assert a["kpis"]["active"] >= 2 and a["kpis"]["views"] >= 3 and a["kpis"]["changes"] >= 1
    assert {"page": "Process Index", "views": 2} in a["pages"]
    assert len(a["daily"]) == 30 and a["funnel"]["processes"] == 10 and a["funnel"]["detailed"] == 10
    fin = next(f for f in a["functions"] if f["code"] == "FIN")
    assert fin["processes"] == 8 and fin["changes"] >= 1
    assert {u["username"] for u in a["top_users"]} >= {"global.viewer", "process.lead"}
    assert admin_client.get("/api/v1/usage/analytics/", {"days": 5}).status_code in (400, 409)


@pytest.mark.django_db
def test_token_info_revoke_and_api_reference(admin_client):
    r = admin_client.post(
        "/api/v1/auth/api-clients/",
        {
            "username": "api.bi",
            "display_name": "BI",
            "job_title": "Dashboards",
            "password": PW,
            "grants_input": [{"role": "viewer", "scope": "FIN"}],
        },
        format="json",
    ).json()
    c = _bearer(r["token"])
    info = c.get("/api/v1/auth/token/info/")
    assert info.status_code == 200, info.content
    body = info.json()
    assert body["account"]["username"] == "api.bi" and body["token"]["status"] == "active"
    assert body["grants"] and body["grants"][0]["role"] == "viewer"
    assert admin_client.get("/api/v1/auth/token/info/").status_code == 409  # a browser session is not a token
    # the reference: every operation has a summary, a group and who may call it
    schema = c.get("/api/v1/schema/?format=json")
    assert schema.status_code == 200
    doc = schema.json()
    ops = [o for p in doc["paths"].values() for m, o in p.items() if m in ("get", "post", "put", "patch", "delete")]
    assert ops and all(o.get("summary") and o.get("x-who") and o.get("tags") for o in ops)
    assert {t["name"] for t in doc["tags"]} >= {"Authentication & tokens", "Process Index & Repository", "Models & versions"}
    # the calling system signs itself out
    assert c.post("/api/v1/auth/token/revoke/").status_code == 204
    assert c.get("/api/v1/auth/token/info/").status_code in (401, 403)
