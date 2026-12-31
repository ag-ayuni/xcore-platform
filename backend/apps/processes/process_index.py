"""
The Al-Ayuni Business Process Index — initial hierarchy and process packs.

* ``fixtures/reference/process_index.json`` — the Reference sheet of the process profile template: 6 domains, 4 entities,
  the job architecture (job families and sub job families) and the 20 L1 functions with their 99 L2 sub-functions.
* ``fixtures/reference/process_bank.json`` — the 1,212 processes of the Process Data Bank (see ``process_bank.py``).
* ``fixtures/reference/processes/*.json`` — process packs: L3 processes with their process profile attributes, KPIs and
  a model description (roles, L4 activities, L5 tasks) that is turned into a BPMN 2.0 model with swimlanes.

``load()`` only adds what is missing, so it is safe to run on every start: names and attributes people changed
in the application are kept. With ``update=True``, and once when a new edition of the Process Data Bank comes with the
application, the names, order and job families of functions and sub-functions are refreshed too.
"""

from __future__ import annotations

import json
from pathlib import Path

from django.conf import settings
from django.db import transaction
from django.utils import timezone

FIXTURES = Path(settings.BASE_DIR) / "fixtures" / "reference"
INDEX_FILE = FIXTURES / "process_index.json"
PACKS = FIXTURES / "processes"


def index_data() -> dict:
    return json.loads(INDEX_FILE.read_text(encoding="utf-8"))


def pack_files() -> list[Path]:
    return sorted(PACKS.glob("*.json")) if PACKS.exists() else []


@transaction.atomic
def load_hierarchy(update: bool = False, functions: list[dict] | None = None) -> dict:
    from apps.core.models import ReferenceItem
    from apps.hcm.models import BusinessUnit, JobFamily, SubJobFamily

    from .models import ProcessNode

    data = index_data()
    functions = functions or data["functions"]
    out = {"domains": 0, "entities": 0, "job_families": 0, "sub_job_families": 0, "functions": 0, "sub_functions": 0, "skipped": []}
    for i, d in enumerate(data["domains"], start=1):
        item = ReferenceItem.objects.filter(category="domain", code=d["code"]).first()
        if item is None:
            ReferenceItem.objects.create(category="domain", code=d["code"], name=d["name"], order=i)
            out["domains"] += 1
    for e in data["entities"]:
        if not BusinessUnit.objects.filter(code=e["code"]).exists():
            BusinessUnit.objects.create(code=e["code"], name=e["name"])
            out["entities"] += 1
    for jf in data["job_families"]:
        if not JobFamily.objects.filter(code=jf["code"]).exists() and not JobFamily.objects.filter(name=jf["name"]).exists():
            JobFamily.objects.create(code=jf["code"], name=jf["name"])
            out["job_families"] += 1
    families = {f.name: f for f in JobFamily.objects.all()}
    by_code = {f.code: f for f in families.values()}
    jf_names = {jf["code"]: jf["name"] for jf in data["job_families"]}
    if update:  # a new spelling of a sub job family reaches everything that names it
        names = dict(SubJobFamily.objects.values_list("code", "name"))
        for s in data["sub_job_families"]:
            old = names.get(s["code"])
            if old and old != s["name"] and s["name"] not in names.values():
                SubJobFamily.objects.filter(code=s["code"]).update(name=s["name"])
                ProcessNode.objects.filter(sub_job_family=old).update(sub_job_family=s["name"], updated_at=timezone.now())
    for s in data["sub_job_families"]:
        family = by_code.get(s["job_family"]) or families.get(jf_names.get(s["job_family"], ""))
        if family is None or SubJobFamily.objects.filter(code=s["code"]).exists() or SubJobFamily.objects.filter(name=s["name"]).exists():
            continue
        SubJobFamily.objects.create(code=s["code"], name=s["name"], job_family=family)
        out["sub_job_families"] += 1

    for fi, f in enumerate(functions, start=1):
        fn = ProcessNode.objects.filter(code=f["code"]).first()
        if fn is not None and fn.level != ProcessNode.Level.FUNCTION:
            out["skipped"].append(f"{f['code']} exists as L{fn.level}")
            continue
        if fn is None:
            fn = ProcessNode.objects.create(
                code=f["code"], level=ProcessNode.Level.FUNCTION, name=f["name"], number=f["number"], order=fi, owner=""
            )
            out["functions"] += 1
        else:
            changed = []
            if fn.number is None:
                fn.number = f["number"]
                changed.append("number")
            if update:
                changed += _refresh(fn, name=f["name"], order=fi)
            if changed:
                fn.save(update_fields=[*changed, "updated_at"])
        for si, s in enumerate(f["sub_functions"], start=1):
            sub = ProcessNode.objects.filter(code=s["code"]).first()
            if sub is not None and (sub.level != ProcessNode.Level.SUB_FUNCTION or sub.parent_id != fn.pk):
                if sub.level == ProcessNode.Level.SUB_FUNCTION and update:
                    sub.parent = fn
                    sub.save(update_fields=["parent"])
                else:
                    out["skipped"].append(f"{s['code']} sits elsewhere")
                    continue
            if sub is None:
                ProcessNode.objects.create(
                    code=s["code"],
                    level=ProcessNode.Level.SUB_FUNCTION,
                    parent=fn,
                    name=s["name"],
                    order=si,
                    job_family=s["job_family"],
                    sub_job_family=s["sub_job_family"],
                )
                out["sub_functions"] += 1
            else:
                changed = []
                for fld in ("job_family", "sub_job_family"):
                    if not getattr(sub, fld):
                        setattr(sub, fld, s[fld])
                        changed.append(fld)
                if update:
                    changed += _refresh(sub, name=s["name"], order=si, job_family=s["job_family"], sub_job_family=s["sub_job_family"])
                if changed:
                    sub.save(update_fields=[*changed, "updated_at"])
    return out


def _refresh(node, **values) -> list[str]:
    changed = [f for f, v in values.items() if getattr(node, f) != v]
    for f in changed:
        setattr(node, f, values[f])
    return changed


PROFILE_FIELDS = (
    "description",
    "scope_exclusion",
    "start_trigger",
    "outcome",
    "previous_note",
    "next_note",
    "sme",
    "owner",
    "job_family",
    "sub_job_family",
    "entities",
    "domains",
    "in_projects",
    "delivery_location",
    "policies",
    "systems",
    "automation_level",
    "frequency",
    "volume",
    "scores",
)


@transaction.atomic
def load_pack(path: Path, user=None, refresh: bool = False) -> dict:
    """
    Add the processes of a pack that the library does not have yet (existing codes are left alone).
    ``refresh`` also rebuilds the KPIs / SLAs, model, activities and tasks of pack processes that exist but were never submitted
    (only their To-Be v1.0 draft) — to take a newer version of the pack.
    """
    from . import generator
    from .models import ProcessMeasure, ProcessNode, ProcessVersion, Risk

    pack = json.loads(path.read_text(encoding="utf-8"))
    added: list[str] = []
    refreshed: list[str] = []
    created: dict[str, dict] = {}
    for i, p in enumerate(pack["processes"], start=1):
        existing = ProcessNode.objects.filter(code=p["code"], level=ProcessNode.Level.PROCESS).first()
        if existing is not None:
            untouched = not existing.versions.exclude(status=ProcessVersion.Status.DRAFT).exists()
            if refresh and untouched and p.get("spec"):
                existing.name = p["name"]
                for f in PROFILE_FIELDS:
                    if f in p:
                        setattr(existing, f, p[f])
                existing.save()
                existing.measures.all().delete()
                for j, m in enumerate(p.get("measures", [])):
                    ProcessMeasure.objects.create(process=existing, order=j, **m)
                generator.generate_model(existing, p["spec"], user, source=f"the process pack {pack.get('name', path.stem)}")
                refreshed.append(existing.code)
            continue
        parent = ProcessNode.objects.filter(code=p["parent"], level=ProcessNode.Level.SUB_FUNCTION).first()
        if parent is None:
            continue
        node = ProcessNode.objects.create(
            code=p["code"],
            level=ProcessNode.Level.PROCESS,
            parent=parent,
            name=p["name"],
            order=p.get("order", i),
            status=p.get("status", ProcessNode.Status.ACTIVE),
            **{f: p[f] for f in PROFILE_FIELDS if f in p},
        )
        for j, m in enumerate(p.get("measures", [])):
            ProcessMeasure.objects.create(process=node, order=j, **m)
        for r in p.get("risks", []):
            Risk.objects.create(process=node, **r)
        created[node.code] = p
        added.append(node.code)
    # links once every process of the pack exists; unknown codes (another pack, another installation) are skipped
    for code, p in created.items():
        node = ProcessNode.objects.get(code=code)
        node.next_processes.set(ProcessNode.objects.filter(level=3, code__in=p.get("next", [])))
        node.previous_processes.set(ProcessNode.objects.filter(level=3, code__in=p.get("previous", [])))
        if p.get("spec"):
            generator.generate_model(node, p["spec"], user, source=f"the process pack {pack.get('name', path.stem)}")
    return {"pack": pack.get("name", path.stem), "added": added, "refreshed": refreshed}


def load(update: bool = False, with_packs: bool = True, user=None, refresh: bool = False, with_bank: bool = True) -> dict:
    """
    Everything the application comes with. The hierarchy and the packs add what is missing; an edition of the Process Data Bank is
    applied once, and has the last word on the fields it holds.
    """
    from . import list_model, process_bank

    data = process_bank.bank_data() if with_bank else None
    news = data is not None and not process_bank.applied(data)
    if news:
        process_bank.recode(data)
    out = {"hierarchy": load_hierarchy(update=update or news), "moved": [], "packs": [], "bank": None, "starters": None}
    if news:
        out["moved"] = process_bank.make_room(data)
    if with_packs:
        for path in pack_files():
            out["packs"].append(load_pack(path, user, refresh=refresh))
    if data is not None:
        out["bank"] = process_bank.load(data, user, force=refresh)
        out["starters"] = list_model.load_starters(user)
    return out
