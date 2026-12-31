"""
A diagram for BPMN files that have none.

BPMN keeps the process and its drawing apart, and some tools write only the process. Such a file cannot be shown, so its
steps are laid out here: left to right in the order of the flow, each in its swimlane, one pool under the other, and the
content of every sub-process on a page of its own (as collapsed sub-processes are kept).
"""

from __future__ import annotations

from xml.etree import ElementTree as ET  # noqa: S405 — only used to build elements; the parsing is defusedxml's

from .bpmn import BPMN_NS, BPMNDI_NS, DC_NS, SUB_PROCESS_TYPES, _is_flow_node, flow_order

DI_NS = "http://www.omg.org/spec/DD/20100524/DI"
B, BDI, DC, DI = (f"{{{ns}}}" for ns in (BPMN_NS, BPMNDI_NS, DC_NS, DI_NS))
TASK, EVENT, GATE = (100, 80), (36, 36), (50, 50)
COL, ROW, PAD, LABEL, GAP = 150, 120, 40, 30, 40


def _kind(el) -> str:
    return el.tag.rsplit("}", 1)[-1]


def _size(el) -> tuple[int, int]:
    kind = _kind(el)
    return EVENT if kind.endswith("Event") else GATE if kind.endswith("Gateway") else TASK


def _steps(container) -> list:
    return [c for c in container if _is_flow_node(_kind(c)) and c.get("id")]


def is_drawn(root) -> bool:
    """Every step of the process (outside sub-processes) has a shape."""
    drawn = {s.get("bpmnElement") for s in root.iter(f"{BDI}BPMNShape") if s.find(f"{DC}Bounds") is not None}
    return all(s.get("id") in drawn for p in root.findall(f"{B}process") for s in _steps(p))


def draw(root) -> None:
    """Replace the diagrams of the model by a new layout."""
    for old in root.findall(f"{BDI}BPMNDiagram"):
        root.remove(old)
    processes = {p.get("id"): p for p in root.findall(f"{B}process")}
    collaboration = root.find(f"{B}collaboration")
    pools = collaboration.findall(f"{B}participant") if collaboration is not None else []
    if pools:
        page = _Page(root, collaboration.get("id"))
        y = 80
        width = max(
            [600, *(_Grid(processes[p.get("processRef")]).width + LABEL + 2 * PAD for p in pools if p.get("processRef") in processes)]
        )
        for pool in pools:
            process = processes.get(pool.get("processRef"))
            y += GAP + (page.pool(pool, process, 80, y, width) if process is not None else page.black_box(pool, 80, y, width))
        for flow in collaboration.findall(f"{B}messageFlow"):
            page.message(flow)
    else:
        process = next(iter(processes.values()), None)
        if process is None:
            return
        page = _Page(root, process.get("id"))
        page.steps(_Grid(process), 120, 80)
    for process in processes.values():
        for sub in process.iter():
            if _kind(sub) in SUB_PROCESS_TYPES and _steps(sub):
                _Page(root, sub.get("id")).steps(_Grid(sub), 120, 80)


class _Grid:
    """Column (how far along the flow) and row (swimlane, then side by side) of every step."""

    def __init__(self, container):
        self.container = container
        self.lanes = [x for s in container.findall(f"{B}laneSet") for x in s.iter(f"{B}lane") if x.find(f"{B}childLaneSet") is None]
        lane_of = {(r.text or "").strip(): i for i, x in enumerate(self.lanes) for r in x.findall(f"{B}flowNodeRef")}
        steps = _steps(container)
        self.hosted = [s for s in steps if _kind(s) == "boundaryEvent"]
        order = [s for s in flow_order(container, {}) if _kind(s) != "boundaryEvent"]
        self.flows = container.findall(f"{B}sequenceFlow")
        host = {s.get("id"): s.get("attachedToRef") for s in self.hosted}
        place = {s.get("id"): i for i, s in enumerate(order)}
        before: dict[str, list[str]] = {}
        for f in self.flows:
            src, tgt = host.get(f.get("sourceRef"), f.get("sourceRef")), f.get("targetRef")
            if place.get(src, 1e9) < place.get(tgt, -1):  # a flow back does not push a step to the right
                before.setdefault(tgt, []).append(src)
        self.col: dict[str, int] = {}
        self.row: dict[str, tuple[int, int]] = {}
        self.by_id = {s.get("id"): s for s in order}
        taken: set[tuple[int, int, int]] = set()
        for s in order:
            sid = s.get("id")
            came = [p for p in before.get(sid, []) if p in self.col]
            col = max((self.col[p] + 1 for p in came), default=0)
            lane = lane_of.get(sid, 0)
            beside = [self.row[p][1] for p in came if self.row[p][0] == lane]
            r = beside[0] if beside else 0
            while (lane, r, col) in taken:
                r += 1
            taken.add((lane, r, col))
            self.col[sid], self.row[sid] = col, (lane, r)
        self.depth = [max([r + 1 for x, r in self.row.values() if x == i] or [1]) for i in range(max(1, len(self.lanes)))]
        self.width = (max(self.col.values(), default=0) + 1) * COL
        self.height = sum(self.depth) * ROW

    def centre(self, sid: str, x: float, y: float) -> tuple[float, float]:
        lane, r = self.row[sid]
        return x + self.col[sid] * COL + COL / 2, y + (sum(self.depth[:lane]) + r) * ROW + ROW / 2


class _Page:
    """One BPMNDiagram with its plane."""

    def __init__(self, root, element_id: str):
        n = len(root.findall(f"{BDI}BPMNDiagram")) + 1
        diagram = ET.SubElement(root, f"{BDI}BPMNDiagram", {"id": f"HubDiagram_{n}"})
        self.plane = ET.SubElement(diagram, f"{BDI}BPMNPlane", {"id": f"HubPlane_{n}", "bpmnElement": element_id})
        self.box: dict[str, tuple[float, float, float, float]] = {}

    def shape(self, sid: str, x: float, y: float, w: float, h: float, **attrs) -> None:
        self.box[sid] = (x, y, w, h)
        el = ET.SubElement(self.plane, f"{BDI}BPMNShape", {"id": f"{sid}_di", "bpmnElement": sid, **attrs})
        ET.SubElement(el, f"{DC}Bounds", {k: f"{v:g}" for k, v in (("x", x), ("y", y), ("width", w), ("height", h))})

    def edge(self, fid: str, points: list[tuple[float, float]]) -> None:
        el = ET.SubElement(self.plane, f"{BDI}BPMNEdge", {"id": f"{fid}_di", "bpmnElement": fid})
        for x, y in points:
            ET.SubElement(el, f"{DI}waypoint", {"x": f"{x:g}", "y": f"{y:g}"})

    def black_box(self, pool, x: float, y: float, width: float) -> float:
        self.shape(pool.get("id"), x, y, width + LABEL, 60, isHorizontal="true")
        return 60

    def pool(self, pool, process, x: float, y: float, width: float) -> float:
        grid = _Grid(process)
        self.shape(pool.get("id"), x, y, width + LABEL, grid.height + PAD, isHorizontal="true")
        top = y
        # room for the name of the lanes that group others
        nested = any(lane.find(f"{B}childLaneSet") is not None for s in process.findall(f"{B}laneSet") for lane in s.iter(f"{B}lane"))
        inset = LABEL if nested else 0
        for i, lane in enumerate(grid.lanes):
            h = grid.depth[i] * ROW + (PAD if i == len(grid.lanes) - 1 else 0)
            self.shape(lane.get("id"), x + LABEL + inset, top, width - inset, h, isHorizontal="true")
            top += h
        # a lane that groups others stands around them
        for s in process.findall(f"{B}laneSet"):
            for lane in s.iter(f"{B}lane"):
                inner = [self.box[c.get("id")] for c in lane.iter(f"{B}lane") if c is not lane and c.get("id") in self.box]
                if lane.get("id") not in self.box and inner:
                    x0, y0 = min(b[0] for b in inner) - LABEL, min(b[1] for b in inner)
                    self.shape(
                        lane.get("id"),
                        x0,
                        y0,
                        max(b[0] + b[2] for b in inner) - x0,
                        max(b[1] + b[3] for b in inner) - y0,
                        isHorizontal="true",
                    )
        self.steps(grid, x + LABEL + inset + PAD, y)
        return grid.height + PAD

    def steps(self, grid: _Grid, x: float, y: float) -> None:
        for sid, el in grid.by_id.items():
            cx, cy = grid.centre(sid, x, y)
            w, h = _size(el)
            more = {"isExpanded": "false"} if _kind(el) in SUB_PROCESS_TYPES else {}
            self.shape(sid, cx - w / 2, cy - h / 2, w, h, **more)
        seen: dict[str, int] = {}
        for el in grid.hosted:
            host = self.box.get(el.get("attachedToRef", ""))
            if host:
                n = seen[el.get("attachedToRef")] = seen.get(el.get("attachedToRef"), 0) + 1
                self.shape(el.get("id"), host[0] + host[2] - 18 - 40 * (n - 1) - 18, host[1] + host[3] - 18, *EVENT)
        for f in grid.flows:
            a, b = self.box.get(f.get("sourceRef", "")), self.box.get(f.get("targetRef", ""))
            if a and b:
                self.edge(f.get("id") or "", self._route(a, b, grid, y))
        self._artifacts(grid)

    def _route(self, a, b, grid: _Grid, y: float) -> list[tuple[float, float]]:
        ax, ay, bx, by = a[0] + a[2] / 2, a[1] + a[3] / 2, b[0] + b[2] / 2, b[1] + b[3] / 2
        if bx <= ax:  # back: under the row
            low = max(a[1] + a[3], b[1] + b[3]) + 14
            return [(ax, a[1] + a[3]), (ax, low), (bx, low), (bx, b[1] + b[3])]
        between = [o for o in self.box.values() if o[2] <= 100 and a[0] + a[2] < o[0] + 1 and o[0] + o[2] < b[0] + 1]
        if abs(ay - by) < 1:
            if any(abs(o[1] + o[3] / 2 - ay) < 1 for o in between):  # over the steps between them
                high = min(a[1], b[1]) - 14
                return [(ax, a[1]), (ax, high), (bx, high), (bx, b[1])]
            return [(a[0] + a[2], ay), (b[0], by)]
        if any(abs(o[1] + o[3] / 2 - by) < 1 for o in between):  # its row is busy: along the flow first
            mid = b[0] - 18
            return [
                (a[0] + a[2], ay),
                (a[0] + a[2] + 14, ay),
                (a[0] + a[2] + 14, (ay + by) / 2),
                (mid, (ay + by) / 2),
                (mid, by),
                (b[0], by),
            ]
        return [(ax, a[1] + a[3] if by > ay else a[1]), (ax, by), (b[0], by)]

    def _artifacts(self, grid: _Grid) -> None:
        """Notes and data objects near the step they belong to."""
        tied: dict[str, str] = {}
        for a in grid.container.findall(f"{B}association"):
            tied[a.get("sourceRef", "")], tied[a.get("targetRef", "")] = a.get("targetRef", ""), a.get("sourceRef", "")
        for step in grid.by_id.values():
            for assoc, ref in (("dataInputAssociation", "sourceRef"), ("dataOutputAssociation", "targetRef")):
                for d in step.findall(f"{B}{assoc}"):
                    tied[(d.findtext(f"{B}{ref}") or "").strip()] = step.get("id")
        for i, el in enumerate(e for e in grid.container if _kind(e) in ("textAnnotation", "dataObjectReference", "dataStoreReference")):
            near = self.box.get(tied.get(el.get("id"), ""))
            w, h = (100, 30) if _kind(el) == "textAnnotation" else (36, 40)
            x, y = (near[0] + (70 if near[2] > 60 else 0), near[1] - h + 14) if near else (120 + 150 * i, -20)
            self.shape(el.get("id") or "", x, y, w, h)
        for a in grid.container.findall(f"{B}association"):
            p, q = self.box.get(a.get("sourceRef", "")), self.box.get(a.get("targetRef", ""))
            if p and q:
                self.edge(a.get("id") or "", [(p[0] + p[2] / 2, p[1] + p[3] / 2), (q[0] + q[2] / 2, q[1] + q[3] / 2)])

    def message(self, flow) -> None:
        a, b = self.box.get(flow.get("sourceRef", "")), self.box.get(flow.get("targetRef", ""))
        if not a or not b:
            return
        whole = [o[2] > 300 for o in (a, b)]  # a pool: straight from the step on the other side
        ax, bx = a[0] + a[2] / 2, b[0] + b[2] / 2
        ax, bx = (bx if whole[0] else ax), (ax if whole[1] else bx)
        down = a[1] < b[1]
        start, stop = (a[1] + a[3], b[1]) if down else (a[1], b[1] + b[3])
        mid = (start + stop) / 2
        self.edge(flow.get("id") or "", [(ax, start), (bx, stop)] if abs(ax - bx) < 1 else [(ax, start), (ax, mid), (bx, mid), (bx, stop)])
