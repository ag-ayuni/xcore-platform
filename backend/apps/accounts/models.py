from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """
    Login identity. What a user may do in the process library comes from their access grants
    (apps.processes.AccessGrant: Modeler / Approver / Viewer on the whole library, a function or a
    sub-function). ``role`` only says whether the account administers the platform.
    """

    class Role(models.TextChoices):
        MEMBER = "member", "Member"
        ADMIN = "admin", "Administrator"

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.MEMBER)
    display_name = models.CharField(max_length=150, blank=True)
    job_title = models.CharField(max_length=150, blank=True)
    business_unit = models.CharField(max_length=60, blank=True)
    is_api_client = models.BooleanField(default=False, help_text="API access account: signs in with tokens only, never in the browser")

    @property
    def is_admin(self) -> bool:
        return self.is_superuser or self.role == self.Role.ADMIN

    def __str__(self) -> str:
        return self.display_name or self.username


class ApiToken(models.Model):
    """
    A secure API token of an API access account. Only a SHA-256 digest is stored; the token itself is shown once.
    Format ``xct_<prefix>_<secret>`` — the prefix finds the row, the digest proves the secret.
    """

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="api_tokens")
    name = models.CharField(max_length=100, blank=True)
    prefix = models.CharField(max_length=16, unique=True)
    digest = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    expires_at = models.DateTimeField(null=True, blank=True)
    last_used_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.user.username} · xct_{self.prefix}…"

    @property
    def status(self) -> str:
        from django.utils import timezone

        if self.revoked_at:
            return "revoked"
        if self.expires_at and self.expires_at <= timezone.now():
            return "expired"
        return "active"
