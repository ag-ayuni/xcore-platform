from __future__ import annotations

import os

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.core.audit import record
from apps.core.exceptions import DomainError
from apps.core.permissions import IsAdministrator

from . import service
from .crypto import Unreadable, decrypt
from .models import EVENTS, EmailMessageLog, EmailSettings, default_events
from .serializers import EmailLogSerializer, EmailSettingsSerializer, EmailTestSerializer
from .transport import MailProblem

LOG_SIZE = 50


def _name(user) -> str:
    return user.display_name or user.username


def _readable(value: str) -> bool:
    try:
        decrypt(value)
    except Unreadable:
        return False
    return True


def _recipients() -> dict:
    """Who can receive notifications: active people, and those whose e-mail address is missing."""
    from apps.accounts.models import User

    people = User.objects.filter(is_active=True, is_api_client=False).order_by("display_name", "username")
    missing = [_name(u) for u in people if not u.email.strip()]
    return {"active": len(people), "missing": missing}


def _state(row: EmailSettings, user) -> dict:
    return {
        "settings": EmailSettingsSerializer(row).data | {"events": default_events() | row.events},
        "password_set": bool(row.password_enc),
        "client_secret_set": bool(row.client_secret_enc),
        "secret_readable": _readable(row.password_enc if row.method == "smtp" else row.client_secret_enc),
        "events": [{"id": k, **{f: v[f] for f in ("role", "label", "hint")}} for k, v in EVENTS.items()],
        "last_test": service.last_test(row),
        "recipients": _recipients(),
        "my_email": user.email,
        "on_render": bool(os.environ.get("RENDER")),
        "updated_at": row.updated_at if row.pk else None,
        "updated_by": row.updated_by,
    }


class EmailSettingsView(APIView):
    """How the application sends e-mail (administrators). Passwords can be written, never read."""

    permission_classes = [IsAdministrator]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(_state(EmailSettings.load(), request.user))

    @extend_schema(request=EmailSettingsSerializer, responses=OpenApiTypes.OBJECT)
    def put(self, request):
        row = EmailSettings.load()
        was_on = row.enabled
        before = {f.name: getattr(row, f.name) for f in row._meta.fields}
        s = EmailSettingsSerializer(row, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        row = s.apply()
        row.updated_by = _name(request.user)
        changed = [k.removesuffix("_enc") for k, v in before.items() if getattr(row, k) != v and k not in ("updated_by", "updated_at")]
        row.save()
        switched = "" if row.enabled == was_on else f" — notifications switched {'on' if row.enabled else 'off'}"
        record(request.user, "update", "settings", "email", f"Updated the e-mail settings: {', '.join(changed) or 'no change'}{switched}")
        return Response(_state(row, request.user))


class EmailTestView(APIView):
    """Try the settings for real, saved or not, and report every step with the server's own answer."""

    permission_classes = [IsAdministrator]
    throttle_scope = "email_test"
    throttle_classes = [*APIView.throttle_classes, *([] if ScopedRateThrottle in APIView.throttle_classes else [ScopedRateThrottle])]

    @extend_schema(request=EmailTestSerializer, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        body = EmailTestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        draft = {k: v for k, v in body.validated_data.get("settings", {}).items() if k != "enabled"}
        s = EmailSettingsSerializer(EmailSettings.load(), data=draft, partial=True, context={"complete": True})
        s.is_valid(raise_exception=True)
        row = s.apply()  # not saved
        to = body.validated_data.get("to", "")
        try:
            cfg = service.config_of(row)
        except MailProblem as p:
            raise DomainError(f"{p.message} {p.advice}", code="secret_unreadable") from p
        result = service.run_test(cfg, to, by=_name(request.user), app_url=row.app_url)
        where = f"{cfg.host}:{cfg.port}" if cfg.method == "smtp" else "Microsoft 365 app"
        record(
            request.user,
            "test",
            "settings",
            "email",
            f"Tested the e-mail settings ({where}{', message to ' + to if to else ', connection only'}): "
            + ("works" if result["ok"] else result["problem"]),
        )
        return Response(result)


class EmailLogView(APIView):
    """The last messages with their result."""

    permission_classes = [IsAdministrator]

    @extend_schema(responses=EmailLogSerializer(many=True))
    def get(self, request):
        qs = EmailMessageLog.objects.all()
        return Response(EmailLogSerializer(qs[:LOG_SIZE], many=True).data)


class EmailAgainView(APIView):
    """Send one failed message again."""

    permission_classes = [IsAdministrator]
    throttle_scope = "email_test"
    throttle_classes = EmailTestView.throttle_classes

    @extend_schema(request=None, responses=EmailLogSerializer)
    def post(self, request, pk: int):
        row = get_object_or_404(EmailMessageLog, pk=pk)
        if row.status != EmailMessageLog.Status.FAILED:
            raise DomainError("Only a message that was not sent can be sent again.", code="not_failed")
        row = service.send_again(row)
        record(request.user, "test", "settings", "email", f"Sent the e-mail to {row.to} again: {row.get_status_display().lower()}")
        return Response(EmailLogSerializer(row).data)
