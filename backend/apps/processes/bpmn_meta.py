"""
Activity (L4) and task (L5) metadata inside BPMN 2.0 files.

Follows the BPMN 2.0 extension mechanism (OMG BPMN 2.0.2, §8.2.3): human-readable text goes in
``bpmn:documentation``; structured attributes go in ``bpmn:extensionElements`` under our own namespace, so
any compliant tool (bpmn.io, Camunda Modeler, ARIS, Signavio) opens the file and simply keeps what it does not know.

    <bpmn:userTask id="T-030-02" name="Release purchase order">
      <bpmn:documentation>Release the purchase order automatically at the agreed rate.</bpmn:documentation>
      <bpmn:extensionElements>
        <hub:activity sequence="02" role="Buyer" system="Oracle Fusion Procurement" sla="Same day"
                        input="Confirmed award" output="Released PO" controlPoint="Control: …"/>
        <hub:task sequence="02.01" performer="Buyer" systemScreen="Fusion > Purchase Orders">Verify the rate</hub:task>
      </bpmn:extensionElements>
    </bpmn:userTask>

An activity with two or more tasks is a collapsed sub-process with the tasks drawn inside (see ``l5_diagram``); each
box then carries its own ``hub:task``, and ``taskType`` on ``hub:activity`` keeps the type of the activity.

``enrich`` writes the metadata into a model — every save of a working draft, so the model always carries the
activity details and L5 tasks — and ``read`` gets it back when the model is edited or a file is imported.
"""

from __future__ import annotations

import io
import math
from xml.etree import ElementTree as ET  # noqa: S405 — only used to *serialise* trees parsed by defusedxml

from defusedxml import ElementTree as SafeET

from . import l5_diagram
from .bpmn import BPMN_NS, HUB_NS, SUB_PROCESS_TYPES, TASK_TYPES, BpmnError, activity_type, l4_sub_processes, modernise, parse, positions

_B = f"{{{BPMN_NS}}}"
_X = f"{{{HUB_NS}}}"
BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI"
DC_NS = "http://www.omg.org/spec/DD/20100524/DC"
DI_NS = "http://www.omg.org/spec/DD/20100524/DI"

# ---- L5 task lists that v3.10 drew in the model as text annotations: taken out when a model is saved
L5_PREFIX = "L5-"  # annotation id: L5-<activity id>; its association: L5A-<activity id>
L5_ASSOC = "L5A-"


# model field → XML attribute
ACTIVITY_ATTRS = {
    "sequence": "sequence",
    "lane": "role",
    "system": "system",
    "automation": "automation",
    "traceable": "traceable",
    "sla": "sla",
    "data_in": "input",
    "data_out": "output",
    "control_point": "controlPoint",
    "decision_point": "decisionPoint",
    "decision_exits": "decisionExits",
    "handoff_to": "handoffTo",
}
TASK_ATTRS = {
    "sequence": "sequence",
    "performer": "performer",
    "system_screen": "systemScreen",
    "transaction": "transaction",
    "form_used": "form",
    "validation_rules": "validationRules",
    "evidence_retained": "evidence",
    "escalation_rule": "escalation",
    "frequency": "frequency",
    "is_control": "control",
    "may_wait": "mayWait",
}
# details the diagram itself draws (a named gateway after the activity, data objects linked to it)
DIAGRAM_FIELDS = ("decision_point", "decision_exits", "data_in", "data_out")

PROCESS_ATTRS = {
    "code": "id",
    "start_trigger": "trigger",
    "outcome": "outcome",
    "owner": "owner",
    "sme": "sme",
    "systems": "applications",
    "automation_level": "automationLevel",
    "frequency": "frequency",
}


def _namespaces(xml_bytes: bytes) -> dict[str, str]:
    ns: dict[str, str] = {}
    for _event, (prefix, uri) in SafeET.iterparse(io.BytesIO(xml_bytes), events=("start-ns",), forbid_dtd=True):
        ns.setdefault(prefix, uri)
    return ns


def _strip_ours(el) -> None:
    """Remove Process Hub documentation / extension content written by an earlier export."""
    for child in list(el):
        if child.tag == f"{_B}extensionElements":
            for ext in list(child):
                if ext.tag.startswith(_X):
                    child.remove(ext)
            if not len(child):
                el.remove(child)


def _set_documentation(el, text: str) -> None:
    for child in list(el):
        if child.tag == f"{_B}documentation":
            el.remove(child)
    if text:
        doc = ET.Element(f"{_B}documentation")
        doc.text = text
        el.insert(0, doc)  # BPMN schema: documentation comes first


def _extension(el):
    ext = el.find(f"{_B}extensionElements")
    if ext is None:
        ext = ET.Element(f"{_B}extensionElements")
        pos = 1 if len(el) and el[0].tag == f"{_B}documentation" else 0
        el.insert(pos, ext)
    return ext


def _attrs(values: dict[str, object]) -> dict[str, str]:
    out = {}
    for k, v in values.items():
        if isinstance(v, bool):
            if v:
                out[k] = "true"
        elif v not in (None, ""):
            out[k] = str(v)
    return out


def _root(xml: str):
    """Parse a stored model and keep the namespace prefixes it uses."""
    data = modernise(xml).encode("utf-8")
    try:
        root = SafeET.fromstring(data, forbid_dtd=True)
    except Exception as exc:  # noqa: BLE001
        raise BpmnError("The stored model is not valid XML.") from exc
    for prefix, uri in _namespaces(data).items():
        if prefix and prefix not in ("xcore", "hub"):
            ET.register_namespace(prefix, uri)
    ET.register_namespace("hub", HUB_NS)
    used = set(ET._namespace_map)  # noqa: SLF001
    for prefix, uri in (("bpmndi", BPMNDI_NS), ("dc", DC_NS), ("di", DI_NS)):
        if uri not in used:
            ET.register_namespace(prefix, uri)
    return root


def _text(root) -> str:
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")


def enrich(xml: str, process, activities: list, sequence: dict[int, str], draw_tasks: bool = True, draw_details: bool = True) -> str:
    """
    Return the model with documentation and hub:* metadata for the process, its activities and tasks, and
    (``draw_tasks``) the L5 tasks of each activity drawn as the diagram of a collapsed sub-process. Sets
    ``element_id`` on the tasks it draws.
    """
    root = _root(xml)
    by_id = {a.task_id: a for a in activities}
    if draw_details:
        _draw_details(root, by_id)
    if draw_tasks:
        _strip_lists(root)
        drawer = l5_diagram.Drawer(root)
        for act in activities:
            drawer.sync(act, list(act.tasks.all()))
    for proc in root.iter(f"{_B}process"):
        _strip_ours(proc)
        _set_documentation(proc, process.description)
        ET.SubElement(_extension(proc), f"{_X}process", _attrs({x: getattr(process, f, "") for f, x in PROCESS_ATTRS.items()}))
        break
    for el in list(root.iter()):
        kind = el.tag.rsplit("}", 1)[-1]
        if kind not in TASK_TYPES and kind not in SUB_PROCESS_TYPES:
            continue
        act = by_id.get(el.get("id", ""))
        if act is None:
            continue
        inner = {b.get("id"): b for b in el if l5_diagram.is_box(b)} if kind in SUB_PROCESS_TYPES else {}
        _strip_ours(el)
        _set_documentation(el, act.description)
        ext = _extension(el)
        values = {x: getattr(act, f, "") for f, x in ACTIVITY_ATTRS.items() if f not in ("sequence", "handoff_to")}
        values["sequence"] = sequence.get(act.pk, "")
        values["handoffTo"] = act.handoff_to.code if act.handoff_to_id else ""
        if kind in SUB_PROCESS_TYPES and act.bpmn_type in TASK_TYPES:
            values["taskType"] = act.bpmn_type
        ET.SubElement(ext, f"{_X}activity", _attrs(values))
        for t in act.tasks.all():
            tv = {x: getattr(t, f, "") for f, x in TASK_ATTRS.items() if f != "sequence"}
            tv["sequence"] = f"{sequence.get(act.pk, '00')}.{t.order:02d}"
            box = inner.get(t.element_id)
            if box is not None:  # the details travel with the box that draws the task
                _strip_ours(box)
                ET.SubElement(_extension(box), f"{_X}task", _attrs(tv))
                continue
            node = ET.SubElement(ext, f"{_X}task", _attrs(tv))
            node.text = t.description
    return _text(root)


def _draw_details(root, by_id: dict) -> None:
    """
    Show the activity details the diagram can draw: the question of the exclusive gateway right after the
    activity, and the name of a data object linked only to this activity (one input / one output).
    """
    index = {n.get("id"): n for n in root.iter() if n.get("id")}
    flows_from: dict[str, list] = {}
    uses: dict[str, int] = {}
    for n in root.iter():
        tag = n.tag.rsplit("}", 1)[-1]
        if tag == "sequenceFlow":
            flows_from.setdefault(n.get("sourceRef", ""), []).append(n)
        for ref in (n.findtext(f"{_B}sourceRef"), n.findtext(f"{_B}targetRef")) if tag.startswith("data") else ():
            if ref:
                uses[ref.strip()] = uses.get(ref.strip(), 0) + 1
    for el in root.iter():
        act = by_id.get(el.get("id", "")) if l5_diagram.is_box(el) else None
        if act is None:
            continue
        question = (act.decision_point or "").strip()
        if question:
            for flow in flows_from.get(el.get("id"), []):
                gw = index.get(flow.get("targetRef", ""))
                if gw is not None and gw.tag == f"{_B}exclusiveGateway" and len(flows_from.get(gw.get("id"), [])) > 1:
                    gw.set("name", question)
                    break
        for assoc_tag, ref_tag, value in (
            ("dataInputAssociation", "sourceRef", act.data_in),
            ("dataOutputAssociation", "targetRef", act.data_out),
        ):
            assocs = el.findall(f"{_B}{assoc_tag}")
            value = (value or "").strip()
            if len(assocs) != 1 or not value:
                continue
            ref = (assocs[0].findtext(f"{_B}{ref_tag}") or "").strip()
            target = index.get(ref)
            if target is not None and uses.get(ref, 0) == 1 and target.tag.rsplit("}", 1)[-1] == "dataObjectReference":
                target.set("name", value[:250])


def free_gateway_labels(root) -> None:
    """The name of a gateway stands under it by default: move it above when a line leaves there."""
    index = {n.get("id"): n for n in root.iter() if n.get("id")}
    ends: dict[str, list[tuple[float, float]]] = {}
    for edge in root.iter(f"{{{BPMNDI_NS}}}BPMNEdge"):
        flow = index.get(edge.get("bpmnElement", ""))
        points = [(float(p.get("x", 0)), float(p.get("y", 0))) for p in edge if p.tag.endswith("}waypoint")]
        if flow is not None and points:
            ends.setdefault(flow.get("sourceRef", ""), []).append(points[0])
            ends.setdefault(flow.get("targetRef", ""), []).append(points[-1])
    for shape in root.iter(f"{{{BPMNDI_NS}}}BPMNShape"):
        gate = index.get(shape.get("bpmnElement", ""))
        box = shape.find(f"{{{DC_NS}}}Bounds")
        if gate is None or box is None or not gate.tag.endswith("Gateway") or not gate.get("name"):
            continue
        if shape.find(f"{{{BPMNDI_NS}}}BPMNLabel/{{{DC_NS}}}Bounds") is not None:
            continue
        x, y, w, h = (float(box.get(k, 0)) for k in ("x", "y", "width", "height"))
        mine = [p for p in ends.get(gate.get("id"), []) if abs(p[0] - (x + w / 2)) < 4]
        if any(abs(p[1] - (y + h)) < 4 for p in mine) and not any(abs(p[1] - y) < 4 for p in mine):
            high = 14 * math.ceil(len(gate.get("name")) / 15)
            for old in shape.findall(f"{{{BPMNDI_NS}}}BPMNLabel"):
                shape.remove(old)
            label = ET.SubElement(shape, f"{{{BPMNDI_NS}}}BPMNLabel")
            values = {"x": x + w / 2 - 45, "y": y - high - 4, "width": 90, "height": high}
            ET.SubElement(label, f"{{{DC_NS}}}Bounds", {k: f"{v:g}" for k, v in values.items()})


def preview_l5(xml: str, rows: list[dict]) -> str:
    """The L5 diagrams (tasks in their swimlanes) of a model that is not saved yet: rows = the builder's activities."""
    from types import SimpleNamespace

    root = _root(xml)
    drawer = l5_diagram.Drawer(root)
    for a in rows:
        act = SimpleNamespace(task_id=a["id"], name=a["name"], lane=a["role"], bpmn_type=a["bpmn_type"])
        tasks = [SimpleNamespace(**{**t, "bpmn_type": t.get("bpmn_type") or "", "element_id": ""}) for t in a["tasks"]]
        drawer.sync(act, tasks)
        el = drawer.ids.get(a["id"])
        if el is not None and tasks and el.tag == f"{_B}subProcess":
            ET.SubElement(_extension(el), f"{_X}activity", {"taskType": a["bpmn_type"]})
    return _text(root)


def _strip_lists(root) -> None:
    """Take the task lists out of a model that has them (v3.10) and give back the room made for them."""
    planes = list(root.iter(f"{{{BPMNDI_NS}}}BPMNPlane"))
    ours = [n for n in root.iter() if str(n.get("id", "")).startswith((L5_PREFIX, L5_ASSOC))]
    ids = {n.get("id") for n in ours if n.tag in (f"{_B}textAnnotation", f"{_B}association")}
    if not ids:
        return
    for parent in list(root.iter()):
        for child in list(parent):
            if child.get("id") in ids and child.tag in (f"{_B}textAnnotation", f"{_B}association"):
                parent.remove(child)
    for plane in planes:
        lanes: dict = {}
        for el in [e for e in plane if e.get("bpmnElement") in ids]:
            if el.tag == f"{{{BPMNDI_NS}}}BPMNShape":
                x, y, w, _h = _box(el)
                lane = _lane_of(plane, x + w / 2, y)
                if lane is not None:
                    lanes[lane.get("bpmnElement")] = lane
            plane.remove(el)
        for lane in sorted(lanes.values(), key=lambda e: -_box(e)[1]):
            _tighten(plane, lane, root)


def _tighten(plane, lane, root) -> None:
    """Make a swimlane as tall as what is drawn in it (and the names of the lane and the pool) need."""
    lx, ly, lw, lh = _box(lane)
    low = ly + 125
    pool = None
    for el in plane:
        if el.get("isHorizontal") == "true":
            x, y, w, h = _box(el)
            if x < lx and y <= ly + 1 and y + h >= ly + lh - 1 and el is not lane:
                pool = el
            continue
        if el.tag == f"{{{BPMNDI_NS}}}BPMNShape":
            x, y, w, h = _box(el)
            if ly <= y + h / 2 <= ly + lh:
                low = max(low, y + h)
        else:
            for w in el.findall(f"{{{DI_NS}}}waypoint"):
                if ly <= float(w.get("y", 0)) < ly + lh - 1:
                    low = max(low, float(w.get("y", 0)) - 25)
        label = el.find(f"{{{BPMNDI_NS}}}BPMNLabel")
        if label is not None:
            x, y, w, h = _box(label)
            if ly <= y + h / 2 <= ly + lh:
                low = max(low, y + h - 20)
    names = {n.get("id"): n.get("name") or "" for n in root.iter() if n.tag in (f"{_B}lane", f"{_B}participant")}
    bottom = max(low + 35, ly + 160, ly + len(names.get(lane.get("bpmnElement"), "")) * 6.4 + 24)
    slack = ly + lh - bottom
    if pool is not None:
        slack = min(slack, _box(pool)[3] - len(names.get(pool.get("bpmnElement"), "")) * 6.4 - 24)
    if slack >= 1:
        _grow(plane, ly + lh, -int(slack))


def _n(v: float) -> str:
    return str(int(v)) if float(v).is_integer() else f"{v:.1f}"


def _box(shape) -> tuple[float, float, float, float]:
    b = shape.find(f"{{{DC_NS}}}Bounds")
    if b is None:
        return 0.0, 0.0, 0.0, 0.0
    return tuple(float(b.get(k, 0)) for k in ("x", "y", "width", "height"))  # type: ignore[return-value]


def _lane_of(plane, cx: float, cy: float):
    """The innermost lane (or pool) shape that holds the point."""
    best, area = None, None
    for el in plane:
        if el.tag != f"{{{BPMNDI_NS}}}BPMNShape" or el.get("isHorizontal") != "true":
            continue
        x, y, w, h = _box(el)
        if x <= cx <= x + w and y <= cy <= y + h and (area is None or w * h < area):
            best, area = el, w * h
    return best


def _grow(plane, at: float, d: int) -> None:
    """Make d px of room at y = at: everything below moves down, lanes and pools across it get taller."""
    for el in plane:
        for b in el.iter(f"{{{DC_NS}}}Bounds"):
            y, h = float(b.get("y", 0)), float(b.get("height", 0))
            if y >= at - 0.5:
                b.set("y", _n(y + d))
            elif y + h >= at - 0.5:
                b.set("height", _n(h + d))
        for w in el.iter(f"{{{DI_NS}}}waypoint"):
            y = float(w.get("y", 0))
            if y >= at - 0.5:
                w.set("y", _n(y + d))


def rename_lane(xml: str, old: str, new: str) -> str:
    """Rename a swimlane in a model (same element, new name)."""
    data = modernise(xml).encode("utf-8")
    root = SafeET.fromstring(data, forbid_dtd=True)
    for prefix, uri in _namespaces(data).items():
        if prefix:
            ET.register_namespace(prefix, uri)
    changed = False
    for lane in root.iter(f"{_B}lane"):
        if " ".join((lane.get("name") or "").split()).lower() == " ".join(old.split()).lower():
            lane.set("name", new)
            changed = True
    for pool in root.iter(f"{_B}participant") if not changed else ():  # a pool without swimlanes is a role itself
        if " ".join((pool.get("name") or "").split()).lower() == " ".join(old.split()).lower() and pool.get("processRef"):
            pool.set("name", new)
            changed = True
    if not changed:
        return xml
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")


def read(xml: str) -> dict[str, dict]:
    """
    {task_id: {"documentation": str, "activity": {field: value}, "tasks": [{field: value}]}} from a model. The tasks
    of an activity drawn as a sub-process are the boxes inside it, in the order the work flows.
    """
    try:
        root = SafeET.fromstring(modernise(xml).encode("utf-8"), forbid_dtd=True)
    except Exception:  # noqa: BLE001 — the parser reports format errors
        return {}
    index: dict = {}
    flows_from: dict[str, list] = {}
    associations = []
    for node in root.iter():
        if node.get("id"):
            index[node.get("id")] = node
        tag = node.tag.rsplit("}", 1)[-1]
        if tag == "sequenceFlow":
            flows_from.setdefault(node.get("sourceRef", ""), []).append(node)
        elif tag == "association":
            associations.append(node)
    index["__associations__"] = associations
    back_a = {x: f for f, x in ACTIVITY_ATTRS.items()}
    back_t = {x: f for f, x in TASK_ATTRS.items()}
    out: dict[str, dict] = {}
    subs, pos = l4_sub_processes(root), positions(root)
    paths = decision_paths(xml)
    steps = {inner for sub in subs.values() for inner in sub.iter() if inner is not sub}
    for el in root.iter():
        kind = el.tag.rsplit("}", 1)[-1]
        if el in steps or not el.get("id") or not (kind in TASK_TYPES or el.get("id") in subs):
            continue
        drawn = l5_diagram.boxes(el, pos) if el.get("id") in subs else []
        lane_of = l5_diagram.lanes_of(el) if drawn else {}
        doc = el.find(f"{_B}documentation")
        item: dict = {"documentation": (doc.text or "").strip() if doc is not None else "", "activity": {}, "tasks": []}
        ext = el.find(f"{_B}extensionElements")
        if ext is not None:
            a = ext.find(f"{_X}activity")
            if a is not None:
                item["activity"] = {back_a[k]: v for k, v in a.attrib.items() if k in back_a}
            for i, t in enumerate([] if drawn else ext.findall(f"{_X}task"), start=1):
                rec = _task_record(t, back_t)
                rec["description"] = (t.text or "").strip()
                tail = rec.pop("sequence", "").rsplit(".", 1)[-1]
                rec["order"] = int(tail) if tail.isdigit() else i
                item["tasks"].append(rec)
        for i, box in enumerate(drawn, start=1):
            meta = box.find(f"{_B}extensionElements/{_X}task")
            rec = _task_record(meta, back_t) if meta is not None else {"new_box": True, "is_control": False, "may_wait": False}
            rec.pop("sequence", None)
            box_kind = box.tag.rsplit("}", 1)[-1]
            rec["description"] = l5_diagram.clean(box.get("name", "")) or "Describe this task"
            default = l5_diagram.DEFAULT_TYPE.get(activity_type(el), "userTask")
            plain = box_kind == default or (meta is None and box_kind == "task")  # a new box nobody gave a type
            rec["bpmn_type"] = box_kind if box_kind in l5_diagram.L5_TYPES and not plain else ""
            rec["element_id"] = box.get("id", "")
            lane = lane_of.get(rec["element_id"], "")
            if lane and lane != l5_diagram.UNASSIGNED:  # the swimlane a box stands in is who performs it
                rec["performer"] = lane
            rec["order"] = i
            item["tasks"].append(rec)
        for key, value in _standard_details(el, index, flows_from).items():
            if key == "documentation":
                item["documentation"] = item["documentation"] or value
            elif key in DIAGRAM_FIELDS:
                item["activity"][key] = value  # what the diagram shows wins over the stored attribute
            else:
                item["activity"].setdefault(key, value)
        if el.get("id") in paths:
            item["activity"]["decision_exits"] = paths[el.get("id")]
        if item["documentation"] or item["activity"] or item["tasks"]:
            out[el.get("id")] = item
    return out


def drawn_as_sub_process(xml: str) -> set[str]:
    """Ids of the activities whose L5 tasks have their own diagram in this model."""
    try:
        return set(l4_sub_processes(SafeET.fromstring(modernise(xml).encode("utf-8"), forbid_dtd=True)))
    except Exception:  # noqa: BLE001
        return set()


def _task_record(el, back: dict) -> dict:
    rec = {back[k]: v for k, v in el.attrib.items() if k in back}
    for flag in ("is_control", "may_wait"):
        rec[flag] = str(rec.get(flag, "")).lower() == "true"
    return rec


def _standard_details(el, index: dict, flows_from: dict) -> dict:
    """
    Details any BPMN tool can draw, read when the file has no Process Hub metadata: data objects / stores flowing
    in and out of the activity (input / output), a text annotation attached to it (description) and a named
    exclusive gateway right after it (decision question; its paths: ``decision_paths``).
    """
    found: dict = {}

    def name_of(ref: str) -> str:
        target = index.get((ref or "").strip())
        return (target.get("name") or "").strip() if target is not None else ""

    ins = [name_of(a.findtext(f"{_B}sourceRef") or "") for a in el.findall(f"{_B}dataInputAssociation")]
    outs = [name_of(a.findtext(f"{_B}targetRef") or "") for a in el.findall(f"{_B}dataOutputAssociation")]
    if any(ins):
        found["data_in"] = ", ".join(x for x in ins if x)[:250]
    if any(outs):
        found["data_out"] = ", ".join(x for x in outs if x)[:250]
    notes = []
    for assoc in index.get("__associations__", []):
        src, tgt = assoc.get("sourceRef"), assoc.get("targetRef")
        other = tgt if src == el.get("id") else src if tgt == el.get("id") else None
        node = index.get(other or "")
        if node is not None and node.tag == f"{_B}textAnnotation" and not str(node.get("id", "")).startswith(L5_PREFIX):
            text = (node.findtext(f"{_B}text") or "").strip()
            if text:
                notes.append(text)
    if notes:
        found["documentation"] = "\n".join(notes)[:4000]
    for flow in flows_from.get(el.get("id"), []):
        gw = index.get(flow.get("targetRef", ""))
        if gw is None or gw.tag != f"{_B}exclusiveGateway" or not (gw.get("name") or "").strip():
            continue
        question = gw.get("name").strip()
        found["decision_point"] = (question if question.endswith("?") else f"{question}?")[:250]
        break
    return found


def decision_paths(xml: str) -> dict[str, str]:
    """
    {task_id: "Yes → 03; No → end (Invoice returned)"}: the paths of the gateway right after an activity. An activity is
    named by its number (01, 02 … in the order of the flow), an event by its name; joins are followed to what comes next.
    """
    try:
        root = SafeET.fromstring(modernise(xml).encode("utf-8"), forbid_dtd=True)
        numbers = {t.task_id: f"{t.order:02d}" for t in parse(xml).tasks}
    except Exception:  # noqa: BLE001 — the parser reports format errors
        return {}
    index = {n.get("id"): n for n in root.iter() if n.get("id")}
    flows_from: dict[str, list] = {}
    for n in root.iter(f"{_B}sequenceFlow"):
        flows_from.setdefault(n.get("sourceRef", ""), []).append(n)
    kind = lambda n: n.tag.rsplit("}", 1)[-1]  # noqa: E731
    ends = list(root.iter(f"{_B}endEvent"))

    def where(ref: str, hops: int = 0) -> str:
        node = index.get(ref)
        if node is None or hops > 10:
            return "end"
        if ref in numbers:
            return numbers[ref]
        name = " ".join((node.get("name") or "").split())
        if kind(node).endswith("Gateway"):
            outs = flows_from.get(ref, [])
            return where(outs[0].get("targetRef", ""), hops + 1) if len(outs) == 1 else (name or "the next decision")
        if kind(node) == "endEvent":
            return f"end ({name})" if name and len(ends) > 1 else "end"
        if kind(node) in SUB_PROCESS_TYPES:  # a frame around activities: its first activity
            inside = [numbers[c.get("id")] for c in node.iter() if c.get("id") in numbers]
            return min(inside) if inside else (name or "the next step")
        return name or "the next step"

    out = {}
    for task_id in numbers:
        for flow in flows_from.get(task_id, []):
            gw = index.get(flow.get("targetRef", ""))
            outs = flows_from.get(gw.get("id"), []) if gw is not None else []
            if gw is None or not kind(gw).endswith("Gateway") or len(outs) < 2:
                continue
            paths = [f"{' '.join((f.get('name') or '').split())} → {where(f.get('targetRef', ''))}".strip() for f in outs]
            out[task_id] = "; ".join(paths)[:250]
            break
    return out


def next_steps(xml: str) -> dict[str, dict]:
    """
    What follows each activity: {task_id: {"question": str, "gateway": kind or "", "paths": [{"label", "to", "end",
    "via"}]}}. ``to`` is the next activity ("" = none), ``end`` the name of the end event, ``via`` the events passed on
    the way (a wait, a message). Joins are followed; at a second decision on the way each of its paths is listed.
    """
    try:
        root = SafeET.fromstring(modernise(xml).encode("utf-8"), forbid_dtd=True)
        known = {t.task_id for t in parse(xml).tasks}
    except Exception:  # noqa: BLE001 — the parser reports format errors
        return {}
    index = {n.get("id"): n for n in root.iter() if n.get("id")}
    flows_from: dict[str, list] = {}
    for n in root.iter(f"{_B}sequenceFlow"):
        flows_from.setdefault(n.get("sourceRef", ""), []).append(n)
    text = lambda n: " ".join((n.get("name") or "").split())  # noqa: E731
    parents = {c: p for p in root.iter() for c in p}

    def follow(ref: str, label: str, via: tuple = (), hops: int = 0) -> list[dict]:
        node = index.get(ref)
        if node is None or hops > 12:
            return []
        if ref in known:
            return [{"label": label, "to": ref, "end": "", "via": list(via)}]
        kind = node.tag.rsplit("}", 1)[-1]
        outs = flows_from.get(ref, [])
        if kind in SUB_PROCESS_TYPES:  # a frame around activities: the first step inside
            inner = [c for c in node if c.tag == f"{_B}startEvent"]
            first = inner[0].get("id") if inner else next((c.get("id") for c in node.iter() if c.get("id") in known), "")
            return follow(first, label, via, hops + 1)
        if kind == "endEvent" or not outs:
            frame = parents.get(node)
            if frame is not None and frame.tag.rsplit("}", 1)[-1] in SUB_PROCESS_TYPES:  # leaving the frame
                return [x for f in flows_from.get(frame.get("id", ""), []) for x in follow(f.get("targetRef", ""), label, via, hops + 1)]
            return [{"label": label, "to": "", "end": text(node) or "End of the process", "via": list(via)}]
        if kind.endswith("Event") and text(node) and kind != "startEvent":
            via = (*via, text(node))
        found = []
        for f in outs:
            more = " · ".join(x for x in (label, f"{text(node)} {text(f)}".strip() if len(outs) > 1 else "") if x)
            found += follow(f.get("targetRef", ""), more, via, hops + 1)
        return found

    out = {}
    for task_id in known:
        flows = flows_from.get(task_id, [])
        gate = index.get(flows[0].get("targetRef", "")) if len(flows) == 1 else None
        split = flows_from.get(gate.get("id"), []) if gate is not None and gate.tag.endswith("Gateway") else []
        if len(split) > 1:
            paths = [p for f in split for p in follow(f.get("targetRef", ""), text(f))]
            out[task_id] = {"question": text(gate), "gateway": gate.tag.rsplit("}", 1)[-1], "paths": paths}
        else:
            out[task_id] = {"question": "", "gateway": "", "paths": [p for f in flows for p in follow(f.get("targetRef", ""), text(f))]}
        if not flows:  # the last step inside a frame without an end event
            frame = parents.get(index[task_id])
            if frame is not None and frame.tag.rsplit("}", 1)[-1] in SUB_PROCESS_TYPES:
                out[task_id]["paths"] = [p for f in flows_from.get(frame.get("id", ""), []) for p in follow(f.get("targetRef", ""), "")]
    return out
