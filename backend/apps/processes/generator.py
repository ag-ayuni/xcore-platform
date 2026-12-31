"""
Generate a BPMN 2.0 model from a plain description of a process, so people who do not model in BPMN get a
correct, readable diagram — with the full BPMN 2.0 notation:

* **Swimlanes** — one pool named after the process, one lane per role (in the order given); external partners as
  collapsed (black-box) pools linked by **message flows**.
* **Activities** — task, user, service (system), manual, script, business-rule, send and receive tasks, call
  activities and collapsed sub-processes; **loop** and **multi-instance** (parallel / sequential) markers.
* **Events** — start events (none, message, timer, signal, conditional), intermediate catch / throw events (timer,
  message, signal, conditional, escalation, compensation, plain milestone), **boundary** events on activities
  (timer, error, escalation, message, signal, conditional, compensation; interrupting or not) and end events
  (none, message, error, escalation, signal, terminate, compensation).
* **Gateways** — exclusive, inclusive, parallel, event-based and complex splits with labelled paths, and joins.
* **Data and artifacts** — inputs / outputs as data objects with data associations; text annotations.
* Every element has diagram coordinates, so any BPMN 2.0 tool opens the file.

``generate_model`` saves the model to the working To-Be draft (creating the draft when needed), lets the normal
model sync create the L4 activities and roles, then writes the details and the L5 tasks given.
``spec_from_process`` reads the working model back into the same description (round trip).
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from xml.sax.saxutils import escape

from defusedxml import ElementTree as SafeET
from django.db import transaction

from apps.core import audit
from apps.core.exceptions import DomainError

from .bpmn import activity_type, l4_sub_processes
from .l5_diagram import L5_TYPES
from .models import Activity, Lane, ProcessNode, ProcessVersion, Task
from .routing import box_size, untangle

# ---------------------------------------------------------------- the notation catalogue
# key: (BPMN element, label shown to people)
ACTIVITY_KINDS: dict[str, tuple[str, str]] = {
    "user": ("userTask", "User task"),
    "system": ("serviceTask", "System task"),
    "manual": ("manualTask", "Manual task"),
    "script": ("scriptTask", "Script task"),
    "rule": ("businessRuleTask", "Business rule task"),
    "send": ("sendTask", "Send task"),
    "receive": ("receiveTask", "Receive task"),
    "call": ("callActivity", "Call activity"),
    "subprocess": ("subProcess", "Sub-process (collapsed)"),
    "task": ("task", "Task"),
}
# key: (BPMN element, event definition or None, label)
EVENT_KINDS: dict[str, tuple[str, str | None, str]] = {
    "timer": ("intermediateCatchEvent", "timer", "Timer event (wait)"),
    "message-catch": ("intermediateCatchEvent", "message", "Message event (received)"),
    "message-throw": ("intermediateThrowEvent", "message", "Message event (sent)"),
    "signal-catch": ("intermediateCatchEvent", "signal", "Signal event (received)"),
    "signal-throw": ("intermediateThrowEvent", "signal", "Signal event (sent)"),
    "conditional": ("intermediateCatchEvent", "conditional", "Conditional event"),
    "escalation-throw": ("intermediateThrowEvent", "escalation", "Escalation event"),
    "compensation-throw": ("intermediateThrowEvent", "compensate", "Compensation event"),
    "milestone": ("intermediateThrowEvent", None, "Intermediate event (milestone)"),
}
END_KINDS: dict[str, tuple[str, str | None, str]] = {
    "end": ("endEvent", None, "End event"),
    "end-message": ("endEvent", "message", "Message end event"),
    "end-error": ("endEvent", "error", "Error end event"),
    "end-escalation": ("endEvent", "escalation", "Escalation end event"),
    "end-signal": ("endEvent", "signal", "Signal end event"),
    "end-terminate": ("endEvent", "terminate", "Terminate end event"),
    "end-compensation": ("endEvent", "compensate", "Compensation end event"),
}
START_KINDS: dict[str, tuple[str | None, str]] = {
    "none": (None, "None (manual start)"),
    "message": ("message", "Message (a request arrives)"),
    "timer": ("timer", "Timer (on a date / every period)"),
    "signal": ("signal", "Signal (broadcast)"),
    "conditional": ("conditional", "Conditional (a condition becomes true)"),
}
GATEWAYS: dict[str, tuple[str, str]] = {
    "exclusive": ("exclusiveGateway", "Exclusive — one path"),
    "inclusive": ("inclusiveGateway", "Inclusive — one or more paths"),
    "parallel": ("parallelGateway", "Parallel — all paths"),
    "event": ("eventBasedGateway", "Event-based — first event wins"),
    "complex": ("complexGateway", "Complex — rule-based"),
}
BOUNDARY_KINDS: dict[str, str] = {
    "timer": "Timer",
    "error": "Error",
    "escalation": "Escalation",
    "message": "Message",
    "signal": "Signal",
    "conditional": "Conditional",
    "compensate": "Compensation",
}
MARKERS: dict[str, str] = {
    "none": "None",
    "loop": "Loop",
    "parallel": "Multi-instance (parallel)",
    "sequential": "Multi-instance (sequential)",
}
END_EVENT_FOR_START = {"end": "none"}

# every label people may type (wizard, Excel) → key
KIND_FROM_LABEL: dict[str, str] = {}
for _k, (_t, _l) in ACTIVITY_KINDS.items():
    KIND_FROM_LABEL |= {_k: _k, _l.lower(): _k, _t.lower(): _k}
for _k, (_t, _d, _l) in {**EVENT_KINDS, **END_KINDS}.items():
    KIND_FROM_LABEL |= {_k: _k, _l.lower(): _k}
KIND_FROM_LABEL |= {"service task": "system", "business rule": "rule", "sub-process": "subprocess", "end event (none)": "end"}
TYPE_FROM_BPMN = {tag: key for key, (tag, _l) in ACTIVITY_KINDS.items()}
# kept for the activity list: activities only
TYPES = dict(ACTIVITY_KINDS)
TYPE_FROM_LABEL = KIND_FROM_LABEL


def _lookup(table: dict, value, default: str) -> str | None:
    """A key of ``table`` from a key or a label (case-insensitive); ``default`` when empty; None when unknown."""
    v = str(value or "").strip().lower()
    if not v:
        return default
    for key, meta in table.items():
        label = meta if isinstance(meta, str) else meta[-1]
        if v in (key, label.lower()) or label.lower().startswith(v):
            return key
    return None


def kind_group(kind: str) -> str:
    return "activity" if kind in ACTIVITY_KINDS else "end" if kind in END_KINDS else "event"


ACTIVITY_DETAILS = (
    "description",
    "system",
    "data_in",
    "data_out",
    "sla",
    "control_point",
    "decision_point",
    "decision_exits",
)
TASK_FIELDS = (
    "description",
    "performer",
    "system_screen",
    "transaction",
    "form_used",
    "validation_rules",
    "evidence_retained",
    "escalation_rule",
    "frequency",
)

# ---------------------------------------------------------------- layout (pixels)
POOL_X, POOL_Y, POOL_LABEL = 160, 40, 30
TASK_WIDTHS, TASK_H = (140, 170, 200, 230, 270, 320, 380), 80  # as wide as the name needs
EVENT = 36
GW = 50
GAP_TASK, COL_GW, COL_EVENT = 50, 120, 110
LANE_H, LANE_H_DATA = 160, 230  # main row centred 80 px below the lane top (or near the bottom with data objects)
BRANCH_H = 80  # extra lane height for a lower track (exception end events under their gateway)
EVENT_LABEL_W = GW_LABEL_W = 90  # BPMN tools wrap external labels at 90 px
NOTE_BAND = 90
PARTNER_H, PARTNER_GAP = 60, 50
EXIT_RE = re.compile(r"\s*(?:([^→>:;,]+?)\s*)?(?:→|->|=>|>|:)\s*([^;,]+)\s*")
BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL"


def _wrapped(text: str, chars: int = 15) -> list[str]:
    """The lines of an external label in BPMN tools (they wrap external labels at about 90 px, ~15 characters)."""
    lines = [""]
    for word in (text or "").split():
        if lines[-1] and len(lines[-1]) + 1 + len(word) > chars:
            lines.append(word)
        else:
            lines[-1] = f"{lines[-1]} {word}".strip()
    return lines


def _label_lines(text: str) -> int:
    return len(_wrapped(text))


def label_size(name: str) -> tuple[int, int]:
    """Room for the label of a path."""
    return min(EVENT_LABEL_W, max(24, 7 * len(name))), 14 * (_label_lines(name) if 7 * len(name) > EVENT_LABEL_W else 1)


def _x(s: str) -> str:
    return escape(s or "", {'"': "&quot;"})


@dataclass
class Node:
    id: str
    tag: str  # BPMN element, e.g. userTask, startEvent, parallelGateway
    name: str
    lane: int
    definition: str | None = None
    x: float = 0
    y: float = 0
    w: float = 0
    h: float = 0
    row: dict | None = None
    attached_to: str = ""
    interrupting: bool = True

    @property
    def cx(self) -> float:
        return self.x + self.w / 2

    @property
    def cy(self) -> float:
        return self.y + self.h / 2

    @property
    def is_event(self) -> bool:
        return self.tag.endswith("Event")

    @property
    def is_gateway(self) -> bool:
        return self.tag.endswith("Gateway")


@dataclass
class Flow:
    id: str
    source: str
    target: str
    name: str = ""
    points: list[tuple[float, float]] = field(default_factory=list)
    label: tuple[float, float] = (0, 0)


def parse_exits(text: str) -> list[tuple[str, str]]:
    """'Yes → 05; No → end' → [('Yes', '05'), ('No', 'end')]; '→ 03; → 04' or '03, 04' → unlabelled paths."""
    out = []
    for part in re.split(r"[;\n]|,(?=\s*[\w →>-]*?(?:→|->|=>|>|:))", text or ""):
        p = part.strip()
        if not p:
            continue
        m = EXIT_RE.fullmatch(p)
        if m:
            out.append(((m.group(1) or "").strip(), m.group(2).strip()))
        elif re.fullmatch(r"(?:\d+|end)(?:\s*,\s*(?:\d+|end))*", p, re.I):
            out.extend(("", t.strip()) for t in p.split(","))
    return out


def exits_of(row: dict) -> list[tuple[str, str]]:
    """The paths of a split: ``exits`` ([{label, target}], the wizard) or the text of ``decision_exits`` (Excel)."""
    given = row.get("exits")
    if not isinstance(given, list):
        return parse_exits(row.get("decision_exits") or "")
    paths = [(" ".join(str(x.get("label") or "").split())[:80], str(x.get("target") or "").strip()) for x in given if isinstance(x, dict)]
    return [p for p in paths if p[0] or p[1]]


def resolve_target(target: str, acts: list[dict]) -> str | None:
    """An exit / next target → step number ('05') or 'end'; by number, else by step name."""
    key = _seq_key(target)
    if key == "end" or key in {a["seq"] for a in acts}:
        return key
    t = target.strip().lower()
    if len(t) >= 4:
        for a in acts:
            n = a["name"].lower()
            if n == t or n.startswith(t) or t in n:
                return a["seq"]
    return None


def _seq_key(value: str) -> str:
    """'5', '05', 'Activity 05' → '05'; 'end' → 'end'."""
    v = str(value).strip().lower()
    if v in {"end", "finish", "stop", "end event", "end of the process"} or v.startswith("end ("):
        return "end"
    digits = re.findall(r"\d+", v)
    return f"{int(digits[-1]):02d}" if digits else v


# ---------------------------------------------------------------- drawing
def _definition_xml(node_id: str, definition: str | None) -> str:
    if not definition:
        return ""
    if definition == "conditional":
        return (
            f'<bpmn:conditionalEventDefinition id="{node_id}_def">'
            '<bpmn:condition xsi:type="bpmn:tFormalExpression" /></bpmn:conditionalEventDefinition>'
        )
    return f'<bpmn:{definition}EventDefinition id="{node_id}_def" />'


def build_xml(code: str, process_name: str, clean: dict, trigger: str, outcome: str) -> str:
    """BPMN XML for the normalised description (roles, steps with kinds, gateways, events, data, partners)."""
    rows: list[dict] = clean["activities"]
    # a role that performs L5 tasks only has its swimlane in the L5 diagrams, not an empty one here
    leads = {(r.get("role") or "").lower() for r in rows}
    helps = {t["performer"].lower() for r in rows for t in r.get("tasks", [])}
    roles: list[str] = [r["name"] for r in clean["roles"] if r["name"].lower() in leads or r["name"].lower() not in helps]
    roles = roles or ["Performer"]
    partners: list[str] = clean.get("partners", [])
    show_data = clean.get("show_data_objects", False)
    lane_of = {r.lower(): i for i, r in enumerate(roles)}
    has_notes = any(r.get("note") for r in rows)
    pool_y = POOL_Y + (NOTE_BAND if has_notes else 0)
    pid = "P_" + re.sub(r"\W", "_", code)
    by_seq = {r["seq"]: r for r in rows}

    nodes: list[Node] = []
    flows: list[Flow] = []
    boundaries: list[Node] = []

    def lane_index(row: dict) -> int:
        return lane_of.get((row.get("role") or "").lower(), 0)

    start_lane = lane_of.get(clean.get("start_role", "").lower(), lane_index(rows[0]))
    start = Node(f"S-{code}", "startEvent", trigger or "Start", start_lane, START_KINDS[clean["start_event"]][0])
    nodes.append(start)
    for r in rows:
        lane = lane_index(r)
        if r.get("join"):
            nodes.append(Node(f"J-{r['id']}", GATEWAYS[r["join"]][0], "", lane, row=r))
        kind = r["kind"]
        if kind in ACTIVITY_KINDS:
            node = Node(r["id"], ACTIVITY_KINDS[kind][0], r["name"], lane, row=r)
        else:
            tag, definition, _label = {**EVENT_KINDS, **END_KINDS}[kind]
            node = Node(r["id"], tag, r["name"], lane, definition, row=r)
        nodes.append(node)
        if r.get("exits"):
            gw_name = r["decision_point"] if r["gateway"] not in ("parallel",) else r.get("decision_point", "")
            nodes.append(Node(f"G-{r['id']}", GATEWAYS[r["gateway"]][0], gw_name, lane, row=r))
        if r.get("boundary"):
            b = r["boundary"]
            boundaries.append(
                Node(
                    f"B-{r['id']}",
                    "boundaryEvent",
                    b["label"],
                    lane,
                    b["type"],
                    row=r,
                    attached_to=r["id"],
                    interrupting=b["interrupting"],
                )
            )
    end_lane = lane_index(next((r for r in reversed(rows) if kind_group(r["kind"]) != "end"), rows[-1]))
    end_lane = lane_of.get(clean.get("end_role", "").lower(), end_lane)
    end = Node(f"E-{code}", "endEvent", outcome or "End", end_lane, END_KINDS[clean["end_event"]][1])
    nodes.append(end)

    # ---- branch track: an end event reached only by a later path of a split in the same lane is drawn straight
    # under that split (it takes no column), so exception paths stay short and never cross the main flow
    reached: dict[str, list[tuple[str, int]]] = {}
    for r in rows:
        for k, (_label, key) in enumerate(r.get("exits") or []):
            reached.setdefault(key, []).append((r["seq"], k))
        for key in (r.get("next_key"),) if r.get("next_key") not in (None, "", "none") else ():
            reached.setdefault(key, []).append((r["seq"], -1))
        if r.get("boundary"):
            reached.setdefault(r["boundary"]["target"], []).append((r["seq"], -1))
    branch_of: dict[str, str] = {}  # end-event row id -> gateway node id
    for i, r in enumerate(rows):
        if kind_group(r["kind"]) != "end" or r.get("join"):
            continue
        refs = reached.get(r["seq"], [])
        if i > 0 and kind_group(rows[i - 1]["kind"]) != "end" and not rows[i - 1].get("exits") and not rows[i - 1].get("next_key"):
            continue  # the step before flows into it: it is on the main path
        if len(refs) == 1 and refs[0][1] > 0:
            src = by_seq[refs[0][0]]
            if lane_index(src) == lane_index(r) and f"G-{src['id']}" not in branch_of.values():
                branch_of[r["id"]] = f"G-{src['id']}"
    sizes = {n.id: box_size(n.name, widths=TASK_WIDTHS) for n in nodes if not (n.is_event or n.is_gateway)}
    tallest = max((h for _w, h in sizes.values()), default=TASK_H)  # every box of a model has the same height
    taller = tallest - TASK_H
    base_h = (LANE_H_DATA if show_data else LANE_H) + taller
    # the main row of a lane, from its top
    main = base_h - 75 - taller / 2 if show_data else 85 + taller / 2
    lane_hs = [base_h + (BRANCH_H if any(n.lane == i and n.id in branch_of for n in nodes) else 0) for i in range(len(roles))]
    # the pool name is written along the pool: give it room for one line (BPMN tools do not wrap it well)
    short = len(process_name) * 6.4 + 24 - sum(lane_hs)
    if short > 0:
        more = 2 * math.ceil(short / len(lane_hs) / 2)
        lane_hs = [h + more for h in lane_hs]
        if not show_data:  # the work stays in the middle of its lane
            main += more / 2
    lane_top = [pool_y + sum(lane_hs[:i]) for i in range(len(roles))]

    # ---- columns, left to right
    x = POOL_X + POOL_LABEL + 50
    by_id: dict[str, Node] = {}
    for n in nodes:
        if n.is_event:
            n.w = n.h = EVENT
            col = COL_EVENT
        elif n.is_gateway:
            n.w = n.h = GW
            # a long label of the path to the right needs a wider gap
            first = ((n.row or {}).get("exits") or [{}])[0] if n.id.startswith("G-") else ()
            col = COL_GW + max(0, label_size(first[0] if first else "")[0] - 62)
        else:
            n.w, n.h = sizes[n.id][0], tallest
            col = n.w + GAP_TASK
        centre = lane_top[n.lane] + main
        if n.id in branch_of:
            gw = by_id[branch_of[n.id]]
            n.x = gw.cx - EVENT / 2  # straight under its split
            n.y = centre + BRANCH_H + 10 + taller / 2 - n.h / 2
            by_id[n.id] = n
            continue
        n.x = x
        n.y = centre - n.h / 2
        x += col
        by_id[n.id] = n
    pool_w = max([x, *(n.x + n.w + EVENT_LABEL_W + 20 for n in nodes if n.id in branch_of)]) - POOL_X + 30
    pool_h = sum(lane_hs)
    for b in boundaries:
        host = by_id[b.attached_to]
        b.w = b.h = EVENT
        b.x, b.y = host.x + host.w - EVENT - 8, host.y + host.h - EVENT / 2
        by_id[b.id] = b

    # ---- sequence flows
    counter = 0

    def flow(src: str, tgt: str, name: str = ""):
        nonlocal counter
        counter += 1
        flows.append(Flow(f"F-{code}-{counter:03d}", src, tgt, name))

    def entry(row: dict) -> str:
        return f"J-{row['id']}" if row.get("join") else row["id"]

    def target_for(key: str) -> str:
        return end.id if key == "end" else entry(by_seq[key])

    flow(start.id, entry(rows[0]))
    for i, r in enumerate(rows):
        if r.get("join"):
            flow(f"J-{r['id']}", r["id"])
        if kind_group(r["kind"]) == "end":
            continue
        if r.get("exits"):
            flow(r["id"], f"G-{r['id']}")
            for label, key in r["exits"]:
                flow(f"G-{r['id']}", target_for(key), label)
            continue
        nxt = r.get("next_key")
        if nxt == "none":
            continue
        if nxt:
            flow(r["id"], target_for(nxt))
        elif i + 1 < len(rows):
            flow(r["id"], entry(rows[i + 1]))
        else:
            flow(r["id"], end.id)
    for b in boundaries:
        flow(b.id, target_for(b.row["boundary"]["target"]))
    if not any(f.target == end.id for f in flows):
        nodes.remove(end)
        del by_id[end.id]

    # ---- waypoints
    gw_out: dict[str, int] = {}

    def left_label(s: Node, name: str) -> tuple[float, float]:
        return (s.cx - 8 - label_size(name)[0], s.y + s.h + 2)

    def bx(n: Node) -> float:
        """Where a flow leaves or enters an activity from below: its right side, leaving room for the L5 task list."""
        return n.x + n.w - 16 if not (n.is_event or n.is_gateway) else n.cx

    for f in flows:
        s, t = by_id[f.source], by_id[f.target]
        k = 0
        if s.is_gateway:
            k = gw_out.get(s.id, 0)
            gw_out[s.id] = k + 1
        if t.id in branch_of and branch_of[t.id] == s.id:
            f.points = [(s.cx, s.y + s.h), (s.cx, t.y)]
            f.label = (s.cx + 6, s.y + s.h + 2)
            continue
        if s.tag == "boundaryEvent":
            low = s.y + s.h + 26
            end_y = t.y + t.h if t.cy < low else t.y
            f.points = [(s.cx, s.y + s.h), (s.cx, low), (t.cx, low), (t.cx, end_y)]
            f.label = (s.cx + 6, s.y + s.h + 2)
            continue
        if t.x <= s.x:  # back to an earlier step
            low = max(s.y + s.h, t.y + t.h) + 30 + 10 * k
            f.points = [(bx(s), s.y + s.h), (bx(s), low), (bx(t), low), (bx(t), t.y + t.h)]
            f.label = left_label(s, f.name) if s.is_gateway else (s.cx + 6, s.y + s.h + 2)
            continue
        tx, ty = t.x, t.cy
        same_row = abs(s.cy - t.cy) < 1
        blocked = same_row and any(
            o is not s and o is not t and abs(o.cy - s.cy) < 1 and o.x > s.x + s.w - 1 and o.x + o.w < t.x + 1 for o in nodes
        )
        if blocked:
            # skip over the steps in between: above the row for the first path, below for the others
            if k == 0:
                over = lane_top[s.lane] + 16
                f.points = [(s.cx, s.y), (s.cx, over), (t.cx, over), (t.cx, t.y)]
                f.label = (s.cx + 6, s.y - 16)
            else:
                under = max(s.y + s.h, t.y + t.h) + 22 + 8 * k
                f.points = [(bx(s), s.y + s.h), (bx(s), under), (bx(t), under), (bx(t), t.y + t.h)]
                f.label = left_label(s, f.name) if s.is_gateway else (s.cx + 6, s.y + s.h + 2)
            continue
        if s.is_gateway and k > 0 and same_row:
            under = s.y + s.h + 24
            f.points = [(s.cx, s.y + s.h), (s.cx, under), (bx(t), under), (bx(t), t.y + t.h)]
            f.label = left_label(s, f.name)
            continue
        if s.is_gateway and k > 0:
            down = ty >= s.cy if k == 1 else ty < s.cy
            sy = s.y + s.h if down else s.y
            f.points = [(s.cx, sy), (s.cx, ty), (tx, ty)] if abs(ty - sy) > 1 else [(s.cx, sy), (s.cx, sy + 20), (tx, ty)]
            f.label = left_label(s, f.name) if down else (s.cx - 8 - label_size(f.name)[0], sy - 16)
            continue
        if t.is_gateway and t.tag != "eventBasedGateway" and abs(s.cy - t.cy) > 1 and t.id.startswith("J-"):
            # into a join from another lane: arrive from above / below
            ty2 = t.y if s.cy < t.cy else t.y + t.h
            f.points = [(s.x + s.w, s.cy), (t.cx, s.cy), (t.cx, ty2)]
            f.label = (s.x + s.w + 4, s.cy - 16)
            continue
        sx, sy = s.x + s.w, s.cy
        if abs(sy - ty) < 1:
            f.points = [(sx, sy), (tx, ty)]
        else:
            mid = sx + max(15, (tx - sx) / 2)
            if s.is_gateway and f.name:  # keep the path label clear of the bend
                mid = max(mid, min(sx + 10 + label_size(f.name)[0], tx - 12))
            f.points = [(sx, sy), (mid, sy), (mid, ty), (tx, ty)]
        f.label = (sx + 4, sy - 16)

    # ---- lines that run through a shape, a label or another line get a better route
    names = [
        (n.id, (n.cx - EVENT_LABEL_W / 2, n.y - 14 * _label_lines(n.name) - 6, n.cx + EVENT_LABEL_W / 2, n.y - 6))
        for n in nodes
        if n.is_gateway and n.name
    ] + [
        (n.id, (n.cx - EVENT_LABEL_W / 2, n.y + n.h + 5, n.cx + EVENT_LABEL_W / 2, n.y + n.h + 5 + 14 * _label_lines(n.name)))
        for n in nodes
        if n.is_event and n.name and n.id not in branch_of
    ]
    untangle(
        by_id,
        flows,
        names,
        [(lane_top[i], lane_top[i] + main, lane_top[i] + h) for i, h in enumerate(lane_hs)],
    )
    beside: set[str] = set()  # gateways with a path that leaves upwards: their question stands to the right of it
    for f in flows:
        s = by_id[f.source]
        if not s.is_gateway:
            continue
        width, height = label_size(f.name)
        (px, py), (qx, qy) = f.points[:2]
        if qy < py:
            beside.add(s.id)
            f.label = (px - 8 - width, s.cy - (TASK_H + taller) / 2 - 12 - height)
            top = py - 14 * _label_lines(s.name) - 6
            if len(f.points) > 2 and f.points[2][1] == qy and qy > top - 4 and f.points[2][0] > qx:
                y = lane_top[s.lane] + 8  # the line turns above the question
                f.points = [(a, y) if b == qy else (a, b) for a, b in f.points]
        elif qx > px and height > 14:
            f.label = (px + 4, py - 2 - height)
        elif qy > py and width > 62 and len(f.points) > 2:
            left = f.points[2][0] < qx
            widest = min(width, 5.2 * max(len(x) for x in _wrapped(f.name)))  # the text is centred in its room
            f.label = (px + 6, py + 2) if left else (px - 8 - (width + widest) / 2, s.cy + (TASK_H + taller) / 2 + 2)

    # ---- data objects, annotations, partners (message flows)
    data_objects: list[tuple[str, str, float, float]] = []  # id, name, x, y
    data_in: dict[str, str] = {}
    data_out: dict[str, str] = {}
    assoc_edges: list[tuple[str, list[tuple[float, float]]]] = []
    if show_data:
        for n in nodes:
            r = n.row
            if not r or n.id != r["id"] or kind_group(r["kind"]) != "activity":
                continue
            top = lane_top[n.lane] + 12
            if r.get("data_in"):
                did = f"DI-{n.id}"
                data_objects.append((did, r["data_in"][:60], n.x - 8, top))
                data_in[n.id] = did
                assoc_edges.append((f"DIA-{n.id}", [(n.x + 10, top + 50), (n.x + 10, n.y)]))
            if r.get("data_out"):
                did = f"DO-{n.id}"
                data_objects.append((did, r["data_out"][:60], n.x + n.w - 28, top))
                data_out[n.id] = did
                assoc_edges.append((f"DOA-{n.id}", [(n.x + n.w - 10, n.y), (n.x + n.w - 10, top + 50)]))
    notes = [(f"N-{n.id}", n) for n in nodes if n.row and n.id == n.row["id"] and n.row.get("note")]
    partner_y = {p: pool_y + pool_h + PARTNER_GAP + i * (PARTNER_H + 30) for i, p in enumerate(partners)}
    message_flows: list[tuple[str, str, str, list[tuple[float, float]]]] = []
    for n in nodes:
        r = n.row
        if not r or n.id != r["id"] or not r.get("partner"):
            continue
        pool_id = f"Partner-{partners.index(r['partner']) + 1}"
        py = partner_y[r["partner"]]
        incoming = r["kind"] in ("receive", "message-catch")
        dx = 0 if n.is_event else 12
        pts = [(n.cx + dx, n.y + n.h), (n.cx + dx, py)]
        message_flows.append(
            (f"MF-{n.id}", pool_id if incoming else n.id, n.id if incoming else pool_id, list(reversed(pts)) if incoming else pts)
        )
    if clean.get("end_partner") and clean["end_partner"] in partners and end.id in by_id:
        py = partner_y[clean["end_partner"]]
        message_flows.append(
            (f"MF-{end.id}", end.id, f"Partner-{partners.index(clean['end_partner']) + 1}", [(end.cx, end.y + end.h), (end.cx, py)])
        )
    if clean.get("start_partner") and clean["start_partner"] in partners:
        py = partner_y[clean["start_partner"]]
        message_flows.append(
            (
                f"MF-{start.id}",
                f"Partner-{partners.index(clean['start_partner']) + 1}",
                start.id,
                [(start.cx, py), (start.cx, start.y + start.h)],
            )
        )

    # ---- XML: process
    incoming: dict[str, list[str]] = {}
    outgoing: dict[str, list[str]] = {}
    for f in flows:
        outgoing.setdefault(f.source, []).append(f.id)
        incoming.setdefault(f.target, []).append(f.id)
    lanes_xml = []
    for i, r in enumerate(roles):
        refs = "".join(f"<bpmn:flowNodeRef>{n.id}</bpmn:flowNodeRef>" for n in [*nodes, *boundaries] if n.lane == i)
        lanes_xml.append(f'<bpmn:lane id="L-{code}-{i + 1:02d}" name="{_x(r)}">{refs}</bpmn:lane>')
    elements = []
    for n in [*nodes, *boundaries]:
        io = "".join(f"<bpmn:incoming>{i}</bpmn:incoming>" for i in incoming.get(n.id, [])) + "".join(
            f"<bpmn:outgoing>{o}</bpmn:outgoing>" for o in outgoing.get(n.id, [])
        )
        body = io
        attrs = f'id="{n.id}" name="{_x(n.name)}"'
        if n.tag == "boundaryEvent":
            attrs += f' attachedToRef="{n.attached_to}" cancelActivity="{"true" if n.interrupting else "false"}"'
        if n.is_event:
            body += _definition_xml(n.id, n.definition)
        elif n.is_gateway:
            if n.tag == "eventBasedGateway":
                attrs += ' eventGatewayType="Exclusive"'
        else:
            if n.id in data_in:
                body += (
                    f'<bpmn:property id="{n.id}_in" name="__targetRef_placeholder" />'
                    f'<bpmn:dataInputAssociation id="DIA-{n.id}"><bpmn:sourceRef>{data_in[n.id]}</bpmn:sourceRef>'
                    f"<bpmn:targetRef>{n.id}_in</bpmn:targetRef></bpmn:dataInputAssociation>"
                )
            if n.id in data_out:
                body += (
                    f'<bpmn:dataOutputAssociation id="DOA-{n.id}"><bpmn:targetRef>{data_out[n.id]}</bpmn:targetRef>'
                    "</bpmn:dataOutputAssociation>"
                )
            marker = (n.row or {}).get("marker", "none")
            if marker == "loop":
                body += f'<bpmn:standardLoopCharacteristics id="{n.id}_loop" />'
            elif marker in ("parallel", "sequential"):
                seq = ' isSequential="true"' if marker == "sequential" else ""
                body += f'<bpmn:multiInstanceLoopCharacteristics id="{n.id}_mi"{seq} />'
        elements.append(f"<bpmn:{n.tag} {attrs}>{body}</bpmn:{n.tag}>")
    for f in flows:
        name = f' name="{_x(f.name)}"' if f.name else ""
        elements.append(f'<bpmn:sequenceFlow id="{f.id}"{name} sourceRef="{f.source}" targetRef="{f.target}" />')
    for did, name, _x0, _y0 in data_objects:
        elements.append(f'<bpmn:dataObjectReference id="{did}" name="{_x(name)}" dataObjectRef="{did}_obj" />')
        elements.append(f'<bpmn:dataObject id="{did}_obj" />')
    for nid, n in notes:
        elements.append(f'<bpmn:textAnnotation id="{nid}"><bpmn:text>{_x(n.row["note"])}</bpmn:text></bpmn:textAnnotation>')
        elements.append(f'<bpmn:association id="A-{nid}" sourceRef="{n.id}" targetRef="{nid}" />')

    # ---- XML: diagram
    shapes = [
        f'<bpmndi:BPMNShape id="Pool-{code}_di" bpmnElement="Pool-{code}" isHorizontal="true">'
        f'<dc:Bounds x="{POOL_X}" y="{pool_y}" width="{pool_w}" height="{pool_h}" /></bpmndi:BPMNShape>'
    ]
    for i, _r in enumerate(roles):
        shapes.append(
            f'<bpmndi:BPMNShape id="L-{code}-{i + 1:02d}_di" bpmnElement="L-{code}-{i + 1:02d}" isHorizontal="true">'
            f'<dc:Bounds x="{POOL_X + POOL_LABEL}" y="{lane_top[i]}" width="{pool_w - POOL_LABEL}" height="{lane_hs[i]}" />'
            "</bpmndi:BPMNShape>"
        )
    for i, p in enumerate(partners, start=1):
        shapes.append(
            f'<bpmndi:BPMNShape id="Partner-{i}_di" bpmnElement="Partner-{i}" isHorizontal="true">'
            f'<dc:Bounds x="{POOL_X}" y="{partner_y[p]}" width="{pool_w}" height="{PARTNER_H}" /></bpmndi:BPMNShape>'
        )
    message_down = {src for _m, src, _t, _p in message_flows} | {tgt for _m, _s, tgt, _p in message_flows}
    for n in [*nodes, *boundaries]:
        label = ""
        if n.is_event or n.is_gateway:
            lw = GW_LABEL_W if n.is_gateway else EVENT_LABEL_W
            lh = 14 * _label_lines(n.name) if n.name else 14
            lx = n.cx - lw / 2
            ly = n.y - lh - 6 if n.is_gateway else n.y + n.h + 5
            if n.id in beside:
                lx = n.cx + 8
            if n.tag == "boundaryEvent":
                ly, lw, lh = n.y + n.h + 2, 100, 27
                lx = n.cx - lw / 2
            elif n.id in branch_of:  # lower track: label on the right, clear of the path and the message flow
                lx, ly, lw = n.x + n.w + 8, n.cy - lh / 2, EVENT_LABEL_W
            elif n.is_event and n.id in message_down:  # a message flow leaves / arrives below: label above
                ly = n.y - lh - 6
            label = f'<bpmndi:BPMNLabel><dc:Bounds x="{lx}" y="{ly}" width="{lw}" height="{lh}" /></bpmndi:BPMNLabel>'
        extra = ""
        if n.tag == "exclusiveGateway":
            extra = ' isMarkerVisible="true"'
        elif n.tag == "subProcess":
            extra = ' isExpanded="false"'
        shapes.append(
            f'<bpmndi:BPMNShape id="{n.id}_di" bpmnElement="{n.id}"{extra}>'
            f'<dc:Bounds x="{n.x}" y="{n.y}" width="{n.w}" height="{n.h}" />{label}</bpmndi:BPMNShape>'
        )
    for did, _name, dx, dy in data_objects:
        shapes.append(
            f'<bpmndi:BPMNShape id="{did}_di" bpmnElement="{did}"><dc:Bounds x="{dx}" y="{dy}" width="36" height="50" />'
            f'<bpmndi:BPMNLabel><dc:Bounds x="{dx - 30}" y="{dy + 52}" width="96" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>'
        )
    for nid, n in notes:
        shapes.append(
            f'<bpmndi:BPMNShape id="{nid}_di" bpmnElement="{nid}"><dc:Bounds x="{n.cx - 75}" y="{POOL_Y}" width="150" height="56" />'
            "</bpmndi:BPMNShape>"
        )
    edges = []
    for f in flows:
        pts = "".join(f'<di:waypoint x="{px}" y="{py}" />' for px, py in f.points)
        label = ""
        if f.name:
            lx, ly = f.label
            lw, lh = label_size(f.name)
            label = f'<bpmndi:BPMNLabel><dc:Bounds x="{lx}" y="{ly}" width="{lw}" height="{lh}" /></bpmndi:BPMNLabel>'
        edges.append(f'<bpmndi:BPMNEdge id="{f.id}_di" bpmnElement="{f.id}">{pts}{label}</bpmndi:BPMNEdge>')
    for aid, pts in assoc_edges:
        edges.append(
            f'<bpmndi:BPMNEdge id="{aid}_di" bpmnElement="{aid}">'
            + "".join(f'<di:waypoint x="{px}" y="{py}" />' for px, py in pts)
            + "</bpmndi:BPMNEdge>"
        )
    for nid, n in notes:
        edges.append(
            f'<bpmndi:BPMNEdge id="A-{nid}_di" bpmnElement="A-{nid}"><di:waypoint x="{n.cx}" y="{n.y}" />'
            f'<di:waypoint x="{n.cx}" y="{POOL_Y + 56}" /></bpmndi:BPMNEdge>'
        )
    for mid, _src, _tgt, pts in message_flows:
        edges.append(
            f'<bpmndi:BPMNEdge id="{mid}_di" bpmnElement="{mid}">'
            + "".join(f'<di:waypoint x="{px}" y="{py}" />' for px, py in pts)
            + "</bpmndi:BPMNEdge>"
        )

    participants = f'<bpmn:participant id="Pool-{code}" name="{_x(process_name)}" processRef="{pid}" />' + "".join(
        f'<bpmn:participant id="Partner-{i}" name="{_x(p)}" />' for i, p in enumerate(partners, start=1)
    )
    msg_xml = "".join(f'<bpmn:messageFlow id="{mid}" sourceRef="{src}" targetRef="{tgt}" />' for mid, src, tgt, _p in message_flows)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<bpmn:definitions xmlns:bpmn="{BPMN_NS}" '
        'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" '
        'xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" '
        f'id="Defs_{pid}" targetNamespace="http://al-ayuni.com/process-hub" exporter="Business Process Hub" exporterVersion="3.4">\n'
        f'  <bpmn:collaboration id="C_{pid}">{participants}{msg_xml}</bpmn:collaboration>\n'
        f'  <bpmn:process id="{pid}" name="{_x(process_name)}" isExecutable="false">\n'
        f'    <bpmn:laneSet id="LS_{pid}">{"".join(lanes_xml)}</bpmn:laneSet>\n    '
        + "\n    ".join(elements)
        + f'\n  </bpmn:process>\n  <bpmndi:BPMNDiagram id="D_{pid}"><bpmndi:BPMNPlane id="PL_{pid}" bpmnElement="C_{pid}">\n    '
        + "\n    ".join(shapes + edges)
        + "\n  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>\n</bpmn:definitions>\n"
    )


# ---------------------------------------------------------------- validation & normalisation
def _yes(v) -> bool:
    return v is True or str(v or "").strip().lower() in {"yes", "y", "true", "1", "x", "✓"}


def _task_type(value) -> str | None:
    """BPMN type of an L5 task from a type or a label ("User task"); "" = like its activity; None when unknown."""
    text = str(value or "").strip().lower()
    if not text or text == "same as the activity":
        return ""
    kind = KIND_FROM_LABEL.get(text)
    tag = ACTIVITY_KINDS[kind][0] if kind in ACTIVITY_KINDS else ""
    return tag if tag in L5_TYPES else None


def normalise(process: ProcessNode, spec: dict) -> tuple[dict, list[dict]]:
    """Clean the description and return (clean, problems). Each problem: {where, field, message}."""
    problems: list[dict] = []
    warnings: list[dict] = []

    def bad(where: str, fld: str, message: str):
        problems.append({"where": where, "field": fld, "message": message})

    def note(where: str, fld: str, message: str):
        warnings.append({"where": where, "field": fld, "message": message})

    roles: list[dict] = []
    seen_roles: set[str] = set()
    for i, r in enumerate(spec.get("roles") or [], start=1):
        name = " ".join(str(r.get("name") or "").split())[:150]
        if not name:
            continue
        if name.lower() in seen_roles:
            bad(f"Role {i}", "name", f"“{name}” is listed twice.")
            continue
        seen_roles.add(name.lower())
        roles.append(
            {
                "name": name,
                "was": " ".join(str(r.get("was") or "").split())[:150],  # its name before the wizard renamed it
                "external": bool(r.get("external")),
                "sub_job_family": (str(r.get("sub_job_family") or "").strip() or None),
            }
        )

    start_event = _lookup(START_KINDS, spec.get("start_event"), "none")
    if start_event is None:
        bad("Process", "start_event", "Start event: none, message, timer, signal or conditional.")
        start_event = "none"
    end_event = _lookup({k[4:] if k != "end" else "none": v for k, v in END_KINDS.items()}, spec.get("end_event"), "none")
    if end_event is None:
        bad("Process", "end_event", "End event: none, message, error, escalation, signal, terminate or compensation.")
        end_event = "none"
    end_event = "end" if end_event == "none" else f"end-{end_event}"
    partners = []
    for p in spec.get("partners") or []:
        name = " ".join(str(p or "").split())[:120]
        if name and name.lower() not in {x.lower() for x in partners}:
            partners.append(name)

    acts: list[dict] = []
    previous_role = roles[0]["name"] if roles else ""
    for a in spec.get("activities") or []:
        raw_kind = a.get("type") or a.get("kind") or "user"
        kind = KIND_FROM_LABEL.get(str(raw_kind).strip().lower())
        name = " ".join(str(a.get("name") or "").split())[:250]
        group = kind_group(kind) if kind else "activity"
        if not name and group == "activity":
            continue
        where = f"Step {len(acts) + 1:02d}"
        if kind is None:
            bad(where, "type", f"Unknown type “{raw_kind}”.")
            kind, group = "user", "activity"
        role = " ".join(str(a.get("role") or "").split())
        if not role:
            if group == "activity":
                bad(where, "role", f"“{name}” needs a role (who performs it).")
            role = previous_role
        if role and role.lower() not in seen_roles:
            seen_roles.add(role.lower())
            roles.append({"name": role[:150], "external": False, "sub_job_family": None})
        previous_role = role or previous_role
        marker = _lookup(MARKERS, a.get("marker"), "none")
        if marker is None:
            bad(where, "marker", "Marker: none, loop, multi-instance (parallel) or multi-instance (sequential).")
            marker = "none"
        gateway = _lookup(GATEWAYS, a.get("gateway"), "exclusive")
        if gateway is None:
            bad(where, "gateway", "Gateway: exclusive, inclusive, parallel, event-based or complex.")
            gateway = "exclusive"
        join = _lookup(GATEWAYS, a.get("join"), "") if a.get("join") else ""
        if join is None:
            bad(where, "join", "Join: exclusive, inclusive, parallel or complex.")
            join = ""
        b = a.get("boundary") or {}
        boundary = None
        if isinstance(b, dict) and (b.get("type") or b.get("label")):
            btype = _lookup(BOUNDARY_KINDS, b.get("type"), "timer")
            if btype is None:
                bad(where, "boundary", "Boundary event: timer, error, escalation, message, signal, conditional or compensation.")
                btype = "timer"
            if group != "activity":
                bad(where, "boundary", "A boundary event can only be attached to an activity.")
            boundary = {
                "type": btype,
                "label": str(b.get("label") or BOUNDARY_KINDS[btype]).strip()[:120],
                "interrupting": b.get("interrupting") is None or _yes(b.get("interrupting")),
                "target_raw": str(b.get("target") or "end").strip(),
            }
        partner = " ".join(str(a.get("partner") or "").split())[:120]
        if partner and partner.lower() not in {p.lower() for p in partners}:
            partners.append(partner)
        partner = next((p for p in partners if p.lower() == partner.lower()), "") if partner else ""
        if not name:
            name = {**EVENT_KINDS, **END_KINDS}[kind][2] if kind in EVENT_KINDS or kind in END_KINDS else "Step"
        rec = {
            "seq": f"{len(acts) + 1:02d}",
            "task_id": str(a.get("task_id") or "").strip(),
            "name": name,
            "role": role,
            "kind": kind,
            "type": kind,
            "marker": marker if group == "activity" else "none",
            "gateway": gateway,
            "join": join or "",
            "next_raw": str(a.get("next") or "").strip(),
            "boundary": boundary,
            "partner": partner,
            "note": str(a.get("note") or "").strip()[:300],
            "traceable": _yes(a.get("traceable")),
        }
        for f in ACTIVITY_DETAILS:
            rec[f] = str(a.get(f) or "").strip()
        rec["paths"] = exits_of(a)
        if isinstance(a.get("exits"), list):
            rec["decision_exits"] = "; ".join(f"{label} → {target}".strip() for label, target in rec["paths"])
        if rec["control_point"] and not rec["control_point"].lower().startswith("control:"):
            rec["control_point"] = f"Control: {rec['control_point']}"
        if rec["decision_point"] and gateway not in ("parallel",) and not rec["decision_point"].endswith("?"):
            rec["decision_point"] += "?"
        if kind == "system" and not rec["system"]:
            bad(where, "system", f"“{name}” is a system task — name the system.")
        tasks = []
        for j, t in enumerate(a.get("tasks") or [], start=1):
            desc = " ".join(str(t.get("description") or "").split())[:300]
            if not desc:
                continue
            tw = f"{where} · task {j}"
            trec = {f: str(t.get(f) or "").strip() for f in TASK_FIELDS}
            trec["description"] = desc
            trec["performer"] = " ".join(trec["performer"].split())[:150] or role
            if trec["performer"] and trec["performer"].lower() not in seen_roles:
                seen_roles.add(trec["performer"].lower())
                roles.append({"name": trec["performer"], "external": False, "sub_job_family": None})
            # None = not given (an older template): the type the task has is kept
            raw_type = t.get("bpmn_type")
            trec["bpmn_type"] = raw_type if raw_type is None else _task_type(raw_type)
            if trec["bpmn_type"] is None and raw_type is not None:
                bad(tw, "bpmn_type", f"Unknown task type “{raw_type}”.")
            trec["is_control"] = _yes(t.get("is_control"))
            trec["may_wait"] = _yes(t.get("may_wait"))
            if trec["is_control"] and not trec["evidence_retained"]:
                bad(tw, "evidence_retained", "A control task needs the evidence retained.")
            if trec["may_wait"] and not trec["escalation_rule"]:
                bad(tw, "escalation_rule", "Give the escalation rule where someone may wait.")
            tasks.append(trec)
        if tasks and group != "activity":
            bad(where, "tasks", "Only activities have L5 tasks, not events.")
        if len(tasks) > 99:
            bad(where, "tasks", "At most 99 tasks per activity.")
        rec["tasks"] = tasks if group == "activity" else []
        rec["has_tasks"] = "tasks" in a and group == "activity"
        acts.append(rec)

    if not any(kind_group(a["kind"]) == "activity" for a in acts):
        bad("Activities", "activities", "Add at least one activity.")
    if len(acts) > 120:
        bad("Activities", "activities", "At most 120 steps in one process — split it into several processes.")

    for a in acts:
        where = f"Step {a['seq']}"
        a["exits"] = []
        a["next_key"] = ""
        if a["next_raw"]:
            if a["next_raw"].lower() in {"none", "nothing", "stop here"}:
                a["next_key"] = "none"
            else:
                key = resolve_target(a["next_raw"], acts)
                if key is None:
                    bad(where, "next", f"“Then go to” {a['next_raw']}: no such step (use its number, e.g. 05, or end).")
                else:
                    a["next_key"] = key
        if a["boundary"]:
            key = resolve_target(a["boundary"]["target_raw"], acts)
            if key is None:
                bad(where, "boundary", f"The boundary event goes to {a['boundary']['target_raw']}: no such step.")
                key = "end"
            a["boundary"]["target"] = key
        if not (a["decision_point"] or a["paths"]) or kind_group(a["kind"]) == "end":
            continue
        if a["gateway"] in ("exclusive", "inclusive") and not a["decision_point"]:
            note(where, "decision_point", "Name the decision as a question, e.g. Is the invoice correct?")
        resolved, unresolved = [], []
        for label, target in a["paths"]:
            key = resolve_target(target, acts) if target else None
            (resolved if key else unresolved).append((label, key or target or f"“{label}” leads nowhere"))
        if len(resolved) >= 2 and not unresolved:
            a["exits"] = resolved
            if a["gateway"] == "event":
                for _l, key in resolved:
                    target = next((x for x in acts if x["seq"] == key), None)
                    if target and target["kind"] not in ("receive", "timer", "message-catch", "signal-catch", "conditional"):
                        note(where, "gateway", f"After an event-based gateway, step {key} should be a receive task or a catching event.")
        else:
            note(
                where,
                "decision_exits",
                "The split is kept as a detail but not drawn: give at least two paths that name a step number "
                "(or end), e.g. Yes → 05; No → end" + (f" — not found: {', '.join(t for _l, t in unresolved)}" if unresolved else "") + ".",
            )
    if acts and not problems:
        for a in _unreached(acts):
            note(f"Step {a['seq']}", "next", f"No path leads to “{a['name']}”. Send a decision or a step to it, or change the order.")
    clean = {
        "warnings": warnings,
        "trigger": str(spec.get("trigger") or "").strip()[:150],
        "outcome": str(spec.get("outcome") or "").strip()[:150],
        "start_event": start_event,
        "end_event": end_event,
        "start_partner": next((p for p in partners if p.lower() == str(spec.get("start_partner") or "").strip().lower()), ""),
        "end_partner": next((p for p in partners if p.lower() == str(spec.get("end_partner") or "").strip().lower()), ""),
        "partners": partners,
        "start_role": str(spec.get("start_role") or "").strip(),
        "end_role": str(spec.get("end_role") or "").strip(),
        "show_data_objects": _yes(spec.get("show_data_objects")),
        "roles": roles,
        "activities": acts,
    }
    return clean, problems


def _unreached(acts: list[dict]) -> list[dict]:
    """Steps that no path from the start leads to."""
    index = {a["seq"]: i for i, a in enumerate(acts)}
    seen: set[int] = set()
    todo = [0]
    while todo:
        i = todo.pop()
        if i in seen or i >= len(acts):
            continue
        seen.add(i)
        a = acts[i]
        keys = [key for _label, key in a["exits"]] or ([a["next_key"]] if a["next_key"] else [])
        if a["boundary"]:
            todo += [index[a["boundary"]["target"]]] if a["boundary"]["target"] in index else []
        if keys:
            todo += [index[k] for k in keys if k in index]
        elif kind_group(a["kind"]) != "end":
            todo.append(i + 1)
    return [a for i, a in enumerate(acts) if i not in seen]


def _assign_ids(process: ProcessNode, acts: list[dict], given: bool = False) -> None:
    """
    Keep the id of an activity the process already knows (so its details stay linked); number new ones. ``given``: the ids of the
    description are the wanted ones, also where the process does not know them yet.
    """
    existing = {a.task_id for a in process.activities.all()}
    by_name = {a.name.lower(): a.task_id for a in process.activities.filter(in_current_model=True)}
    used: set[str] = set()
    for a in acts:
        if kind_group(a["kind"]) != "activity":
            continue
        tid = a["task_id"] if a["task_id"] in existing or (given and a["task_id"]) else by_name.get(a["name"].lower(), "")
        if tid and tid not in used:
            a["id"] = tid
            used.add(tid)
    n = 0
    for a in acts:
        if "id" in a:
            continue
        if kind_group(a["kind"]) != "activity":
            a["id"] = f"EV-{process.code}-{a['seq']}"
            continue
        while True:
            n += 1
            tid = f"T-{process.code}-{n:02d}"
            if tid not in used and tid not in existing:
                break
        a["id"] = tid
        used.add(tid)


def preview(process: ProcessNode, spec: dict, with_tasks: bool = False) -> dict:
    """The model a description gives; ``with_tasks`` also draws the L5 diagrams, for looking at it before saving."""
    clean, problems = normalise(process, spec)
    if problems:
        return {"ok": False, "problems": problems, "warnings": clean["warnings"]}
    _assign_ids(process, clean["activities"], bool(spec.get("keep_ids")))
    xml = build_xml(
        process.code,
        process.name,
        clean,
        clean["trigger"] or process.start_trigger or "Start",
        clean["outcome"] or (process.outcome or "")[:80] or "End",
    )
    if with_tasks:
        from .bpmn_meta import preview_l5

        rows = [{**a, "bpmn_type": ACTIVITY_KINDS[a["kind"]][0]} for a in clean["activities"] if a["kind"] in ACTIVITY_KINDS]
        xml = preview_l5(xml, rows)
    return {"ok": True, "problems": [], "warnings": clean["warnings"], "bpmn_xml": xml, "spec": clean}


def _counts(clean: dict) -> dict:
    rows = clean["activities"]
    return {
        "activities": sum(1 for a in rows if kind_group(a["kind"]) == "activity"),
        "events": sum(1 for a in rows if kind_group(a["kind"]) != "activity") + sum(1 for a in rows if a.get("boundary")) + 2,
        "gateways": sum(1 for a in rows if a["exits"]) + sum(1 for a in rows if a.get("join")),
        "partners": len(clean.get("partners", [])),
    }


@transaction.atomic
def generate_model(process: ProcessNode, spec: dict, user, source: str = "wizard") -> dict:
    """Generate the model and save it, with the activities, roles, details and tasks, to the working To-Be draft."""
    from . import services

    if process.level != ProcessNode.Level.PROCESS:
        raise DomainError("Models belong to L3 processes.", code="not_process")
    result = preview(process, spec)
    if not result["ok"]:
        raise DomainError("; ".join(f"{p['where']}: {p['message']}" for p in result["problems"][:8]), code="invalid_spec")
    clean = result["spec"]
    versions = process.versions.filter(kind=ProcessVersion.Kind.TO_BE)
    if versions.filter(status=ProcessVersion.Status.IN_REVIEW).exists():
        raise DomainError("The To-Be model is in review. Wait for the decision before generating a new one.", code="in_review")
    labels = _labels(services.working_version(process), process)  # what the builder showed
    draft = versions.filter(status=ProcessVersion.Status.DRAFT).first()
    if draft is None:
        approved = services.current_version(process)
        if approved is not None:
            draft = services.new_draft(approved, user, note="Generated by the model builder")
        else:
            taken = set(versions.values_list("version", flat=True))
            number = next(f"{m}.0" for m in range(1, 99) if f"{m}.0" not in taken)
            draft = ProcessVersion.objects.create(
                process=process,
                kind=ProcessVersion.Kind.TO_BE,
                version=number,
                status=ProcessVersion.Status.DRAFT,
                note="Generated by the model builder",
                bpmn_xml=result["bpmn_xml"],
                created_by=user,
                updated_by=user,
            )
    # a renamed role stays the same role, with its job family
    names = {r["name"].lower() for r in clean["roles"]}
    for r in clean["roles"]:
        if (was := r.get("was", "")) and was.lower() != r["name"].lower() and was.lower() not in names:
            old = Lane.objects.filter(process=process, name__iexact=was).first()
            if old and not Lane.objects.filter(process=process, name__iexact=r["name"]).exists():
                old.name = r["name"]
                old.save(update_fields=["name"])
    # structure first (activities, roles); the details and tasks below come from the builder, not the old model
    services.save_model(draft, result["bpmn_xml"], user, merge_details=False)

    # activity details and L5 tasks, as given
    tasks_written = 0
    for a in clean["activities"]:
        if kind_group(a["kind"]) != "activity":
            continue
        act = Activity.objects.get(process=process, task_id=a["id"])
        for f in ACTIVITY_DETAILS:
            setattr(act, f, a[f][: Activity._meta.get_field(f).max_length or 4000])
        act.traceable = a["traceable"]
        if not act.automation_locked:
            act.automation = Activity.Automation.ASSISTED if a["system"] else Activity.Automation.WORKFLOW
            if a["kind"] == "task":
                act.automation = Activity.Automation.MANUAL if not a["system"] else Activity.Automation.ASSISTED
        act.save()
        if a["has_tasks"]:
            types = {t.description.lower(): t.bpmn_type for t in act.tasks.all()}  # kept when the description has no types
            act.tasks.all().delete()
            for order, t in enumerate(a["tasks"], start=1):
                Task.objects.create(
                    activity=act,
                    order=order,
                    is_control=t["is_control"],
                    may_wait=t["may_wait"],
                    bpmn_type=types.get(t["description"].lower(), "") if t["bpmn_type"] is None else t["bpmn_type"],
                    **{f: t[f][: Task._meta.get_field(f).max_length or 4000] for f in TASK_FIELDS},
                )
                tasks_written += 1
    # the start and the outcome changed in the builder: the process profile says the same
    profile = []
    for key, fld, shown in (("trigger", "start_trigger", labels[0]), ("outcome", "outcome", labels[1])):
        if not spec.get("keep_profile") and clean[key] and (not getattr(process, fld) or clean[key] != shown):
            setattr(process, fld, clean[key][:250])
            profile.append(fld)
    if profile:
        process.save(update_fields=profile)
    # the model now carries every detail and task the builder wrote (documentation and Process Hub metadata)
    draft.refresh_from_db()
    services.refresh_paths(draft)
    services.write_back(draft)

    # roles: mapping to the job architecture / external party
    from apps.hcm.models import SubJobFamily

    for r in clean["roles"]:
        lane = Lane.objects.filter(process=process, name__iexact=r["name"]).first()
        if lane is None:
            continue
        changed = []
        if r["external"] and not lane.is_external:
            lane.is_external, lane.sub_job_family = True, None
            changed += ["is_external", "sub_job_family"]
        elif spec.get("roles_exact") and not r["external"] and not r["sub_job_family"]:  # the wizard shows both: empty means none
            if lane.is_external or lane.sub_job_family_id:
                lane.is_external, lane.sub_job_family = False, None
                changed += ["is_external", "sub_job_family"]
        elif r["sub_job_family"]:
            sjf = (
                SubJobFamily.objects.filter(code=r["sub_job_family"]).first()
                or SubJobFamily.objects.filter(name__iexact=r["sub_job_family"]).first()
            )
            if sjf and lane.sub_job_family_id != sjf.code:
                lane.sub_job_family, lane.is_external = sjf, False
                changed += ["sub_job_family", "is_external"]
        if changed:
            lane.save(update_fields=changed)

    counts = _counts(clean)
    audit.record(
        user,
        "generate",
        "process_version",
        draft.pk,
        f"Generated the To-Be v{draft.version} model from {source}: {counts['activities']} activities, "
        f"{counts['events']} events, {counts['gateways']} gateways, {len(clean['roles'])} roles, {tasks_written} tasks",
        process_code=process.code,
    )
    return {
        "version": draft.pk,
        "version_label": f"To-Be v{draft.version}",
        "roles": len(clean["roles"]),
        "tasks": tasks_written,
        **counts,
        "warnings": clean["warnings"],
    }


# ---------------------------------------------------------------- reading a model back (round trip)
def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _event_kind(el) -> tuple[str | None, str | None]:
    """(definition, …) of an event element: the local name of its first *EventDefinition, without the suffix."""
    for child in el:
        name = _local(child.tag)
        if name.endswith("EventDefinition"):
            return name[: -len("EventDefinition")], None
    return None, None


GENERIC_LABELS = {"", "start", "end", "start event", "end event"}


def _labels(version, process: ProcessNode, model: dict | None = None) -> tuple[str, str]:
    """The names of the start and end event as the builder shows them: of the model, else of the process profile."""
    if model is None and version is not None and version.bpmn_xml:
        model = _rows_from_model(version.bpmn_xml)
    start, end = (model or {}).get("start_name", ""), (model or {}).get("end_name", "")
    if start.strip().lower() in GENERIC_LABELS:
        start = process.start_trigger or start
    if end.strip().lower() in GENERIC_LABELS:
        end = process.outcome or end
    return start.strip()[:150], end.strip()[:150]


def _inline_groups(process, l4_subs: dict) -> list[str]:
    """
    Sub-processes that group L4 activities (drawn by hand): their steps join the main flow — what led to the frame leads
    to its first step, and what ended inside goes on after it. Returns the names of the frames taken out.
    """
    B = f"{{{BPMN_NS}}}"
    names = []
    while True:
        frame = next(
            (
                sp
                for sp in process
                if _local(sp.tag) in ("subProcess", "transaction", "adHocSubProcess")
                and sp.get("id") not in l4_subs
                and any(
                    _local(c.tag).endswith(("Task", "Event", "Gateway")) or _local(c.tag) in ("task", "callActivity", "subProcess")
                    for c in sp
                )
            ),
            None,
        )
        if frame is None:
            return names
        names.append(frame.get("name") or "Sub-process")
        inner = [
            c
            for c in frame
            if c.get("id") and _local(c.tag) not in ("documentation", "extensionElements", "laneSet", "incoming", "outgoing")
        ]
        flows = [c for c in inner if _local(c.tag) == "sequenceFlow"]
        steps = [
            c
            for c in inner
            if c not in flows and _local(c.tag) not in ("textAnnotation", "association", "dataObject", "dataObjectReference")
        ]
        targets = {f.get("targetRef") for f in flows}
        starts = [c for c in steps if _local(c.tag) == "startEvent"]
        ends = [c for c in steps if _local(c.tag) == "endEvent"]
        firsts = [f.get("targetRef") for f in flows if f.get("sourceRef") in {s.get("id") for s in starts}]
        firsts = firsts or [c.get("id") for c in steps if c.get("id") not in targets and _local(c.tag) != "boundaryEvent"]
        outer = [c for c in process if _local(c.tag) == "sequenceFlow"]
        after = [f.get("targetRef") for f in outer if f.get("sourceRef") == frame.get("id")]
        first, nxt = firsts[0] if firsts else None, after[0] if after else None
        gone = {c.get("id") for c in starts + ends} | {frame.get("id")}
        for f in outer:
            if f.get("sourceRef") == frame.get("id"):
                process.remove(f)
            elif f.get("targetRef") == frame.get("id") and first:
                f.set("targetRef", first)
        leaving = {f.get("sourceRef") for f in flows}
        for lane in process.iter(f"{B}lane"):  # the steps stand in the swimlane of the frame, unless they have their own
            refs = {(r.text or "").strip() for r in lane.findall(f"{B}flowNodeRef")}
            if frame.get("id") in refs:
                own = {(r.text or "").strip() for other in process.iter(f"{B}lane") for r in other.findall(f"{B}flowNodeRef")}
                for c in steps:
                    if c.get("id") not in gone and c.get("id") not in own:
                        ref = lane.makeelement(f"{B}flowNodeRef", {})
                        ref.text = c.get("id")
                        lane.append(ref)
        at = list(process).index(frame)
        process.remove(frame)
        for c in inner:
            if c.get("id") in gone or c.get("sourceRef") in gone:
                continue
            if c in flows and c.get("targetRef") in gone:
                if nxt is None:
                    continue
                c.set("targetRef", nxt)
            process.insert(at, c)
        if nxt:
            for c in steps:  # a last step without an end event goes on after the frame
                if c.get("id") not in leaving | gone and _local(c.tag) != "boundaryEvent":
                    process.append(
                        process.makeelement(f"{B}sequenceFlow", {"id": f"{c.get('id')}_on", "sourceRef": c.get("id"), "targetRef": nxt})
                    )


def _rows_from_model(xml: str) -> dict | None:
    """
    The working model as builder steps — activities, intermediate and end events, splits and joins, boundary events,
    markers, partners and notes. The steps of sub-processes that group activities join the main flow (``groups`` names
    them). None when the file cannot be read: the activity list is used then.
    """
    try:
        root = SafeET.fromstring(xml.encode() if isinstance(xml, str) else xml, forbid_dtd=True)
    except Exception:  # noqa: BLE001
        return None
    B = f"{{{BPMN_NS}}}"
    filled = [
        p
        for p in root.findall(f"{B}process")
        if any(_local(c.tag).endswith(("Task", "Event")) or _local(c.tag) in ("task", "subProcess") for c in p)
    ]
    if len(filled) != 1:  # several pools with steps: not one flow
        return None
    process = filled[0]
    l4_subs = l4_sub_processes(root)  # an activity with its L5 diagram is one step
    groups = _inline_groups(process, l4_subs)
    nodes = {
        c.get("id"): c
        for c in process
        if c.get("id")
        and _local(c.tag)
        not in (
            "sequenceFlow",
            "laneSet",
            "association",
            "textAnnotation",
            "dataObject",
            "dataObjectReference",
            "dataStoreReference",
            "documentation",
            "extensionElements",
            "group",
        )
    }
    lane_of = {}
    for lane in process.iter(f"{B}lane"):
        for ref in lane.findall(f"{B}flowNodeRef"):
            lane_of[(ref.text or "").strip()] = lane.get("name", "")
    succ: dict[str, list] = {}
    incoming: dict[str, int] = {}
    for f in process.findall(f"{B}sequenceFlow"):
        succ.setdefault(f.get("sourceRef"), []).append(f)
        incoming[f.get("targetRef")] = incoming.get(f.get("targetRef"), 0) + 1
    pos = {}
    for shape in root.iter("{http://www.omg.org/spec/BPMN/20100524/DI}BPMNShape"):
        b = shape.find("{http://www.omg.org/spec/DD/20100524/DC}Bounds")
        if b is not None:
            pos[shape.get("bpmnElement")] = (float(b.get("x", 0)), float(b.get("y", 0)))
    place = lambda i: pos.get(i, (1e9, 1e9))  # noqa: E731
    starts = [k for k, n in nodes.items() if _local(n.tag) == "startEvent"]
    order: list[str] = []
    seen: set[str] = set()
    preds: dict[str, set[str]] = {}
    for src, flows in succ.items():
        for f in flows:
            preds.setdefault(f.get("targetRef"), set()).add(src)
    stack = sorted(starts, key=place, reverse=True)
    deferred: list[str] = []
    while stack or deferred:
        cur = stack.pop() if stack else deferred.pop(0)
        if cur in seen or cur not in nodes:
            continue
        joining = _local(nodes[cur].tag).endswith("Gateway") and len(preds.get(cur, ())) > 1
        if joining and not preds[cur] <= seen and (stack or deferred) and cur not in deferred:
            deferred.append(cur)  # number every branch before the join
            continue
        seen.add(cur)
        order.append(cur)
        stack.extend(sorted((f.get("targetRef") for f in succ.get(cur, [])), key=place, reverse=True))
    order += [k for k in sorted(nodes, key=place) if k not in seen and _local(nodes[k].tag) != "boundaryEvent"]

    start_def = None
    start_name = ""
    end_def = None
    end_name = ""
    steps: list[dict] = []
    seq_of: dict[str, str] = {}
    main_end = None
    plain_ends = [k for k in order if _local(nodes[k].tag) == "endEvent"]
    if plain_ends:
        # the builder names its own end E-…, and the end events listed as steps EV-…
        ours = [k for k in plain_ends if k.startswith("E-")]
        main_end = ours[-1] if ours else None if all(k.startswith("EV-") for k in plain_ends) else plain_ends[-1]
    for k in order:
        el = nodes[k]
        tag = _local(el.tag)
        if tag == "startEvent":
            start_def, _ = _event_kind(el)
            start_name = start_name or el.get("name", "")
            continue
        if tag.endswith("Gateway") or tag == "boundaryEvent":
            continue
        if k == main_end:
            end_def, _ = _event_kind(el)
            end_name = el.get("name", "")
            continue
        if tag in TYPE_FROM_BPMN:
            kind = TYPE_FROM_BPMN[activity_type(el)]
        elif tag == "endEvent":
            d, _ = _event_kind(el)
            kind = f"end-{d}" if d and f"end-{d}" in END_KINDS else "end"
        else:
            d, _ = _event_kind(el)
            catch = tag == "intermediateCatchEvent"
            kind = {
                "timer": "timer",
                "message": "message-catch" if catch else "message-throw",
                "signal": "signal-catch" if catch else "signal-throw",
                "conditional": "conditional",
                "escalation": "escalation-throw",
                "compensate": "compensation-throw",
            }.get(d or "", "milestone")
        marker = "none"
        for c in el:
            if _local(c.tag) == "standardLoopCharacteristics":
                marker = "loop"
            elif _local(c.tag) == "multiInstanceLoopCharacteristics":
                marker = "sequential" if c.get("isSequential") == "true" else "parallel"
        seq_of[k] = f"{len(steps) + 1:02d}"
        steps.append({"id": k, "name": el.get("name", ""), "role": lane_of.get(k, ""), "kind": kind, "marker": marker})

    def target_seq(node_id: str) -> str:
        """Follow joins to the step they lead to."""
        guard = 0
        while node_id in nodes and _local(nodes[node_id].tag).endswith("Gateway") and len(succ.get(node_id, [])) == 1 and guard < 5:
            node_id = succ[node_id][0].get("targetRef")
            guard += 1
        if node_id == main_end:
            return "end"
        return seq_of.get(node_id, "end")

    gw_short = {tag: key for key, (tag, _l) in GATEWAYS.items()}
    for i, s in enumerate(steps):
        k = s["id"]
        outs = succ.get(k, [])
        # a join right before this step
        for src, flows in succ.items():
            for f in flows:
                if (
                    f.get("targetRef") == k
                    and src in nodes
                    and _local(nodes[src].tag).endswith("Gateway")
                    and incoming.get(src, 0) >= 2
                    and len(succ.get(src, [])) == 1
                ):
                    s["join"] = gw_short.get(_local(nodes[src].tag), "exclusive")
        if s["kind"].startswith("end"):
            continue
        if len(outs) == 1 and outs[0].get("targetRef") in nodes:
            tgt = outs[0].get("targetRef")
            tnode = nodes[tgt]
            if _local(tnode.tag).endswith("Gateway") and len(succ.get(tgt, [])) >= 2:
                s["gateway"] = gw_short.get(_local(tnode.tag), "exclusive")
                s["decision_point"] = tnode.get("name", "")
                s["exits"] = [{"label": (f.get("name") or "").strip(), "target": target_seq(f.get("targetRef"))} for f in succ[tgt]]
                s["decision_exits"] = "; ".join(f"{x['label']} → {x['target']}".strip() for x in s["exits"])
            else:
                nxt = target_seq(tgt)
                natural = steps[i + 1]["id"] if i + 1 < len(steps) else None
                if natural is None and nxt != "end" or natural is not None and seq_of.get(natural) != nxt:
                    s["next"] = nxt
        elif not outs and i + 1 < len(steps):
            s["next"] = "none"
    for b in process.findall(f"{B}boundaryEvent"):
        host = b.get("attachedToRef")
        step = next((s for s in steps if s["id"] == host), None)
        if step is None:
            continue
        d, _ = _event_kind(b)
        outs = succ.get(b.get("id"), [])
        step["boundary"] = {
            "type": d if d in BOUNDARY_KINDS else "timer",
            "label": b.get("name", ""),
            "interrupting": b.get("cancelActivity", "true") != "false",
            "target": target_seq(outs[0].get("targetRef")) if outs else "end",
        }
    notes = {
        t.get("id"): (t.findtext(f"{B}text") or "").strip()
        for t in process.findall(f"{B}textAnnotation")
        if not str(t.get("id", "")).startswith("L5-")  # the L5 task lists are drawn by the Process Hub, not notes
    }
    for a in process.findall(f"{B}association"):
        src, tgt = a.get("sourceRef"), a.get("targetRef")
        step = next((s for s in steps if s["id"] in (src, tgt)), None)
        text = notes.get(tgt) or notes.get(src)
        if step is not None and text:
            step["note"] = text
    partners = {}
    start_partner = end_partner = ""
    collab = root.find(f"{B}collaboration")
    if collab is not None:
        for p in collab.findall(f"{B}participant"):
            if not p.get("processRef"):
                partners[p.get("id")] = p.get("name", "")
        for mf in collab.findall(f"{B}messageFlow"):
            src, tgt = mf.get("sourceRef"), mf.get("targetRef")
            other, mine = (src, tgt) if src in partners else (tgt, src)
            step = next((s for s in steps if s["id"] == mine), None)
            if other in partners and step is not None:
                step["partner"] = partners[other]
            elif other in partners and mine in nodes and _local(nodes[mine].tag) == "startEvent":
                start_partner = partners[other]
            elif other in partners and mine == main_end:
                end_partner = partners[other]
    has_data = bool(process.findall(f"{B}dataObjectReference"))
    # the swimlane of the start / end event, only where it is not that of the step next to it
    first = lane_of.get(starts[0], "") if starts else ""
    last = lane_of.get(main_end, "") if main_end else ""
    beside = next((s["role"] for s in reversed(steps) if not s["kind"].startswith("end")), "")
    return {
        "start_role": first if steps and first != steps[0]["role"] else "",
        "end_role": last if last != beside else "",
        "start_event": start_def or "none",
        "start_name": start_name,
        "end_event": (end_def or "none"),
        "end_name": end_name,
        "partners": list(partners.values()),
        "start_partner": start_partner,
        "end_partner": end_partner,
        "show_data_objects": has_data,
        "groups": groups,
        "steps": steps,
    }


def spec_from_process(process: ProcessNode) -> dict:
    """The working model as a builder description — the starting point of the wizard and the Excel template."""
    from . import services

    lanes = list(process.lanes.filter(in_model=True).order_by("order", "name"))
    acts = {a.task_id: a for a in process.activities.filter(in_current_model=True).prefetch_related("tasks")}
    roles = [{"name": lane.name, "external": lane.is_external, "sub_job_family": lane.sub_job_family_id} for lane in lanes]
    known = {r["name"].lower() for r in roles}

    def activity_row(a: Activity) -> dict:
        return {
            "task_id": a.task_id,
            "name": a.name,
            "role": a.lane,
            "type": TYPE_FROM_BPMN.get(a.bpmn_type, "user"),
            "traceable": a.traceable,
            **{f: getattr(a, f) or "" for f in ACTIVITY_DETAILS},
            "tasks": [
                {
                    **{f: getattr(t, f) or "" for f in TASK_FIELDS},
                    "bpmn_type": t.bpmn_type,
                    "is_control": t.is_control,
                    "may_wait": t.may_wait,
                }
                for t in sorted(a.tasks.all(), key=lambda t: t.order)
            ],
        }

    working = services.working_version(process)
    model = _rows_from_model(working.bpmn_xml) if working and working.bpmn_xml else None
    rows: list[dict] = []
    extra = {"start_event": "none", "end_event": "none", "partners": [], "start_partner": "", "end_partner": "", "show_data_objects": False}
    extra |= {"start_role": "", "end_role": ""}
    if model:
        extra = {k: model[k] for k in extra}
        for s in model["steps"]:
            act = acts.get(s["id"])
            row = activity_row(act) if act else {"name": s["name"], "role": s["role"], "type": s["kind"]}
            row["type"] = s["kind"]
            for key in ("marker", "next", "join", "gateway", "boundary", "partner", "note"):
                if s.get(key) not in (None, "", "none") or key == "marker" and s.get(key):
                    row[key] = s[key]
            if s.get("gateway"):
                row["decision_point"] = row.get("decision_point") or s.get("decision_point", "")
                row["decision_exits"], row["exits"] = s.get("decision_exits", ""), s.get("exits", [])
            rows.append(row)
    else:
        rows = [activity_row(a) for a in sorted(acts.values(), key=lambda a: (a.order, a.task_id))]
    for r in rows:
        if r.get("role") and r["role"].lower() not in known:
            roles.append({"name": r["role"], "external": False, "sub_job_family": None})
            known.add(r["role"].lower())
    numbered = [{"seq": f"{i:02d}", "name": r["name"]} for i, r in enumerate(rows, start=1)]
    for r in rows:  # the paths with the step they lead to, so that nobody has to read the text
        text = r.get("decision_exits", "")
        if "exits" not in r and (text or r.get("decision_point")):
            r["exits"] = [{"label": label, "target": resolve_target(target, numbered) or ""} for label, target in parse_exits(text)]
    trigger, outcome = _labels(None, process, model or {})
    return {
        "trigger": trigger,
        "outcome": outcome,
        **extra,
        "groups": (model or {}).get("groups", []),
        "flat": bool(working and working.bpmn_xml and not model),  # several pools: only the list of activities can be shown
        "roles": roles,
        "activities": rows,
    }
