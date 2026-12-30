"""E-mail settings, the test of the settings against real (local) servers, and the notifications of the approvals."""

from __future__ import annotations

import base64
import email
import email.policy
import io
import json
import socket
import ssl
import urllib.error

import pytest

from apps.accounts.models import User
from apps.core import backup
from apps.core.models import AuditEntry
from apps.governance.models import ApprovalRequest
from apps.notifications import transport
from apps.notifications.crypto import decrypt
from apps.notifications.models import EmailMessageLog, EmailSettings

from .smtp_server import SmtpServer, make_certificate

URL = "/api/v1/notifications/email/"
PASSWORD = "S3cret pass"
GUID = "11111111-2222-3333-4444-555555555555"


@pytest.fixture(scope="session")
def pem(tmp_path_factory):
    return make_certificate(tmp_path_factory.mktemp("tls"))


@pytest.fixture
def trusted(pem, monkeypatch):
    """The test certificate is trusted, everything else about the check stays on."""
    real = ssl.create_default_context
    monkeypatch.setattr(ssl, "create_default_context", lambda *a, **k: real(cafile=str(pem)))
    return pem


@pytest.fixture(autouse=True)
def quick(monkeypatch):
    monkeypatch.setattr(transport, "TIMEOUT", 2)


def smtp(server, **extra):
    return {
        "method": "smtp",
        "host": "localhost",
        "port": server.port,
        "security": "starttls",
        "username": "hub@company.test",
        "password": PASSWORD,
        "from_address": "hub@company.test",
        "app_url": "https://hub.company.test",
        **extra,
    }


def check(client, settings, to=""):
    r = client.post(URL + "test/", {"settings": settings, "to": to})
    assert r.status_code == 200, r.data
    return r.data


# ---------------------------------------------------------------- the settings
def test_only_administrators(lead, viewer):
    for client in (lead, viewer):
        assert client.get(URL).status_code == 403
        assert client.put(URL, {"host": "x"}).status_code == 403
        assert client.post(URL + "test/", {}).status_code == 403
        assert client.get(URL + "log/").status_code == 403


def test_the_password_is_encrypted_and_never_returned(admin_client):
    r = admin_client.put(URL, {"host": "smtp.company.test", "username": "hub@company.test", "password": PASSWORD})
    assert r.status_code == 200 and r.data["password_set"] is True
    row = EmailSettings.objects.get()
    assert PASSWORD not in row.password_enc and decrypt(row.password_enc) == PASSWORD
    for answer in (r, admin_client.get(URL)):
        assert PASSWORD not in answer.content.decode() and row.password_enc not in answer.content.decode()
    assert not AuditEntry.objects.filter(summary__contains=PASSWORD).exists()
    assert "password" in AuditEntry.objects.filter(entity_id="email").first().summary
    # and it does not leave the database with a backup or the general settings
    blob, _ = backup.build("test")
    _, data = backup.read(blob)
    assert "password_enc" not in data
    assert "email" not in admin_client.get("/api/v1/settings/").data["settings"]


def test_an_empty_password_keeps_the_stored_one(admin_client):
    admin_client.put(URL, {"host": "smtp.company.test", "username": "hub@company.test", "password": PASSWORD})
    assert admin_client.put(URL, {"port": 465, "security": "ssl", "password": ""}).status_code == 200
    assert decrypt(EmailSettings.objects.get().password_enc) == PASSWORD


def test_a_stored_password_never_follows_to_another_server(admin_client):
    admin_client.put(
        URL, {"host": "smtp.company.test", "username": "hub@company.test", "password": PASSWORD, "from_address": "hub@company.test"}
    )
    for call in (
        admin_client.put(URL, {"host": "evil.test"}),
        admin_client.post(URL + "test/", {"settings": {"host": "evil.test"}}),
    ):
        assert call.status_code == 400 and "again" in str(call.data["error"]["details"]["password"])
    # not even in two steps, through the other method
    assert admin_client.put(URL, {"method": "microsoft", "host": "evil.test"}).status_code == 200
    assert EmailSettings.objects.get().password_enc == ""


@pytest.mark.parametrize(
    ("change", "field"),
    [
        ({"host": "https://smtp.company.test"}, "host"),
        ({"host": "smtp.company.test:587"}, "host"),
        ({"port": 0}, "port"),
        ({"port": 70000}, "port"),
        ({"from_address": "nobody"}, "from_address"),
        ({"client_id": "abc"}, "client_id"),
        ({"events": {"party": True}}, "events"),
        ({"security": "none", "username": "a", "password": "b"}, "security"),
        ({"enabled": True}, "host"),
        ({"enabled": True, "method": "microsoft"}, "client_secret"),
        ({"app_url": "javascript:alert(1)"}, "app_url"),
    ],
)
def test_wrong_settings_name_the_field(admin_client, change, field):
    r = admin_client.put(URL, change)
    assert r.status_code == 400 and field in r.data["error"]["details"]


def test_a_new_server_key_asks_for_the_password_again(admin_client, settings):
    with SmtpServer(tls="none") as server:
        admin_client.put(URL, smtp(server))
        settings.SECRET_KEY = "another-key-" * 5
        assert admin_client.get(URL).data["secret_readable"] is False
        r = admin_client.post(URL + "test/", {})
        assert r.status_code == 409 and "Enter it again" in r.data["error"]["message"]


# ---------------------------------------------------------------- the test of the settings
@pytest.mark.parametrize("security", ["starttls", "ssl"])
def test_the_test_connects_signs_in_and_sends(admin_client, trusted, security):
    with SmtpServer(trusted, tls=security) as server:
        r = check(admin_client, smtp(server, security=security))
        assert r["ok"] and [s["status"] for s in r["steps"]] == ["ok"] * 5 and server.messages == []
        r = check(admin_client, smtp(server, security=security), "boss@company.test")
        assert r["ok"] and r["steps"][-1]["detail"] == "queued as 42"
        assert server.encrypted_logins == [True, True]
        msg = email.message_from_bytes(server.messages[0]["data"], policy=email.policy.default)
        assert msg["To"] == "boss@company.test" and msg["Auto-Submitted"] == "auto-generated"
        assert "e-mail settings work" in msg.get_body(("html",)).get_content()
    assert not EmailSettings.objects.exclude(host="").exists()  # a test saves no settings


def test_a_relay_without_sign_in(admin_client):
    with SmtpServer(tls="no-auth") as server:
        r = check(admin_client, smtp(server, security="none", username="", password=""), "boss@company.test")
        assert r["ok"] and [s["status"] for s in r["steps"]][3:5] == ["warning", "skipped"]


def test_the_last_test_counts_only_for_the_tested_settings(admin_client, trusted):
    with SmtpServer(trusted) as server:
        body = smtp(server)
        check(admin_client, body)
        assert admin_client.get(URL).data["last_test"] is None  # tested, but not saved yet
        assert admin_client.put(URL, body).data["last_test"]["ok"] is True
        assert admin_client.put(URL, {"from_name": "Hub"}).data["last_test"]["ok"] is True
        assert admin_client.put(URL, {"password": "other"}).data["last_test"] is None


@pytest.mark.parametrize(
    ("server_args", "settings", "step", "problem", "advice"),
    [
        ({}, {"password": "wrong"}, "Sign in", "refused the username or password", "multi-factor"),
        (
            {"answers": {"AUTH": "535 5.7.139 Authentication unsuccessful, basic authentication is disabled."}},
            {},
            "Sign in",
            "refused the username or password",
            "Microsoft 365 app",
        ),
        (
            {"answers": {"RCPT": "550 5.7.54 SMTP; Unable to relay recipient"}},
            {},
            "Accept the recipient",
            "refused the recipient",
            "sign-in",
        ),
        ({"answers": {"MAIL": "553 5.7.1 sender rejected"}}, {}, "Accept the sender", "refused the sender", "sender address"),
        ({"answers": {"message": "554 5.2.252 SendAsDenied; not allowed"}}, {}, "Accept the message", "may not send from", "Send as"),
        ({"answers": {"DATA": "451 4.7.1 try later"}}, {}, "Accept the message", "for the moment", "few minutes"),
        ({"answers": {"greeting": "554 no service for you"}}, {}, "Greeting of the mail server", "does not accept messages", "allow"),
        ({"tls": "none"}, {}, "Encrypt the connection (STARTTLS)", "does not offer STARTTLS", "465"),
        ({"tls": "none"}, {"security": "ssl"}, "Encrypt the connection (SSL/TLS)", "could not be started", "STARTTLS"),
        ({"silent": True}, {}, "Greeting of the mail server", "did not greet", "SSL/TLS"),
    ],
)
def test_a_failure_names_the_step_the_reason_and_the_remedy(admin_client, trusted, server_args, settings, step, problem, advice):
    with SmtpServer(trusted, **server_args) as server:
        r = check(admin_client, smtp(server, **settings), "boss@company.test")
    assert not r["ok"] and problem in r["problem"] and advice in r["advice"]
    assert r["steps"][-1]["label"] == step and r["steps"][-1]["status"] == "failed"
    assert r["answer"] or "does not offer" in r["problem"]


def test_the_server_answer_is_shown_without_the_password(admin_client, trusted):
    with SmtpServer(trusted) as server:
        r = admin_client.post(URL + "test/", {"settings": smtp(server, password="my-own-password")})
    assert r.data["answer"] == "535 5.7.8 wrong credentials for hub@company.test / •••"
    assert "my-own-password" not in r.content.decode()


def test_an_untrusted_certificate_is_refused_before_the_password_is_sent(admin_client, pem):
    with SmtpServer(pem) as server:
        r = check(admin_client, smtp(server))
    assert not r["ok"] and "certificate" in r["problem"] and "self-signed" in r["answer"] and server.encrypted_logins == []


def test_server_not_found_closed_port_and_blocked_port(admin_client, monkeypatch):
    with SmtpServer() as server:
        body = smtp(server)
    assert "refused the connection" in check(admin_client, body)["problem"]

    def unknown(*a, **k):
        raise socket.gaierror(-2, "Name or service not known")

    with monkeypatch.context() as m:
        m.setattr(socket, "getaddrinfo", unknown)
        assert "was not found" in check(admin_client, body | {"host": "smtp.nowhere.test"})["problem"]
    with monkeypatch.context() as m:
        m.setenv("RENDER", "true")
        m.setattr(socket.socket, "connect", lambda *a: (_ for _ in ()).throw(TimeoutError("timed out")))
        r = check(admin_client, body | {"port": 587})
        assert "No answer" in r["problem"] and "Render" in r["advice"]


@pytest.mark.parametrize("host", ["169.254.169.254", "0.0.0.0"])
def test_internal_addresses_of_the_hosting_are_not_reachable(admin_client, host):
    r = check(admin_client, {"host": host, "port": 80, "security": "none", "from_address": "a@b.test"})
    assert not r["ok"] and "not allowed" in r["problem"]


# ---------------------------------------------------------------- Microsoft 365
class Microsoft:
    """Stands for login.microsoftonline.com and graph.microsoft.com."""

    def __init__(self, token=(200, None), send=(202, None), roles=("Mail.Send",)):
        payload = base64.urlsafe_b64encode(json.dumps({"roles": list(roles)}).encode()).decode().rstrip("=")
        self.answers = {"token": (token[0], token[1] or {"access_token": f"x.{payload}.y"}), "send": (send[0], send[1] or {})}
        self.requests = []

    def open(self, request, timeout):
        self.requests.append(request)
        status, body = self.answers["token" if "login.microsoftonline.com" in request.full_url else "send"]
        raw = io.BytesIO(json.dumps(body).encode())
        if status >= 400:
            raise urllib.error.HTTPError(request.full_url, status, "error", {}, raw)
        raw.status = status
        return raw


MS = {
    "method": "microsoft",
    "tenant_id": GUID,
    "client_id": GUID,
    "client_secret": "the~secret",
    "from_address": "hub@company.test",
    "app_url": "https://hub.company.test",
}


def use(monkeypatch, ms):
    monkeypatch.setattr(transport.urllib.request, "build_opener", lambda *a: ms)
    return ms


def test_microsoft_365_sends_through_graph(admin_client, monkeypatch):
    ms = use(monkeypatch, Microsoft())
    r = check(admin_client, MS, "boss@company.test")
    assert r["ok"] and [s["status"] for s in r["steps"]] == ["ok"] * 3
    token, send = ms.requests
    assert token.full_url.endswith(f"/{GUID}/oauth2/v2.0/token") and b"client_credentials" in token.data
    assert send.full_url == "https://graph.microsoft.com/v1.0/users/hub@company.test/sendMail"
    assert json.loads(send.data)["message"]["toRecipients"][0]["emailAddress"]["address"] == "boss@company.test"


@pytest.mark.parametrize(
    ("ms", "problem", "advice"),
    [
        (
            {"token": (401, {"error": "invalid_client", "error_description": "AADSTS7000215: Invalid client secret provided."})},
            "secret is wrong",
            "Value",
        ),
        ({"token": (401, {"error": "invalid_client", "error_description": "AADSTS7000222: expired."})}, "expired", "new secret"),
        ({"token": (400, {"error": "x", "error_description": "AADSTS700016: Application not found."})}, "client) ID", "Overview"),
        ({"token": (400, {"error": "x", "error_description": "AADSTS90002: Tenant not found."})}, "tenant) ID", "Overview"),
        ({"send": (403, {"error": {"code": "ErrorAccessDenied", "message": "Access is denied."}})}, "may not send as", "Mail.Send"),
        ({"send": (404, {"error": {"code": "ErrorInvalidUser", "message": "Invalid."}})}, "not a mailbox", "Exchange Online"),
    ],
)
def test_microsoft_365_problems_are_explained(admin_client, monkeypatch, ms, problem, advice):
    use(monkeypatch, Microsoft(**ms))
    r = check(admin_client, MS, "boss@company.test")
    assert not r["ok"] and problem in r["problem"] and advice in r["advice"] and r["answer"]


def test_microsoft_365_warns_about_a_missing_permission(admin_client, monkeypatch):
    use(monkeypatch, Microsoft(roles=()))
    r = check(admin_client, MS)
    assert r["ok"] and r["steps"][-1]["status"] == "warning" and "Mail.Send" in r["steps"][-1]["detail"]


# ---------------------------------------------------------------- notifications
@pytest.fixture
def mail_on(admin_client, trusted):
    for u in User.objects.all():
        u.email = f"{u.username}@company.test"
        u.save(update_fields=["email"])
    with SmtpServer(trusted) as server:
        assert admin_client.put(URL, smtp(server, enabled=True)).status_code == 200
        yield server


@pytest.fixture
def pending(mail_on):
    return ApprovalRequest.objects.filter(status="pending").first()


def to(event):
    return sorted(EmailMessageLog.objects.filter(event=event, status="sent").values_list("to", flat=True))


def test_each_role_gets_its_message(pending, admin_client, django_capture_on_commit_callbacks):
    act = f"/api/v1/governance/approvals/{pending.pk}/"
    with django_capture_on_commit_callbacks(execute=True):
        assert admin_client.post(act + "approve/", {"comment": "Fine"}).status_code == 200
    # first step decided: the approver of the next step hears about it, the modeler does not yet
    assert to("approval_requested") == ["approver.scm@company.test"] and to("approved") == []
    msg = EmailMessageLog.objects.get(event="approval_requested")
    assert pending.process_code in msg.subject and "https://hub.company.test/approvals" in msg.text

    maker = pending.submitted_by.username
    from .conftest import _client

    with django_capture_on_commit_callbacks(execute=True):
        assert _client("approver.scm").post(act + "approve/", {"comment": ""}).status_code == 200
    assert to("approved") == [f"{maker}@company.test"] and to("published") == []


def test_a_rejection_carries_the_reason_escaped(pending, admin_client, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        admin_client.post(f"/api/v1/governance/approvals/{pending.pk}/reject/", {"comment": "Add <b>limits</b>"})
    msg = EmailMessageLog.objects.get(event="rejected")
    assert msg.status == "sent" and "Add <b>limits</b>" in msg.text and "Add &lt;b&gt;limits&lt;/b&gt;" in msg.html


def test_a_withdrawal_tells_the_approvers(pending, admin_client, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        assert admin_client.post(f"/api/v1/governance/approvals/{pending.pk}/withdraw/").status_code == 200
    assert to("withdrawn") and pending.submitted_by.username not in str(to("withdrawn"))


def test_events_and_the_main_switch_can_be_off(pending, admin_client, django_capture_on_commit_callbacks):
    admin_client.put(URL, {"events": {"rejected": False}})
    with django_capture_on_commit_callbacks(execute=True):
        admin_client.post(f"/api/v1/governance/approvals/{pending.pk}/reject/", {"comment": "No"})
    assert not EmailMessageLog.objects.exists()


def test_a_mail_problem_never_stops_the_approval(pending, admin_client, mail_on, django_capture_on_commit_callbacks):
    mail_on.answers["AUTH"] = "535 5.7.8 no"
    with django_capture_on_commit_callbacks(execute=True):
        r = admin_client.post(f"/api/v1/governance/approvals/{pending.pk}/reject/", {"comment": "No"})
    assert r.status_code == 200 and r.data["status"] == "rejected"
    row = admin_client.get(URL + "log/").data[0]
    assert row["status"] == "failed" and "535 5.7.8 no" in row["error"]
    # repaired, the same message goes out from the list
    del mail_on.answers["AUTH"]
    again = admin_client.post(f"{URL}log/{row['id']}/again/")
    assert again.status_code == 200 and again.data["status"] == "sent" and len(mail_on.messages) == 1
    assert admin_client.post(f"{URL}log/{row['id']}/again/").status_code == 409


def test_one_refused_recipient_does_not_stop_the_others(admin_client, mail_on):
    from apps.notifications import service

    mail_on.answers["RCPT"] = "550 no such user"
    rows = [EmailMessageLog(event="approved", to=f"u{i}@company.test", subject="s", text="t", html="h") for i in range(3)]
    service.queue(rows)
    assert mail_on.connections == 1 and EmailMessageLog.objects.filter(status="failed", attempts=1).count() == 3


def test_people_without_an_address_are_listed(admin_client):
    User.objects.update(email="")
    r = admin_client.get(URL).data["recipients"]
    assert r["active"] == len(r["missing"]) > 0
