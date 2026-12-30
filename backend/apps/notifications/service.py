"""Delivery of the queued messages, the test of the settings, and the settings themselves."""

from __future__ import annotations

import logging
import threading
from datetime import timedelta

from django.conf import settings
from django.db import connection
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from . import templates
from .crypto import Unreadable, decrypt
from .models import EmailMessageLog, EmailSettings
from .transport import Config, MailProblem, Message, Trace, connect

log = logging.getLogger(__name__)
KEEP_DAYS = 90
SECRET = {"smtp": "password_enc", "microsoft": "client_secret_enc"}
S = EmailMessageLog.Status


def config_of(row: EmailSettings) -> Config:
    """The settings with their secret in clear. Raises MailProblem when the secret cannot be read or something is missing."""
    try:
        password = decrypt(row.password_enc) if row.method == "smtp" else ""
        client_secret = decrypt(row.client_secret_enc) if row.method == "microsoft" else ""
    except Unreadable as exc:
        raise MailProblem(
            "The saved password cannot be read, because the secret key of the server has changed.", "Enter it again and save."
        ) from exc
    return Config(
        method=row.method,
        host=row.host,
        port=row.port,
        security=row.security,
        username=row.username,
        password=password,
        tenant_id=row.tenant_id,
        client_id=row.client_id,
        client_secret=client_secret,
        from_address=row.from_address,
        from_name=row.from_name,
        reply_to=row.reply_to,
    )


def fingerprint(cfg: Config) -> str:
    """Tells whether a test was made with exactly these settings, without keeping them."""
    if cfg.method == "smtp":
        parts = [cfg.host, cfg.port, cfg.security, cfg.username, cfg.password]
    else:
        parts = [cfg.tenant_id, cfg.client_id, cfg.client_secret]
    return salted_hmac("hub.email", repr([cfg.method, *parts, cfg.from_address]), algorithm="sha256").hexdigest()


def last_test(row: EmailSettings) -> dict | None:
    """The result of the last test, only while the settings are still the tested ones."""
    test = row.last_test or {}
    try:
        same = bool(test) and constant_time_compare(test.get("fingerprint", ""), fingerprint(config_of(row)))
    except MailProblem:
        same = False
    return {k: test.get(k) for k in ("at", "by", "ok", "to", "problem")} if same else None


def run_test(cfg: Config, to: str, *, by: str, app_url: str = "") -> dict:
    """Try the settings for real. ``to`` empty = connection and sign-in only. Never raises for a mail problem."""
    trace, conn = Trace(), None
    result = {"ok": True, "to": to, "problem": "", "advice": "", "answer": ""}
    try:
        conn = connect(cfg, trace)
        if to:
            subject, text, html = templates.test_message(by, app_url)
            conn.send(Message(to, subject, text, html))
    except MailProblem as p:
        result |= {"ok": False, "problem": p.message, "advice": p.advice, "answer": p.answer}
    finally:
        if conn:
            conn.close()
    row = EmailSettings.load()
    row.last_test = {
        "at": timezone.now().isoformat(),
        "by": by,
        "ok": result["ok"],
        "to": to,
        "problem": result["problem"],
        "fingerprint": fingerprint(cfg),
    }
    if row.pk:
        EmailSettings.objects.filter(pk=row.pk).update(last_test=row.last_test)
    else:
        row.save()
    return result | {"steps": trace.steps}


# ------------------------------------------------------------------------------------------------ delivery
def queue(messages: list[EmailMessageLog]) -> None:
    if messages:
        EmailMessageLog.objects.bulk_create(messages)
        start_delivery()


def start_delivery() -> None:
    """Send in the background: nobody waits for a mail server, and a mail problem never stops an approval."""
    if settings.XCORE.get("EMAIL_IN_BACKGROUND", True):
        threading.Thread(target=_background, name="email-delivery", daemon=True).start()
    else:
        deliver()


def _background() -> None:
    try:
        deliver()
    except Exception:
        log.exception("E-mail delivery stopped")
    finally:
        connection.close()


def deliver() -> int:
    """Send everything that is waiting. Returns the number of messages sent."""
    now = timezone.now()
    EmailMessageLog.objects.filter(created_at__lt=now - timedelta(days=KEEP_DAYS)).delete()
    EmailMessageLog.objects.filter(status=S.SENDING, changed_at__lt=now - timedelta(minutes=10)).update(
        status=S.FAILED, error="The application stopped while sending. It is not known whether the message arrived."
    )
    sent, conn = 0, None
    try:
        while row := EmailMessageLog.objects.filter(status=S.QUEUED).order_by("pk").first():
            if not EmailMessageLog.objects.filter(pk=row.pk, status=S.QUEUED).update(status=S.SENDING, changed_at=timezone.now()):
                continue  # another process took it
            row.attempts += 1
            try:
                if conn is None or not conn.alive:
                    try:
                        conn = connect(config_of(EmailSettings.load()))
                    except MailProblem as p:
                        # the server cannot be used: the others would fail for the same reason
                        EmailMessageLog.objects.filter(status=S.QUEUED).update(status=S.FAILED, error=p.line(), changed_at=timezone.now())
                        raise
                conn.send(Message(row.to, row.subject, row.text, row.html))
                row.status, row.error, row.sent_at = S.SENT, "", timezone.now()
                sent += 1
            except MailProblem as p:
                row.status, row.error = S.FAILED, p.line()
                log.warning("E-mail %s not sent: %s", row.pk, p.line())
            except Exception:
                row.status, row.error = S.FAILED, "Unexpected error; see the server log."
                log.exception("E-mail %s not sent", row.pk)
                conn = None
            row.save(update_fields=["status", "error", "attempts", "sent_at", "changed_at"])
    finally:
        if conn:
            conn.close()
    return sent


def send_again(row: EmailMessageLog) -> EmailMessageLog:
    """One failed message again, while the administrator waits for the result."""
    if EmailMessageLog.objects.filter(pk=row.pk, status=S.FAILED).update(status=S.QUEUED, changed_at=timezone.now()):
        deliver()
    row.refresh_from_db()
    return row
