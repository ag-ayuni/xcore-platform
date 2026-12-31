"""Business rules for processes and versions. Views stay thin; all writes go through here."""

from __future__ import annotations

import re

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.core import audit
from apps.core.exceptions import DomainError

from . import bpmn
from .models import Activity, Lane, ProcessNode, ProcessVersion, Task


# ---------------------------------------------------------------- versions
def current_version(process: ProcessNode, kind: str = ProcessVersion.Kind.TO_BE) -> ProcessVersion | None:
    return process.versions.filter(kind=kind, status=ProcessVersion.Status.APPROVED).order_by("-approved_at").first()


def _next_version(process: ProcessNode, kind: str, base: str) -> str:
    major, _, minor = base.partition(".")
    taken = set(process.versions.filter(kind=kind).values_list("version", flat=True))
    n = int(minor or 0) + 1
    while f"{major}.{n}" in taken:
        n += 1
    return f"{major}.{n}"


@transaction.atomic
def new_draft(source: ProcessVersion, user, note: str = "") -> ProcessVersion:
    from .list_model import supersede

    open_one = source.process.versions.filter(
        kind=source.kind, status__in=[ProcessVersion.Status.DRAFT, ProcessVersion.Status.IN_REVIEW]
    ).first()
    if open_one and (
        open_one.status == ProcessVersion.Status.IN_REVIEW
        or source.status not in (ProcessVersion.Status.DRAFT, ProcessVersion.Status.SUPERSEDED)
    ):
        raise DomainError(
            f"{source.process.code} already has an open {source.kind} draft. Finish or discard it first.", code="draft_exists"
        )
    if open_one:
        supersede(open_one, user)
    draft = ProcessVersion.objects.create(
        process=source.process,
        kind=source.kind,
        version=_next_version(source.process, source.kind, source.version),
        status=ProcessVersion.Status.DRAFT,
        note=note or f"Created from v{source.version}",
        bpmn_xml=source.bpmn_xml,
        based_on=source,
        created_by=user,
        updated_by=user,
    )
    audit.record(
        user,
        "create",
        "process_version",
        draft.pk,
        f"Created {draft.kind} v{draft.version} draft from v{source.version}",
        process_code=draft.process.code,
    )
    if open_one and open_one != source and working_version(draft.process) == draft:
        sync_activities(draft, base_xml=open_one.bpmn_xml, exact=True)  # the activities go back to those of the earlier version
    write_back(draft)
    return draft


@transaction.atomic
def discard(version: ProcessVersion, user, delete) -> ProcessVersion | None:
    """
    Delete a draft. The earlier draft it was made from opens again; the activities, roles and tasks follow the version that is
    worked on then. Returns the reopened draft.
    """
    process, xml, before = version.process, version.bpmn_xml, version.based_on
    delete(version)
    reopened = None
    if before is not None and before.status == ProcessVersion.Status.SUPERSEDED:
        before.status = ProcessVersion.Status.DRAFT
        before.updated_by = user
        before.save(update_fields=["status", "updated_by", "updated_at"])
        reopened = before
    if version.kind == ProcessVersion.Kind.TO_BE and (working := working_version(process)) is not None:
        sync_activities(working, base_xml=xml, exact=reopened is not None)
        write_back(working)
    return reopened


@transaction.atomic
def save_model(
    version: ProcessVersion,
    xml: str,
    user,
    lane_renames: list[dict] | None = None,
    base_xml: str | None = None,
    merge_details: bool = True,
) -> ProcessVersion:
    """
    Save the BPMN model of a draft. ``lane_renames`` ([{"from": old, "to": new}]) carries renamed swimlanes so the
    role keeps its sub job family mapping, and its activities and L5 performers follow the new name.

    Two-way sync: the activities follow the model (names, roles, types, order), and every activity detail or L5
    task the modeler changed in the model (documentation, Process Hub metadata, gateway question, data objects) is
    written to the activity. ``base_xml`` is the model the editor started from; only what differs from it is a
    change, so details edited meanwhile on the Activities tab are kept. The saved model then carries every
    activity's details and tasks again.
    """
    if version.status != ProcessVersion.Status.DRAFT:
        raise DomainError("Only a Draft version can be edited. Create a new draft first.", code="not_draft")
    bpmn.parse(xml)  # validates; raises BpmnError
    for rename in lane_renames or []:
        rename_lane(version.process, rename.get("from", ""), rename.get("to", ""))
    base = base_xml if base_xml else version.bpmn_xml
    version.bpmn_xml = xml
    version.updated_by = user
    version.save(update_fields=["bpmn_xml", "updated_by", "updated_at"])
    if version.kind == ProcessVersion.Kind.TO_BE and working_version(version.process) == version:
        sync_activities(version, base_xml=base if merge_details else None, merge_details=merge_details)
        write_back(version)
    audit.record(
        user,
        "update",
        "process_version",
        version.pk,
        f"Saved BPMN model of {version.kind} v{version.version}",
        process_code=version.process.code,
    )
    return version


@transaction.atomic
def apply_approval(version: ProcessVersion, approver) -> ProcessVersion:
    """Called by governance once a checker approves. Retires the previous approved version of the same kind."""
    previous = version.process.versions.filter(kind=version.kind, status=ProcessVersion.Status.APPROVED).exclude(pk=version.pk)
    previous.update(status=ProcessVersion.Status.RETIRED, updated_at=timezone.now())
    version.status = ProcessVersion.Status.APPROVED
    version.approved_by = str(approver)
    version.approved_at = timezone.now()
    version.save(update_fields=["status", "approved_by", "approved_at", "updated_at"])
    if version.kind == ProcessVersion.Kind.TO_BE:
        sync_activities(version)
    return version


# ---------------------------------------------------------------- activities & lanes
@transaction.atomic
def sync_activities(version: ProcessVersion, base_xml: str | None = None, merge_details: bool = True, exact: bool = False) -> dict:
    """
    Make L4 activities match the model: add new tasks, refresh names/lanes/types, keep enrichment.

    With ``base_xml`` the details changed in the model since that base are written to the activities (see
    ``apply_model_changes``); without it, details in the model only fill what is still empty. ``exact`` is for going on from
    another version: the details and tasks become those of its model, also where it has none.
    """
    model = bpmn.parse(version.bpmn_xml)
    process = version.process
    existing = {a.task_id: a for a in process.activities.all()}
    seen, added = set(), 0
    for task in model.tasks:
        seen.add(task.task_id)
        activity = existing.get(task.task_id) or Activity(process=process, task_id=task.task_id)
        added += activity.pk is None
        activity.name = task.name[:250]
        activity.bpmn_type = task.bpmn_type
        if activity.pk and activity.lane and task.lane and activity.lane != task.lane[:150]:
            # the activity moved to another role: the tasks its role performed go with it
            activity.tasks.filter(performer=activity.lane).update(performer=task.lane[:150], updated_at=timezone.now())
        activity.lane = task.lane[:150]
        activity.parent_task = task.parent_task
        activity.parent_name = task.parent_name[:250]
        activity.order = task.order
        activity.in_current_model = True
        activity.save()
    removed = process.activities.exclude(task_id__in=seen).update(in_current_model=False, updated_at=timezone.now())
    if not merge_details:
        imported = 0
    elif base_xml is not None:
        imported = apply_model_changes(process, base_xml, version.bpmn_xml, exact)
    else:
        imported = apply_model_metadata(process, version.bpmn_xml)
    sync_lanes(process, model.lanes)
    return {
        "activities": len(model.tasks),
        "added": added,
        "not_in_model": removed,
        "lanes": len(model.lanes),
        "metadata_imported": imported,
    }


def sync_lanes(process: ProcessNode, drawn: list[str]) -> None:
    """
    The roles of a process are the swimlanes of its model and the performers of its L5 tasks (swimlanes of the L5
    diagrams). Roles that are in neither any more are kept, marked as not in the model.
    """
    from apps.core.config import reference_names
    from apps.hcm.models import SubJobFamily

    names = {n.lower(): n for n in reversed(drawn)}
    performers = Task.objects.filter(activity__process=process, activity__in_current_model=True).exclude(performer="")
    extra = []
    for name in performers.order_by("activity__order", "order").values_list("performer", flat=True):
        name = " ".join(name.split())
        if name and name.lower() not in names:
            names[name.lower()] = name
            extra.append(name)
    externals = {n.lower() for n in reference_names("external_party")} | {
        "supplier",
        "customer",
        "client",
        "vendor",
        "contractor",
        "subcontractor",
        "consultant",
    }
    for i, name in enumerate([*drawn, *extra]):
        lane = Lane.objects.filter(process=process, name__iexact=name).first()
        if lane is None:
            external = name.lower() in externals
            Lane.objects.create(
                process=process,
                name=name[:150],
                order=i,
                is_external=external,
                # a lane named like a sub job family of the job architecture is mapped to it at once
                sub_job_family=None if external else SubJobFamily.objects.filter(name__iexact=name.strip()).first(),
            )
        else:
            lane.order, lane.in_model = i, True
            lane.save(update_fields=["order", "in_model"])
    for lane in process.lanes.filter(in_model=True):
        if lane.name.lower() not in names:
            lane.in_model = False
            lane.save(update_fields=["in_model"])


def apply_model_metadata(process: ProcessNode, xml: str) -> int:
    """Fill empty activity details and missing L5 tasks from documentation / hub:* metadata in the model.

    Details already maintained in the Process Hub are never overwritten; tasks are added only to activities without tasks.
    """
    from . import bpmn_meta
    from .models import Task

    meta = bpmn_meta.read(xml)
    if not meta:
        return 0
    text_fields = {f.name: f.max_length for f in Activity._meta.get_fields() if getattr(f, "max_length", None)}
    count = 0
    for act in process.activities.filter(task_id__in=list(meta), in_current_model=True).prefetch_related("tasks"):
        item = meta[act.task_id]
        changed = False
        if item["documentation"] and not act.description:
            act.description = item["documentation"][:4000]
            changed = True
        for field, value in item["activity"].items():
            if field in ("sequence", "lane"):
                continue
            if field == "handoff_to":
                if not act.handoff_to_id and value:
                    target = ProcessNode.objects.filter(level=3, code=value).exclude(pk=process.pk).first()
                    if target:
                        act.handoff_to = target
                        changed = True
            elif field == "traceable":
                pass
            elif field == "automation":
                if value in Activity.Automation.values and not act.automation_locked and act.automation == Activity.Automation.MANUAL:
                    act.automation = value
                    changed = True
            elif field in text_fields and not getattr(act, field):
                setattr(act, field, str(value)[: text_fields[field]])
                changed = True
        if changed:
            act.save()
            count += 1
        if item["tasks"] and not act.tasks.exists():
            task_len = {f.name: f.max_length for f in Task._meta.get_fields() if getattr(f, "max_length", None)}
            for rec in item["tasks"]:
                rec = _with_defaults(act, rec)
                values = {
                    k: (str(v)[: task_len[k]] if k in task_len else v)
                    for k, v in rec.items()
                    if k in task_len or k in ("order", "is_control", "may_wait", "validation_rules")
                }
                if values.get("description"):
                    Task.objects.create(activity=act, **values)
            count += 1
    return count


def _set_detail(act: Activity, field: str, value, text_fields: dict) -> bool:
    """Write one detail read from the model to an activity; True when it changed."""
    value = "" if value is None else value
    if field == "handoff_to":
        target = ProcessNode.objects.filter(level=3, code=value).exclude(pk=act.process_id).first() if value else None
        if act.handoff_to_id != getattr(target, "pk", None):
            act.handoff_to = target
            return True
        return False
    if field == "automation":
        if value in Activity.Automation.values and act.automation != value and not act.automation_locked:
            act.automation = value
            return True
        return False
    if field in text_fields:
        value = str(value)[: text_fields[field]]
        if getattr(act, field) != value:
            setattr(act, field, value)
            return True
    return False


def _task_rows(tasks: list[dict]) -> list[tuple]:
    keys = ("description", "performer", "system_screen", "transaction", "form_used", "validation_rules")
    keys += ("evidence_retained", "escalation_rule", "frequency", "is_control", "may_wait", "bpmn_type", "element_id")
    return [tuple(str(t.get(k, "")).strip() if not isinstance(t.get(k), bool) else t.get(k) for k in keys) for t in tasks]


def _with_defaults(act: Activity, rec: dict) -> dict:
    """A box someone drew in the L5 diagram starts with the role and system of its activity."""
    if not rec.get("new_box"):
        return rec
    return {**rec, "performer": rec.get("performer") or act.lane, "system_screen": rec.get("system_screen") or act.system}


def _replace_tasks(act: Activity, tasks: list[dict]) -> None:
    """Make the L5 tasks of an activity those of the model; a task that is still drawn stays the same record."""
    from .models import Task

    task_len = {f.name: f.max_length for f in Task._meta.get_fields() if getattr(f, "max_length", None)}
    existing = {t.element_id: t for t in act.tasks.all() if t.element_id}
    kept = []
    for order, rec in enumerate(sorted(tasks, key=lambda t: t.get("order", 0)), start=1):
        if not (rec.get("description") or "").strip():
            continue
        rec = _with_defaults(act, rec)
        task = existing.pop(rec.get("element_id") or "", None) or Task(activity=act)
        for name, length in task_len.items():
            setattr(task, name, str(rec.get(name) or "")[:length])
        task.validation_rules = str(rec.get("validation_rules") or "")
        task.is_control, task.may_wait, task.order = bool(rec.get("is_control")), bool(rec.get("may_wait")), order
        task.save()
        kept.append(task.pk)
    act.tasks.exclude(pk__in=kept).delete()


def apply_model_changes(process: ProcessNode, base_xml: str, xml: str, exact: bool = False) -> int:
    """
    Write to the activities what the modeler changed in the model since ``base_xml``: documentation, Process Hub
    activity metadata, the gateway question and data objects the diagram shows, and the L5 tasks. Details not
    changed in the model are left as they are (they may have been edited on the Activities tab meanwhile). An
    activity that is new in the model takes every detail the model has for it.
    """
    from . import bpmn_meta

    try:
        base_ids = {t.task_id for t in bpmn.parse(base_xml).tasks}
    except bpmn.BpmnError:
        base_ids = set()
    base, new = bpmn_meta.read(base_xml), bpmn_meta.read(xml)
    base_subs, new_subs = bpmn_meta.drawn_as_sub_process(base_xml), bpmn_meta.drawn_as_sub_process(xml)
    empty = {"documentation": "", "activity": {}, "tasks": []}
    text_fields = {f.name: f.max_length for f in Activity._meta.get_fields() if getattr(f, "max_length", None)}
    fields = [f for f in bpmn_meta.ACTIVITY_ATTRS if f not in ("sequence", "lane", "traceable")]
    count = 0
    for act in process.activities.filter(in_current_model=True).select_related("handoff_to").prefetch_related("tasks"):
        n = new.get(act.task_id, empty)
        if act.task_id not in base_ids:
            b = empty
            fresh = True
        else:
            b = base.get(act.task_id, empty)
            fresh = False
        changed = False
        if (
            n["documentation"] != b["documentation"]
            and (n["documentation"] or not fresh)
            or exact
            and n["documentation"] != act.description
        ):
            act.description = n["documentation"][:4000]
            changed = True
        for f in fields:
            nv, bv = n["activity"].get(f, ""), b["activity"].get(f, "")
            if exact or nv != bv and (nv or not fresh):
                changed |= _set_detail(act, f, nv, text_fields)
        if changed:
            act.save()
            count += 1
        # turning the activity back into a plain task box (the wrench menu) drops its diagram, not its tasks
        redrawn = act.task_id in base_subs and act.task_id not in new_subs and not n["tasks"]
        if exact or (_task_rows(n["tasks"]) != _task_rows(b["tasks"]) and (n["tasks"] or not fresh) and not redrawn):
            _replace_tasks(act, n["tasks"])
            count += 1
    return count


def refresh_paths(version: ProcessVersion | None) -> int:
    """
    The paths of every decision that is drawn (“Yes → 03; No → end”) as text on its activity, with today's activity
    numbers: inserting or moving an activity renumbers them.
    """
    from . import bpmn_meta

    if version is None:
        return 0
    paths, changed = bpmn_meta.decision_paths(version.bpmn_xml), 0
    for act in version.process.activities.filter(in_current_model=True, task_id__in=list(paths)):
        if act.decision_exits != paths[act.task_id]:
            Activity.objects.filter(pk=act.pk).update(decision_exits=paths[act.task_id], updated_at=timezone.now())
            changed += 1
    return changed


def write_back(version: ProcessVersion | None) -> bool:
    """
    Put the activity details and L5 tasks into the working draft's model (documentation, Process Hub metadata, the
    gateway question, data object names), so the model and the Activities tab always say the same thing.
    Approved and in-review versions are never changed.
    """
    from . import bpmn_meta, standard

    if version is None or version.status != ProcessVersion.Status.DRAFT or version.kind != ProcessVersion.Kind.TO_BE:
        return False
    if working_version(version.process) != version:
        return False
    process = version.process
    refresh_paths(version)
    acts = list(
        process.activities.filter(in_current_model=True).select_related("handoff_to").prefetch_related("tasks").order_by("order", "task_id")
    )
    try:
        xml = bpmn_meta.enrich(version.bpmn_xml, process, acts, standard.sequence_map(acts))
        lanes = bpmn.parse(xml).lanes
    except bpmn.BpmnError:
        return False
    if xml != version.bpmn_xml:
        version.bpmn_xml = xml
        version.save(update_fields=["bpmn_xml", "updated_at"])
    for act in acts:  # which box draws which task
        for t in act.tasks.all():
            Task.objects.filter(pk=t.pk).exclude(element_id=t.element_id).update(element_id=t.element_id)
    sync_lanes(process, lanes)
    return True


def complete_tasks(process: ProcessNode) -> list[ProcessVersion]:
    """
    Draw the recorded L5 tasks into the approved and in-review To-Be models that have none of them (models made
    before the Process Hub drew tasks, or with tasks added after the approval). The activities, roles, gateways and
    flow stay exactly as approved: every activity only gets its own diagram. Each change is in the audit trail.
    """
    from apps.core import audit

    from . import bpmn_meta, standard

    acts = list(
        process.activities.filter(in_current_model=True).select_related("handoff_to").prefetch_related("tasks").order_by("order", "task_id")
    )
    ids = {a.task_id for a in acts}
    done = []
    if not any(a.tasks.all() for a in acts):
        return done
    open_states = (ProcessVersion.Status.APPROVED, ProcessVersion.Status.IN_REVIEW)
    for version in process.versions.filter(kind=ProcessVersion.Kind.TO_BE, status__in=open_states):
        try:
            before = bpmn.parse(version.bpmn_xml)
            if "<hub:task" in bpmn.modernise(version.bpmn_xml) or {t.task_id for t in before.tasks} != ids:
                continue
            xml = bpmn_meta.enrich(version.bpmn_xml, process, acts, standard.sequence_map(acts), draw_details=False)
            root = bpmn_meta._root(xml)
            bpmn_meta.free_gateway_labels(root)
            xml = bpmn_meta._text(root)
            after = bpmn.parse(xml)
        except bpmn.BpmnError:
            continue
        same = [(t.task_id, t.name, t.bpmn_type, t.lane, t.order) for t in after.tasks]
        if same != [(t.task_id, t.name, t.bpmn_type, t.lane, t.order) for t in before.tasks]:
            continue  # never touch what was approved
        version.bpmn_xml = xml
        ProcessVersion.objects.filter(pk=version.pk).update(bpmn_xml=xml)  # its dates stay those of the approval
        if version == working_version(process):
            for act in acts:
                for t in act.tasks.all():
                    Task.objects.filter(pk=t.pk).exclude(element_id=t.element_id).update(element_id=t.element_id)
        count = sum(len(a.tasks.all()) for a in acts)
        audit.record(
            None,
            "update",
            "process_version",
            version.pk,
            f"Drew the {count} recorded L5 tasks into {version.kind} v{version.version}; activities, roles and flow unchanged",
            process_code=process.code,
        )
        done.append(version)
    return done


def write_back_process(process: ProcessNode) -> bool:
    """After an activity or task changed: refresh the working draft's model of its process."""
    return write_back(working_version(process))


# ---------------------------------------------------------------- controls
def sod_conflicts(process: ProcessNode) -> list[dict]:
    lanes = {lane.name: lane for lane in process.lanes.select_related("sub_job_family")}
    acts = {a.task_id: a for a in process.activities.filter(in_current_model=True)}
    out = []
    for rule in settings.XCORE["SOD_RULES"]:
        a, b = acts.get(rule["a"]), acts.get(rule["b"])
        if not (a and b):
            continue
        la, lb = lanes.get(a.lane), lanes.get(b.lane)
        sa = la.sub_job_family_id if la else None
        sb = lb.sub_job_family_id if lb else None
        out.append(
            {
                "rule": f"{rule['a']} ⟂ {rule['b']}",
                "why": rule["why"],
                "a": {"task_id": a.task_id, "name": a.name, "lane": a.lane, "sub_job_family": sa},
                "b": {"task_id": b.task_id, "name": b.name, "lane": b.lane, "sub_job_family": sb},
                "conflict": bool(sa and sa == sb),
            }
        )
    return out


def steps_to_tasks(activity: Activity) -> int:
    """Turn the legacy free-text steps of an activity into L5 tasks (one per line or "·" item)."""
    from .models import Task

    if activity.tasks.exists() or not activity.steps.strip():
        return 0
    parts = [p.strip(" -•\t") for p in re.split(r"[\n·]", activity.steps)]
    n = 0
    for i, text in enumerate([p for p in parts if p], start=1):
        Task.objects.create(
            activity=activity, order=i, description=text[:300], performer=activity.lane[:150], system_screen=activity.system[:200]
        )
        n += 1
    return n


def int_or_none(value) -> int | None:
    """An id sent by a client; anything that is not a whole number is refused."""
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError) as exc:
        raise DomainError("Send a number.", code="bad_number") from exc


def missing_main_data(process: ProcessNode) -> list[str]:
    """Required L3 profile attributes that are still empty (Corporate Process Modelling Standard v2.0)."""
    from . import standard

    return standard.missing_required(process)


def quality_checklist(process: ProcessNode) -> list[dict]:
    """Standard v2.0 checks (L3 / L4 / L5) followed by model and governance checks."""
    from . import standard

    acts = list(process.activities.filter(in_current_model=True))
    lanes = list(process.lanes.all())
    tobe = current_version(process)
    asis = current_version(process, ProcessVersion.Kind.AS_IS)
    conflicts = [c for c in sod_conflicts(process) if c["conflict"]]
    unmapped = [lane.name for lane in lanes if not lane.is_external and not lane.sub_job_family_id]
    no_system = [a.task_id for a in acts if a.automation != Activity.Automation.MANUAL and not a.system]

    def check(cid, label, ok, detail="", required=False):
        return {"id": cid, "level": "Model", "label": label, "ok": bool(ok), "detail": detail, "required": required}

    return [
        *standard.checks(process),
        check("asis", "An approved As-Is model exists", asis, f"As-Is v{asis.version}" if asis else "No approved As-Is"),
        check("tobe", "An approved To-Be model exists", tobe, f"To-Be v{tobe.version}" if tobe else "No approved To-Be"),
        check("lanes", "Every lane is a sub job family or an external party", not unmapped, ", ".join(unmapped)),
        check("systems", "Non-manual activities name their system", not no_system, ", ".join(no_system)),
        check("sod", "No segregation-of-duties conflict", not conflicts, ", ".join(c["rule"] for c in conflicts), required=True),
    ]


# ---------------------------------------------------------------- new nodes & starter models
LEVEL_CHILD = {1: "sub-function", 2: "process"}


def starter_bpmn(code: str, name: str) -> str:
    """A minimal, valid BPMN 2.0 model (start → first activity → end) with diagram layout."""
    from xml.sax.saxutils import escape

    pid = "P_" + "".join(ch if ch.isalnum() else "_" for ch in code)
    n = escape(name, {'"': "&quot;"})
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Defs_{pid}" targetNamespace="http://al-ayuni.com/process-hub" exporter="The Process Hub" exporterVersion="1.1">
  <bpmn:process id="{pid}" name="{n}" isExecutable="false">
    <bpmn:startEvent id="S-{code}" name="Trigger"><bpmn:outgoing>F1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:userTask id="T-{code}-01" name="First activity"><bpmn:incoming>F1</bpmn:incoming><bpmn:outgoing>F2</bpmn:outgoing></bpmn:userTask>
    <bpmn:endEvent id="E-{code}" name="Outcome"><bpmn:incoming>F2</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="F1" sourceRef="S-{code}" targetRef="T-{code}-01" />
    <bpmn:sequenceFlow id="F2" sourceRef="T-{code}-01" targetRef="E-{code}" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D_{pid}"><bpmndi:BPMNPlane id="PL_{pid}" bpmnElement="{pid}">
    <bpmndi:BPMNShape id="S-{code}_di" bpmnElement="S-{code}"><dc:Bounds x="160" y="122" width="36" height="36" /></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="T-{code}-01_di" bpmnElement="T-{code}-01"><dc:Bounds x="250" y="100" width="120" height="80" /></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="E-{code}_di" bpmnElement="E-{code}"><dc:Bounds x="432" y="122" width="36" height="36" /></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="F1_di" bpmnElement="F1"><di:waypoint x="196" y="140" /><di:waypoint x="250" y="140" /></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="F2_di" bpmnElement="F2"><di:waypoint x="370" y="140" /><di:waypoint x="432" y="140" /></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>
"""


def on_node_created(node: ProcessNode, user) -> None:
    """A new process starts with its Process Details only; L4 / L5 detailing starts on request (start_detailing)."""
    return None


DEFAULT_ACTIVITY = "Perform the first activity"


def is_detailed(process: ProcessNode) -> bool:
    """Has the L4 / L5 detailing started — is there a model version?"""
    return process.versions.exists()


def start_detailing(process: ProcessNode, user, role: str = "", activity: str = "", task: str = "", from_list: bool = False) -> dict:
    """
    Start the L4 / L5 detailing of a process: create the To-Be v1.0 draft with an initial BPMN model — start
    event (the trigger) → one activity in one swimlane → end event (the outcome) — and, when given, its first L5
    task (optional), so the
    Activities (L4) & Tasks (L5) tab and the Model tab open with something to build on.

    ``from_list``: take the TO-BE activities of the process instead — one L4 activity per step or, when the list has headings,
    one per heading with its steps as L5 tasks. All of them stand in the one swimlane until somebody assigns the roles.
    """
    from apps.hcm.models import SubJobFamily

    from . import generator

    if process.level != ProcessNode.Level.PROCESS:
        raise DomainError("Detailing is for L3 processes.", code="not_process")
    if is_detailed(process):
        raise DomainError("The detailing of this process has already started.", code="already_detailed")
    if from_list:
        from . import list_model

        return list_model.generate(process, user, list_model.LISTED, role)
    sjf = SubJobFamily.objects.filter(name=process.sub_job_family).first() if process.sub_job_family else None
    role = " ".join(str(role or "").split())[:150] or (sjf.name if sjf else "Process role")
    activity = " ".join(str(activity or "").split())[:250] or DEFAULT_ACTIVITY
    task = " ".join(str(task or "").split())[:300]  # optional: an activity may start without L5 tasks
    system = process.systems.split(",")[0].strip() if process.systems else ""
    steps = [{"name": activity, "tasks": [task] if task else []}]
    spec = {
        "trigger": process.start_trigger or "Start",
        "outcome": process.outcome or "End",
        "roles": [{"name": role, "sub_job_family": sjf.code if sjf and sjf.name == role else None}],
        "activities": [
            {
                "name": s["name"][:250],
                "description": s["name"] if len(s["name"]) > 250 else "",  # nothing of a long step is lost
                "role": role,
                "type": "user",
                "system": system,
                "tasks": [{"description": t[:300], "performer": role} for t in s["tasks"]],
            }
            for s in steps
        ],
    }
    return generator.generate_model(process, spec, user, source="Start detailing")


# ---------------------------------------------------------------- compare two models
def compare_versions(a: ProcessVersion, b: ProcessVersion) -> dict:
    """Activity-level diff from version a (base) to version b (target)."""
    ma, mb = bpmn.parse(a.bpmn_xml), bpmn.parse(b.bpmn_xml)
    ta = {t.task_id: t for t in ma.tasks}
    tb = {t.task_id: t for t in mb.tasks}
    added = [tb[k].__dict__ for k in tb if k not in ta]
    removed = [ta[k].__dict__ for k in ta if k not in tb]
    changed = []
    for k in ta.keys() & tb.keys():
        fields = [f for f in ("name", "bpmn_type", "lane", "parent_name") if getattr(ta[k], f) != getattr(tb[k], f)]
        if fields:
            changed.append(
                {
                    "task_id": k,
                    "fields": fields,
                    "before": {f: getattr(ta[k], f) for f in fields},
                    "after": {f: getattr(tb[k], f) for f in fields},
                    "name": tb[k].name,
                }
            )
    changed.sort(key=lambda c: c["task_id"])

    def side(v: ProcessVersion, model) -> dict:
        drawn = {tag: len(re.findall(rf"<bpmn:{tag}\b", v.bpmn_xml)) for tag in ("exclusiveGateway", "inclusiveGateway", "parallelGateway")}
        return {
            "id": v.pk,
            "label": f"{v.kind} v{v.version}",
            "status": v.status,
            "note": v.note,
            "tasks": len(model.tasks),
            "lanes": len(model.lanes),
            "gateways": sum(drawn.values()) + len(re.findall(r"<bpmn:(?:eventBased|complex)Gateway\b", v.bpmn_xml)),
            "l5_tasks": len(re.findall(r"<hub:task\b", v.bpmn_xml)),
        }

    return {
        "base": side(a, ma),
        "target": side(b, mb),
        "added": added,
        "removed": removed,
        "changed": changed,
        "unchanged": len(ta.keys() & tb.keys()) - len(changed),
        "lanes_added": [x for x in mb.lanes if x not in ma.lanes],
        "lanes_removed": [x for x in ma.lanes if x not in mb.lanes],
    }


def working_version(process: ProcessNode) -> ProcessVersion | None:
    """The To-Be the team works on: the open draft (or the one in review), else the approved one."""
    open_version = (
        process.versions.filter(kind=ProcessVersion.Kind.TO_BE, status__in=[ProcessVersion.Status.DRAFT, ProcessVersion.Status.IN_REVIEW])
        .order_by("-created_at")
        .first()
    )
    return open_version or current_version(process)


def sync_if_working(version: ProcessVersion) -> None:
    """
    L4 activities, L5 tasks and roles follow the working To-Be: the open draft while there is one, so the
    activity list, the roles and the diagram are always the same thing, whichever one the modeler edits.
    """
    if version.kind == ProcessVersion.Kind.TO_BE and working_version(version.process) == version:
        sync_activities(version)


sync_if_no_approved_tobe = sync_if_working  # backwards-compatible name


def rename_lane(process: ProcessNode, old: str, new: str) -> None:
    """Rename a role everywhere: the lane record, the activities it performs and the L5 tasks it performs."""
    old, new = " ".join(old.split()), " ".join(new.split())
    if not old or not new or old == new:
        return
    lane = Lane.objects.filter(process=process, name__iexact=old).first()
    clash = Lane.objects.filter(process=process, name__iexact=new).exclude(pk=getattr(lane, "pk", None)).first()
    if clash is not None and lane is not None:
        busy = Activity.objects.filter(process=process, lane__iexact=new, in_current_model=True).exists()
        if busy or clash.sub_job_family_id or clash.is_external:
            raise DomainError(f"There is already a role called “{new}”. Choose another name.", code="lane_exists")
        clash.delete()
    if lane is not None and lane.name != new:
        lane.name = new[:150]
        lane.save(update_fields=["name"])
    Activity.objects.filter(process=process, lane__iexact=old).update(lane=new[:150], updated_at=timezone.now())
    Task.objects.filter(activity__process=process, performer__iexact=old).update(performer=new[:150], updated_at=timezone.now())


def rename_lane_in_model(process: ProcessNode, old: str, new: str) -> None:
    """A role renamed outside the model (roles list, API): rename its swimlane in the working draft too."""
    from . import bpmn_meta

    version = working_version(process)
    if version is None or version.status != ProcessVersion.Status.DRAFT or version.kind != ProcessVersion.Kind.TO_BE:
        return
    xml = bpmn_meta.rename_lane(version.bpmn_xml, old, new)
    if xml != version.bpmn_xml:
        version.bpmn_xml = xml
        version.save(update_fields=["bpmn_xml", "updated_at"])
    write_back(version)


# ---------------------------------------------------------------- copy a process
COPY_PARTS = ("as_is", "measures", "risks", "documents", "links")


def _rewrite_codes(xml: str, old_code: str, new_code: str, old_name: str, new_name: str) -> str:
    """The copied model: element ids that carry the process code, and the pool named after the process."""
    from xml.sax.saxutils import escape

    def attr(s: str) -> str:
        return escape(s, {'"': "&quot;"})

    xml = xml.replace(old_code, new_code)
    if old_name and new_name and old_name != new_name:
        xml = xml.replace(f'name="{attr(old_name)}"', f'name="{attr(new_name)}"')
    return xml


def rename_in_models(process: ProcessNode, old_name: str) -> None:
    """The pool of a model carries the name of the process."""
    from xml.sax.saxutils import escape

    old, new = (f'name="{escape(n, {chr(34): "&quot;"})}"' for n in (old_name, process.name))
    for v in process.versions.all():
        if old in v.bpmn_xml:
            v.bpmn_xml = v.bpmn_xml.replace(old, new)
            v.save(update_fields=["bpmn_xml", "updated_at"])


@transaction.atomic
def change_code(process: ProcessNode, code: str) -> None:
    """Give a process another code, with everything that carries it: models, activity and task ids, risks, documents, history."""
    from apps.core.models import AuditEntry

    from .models import ProcessDocument, Risk

    old = process.code
    if ProcessNode.objects.filter(code=code).exists():
        raise DomainError(f"{code} is already used.", code="code_taken")
    for v in process.versions.all():
        v.bpmn_xml = v.bpmn_xml.replace(old, code)
        v.save(update_fields=["bpmn_xml", "updated_at"])
    rows = [(a, "task_id") for a in Activity.objects.filter(process=process)]
    rows += [(t, "element_id") for t in Task.objects.filter(activity__process=process)]
    rows += [(r, "step") for r in Risk.objects.filter(process=process)]
    rows += [(d, "step") for d in ProcessDocument.objects.filter(process=process)]
    for row, field in rows:
        if old in (value := getattr(row, field) or ""):
            setattr(row, field, value.replace(old, code))
            row.save(update_fields=[field, "updated_at"])
    AuditEntry.objects.filter(process_code=old).update(process_code=code)
    process.code = code
    process.save(update_fields=["code", "updated_at"])


@transaction.atomic
def copy_process(
    source: ProcessNode,
    user,
    *,
    code: str,
    name: str,
    parent: ProcessNode,
    parts: dict | None = None,
) -> ProcessNode:
    """
    A full copy of an L3 process as a new process to adapt: its profile (Process Details), roles (swimlanes with
    their sub job family), the To-Be model with every L4 activity, its details and L5 tasks — and, unless left
    out, the As-Is model, KPIs / SLAs, risks, documents and the previous / next links. The models of the copy are
    drafts (v1.0) for its own approval; nothing of the source changes.
    """
    from apps.core.config import code_rule

    from .models import ProcessDocument, ProcessMeasure, Risk

    parts = dict.fromkeys(COPY_PARTS, True) | {k: bool(v) for k, v in (parts or {}).items() if k in COPY_PARTS}
    code, name = (code or "").strip(), " ".join((name or "").split())
    if source.level != ProcessNode.Level.PROCESS:
        raise DomainError("Only L3 processes can be copied.", code="not_process")
    if parent is None or parent.level != ProcessNode.Level.SUB_FUNCTION:
        raise DomainError("Choose the L2 sub-function the copy belongs to.", code="bad_parent")
    pattern, hint = code_rule(3)
    if not re.fullmatch(pattern, code):
        raise DomainError(f"Process ID: use {hint}.", code="bad_code")
    if ProcessNode.objects.filter(code=code).exists():
        raise DomainError(f"{code} is already used. Choose another Process ID.", code="code_taken")
    if not name:
        raise DomainError("Give the copy a name.", code="no_name")

    # ---- the profile
    skip = {"id", "code", "name", "parent", "order", "created_at", "updated_at", "next_processes"}
    values = {f.name: getattr(source, f.name) for f in ProcessNode._meta.concrete_fields if f.name not in skip}
    values = {k: (list(v) if isinstance(v, list) else dict(v) if isinstance(v, dict) else v) for k, v in values.items()}
    order = (parent.children.order_by("-order").values_list("order", flat=True).first() or 0) + 1
    node = ProcessNode.objects.create(code=code, name=name[:200], parent=parent, order=order, **values)
    if parts["links"]:
        node.next_processes.set(source.next_processes.all())
        for prev in source.previous_processes.all():
            prev.next_processes.add(node)

    # ---- roles
    for lane in source.lanes.all():
        Lane.objects.create(
            process=node,
            name=lane.name,
            order=lane.order,
            is_external=lane.is_external,
            sub_job_family=lane.sub_job_family,
            in_model=lane.in_model,
        )

    # ---- models: the working To-Be (and the live As-Is) become v1.0 drafts of the copy
    def copy_version(v: ProcessVersion | None) -> ProcessVersion | None:
        if v is None:
            return None
        return ProcessVersion.objects.create(
            process=node,
            kind=v.kind,
            version="1.0",
            status=ProcessVersion.Status.DRAFT,
            note=f"Copied from {source.code} {v.kind} v{v.version}",
            bpmn_xml=_rewrite_codes(v.bpmn_xml, source.code, code, source.name, name),
            created_by=user,
            updated_by=user,
        )

    to_be = copy_version(working_version(source))
    if parts["as_is"]:
        as_is = (
            current_version(source, ProcessVersion.Kind.AS_IS)
            or source.versions.filter(kind=ProcessVersion.Kind.AS_IS).order_by("-created_at").first()
        )
        copy_version(as_is)

    # ---- L4 activities with their details, and their L5 tasks
    task_ids: dict[str, str] = {}
    detail_fields = [
        f.name for f in Activity._meta.concrete_fields if f.name not in ("id", "process", "task_id", "created_at", "updated_at")
    ]
    task_fields = [f.name for f in Task._meta.concrete_fields if f.name not in ("id", "activity", "created_at", "updated_at")]
    for act in source.activities.filter(in_current_model=True).prefetch_related("tasks"):
        new_id = act.task_id.replace(source.code, code)
        task_ids[act.task_id] = new_id
        copy = Activity(process=node, task_id=new_id, **{f: getattr(act, f) for f in detail_fields})
        if copy.handoff_to_id == source.pk:
            copy.handoff_to = node
        copy.save()
        for t in act.tasks.all():
            values = {f: getattr(t, f) for f in task_fields}
            values["element_id"] = t.element_id.replace(source.code, code)
            Task.objects.create(activity=copy, **values)

    # ---- KPIs / SLAs, risks, documents
    if parts["measures"]:
        for m in source.measures.all():
            ProcessMeasure.objects.create(
                process=node,
                **{
                    f.name: getattr(m, f.name)
                    for f in ProcessMeasure._meta.concrete_fields
                    if f.name not in ("id", "process", "created_at", "updated_at")
                },
            )
    if parts["risks"]:
        for r in source.risks.all():
            fields = {
                f.name: getattr(r, f.name)
                for f in Risk._meta.concrete_fields
                if f.name not in ("id", "process", "created_at", "updated_at")
            }
            base_id = r.risk_id.replace(source.code, code) if source.code in r.risk_id else f"{r.risk_id}-{code}"[:30]
            rid, n = base_id[:30], 1
            while Risk.objects.filter(risk_id=rid).exists():
                n += 1
                rid = f"{base_id[:26]}-C{n}"
            fields.update(risk_id=rid, step=task_ids.get(r.step, r.step))
            Risk.objects.create(process=node, **fields)
    if parts["documents"]:
        for d in source.documents.all():
            fields = {
                f.name: getattr(d, f.name)
                for f in ProcessDocument._meta.concrete_fields
                if f.name not in ("id", "process", "created_at", "updated_at")
            }
            fields["step"] = task_ids.get(d.step, d.step)
            ProcessDocument.objects.create(process=node, **fields)

    # ---- the copy's model and activities say the same thing from the start
    if to_be is not None:
        sync_activities(to_be, merge_details=False)
        write_back(to_be)
    audit.record(
        user,
        "create",
        "process_node",
        node.pk,
        f"Copied {source.code} {source.name} to {code} {name}"
        + (f" (with {node.activities.filter(in_current_model=True).count()} activities)" if to_be else ""),
        process_code=code,
    )
    return node
