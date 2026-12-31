"""
The L5 tasks of an activity as BPMN: the L4 activity is a collapsed sub-process ([+]) whose own diagram shows the
tasks as boxes joined by arrows, between a start and an end event.

* Activities with two or more tasks are drawn this way, and those with one task that another role performs; else an
  activity is a plain task box.
* The activity keeps its own type (user, system, manual …) in ``hub:activity taskType``.
* Each box is one L5 task: its name is the description, its BPMN type the task type, and ``hub:task`` holds the
  other attributes. ``Task.element_id`` ties the two together, so boxes keep their place in the diagram.
* Swimlanes: a frame named after the activity holds one lane per performer, and each box sits in the lane of the
  role that does it (``laneSet`` of the sub-process; a pool itself can only stand in the main diagram). The lane of
  a box is the performer of its task.
* A plain sequence follows the order of the Activities tab. Where someone drew decisions, the drawing is kept:
  boxes are renamed, added before the end event or taken out, and their order is the one drawn.
"""

from __future__ import annotations

import math
import re
from xml.etree import ElementTree as ET  # noqa: S405 — only used to build elements of trees parsed by defusedxml

from .bpmn import BPMN_NS, BPMNDI_NS, DC_NS, SUB_PROCESS_TYPES, TASK_TYPES, flow_order, positions

DI_NS = "http://www.omg.org/spec/DD/20100524/DI"
_B = f"{{{BPMN_NS}}}"
_DI = f"{{{BPMNDI_NS}}}"
_DC = f"{{{DC_NS}}}"
_WP = f"{{{DI_NS}}}waypoint"

L5_TYPES = ("userTask", "serviceTask", "manualTask", "scriptTask", "businessRuleTask", "sendTask", "receiveTask", "task")
# the type of a task that has none of its own, by the type of its activity
DEFAULT_TYPE = {
    "serviceTask": "serviceTask",
    "scriptTask": "serviceTask",
    "businessRuleTask": "serviceTask",
    "manualTask": "manualTask",
    "task": "task",
}
BOX_W, GAP, EVENT = 170, 55, 36
TOP, LEFT = 100, 160
UNASSIGNED = "Not assigned"
LANE_LABEL, LANE_MIN, LANE_PAD, SIDE = 30, 160, 70, 40


def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def clean(text: str) -> str:
    return " ".join(str(text or "").split())


def is_box(el) -> bool:
    return local(el.tag) in TASK_TYPES or local(el.tag) in SUB_PROCESS_TYPES


def boxes(sub, pos: dict) -> list:
    """The L5 boxes of a sub-process in the order the work flows."""
    return [el for el in flow_order(sub, pos) if is_box(el)]


def box_height(text: str) -> int:
    """Room for the name inside the box (12 px text), clear of the type icon in the corner."""
    lines, cur = 1, 0
    for word in clean(text).split():
        if cur and cur + 1 + len(word) > 25:
            lines, cur = lines + 1, len(word)
        else:
            cur += len(word) + (1 if cur else 0)
    return max(80, 10 * math.ceil((lines * 14.4 + 44) / 10))


def performer(task, activity) -> str:
    """The role that does the task: its own performer, else the role of the activity."""
    return clean(task.performer) or clean(activity.lane)


def lanes_of(sub) -> dict[str, str]:
    """{box id: swimlane name} inside a sub-process; the innermost named lane counts."""
    found: dict[str, str] = {}
    for lane in sub.findall(f"{_B}laneSet//{_B}lane"):
        if lane.find(f"{_B}childLaneSet/{_B}lane") is None and clean(lane.get("name", "")):
            for ref in lane.findall(f"{_B}flowNodeRef"):
                found[(ref.text or "").strip()] = clean(lane.get("name", ""))
    return found


def label_room(name: str) -> float:
    """Height a lane needs so its name, written along it, fits on two lines."""
    return len(name) * 0.62 * 6.6 + 34


def task_type(task, activity) -> str:
    return task.bpmn_type if task.bpmn_type in L5_TYPES else DEFAULT_TYPE.get(activity.bpmn_type, "userTask")


class Drawer:
    """Keeps the L5 diagrams of one model in step with the tasks."""

    def __init__(self, root):
        self.root = root
        self.pos = positions(root)
        self.ids = {n.get("id"): n for n in root.iter() if n.get("id")}
        self.parent = {c: p for p in root.iter() for c in p}
        self.shapes = {s.get("bpmnElement"): s for s in root.iter(f"{_DI}BPMNShape")}
        self.edges = {e.get("bpmnElement"): e for e in root.iter(f"{_DI}BPMNEdge")}
        self.planes = {p.get("bpmnElement"): p for p in root.iter(f"{_DI}BPMNPlane")}
        inside = {n for s in root.iter(f"{_B}subProcess") for n in s.iter(f"{_B}lane")}
        self.main_lanes = [clean(n.get("name", "")) for n in root.iter(f"{_B}lane") if n not in inside]
        # what follows an event-based gateway must be an event or a receive task, never a sub-process
        waiting = {i for i, n in self.ids.items() if n.tag == f"{_B}eventBasedGateway"}
        self.after_event_gateway = {f.get("targetRef") for f in root.iter(f"{_B}sequenceFlow") if f.get("sourceRef") in waiting}

    # ------------------------------------------------------------ the rule
    def sync(self, act, tasks: list) -> None:
        el = self.ids.get(act.task_id)
        if el is None or not is_box(el):
            return
        kind = local(el.tag)
        is_sub = kind in SUB_PROCESS_TYPES
        if act.bpmn_type == "subProcess":  # drawn as a sub-process by the modeler: it stays one
            wanted = is_sub and bool(tasks or self._nodes(el))
        elif act.bpmn_type == "callActivity" or act.task_id in self.after_event_gateway:
            wanted = False
        else:
            other = any(performer(t, act).lower() != clean(act.lane).lower() for t in tasks)
            wanted = len(tasks) >= 2 or other or (is_sub and not self._simple(el))
        if wanted:
            if not is_sub:
                self._to_sub_process(el)
            self._draw(el, act, tasks)
        elif is_sub and act.bpmn_type != "subProcess":
            self._to_task(el, act.bpmn_type)

    # ------------------------------------------------------------ conversion
    def _to_sub_process(self, el) -> None:
        el.tag = f"{_B}subProcess"
        for attr in ("implementation", "instantiate", "messageRef", "operationRef", "scriptFormat"):
            el.attrib.pop(attr, None)
        for child in list(el):
            if local(child.tag) in ("script", "rendering"):
                el.remove(child)
        shape = self.shapes.get(el.get("id"))
        if shape is not None:
            shape.set("isExpanded", "false")

    def _to_task(self, el, bpmn_type: str) -> None:
        for child in list(el):
            if local(child.tag) in ("laneSet", "sequenceFlow", "textAnnotation", "association", "group") or (
                local(child.tag).startswith("data") and not local(child.tag).endswith("Association")
            ):
                self._drop(el, child)
        for node in self._nodes(el):
            self._drop(el, node)
        el.tag = f"{_B}{bpmn_type if bpmn_type in TASK_TYPES else 'userTask'}"
        for attr in ("triggeredByEvent", "method", "ordering", "cancelRemainingInstances"):
            el.attrib.pop(attr, None)
        shape = self.shapes.get(el.get("id"))
        if shape is not None:
            shape.attrib.pop("isExpanded", None)
        plane = self.planes.pop(el.get("id"), None)
        if plane is not None:
            diagram = self.parent[plane]
            self.root.remove(diagram)

    # ------------------------------------------------------------ reading what is drawn
    @staticmethod
    def _nodes(sub) -> list:
        return [c for c in sub if is_box(c) or local(c.tag).endswith(("Event", "Gateway"))]

    @staticmethod
    def _flows(sub) -> list:
        return [c for c in sub if local(c.tag) == "sequenceFlow"]

    def _simple(self, sub) -> bool:
        """
        A plain sequence: tasks with at most one start and one end event and no gateway. A box that was only
        appended, or has two arrows out, is lined up with the others: branches are drawn with a gateway.
        """
        kinds = [local(n.tag) for n in self._nodes(sub)]
        if any(k.endswith("Gateway") for k in kinds) or kinds.count("startEvent") > 1 or kinds.count("endEvent") > 1:
            return False
        return not any(k.endswith("Event") and k not in ("startEvent", "endEvent") for k in kinds)

    # ------------------------------------------------------------ drawing
    def _draw(self, sub, act, tasks: list) -> None:
        drawn = {b.get("id"): b for b in boxes(sub, self.pos)}
        self._pair(act, tasks, drawn)
        plane = self._plane(sub)
        simple = self._simple(sub)
        keep = {t.element_id for t in tasks}
        gone = [b for i, b in drawn.items() if i not in keep]
        new = [t for t in tasks if t.element_id not in drawn]
        for box in gone:
            if not simple:
                self._bridge(sub, box)
            self._drop(sub, box)
        for t in tasks:
            box = drawn.get(t.element_id)
            if box is None:
                box = self._add(sub, f"{_B}{task_type(t, act)}", {"id": t.element_id})
            elif local(box.tag) not in SUB_PROCESS_TYPES and local(box.tag) != "callActivity":
                box.tag = f"{_B}{task_type(t, act)}"
            if box.get("name") != clean(t.description):
                box.set("name", clean(t.description))
        self._rename_lanes(sub, act, tasks)
        if simple:
            self._chain(sub, plane, act, tasks)
        else:
            for t in new:
                self._append(sub, plane, act, t)
        for t in tasks:
            self._fit(t)
        if not simple:
            self._arrange(sub, plane, act, tasks)

    def _pair(self, act, tasks: list, drawn: dict) -> None:
        """Tie every task to its box: by id, else by the same name, else a new id."""
        used: set[str] = set()
        for t in tasks:
            if t.element_id in used or (t.element_id in self.ids and t.element_id not in drawn):
                t.element_id = ""
            if t.element_id:
                used.add(t.element_id)
        by_name: dict[str, list[str]] = {}
        for i, b in drawn.items():
            if i not in used:
                by_name.setdefault(clean(b.get("name", "")).lower(), []).append(i)
        n = 0
        for t in tasks:
            if t.element_id:
                continue
            same = by_name.get(clean(t.description).lower())
            if same:
                t.element_id = same.pop(0)
            else:
                n += 1
                while f"L5T-{act.task_id}-{n}" in self.ids or f"L5T-{act.task_id}-{n}" in used:
                    n += 1
                t.element_id = f"L5T-{act.task_id}-{n}"
            used.add(t.element_id)

    def _plane(self, sub):
        plane = self.planes.get(sub.get("id"))
        if plane is None:
            diagram = ET.SubElement(self.root, f"{_DI}BPMNDiagram", {"id": self._free(f"L5D-{sub.get('id')}")})
            plane = ET.SubElement(diagram, f"{_DI}BPMNPlane", {"id": self._free(f"L5P-{sub.get('id')}"), "bpmnElement": sub.get("id")})
            self.parent[diagram], self.parent[plane] = self.root, diagram
            self.planes[sub.get("id")] = plane
            # shapes of a sub-process drawn expanded in the main diagram move to its own diagram
            for node in sub.iter():
                for table in (self.shapes, self.edges):
                    di = table.get(node.get("id")) if node is not sub else None
                    if di is not None and self.parent[di] is not plane:
                        self.parent[di].remove(di)
                        plane.append(di)
                        self.parent[di] = plane
        shape = self.shapes.get(sub.get("id"))
        if shape is not None:
            shape.set("isExpanded", "false")
        return plane

    def _chain(self, sub, plane, act, tasks: list) -> None:
        """start → task → … → end, in the order of the tasks. Redrawn only when the sequence is another one."""
        nodes = self._nodes(sub)
        start = next((n for n in nodes if local(n.tag) == "startEvent"), None)
        end = next((n for n in nodes if local(n.tag) == "endEvent"), None)
        order = [*([start] if start is not None else []), *(self.ids[t.element_id] for t in tasks), *([end] if end is not None else [])]
        want = [(a.get("id"), b.get("id")) for a, b in zip(order, order[1:], strict=False)]
        have = {(f.get("sourceRef"), f.get("targetRef")) for f in self._flows(sub)}
        drawn_once = len(self._flows(sub)) == len(have)
        same = start is not None and end is not None and drawn_once and have == set(want)
        if same and all(n.get("id") in self.shapes for n in order) and self._in_lanes(sub, act, tasks):
            return
        if start is None:
            start = self._add(sub, f"{_B}startEvent", {"id": self._free(f"L5S-{act.task_id}")})
        if end is None:
            end = self._add(sub, f"{_B}endEvent", {"id": self._free(f"L5E-{act.task_id}")})
        order = [start, *(self.ids[t.element_id] for t in tasks), end]
        for flow in self._flows(sub):
            self._drop(sub, flow)
        for node in order:
            for ref in [c for c in node if c.tag in (f"{_B}incoming", f"{_B}outgoing")]:
                node.remove(ref)
        for lane_set in sub.findall(f"{_B}laneSet"):
            self._drop(sub, lane_set)
        roles = self._roles(act, tasks)
        who = [n.lower() for n in self._who(act, tasks)]
        who = [who[0], *who, who[-1]] if who else ["", ""]  # the events stand with the first and the last task
        heights = [EVENT, *(box_height(t.description) for t in tasks), EVENT]
        # one row per swimlane, one column per step: the arrows only go right, up and down
        rows = [max(LANE_MIN, LANE_PAD + max(h for h, w in zip(heights, who, strict=True) if w == r.lower()), label_room(r)) for r in roles]
        short = label_room(act.name) - sum(rows)
        if rows and short > 0:
            rows = [h + math.ceil(short / len(rows)) for h in rows]
        rows = [10 * math.ceil(h / 10) for h in rows]
        if roles:
            centre = {r.lower(): TOP + sum(rows[:i]) + rows[i] / 2 for i, r in enumerate(roles)}
        else:  # a model without roles
            centre = {w: TOP + max([80, *heights]) / 2 for w in who}
        x = LEFT + (2 * LANE_LABEL + SIDE if roles else 0)
        middle = {}
        for node, h, w in zip(order, heights, who, strict=True):
            width = EVENT if local(node.tag).endswith("Event") else BOX_W
            self._place(plane, node, x, centre[w] - h / 2, width, h)
            middle[node.get("id")] = centre[w]
            x += width + GAP
        if roles:
            refs = {r: [n.get("id") for n, w in zip(order, who, strict=True) if w == r.lower()] for r in roles}
            self._frame(sub, plane, act, list(zip(roles, rows, strict=True)), refs, LEFT, TOP, x - GAP + SIDE - LEFT)
        for a, b in zip(order, order[1:], strict=False):
            self._flow(sub, plane, act, a, b, self._route(a, b))

    # ------------------------------------------------------------ swimlanes
    @staticmethod
    def _who(act, tasks: list) -> list[str]:
        """The swimlane of each task: its performer; "Not assigned" beside others that have one; "" without any role."""
        names = [performer(t, act) for t in tasks]
        return [n or UNASSIGNED for n in names] if any(names) else names

    def _roles(self, act, tasks: list) -> list[str]:
        """The performers of the tasks, in the order of the swimlanes of the process."""
        main = {n.lower(): i for i, n in reversed(list(enumerate(self.main_lanes))) if n}
        seen: dict[str, str] = {}
        for name in self._who(act, tasks) or [clean(act.lane)]:
            if name:
                seen.setdefault(name.lower(), self.main_lanes[main[name.lower()]] if name.lower() in main else name)
        order = list(seen)
        return [seen[k] for k in sorted(seen, key=lambda k: (main.get(k, len(main)), order.index(k)))]

    @staticmethod
    def _leaves(sub) -> list:
        return [n for n in sub.findall(f"{_B}laneSet//{_B}lane") if n.find(f"{_B}childLaneSet/{_B}lane") is None]

    def _frames(self, sub) -> list:
        return [n for n in sub.findall(f"{_B}laneSet//{_B}lane") if n.find(f"{_B}childLaneSet/{_B}lane") is not None]

    def _rename_lanes(self, sub, act, tasks: list) -> None:
        """All tasks of a lane went to one other role (it was renamed, say): the lane takes that name."""
        who = dict(zip([t.element_id for t in tasks], self._who(act, tasks), strict=True))
        leaves = self._leaves(sub)
        for lane in leaves:
            names = {who[i].lower(): who[i] for r in lane.findall(f"{_B}flowNodeRef") if (i := (r.text or "").strip()) in who}
            taken = {clean(x.get("name", "")).lower() for x in leaves if x is not lane}
            if len(names) == 1 and (key := next(iter(names))) and key not in taken and clean(lane.get("name", "")).lower() != key:
                lane.set("name", names[key])
        for frame in self._frames(sub):
            if str(frame.get("id", "")).startswith("L5Q-"):
                frame.set("name", clean(act.name))

    def _in_lanes(self, sub, act, tasks: list) -> bool:
        """Every task is drawn in the swimlane of its performer, with room for its text."""
        if not self._roles(act, tasks):
            return not sub.findall(f"{_B}laneSet")
        if not self._frames(sub):
            return False
        leaf_of = {(r.text or "").strip(): n for n in self._leaves(sub) for r in n.findall(f"{_B}flowNodeRef")}
        for t, name in zip(tasks, self._who(act, tasks), strict=True):
            lane = leaf_of.get(t.element_id)
            if lane is None or clean(lane.get("name", "")).lower() != name.lower():
                return False
            box, room = self._bounds(self.ids[t.element_id]), self._bounds(lane)
            if box is None or room is None:
                return False
            grow = max(0, box_height(t.description) - box[3]) / 2 if box[2] <= BOX_W else 0
            if box[1] - grow < room[1] or box[1] + box[3] + grow > room[1] + room[3]:
                return False
        return True

    def _frame(self, sub, plane, act, rows: list, refs: dict, x: float, y: float, width: float) -> None:
        """Draw the frame of the activity with a swimlane per role: rows = [(role, height)]."""
        lane_set = ET.Element(f"{_B}laneSet", {"id": self._free(f"L5LS-{act.task_id}")})
        first = next((i for i, c in enumerate(sub) if self._is_content(c)), len(sub))
        sub.insert(first, lane_set)
        frame = ET.SubElement(lane_set, f"{_B}lane", {"id": self._free(f"L5Q-{act.task_id}"), "name": clean(act.name)})
        child = ET.SubElement(frame, f"{_B}childLaneSet", {"id": self._free(f"L5LC-{act.task_id}")})
        self.parent[lane_set], self.parent[frame], self.parent[child] = sub, lane_set, frame
        self.ids[lane_set.get("id")], self.ids[frame.get("id")], self.ids[child.get("id")] = lane_set, frame, child
        self._lane_shape(plane, frame, x, y, width, sum(h for _r, h in rows))
        top = y
        for role, h in rows:
            lane = self._new_lane(child, act, role)
            for i in refs.get(role, []):
                ET.SubElement(lane, f"{_B}flowNodeRef").text = i
            self._lane_shape(plane, lane, x + LANE_LABEL, top, width - LANE_LABEL, h)
            top += h

    @staticmethod
    def _is_content(c) -> bool:
        tag = local(c.tag)
        return (
            is_box(c)
            or tag.endswith(("Event", "Gateway"))
            or tag in ("sequenceFlow", "textAnnotation", "association", "group")
            or (tag.startswith("data") and not tag.endswith("Association"))
        )

    def _new_lane(self, child_set, act, role: str):
        n = 1
        while f"L5L-{act.task_id}-{n}" in self.ids:
            n += 1
        lane = ET.SubElement(child_set, f"{_B}lane", {"id": f"L5L-{act.task_id}-{n}", "name": role})
        self.ids[lane.get("id")] = lane
        self.parent[lane] = child_set
        return lane

    def _lane_shape(self, plane, lane, x: float, y: float, w: float, h: float) -> None:
        new = lane.get("id") not in self.shapes
        self._place(plane, lane, x, y, w, h)
        shape = self.shapes[lane.get("id")]
        shape.set("isHorizontal", "true")
        if new:  # lanes lie under everything else
            plane.remove(shape)
            at = next((i for i, d in enumerate(plane) if d.get("isHorizontal") != "true"), len(plane))
            plane.insert(at, shape)

    def _route(self, a, b) -> list:
        """An arrow from the right of a box to the left of the next, with a step where it changes lane."""
        ax, ay, aw, ah = self._bounds(a)
        bx, by, bw, bh = self._bounds(b)
        y0, y1 = ay + ah / 2, by + bh / 2
        if bx >= ax + aw + 10:
            if abs(y0 - y1) < 1:
                return [(ax + aw, y0), (bx, y0)]
            mid = bx - min(GAP, bx - ax - aw) / 2
            return [(ax + aw, y0), (mid, y0), (mid, y1), (bx, y1)]
        down = y1 > y0  # above / below, or back to an earlier step
        cx, tx = ax + aw / 2, bx + bw / 2
        if abs(y0 - y1) > (ah + bh) / 2 + 20:
            turn = (ay + ah + by) / 2 if down else (ay + by + bh) / 2
            start, stop = (cx, ay + ah if down else ay), (tx, by if down else by + bh)
            return [start, stop] if abs(cx - tx) < 1 else [start, (cx, turn), (tx, turn), stop]
        low = max(ay + ah, by + bh) + 25
        return [(cx, ay + ah), (cx, low), (tx, low), (tx, by + bh)]

    def _arrange(self, sub, plane, act, tasks: list) -> None:
        """Swimlanes of a diagram someone drew decisions in: the drawing stays, only boxes in the wrong lane move."""
        roles = self._roles(act, tasks)
        if not roles:
            return
        nodes = [n for n in self._nodes(sub) if self._bounds(n)]
        leaves = [n for n in self._leaves(sub) if self._bounds(n)]
        if not leaves:
            for lane_set in sub.findall(f"{_B}laneSet"):
                self._drop(sub, lane_set)
            points = [self._bounds(n) for n in nodes]
            points += [
                (float(p.get("x")), float(p.get("y")), 0, 0)
                for f in self._flows(sub)
                if f.get("id") in self.edges
                for p in self.edges[f.get("id")].findall(_WP)
            ]
            x0, y0 = min(p[0] for p in points) - SIDE - 2 * LANE_LABEL, min(p[1] for p in points) - 45
            x1, y1 = max(p[0] + p[2] for p in points) + SIDE, max(p[1] + p[3] for p in points) + 40
            names = [n.lower() for n in self._who(act, tasks)]
            most = max(roles, key=lambda r: names.count(r.lower()))
            height = max(LANE_MIN, y1 - y0, label_room(act.name), label_room(most))
            self._frame(sub, plane, act, [(most, height)], {most: [n.get("id") for n in nodes]}, x0, y0, x1 - x0)
            leaves = self._leaves(sub)
        by_role = {clean(n.get("name", "")).lower(): n for n in leaves}
        leaf_of = {(r.text or "").strip(): n for n in leaves for r in n.findall(f"{_B}flowNodeRef")}
        for n in nodes:  # boxes and events not listed in a lane yet belong to the one they stand in
            if n.get("id") not in leaf_of:
                b = self._bounds(n)
                lane = next((x for x in leaves if self._bounds(x)[1] <= b[1] + b[3] / 2 <= sum(self._bounds(x)[1::2])), leaves[-1])
                ET.SubElement(lane, f"{_B}flowNodeRef").text = n.get("id")
                leaf_of[n.get("id")] = lane
        left = set()
        for t, name in zip(tasks, self._who(act, tasks), strict=True):
            role = next(r for r in roles if r.lower() == name.lower())
            lane, now = by_role.get(role.lower()), leaf_of[t.element_id]
            box = self.ids[t.element_id]
            _x, y, _w, h = self._bounds(box)
            if lane is None:
                lane = by_role[role.lower()] = self._add_lane(plane, act, leaves, role, h)
                leaves.append(lane)
            if lane is not now:
                left.add(now.get("id"))
                for ref in [r for r in now.findall(f"{_B}flowNodeRef") if (r.text or "").strip() == t.element_id]:
                    now.remove(ref)
                ET.SubElement(lane, f"{_B}flowNodeRef").text = t.element_id
            _lx, ly, _lw, lh = self._bounds(lane)
            if lane is not now or y < ly or y + h > ly + lh:
                self._into(sub, plane, box, lane)
        for lane in [n for n in leaves if n.get("id") in left and n.find(f"{_B}flowNodeRef") is None and len(leaves) > 1]:
            _lx, ly, _lw, lh = self._bounds(lane)
            leaves.remove(lane)
            shape = self.shapes.pop(lane.get("id"))
            plane.remove(shape)
            self.ids.pop(lane.get("id"), None)
            self.parent[lane].remove(lane)
            self._shift(plane, ly + lh, -lh)
        right = max(b[0] + b[2] for b in (self._bounds(n) for n in nodes)) + SIDE
        for lane in [*self._frames(sub), *leaves]:
            x, y, w, h = self._bounds(lane)
            if x + w < right:
                self._lane_shape(plane, lane, x, y, right - x, h)

    def _add_lane(self, plane, act, leaves: list, role: str, box_h: float):
        """A swimlane for one more role under the others; the frame grows with it."""
        last = max(leaves, key=lambda n: self._bounds(n)[1])
        x, y, w, h = self._bounds(last)
        height = 10 * math.ceil(max(LANE_MIN, box_h + LANE_PAD, label_room(role)) / 10)
        self._shift(plane, y + h + 1, height)
        lane = self._new_lane(self.parent[last], act, role)
        self._lane_shape(plane, lane, x, y + h, w, height)
        up = self.parent.get(self.parent[last])
        while up is not None and local(up.tag) == "lane" and self._bounds(up):
            fx, fy, fw, fh = self._bounds(up)
            self._lane_shape(plane, up, fx, fy, fw, max(fh, y + h + height - fy))
            up = self.parent.get(self.parent[up])
        return lane

    def _into(self, sub, plane, box, lane) -> None:
        """Move a box straight up or down into a lane, below what already stands there, and draw its arrows again."""
        x, _y, w, h = self._bounds(box)
        _lx, ly, _lw, lh = self._bounds(lane)
        top = ly + (lh - h) / 2
        others = [self._bounds(n) for n in self._nodes(sub) if n is not box]
        for b in sorted((b for b in others if b), key=lambda b: b[1]):
            if ly <= b[1] < ly + lh and b[0] < x + w + 15 and x < b[0] + b[2] + 15 and b[1] < top + h + 20 and top < b[1] + b[3] + 20:
                top = b[1] + b[3] + 30
        more = top + h + 25 - (ly + lh)
        if more > 0:
            self._shift(plane, ly + lh, math.ceil(more))
        self._place(plane, box, x, top, w, h)
        for flow in [f for f in self._flows(sub) if box.get("id") in (f.get("sourceRef"), f.get("targetRef"))]:
            a, b, edge = self.ids.get(flow.get("sourceRef")), self.ids.get(flow.get("targetRef")), self.edges.get(flow.get("id"))
            if edge is None or a is None or b is None or not self._bounds(a) or not self._bounds(b):
                continue
            for old in [c for c in edge if c.tag == _WP or c.tag == f"{_DI}BPMNLabel"]:
                edge.remove(old)
            for px, py in self._route(a, b):
                ET.SubElement(edge, _WP, {"x": _n(px), "y": _n(py)})

    @staticmethod
    def _shift(plane, at: float, d: float) -> None:
        """Make (or take back) d px at y = at: what is below moves, lanes across it change height."""
        for el in plane:
            for b in el.iter(f"{_DC}Bounds"):
                y, h = float(b.get("y", 0)), float(b.get("height", 0))
                if y >= at - 0.5:
                    b.set("y", _n(y + d))
                elif y + h >= at - 0.5:
                    b.set("height", _n(h + d))
            for w in el.iter(_WP):
                if float(w.get("y", 0)) >= at - 0.5:
                    w.set("y", _n(float(w.get("y", 0)) + d))

    def _append(self, sub, plane, act, t) -> None:
        """A new task in a diagram with decisions: the last step before the end event."""
        box = self.ids[t.element_id]
        h = box_height(t.description)
        end = next((n for n in self._nodes(sub) if local(n.tag) == "endEvent" and n.get("id") in self.shapes), None)
        if end is None:
            right = max([LEFT, *(b[0] + b[2] for b in (self._bounds(n) for n in self._nodes(sub) if n is not box) if b)])
            self._place(plane, box, right + GAP, TOP, BOX_W, h)
            return
        ex, ey, ew, eh = self._bounds(end)
        cy = ey + eh / 2
        self._place(plane, box, ex, cy - h / 2, BOX_W, h)
        for flow in [f for f in self._flows(sub) if f.get("targetRef") == end.get("id")]:
            self._retarget(flow, end, box)
            edge = self.edges.get(flow.get("id"))
            points = edge.findall(_WP) if edge is not None else []
            if points and abs(float(points[-1].get("x")) - ex) > 1:  # it came from above or below
                above = float(points[-2].get("y")) < cy if len(points) > 1 else True
                points[-1].set("y", _n(cy - h / 2 if above else cy + h / 2))
        self._place(plane, end, ex + BOX_W + GAP, ey, ew, eh)
        self._flow(sub, plane, act, box, end, [(ex + BOX_W, cy), (ex + BOX_W + GAP, cy)])

    def _bridge(self, sub, box) -> None:
        """Before a box is taken out: what led to it leads to the step after it."""
        out = [f for f in self._flows(sub) if f.get("sourceRef") == box.get("id")]
        if not out:
            return
        target = self.ids[out[0].get("targetRef")]
        tail = self.edges.get(out[0].get("id"))
        for flow in [f for f in self._flows(sub) if f.get("targetRef") == box.get("id")]:
            if flow.get("sourceRef") == target.get("id"):
                continue
            self._retarget(flow, box, target)
            edge = self.edges.get(flow.get("id"))
            if edge is not None and tail is not None:
                last = max(i for i, c in enumerate(edge) if c.tag == _WP)
                for k, p in enumerate(tail.findall(_WP), start=1):
                    edge.insert(last + k, ET.Element(_WP, dict(p.attrib)))

    # ------------------------------------------------------------ small things
    def _free(self, wanted: str) -> str:
        i, n = wanted, 1
        while i in self.ids:
            n += 1
            i = f"{wanted}-{n}"
        self.ids[i] = None
        return i

    def _add(self, sub, tag: str, attrs: dict):
        el = ET.Element(tag, attrs)
        # BPMN schema: flow elements come before the artifacts (annotations, associations, groups)
        at = next((i for i, c in enumerate(sub) if local(c.tag) in ("textAnnotation", "association", "group")), len(sub))
        sub.insert(at, el)
        self.ids[attrs["id"]] = el
        self.parent[el] = sub
        return el

    def _drop(self, sub, el) -> None:
        el_id = el.get("id")
        for flow in [f for f in self._flows(sub) if el_id in (f.get("sourceRef"), f.get("targetRef")) and f is not el]:
            self._drop(sub, flow)
        if local(el.tag) == "sequenceFlow":
            for node in self._nodes(sub):
                for ref in [c for c in node if c.tag in (f"{_B}incoming", f"{_B}outgoing") and (c.text or "").strip() == el_id]:
                    node.remove(ref)
        for lane in sub.iter(f"{_B}lane"):
            for ref in [r for r in lane.findall(f"{_B}flowNodeRef") if (r.text or "").strip() == el_id]:
                lane.remove(ref)
        for inner in [el, *(n for n in el.iter() if n is not el)]:
            for table in (self.shapes, self.edges):
                di = table.pop(inner.get("id"), None) if inner.get("id") else None
                if di is not None:
                    self.parent[di].remove(di)
            self.ids.pop(inner.get("id"), None)
        if el in list(sub):
            sub.remove(el)

    def _flow(self, sub, plane, act, a, b, points: list) -> None:
        flow_id = self._free(f"L5F-{act.task_id}-1")
        self._add(sub, f"{_B}sequenceFlow", {"id": flow_id, "sourceRef": a.get("id"), "targetRef": b.get("id")})
        _ref(a, "outgoing", flow_id)
        _ref(b, "incoming", flow_id)
        edge = ET.SubElement(plane, f"{_DI}BPMNEdge", {"id": f"{flow_id}_di", "bpmnElement": flow_id})
        for px, py in points:
            ET.SubElement(edge, _WP, {"x": _n(px), "y": _n(py)})
        self.edges[flow_id] = edge
        self.parent[edge] = plane

    def _retarget(self, flow, old, new) -> None:
        flow.set("targetRef", new.get("id"))
        for ref in [c for c in old if c.tag == f"{_B}incoming" and (c.text or "").strip() == flow.get("id")]:
            old.remove(ref)
        _ref(new, "incoming", flow.get("id"))

    def _bounds(self, el):
        shape = self.shapes.get(el.get("id"))
        b = shape.find(f"{_DC}Bounds") if shape is not None else None
        return None if b is None else tuple(float(b.get(k, 0)) for k in ("x", "y", "width", "height"))

    def _place(self, plane, el, x: float, y: float, w: float, h: float) -> None:
        shape = self.shapes.get(el.get("id"))
        if shape is None:
            shape = ET.SubElement(plane, f"{_DI}BPMNShape", {"id": f"{el.get('id')}_di", "bpmnElement": el.get("id")})
            self.shapes[el.get("id")] = shape
            self.parent[shape] = plane
        b = shape.find(f"{_DC}Bounds")
        if b is None:
            b = ET.Element(f"{_DC}Bounds")
            shape.insert(0, b)
        label = shape.find(f"{_DI}BPMNLabel/{_DC}Bounds")
        if label is not None:
            for k, v in (("x", x), ("y", y)):
                label.set(k, _n(float(label.get(k, 0)) + v - float(b.get(k, v))))
        for k, v in (("x", x), ("y", y), ("width", w), ("height", h)):
            b.set(k, _n(v))

    def _fit(self, t) -> None:
        """Make a box taller when its (new) name needs it; arrows stay at its middle."""
        bounds = self._bounds(self.ids[t.element_id])
        if bounds is None:
            return
        x, y, w, h = bounds
        need = box_height(t.description)
        if w <= BOX_W and need > h + 1:
            b = self.shapes[t.element_id].find(f"{_DC}Bounds")
            b.set("y", _n(y - (need - h) / 2))
            b.set("height", _n(need))


def _ref(el, kind: str, flow_id: str) -> None:
    ref = ET.Element(f"{_B}{kind}")
    ref.text = flow_id
    before = ("documentation", "extensionElements", "incoming") + (("outgoing",) if kind == "outgoing" else ())
    at = 0
    for i, c in enumerate(el):
        if local(c.tag) in before:
            at = i + 1
    el.insert(at, ref)


def _n(v: float) -> str:
    return str(int(v)) if float(v).is_integer() else re.sub(r"0+$", "", f"{v:.2f}").rstrip(".")
