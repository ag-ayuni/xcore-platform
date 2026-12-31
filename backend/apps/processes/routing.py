"""Second look at the connector lines of a drawn model.

``generator.build_xml`` draws every sequence flow with a simple rule. In models with several lanes and splits a line can then run
through an activity, over a label or on top of another line. ``untangle`` finds those lines only and gives each the best of
the usual right-angled routes; every other line stays where it was.
"""

from __future__ import annotations

import math
from collections.abc import Iterable

Point = tuple[float, float]
Box = tuple[float, float, float, float]  # left, top, right, bottom

THROUGH, SHARED, ON_LABEL, CROSSING, BEND = 5000, 320, 260, 60, 30
CLEAR = 3  # px a line keeps from a shape it does not belong to


def box_size(text: str, width: float = 0, widths: Iterable[float] = (170, 200, 230, 270, 320)) -> tuple[float, float]:
    """Width and height of an activity or task box that shows its whole name below its sign; wider before it gets tall."""
    for w in [width] if width else widths:
        chars, lines, cur = max(10, int((w - 14) / 6.6)), 1, 0
        for word in text.split():
            if cur and cur + 1 + len(word) > chars:
                lines, cur = lines + 1, len(word)
            else:
                cur += len(word) + (1 if cur else 0)
        h = max(80, 2 * math.ceil((lines * 14.4 + 54) / 2))  # 27 px above the text: the sign of the activity type
        if h <= 100:
            break
    return w, h


def _segments(points: list[Point]) -> list[tuple[float, float, float, float]]:
    return [(min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])) for a, b in zip(points, points[1:], strict=False)]


def _hits(seg, box: Box, grow: float = 0) -> bool:
    return seg[0] < box[2] + grow and seg[2] > box[0] - grow and seg[1] < box[3] + grow and seg[3] > box[1] - grow


def _shared(a, b) -> bool:
    """Two lines on top of each other for more than a few pixels."""
    if a[1] == a[3] and b[1] == b[3]:
        return abs(a[1] - b[1]) < 4 and min(a[2], b[2]) - max(a[0], b[0]) > 6
    if a[0] == a[2] and b[0] == b[2]:
        return abs(a[0] - b[0]) < 4 and min(a[3], b[3]) - max(a[1], b[1]) > 6
    return False


def _crosses(a, b) -> bool:
    if (a[0] == a[2]) == (b[0] == b[2]):
        return False
    v, h = (a, b) if a[0] == a[2] else (b, a)
    return h[0] < v[0] < h[2] and v[1] < h[1] < v[3]


def _tidy(points: Iterable[Point]) -> list[Point]:
    """Without repeated points and points in the middle of a straight line."""
    out: list[Point] = []
    for p in points:
        if out and out[-1] == p:
            continue
        if len(out) > 1 and (out[-2][0] == out[-1][0] == p[0] or out[-2][1] == out[-1][1] == p[1]):
            out[-1] = p
            continue
        out.append(p)
    return out


class Sheet:
    """The shapes, the labels and the lines drawn so far."""

    def __init__(self, nodes: dict, flows: list, labels: list[tuple[str, Box]], lanes: list[tuple[float, float, float]]):
        self.nodes, self.flows, self.labels, self.lanes = nodes, flows, labels, lanes
        self.boxes = {i: (n.x, n.y, n.x + n.w, n.y + n.h) for i, n in nodes.items()}
        self.segments = {f.id: _segments(f.points) for f in flows}
        columns = sorted(b[:3:2] for i, b in self.boxes.items() if nodes[i].tag != "boundaryEvent")
        # free vertical strips between the columns, three tracks in each
        self.tracks: list[float] = []
        right = None
        for left, r in columns:
            if right is not None and left - right >= 30:
                self.tracks += [round(right + (left - right) * part, 1) for part in (0.5, 0.25, 0.75)]
            right = r if right is None else max(right, r)
        if right is not None:
            self.tracks += [right + 14, right + 24]

    def trouble(self, flow, points: list[Point]) -> float:
        """What is wrong with this route (0 = nothing)."""
        cost = 0.0
        segments = _segments(points)
        ends = {flow.source, flow.target}
        for i, box in self.boxes.items():
            grow = -1 if i in ends else CLEAR
            if any(_hits(s, box, grow) for s in segments):
                cost += THROUGH
        for _owner, box in self.labels:
            if any(_hits(s, box, -1) for s in segments):
                cost += ON_LABEL
        for other in self.flows:
            if other is flow:
                continue
            into = other.target == flow.target
            if any(_shared(a, b) for a in segments for b in self.segments[other.id]):
                cost += SHARED / 8 if into else SHARED
        return cost

    def length(self, flow, points: list[Point]) -> float:
        run = sum(abs(a[0] - b[0]) + abs(a[1] - b[1]) for a, b in zip(points, points[1:], strict=False))
        return run + BEND * (len(points) - 2)

    def crossings(self, flow, points: list[Point]) -> float:
        segments = _segments(points)
        return CROSSING * sum(_crosses(a, b) for o in self.flows if o is not flow for b in self.segments[o.id] for a in segments)

    def _ports(self, n, out: bool) -> dict[str, Point]:
        low = n.x + n.w - 16 if not (n.is_event or n.is_gateway) else n.cx  # room for the task list under an activity
        ports = {"up": (n.cx, n.y), "down": (low, n.y + n.h)}
        if n.tag == "boundaryEvent":
            return {"down": (n.cx, n.y + n.h)}
        ports["side"] = (n.x + n.w, n.cy) if out else (n.x, n.cy)
        return ports

    def routes(self, flow) -> list[list[Point]]:
        s, t = self.nodes[flow.source], self.nodes[flow.target]
        outs, ins = self._ports(s, True), self._ports(t, False)
        first, last = sorted((s.lane, t.lane))
        rows: list[float] = []
        for top, centre, bottom in self.lanes[first : last + 1]:
            rows += [top + 8, top + 18, top + 28]
            rows += [y for y in (centre + 50, centre + 59, centre + 68, centre + 120, centre + 132, centre + 144) if y < bottom - 5]
        after = sorted((x for x in self.tracks if x > s.x + s.w), key=lambda x: x)[:3]
        before = sorted((x for x in self.tracks if x < t.x), key=lambda x: -x)[:3]
        out: list[list[Point]] = []
        ty = t.cy
        for side, p in outs.items():
            if side == "side":
                if "side" in ins:
                    if abs(p[1] - ty) < 1:
                        out.append([p, ins["side"]])
                    out += [[p, (x, p[1]), (x, ty), ins["side"]] for x in self.tracks if s.x + s.w < x < t.x]
                    out += [[p, (x, p[1]), (x, y), (z, y), (z, ty), ins["side"]] for x in after for y in rows for z in before]
                for way in ("up", "down"):
                    q = ins.get(way)
                    if q and q[0] > p[0]:
                        out.append([p, (q[0], p[1]), q])
                    if q:
                        out += [[p, (x, p[1]), (x, y), (q[0], y), q] for x in after for y in rows]
                continue
            if "side" in ins and t.x > p[0]:
                out.append([p, (p[0], ty), ins["side"]])
            if "side" in ins:
                out += [[p, (p[0], y), (z, y), (z, ty), ins["side"]] for y in rows for z in before]
            out += [[p, (p[0], y), (q[0], y), q] for way in ("up", "down") if (q := ins.get(way)) for y in rows]
        return [r for r in (_tidy(r) for r in out) if self._leaves_well(r, s, t)]

    @staticmethod
    def _leaves_well(r: list[Point], s, t) -> bool:
        """A line leaves and arrives square to the side of the shape it touches."""
        a, b, y, z = r[0], r[1], r[-2], r[-1]
        for (px, py), (qx, qy), n in ((a, b, s), (z, y, t)):
            if py == n.y and not (qx == px and qy < py):
                return False
            if py == n.y + n.h and not (qx == px and qy > py):
                return False
        return True

    def improve(self, flow) -> bool:
        now = self.trouble(flow, flow.points)
        if now < SHARED / 8 + 1:
            return False
        best, best_cost = None, now + self.length(flow, flow.points) + self.crossings(flow, flow.points)
        found = sorted(((self.length(flow, r), r) for r in self.routes(flow)), key=lambda x: x[0])
        for length, r in found:
            if length >= best_cost:
                break
            cost = length + self.crossings(flow, r)
            if cost < best_cost:
                cost += self.trouble(flow, r)
            if cost < best_cost:
                best, best_cost = r, cost
        if best is None:
            return False
        flow.points = best
        self.segments[flow.id] = _segments(best)
        flow.label = self.label_of(flow)
        return True

    def label_of(self, flow) -> Point:
        s = self.nodes[flow.source]
        (px, py), (_x, qy) = flow.points[:2]
        width = min(90, max(24, 7 * len(flow.name)))
        if qy > py:
            return (px - 8 - width, py + 2) if s.is_gateway else (px + 6, py + 2)
        if qy < py:
            return (px - 8 - width, py - 16)
        return (px + 4, py - 16)


def untangle(nodes: dict, flows: list, labels: list[tuple[str, Box]], lanes: list[tuple[float, float, float]]) -> int:
    """Give the lines that run through something a better route. Returns how many moved."""
    sheet = Sheet(nodes, flows, labels, lanes)
    moved = 0
    for _round in range(3):
        rough = sorted(((sheet.trouble(f, f.points), i) for i, f in enumerate(flows)), key=lambda x: (-x[0], x[1]))
        changed = sum(sheet.improve(flows[i]) for trouble, i in rough if trouble)
        moved += changed
        if not changed:
            break
    return moved
