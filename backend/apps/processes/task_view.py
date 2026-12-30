"""
The Tasks (L5) view of a model: one continuous flow in which every activity is replaced by its own tasks.

The stored model shows the activities (L4), each opening its tasks in its own diagram. This module derives the other
way to look at it from the same XML, so there is one model to maintain. Nothing here is saved.

* The tasks of an activity stand where the activity stood, each in the swimlane of its performer; a role that only
  performs tasks gets its own swimlane. The drawing gets wider there, everything else stays as drawn.
* What led to the activity leads to its first task; what left it leaves its last task. Decisions drawn between the
  tasks come along. Boundary events, data and messages go to the first or the last task.
* An activity without tasks stays as it is, and so does one that waits after an event-based gateway (BPMN allows only
  an event or a receive task there). They are reported, so the screen can say so.
"""

from __future__ import annotations

import copy
import math
from dataclasses import dataclass, field
from xml.etree import ElementTree as ET  # noqa: S405 — only used to build elements of trees parsed by defusedxml

from . import bpmn_meta
from .bpmn import BPMN_NS, BPMNDI_NS, DC_NS, HUB_NS, SUB_PROCESS_TYPES, activity_type, l4_sub_processes
from .l5_diagram import DEFAULT_TYPE, DI_NS, EVENT, LANE_MIN, Drawer, _n, clean, is_box, label_room, lanes_of, local

_B = f"{{{BPMN_NS}}}"
_X = f"{{{HUB_NS}}}"
_DI = f"{{{BPMNDI_NS}}}"
_DC = f"{{{DC_NS}}}"
_WP = f"{{{DI_NS}}}waypoint"
GAP = 45
THROWN = ("messageEventDefinition", "signalEventDefinition", "escalationEventDefinition")


@dataclass
class Block:
    """What takes the place of one activity (or of one sub-process that groups activities)."""

    el: object
    box: tuple  # where the activity stands
    nodes: list = field(default_factory=list)
    lane: dict = field(default_factory=dict)  # node id → role; missing = the role of the activity
    chain: bool = True  # a plain sequence, laid out in one column per task
    spots: dict = field(default_factory=dict)  # not a chain: node id → bounds in its own diagram
    entry: object = None
    exit: object = None
    exit_name: str = ""
    width: float = 0


def task_view(xml: str) -> dict:
    """{"bpmn_xml": the model with its tasks in place of the activities, "kept": names of activities shown as such}."""
    root = bpmn_meta._root(xml)
    bpmn_meta._strip_lists(root)
    return _View(root).build()


class _View:
    def __init__(self, root):
        self.root = root
        self.d = Drawer(root)
        self.plane = next((p for i, p in self.d.planes.items() if self._tag(i) not in SUB_PROCESS_TYPES), None)

    def _tag(self, el_id: str) -> str:
        el = self.d.ids.get(el_id)
        return local(el.tag) if el is not None else ""

    def build(self) -> dict:
        kept: list[str] = []
        if self.plane is not None:
            # sub-processes that group activities (collapsed, with a diagram of their own) are opened first
            for _ in range(5):
                l4 = l4_sub_processes(self.root)
                groups = [
                    self._group_block(self.d.ids[i])
                    for i in list(self.d.planes)
                    if self._tag(i) in SUB_PROCESS_TYPES and i not in l4 and self._here(i) and self.d._nodes(self.d.ids[i])
                ]
                if not groups:
                    break
                self._open(groups)
            l4 = l4_sub_processes(self.root)
            inside = {n for sub in l4.values() for n in sub.iter() if n is not sub}
            blocks = []
            for el in list(self.root.iter()):
                if not is_box(el) or el in inside or not self._here(el.get("id")):
                    continue
                if local(el.tag) in SUB_PROCESS_TYPES and el.get("id") not in l4:
                    continue  # an expanded group: it stays around its activities
                block = None if el.get("id") in self.d.after_event_gateway else self._activity_block(el)
                if block is None:
                    kept.append(clean(el.get("name", "")) or el.get("id"))
                else:
                    blocks.append(block)
            self._open(blocks)
            self._unblock()
        return {"bpmn_xml": bpmn_meta._text(self.root), "kept": kept}

    def _here(self, el_id: str | None) -> bool:
        shape = self.d.shapes.get(el_id)
        return shape is not None and self.d.parent.get(shape) is self.plane and shape.find(f"{_DC}Bounds") is not None

    # ------------------------------------------------------------ what replaces an activity
    def _activity_block(self, el) -> Block | None:
        act_id = el.get("id")
        block = Block(el, self.d._bounds(el))
        own = self.d._nodes(el) if local(el.tag) in SUB_PROCESS_TYPES else []
        steps = [n for n in own if is_box(n)]
        if steps:
            simple = self.d._simple(el)
            block.lane = lanes_of(el)
            ordered = [b for b in _ordered(el, self.d) if is_box(b)]
            for i, box in enumerate(ordered, start=1):
                self._label(box, act_id, i)
            if simple:
                block.nodes = ordered
                block.entry, block.exit = ordered[0], ordered[-1]
            else:
                self._own_drawing(block)
                for n in block.nodes:
                    if not is_box(n):  # a decision between the tasks belongs to the activity as well
                        ET.SubElement(bpmn_meta._extension(n), f"{_X}part").set("activity", act_id)
            return block
        listed = el.findall(f"{_B}extensionElements/{_X}task")
        listed = [t for t in listed if clean(t.text)]
        if not listed:
            return None
        default = DEFAULT_TYPE.get(activity_type(el), "userTask")
        for i, t in enumerate(listed, start=1):
            box = ET.Element(f"{_B}{activity_type(el) if len(listed) == 1 and activity_type(el) != 'callActivity' else default}")
            if local(box.tag) in SUB_PROCESS_TYPES:
                box.tag = f"{_B}{default}"
            box.set("id", self.d._free(f"L5T-{act_id}-{i}"))
            box.set("name", clean(t.text))
            self.d.ids[box.get("id")] = box
            meta = copy.deepcopy(t)
            meta.text = None
            ET.SubElement(box, f"{_B}extensionElements").append(meta)
            self._label(box, act_id, i)
            block.nodes.append(box)
            if clean(t.get("performer", "")):
                block.lane[box.get("id")] = clean(t.get("performer"))
        block.entry, block.exit = block.nodes[0], block.nodes[-1]
        return block

    def _label(self, box, act_id: str, order: int) -> None:
        """Which task of which activity a box is, for the details panel."""
        meta = box.find(f"{_B}extensionElements/{_X}task")
        if meta is None:
            meta = ET.SubElement(bpmn_meta._extension(box), f"{_X}task")
        meta.set("activity", act_id)
        meta.set("activityName", clean(self.d.ids[act_id].get("name", "")))
        meta.set("order", str(order))

    def _group_block(self, el) -> Block:
        block = Block(el, self.d._bounds(el), lane=lanes_of(el))
        self._own_drawing(block)
        return block

    def _own_drawing(self, block: Block) -> None:
        """A drawing with decisions (or a group of activities) comes along as it is, without its start and end."""
        sub, block.chain = block.el, False
        nodes, flows = self.d._nodes(sub), self.d._flows(sub)
        for n in nodes:
            if local(n.tag) == "endEvent" and any(local(c.tag) in THROWN for c in n):
                n.tag = f"{_B}intermediateThrowEvent"  # it still sends its message, then the process goes on
        starts = {n.get("id") for n in nodes if local(n.tag) == "startEvent"}
        ends = {n.get("id") for n in nodes if local(n.tag) == "endEvent"}
        block.nodes = [n for n in nodes if n.get("id") not in starts | ends]
        block.spots = {n.get("id"): self.d._bounds(n) or (0, 0, 100, 80) for n in block.nodes}
        inner = [f for f in flows if f.get("sourceRef") not in starts and f.get("targetRef") not in ends]
        begins = [f for f in flows if f.get("sourceRef") in starts and f.get("targetRef") not in ends]
        finals = [f for f in flows if f.get("targetRef") in ends and f.get("sourceRef") not in starts]
        main = [n for n in block.nodes if n.get("attachedToRef") is None]
        targets = {f.get("targetRef") for f in begins}
        targets |= {n.get("id") for n in main} - {f.get("targetRef") for f in inner} if not targets else set()
        sources = {f.get("sourceRef") for f in finals}
        loose = [n for n in main if n.get("id") not in {f.get("sourceRef") for f in inner} | sources]
        entries = [n for n in block.nodes if n.get("id") in targets] or main[:1]
        x0 = min(b[0] for b in block.spots.values())
        x1 = max(b[0] + b[2] for b in block.spots.values())
        for f in begins:
            self.d._drop(sub, f)
        # one way in, one way out: several are joined by a gateway
        if len(entries) == 1:
            block.entry = entries[0]
        else:
            block.entry = self._gateway(block, "parallelGateway", "in", x0 - 50 - GAP, entries[0])
            for n in entries:
                self._link(sub, block.entry, n)
        if len(finals) + len(loose) == 1:
            block.exit = self.d.ids[finals[0].get("sourceRef")] if finals else loose[0]
            for f in finals:
                block.exit_name = f.get("name", "")
                self.d._drop(sub, f)
        else:
            kinds = {local(n.tag) for n in nodes}
            kind = "parallelGateway" if "parallelGateway" in kinds and "exclusiveGateway" not in kinds else "exclusiveGateway"
            block.exit = self._gateway(block, kind, "out", x1 + GAP, entries[0])
            for f in finals:
                old = self.d.ids[f.get("targetRef")]
                self.d._retarget(f, old, block.exit)
            for n in loose:
                self._link(sub, n, block.exit)

    def _gateway(self, block: Block, kind: str, side: str, x: float, beside) -> object:
        gate = self.d._add(block.el, f"{_B}{kind}", {"id": self.d._free(f"L5G-{block.el.get('id')}-{side}")})
        _bx, by, _bw, bh = block.spots[beside.get("id")]
        block.spots[gate.get("id")] = (x, by + bh / 2 - 25, 50, 50)
        block.nodes.append(gate)
        role = block.lane.get(beside.get("id"))
        if role:
            block.lane[gate.get("id")] = role
        return gate

    def _link(self, container, a, b, name: str = "") -> None:
        """A sequence flow without a drawing yet."""
        flow_id = self.d._free("L5V-1") if "L5V-1" not in self.d.ids else self.d._free(f"L5V-{len(self.d.ids)}")
        flow = self.d._add(container, f"{_B}sequenceFlow", {"id": flow_id, "sourceRef": a.get("id"), "targetRef": b.get("id")})
        if name:
            flow.set("name", name)
        from .l5_diagram import _ref

        _ref(a, "outgoing", flow_id)
        _ref(b, "incoming", flow_id)

    # ------------------------------------------------------------ putting the blocks in place
    def _open(self, blocks: list[Block]) -> None:
        """Right to left, one column of the drawing at a time: what stands left of it does not move."""
        blocks.sort(key=lambda b: -(b.box[0] + b.box[2] / 2))
        while blocks:
            first = blocks[0]
            column = [b for b in blocks if b.box[0] + b.box[2] > first.box[0] + 5]
            blocks = [b for b in blocks if b not in column]
            self._open_column(column)

    def _open_column(self, column: list[Block]) -> None:
        # the k-th task of each activity of the column has the same place and width
        widths: list[float] = []
        for b in (b for b in column if b.chain):
            for k, n in enumerate(b.nodes):
                w = _box_size(n.get("name", ""))[0]
                if k < len(widths):
                    widths[k] = max(widths[k], w)
                else:
                    widths.append(w)
        for b in column:
            if b.chain:
                b.width = sum(widths[: len(b.nodes)]) + GAP * (len(b.nodes) - 1)
            else:
                b.width = max(s[0] + s[2] for s in b.spots.values()) - min(s[0] for s in b.spots.values())
        ends = {b.el.get("id"): self._touching(b) for b in column}
        at = max(b.box[0] + b.box[2] / 2 for b in column) + 1
        self._widen(at, max(0, math.ceil(max(b.box[0] + b.width - (b.box[0] + b.box[2]) for b in column))))
        for b in column:
            self._replace(b, widths, ends[b.el.get("id")])

    def _widen(self, at: float, d: float) -> None:
        for el in self.plane:
            shape = el.find(f"{_DC}Bounds")
            if shape is not None:
                x, w = float(shape.get("x", 0)), float(shape.get("width", 0))
                around = el.get("isHorizontal") == "true" or el.get("isExpanded") == "true" or self._tag(el.get("bpmnElement")) == "group"
                if around and x <= at < x + w:
                    shape.set("width", _n(w + d))
                elif x + w / 2 > at:
                    shape.set("x", _n(x + d))
            for p in el.findall(_WP):
                if float(p.get("x", 0)) > at:
                    p.set("x", _n(float(p.get("x")) + d))
            label = el.find(f"{_DI}BPMNLabel/{_DC}Bounds")
            if label is not None and float(label.get("x", 0)) + float(label.get("width", 0)) / 2 > at:
                label.set("x", _n(float(label.get("x")) + d))

    def _touching(self, block: Block) -> list[tuple]:
        """[(edge, first or last point, side, fraction along that side, goes in)] of the lines at the activity."""
        el_id, found = block.el.get("id"), []
        links = {c.get("id") for c in block.el if local(c.tag).startswith("data") and local(c.tag).endswith("Association")}
        for ref, edge in self.d.edges.items():
            if self.d.parent.get(edge) is not self.plane or ref not in self.d.ids or self.d.ids[ref] is None:
                continue
            line = self.d.ids[ref]
            points = edge.findall(_WP)
            if len(points) < 2:
                continue
            if ref in links:
                goes_in = local(line.tag) == "dataInputAssociation"
                found.append((edge, -1 if goes_in else 0, *_side(points[-1 if goes_in else 0], block.box), goes_in))
                continue
            if line.get("sourceRef") == el_id:
                found.append((edge, 0, *_side(points[0], block.box), local(line.tag) == "association"))
            if line.get("targetRef") == el_id:
                found.append((edge, -1, *_side(points[-1], block.box), True))
        return found

    def _replace(self, b: Block, widths: list[float], touching: list[tuple]) -> None:
        d, el = self.d, b.el
        el_id, container = el.get("id"), d.parent[el]
        inner = d._flows(el) if not b.chain else []
        if b.chain:  # the arrows between the tasks are drawn again
            for flow in d._flows(el):
                d._drop(el, flow)
            for n in b.nodes:
                for ref in [c for c in n if c.tag in (f"{_B}incoming", f"{_B}outgoing")]:
                    n.remove(ref)
        # the elements move from the activity to the process around it
        old_edges = {f.get("id"): d.edges.get(f.get("id")) for f in inner}
        for n in [*b.nodes, *inner]:
            if n in list(el):
                el.remove(n)
            at = next((i for i, c in enumerate(container) if local(c.tag) in ("textAnnotation", "association", "group")), len(container))
            container.insert(at, n)
            d.parent[n] = container
            di = d.shapes.pop(n.get("id"), None)
            if di is not None:
                d.parent[di].remove(di)
        self._lanes(b, el_id)
        spots = self._chain_spots(b, widths) if b.chain else self._drawing_spots(b, inner, old_edges)
        for n in b.nodes:
            d._place(self.plane, n, *spots[n.get("id")])
            if local(n.tag).endswith("Gateway"):
                d.shapes[n.get("id")].set("isMarkerVisible", "true")
            if local(n.tag) in SUB_PROCESS_TYPES:
                d.shapes[n.get("id")].set("isExpanded", "false")
        if b.chain:
            for one, two in zip(b.nodes, b.nodes[1:], strict=False):
                flow = d._free(f"L5V-{el_id}-1")
                d.ids.pop(flow)
                self._draw_flow(container, one, two, flow)
        else:
            for f in inner:
                if f.get("id") not in d.edges:
                    self._draw_edge(f)
        self._hand_over(b, el_id, container, touching)

    def _draw_flow(self, container, a, b, flow_id: str) -> None:
        from .l5_diagram import _ref

        flow = self.d._add(container, f"{_B}sequenceFlow", {"id": flow_id, "sourceRef": a.get("id"), "targetRef": b.get("id")})
        _ref(a, "outgoing", flow_id)
        _ref(b, "incoming", flow_id)
        self._draw_edge(flow)

    def _draw_edge(self, flow) -> None:
        a, b = self.d.ids[flow.get("sourceRef")], self.d.ids[flow.get("targetRef")]
        edge = ET.SubElement(self.plane, f"{_DI}BPMNEdge", {"id": f"{flow.get('id')}_di", "bpmnElement": flow.get("id")})
        for x, y in self._way(a, b):
            ET.SubElement(edge, _WP, {"x": _n(x), "y": _n(y)})
        self.d.edges[flow.get("id")] = edge
        self.d.parent[edge] = self.plane

    def _others(self) -> list:
        """The bounds of the boxes, events and gateways that no line should run through, its own ends included."""
        return [
            self.d._bounds(n)
            for i, n in self.d.ids.items()
            if n is not None and self._here(i) and (is_box(n) or local(n.tag).endswith(("Event", "Gateway")))
        ]

    @staticmethod
    def _hits(points: list, others: list) -> int:
        return sum(
            min(p[0], q[0]) < x + w - 1 and max(p[0], q[0]) > x + 1 and min(p[1], q[1]) < y + h - 1 and max(p[1], q[1]) > y + 1
            for p, q in zip(points, points[1:], strict=False)
            for x, y, w, h in others
        )

    def _way(self, a, b) -> list:
        """The usual arrow; when boxes stand in its way, one that turns elsewhere, or runs under or over them."""
        ways = [self.d._route(a, b)]
        ax, ay, aw, ah = self.d._bounds(a)
        bx, by, bw, bh = self.d._bounds(b)
        x0, x1 = ax + aw / 2, bx + bw / 2
        others = self._others()
        if bx >= ax + aw + 10:  # turn just after the first box
            turn = ax + aw + min(GAP, bx - ax - aw) / 2
            ways.append([(ax + aw, ay + ah / 2), (turn, ay + ah / 2), (turn, by + bh / 2), (bx, by + bh / 2)])
        if ay > by + bh + 60:  # from a lower lane: along the strip between the two
            ways.append([(x0, ay), (x0, by + bh + 30), (x1, by + bh + 30), (x1, by + bh)])
        elif by > ay + ah + 60:
            ways.append([(x0, ay + ah), (x0, by - 30), (x1, by - 30), (x1, by)])
        between = [o for o in others if o[0] < max(x0, x1) and o[0] + o[2] > min(x0, x1)]
        near = [o for o in between if o[1] < max(ay + ah, by + bh) + 10 and o[1] + o[3] > min(ay, by) - 10]
        low = max([ay + ah, by + bh, *(o[1] + o[3] for o in near)]) + 14
        high = min([ay, by, *(o[1] for o in near)]) - 14
        ways.append([(x0, ay + ah), (x0, low), (x1, low), (x1, by + bh)])
        ways.append([(x0, ay), (x0, high), (x1, high), (x1, by)])
        return min(ways, key=lambda points: self._hits(points, others))

    def _unblock(self) -> None:
        """Lines of the model that run through a task now that the boxes are wider get another way."""
        for ref, edge in list(self.d.edges.items()):
            flow = self.d.ids.get(ref)
            if flow is None or local(flow.tag) != "sequenceFlow" or self.d.parent.get(edge) is not self.plane:
                continue
            a, b = (self.d.ids.get(flow.get(k)) for k in ("sourceRef", "targetRef"))
            if a is None or b is None or self.d._bounds(a) is None or self.d._bounds(b) is None:
                continue
            others, old = self._others(), edge.findall(_WP)
            hits = self._hits([(float(p.get("x", 0)), float(p.get("y", 0))) for p in old], others)
            if not hits:
                continue
            way = self._way(a, b)
            if self._hits(way, others) < hits:
                for p in old:
                    edge.remove(p)
                for k, (x, y) in enumerate(way):
                    edge.insert(k, ET.Element(_WP, {"x": _n(x), "y": _n(y)}))

    # ------------------------------------------------------------ swimlanes
    def _main_lanes(self) -> dict:
        """{role: lane element} of the process, for lanes that are drawn."""
        inside = {n for s in self.root.iter(f"{_B}subProcess") for n in s.iter(f"{_B}lane")}
        found: dict = {}
        for lane in self.root.iter(f"{_B}lane"):
            if lane not in inside and lane.find(f"{_B}childLaneSet/{_B}lane") is None and self._here(lane.get("id")):
                found.setdefault(clean(lane.get("name", "")).lower(), lane)
        return found

    def _lanes(self, b: Block, el_id: str) -> None:
        """Note each node in the lane of its performer; b.lane becomes {node id: lane element or None}."""
        lanes = self._main_lanes()
        home = None
        for lane in list(self.root.iter(f"{_B}lane")):
            for ref in [r for r in lane.findall(f"{_B}flowNodeRef") if (r.text or "").strip() == el_id]:
                home = lane if any(lane is n for n in lanes.values()) else home
                lane.remove(ref)
        if home is None and lanes:  # no reference: the lane it stands in
            cy = b.box[1] + b.box[3] / 2
            home = next((n for n in lanes.values() if self.d._bounds(n)[1] <= cy <= sum(self.d._bounds(n)[1::2])), None)
        placed = {}
        for n in b.nodes:
            role = b.lane.get(n.get("id"), "")
            lane = home
            if role and lanes and home is not None:
                lane = lanes.get(role.lower())  # (an element without children is false: compare with None)
                if lane is None:
                    lane = self._new_lane(role, lanes)
            placed[n.get("id")] = lane
            if lane is not None:
                ET.SubElement(lane, f"{_B}flowNodeRef").text = n.get("id")
        b.lane = placed

    def _new_lane(self, role: str, lanes: dict):
        """A swimlane for a role that performs tasks only, under the lanes of the process."""
        d = self.d
        last = max(lanes.values(), key=lambda n: d._bounds(n)[1])
        x, y, w, h = d._bounds(last)
        height = 10 * math.ceil(max(LANE_MIN, label_room(role)) / 10)
        n = 1
        while f"L5R-{n}" in d.ids:
            n += 1
        d._shift(self.plane, y + h + 1, height)
        lane_set = d.parent[last]
        lane = ET.SubElement(lane_set, f"{_B}lane", {"id": f"L5R-{n}", "name": role})
        d.ids[lane.get("id")], d.parent[lane] = lane, lane_set
        d._lane_shape(self.plane, lane, x, y + h, w, height)
        d.parent[d.shapes[lane.get("id")]] = self.plane
        for el in self.plane:  # the pool (and a lane around the lanes) reaches to the new bottom
            if el.get("isHorizontal") == "true" and el is not d.shapes[lane.get("id")] and el is not d.shapes[last.get("id")]:
                b = el.find(f"{_DC}Bounds")
                px, py, pw, ph = (float(b.get(k, 0)) for k in ("x", "y", "width", "height"))
                if px < x and py <= y and abs(py + ph - (y + h)) < 2 and px + pw >= x + w - 2:
                    b.set("height", _n(ph + height))
        lanes[role.lower()] = lane
        return lane

    # ------------------------------------------------------------ places
    def _chain_spots(self, b: Block, widths: list[float]) -> dict:
        x, _y, _w, h = b.box
        cy, spots, by_lane = _y + h / 2, {}, {}
        for k, n in enumerate(b.nodes):
            size = _box_size(n.get("name", ""), widths[k])
            spots[n.get("id")] = (x, 0, widths[k], size[1])
            by_lane.setdefault(b.lane[n.get("id")], []).append(n.get("id"))
            x += widths[k] + GAP
        home = self._home(b, cy)
        for lane, ids in by_lane.items():
            row = cy
            if lane is not home and lane is not None:
                left, right = spots[ids[0]][0], spots[ids[-1]][0] + spots[ids[-1]][2]
                height = max(spots[i][3] for i in ids)
                row = self._row(lane, left, right, height, b.el.get("id"))
            for i in ids:
                sx, _sy, sw, sh = spots[i]
                spots[i] = (sx, row - sh / 2, sw, sh)
        # a lane that grew moved what stands under it: the activity itself was moved along
        moved = self.d._bounds(b.el)[1] - _y
        if moved:
            spots = {i: (s[0], s[1] + moved if b.lane[i] is home or b.lane[i] is None else s[1], s[2], s[3]) for i, s in spots.items()}
        return spots

    def _home(self, b: Block, cy: float):
        for lane in {id(v): v for v in b.lane.values() if v is not None}.values():
            _x, y, _w, h = self.d._bounds(lane)
            if y <= cy <= y + h:
                return lane
        return None

    def _drawing_spots(self, b: Block, inner: list, old_edges: dict) -> dict:
        """The drawing of the activity, moved to where the activity stood; its lanes go to the lanes of the process."""
        x0 = min(s[0] for s in b.spots.values())
        dx = b.box[0] - x0
        lanes = {id(v): v for v in b.lane.values()}
        spots: dict = {}
        shift: dict = {}
        cy = b.box[1] + b.box[3] / 2
        home = self._home(b, cy)
        for lane in sorted(lanes.values(), key=lambda n: n is not home):
            ids = [i for i, v in b.lane.items() if v is lane]
            top = min(b.spots[i][1] for i in ids)
            bottom = max(b.spots[i][1] + b.spots[i][3] for i in ids)
            left = min(b.spots[i][0] for i in ids) + dx
            right = max(b.spots[i][0] + b.spots[i][2] for i in ids) + dx
            for f in inner:  # its lines need room too
                edge = old_edges.get(f.get("id"))
                if edge is not None and f.get("sourceRef") in ids and f.get("targetRef") in ids:
                    ys = [float(p.get("y", 0)) for p in edge.findall(_WP)]
                    top, bottom = min([top, *ys]), max([bottom, *ys])
            entry = b.spots[b.entry.get("id")]
            wish = None
            if lane is home or lane is None:
                wish = cy - (entry[1] + entry[3] / 2) + (top + bottom) / 2  # the way in stays level with the flow
            if lane is None:
                row = wish
            else:
                row = self._row(lane, left, right, bottom - top, b.el.get("id"), wish)
            shift[id(lane)] = row - (top + bottom) / 2
            for i in ids:
                sx, sy, sw, sh = b.spots[i]
                spots[i] = (sx + dx, sy + shift[id(lane)], sw, sh)
        for f in inner:
            edge = old_edges.get(f.get("id"))
            if edge is None:
                continue
            self.d.parent[edge].remove(edge)
            one, two = b.lane.get(f.get("sourceRef")), b.lane.get(f.get("targetRef"))
            whole = one is two and f.get("targetRef") in b.spots and len(edge.findall(_WP)) > 1
            if not whole or str(self._tag(f.get("targetRef"))).endswith("Gateway") and str(f.get("targetRef")).startswith("L5G-"):
                self.d.edges.pop(f.get("id"))
                continue
            dy = shift[id(one)]
            for p in [*edge.findall(_WP), *edge.findall(f"{_DI}BPMNLabel/{_DC}Bounds")]:
                p.set("x", _n(float(p.get("x", 0)) + dx))
                p.set("y", _n(float(p.get("y", 0)) + dy))
            self.plane.append(edge)
            self.d.parent[edge] = self.plane
        return spots

    def _row(self, lane, x0: float, x1: float, height: float, skip: str, wish: float | None = None) -> float:
        """The middle of a free strip of a lane between x0 and x1; the lane grows when there is none."""
        _x, y, _w, h = self.d._bounds(lane)
        rows = []
        for ref in lane.findall(f"{_B}flowNodeRef"):
            el = self.d.ids.get((ref.text or "").strip())
            spot = self.d._bounds(el) if el is not None else None
            if spot is not None and is_box(el):
                rows.append(spot[1] + spot[3] / 2)
        usual = sorted(set(rows), key=lambda r: (-rows.count(r), r))
        tries = [*([wish] if wish is not None else []), *usual, y + h / 2]
        tries += [y + 15 + height / 2 + k * 10 for k in range(int(max(0, h - height - 30) // 10) + 1)]
        busy = self._busy(x0 - 12, x1 + 12, y, y + h, skip)
        for cy in tries:
            top, bottom = cy - height / 2, cy + height / 2
            if top < y + 8 or bottom > y + h - 8:
                continue
            if not any(b0 < bottom + 10 and b1 > top - 10 for b0, b1 in busy):
                return cy
        low = max([y + 10, *(b1 for _b0, b1 in busy if b1 <= y + h)])
        cy = low + 20 + height / 2
        need = math.ceil(cy + height / 2 + 20 - (y + h))
        if need > 0:
            self.d._shift(self.plane, y + h, need)
        return cy

    def _busy(self, x0: float, x1: float, y0: float, y1: float, skip: str) -> list[tuple[float, float]]:
        """Vertical spans taken between x0 and x1 inside a lane (the activity being replaced does not count)."""
        spans = []
        for el in self.plane:
            ref = el.get("bpmnElement", "")
            line = self.d.ids.get(ref)
            if ref == skip or el.get("isHorizontal") == "true" or el.get("isExpanded") == "true":
                continue
            if line is not None and skip in (line.get("sourceRef"), line.get("targetRef")):
                continue
            boxes = []
            for b in [el.find(f"{_DC}Bounds"), el.find(f"{_DI}BPMNLabel/{_DC}Bounds")]:
                if b is not None:
                    boxes.append(tuple(float(b.get(k, 0)) for k in ("x", "y", "width", "height")))
            points = [(float(p.get("x", 0)), float(p.get("y", 0))) for p in el.findall(_WP)]
            for p, q in zip(points, points[1:], strict=False):
                if abs(p[0] - q[0]) < 1 and min(p[1], q[1]) <= y0 and max(p[1], q[1]) >= y1:
                    continue  # it runs through the whole lane: no row avoids it
                boxes.append((min(p[0], q[0]), min(p[1], q[1]), abs(p[0] - q[0]), abs(p[1] - q[1])))
            for bx, by, bw, bh in boxes:
                if bx <= x1 and bx + bw >= x0 and by <= y1 and by + bh >= y0:
                    spans.append((by, by + bh))
        return spans

    # ------------------------------------------------------------ connections
    def _hand_over(self, b: Block, el_id: str, container, touching: list[tuple]) -> None:
        """Everything that was tied to the activity goes to its first or its last step."""
        d, el = self.d, b.el
        shape_now = d._bounds(el)
        for line in self.root.iter():
            tag = local(line.tag)
            if tag not in ("sequenceFlow", "messageFlow", "association"):
                continue
            if line.get("sourceRef") == el_id:
                node = b.entry if tag == "association" else b.exit
                line.set("sourceRef", node.get("id"))
                if tag == "sequenceFlow":
                    self._ref(node, "outgoing", line.get("id"))
                    if b.exit_name and not line.get("name"):
                        line.set("name", b.exit_name)
            if line.get("targetRef") == el_id:
                line.set("targetRef", b.entry.get("id"))
                if tag == "sequenceFlow":
                    self._ref(b.entry, "incoming", line.get("id"))
        for child in list(el):
            tag = local(child.tag)
            if tag in ("ioSpecification", "property", "dataInputAssociation", "dataOutputAssociation"):
                el.remove(child)
                node = b.exit if tag == "dataOutputAssociation" else b.entry
                if is_box(node):
                    node.append(child)
            elif tag.endswith("LoopCharacteristics"):  # the marker shows on each task
                for n in [n for n in b.nodes if is_box(n)]:
                    if not any(local(c.tag).endswith("LoopCharacteristics") for c in n):
                        again = copy.deepcopy(child)
                        if again.get("id"):
                            again.set("id", d._free(f"{child.get('id')}-{n.get('id')}"))
                        n.append(again)
        for edge, end, side, part, goes_in in touching:
            self._attach(edge, end, side, part, d._bounds(b.entry if goes_in else b.exit), self._to_pool(edge, end))
        # boundary events watch the last task
        for ev in [n for n in container if n.get("attachedToRef") == el_id]:
            at = d._bounds(ev)
            host = d._bounds(b.exit)
            ev.set("attachedToRef", b.exit.get("id"))
            if at is None or host is None:
                continue
            part = min(0.85, max(0.15, (at[0] + at[2] / 2 - b.box[0]) / b.box[2])) if at[0] <= b.box[0] + b.box[2] else 0.8
            lines = [
                (e, 0, *_side(e.findall(_WP)[0], at))
                for r, e in d.edges.items()
                if d.ids.get(r) is not None and d.ids[r].get("sourceRef") == ev.get("id") and len(e.findall(_WP)) > 1
            ]
            above = at[1] + at[3] / 2 < shape_now[1] + shape_now[3] / 2
            y = host[1] if above else host[1] + host[3]
            d._place(self.plane, ev, host[0] + host[2] * part - EVENT / 2, y - EVENT / 2, at[2], at[3])
            for e, end, side, frac in lines:
                self._attach(e, end, side, frac, d._bounds(ev))
        shape = d.shapes.pop(el_id)
        self.plane.remove(shape)
        inner_plane = d.planes.pop(el_id, None)
        if inner_plane is not None and d.parent[inner_plane] in list(self.root):
            self.root.remove(d.parent[inner_plane])
        container.remove(el)
        for n in el.iter():
            if n.get("id") and d.ids.get(n.get("id")) is n:
                d.ids.pop(n.get("id"))

    @staticmethod
    def _ref(node, kind: str, flow_id: str) -> None:
        from .l5_diagram import _ref

        _ref(node, kind, flow_id)

    def _to_pool(self, edge, end: int) -> bool:
        """Whether the far end is a pool: a message may meet it anywhere, so its line stays straight."""
        line = self.d.ids.get(edge.get("bpmnElement"))
        if line is None or local(line.tag) != "messageFlow":
            return False
        shape = self.d.shapes.get(line.get("targetRef" if end == 0 else "sourceRef"))
        return shape is not None and shape.get("isHorizontal") == "true"

    @staticmethod
    def _attach(edge, end: int, side: str, part: float, box, pool: bool = False) -> None:
        """Move one end of a line to the same side of another box, keeping its lines straight."""
        if box is None:
            return
        points = [[float(p.get("x", 0)), float(p.get("y", 0))] for p in edge.findall(_WP)]
        if end == -1:
            points.reverse()
        x, y, w, h = box
        new = {
            "left": [x, y + h * part],
            "right": [x + w, y + h * part],
            "top": [x + w * part, y],
            "bottom": [x + w * part, y + h],
        }[side]
        axis = 1 if side in ("left", "right") else 0  # what a straight line out of this side keeps
        old, last = points[0][axis], len(points) - 1
        run = 0
        while run < last and abs(points[run + 1][axis] - old) < 1:
            run += 1
        if run == last and abs(new[axis] - old) >= 1:  # straight to the other end: a step on the way
            other = points[last]
            if pool and axis == 0:
                other = [new[0], other[1]]
            if axis == 1:
                turn = new[0] + (GAP / 2 if side == "right" else -GAP / 2)
                points = [new, [turn, new[1]], [turn, other[1]], other]
            elif other[0] == new[0]:
                points = [new, other]
            else:
                turn = (new[1] + other[1]) / 2
                points = [new, [new[0], turn], [other[0], turn], other]
        else:
            for p in points[1 : run + 1]:
                if p is not points[last]:
                    p[axis] = new[axis]
            points[0] = new
        if end == -1:
            points.reverse()
        for p in edge.findall(_WP):
            edge.remove(p)
        for k, (px, py) in enumerate(points):
            edge.insert(k, ET.Element(_WP, {"x": _n(px), "y": _n(py)}))


def _ordered(sub, drawer: Drawer) -> list:
    from .bpmn import flow_order

    return flow_order(sub, drawer.pos)


def _side(point, box) -> tuple[str, float]:
    """The side of a box a line ends at, and how far along it."""
    px, py = float(point.get("x", 0)), float(point.get("y", 0))
    x, y, w, h = box
    near = {"left": abs(px - x), "right": abs(px - x - w), "top": abs(py - y), "bottom": abs(py - y - h)}
    side = min(near, key=near.get)
    part = (py - y) / h if side in ("left", "right") else (px - x) / w
    return side, min(0.9, max(0.1, part))


def _box_size(text: str, width: float = 0) -> tuple[float, float]:
    """Width and height of a task box that shows its whole name; wider before it gets tall."""
    for w in [width] if width else (170, 200, 230, 270, 320):
        chars, lines, cur = max(10, int((w - 14) / 6.2)), 1, 0
        for word in clean(text).split():
            if cur and cur + 1 + len(word) > chars:
                lines, cur = lines + 1, len(word)
            else:
                cur += len(word) + (1 if cur else 0)
        h = max(80, 2 * math.ceil((lines * 14.4 + 40) / 2))
        if h <= 100:
            break
    return w, h
