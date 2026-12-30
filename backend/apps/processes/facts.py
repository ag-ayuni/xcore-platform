"""
What the index, the overview and the analytics say about every process: how complete it is, its stage, its counts.

Working this out runs all quality checks over every activity and task, which takes seconds for a large library. The result is
therefore kept per process, in memory, next to a *fingerprint* of the rows it was worked out from. Each call reads the
fingerprints (a few grouped queries, whatever the size) and works out only the processes that changed, so a figure is never
older than the data: there is no expiry time and nothing to invalidate.

The rule that keeps this true: every change of a row sets ``updated_at``. ``save()`` does so by itself; a queryset
``update()`` has to name it.
"""

from __future__ import annotations

import json
import threading

from django.db.models import Count, Max, Prefetch, Sum

from apps.core.config import get_settings

from . import standard
from .models import Activity, ProcessDocument, ProcessMeasure, ProcessNode, ProcessVersion, Risk, Task

_kept: dict[int, tuple[tuple, dict]] = {}
_lock = threading.Lock()
CHUNK = 300
# columns that lists of processes do not show
LONG_TEXTS = ("description", "scope_exclusion", "policies", "to_be_activities", "previous_note", "next_note")


def light_versions() -> Prefetch:
    """The versions of a process without their diagrams (tens of kilobytes each)."""
    return Prefetch("versions", queryset=ProcessVersion.objects.defer("bpmn_xml"))


def _fingerprints(ids: set[int] | None) -> dict[int, tuple]:
    rules = json.dumps([get_settings()["standard"], get_settings()["modelling"]], sort_keys=True)
    procs = ProcessNode.objects.filter(level=3)
    if ids is not None:
        procs = procs.filter(pk__in=ids)
    out = {pk: [rules, parent, at] for pk, parent, at in procs.values_list("pk", "parent_id", "updated_at")}
    groups = [
        (model, field, {} if ids is None else {f"{field}__in": ids})
        for model, field in (
            (ProcessVersion, "process_id"),
            (Activity, "process_id"),
            (Task, "activity__process_id"),
            (ProcessMeasure, "process_id"),
            (Risk, "process_id"),
            (ProcessDocument, "process_id"),
        )
    ]
    for i, (model, field, only) in enumerate(groups):
        for pk, n, at in model.objects.filter(**only).order_by().values_list(field).annotate(n=Count("pk"), at=Max("updated_at")):
            if pk in out:
                out[pk].append((i, n, at))
    link = ProcessNode.next_processes.through
    for a, b in (("from_processnode_id", "to_processnode_id"), ("to_processnode_id", "from_processnode_id")):
        for pk, n, total in link.objects.order_by().values_list(a).annotate(n=Count("pk"), total=Sum(b)):
            if pk in out:
                out[pk].append((a, n, total))
    return {pk: tuple(v) for pk, v in out.items()}


def _work_out(p: ProcessNode) -> dict:
    checks = standard.checks(p)
    profile = standard.profile(p)
    acts = p.activities.all()
    return {
        "percent": profile["percent"],
        "missing": profile["missing_required"],
        "stage": standard.stage(p, checks),
        "checks_total": len(checks),
        "checks_failing": sum(1 for c in checks if c["required"] and not c["ok"]),
        "activities": len(acts),
        "tasks": sum(len(a.tasks.all()) for a in acts),
        "kpis": sum(1 for m in p.measures.all() if m.kind == ProcessMeasure.Kind.KPI),
        "risks": p.n_risks,
        "documents": p.n_documents,
    }


def for_processes(ids: set[int] | None = None) -> dict[int, dict]:
    """{process id: facts} of the L3 processes in ``ids`` (None = all). Do not change what is returned."""
    now = _fingerprints(ids)
    stale = [pk for pk, fp in now.items() if _kept.get(pk, (None,))[0] != fp]
    if stale:
        with _lock:  # one thread works them out, the others find them done
            stale = [pk for pk in stale if _kept.get(pk, (None,))[0] != now[pk]]
            for i in range(0, len(stale), CHUNK):
                rows = (
                    ProcessNode.objects.filter(pk__in=stale[i : i + CHUNK])
                    .select_related("parent__parent")
                    .prefetch_related(
                        light_versions(),
                        "measures",
                        "next_processes",
                        "previous_processes",
                        Prefetch("activities", queryset=Activity.objects.filter(in_current_model=True).order_by("order", "task_id")),
                        "activities__tasks",
                    )
                    .annotate(n_risks=Count("risks", distinct=True), n_documents=Count("documents", distinct=True))
                )
                for p in rows:
                    _kept[p.pk] = (now[p.pk], _work_out(p))
    if ids is None:
        for pk in _kept.keys() - now.keys():  # deleted processes
            _kept.pop(pk, None)
    return {pk: _kept[pk][1] for pk in now if pk in _kept}
