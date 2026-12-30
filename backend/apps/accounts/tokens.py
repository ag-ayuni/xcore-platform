"""
API access with secure tokens.

* An **API access account** is a user with ``is_api_client``: a username and password and access grants like any
  user, but it never signs in to the browser application.
* A **token** ``xct_<prefix>_<secret>`` (256-bit secret) is shown once; only its SHA-256 digest is stored.
  Send it as ``Authorization: Bearer <token>``. Tokens can expire and be revoked.
* ``POST /api/v1/auth/token/`` exchanges the account's username and password for a new token.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import timedelta

from django.utils import timezone
from rest_framework import authentication, exceptions

from .models import ApiToken, User

TOKEN_PREFIX = "xct_"
DEFAULT_OBTAIN_DAYS = 90


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def issue(user: User, name: str = "", days: int | None = None, created_by: User | None = None) -> tuple[ApiToken, str]:
    """Create a token for an API access account; returns (row, the token in clear — shown once)."""
    while True:
        prefix = secrets.token_hex(5)
        if not ApiToken.objects.filter(prefix=prefix).exists():
            break
    token = f"{TOKEN_PREFIX}{prefix}_{secrets.token_urlsafe(32)}"
    row = ApiToken.objects.create(
        user=user,
        name=(name or "API token")[:100],
        prefix=prefix,
        digest=_digest(token),
        created_by=created_by,
        expires_at=timezone.now() + timedelta(days=days) if days else None,
    )
    return row, token


def verify(token: str) -> ApiToken | None:
    if not token.startswith(TOKEN_PREFIX) or token.count("_") < 2:
        return None
    prefix = token[len(TOKEN_PREFIX) :].split("_", 1)[0]
    row = ApiToken.objects.select_related("user").filter(prefix=prefix).first()
    if row is None or not hmac.compare_digest(row.digest, _digest(token)):
        return None
    return row


class ApiTokenAuthentication(authentication.BaseAuthentication):
    """``Authorization: Bearer xct_…`` (or ``Token xct_…``) for API access accounts."""

    keywords = ("bearer", "token")

    def authenticate(self, request):
        header = authentication.get_authorization_header(request).decode("latin-1").split()
        if not header or header[0].lower() not in self.keywords:
            return None
        if len(header) != 2:
            raise exceptions.AuthenticationFailed("Send the token as: Authorization: Bearer <token>.")
        row = verify(header[1])
        if row is None or row.status != "active":
            raise exceptions.AuthenticationFailed("Invalid, expired or revoked token.")
        user = row.user
        if not (user.is_active and user.is_api_client):
            raise exceptions.AuthenticationFailed("This API access account is disabled.")
        now = timezone.now()
        if not row.last_used_at or now - row.last_used_at > timedelta(minutes=1):
            ApiToken.objects.filter(pk=row.pk).update(last_used_at=now)
        from apps.core.usage import track

        parts = [p for p in request.path.split("/") if p][2:4]  # /api/v1/<area>/<resource>/
        track(user, "api", f"{request.method} {'/'.join(parts)}"[:80])
        return (user, row)

    def authenticate_header(self, request):
        return 'Bearer realm="api"'


try:  # OpenAPI: describe the bearer token in /api/v1/schema/
    from drf_spectacular.extensions import OpenApiAuthenticationExtension

    class ApiTokenScheme(OpenApiAuthenticationExtension):
        target_class = "apps.accounts.tokens.ApiTokenAuthentication"
        name = "apiToken"

        def get_security_definition(self, auto_schema):
            return {"type": "http", "scheme": "bearer", "bearerFormat": "xct_<prefix>_<secret>"}

except ImportError:  # pragma: no cover
    pass
