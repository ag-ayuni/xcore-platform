"""API access page: API access accounts (username + password + grants) and their secure tokens."""

from __future__ import annotations

from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core import audit
from apps.core.exceptions import DomainError
from apps.core.permissions import IsAdministrator

from . import tokens
from .models import ApiToken, User
from .serializers import GrantInputSerializer, grants_of, resolve_grants
from .throttles import SignInAccountThrottle

EXPIRY_CHOICES = (0, 30, 90, 180, 365)


def token_dict(t: ApiToken) -> dict:
    return {
        "id": t.id,
        "name": t.name,
        "hint": f"xct_{t.prefix}_…",
        "status": t.status,
        "created_at": t.created_at,
        "expires_at": t.expires_at,
        "last_used_at": t.last_used_at,
        "revoked_at": t.revoked_at,
        "created_by": (t.created_by.display_name or t.created_by.username) if t.created_by_id else "",
    }


class ApiClientSerializer(serializers.ModelSerializer):
    grants = serializers.SerializerMethodField()
    tokens = serializers.SerializerMethodField()
    grants_input = GrantInputSerializer(many=True, required=False, write_only=True, source="grants_payload")
    password = serializers.CharField(write_only=True, required=False, allow_blank=True, trim_whitespace=False, max_length=256)
    token_name = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=100)
    expires_days = serializers.IntegerField(write_only=True, required=False, default=90)

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "display_name",
            "email",
            "job_title",
            "is_active",
            "date_joined",
            "grants",
            "tokens",
            "grants_input",
            "password",
            "token_name",
            "expires_days",
        ]
        read_only_fields = ["id", "date_joined"]
        extra_kwargs = {"display_name": {"required": True, "allow_blank": False}, "job_title": {"label": "Purpose"}}

    def get_grants(self, obj) -> list[dict]:
        return grants_of(obj)

    def get_tokens(self, obj) -> list[dict]:
        return [token_dict(t) for t in obj.api_tokens.select_related("created_by")]

    def validate_username(self, value):
        import re

        if self.instance and value != self.instance.username:
            raise serializers.ValidationError("The username cannot be changed.")
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,49}", value):
            raise serializers.ValidationError("Use 3–50 lower-case letters, digits, dots, dashes or underscores (e.g. api.powerbi).")
        return value

    def validate_expires_days(self, value):
        if value not in EXPIRY_CHOICES:
            raise serializers.ValidationError("Choose 30, 90, 180 or 365 days, or 0 for no expiry.")
        return value

    def validate(self, attrs):
        errors = {}
        if "grants_payload" in attrs:
            attrs["_grants"] = resolve_grants(attrs.pop("grants_payload"))
        password = attrs.get("password") or ""
        if not self.instance and not password:
            errors["password"] = "Set the password of the API account."
        if password:
            try:
                validate_password(password, self.instance)
            except Exception as exc:  # noqa: BLE001
                errors["password"] = " ".join(getattr(exc, "messages", [str(exc)]))
        if errors:
            raise serializers.ValidationError(errors)
        return attrs

    def save_client(self, instance: User | None, actor) -> tuple[User, str | None]:
        from apps.processes import access
        from apps.processes.models import AccessGrant

        v = dict(self.validated_data)
        grants = v.pop("_grants", None)
        password = v.pop("password", "")
        token_name = v.pop("token_name", "")
        days = v.pop("expires_days", 90)
        creating = instance is None
        user = instance or User(is_api_client=True, role=User.Role.MEMBER)
        for k, val in v.items():
            setattr(user, k, val)
        user.is_api_client, user.is_staff, user.is_superuser = True, False, False
        if password:
            user.set_password(password)
        user.save()
        if grants is None and creating:
            grants = [("viewer", None, "Default for API access: read only")]
        if grants is not None:
            keep = []
            for role, node, note in grants:
                g, _ = AccessGrant.objects.get_or_create(user=user, role=role, node=node, defaults={"granted_by": actor, "note": note})
                keep.append(g.pk)
            AccessGrant.objects.filter(user=user).exclude(pk__in=keep).delete()
            access.reset_cache(user)
        token = None
        if creating:
            _row, token = tokens.issue(user, token_name or "Initial token", days or None, created_by=actor)
        return user, token


class ApiClientViewSet(viewsets.ModelViewSet):
    """API access accounts (administrators): create with username + password, grants, and a generated token."""

    serializer_class = ApiClientSerializer
    permission_classes = [IsAdministrator]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        return User.objects.filter(is_api_client=True).order_by("username").prefetch_related("access_grants__node", "api_tokens")

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user, token = ser.save_client(None, request.user)
        audit.record(request.user, "create", "api_client", user.pk, f"Created API access account {user.username} and its first token")
        return Response({**self.get_serializer(user).data, "token": token}, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        user = self.get_object()
        ser = self.get_serializer(user, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        user, _ = ser.save_client(user, request.user)
        if not user.is_active:
            user.api_tokens.filter(revoked_at__isnull=True).update(revoked_at=timezone.now())
        audit.record(request.user, "update", "api_client", user.pk, f"Updated API access account {user.username}")
        return Response(self.get_serializer(user).data)

    def destroy(self, request, *args, **kwargs):
        user = self.get_object()
        name = user.username
        user.delete()
        audit.record(request.user, "delete", "api_client", name, f"Deleted API access account {name} and its tokens")
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(request=None, responses=dict)
    @action(detail=True, methods=["post"])
    def tokens(self, request, pk=None):
        """Generate a new token ({name, expires_days}); it is returned once."""
        user = self.get_object()
        if not user.is_active:
            raise DomainError("Activate the API access account first.", code="inactive")
        days = request.data.get("expires_days", 90) if isinstance(request.data, dict) else 90
        try:
            days = int(days)
        except TypeError, ValueError:
            days = -1
        if days not in EXPIRY_CHOICES:
            raise DomainError("Choose 30, 90, 180 or 365 days, or 0 for no expiry.", code="expiry")
        name = str((request.data or {}).get("name") or "API token")[:100]
        row, token = tokens.issue(user, name, days or None, created_by=request.user)
        audit.record(request.user, "create", "api_token", row.pk, f"Generated token {row.name} for {user.username}")
        return Response({**token_dict(row), "token": token}, status=status.HTTP_201_CREATED)

    @extend_schema(request=None, responses=dict)
    @action(detail=True, methods=["post"], url_path=r"tokens/(?P<token_id>\d+)/revoke")
    def revoke(self, request, pk=None, token_id=None):
        user = self.get_object()
        row = user.api_tokens.filter(pk=token_id).first()
        if row is None:
            raise DomainError("Token not found.", code="not_found")
        if not row.revoked_at:
            row.revoked_at = timezone.now()
            row.save(update_fields=["revoked_at"])
            audit.record(request.user, "revoke", "api_token", row.pk, f"Revoked token {row.name} of {user.username}")
        return Response(token_dict(row))


class TokenObtainSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(max_length=256, trim_whitespace=False, write_only=True)
    name = serializers.CharField(max_length=100, required=False, allow_blank=True)


class TokenObtainView(APIView):
    """Exchange the username and password of an API access account for a new token (valid 90 days)."""

    permission_classes = [AllowAny]
    authentication_classes: list = []
    throttle_scope = "login"

    def get_throttles(self):
        return [*super().get_throttles(), SignInAccountThrottle()]

    @extend_schema(request=TokenObtainSerializer, responses=dict)
    def post(self, request):
        data = TokenObtainSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = authenticate(request=request, username=data.validated_data["username"], password=data.validated_data["password"])
        if getattr(request, "axes_locked_out", False):
            return Response(
                {"error": {"code": "locked_out", "message": "Too many failed attempts. Try again in a few minutes."}},
                status=status.HTTP_403_FORBIDDEN,
            )
        if user is None or not user.is_active or not user.is_api_client:
            return Response(
                {"error": {"code": "invalid_credentials", "message": "Invalid API username or password."}},
                status=status.HTTP_400_BAD_REQUEST,
            )
        row, token = tokens.issue(
            user, data.validated_data.get("name") or "Obtained with username and password", tokens.DEFAULT_OBTAIN_DAYS
        )
        audit.record(user, "create", "api_token", row.pk, "Obtained an API token with username and password")
        return Response({"token": token, "token_type": "Bearer", "expires_at": row.expires_at}, status=status.HTTP_201_CREATED)


class TokenInfoView(APIView):
    """The API access account and the token used for this call: name, expiry and access grants."""

    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses=dict)
    def get(self, request):
        row = request.auth if isinstance(request.auth, ApiToken) else None
        if row is None:
            raise DomainError("Call this with an API token (Authorization: Bearer <token>).", code="not_a_token")
        user = request.user
        return Response(
            {
                "account": {"username": user.username, "name": user.display_name, "purpose": user.job_title},
                "token": token_dict(row),
                "grants": grants_of(user),
            }
        )


class TokenRevokeView(APIView):
    """Revoke the token used for this call (sign the calling system out)."""

    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        row = request.auth if isinstance(request.auth, ApiToken) else None
        if row is None:
            raise DomainError("Call this with an API token (Authorization: Bearer <token>).", code="not_a_token")
        row.revoked_at = timezone.now()
        row.save(update_fields=["revoked_at"])
        audit.record(request.user, "revoke", "api_token", row.pk, f"Token {row.name} revoked by the calling system")
        return Response(status=status.HTTP_204_NO_CONTENT)
