"""Shared base models and the platform-wide audit trail."""

from django.conf import settings
from django.db import models


class TimeStampedModel(models.Model):
    """Adds creation / update timestamps and the acting user to every business record."""

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        abstract = True


class AuditEntry(models.Model):
    """Immutable record of every change (who, what, when) — the History tab and the audit log."""

    at = models.DateTimeField(auto_now_add=True, db_index=True)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    actor_label = models.CharField(max_length=150, blank=True)
    action = models.CharField(max_length=40)  # create / update / delete / approve / reject / submit / import
    entity_type = models.CharField(max_length=60, db_index=True)
    entity_id = models.CharField(max_length=120, db_index=True)
    process_code = models.CharField(max_length=40, blank=True, db_index=True)
    summary = models.CharField(max_length=500)
    changes = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-at", "-id"]
        verbose_name_plural = "audit entries"
        # the history of one process, however long the trail of the whole library gets
        indexes = [models.Index(fields=["process_code", "-at"], name="audit_process_latest")]

    def __str__(self) -> str:
        return f"{self.at:%Y-%m-%d %H:%M} {self.actor_label} {self.summary}"


class ReferenceItem(models.Model):
    """
    Lists the forms pick from (executing systems, applicable domains, document types, control types …),
    maintained by administrators on the Reference data page.
    """

    class Category(models.TextChoices):
        SYSTEM = "system", "Executing systems"
        DOMAIN = "domain", "Applicable domains"
        DOCUMENT_TYPE = "document_type", "Document types"
        CONTROL_TYPE = "control_type", "Control types"
        EXTERNAL_PARTY = "external_party", "External parties (lanes)"
        FREQUENCY = "frequency", "Task frequencies"

    category = models.CharField(max_length=40, choices=Category.choices, db_index=True)
    code = models.CharField(max_length=40)
    name = models.CharField(max_length=150)
    description = models.CharField(max_length=300, blank=True)
    is_active = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["category", "order", "name"]
        constraints = [
            models.UniqueConstraint(fields=["category", "code"], name="uniq_reference_code"),
            models.UniqueConstraint(fields=["category", "name"], name="uniq_reference_name"),
        ]

    def __str__(self) -> str:
        return f"{self.get_category_display()} · {self.name}"


class SystemSetting(models.Model):
    """Single row of platform settings (JSON), edited on the System settings page."""

    def __str__(self) -> str:
        return "System settings"

    data = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        verbose_name = "system settings"
        verbose_name_plural = "system settings"


class Backup(models.Model):
    """A full copy of the application data (zip: manifest.json + data.json), kept in the database.

    ``created_by`` is a label, not a foreign key, so a restore that replaces the users never touches backups.
    """

    class Kind(models.TextChoices):
        MANUAL = "manual", "Manual"
        PRE_RESTORE = "pre_restore", "Safety copy before restore"
        UPLOADED = "uploaded", "Uploaded file"
        SCHEDULED = "scheduled", "Scheduled"

    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.CharField(max_length=150, blank=True)
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.MANUAL)
    note = models.CharField(max_length=250, blank=True)
    app_version = models.CharField(max_length=20, blank=True)
    schema = models.JSONField(default=dict, blank=True, help_text="Latest migration per app when the backup was taken")
    counts = models.JSONField(default=dict, blank=True)
    size = models.PositiveIntegerField(default=0)
    sha256 = models.CharField(max_length=64, blank=True)
    file = models.BinaryField()
    restored_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"Backup {self.pk} · {self.created_at:%Y-%m-%d %H:%M}"


class UsageDaily(models.Model):
    """
    Adoption & usage analytics: how often each user did something on a day — a page opened in the app
    (``page``), a sign-in (``login``) or an API call (``api``). One row per user, day, kind and key; a counter.
    """

    class Kind(models.TextChoices):
        PAGE = "page", "Page view"
        LOGIN = "login", "Sign-in"
        API = "api", "API call"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="usage")
    day = models.DateField(db_index=True)
    kind = models.CharField(max_length=10, choices=Kind.choices)
    key = models.CharField(max_length=80, blank=True)
    count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-day"]
        constraints = [models.UniqueConstraint(fields=["user", "day", "kind", "key"], name="uniq_usage_daily")]

    def __str__(self) -> str:
        return f"{self.user_id} {self.day} {self.kind} {self.key} ×{self.count}"
