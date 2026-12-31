"""
Make room for long names in a model that is already drawn.

Up to v3.27 every activity box was 140 × 80 px, and long names ran out of it. ``roomy`` widens the boxes that are too small and moves
everything beside and below them by the same distance, as if space was inserted into the drawing. Nothing changes its order, its lane
or its meaning, and what people moved by hand stays where they put it relative to its neighbours.
"""

from __future__ import annotations

from .bpmn import BPMN_NS, BPMNDI_NS, DC_NS, BpmnError
from .bpmn_meta import _root, _text
from .generator import TASK_WIDTHS
from .l5_diagram import DI_NS
from .routing import box_size

_GROWS = {"participant", "lane"}


def _is_box(tag: str) -> bool:
    return tag.endswith(("Task", "task", "ubProcess")) or tag == "callActivity"


def roomy(xml: str) -> str | None:
    """The model with room for its names, or None when every name fits already."""
    root = _root(xml)
    of = {e.get("id"): e for e in root.iter() if e.get("id") and e.tag.startswith(f"{{{BPMN_NS}}}")}
    changed = False
    for plane in root.iter(f"{{{BPMNDI_NS}}}BPMNPlane"):
        shapes, small, points = [], [], list(plane.iter(f"{{{DI_NS}}}waypoint"))
        for shape in plane.iter(f"{{{BPMNDI_NS}}}BPMNShape"):
            box, element = shape.find(f"{{{DC_NS}}}Bounds"), of.get(shape.get("bpmnElement"))
            if box is None or element is None:
                continue
            tag = element.tag.rpartition("}")[2]
            if _is_box(tag) and shape.get("isExpanded") != "true":
                shapes.append(box)
                small.append((box, " ".join((element.get("name") or "").split())))
            elif tag in _GROWS or shape.get("isExpanded") == "true":
                shapes.append(box)
            else:
                points.append(box)
        points += [b for label in plane.iter(f"{{{BPMNDI_NS}}}BPMNLabel") for b in label.iter(f"{{{DC_NS}}}Bounds")]
        for box, name in small:
            x, y, w, h = (float(box.get(k)) for k in ("x", "y", "width", "height"))
            if box_size(name, w)[1] <= h:
                continue
            wide, high = box_size(name, widths=[w, *(v for v in TASK_WIDTHS if v > w)])
            _insert(shapes, points, "x", "width", x, w, max(0, wide - w))
            _insert(shapes, points, "y", "height", y, h, max(0, high - h))
            changed = True
    return _text(root) if changed else None


def _insert(shapes: list, points: list, at: str, size: str, start: float, length: float, more: float) -> None:
    """Half of the space goes in behind the first edge of the box, half before its last: what leaves from its middle stays there."""
    if not more:
        return

    def to(v: float) -> float:
        return v + (more / 2) * ((v > start + 1) + (v > start + length - 1))

    for b in shapes:
        a, z = float(b.get(at)), float(b.get(at)) + float(b.get(size))
        b.set(at, f"{to(a):g}")
        b.set(size, f"{to(z) - to(a):g}")
    for p in points:  # events, gateways, labels and the corners of lines keep their size
        half = float(p.get(size) or 0) / 2
        middle = float(p.get(at)) + half
        p.set(at, f"{to(middle) - half:g}")


def make_room() -> int:
    """Every To-Be model that is still worked on or was replaced. What is approved or in review stays exactly as it was decided on."""
    from .models import ProcessVersion

    open_ = ProcessVersion.objects.filter(status__in=(ProcessVersion.Status.DRAFT, ProcessVersion.Status.SUPERSEDED))
    done = 0
    for version in open_.exclude(bpmn_xml="").only("pk", "bpmn_xml", "updated_at").iterator():
        try:
            better = roomy(version.bpmn_xml)
        except BpmnError:  # an old model that cannot be read: it stays, the page says what is wrong with it
            continue
        if better:
            version.bpmn_xml = better
            version.save(update_fields=["bpmn_xml", "updated_at"])
            done += 1
    return done
