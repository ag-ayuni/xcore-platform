from __future__ import annotations

from django.db import models

EVENTS: dict[str, dict] = {
    # key: who receives it, what it says, on by default
    "approval_requested": {
        "role": "Approvers",
        "label": "A model waits for their decision",
        "hint": "Sent to the approvers of the current step, when a model is submitted and when it moves to their step.",
        "default": True,
    },
    "approved": {
        "role": "Modeler",
        "label": "Their model is approved",
        "hint": "Sent to the person who submitted it, after the last approval step.",
        "default": True,
    },
    "rejected": {
        "role": "Modeler",
        "label": "Their model is rejected",
        "hint": "Sent to the person who submitted it, with the reason.",
        "default": True,
    },
    "withdrawn": {
        "role": "Approvers",
        "label": "A request they had to decide is withdrawn",
        "hint": "Sent to the approvers of the step that was waiting.",
        "default": True,
    },
    "published": {
        "role": "Viewers and modelers",
        "label": "A new approved model in their area",
        "hint": "Sent to users with access to the process, its sub-function or its function (not to library-wide users).",
        "default": False,
    },
}


def default_events() -> dict[str, bool]:
    return {k: v["default"] for k, v in EVENTS.items()}


class EmailSettings(models.Model):
    """
    One row: how the application sends e-mail. Administrators only — it is not part of the general settings, which
    every signed-in user can read, and not part of the backups. Secrets are encrypted and never sent to the browser.
    """

    class Method(models.TextChoices):
        SMTP = "smtp", "SMTP server"
        MICROSOFT = "microsoft", "Microsoft 365 app"

    class Security(models.TextChoices):
        STARTTLS = "starttls", "STARTTLS"
        SSL = "ssl", "SSL/TLS"
        NONE = "none", "None"

    enabled = models.BooleanField(default=False)
    method = models.CharField(max_length=12, choices=Method.choices, default=Method.SMTP)
    # SMTP
    host = models.CharField(max_length=253, blank=True)
    port = models.PositiveIntegerField(default=587)
    security = models.CharField(max_length=10, choices=Security.choices, default=Security.STARTTLS)
    username = models.CharField(max_length=254, blank=True)
    password_enc = models.TextField(blank=True)
    # Microsoft 365 (app registration, Microsoft Graph)
    tenant_id = models.CharField(max_length=253, blank=True)
    client_id = models.CharField(max_length=36, blank=True)
    client_secret_enc = models.TextField(blank=True)
    # the message
    from_address = models.EmailField(blank=True)
    from_name = models.CharField(max_length=100, blank=True, default="Business Process Hub")
    reply_to = models.EmailField(blank=True)
    app_url = models.URLField(blank=True, help_text="Address of the application, for the links in the messages")
    events = models.JSONField(default=default_events)

    last_test = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.CharField(max_length=150, blank=True)

    class Meta:
        verbose_name = "e-mail settings"
        verbose_name_plural = "e-mail settings"

    def __str__(self) -> str:
        return "E-mail settings"

    @classmethod
    def load(cls) -> EmailSettings:
        return cls.objects.order_by("pk").first() or cls()


class EmailMessageLog(models.Model):
    """One message to one person, with its result."""

    class Status(models.TextChoices):
        QUEUED = "queued", "Waiting"
        SENDING = "sending", "Sending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Not sent"

    event = models.CharField(max_length=30)
    to = models.EmailField()
    subject = models.CharField(max_length=250)
    text = models.TextField()
    html = models.TextField()
    process_code = models.CharField(max_length=20, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.QUEUED, db_index=True)
    error = models.TextField(blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    changed_at = models.DateTimeField(auto_now=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-pk"]
        verbose_name = "e-mail message"

    def __str__(self) -> str:
        return f"{self.to}: {self.subject} ({self.status})"
