"""
Access to the Business Process Library — one matrix of (user, role, scope).

Roles     Modeler (create / change content) · Approver (decide on submissions) · Viewer (read)
Scopes    the whole library · an L1 function · an L2 sub-function — each covers everything below it, so nodes
          added later are covered automatically.

* A user sees every node covered by any of their grants, plus the ancestors of those nodes (read-only,
  for the breadcrumb). A Viewer on the *whole library* is a global viewer.
* A Modeler changes content on covered nodes and creates children under them. Creating an L1 **function** needs
  a Modeler grant on the whole library. The root node of a grant cannot be deleted through that grant.
* An Approver decides on approval steps for covered processes (see apps.governance.chain).
* Administrators (``User.role == "admin"`` or superuser) manage users, reference data and settings and act
  as a global modeler / approver / viewer.

Every check runs on the server; the API also returns ``can_edit`` per node so the UI can hide buttons.
"""

from __future__ import annotations

import contextlib
from collections.abc import Iterable

from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import SAFE_METHODS

from .models import AccessGrant, ProcessNode

MODELER, APPROVER, VIEWER = AccessGrant.Role.MODELER, AccessGrant.Role.APPROVER, AccessGrant.Role.VIEWER
ALL_ROLES = (MODELER, APPROVER, VIEWER)
_CACHE = "_xcore_access_cache"


def is_admin(user) -> bool:
    return bool(getattr(user, "is_authenticated", False) and (user.is_superuser or getattr(user, "role", "") == "admin"))


def _tree() -> tuple[dict[int, int | None], dict[int, list[int]]]:
    parent: dict[int, int | None] = {}
    children: dict[int, list[int]] = {}
    for pk, parent_id in ProcessNode.objects.values_list("id", "parent_id"):
        parent[pk] = parent_id
        if parent_id:
            children.setdefault(parent_id, []).append(pk)
    return parent, children


def _subtree(roots: Iterable[int], children: dict[int, list[int]]) -> set[int]:
    out: set[int] = set()
    stack = list(roots)
    while stack:
        pk = stack.pop()
        if pk in out:
            continue
        out.add(pk)
        stack.extend(children.get(pk, []))
    return out


def grants_of(user) -> list[tuple[str, int | None]]:
    """(role, node id or None for the whole library)"""
    if not getattr(user, "is_authenticated", False):
        return []
    cached = getattr(user, _CACHE, None)
    return cached["grants"] if cached else list(AccessGrant.objects.filter(user=user).values_list("role", "node_id"))


def _compute(user) -> dict:
    cached = getattr(user, _CACHE, None)
    if cached is not None:
        return cached
    parent, children = _tree()
    grants = grants_of(user)
    result: dict = {"grants": grants, "global": set(), "roots": {}, "covered": {}}
    for role in ALL_ROLES:
        roots = {n for r, n in grants if r == role and n is not None}
        if any(r == role and n is None for r, n in grants):
            result["global"].add(role)
        result["roots"][role] = roots
        result["covered"][role] = _subtree(roots, children)
    any_cover = set().union(*result["covered"].values())
    ancestors: set[int] = set()
    for pk in {n for _, n in grants if n is not None}:
        p = parent.get(pk)
        while p:
            ancestors.add(p)
            p = parent.get(p)
    result["visible"] = any_cover | ancestors
    result["parent"] = parent
    with contextlib.suppress(AttributeError):  # AnonymousUser
        setattr(user, _CACHE, result)
    return result


def reset_cache(user) -> None:
    if hasattr(user, _CACHE):
        delattr(user, _CACHE)


# ------------------------------------------------------------------ queries
def has_global(user, role: str) -> bool:
    return is_admin(user) or role in _compute(user)["global"]


def covered_ids(user, role: str) -> set[int] | None:
    """Node ids where ``user`` holds ``role`` (None = everywhere)."""
    if has_global(user, role):
        return None
    return _compute(user)["covered"][role]


def visible_node_ids(user) -> set[int] | None:
    """None = unrestricted. A global grant of any role lets the user see the whole library."""
    if is_admin(user) or _compute(user)["global"]:
        return None
    return _compute(user)["visible"]


def visible_codes(user) -> set[str] | None:
    ids = visible_node_ids(user)
    if ids is None:
        return None
    return set(ProcessNode.objects.filter(id__in=ids).values_list("code", flat=True))


def writable_node_ids(user) -> set[int] | None:
    return covered_ids(user, MODELER)


def can_model_anywhere(user) -> bool:
    return is_admin(user) or any(r == MODELER for r, _ in _compute(user)["grants"])


def can_approve_anywhere(user) -> bool:
    return is_admin(user) or any(r == APPROVER for r, _ in _compute(user)["grants"])


def can_write_node(user, node: ProcessNode | None) -> bool:
    if node is None:  # creating an L1 function
        return has_global(user, MODELER)
    ids = writable_node_ids(user)
    return ids is None or node.pk in ids


def can_delete_node(user, node: ProcessNode) -> bool:
    """A grant's own root cannot be deleted through that grant (only from a broader scope)."""
    if has_global(user, MODELER):
        return True
    data = _compute(user)
    covered, roots = data["covered"][MODELER], data["roots"][MODELER]
    return node.pk in covered and (node.pk not in roots or node.parent_id in covered)


def can_approve_node(user, node: ProcessNode) -> bool:
    ids = covered_ids(user, APPROVER)
    return ids is None or node.pk in ids


def require_write(user, node: ProcessNode | None, what: str = "this item") -> None:
    if not can_write_node(user, node):
        if node is None:
            raise PermissionDenied("Adding an L1 function needs the Modeler role on the whole library.")
        raise PermissionDenied(f"You don't have the Modeler role on {node.shown} — you can view but not change {what}.")


def ancestors_of(node: ProcessNode) -> list[ProcessNode]:
    return node.ancestors()


def users_with(role: str, node: ProcessNode) -> list[dict]:
    """Who holds ``role`` on ``node`` — directly, inherited from an ancestor, or on the whole library."""
    chain = [node, *reversed(node.ancestors())]
    by_node = {n.pk: n for n in chain}
    out = []
    for g in AccessGrant.objects.filter(role=role).select_related("user", "node").filter(models_q_node_in([n.pk for n in chain])):
        if not g.user.is_active:
            continue
        out.append(
            {
                "user": g.user.username,
                "display_name": g.user.display_name or g.user.username,
                "scope": g.node.code if g.node_id else "ALL",
                "inherited": g.node_id != node.pk,
                "level": by_node[g.node_id].level if g.node_id else -1,
            }
        )
    return out


def models_q_node_in(ids: list[int]):
    from django.db.models import Q

    return Q(node_id__in=ids) | Q(node__isnull=True)


# ------------------------------------------------------------------ DRF integration
class BranchScopedMixin:
    """
    For ViewSets whose model belongs to a library node.
    ``branch_field`` is the path from the model to its ProcessNode ("" when the model *is* a ProcessNode).
    Filters what a user can see and enforces the Modeler role on create / update / delete / POST actions.
    """

    branch_field = "process"
    restrict_reads = True

    def _node_of(self, obj) -> ProcessNode | None:
        if not self.branch_field:
            return obj
        node = obj
        for part in self.branch_field.split("__"):
            node = getattr(node, part, None)
        return node

    def _node_from_data(self, data: dict, instance=None) -> ProcessNode | None:
        if not self.branch_field:
            return data.get("parent", getattr(instance, "parent", None))
        first, *rest = self.branch_field.split("__")
        node = data.get(first, getattr(instance, first, None) if instance else None)
        for part in rest:
            node = getattr(node, part, None)
        return node

    def get_queryset(self):
        qs = super().get_queryset()
        ids = visible_node_ids(self.request.user) if self.restrict_reads else None
        if ids is None:
            return qs
        return qs.filter(**{f"{self.branch_field}__id__in" if self.branch_field else "id__in": ids})

    def check_object_permissions(self, request, obj):
        super().check_object_permissions(request, obj)
        if request.method not in SAFE_METHODS and getattr(self, "action", None) not in getattr(self, "read_actions", ()):
            require_write(request.user, self._node_of(obj))

    def perform_create(self, serializer):
        require_write(self.request.user, self._node_from_data(serializer.validated_data))
        super().perform_create(serializer)

    def perform_update(self, serializer):
        require_write(self.request.user, self._node_from_data(serializer.validated_data, serializer.instance))
        super().perform_update(serializer)
