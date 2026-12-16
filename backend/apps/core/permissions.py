"""
Request-level permissions. Fine-grained access (which nodes a user may see, model or approve) lives in
apps.processes.access and is applied by every view on top of these checks.
"""

from rest_framework.permissions import SAFE_METHODS, BasePermission


def is_admin(user) -> bool:
    return bool(user and user.is_authenticated and (user.is_superuser or getattr(user, "role", "") == "admin"))


def can_edit(user) -> bool:
    """May attempt a change somewhere: administrators, Modelers and Approvers (decisions are writes)."""
    if not (user and user.is_authenticated):
        return False
    return is_admin(user) or user.access_grants.filter(role__in=["modeler", "approver"]).exists()


def can_approve(user) -> bool:
    return bool(user and user.is_authenticated and (is_admin(user) or user.access_grants.filter(role="approver").exists()))


class IsEditorOrReadOnly(BasePermission):
    message = "Your access is read-only."

    def has_permission(self, request, view) -> bool:
        if not (request.user and request.user.is_authenticated):
            return False
        # actions that only produce output (e.g. a generated document) are reads, whatever their HTTP method
        if getattr(view, "action", None) in getattr(view, "read_actions", ()):
            return True
        return request.method in SAFE_METHODS or can_edit(request.user)


class IsAdministrator(BasePermission):
    message = "Only administrators can do this."

    def has_permission(self, request, view) -> bool:
        return is_admin(request.user)


class AdminWriteOrReadOnly(BasePermission):
    """Everyone signed in reads; administrators change (reference data, HCM lists, settings)."""

    message = "Only administrators maintain reference data and settings."

    def has_permission(self, request, view) -> bool:
        if not (request.user and request.user.is_authenticated):
            return False
        return request.method in SAFE_METHODS or is_admin(request.user)


class ReadOnly(BasePermission):
    def has_permission(self, request, view) -> bool:
        return bool(request.user and request.user.is_authenticated and request.method in SAFE_METHODS)
