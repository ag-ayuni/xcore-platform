"""
Load the Process Hub demo library (same content as the HTML prototype).

    python manage.py load_demo_data            # only if the library is empty
    python manage.py load_demo_data --reset    # wipe library data first

Demo sign-ins are created only when XCORE_DEMO_PASSWORD is set (never a hard-coded password).
"""

import json
import os
from datetime import date
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.dateparse import parse_datetime

from apps.core.config import seed_reference
from apps.core.models import AuditEntry
from apps.governance import services as gov
from apps.governance.models import ApprovalRequest
from apps.hcm.models import BusinessUnit, Employee, Job, JobFamily, SubJobFamily
from apps.notifications import events
from apps.processes import process_index
from apps.processes import services as process_services
from apps.processes.models import AccessGrant, Lane, LibrarySource, ProcessDocument, ProcessMeasure, ProcessNode, ProcessVersion, Risk, Task
from apps.processes.roomy import roomy

FIXTURES = Path(settings.BASE_DIR) / "fixtures" / "demo"

# username, administrator?, display name, [(role, scope code or None = the whole library)]
DEMO_USERS = [
    ("hub.admin", True, "Platform administrator", []),
    ("process.lead", False, "Process Excellence Lead", [("modeler", None), ("approver", None)]),
    ("global.viewer", False, "Executive viewer (whole library)", [("viewer", None)]),
    ("modeler.procurement", False, "Modeler · Procurement Operations", [("modeler", "PRO")]),
    ("approver.procurement", False, "Approver · Procurement Operations", [("approver", "PRO")]),
    ("approver.scm", False, "Approver · Supply Chain Management", [("approver", "SCM")]),
    ("viewer.scm", False, "Viewer · Supply Chain Management", [("viewer", "SCM")]),
    ("modeler.construction", False, "Modeler · Construction Control", [("modeler", "CCL")]),
    ("approver.construction", False, "Approver · Construction Control", [("approver", "CCL")]),
    ("modeler.accounting", False, "Modeler · Accounting Management", [("modeler", "ACM")]),
    ("approver.finance", False, "Approver · Finance", [("approver", "FIN")]),
]


class Command(BaseCommand):
    help = "Load the Business Process Hub demo library."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true", help="Delete existing library data first")

    def handle(self, *args, reset=False, **opts):
        if ProcessVersion.objects.exists() and not reset:
            self.stdout.write("Library already loaded — skipping (use --reset to reload).")
            return
        library = json.loads((FIXTURES / "library.json").read_text(encoding="utf-8"))
        hcm = json.loads((FIXTURES / "hcm.json").read_text(encoding="utf-8"))
        docs: dict[str, list[dict]] = {}
        for row in library:
            docs.setdefault(row["path"].split("/", 1)[0], []).append(row["data"])
        with events.muted(), transaction.atomic():
            if reset:
                self._wipe()
            seed_reference()
            users = self._users()
            self._hcm(hcm)
            self._nodes(docs["nodes"])
            self._versions(docs.get("versions", []))
            self._activities(docs["nodes"], docs.get("activities", []))
            self._standard()
            packs = [process_index.load_pack(path) for path in process_index.pack_files()]
            self._history(docs.get("audit", []))
            self._grants()
            self._pending(users, {n["code"] for n in docs["nodes"]})
            for process in ProcessNode.objects.filter(code__in=[n["code"] for n in docs["nodes"]], level=3):
                process_services.complete_tasks(process)  # every activity opens its recorded L5 tasks
                process_services.refresh_paths(process_services.working_version(process))
        pack_note = ", ".join(f"{p['pack']} (+{len(p['added'])})" for p in packs) or "none"
        self.stdout.write(
            self.style.SUCCESS(
                f"Loaded {ProcessNode.objects.count()} nodes, {ProcessVersion.objects.count()} versions, "
                f"{AccessGrant.objects.count()} access grants, "
                f"{ApprovalRequest.objects.filter(status='pending').count()} pending approvals; "
                f"process packs: {pack_note}."
            )
        )

    # ------------------------------------------------------------------
    def _wipe(self):
        AccessGrant.objects.all().delete()
        LibrarySource.objects.all().delete()  # the Process Data Bank is applied again by load_process_index
        for model in (ApprovalRequest, Task, ProcessMeasure, Risk, ProcessDocument, Lane):
            model.objects.all().delete()
        for v in ProcessVersion.objects.all():
            v.delete()
        for level in (3, 2, 1):
            ProcessNode.objects.filter(level=level).delete()
        for model in (Employee, Job, SubJobFamily, JobFamily, BusinessUnit):
            model.objects.all().delete()
        AuditEntry.objects.all().delete()

    def _users(self) -> dict:
        password = os.environ.get("XCORE_DEMO_PASSWORD", "")
        users = {}
        if not password:
            self.stdout.write("XCORE_DEMO_PASSWORD not set — no demo sign-ins created (use createsuperuser).")
            return users
        try:
            validate_password(password)
        except Exception as exc:  # noqa: BLE001
            raise CommandError(f"XCORE_DEMO_PASSWORD is too weak: {'; '.join(getattr(exc, 'messages', [str(exc)]))}") from exc
        User = get_user_model()
        for username, admin, label, _grants in DEMO_USERS:
            user, _ = User.objects.get_or_create(username=username, defaults={"display_name": label})
            user.role = User.Role.ADMIN if admin else User.Role.MEMBER
            user.display_name = label
            user.is_staff = user.is_superuser = admin
            user.set_password(password)
            user.save()
            users[username] = user
        self.stdout.write(f"Demo sign-ins: {', '.join(u for u, *_ in DEMO_USERS)}")
        return users

    def _hcm(self, hcm):
        for bu in hcm["BU"]:
            BusinessUnit.objects.update_or_create(code=bu["code"], defaults={"name": bu["name"]})
        for f in hcm["families"]:
            JobFamily.objects.update_or_create(code=f["code"], defaults={"name": f["name"]})
        for s in hcm["subFamilies"]:
            SubJobFamily.objects.update_or_create(code=s["code"], defaults={"name": s["name"], "job_family_id": s["family"]})
        # job families and sub job families of the jobs: the Reference sheet (process index)
        process_index.load_hierarchy()
        for j in hcm["jobs"]:
            Job.objects.update_or_create(
                code=j["code"], defaults={"title": j["title"], "grade": j.get("grade"), "sub_job_family_id": j["sjf"]}
            )
        positions = {p["id"]: p for p in hcm["positions"]}
        for e in hcm["employees"]:
            pos = positions.get(e.get("position"), {})
            Employee.objects.update_or_create(
                employee_id=e["id"],
                defaults={
                    "sub_job_family_id": e["sjf"],
                    "business_unit_id": pos.get("bu"),
                    "job_id": pos.get("job"),
                    "since": date.fromisoformat(e["since"]) if e.get("since") else None,
                },
            )

    def _nodes(self, nodes):
        """Demo L3 processes (the functions and sub-functions come from the process index)."""
        by_code = {n.code: n for n in ProcessNode.objects.filter(level__in=(1, 2))}
        for n in sorted(nodes, key=lambda x: (x["level"], x.get("order", 0))):
            if n["level"] != 3 or n.get("parentId") not in by_code:
                continue
            node = ProcessNode.objects.create(
                code=n["code"],
                level=n["level"],
                parent=by_code.get(n.get("parentId")),
                name=n["name"],
                description=n.get("description", ""),
                owner=n.get("owner", ""),
                status=n.get("status", "Active"),
                order=n.get("order", 0),
                systems=n.get("systems", ""),
                job_family=n.get("jobFamily", ""),
                sub_job_family=n.get("subJobFamily", ""),
                start_trigger=n.get("startTrigger", ""),
                volume=n.get("annualVolume", ""),
            )
            by_code[node.code] = node
            for r in n.get("risks", []):
                Risk.objects.create(
                    process=node,
                    risk_id=r["id"],
                    title=r["title"],
                    step=r.get("step", ""),
                    owner=r.get("owner", ""),
                    likelihood=r["likelihood"],
                    impact=r["impact"],
                    control=r.get("control", ""),
                    control_type=r.get("controlType", ""),
                    status=r.get("status", "Open"),
                )
            for d in n.get("docs", []):
                ProcessDocument.objects.create(
                    process=node,
                    doc_id=d["id"],
                    title=d["title"],
                    doc_type=d.get("type", ""),
                    version=d.get("version", ""),
                    url=d.get("url", ""),
                    step=d.get("step", ""),
                    owner=d.get("owner", ""),
                )

    def _versions(self, versions):
        keys = {}
        for v in sorted(versions, key=lambda x: x.get("createdAt") or ""):
            obj = ProcessVersion.objects.create(
                process=ProcessNode.objects.get(code=v["processId"]),
                kind=v["kind"],
                version=v["version"],
                status=v["status"],
                note=v.get("note", ""),
                bpmn_xml=roomy(v["xml"]) or v["xml"],
                based_on=keys.get(v.get("basedOn")),
                approved_by="Process owner" if v.get("approvedAt") else "",
                approved_at=parse_datetime(v["approvedAt"]) if v.get("approvedAt") else None,
            )
            if v.get("createdAt"):
                ProcessVersion.objects.filter(pk=obj.pk).update(created_at=parse_datetime(v["createdAt"]))
            keys[f"{v['processId']}__{v['kind']}__{v['version']}"] = obj

    def _activities(self, nodes, overrides):
        for n in nodes:
            if n["level"] != 3:
                continue
            process = ProcessNode.objects.get(code=n["code"])
            version = process_services.current_version(process)
            if version:
                process_services.sync_activities(version)
            for lane_name, role in (n.get("roleJobs") or {}).items():
                lane, _ = Lane.objects.get_or_create(process=process, name=lane_name)
                lane.is_external = bool(role.get("external"))
                lane.sub_job_family_id = None if lane.is_external else (role.get("sjf") or None)
                lane.save()
        for o in overrides:
            act = process_services.Activity.objects.filter(process__code=o["processId"], task_id=o["taskId"]).first()
            if not act:
                continue
            notes = o.get("notes", "")
            act.system = o.get("system", "")
            act.automation = o.get("automation") or act.automation
            act.traceable = bool(o.get("traceable"))
            act.steps = notes[len("Steps:") :].strip() if notes.startswith("Steps:") else notes
            act.data_in, act.data_out = o.get("dataIn", ""), o.get("dataOut", "")
            act.save()

    def _standard(self):
        """L3 profile, KPIs / SLAs, L4 attributes and L5 tasks (Corporate Process Modelling Standard v2.0)."""
        path = FIXTURES / "standard.json"
        data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        for code, prof in data.items():
            p = ProcessNode.objects.filter(code=code).first()
            if p is None:
                continue
            for key, value in prof.items():
                if key in ("measures", "activities", "next", "previous"):
                    continue
                setattr(p, key, value)
            p.save()
            p.next_processes.set(ProcessNode.objects.filter(code__in=prof.get("next", [])))
            p.previous_processes.set(ProcessNode.objects.filter(code__in=prof.get("previous", [])))
            for i, m in enumerate(prof.get("measures", [])):
                ProcessMeasure.objects.create(process=p, order=i, **m)
            for task_id, attrs in prof.get("activities", {}).items():
                act = p.activities.filter(task_id=task_id).first()
                if act is None:
                    continue
                tasks = attrs.pop("tasks", None)
                for k, v in attrs.items():
                    setattr(act, k, v)
                act.save()
                for order, t in enumerate(tasks or [], start=1):
                    desc, screen, rule, *rest = t + [""] * (7 - len(t))
                    evidence, escalation, is_control, may_wait = (rest + ["", "", False, False])[:4]
                    Task.objects.create(
                        activity=act,
                        order=order,
                        description=desc,
                        performer=act.lane,
                        system_screen=screen,
                        validation_rules=rule,
                        evidence_retained=evidence or "",
                        escalation_rule=escalation or "",
                        is_control=bool(is_control),
                        may_wait=bool(may_wait),
                        frequency="Per transaction",
                    )
        for act in process_services.Activity.objects.filter(in_current_model=True):
            process_services.steps_to_tasks(act)

    def _history(self, audits):
        for a in audits:
            for e in a.get("entries", []):
                entry = AuditEntry.objects.create(
                    actor_label="Process owner",
                    action="import",
                    entity_type="process",
                    entity_id=a["processId"],
                    process_code=a["processId"],
                    summary=e["what"],
                )
                AuditEntry.objects.filter(pk=entry.pk).update(at=parse_datetime(e["at"]))

    def _grants(self):
        User = get_user_model()
        nodes = {n.code: n for n in ProcessNode.objects.filter(level__lte=2)}
        for username, _admin, _label, grants in DEMO_USERS:
            user = User.objects.filter(username=username).first()
            if user is None:
                continue
            for role, scope in grants:
                AccessGrant.objects.get_or_create(user=user, role=role, node=nodes.get(scope) if scope else None, defaults={"note": "Demo"})

    def _pending(self, users, demo_codes: set[str]):
        maker = users.get("modeler.procurement") or "system"
        # only the demo procurement drafts go to review; process-pack drafts stay with their owners
        for v in ProcessVersion.objects.filter(status=ProcessVersion.Status.DRAFT, process__code__in=demo_codes):
            # the demo model of 15-030 is deliberately richer than the standard allows (19 activities),
            # so its submission skips the standard checks to show them on the Quality tab instead
            gov.submit_process_version(v, maker, "Demo: ready for review", "major", enforce=False)
