"""
The organization structure behind the library: business units → (domains) → functions → sub-functions → processes.

Nothing is kept here. The business units of a process are its *Applicable entities*, the domains its *Applicable domain* (both on
the profile, part E Applicability), so a function belongs to a business unit when one of its processes applies there. A process
that applies to several business units or domains is counted in each of them. The page puts the tree together, so that switching
the domain level on and off needs no new request.
"""

from __future__ import annotations

from apps.core.config import get_settings
from apps.core.models import ReferenceItem
from apps.hcm.models import BusinessUnit

from . import facts, standard
from .models import ProcessNode


def _named(used: set[str], names: list[tuple[str, str]]) -> list[dict]:
    """The codes in use with their names, in the order of the reference data; a code without a name shows itself."""
    known = [code for code, _name in names]
    rows = [{"code": code, "name": name} for code, name in names if code in used]
    return rows + [{"code": code, "name": code} for code in sorted(used - set(known))]


def build(nodes) -> dict:
    """``nodes``: the part of the library the user can see. Retired processes are left out."""
    nodes = nodes.prefetch_related(None).select_related(None)
    areas = list(nodes.filter(level__lt=3).order_by("level", "order", "code").values("pk", "code", "name", "level", "number", "parent_id"))
    code_of = {a["pk"]: a["code"] for a in areas}
    known = facts.for_processes()
    processes = []
    qs = (
        nodes.filter(level=3)
        .exclude(status=ProcessNode.Status.RETIRED)
        .prefetch_related(facts.light_versions())
        .defer(*facts.LONG_TEXTS)
        .order_by("order", "code")
    )
    for p in qs:
        if p.pk not in known or p.parent_id not in code_of:
            continue
        gov = standard.governance(p)
        processes.append(
            {
                "code": p.code,
                "name": p.name,
                "parent": code_of[p.parent_id],
                "units": list(dict.fromkeys(p.entities or [])),
                "domains": list(dict.fromkeys(p.domains or [])),
                "owner": p.owner,
                "sme": p.sme,
                "state": gov["state"],
                "version": gov["version"],
                "status": gov["status"],
                "approved": any(v.kind == "To-Be" and v.status == "Approved" for v in p.versions.all()),
                "stage": known[p.pk]["stage"]["name"],
                "delivery": p.delivery_location,
                "job_family": p.job_family,
                "sub_job_family": p.sub_job_family,
            }
        )
    units = list(BusinessUnit.objects.order_by("code").values_list("code", "name"))
    domains = list(ReferenceItem.objects.filter(category="domain").order_by("order", "name").values_list("code", "name"))
    org = get_settings()["organization"]
    return {
        "organization": {"name": org["name"], "short_name": org["short_name"]},
        "units": _named({u for p in processes for u in p["units"]}, units),
        "domains": _named({d for p in processes for d in p["domains"]}, domains),
        "functions": [{"code": a["code"], "name": a["name"], "number": a["number"]} for a in areas if a["level"] == 1],
        "sub_functions": [
            {"code": a["code"], "name": a["name"], "parent": code_of.get(a["parent_id"], "")} for a in areas if a["level"] == 2
        ],
        "processes": processes,
    }
