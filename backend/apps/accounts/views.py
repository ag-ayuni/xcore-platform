"""Session-based authentication for the same-origin SPA (HttpOnly session cookie + CSRF token)."""

import logging

from django.contrib.auth import authenticate, login, logout
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status, viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core import audit
from apps.core.permissions import IsAdministrator

from .models import User
from .serializers import GrantSerializer, LoginSerializer, MeSerializer, UserAdminSerializer
from .throttles import SignInAccountThrottle

log = logging.getLogger(__name__)
GENERIC_FAILURE = "Invalid username or password."


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    """Sets the CSRF cookie so the sign-in form can post safely."""

    permission_classes = [AllowAny]
    authentication_classes: list = []

    @extend_schema(responses={204: None})
    def get(self, request):
        return Response(status=status.HTTP_204_NO_CONTENT)


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "login"

    def get_throttles(self):
        return [*super().get_throttles(), SignInAccountThrottle()]

    @extend_schema(request=LoginSerializer, responses={200: MeSerializer})
    def post(self, request):
        # DRF only checks CSRF for authenticated sessions — enforce it for sign-in too (login CSRF).
        SessionAuthentication().enforce_csrf(request)
        data = LoginSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = authenticate(request=request, **data.validated_data)
        if getattr(request, "axes_locked_out", False):
            return Response(
                {"error": {"code": "locked_out", "message": "Too many failed attempts. Try again in a few minutes."}},
                status=status.HTTP_403_FORBIDDEN,
            )
        if user is None or not user.is_active or user.is_api_client:  # API accounts use tokens, not the browser
            log.warning("Failed sign-in for %r", data.validated_data["username"][:60])
            return Response({"error": {"code": "invalid_credentials", "message": GENERIC_FAILURE}}, status=status.HTTP_400_BAD_REQUEST)
        login(request, user)  # rotates the session key (prevents session fixation)
        audit.record(user, "login", "user", user.pk, "Signed in")
        from apps.core.usage import track

        track(user, "login")
        return Response(MeSerializer(user).data)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        audit.record(request.user, "logout", "user", request.user.pk, "Signed out")
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: MeSerializer})
    def get(self, request):
        return Response(MeSerializer(request.user).data)


class UserViewSet(viewsets.ModelViewSet):
    """Users & access: accounts, the administrator flag and access grants (role × scope)."""

    queryset = User.objects.filter(is_api_client=False).order_by("username").prefetch_related("access_grants__node")
    serializer_class = UserAdminSerializer
    permission_classes = [IsAdministrator]
    http_method_names = ["get", "post", "patch", "head", "options"]
    filterset_fields = ["role", "is_active"]
    search_fields = ["username", "display_name", "email"]

    def perform_create(self, serializer):
        user = serializer.save()
        audit.record(self.request.user, "create", "user", user.pk, f"Created user {user.username}")

    def perform_update(self, serializer):
        if serializer.instance == self.request.user and serializer.validated_data.get("is_admin") is False:
            from apps.core.exceptions import DomainError

            raise DomainError("You cannot remove your own administrator rights.", code="self_demote")
        user = serializer.save()
        changed = [k for k in serializer.initial_data if k != "password"]
        audit.record(self.request.user, "update", "user", user.pk, f"Updated access of {user.username}: {', '.join(changed)}")


class GrantViewSet(viewsets.ViewSet):
    """Add or remove one access grant (used by a node's Access tab)."""

    permission_classes = [IsAdministrator]

    @extend_schema(request=GrantSerializer, responses=GrantSerializer)
    def create(self, request):
        from apps.processes import access
        from apps.processes.models import AccessGrant

        from .serializers import grant_dict, resolve_grants

        data = GrantSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ((role, node, note),) = resolve_grants(
            [{"role": data.validated_data["role"], "scope": data.validated_data.get("scope"), "note": data.validated_data.get("note", "")}]
        )
        user = data.validated_data["user"]
        grant, created = AccessGrant.objects.get_or_create(
            user=user, role=role, node=node, defaults={"granted_by": request.user, "note": note}
        )
        access.reset_cache(user)
        audit.record(request.user, "grant", "user", user.pk, f"Granted {grant}", process_code=node.code if node else "")
        return Response(grant_dict(grant), status=201 if created else 200)

    @extend_schema(parameters=[OpenApiParameter("id", int, OpenApiParameter.PATH)], responses={204: None})
    def destroy(self, request, pk=None):
        from apps.processes.models import AccessGrant

        grant = AccessGrant.objects.select_related("user", "node").filter(pk=pk).first()
        if grant is None:
            return Response(status=404)
        label = str(grant)
        code = grant.node.code if grant.node_id else ""
        grant.delete()
        audit.record(request.user, "revoke", "user", grant.user_id, f"Revoked {label}", process_code=code)
        return Response(status=204)
