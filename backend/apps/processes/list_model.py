"""
Models from the TO-BE activities of a process.

Two styles, which are meant to be compared:

* **as listed** — one L4 activity per step of the list (or per heading, with its steps as L5 tasks), in the words of the list and in
  one swimlane;
* **enhanced** — the same work laid out by modelling practice: short names (verb + object), the full text of the step as the
  description, compound steps split into L5 tasks, approvals and checks with their decisions, activity types, systems named in the text.

For the processes in ``fixtures/reference/designs`` the enhanced model was designed by hand; it is used as long as the list of the
process is the one it was designed for. Every activity names the steps it comes from. What is not on the list is marked as proposed.
For all other processes ``by_rules`` reads the text; it adds nothing that the text does not say.

Generating never overwrites work: an open draft is kept as an earlier version (*Superseded*) and the new model opens a new draft.
"""

from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

from django.conf import settings
from django.db import transaction

from apps.core import audit
from apps.core.config import get_settings, reference_names, word_list
from apps.core.exceptions import DomainError

from .activity_list import as_activities, outline
from .models import ProcessNode, ProcessVersion

LISTED, ENHANCED, BOTH = "listed", "enhanced", "both"
STYLES = (LISTED, ENHANCED, BOTH)
DESIGNS = Path(settings.BASE_DIR) / "fixtures" / "reference" / "designs"
APPROVER = "Approver (Delegation of Authority)"
NOTE = "From the TO-BE activities"
PROPOSED = "Proposed: this step is not on the TO-BE list. Confirm it or remove it."
TYPES = {"u": "user", "s": "send", "r": "receive", "m": "manual", "y": "system", "b": "rule"}
MAX_TASKS = 15


def steps_of(process: ProcessNode) -> list[str]:
    """The steps of the list, numbered from 1 in the order they are written (headings are not steps)."""
    return [s for g in outline(process.to_be_activities) for s in g["steps"]]


def main_role(process: ProcessNode) -> tuple[str, str | None]:
    """The sub-job family that executes the process, and its code when the job architecture has it."""
    from apps.hcm.models import SubJobFamily

    name = process.sub_job_family.strip()
    sjf = SubJobFamily.objects.filter(name=name).first() if name else None
    return (name or "Process role"), (sjf.code if sjf else None)


# ------------------------------------------------------------------------------------------------ designs
@lru_cache(maxsize=1)
def designs() -> dict[str, dict]:
    out: dict[str, dict] = {}
    for path in sorted(DESIGNS.glob("*.txt")):
        out |= read_designs(path.read_text(encoding="utf-8"))
    return out


def read_designs(text: str) -> dict[str, dict]:
    """The format is described at the top of the design files."""
    out: dict[str, dict] = {}
    design: dict = {}
    act: dict = {}
    for no, raw in enumerate(text.splitlines(), start=1):
        line = raw.strip()
        if line.startswith("## "):
            design = out[line[3:].strip()] = {"start_event": "none", "trigger": "", "outcome": "", "activities": []}
        elif not line or line.startswith("#"):
            continue
        elif line.startswith("in: "):
            kind, _, label = line[4:].partition(": ")
            design["start_event"], design["trigger"] = (kind, label) if label else ("none", kind)
        elif line.startswith("out: "):
            design["outcome"] = line[5:].strip()
        elif m := re.match(r"(\d+)\. (.+)$", line):
            parts = [p.strip() for p in m[2].split("|")]
            if len(parts) != 6 or int(m[1]) != len(design["activities"]) + 1 or parts[2] not in TYPES:
                raise ValueError(f"line {no}: {line}")
            extra = dict(p.strip().split("=", 1) for p in parts[5].split(";") if "=" in p)
            act = {
                "name": parts[0],
                "role": parts[1],
                "type": TYPES[parts[2]],
                "steps": [int(n) for n in parts[3].split(",")] if parts[3] != "+" else [],
                "data_out": parts[4],
                "partner": extra.get("partner", ""),
                "system": extra.get("system", ""),
                "tasks": [],
            }
            design["activities"].append(act)
        elif line.startswith("- "):
            m = re.match(r"- @([^:]+): (.+)$", line)
            act["tasks"].append((m[1], m[2]) if m else ("", line[2:]))
        elif line.startswith("? "):
            question, *exits = [p.strip() for p in line[2:].split("|")]
            act["decision_point"] = question
            act["exits"] = [tuple(x.strip() for x in e.rsplit(":", 1)) for e in exits]
        elif line.startswith("> "):
            act["next"] = line[2:].strip()
        elif line.startswith("! "):
            act["control_point"] = f"Control: {line[2:].strip()}"
        else:
            raise ValueError(f"line {no}: {line}")
    return out


def design_for(process: ProcessNode) -> dict | None:
    """The design of a process, while its list is the one of the Process Data Bank that the design was made for."""
    design = designs().get(process.code)
    return design if design and process.to_be_activities.strip() == _bank_text().get(process.code) else None


@lru_cache(maxsize=1)
def _bank_text() -> dict[str, str]:
    from .process_bank import bank_data

    wanted = designs()
    return {p["code"]: p["to_be_activities"].strip() for p in bank_data()["processes"] if p["code"] in wanted}


def _number(target: str) -> str:
    return target if not target.isdigit() else f"{int(target):02d}"


def _from_design(process: ProcessNode, design: dict) -> dict:
    role, sjf = main_role(process)
    steps = steps_of(process)
    who = {"=": role, "DoA": APPROVER}
    leads: dict[int, int] = {}  # step → the first step that leads to it
    acts = design["activities"]
    for i, a in enumerate(acts):
        exits = [t for _l, t in a.get("exits", [])] or [a.get("next") or str(i + 2)]
        for t in exits:
            if t.isdigit():
                leads.setdefault(int(t) - 1, i)
    used: set[int] = set()
    rows = []
    for i, a in enumerate(acts):
        performer = who.get(a["role"], a["role"])
        first = next((n for n in a["steps"] if n not in used), None)
        used |= {first} if first else set()
        before = leads.get(i)
        rows.append(
            {
                "name": a["name"],
                "role": performer,
                "type": a["type"],
                "task_id": f"T-{process.code}-{first:02d}" if first else "",  # the activity that this step is in the listed model
                "description": "\n".join(steps[n - 1].strip() for n in a["steps"]) or PROPOSED,
                "data_in": acts[before]["data_out"] if before is not None and i else "",
                "data_out": a["data_out"],
                "system": a["system"],
                "partner": a["partner"],
                "control_point": a.get("control_point", ""),
                "decision_point": a.get("decision_point", ""),
                "exits": [{"label": label, "target": _number(t)} for label, t in a.get("exits", [])] or None,
                "next": _number(a.get("next", "")),
                "tasks": [
                    {"description": t, "performer": who.get(p, p) if p else performer, "system_screen": a["system"]} for p, t in a["tasks"]
                ],
                "steps": a["steps"],
            }
        )
    names = list(dict.fromkeys([role, *(r["role"] for r in rows), *(t["performer"] for r in rows for t in r["tasks"])]))
    return {
        "trigger": design["trigger"],
        "outcome": design["outcome"],
        "start_event": design["start_event"],
        "roles": [{"name": n, "sub_job_family": sjf if n == role else None} for n in names],
        "activities": rows,
    }


# ------------------------------------------------------------------------------------------------ the list as it is
def _listed(process: ProcessNode, role: str = "") -> dict:
    main, sjf = main_role(process)
    role = " ".join(role.split())[:150] or main
    system = process.systems.split(",")[0].strip() if process.systems else ""
    rows, n = [], 0
    for s in as_activities(process.to_be_activities):
        size = len(s["tasks"]) or 1
        rows.append(
            {
                "name": s["name"][:250],
                "description": s["name"] if len(s["name"]) > 250 else "",  # nothing of a long step is lost
                "role": role,
                "type": "user",
                "system": system,
                "task_id": f"T-{process.code}-{n + 1:02d}",
                "tasks": [{"description": t[:300], "performer": role} for t in s["tasks"]],
                "steps": list(range(n + 1, n + size + 1)),
            }
        )
        n += size
    return {
        "trigger": process.start_trigger or "Start",
        "outcome": process.outcome or "End",
        "roles": [{"name": role, "sub_job_family": sjf if role == main else None}],
        "activities": rows,
    }


# ------------------------------------------------------------------------------------------------ rules
_SYSTEMS = [
    (re.compile(r"\bsupplier portal\b|\bthrough the portal\b", re.I), "Supplier portal"),
    (re.compile(r"\boracle\b", re.I), "Oracle"),
    (re.compile(r"\bOTM\b"), "OTM"),
    (re.compile(r"\bFMS\b"), "FMS"),
    (re.compile(r"\bprimavera\b|\bP6\b", re.I), "Primavera"),
    (re.compile(r"\bERP\b"), "ERP"),
]
_APPROVAL = re.compile(r"^(?:(?:obtain|get|secure|seek)\b.{0,60}\bapprovals?\b|approve\b|review and approve\b)", re.I)
_EXCEPTION = re.compile(r"^(?:return\b(?! material)|reject\b|if (?:not|rejected|the|any|there)\b)", re.I)
_CHECKS = re.compile(r"^(?:check|verify|validate|review|inspect|confirm|receive and (?:check|validate|verify|review))\b", re.I)
_PERIODIC = re.compile(
    r"\b(?:daily|weekly|monthly|quarterly|annual(?:ly)?|yearly|periodic(?:ally)?|every (?:day|week|month|quarter|year))\b", re.I
)
_CUT = re.compile(
    r"\s+(?:including|against|based on|according to|in accordance with|in line with|so that|in order to|to ensure|to confirm|as per|"
    r"per the|through|using|via|before|after|with|by|for|from|when|where|which|that)\s+",
    re.I,
)
_MORE_VERBS = "Conduct, Coordinate, Communicate, Compile, Complete, Determine, Document, Ensure, Establish, Finalize, Finalise, Follow, Implement, Initiate, Investigate, Load, Log, Organize, Place, Raise, Recommend, Reject, Route, Share, Set, Store, Supervise, Support, Attend, Arrange, Apply, Address, Align, Advise, Agree, Deploy, Distribute, Discuss, Ensure, Estimate, Extract, File, Forward, Inform, Label, Launch, Lead, List, Mark, Meet, Move, Observe, Operate, Order, Pick, Present, Print, Proceed, Provide, Purchase, Rectify, Remove, Repair, Replace, Restore, Save, Scan, Sort, Start, Stop, Summarize, Train, Trigger, Weigh, Write"


# these are nouns as often as verbs: they start an action only before “the”, “a”, “any” …
_BOTH = set(
    word_list(
        "purchase, forward, order, orders, label, file, list, support, lead, mark, store, report, request, design, plan, control, process, "
        "review, test, stock, contract, record, records, check, issue, release, transfer, schedule, update, supply, document, permit, "
        "access, survey, repair, transport, forecast, load, set, handle, start, stop"
    )
)
_OPEN_END = re.compile(r"\b(?:and|or|of|the|a|current|planned|actual|new|prepare|review|its)$|:$", re.I)
_LISTS = {"check", "verify", "validate", "review", "assess", "inspect", "confirm", "collect", "evaluate", "compare"}
_ARTICLE = re.compile(r"[A-Za-z]+\s+(?:the|a|an|any|all|each|every|its|their|it|them|this|these|new|approved|to|for|with|on)\b", re.I)


def _verbs() -> set[str]:
    words = [*word_list(get_settings()["standard"]["approved_verbs"]), *word_list(_MORE_VERBS)]
    return {w.lower() for w in words}


def _capital(text: str) -> str:
    text = text.strip(" .;,:-–—")
    return text[:1].upper() + text[1:]


def split_step(text: str, verbs: set[str]) -> list[str]:
    """“Receive the PR and check its completeness.” → the two actions. A step with one action stays one."""
    text = " ".join(text.split()).rstrip(" .;")
    parts: list[str] = []
    rest = text
    pattern = re.compile(r"(?:;\s*|\.\s+|,\s*(?:and\s+|then\s+)?|\s+and\s+(?:then\s+)?|\s+then\s+)(?=([A-Za-z]+)\b)")
    start = 0
    for m in pattern.finditer(rest):
        after = rest[m.end() :]
        opened = rest[: m.start()].count("(") > rest[: m.start()].count(")")
        if opened or m[1].lower() not in verbs or len(after.split()) < 2:
            continue
        # “review and approval”, “loading and dispatch”: the word after the joint has to stand like a verb
        if re.match(r"[A-Za-z]+\s*(?:$|[,.;)]|and\b|or\b|of\b)", after):
            continue
        if after[len(m[1]) : len(m[1]) + 1] == "-" or (m[1].lower() in _BOTH and not _ARTICLE.match(after)):
            continue
        before = rest[start : m.start()]
        if (
            len(before.split()) < 2 or _OPEN_END.search(before) or ": " in before
        ):  # “Submit and negotiate the variation”: two verbs, one object
            continue
        parts.append(rest[start : m.start()])
        start = m.end()
    parts.append(rest[start:])
    parts = [_capital(p) for p in parts if len(p.split()) > 1 or len(parts) == 1]
    if len(parts) == 1 and (m := re.match(r"^(\w+)\b[^()]*\(([^()]+)\)\s*$", text)) and m[1].lower() in _LISTS:
        items = [re.sub(r"^(?:e\.g\.|i\.e\.|incl\.)\s*", "", x.strip()) for x in re.split(r",|\band\b|&", m[2]) if x.strip()]
        if 2 <= len(items) <= 8 and all(len(x.split()) <= 5 for x in items):
            return [f"{_capital(m[1])} {x[:1].lower() + x[1:] if not x[:2].isupper() else x}" for x in items]
    return parts


def short_name(text: str, most: int = 9) -> str:
    """The step as verb + object: its first action without what explains it."""
    text = re.sub(r"\s*\([^()]*\)", "", " ".join(text.split())).strip(" .;")
    text = re.split(r"\s+[–—-]\s+|:\s+", text)[0]
    if len(text.split()) > most and (m := next((m for m in _CUT.finditer(text) if len(text[: m.start()].split()) >= 3), None)):
        text = text[: m.start()]
    words = text.split()
    if len(words) > most + 3:
        text = re.split(r",\s+", text)[0] if len(re.split(r",\s+", text)[0].split()) >= 3 else " ".join(words[: most + 3])
    return _capital(re.sub(r"\s+(?:and|or|of|the|a|with|to|for|in|on)$", "", text.strip(" ,;"), flags=re.I))


def _by_rules(process: ProcessNode) -> dict:
    role, sjf = main_role(process)
    verbs = _verbs()
    systems = sorted(reference_names("system"), key=len, reverse=True)

    def system_in(text: str) -> str:
        found = next((s for s in systems if len(s) > 2 and re.search(rf"\b{re.escape(s)}\b", text)), "")
        return found or next((name for pattern, name in _SYSTEMS if pattern.search(text)), "")

    rows: list[dict] = []
    n = 0
    for s in as_activities(process.to_be_activities):
        text, given = " ".join(s["name"].split()), s["tasks"]
        size = len(given) or 1
        parts = given or split_step(text, verbs)
        name = short_name(text if given else parts[0])
        tasks = parts if given or len(parts) > 1 else [parts[0]] if parts[0].lower() != name.lower() else []
        first = name.split()[0].lower() if name.split() else ""
        kind = "user"
        if first == "receive":
            kind = "receive"
        elif first in {"send", "submit", "issue", "notify", "publish", "communicate", "inform", "share", "forward", "report"}:
            kind = "send"
        elif first in {"inspect", "load", "store", "pick", "label", "scan", "move", "transport", "install", "repair", "measure", "test"}:
            kind = "manual"
        approval = bool(_APPROVAL.match(text))
        system = system_in(" ".join([text, *given]))
        performer = APPROVER if approval else role
        rows.append(
            {
                "name": name[:250],
                "role": performer,
                "type": "user" if approval else kind,
                "task_id": f"T-{process.code}-{n + 1:02d}",
                "description": "\n".join([text, *given])[:4000],
                "system": system,
                "tasks": [
                    {"description": _capital(t)[:300], "performer": role if j else performer, "system_screen": system_in(t) or system}
                    for j, t in enumerate(tasks[:99])
                ],
                "steps": list(range(n + 1, n + size + 1)),
                "_text": text,
                "_approval": approval,
            }
        )
        n += size
    last = len(rows)

    def to(i: int) -> str:
        return f"{i + 1:02d}" if i < last else "end"

    for i, r in enumerate(rows):
        after = rows[i + 1] if i + 1 < last else None
        if after and _CHECKS.match(r["_text"]) and _EXCEPTION.match(after["_text"]) and not r.get("exits"):
            r["decision_point"] = "Is it complete and correct?"
            r["exits"] = [{"label": "Yes", "target": to(i + 2)}, {"label": "No", "target": to(i + 1)}]
            after["next"] = (
                "end" if after["_text"].lower().startswith("reject") else to(i + 2 if after["_text"].lower().startswith("if") else i)
            )
        elif r["_approval"]:
            r["decision_point"] = "Is it approved?"
            r["exits"] = [{"label": "Yes", "target": to(i + 1)}, {"label": "No", "target": to(i - 1) if i else "end"}]
    for r in rows:
        r.pop("_text"), r.pop("_approval")
    first_text = rows[0]["name"].lower() if rows else ""
    start = "message" if first_text.startswith("receive") else "timer" if rows and _PERIODIC.search(rows[0]["description"]) else "none"
    names = list(dict.fromkeys([role, *(r["role"] for r in rows)]))
    return {
        "trigger": process.start_trigger or "Start",
        "outcome": process.outcome or "End",
        "start_event": start,
        "roles": [{"name": x, "sub_job_family": sjf if x == role else None} for x in names],
        "activities": rows,
    }


# ------------------------------------------------------------------------------------------------ what people ask for
def spec(process: ProcessNode, style: str = ENHANCED, role: str = "") -> dict:
    """The model as a builder description. ``steps`` of an activity: the numbers of the list steps it covers."""
    if process.level != ProcessNode.Level.PROCESS:
        raise DomainError("Models belong to L3 processes.", code="not_process")
    if not steps_of(process):
        raise DomainError("This process has no TO-BE activities. Add them to the process details first.", code="no_activities")
    if style == LISTED:
        return _listed(process, role)
    design = design_for(process)
    out = _from_design(process, design) if design else _by_rules(process)
    return out | {"designed": bool(design)}


def summary(listed: dict, enhanced: dict) -> str:
    """What the enhanced model changes, in one sentence for its version note."""
    acts = enhanced["activities"]

    def some(n: int, one: str, many: str = "") -> str:
        return f"{n} {one if n == 1 else many or one + 's'}"

    said = [
        f"{some(len(listed['activities']), 'listed step')} as {some(len(acts), 'activity', 'activities')} with {some(sum(len(a['tasks']) for a in acts), 'task')}",
        some(len(enhanced["roles"]), "role"),
        some(sum(1 for a in acts if a.get("exits")), "decision"),
        some(sum(1 for a in acts if a.get("control_point")), "control point"),
    ]
    proposed = sum(1 for a in acts if not a["steps"])
    text = "Enhanced: " + ", ".join(s for s in said if not s.startswith("0 ")) + "."
    return text + (f" {some(proposed, 'proposed step')} not on the list, marked in the description." if proposed else "")


def supersede(version: ProcessVersion, user) -> None:
    """Keep an open draft as an earlier version: read-only, there to be compared and to go back to."""
    version.status = ProcessVersion.Status.SUPERSEDED
    version.updated_by = user
    version.save(update_fields=["status", "updated_by", "updated_at"])


def _open_draft(process: ProcessNode, user, note: str) -> ProcessVersion:
    """A new, empty To-Be draft; the open one becomes an earlier version."""
    from . import services

    to_be = process.versions.filter(kind=ProcessVersion.Kind.TO_BE)
    if to_be.filter(status=ProcessVersion.Status.IN_REVIEW).exists():
        raise DomainError("The To-Be model is in review. Wait for the decision before generating a new one.", code="in_review")
    before = to_be.filter(status=ProcessVersion.Status.DRAFT).order_by("-created_at").first()
    base = before or services.current_version(process)
    if before:
        supersede(before, user)
    if base:
        number = services._next_version(process, ProcessVersion.Kind.TO_BE, base.version)
    else:
        taken = set(to_be.values_list("version", flat=True))
        number = next(f"{m}.0" for m in range(1, 999) if f"{m}.0" not in taken)
    return ProcessVersion.objects.create(
        process=process,
        kind=ProcessVersion.Kind.TO_BE,
        version=number,
        status=ProcessVersion.Status.DRAFT,
        note=note,
        bpmn_xml=base.bpmn_xml if base else services.starter_bpmn(process.code, process.name),
        based_on=base,
        created_by=user,
        updated_by=user,
    )


@transaction.atomic
def generate(process: ProcessNode, user, style: str = ENHANCED, role: str = "") -> dict:
    """
    Generate the model from the TO-BE activities as a new To-Be draft; ``both`` makes the listed and then the enhanced one. The
    activities, roles, details and tasks of the process follow the newest draft.
    """
    from . import generator

    if style not in STYLES:
        raise DomainError(f"Choose one of: {', '.join(STYLES)}.", code="bad_style")
    listed = spec(process, LISTED, role)
    out: dict = {"versions": []}
    # an activity keeps its id through the versions made from the list, so that they can be compared activity by activity
    known = not process.activities.exists() or any(
        n.startswith((NOTE, "Enhanced: ")) for n in process.versions.values_list("note", flat=True)
    )
    for one in (LISTED, ENHANCED) if style == BOTH else (style,):
        model = listed if one == LISTED else spec(process, ENHANCED)
        note = f"{NOTE}: one activity per listed step, as written." if one == LISTED else summary(listed, model)
        _open_draft(process, user, note)
        if not known:
            model = model | {"activities": [a | {"task_id": ""} for a in model["activities"]]}
        done = generator.generate_model(process, model | {"keep_profile": True, "keep_ids": known}, user, source="the TO-BE activities")
        out |= done
        out["versions"].append({"id": done["version"], "label": done["version_label"], "style": one, "note": note})
    return out


STARTER = "Supply chain models"


def load_starters(user=None) -> dict:
    """
    The first models of the designed processes: To-Be v1.0 as listed and v1.1 enhanced. Made once for each process that has no model
    yet; afterwards they belong to the people of the process, and a deleted model does not come back.
    """
    from hashlib import sha256

    from .models import LibrarySource

    done: list[str] = []
    skipped: list[str] = []
    nodes = {n.code: n for n in ProcessNode.objects.filter(level=3, code__in=designs()).prefetch_related("versions")}
    for code in designs():
        key = sha256(f"starter/1/{code}".encode()).hexdigest()
        node = nodes.get(code)
        if node is None or LibrarySource.objects.filter(checksum=key).exists():
            continue
        if node.versions.exists() or design_for(node) is None:
            skipped.append(code)
        else:
            generate(node, user, BOTH)
            done.append(code)
        LibrarySource.objects.create(checksum=key, name=f"{STARTER}: {code}", processes=1, added=int(code in done))
    if done:
        audit.record(
            user, "import", "process_version", "", f"{STARTER}: To-Be v1.0 and v1.1 for {len(done)} processes from their TO-BE activities"
        )
    return {"added": done, "skipped": skipped}
