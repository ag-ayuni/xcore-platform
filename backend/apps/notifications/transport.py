"""
Sending e-mail, step by step.

The same code sends the real messages and runs the test of the settings page, so a test that works means that the
notifications work. Every step is written to a ``Trace``; a failure becomes a ``MailProblem`` with what happened, what
to do about it, and the server's own answer.

* ``SmtpConnection`` — any SMTP server (host, port, STARTTLS or SSL/TLS, optional sign-in).
* ``MicrosoftConnection`` — Microsoft 365 through an app registration (OAuth client credentials and Microsoft Graph,
  over HTTPS). For Exchange Online, which is retiring password sign-in for SMTP, and for hosting that blocks SMTP ports.
"""

from __future__ import annotations

import base64
import ipaddress
import json
import os
import re
import smtplib
import socket
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from dataclasses import dataclass, field
from email.headerregistry import Address
from email.message import EmailMessage
from email.policy import SMTP as SMTP_POLICY
from email.utils import formatdate, make_msgid

MICROSOFT_LOGIN = "https://login.microsoftonline.com"
MICROSOFT_GRAPH = "https://graph.microsoft.com"
TIMEOUT = 12  # seconds for each answer of the server


class MailProblem(Exception):
    def __init__(self, message: str, advice: str = "", answer: str = ""):
        super().__init__(message)
        self.message, self.advice, self.answer = message, advice, answer

    def line(self) -> str:
        """One line for the message log."""
        return " ".join(x for x in (self.message, f"Server: {self.answer}" if self.answer else "") if x)


@dataclass(frozen=True)
class Config:
    method: str = "smtp"
    host: str = ""
    port: int = 587
    security: str = "starttls"
    username: str = ""
    password: str = field(default="", repr=False)
    tenant_id: str = ""
    client_id: str = ""
    client_secret: str = field(default="", repr=False)
    from_address: str = ""
    from_name: str = ""
    reply_to: str = ""

    def clean(self, answer: object) -> str:
        """The server's answer as one readable line, never with a secret in it."""
        text = answer.decode("utf-8", "replace") if isinstance(answer, bytes) else str(answer)
        for secret in (self.password, self.client_secret):
            if secret:
                text = text.replace(secret, "•••")
        return re.sub(r"\s+", " ", text).strip()[:600]


@dataclass(frozen=True)
class Message:
    to: str
    subject: str
    text: str
    html: str


class Trace:
    """What was tried, in order: shown on the settings page."""

    def __init__(self):
        self.steps: list[dict] = []

    @contextmanager
    def step(self, label: str):
        row = {"label": label, "status": "ok", "detail": "", "ms": 0}
        self.steps.append(row)
        start = time.monotonic()
        try:
            yield row
        except MailProblem as p:
            row["status"], row["detail"] = "failed", p.message
            raise
        finally:
            row["ms"] = round((time.monotonic() - start) * 1000)


def connect(cfg: Config, trace: Trace | None = None):
    conn = (MicrosoftConnection if cfg.method == "microsoft" else SmtpConnection)(cfg, trace or Trace())
    try:
        conn.open()
    except BaseException:
        conn.close()
        raise
    return conn


# ------------------------------------------------------------------------------------------------ SMTP
class _Smtp(smtplib.SMTP):
    """smtplib on a socket that is already connected (and already encrypted for SSL/TLS)."""

    def __init__(self, sock: socket.socket, host: str, local_hostname: str):
        super().__init__(local_hostname=local_hostname, timeout=TIMEOUT)
        self.sock, self._host = sock, host  # _host: the name the certificate must carry


def _hosting_hint(port: int) -> str:
    if os.environ.get("RENDER") and port in (25, 465, 587):
        return (
            " This application runs on Render, which blocks port 25 on every plan and ports 465 and 587 on the free plan."
            " Use port 587 on a paid plan, or the Microsoft 365 app method, which needs no mail port."
        )
    return ""


class SmtpConnection:
    def __init__(self, cfg: Config, trace: Trace):
        self.cfg, self.trace = cfg, trace
        self.smtp: _Smtp | None = None
        self.sock: socket.socket | None = None

    # ---- opening
    def open(self) -> None:
        c = self.cfg
        with self.trace.step("Find the server") as s:
            addresses = self._resolve()
            s["detail"] = f"{c.host} is {addresses[0][4][0]}"
        with self.trace.step(f"Connect to port {c.port}") as s:
            self.sock = self._dial(addresses)
            s["detail"] = "The server answers on this port."
        if c.security == "ssl":
            with self.trace.step("Encrypt the connection (SSL/TLS)") as s:
                self.sock = self._wrap(self.sock)
                s["detail"] = f"{self.sock.version()}, valid certificate for {c.host}"
        with self.trace.step("Greeting of the mail server") as s:
            s["detail"] = self._greet()
        if c.security == "starttls":
            with self.trace.step("Encrypt the connection (STARTTLS)") as s:
                self._starttls()
                s["detail"] = f"{self.smtp.sock.version()}, valid certificate for {c.host}"
        elif c.security == "none":
            with self.trace.step("Encrypt the connection") as s:
                s["status"], s["detail"] = "warning", "Not encrypted. Use this only for a relay inside the company network."
        with self.trace.step("Sign in") as s:
            if not c.username:
                s["status"], s["detail"] = "skipped", "No username: the server must accept this application by its address."
            else:
                self._login()
                s["detail"] = f"Signed in as {c.username}"

    def _resolve(self) -> list:
        c = self.cfg
        try:
            found = socket.getaddrinfo(c.host, c.port, type=socket.SOCK_STREAM)
        except (OSError, UnicodeError) as exc:
            raise MailProblem(
                f"The server name “{c.host}” was not found.",
                "Check the spelling. A name that exists only inside the company network cannot be reached from a cloud hosting.",
                c.clean(exc),
            ) from exc
        # the settings page must not become a way to read the hosting's internal services (instance metadata)
        usable = [a for a in found if not _forbidden(a[4][0])]
        if not usable:
            raise MailProblem(
                f"“{c.host}” points to an address that is not allowed for a mail server.", "Enter the name of the mail server."
            )
        return usable[:4]

    def _dial(self, addresses: list) -> socket.socket:
        c, last = self.cfg, None
        for family, kind, proto, _, address in addresses:
            sock = socket.socket(family, kind, proto)
            sock.settimeout(TIMEOUT if len(addresses) == 1 else TIMEOUT / 2)
            try:
                sock.connect(address)
                sock.settimeout(TIMEOUT)
                return sock
            except OSError as exc:
                sock.close()
                last = exc
        if isinstance(last, TimeoutError):
            message = f"No answer from {c.host} on port {c.port}."
            advice = "A firewall or the hosting blocks this port, or the port is wrong. Usual ports: 587 (STARTTLS), 465 (SSL/TLS), 25 (internal relay)."
        elif isinstance(last, ConnectionRefusedError):
            message = f"{c.host} refused the connection on port {c.port}."
            advice = "No mail service listens on this port. Usual ports: 587 (STARTTLS), 465 (SSL/TLS), 25 (internal relay)."
        else:
            message = f"{c.host} cannot be reached on port {c.port}."
            advice = "The network of the application has no route to this server."
        raise MailProblem(message, advice + _hosting_hint(c.port), c.clean(last)) from last

    def _wrap(self, sock: socket.socket) -> ssl.SSLSocket:
        try:
            return ssl.create_default_context().wrap_socket(sock, server_hostname=self.cfg.host)
        except (OSError, ValueError) as exc:
            raise self._tls_problem(exc, "Port 587 and 25 usually need STARTTLS instead of SSL/TLS.") from exc

    def _tls_problem(self, exc: Exception, otherwise: str) -> MailProblem:
        c = self.cfg
        if isinstance(exc, ssl.SSLCertVerificationError):
            return MailProblem(
                f"The certificate of {c.host} is not trusted.",
                "Use the server name written in the certificate. For a server with a certificate of the company's own authority, "
                "ask IT to add that authority to the application server (SSL_CERT_FILE).",
                c.clean(exc.verify_message or exc),
            )
        return MailProblem("The encrypted connection could not be started.", otherwise, c.clean(exc))

    def _greet(self) -> str:
        c = self.cfg
        self.smtp = _Smtp(self.sock, c.host, _domain(c.from_address))
        try:
            code, answer = self.smtp.getreply()
            if code == 220:
                self.smtp.ehlo_or_helo_if_needed()
                return c.clean(answer)[:120]
        except (OSError, smtplib.SMTPException) as exc:
            raise MailProblem(
                "The server accepted the connection but did not greet like a mail server.",
                "Port 465 needs SSL/TLS; choose it under Encryption."
                if c.security != "ssl"
                else "Check the port with your mail administrator.",
                c.clean(exc),
            ) from exc
        raise MailProblem(
            "The server does not accept messages from this application.",
            "Ask the mail administrator to allow it.",
            f"{code} {c.clean(answer)}",
        )

    def _starttls(self) -> None:
        if not self.smtp.has_extn("starttls"):
            raise MailProblem(
                "The server does not offer STARTTLS on this port.",
                "Try SSL/TLS with port 465, or None for a relay inside the company network.",
            )
        try:
            code, answer = self.smtp.starttls(context=ssl.create_default_context())
        except (OSError, ValueError, smtplib.SMTPException) as exc:
            raise self._tls_problem(exc, "Try SSL/TLS with port 465.") from exc
        if code != 220:
            raise MailProblem("The server refused STARTTLS.", "Try SSL/TLS with port 465.", f"{code} {self.cfg.clean(answer)}")
        self.smtp.ehlo_or_helo_if_needed()

    def _login(self) -> None:
        c = self.cfg
        if not self.smtp.has_extn("auth"):
            raise MailProblem(
                "The server does not offer sign-in on this port.",
                "Leave username and password empty for a relay, or use the submission port 587.",
            )
        try:
            self.smtp.login(c.username, c.password)
        except smtplib.SMTPAuthenticationError as exc:
            answer = f"{exc.smtp_code} {c.clean(exc.smtp_error)}"
            raise MailProblem("The server refused the username or password.", _login_advice(answer, c.host), answer) from exc
        except UnicodeEncodeError as exc:
            raise MailProblem(
                "The username or password has characters that mail servers do not accept.", "Use letters, digits and common symbols."
            ) from exc
        except (OSError, smtplib.SMTPException) as exc:
            raise MailProblem("The sign-in was interrupted.", "Try again in a few minutes.", c.clean(exc)) from exc

    # ---- sending
    def send(self, m: Message) -> None:
        c, smtp = self.cfg, self.smtp
        try:
            with self.trace.step("Accept the sender") as s:
                code, answer = smtp.mail(c.from_address)
                if code != 250:
                    raise _refused("sender", c.from_address, code, c.clean(answer))
                s["detail"] = c.from_address
            with self.trace.step("Accept the recipient") as s:
                code, answer = smtp.rcpt(m.to)
                if code not in (250, 251):
                    raise _refused("recipient", m.to, code, c.clean(answer))
                s["detail"] = m.to
            with self.trace.step("Accept the message") as s:
                code, answer = smtp.data(build(c, m).as_bytes())
                if code != 250:
                    raise _refused("message", m.to, code, c.clean(answer))
                s["detail"] = c.clean(answer)[:200]
        except MailProblem:
            try:
                smtp.rset()  # the connection stays usable for the next message
            except OSError, smtplib.SMTPException:
                self.close()
            raise
        except smtplib.SMTPDataError as exc:
            self.close()
            raise self._during(_refused("message", m.to, exc.smtp_code, c.clean(exc.smtp_error))) from exc
        except (OSError, smtplib.SMTPException) as exc:
            self.close()
            raise self._during(MailProblem("The connection was lost while sending.", "Try again in a few minutes.", c.clean(exc))) from exc

    def _during(self, problem: MailProblem) -> MailProblem:
        if self.trace.steps:
            self.trace.steps[-1].update(status="failed", detail=problem.message)
        return problem

    @property
    def alive(self) -> bool:
        return bool(self.smtp and self.smtp.sock)

    def close(self) -> None:
        try:
            if self.alive:
                self.smtp.quit()
        except OSError, smtplib.SMTPException:
            pass
        finally:
            if self.sock:
                self.sock.close()
            self.smtp = self.sock = None


def _forbidden(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%")[0])
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return ip.is_link_local or ip.is_multicast or ip.is_unspecified


def _login_advice(answer: str, host: str) -> str:
    low = answer.lower()
    if "5.7.139" in low or "basic authentication is disabled" in low or "smtpclientauthentication is disabled" in low:
        return (
            "Microsoft 365 does not allow password sign-in for this mailbox or this company. Use the method “Microsoft 365 app”, "
            "or ask the Microsoft 365 administrator to allow Authenticated SMTP."
        )
    if "gmail" in low or "google" in low or "5.7.9" in low:
        return "Google needs an app password (Google account → Security → App passwords), not the normal password."
    advice = "Check both: the username is usually the full e-mail address. An account with multi-factor sign-in needs an app password."
    if "office365" in host or "outlook" in host:
        advice += " Microsoft 365 also refuses correct passwords when password sign-in for SMTP is switched off: then use the method “Microsoft 365 app”."
    return advice


def _refused(what: str, who: str, code: int, answer: str) -> MailProblem:
    text = f"{code} {answer}"
    low = answer.lower()
    if "sendasdenied" in low or "5.7.60" in low or "send as" in low:
        return MailProblem(
            "The signed-in account may not send from the sender address.",
            "Use the address of that account as the sender, or ask the mail administrator for the “Send as” right.",
            text,
        )
    if 400 <= code < 500:
        return MailProblem(f"The server did not accept the {what} for the moment.", "This is temporary: try again in a few minutes.", text)
    advice = {
        "sender": "Use a sender address that belongs to the signed-in account or to a domain the server accepts.",
        "recipient": "Check the address. A relay that accepts only internal addresses needs a sign-in, or permission for this application.",
        "message": "Read the server’s answer: often a policy against spam, or an unauthorised sender domain (SPF, DKIM).",
    }[what]
    name = {"sender": f"the sender {who}", "recipient": f"the recipient {who}", "message": "the message"}[what]
    return MailProblem(f"The server refused {name}.", advice, text)


def _domain(address: str) -> str:
    return address.rpartition("@")[2] or "localhost"


def build(cfg: Config, m: Message) -> EmailMessage:
    msg = EmailMessage(policy=SMTP_POLICY.clone(cte_type="7bit"))
    msg["Subject"] = " ".join(m.subject.split())
    msg["From"] = Address(display_name=" ".join(cfg.from_name.split()), addr_spec=cfg.from_address)
    msg["To"] = m.to
    if cfg.reply_to:
        msg["Reply-To"] = cfg.reply_to
    msg["Date"] = formatdate(localtime=False)
    msg["Message-ID"] = make_msgid(domain=_domain(cfg.from_address))
    msg["Auto-Submitted"] = "auto-generated"  # no out-of-office answers to a notification
    msg["X-Auto-Response-Suppress"] = "All"
    msg.set_content(m.text)
    msg.add_alternative(m.html, subtype="html")
    return msg


# ------------------------------------------------------------------------------------------------ Microsoft 365
class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # the token must never travel to another address
        return None


class MicrosoftConnection:
    def __init__(self, cfg: Config, trace: Trace):
        self.cfg, self.trace, self.token = cfg, trace, ""

    def open(self) -> None:
        c = self.cfg
        with self.trace.step("Sign in to Microsoft 365") as s:
            body = urllib.parse.urlencode(
                {
                    "client_id": c.client_id,
                    "client_secret": c.client_secret,
                    "scope": "https://graph.microsoft.com/.default",
                    "grant_type": "client_credentials",
                }
            ).encode()
            url = f"{MICROSOFT_LOGIN}/{urllib.parse.quote(c.tenant_id, safe='')}/oauth2/v2.0/token"
            status, data = self._post(url, body, {"Content-Type": "application/x-www-form-urlencoded"})
            self.token = data.get("access_token") or ""
            if status != 200 or not self.token:
                answer = c.clean(data.get("error_description") or data.get("error") or f"HTTP {status}")
                message, advice = _entra_advice(answer)
                raise MailProblem(message, advice, answer.split(" Trace ID:")[0])
            s["detail"] = "The app registration and its secret are valid."
        with self.trace.step("Permission to send") as s:
            if "Mail.Send" in _token_roles(self.token):
                s["detail"] = "The app has the application permission Mail.Send."
            else:
                s["status"] = "warning"
                s["detail"] = (
                    "The token does not show the application permission Mail.Send. That is right only when Exchange gives the "
                    "permission itself (RBAC for Applications); send a test e-mail to be sure."
                )

    def send(self, m: Message) -> None:
        c = self.cfg
        payload = {
            "message": {
                "subject": " ".join(m.subject.split()),
                "body": {"contentType": "HTML", "content": m.html},
                "from": {"emailAddress": {"address": c.from_address, "name": c.from_name}},
                "toRecipients": [{"emailAddress": {"address": m.to}}],
                **({"replyTo": [{"emailAddress": {"address": c.reply_to}}]} if c.reply_to else {}),
            },
            "saveToSentItems": False,
        }
        with self.trace.step("Accept the message") as s:
            url = f"{MICROSOFT_GRAPH}/v1.0/users/{urllib.parse.quote(c.from_address, safe='@')}/sendMail"
            headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self.token}"}
            status, data = self._post(url, json.dumps(payload).encode(), headers)
            if status != 202:
                error = data.get("error") if isinstance(data.get("error"), dict) else {}
                answer = c.clean(f"HTTP {status} {error.get('code', '')}: {error.get('message', '')}")
                raise MailProblem(*_graph_advice(status, error.get("code", ""), c.from_address), answer)
            s["detail"] = f"Microsoft 365 accepted the message for {m.to}."

    def _post(self, url: str, body: bytes, headers: dict) -> tuple[int, dict]:
        opener = urllib.request.build_opener(_NoRedirect)
        try:
            with opener.open(urllib.request.Request(url, data=body, headers=headers, method="POST"), timeout=TIMEOUT) as r:  # noqa: S310
                return r.status, _json(r.read(200_000))
        except urllib.error.HTTPError as exc:
            return exc.code, _json(exc.read(200_000))
        except (OSError, ValueError) as exc:
            raise MailProblem(
                "Microsoft 365 cannot be reached from the application.",
                "The server needs outgoing HTTPS (port 443) to login.microsoftonline.com and graph.microsoft.com.",
                self.cfg.clean(getattr(exc, "reason", None) or exc),
            ) from exc

    alive = True

    def close(self) -> None:
        self.token = ""


def _json(raw: bytes) -> dict:
    try:
        data = json.loads(raw or b"{}")
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _token_roles(token: str) -> list[str]:
    """The permissions written in the token. Only to help the administrator: Microsoft decides, not we."""
    try:
        part = token.split(".")[1]
        return list(json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))).get("roles", []))
    except IndexError, ValueError, AttributeError, TypeError:
        return []


def _entra_advice(answer: str) -> tuple[str, str]:
    code = m.group(1) if (m := re.search(r"AADSTS(\d+)", answer)) else ""
    known = {
        "90002": ("The Directory (tenant) ID was not found.", "Copy it from the Overview page of the app registration in Microsoft Entra."),
        "900023": ("The Directory (tenant) ID is not valid.", "Copy it from the Overview page of the app registration in Microsoft Entra."),
        "700016": (
            "The Application (client) ID was not found in this tenant.",
            "Copy both IDs from the Overview page of the app registration.",
        ),
        "7000215": (
            "The client secret is wrong.",
            "Copy the secret’s Value, not its Secret ID. The value is shown only when the secret is created.",
        ),
        "7000222": (
            "The client secret has expired.",
            "Create a new secret in Certificates & secrets of the app registration and enter it here.",
        ),
        "53003": ("A Conditional Access policy blocks this application.", "Ask the Microsoft 365 administrator to allow it."),
    }
    return known.get(
        code, ("Microsoft 365 refused the sign-in of the application.", "Check the tenant ID, the client ID and the client secret.")
    )


def _graph_advice(status: int, code: str, sender: str) -> tuple[str, str]:
    if status in (401, 403):
        return (
            f"The app may not send as {sender}.",
            "In the app registration add the Microsoft Graph application permission Mail.Send and grant admin consent. If the app is limited "
            "to certain mailboxes, include this one. A new permission can take some time to work.",
        )
    if status == 404 or code in ("ErrorInvalidUser", "MailboxNotEnabledForRESTAPI", "ResourceNotFound"):
        return (f"{sender} is not a mailbox in this Microsoft 365.", "Use a user or shared mailbox of Exchange Online as the sender.")
    if status == 429 or status >= 500:
        return ("Microsoft 365 is busy.", "This is temporary: try again in a few minutes.")
    return ("Microsoft 365 did not accept the message.", "Read the server’s answer and check the sender and recipient addresses.")
