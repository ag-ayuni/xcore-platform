"""
Adoption & usage analytics.

``track(user, kind, key)`` counts page views (sent by the app when a page opens), sign-ins and API calls per user
and day. ``analytics(days)`` combines those counters with the audit trail (who changed what) and the state of the
process index (how far the content has come) for the *Adoption & usage* page.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, timedelta

from django.db import IntegrityError, transaction
from django.db.models import Count, F, Max, Sum
from django.utils import timezone

PAGES = {
    "": "Overview",
    "index": "Process Index",
    "organization": "Organization Structure",
    "kpis": "Enterprise KPI Library",
    "library": "Process Repository",
    "data-quality": "Data Quality Check",
    "approvals": "Approvals",
    "guide": "User Guide",
    "manage/access": "Users & Access",
    "manage/reference": "Reference Data",
    "manage/settings": "System Settings",
    "manage/audit": "Audit Trail",
    "manage/backup": "Backup & Restore",
    "manage/analytics": "Adoption & Usage",
    "manage/api": "API Access",
}
NOT_A_CHANGE = {"login", "logout", "export", "view"}


def track(user, kind: str, key: str = "") -> None:
    from .models import UsageDaily

    if not getattr(user, "is_authenticated", False):
        return
    day = timezone.localdate()
    key = (key or "")[:80]
    updated = UsageDaily.objects.filter(user=user, day=day, kind=kind, key=key).update(count=F("count") + 1)
    if not updated:
        try:
            with transaction.atomic():
                UsageDaily.objects.create(user=user, day=day, kind=kind, key=key, count=1)
        except IntegrityError:  # created by a parallel request
            UsageDaily.objects.filter(user=user, day=day, kind=kind, key=key).update(count=F("count") + 1)


def page_key(path: str) -> str:
    """'/library/ACM-FIN-13-066' → 'library'; '/manage/access' → 'manage/access'; unknown → 'other'."""
    parts = [p for p in (path or "/").split("?")[0].split("/") if p][:2]
    key = "/".join(parts).lower() if parts and parts[0] == "manage" else (parts[0].lower() if parts else "")
    return key if key in PAGES else "other"


def _role_of(user, grants: dict[int, set[str]]) -> str:
    if user.is_superuser or user.role == "admin":
        return "Administrator"
    roles = grants.get(user.pk, set())
    for r, label in (("modeler", "Modeler"), ("approver", "Approver"), ("viewer", "Viewer")):
        if r in roles:
            return label
    return "No access"


def analytics(days: int = 30) -> dict:
    from apps.accounts.models import ApiToken, User
    from apps.governance.models import ApprovalRequest
    from apps.processes import facts
    from apps.processes.models import AccessGrant, ProcessNode, ProcessVersion

    from .models import AuditEntry, UsageDaily

    today = timezone.localdate()
    start = today - timedelta(days=days - 1)
    since = timezone.now() - timedelta(days=days)
    people = list(User.objects.filter(is_api_client=False))
    people_ids = {u.pk for u in people}
    grants: dict[int, set[str]] = defaultdict(set)
    for uid, role in AccessGrant.objects.values_list("user_id", "role"):
        grants[uid].add(role)

    usage = UsageDaily.objects.filter(day__gte=start)
    audit = AuditEntry.objects.filter(at__gte=since, actor__isnull=False)
    changes = audit.exclude(action__in=NOT_A_CHANGE)

    # daily series
    series = {start + timedelta(days=i): {"active": set(), "views": 0, "logins": 0, "changes": 0} for i in range(days)}
    for row in usage.filter(user_id__in=people_ids).values("day", "kind", "user_id", "count"):
        d = series.get(row["day"])
        if d is None:
            continue
        d["active"].add(row["user_id"])
        if row["kind"] == "page":
            d["views"] += row["count"]
        elif row["kind"] == "login":
            d["logins"] += row["count"]
    for at, uid in changes.values_list("at", "actor_id"):
        d = series.get(timezone.localtime(at).date())
        if d is not None:
            d["changes"] += 1
            if uid in people_ids:
                d["active"].add(uid)

    per_user: dict[int, dict] = defaultdict(lambda: {"views": 0, "logins": 0, "changes": 0, "last": None})
    for row in usage.filter(user_id__in=people_ids).values("user_id", "kind").annotate(n=Sum("count"), last=Max("day")):
        u = per_user[row["user_id"]]
        u["views" if row["kind"] == "page" else "logins" if row["kind"] == "login" else "api"] = row["n"]
        u["last"] = max([x for x in (u["last"], row["last"]) if x], default=None)
    for row in changes.values("actor_id").annotate(n=Count("id"), last=Max("at")):
        if row["actor_id"] not in people_ids:
            continue
        u = per_user[row["actor_id"]]
        u["changes"] = row["n"]
        last = timezone.localtime(row["last"]).date()
        u["last"] = max([x for x in (u["last"], last) if x], default=None)
    active_ids = {uid for uid, v in per_user.items() if v["views"] or v["logins"] or v["changes"]}
    active_7 = set(UsageDaily.objects.filter(day__gte=today - timedelta(days=6), user_id__in=people_ids).values_list("user_id", flat=True))

    by_id = {u.pk: u for u in people}
    role_rows: dict[str, dict] = {}
    for u in people:
        if not u.is_active:
            continue
        r = _role_of(u, grants)
        row = role_rows.setdefault(r, {"role": r, "users": 0, "active": 0})
        row["users"] += 1
        row["active"] += u.pk in active_ids

    def user_row(uid: int) -> dict:
        u = by_id[uid]
        v = per_user.get(uid, {"views": 0, "logins": 0, "changes": 0, "last": None})
        last_login = timezone.localtime(u.last_login).date() if u.last_login else None
        last = max(filter(None, [v["last"], last_login]), default=None)
        return {
            "username": u.username,
            "display_name": u.display_name or u.username,
            "role": _role_of(u, grants),
            "views": v["views"],
            "logins": v["logins"],
            "changes": v["changes"],
            "last_seen": last.isoformat() if isinstance(last, date) else None,
        }

    top = sorted(active_ids, key=lambda uid: (-(per_user[uid]["changes"] * 3 + per_user[uid]["views"]), by_id[uid].username))
    inactive = [u.pk for u in people if u.is_active and u.pk not in active_ids]

    # content adoption: how far the index has come, per function
    procs = list(
        ProcessNode.objects.filter(level=3)
        .exclude(status=ProcessNode.Status.RETIRED)
        .select_related("parent__parent")
        .prefetch_related(facts.light_versions())
        .defer(*facts.LONG_TEXTS)
    )
    known = facts.for_processes()
    requested = set(ApprovalRequest.objects.values_list("process_code", flat=True))
    funnel = {"processes": len(procs), "profile_complete": 0, "detailed": 0, "submitted": 0, "approved": 0}
    fn_rows: dict[str, dict] = {}
    code_to_fn: dict[str, str] = {}
    for p in procs:
        fn = p.parent.parent if p.parent else None
        key = fn.code if fn else "—"
        code_to_fn[p.code] = key
        row = fn_rows.setdefault(
            key, {"code": key, "name": fn.name if fn else "", "processes": 0, "detailed": 0, "approved": 0, "changes": 0}
        )
        versions = list(p.versions.all())
        complete = not known.get(p.pk, {}).get("missing", True)
        detailed = bool(versions)
        approved = any(v.status == ProcessVersion.Status.APPROVED for v in versions)
        funnel["profile_complete"] += complete
        funnel["detailed"] += detailed
        funnel["submitted"] += p.code in requested or approved
        funnel["approved"] += approved
        row["processes"] += 1
        row["detailed"] += detailed
        row["approved"] += approved
    for code in changes.exclude(process_code="").values_list("process_code", flat=True):
        fn = code_to_fn.get(code)
        if fn is None:
            node = ProcessNode.objects.filter(code=code).first()
            fn = node.function_node().code if node else None
            code_to_fn[code] = fn
        if fn in fn_rows:
            fn_rows[fn]["changes"] += 1

    pages = Counter()
    for key, n in usage.filter(kind="page", user_id__in=people_ids).values_list("key").annotate(n=Sum("count")):
        pages[PAGES.get(key, "Other")] += n
    api_rows = []
    for row in usage.filter(kind="api").values("user__username", "user__display_name").annotate(n=Sum("count"), last=Max("day")):
        api_rows.append({"client": row["user__display_name"] or row["user__username"], "calls": row["n"], "last": row["last"].isoformat()})

    human_active = [u for u in people if u.is_active]
    return {
        "days": days,
        "from": start.isoformat(),
        "to": today.isoformat(),
        "kpis": {
            "users": len(human_active),
            "active": len(active_ids),
            "active_7": len(active_7 & {u.pk for u in human_active}),
            "adoption": round(100 * len(active_ids) / len(human_active)) if human_active else 0,
            "never": sum(1 for u in human_active if not u.last_login),
            "logins": sum(d["logins"] for d in series.values()),
            "views": sum(d["views"] for d in series.values()),
            "changes": changes.count(),
            "api_calls": sum(r["calls"] for r in api_rows),
            "api_clients": User.objects.filter(is_api_client=True, is_active=True).count(),
            "api_tokens": ApiToken.objects.filter(revoked_at__isnull=True).count(),
        },
        "daily": [
            {"day": d.isoformat(), "active": len(v["active"]), "views": v["views"], "logins": v["logins"], "changes": v["changes"]}
            for d, v in series.items()
        ],
        "pages": [{"page": k, "views": n} for k, n in pages.most_common()],
        "actions": [{"action": r["action"], "count": r["n"]} for r in changes.values("action").annotate(n=Count("id")).order_by("-n")[:10]],
        "roles": sorted(role_rows.values(), key=lambda r: r["role"]),
        "top_users": [user_row(uid) for uid in top[:10]],
        "inactive_users": [user_row(uid) for uid in inactive[:20]],
        "inactive_count": len(inactive),
        "funnel": funnel,
        "functions": sorted((r for r in fn_rows.values()), key=lambda r: (-r["changes"], -r["processes"], r["code"])),
        "api": sorted(api_rows, key=lambda r: -r["calls"]),
    }
