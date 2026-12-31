"""
The Process Data Bank: the trusted source of the functions, sub-functions and processes of Al-Ayuni.

* ``fixtures/reference/process_bank.json`` — every process of the workbook with its details. It is part of the application, so a
  new installation starts with the whole library.
* ``read_workbook()`` reads the Excel workbook itself (sheet “Process Data Bank”), for a newer edition:
  ``python manage.py load_process_bank file.xlsx --dry-run``.

``load()`` applies an edition once. On that occasion the bank decides about the fields it holds (``FIELDS``): missing processes are
added, existing ones corrected; models, roles, tasks, KPIs and every other attribute stay. After that the library belongs to its
users: a restart changes nothing, whatever they edit or delete. Processes that the bank does not know are never touched.
"""

from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.core.exceptions import DomainError

from .process_index import index_data

FILE = Path(settings.BASE_DIR) / "fixtures" / "reference" / "process_bank.json"
BATCH = 400

# column of the workbook → key
COLUMNS = {
    "function": "function",
    "function code": "function_code",
    "subfunction": "sub_name",
    "sub-function code": "sub",
    "process type": "name",
    "process type code": "type_code",
    "applicable domain(s) - l0": "domains",
    "applicable entities": "entities",
    "max level": "max_level",
    "applicable in project": "in_projects",
    "onshore / offshore": "delivery_location",
    "sub-job family": "sub_job_family",
    "job family": "job_family",
    "to-be activities": "to_be_activities",
}
# what the bank decides
FIELDS = (
    "name",
    "order",
    "job_family",
    "sub_job_family",
    "entities",
    "domains",
    "max_level",
    "in_projects",
    "delivery_location",
    "to_be_activities",
    "source_name",
)


def bank_data(path: Path = FILE) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def checksum(data: dict) -> str:
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


# ------------------------------------------------------------------------------------------------ the workbook
def _codes(value) -> list[str]:
    """“EQP - ISB” → the codes in the order of the workbook."""
    return list(dict.fromkeys(re.findall(r"[A-Z]{3}", str(value or "").upper())))


def read_workbook(file_obj) -> tuple[dict, list[str]]:
    """(bank data, problems). The workbook is refused as a whole when a row cannot be used."""
    from openpyxl import load_workbook

    ws = load_workbook(file_obj, data_only=True, read_only=True).worksheets[0]
    rows = [[" ".join(c.split()) if isinstance(c, str) and i != 14 else c for i, c in enumerate(r)] for r in ws.iter_rows(values_only=True)]
    head_at = next((i for i, r in enumerate(rows[:20]) if "process type code" in {str(c).strip().lower() for c in r}), None)
    if head_at is None:
        raise DomainError("This is not the Process Data Bank: there is no column “Process Type Code”.", code="bad_file")
    head = [COLUMNS.get(str(c).strip().lower()) for c in rows[head_at]]
    if absent := [label for label, key in COLUMNS.items() if key not in head]:
        raise DomainError(f"Columns missing in the workbook: {', '.join(absent)}.", code="bad_file")
    problems: list[str] = []
    processes: list[dict] = []
    functions: dict[str, dict] = {}
    reference = index_data()
    families = {s["name"] for s in reference["sub_job_families"]}
    at = {key: i for i, key in enumerate(head)}
    sub_codes = {r[at["sub"]] for r in rows[head_at + 1 :]}
    for n, row in enumerate(rows[head_at + 1 :], start=head_at + 2):
        r = {k: v for k, v in zip(head, row, strict=False) if k}
        if not any(r.values()):
            continue
        m = re.fullmatch(r"(\d{2})-(\d{3})", str(r["type_code"] or "").strip())
        if not (m and r["function_code"] and r["sub"] and r["name"]):
            problems.append(f"Row {n}: function, sub-function, process type and a code like 01-001 are needed.")
            continue
        number, seq = int(m.group(1)), int(m.group(2))
        code = r["function_code"]
        key = f"{code}~1" if code in sub_codes else code  # used twice: see models.shown_code
        fn = functions.setdefault(key, {"code": key, "number": number, "name": r["function"], "sub_functions": {}})
        family = str(r["sub_job_family"] or "")
        if family not in families:
            problems.append(f"Row {n}: “{r['sub_job_family']}” is not a sub job family of the job architecture.")
        fn["sub_functions"].setdefault(
            r["sub"], {"code": r["sub"], "name": r["sub_name"], "job_family": r["job_family"], "sub_job_family": family}
        )
        processes.append(
            {
                "code": f"{r['sub']}-{code}-{number:02d}-{seq:03d}",
                "parent": r["sub"],
                "name": r["name"],
                "order": seq,
                "job_family": r["job_family"] or "",
                "sub_job_family": family,
                "entities": _codes(r["entities"]),
                "domains": _codes(r["domains"]),
                "max_level": str(r["max_level"] or ""),
                "in_projects": {"yes": True, "no": False}.get(str(r["in_projects"] or "").strip().lower()),
                "delivery_location": str(r["delivery_location"] or ""),
                "to_be_activities": str(r["to_be_activities"] or "").strip(),
            }
        )
    for code, times in Counter(p["code"] for p in processes).items():
        if times > 1:
            problems.append(f"{code} is listed {times} times.")
    for name, times in Counter((p["parent"], p["name"].lower()) for p in processes).items():
        if times > 1:
            problems.append(f"“{name[1]}” is listed {times} times in {name[0]}.")
    out = [{**f, "sub_functions": list(f["sub_functions"].values())} for f in functions.values()]
    return {"functions": out, "processes": processes}, problems


# ------------------------------------------------------------------------------------------------ the library
def applied(data: dict) -> bool:
    from .models import LibrarySource

    return LibrarySource.objects.filter(checksum=checksum(data)).exists()


@transaction.atomic
def recode(data: dict) -> int:
    """
    ``recode``: a function that got another code in this edition. The function and its processes take the new code, with their
    models, activities, tasks and history.
    """
    from apps.core.models import AuditEntry

    from .models import ProcessNode, shown_code
    from .services import change_code

    done = 0
    for r in data.get("recode", []):
        fn = ProcessNode.objects.filter(code=r["from"], level=1).first()
        if fn is None or ProcessNode.objects.filter(code=r["to"]).exists():
            continue
        AuditEntry.objects.filter(process_code=fn.code).update(process_code=r["to"])
        fn.code = r["to"]
        fn.save(update_fields=["code", "updated_at"])
        for p in ProcessNode.objects.filter(level=3, parent__parent=fn, code__contains=f"-{r['from']}-"):
            code = p.code.replace(f"-{r['from']}-", f"-{shown_code(r['to'])}-")
            if not ProcessNode.objects.filter(code=code).exists():
                change_code(p, code)
                done += 1
    return done


@transaction.atomic
def make_room(data: dict) -> list[str]:
    """
    ``moves``: a process of the library that holds a code which the bank gives to another process. It gets the free code named in
    the bank, with its model, activities, tasks and history, and is retired, because the bank does not list it.
    """
    from .models import ProcessNode
    from .services import change_code

    moved = []
    for m in data.get("moves", []):
        node = ProcessNode.objects.filter(code=m["code"], level=3, name=m["name"]).first()
        if node is None or ProcessNode.objects.filter(code=m["to"]).exists():
            continue
        change_code(node, m["to"])
        node.status = ProcessNode.Status.RETIRED
        node.save(update_fields=["status", "updated_at"])
        moved.append(f"{m['code']} → {m['to']}")
    return moved


@transaction.atomic
def load(data: dict | None = None, user=None, force: bool = False) -> dict:
    """Apply an edition of the bank. Returns {"applied": False} when the library already has it."""
    from apps.core import audit

    from . import services
    from .models import LibrarySource, ProcessNode

    data = data or bank_data()
    result = {"source": data.get("source", ""), "applied": False, "added": 0, "updated": 0, "unchanged": 0, "skipped": [], "extra": 0}
    if not force and applied(data):
        return result
    now = timezone.now()
    parents = dict(ProcessNode.objects.filter(level=2).values_list("code", "pk"))
    existing = {n.code: n for n in ProcessNode.objects.filter(level=3)}
    new, changed, renamed = [], [], []
    for p in data["processes"]:
        parent = parents.get(p["parent"])
        if parent is None:
            result["skipped"].append(f"{p['code']}: there is no sub-function {p['parent']}")
            continue
        values = {f: p.get(f, "") for f in FIELDS if f != "source_name"}
        values["source_name"] = p["name"]
        node = existing.pop(p["code"], None)
        if node is None:
            new.append(ProcessNode(code=p["code"], level=3, parent_id=parent, **values))
            continue
        if not values["delivery_location"]:  # empty in the bank: what the library knows stays
            values.pop("delivery_location")
        before = node.name
        differs = [f for f, v in values.items() if getattr(node, f) != v]
        if node.parent_id != parent:
            node.parent_id = parent
            differs.append("parent")
        if not differs:
            result["unchanged"] += 1
            continue
        for f in differs:
            if f != "parent":
                setattr(node, f, values[f])
        node.updated_at = now
        changed.append(node)
        if before != node.name:
            renamed.append((node, before))
    ProcessNode.objects.bulk_create(new, batch_size=BATCH)
    ProcessNode.objects.bulk_update(changed, [*FIELDS, "parent", "updated_at"], batch_size=BATCH)
    for node, before in renamed:
        services.rename_in_models(node, before)
    result |= {"applied": True, "added": len(new), "updated": len(changed), "extra": len(existing)}
    LibrarySource.objects.update_or_create(
        checksum=checksum(data),
        defaults={
            "name": result["source"][:200],
            "processes": len(data["processes"]),
            "added": len(new),
            "updated": len(changed),
        },
    )
    audit.record(
        user,
        "import",
        "process_node",
        "",
        f"{result['source'] or 'Process Data Bank'}: {len(new)} processes added, {len(changed)} updated, "
        f"{result['unchanged']} unchanged; {len(existing)} others in the library were left alone",
    )
    return result
