"""
Safe BPMN 2.0 parsing. defusedxml blocks XXE, entity expansion and external DTDs —
never parse user-supplied XML with the standard library directly.
"""

from __future__ import annotations

import contextlib
import re
from dataclasses import dataclass, field

from defusedxml import ElementTree as SafeET
from defusedxml.common import DefusedXmlException

BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL"
BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI"
DC_NS = "http://www.omg.org/spec/DD/20100524/DC"
HUB_NS = "https://schemas.al-ayuni.com/process-hub/bpmn/1.0"
_OLD_NS = "https://schemas.al-ayuni.com/xcore/bpmn/1.0"  # models and exports made before v3.13
MAX_BPMN_BYTES = 2 * 1024 * 1024
# children of a process that are not part of the flow
NON_NODES = {
    "sequenceFlow",
    "laneSet",
    "documentation",
    "extensionElements",
    "textAnnotation",
    "association",
    "dataObject",
    "dataObjectReference",
    "dataStoreReference",
    "group",
}
TASK_TYPES = {
    "task",
    "userTask",
    "serviceTask",
    "manualTask",
    "scriptTask",
    "businessRuleTask",
    "sendTask",
    "receiveTask",
    "callActivity",
}


def modernise(xml: str) -> str:
    """A model saved or exported before v3.13 carries its details under the former namespace: use today's."""
    if _OLD_NS in xml:
        xml = xml.replace(_OLD_NS, HUB_NS).replace("xmlns:xcore=", "xmlns:hub=")
        xml = re.sub(r"<(/?)xcore:", r"<\1hub:", xml)
    xml = xml.replace('"http://al-ayuni.com/xcore"', '"http://al-ayuni.com/process-hub"')
    return re.sub(r'exporter="X-Core[^"]*"', 'exporter="Business Process Hub"', xml)


SUB_PROCESS_TYPES = ("subProcess", "transaction", "adHocSubProcess")


def _is_flow_node(tag: str) -> bool:
    return tag in TASK_TYPES or tag.endswith(("Event", "Gateway")) or tag in SUB_PROCESS_TYPES


class BpmnError(ValueError):
    pass


@dataclass
class ParsedTask:
    task_id: str
    name: str
    bpmn_type: str
    lane: str = ""
    parent_task: str = ""
    parent_name: str = ""
    order: int = 0


@dataclass
class ParsedModel:
    process_name: str = ""
    lanes: list[str] = field(default_factory=list)
    tasks: list[ParsedTask] = field(default_factory=list)
    sub_processes: dict[str, str] = field(default_factory=dict)


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def l4_sub_processes(root) -> dict:
    """
    {id: element} of the sub-processes that are L4 activities, with their L5 tasks drawn inside: they carry
    hub:activity, which the Process Hub writes on every activity. A sub-process without it that already has steps groups
    L4 activities (an imported or hand-drawn model): the tasks inside it are activities themselves.
    """
    found: dict = {}
    inside: set = set()
    for el in root.iter():
        if _local(el.tag) not in SUB_PROCESS_TYPES or not el.get("id") or el in inside:
            continue
        if el.find(f"{{{BPMN_NS}}}extensionElements/{{{HUB_NS}}}activity") is not None:
            found[el.get("id")] = el
            inside.update(c for c in el.iter() if c is not el)  # a step of the activity, not an activity
    return found


def activity_type(el) -> str:
    """The BPMN type of an L4 activity; drawn as a sub-process it keeps its own type in hub:activity."""
    kind = _local(el.tag)
    if kind in SUB_PROCESS_TYPES:
        meta = el.find(f"{{{BPMN_NS}}}extensionElements/{{{HUB_NS}}}activity")
        own = meta.get("taskType", "") if meta is not None else ""
        return own if own in TASK_TYPES else "subProcess"
    return kind


def positions(root) -> dict[str, tuple[float, float]]:
    """Position of each shape, used to order parallel branches top-to-bottom / left-to-right."""
    pos: dict[str, tuple[float, float]] = {}
    for shape in root.iter(f"{{{BPMNDI_NS}}}BPMNShape"):
        bounds = shape.find(f"{{{DC_NS}}}Bounds")
        if bounds is not None:
            with contextlib.suppress(ValueError):
                pos[shape.get("bpmnElement", "")] = (float(bounds.get("x", 0)), float(bounds.get("y", 0)))
    return pos


def flow_order(container, pos: dict[str, tuple[float, float]]) -> list:
    """The flow nodes of a process or sub-process in the order the work flows, from the start event."""
    place = lambda node_id: pos.get(node_id, (1e9, 1e9))  # noqa: E731
    nodes = {c.get("id", ""): c for c in container if _is_flow_node(_local(c.tag)) and c.get("id")}
    succ: dict[str, list[str]] = {k: [] for k in nodes}
    preds: dict[str, set[str]] = {k: set() for k in nodes}
    for flow in container:
        if _local(flow.tag) == "sequenceFlow":
            src, tgt = flow.get("sourceRef", ""), flow.get("targetRef", "")
            if src in nodes and tgt in nodes:
                succ[src].append(tgt)
                preds[tgt].add(src)
    starts = [k for k, n in nodes.items() if _local(n.tag) == "startEvent"] or [k for k in nodes if not preds[k]]
    seen: set[str] = set()
    ordered: list = []

    def visit(node_id: str):
        stack = [node_id]
        deferred: list[str] = []
        while stack or deferred:
            if not stack:
                current = deferred.pop(0)
            else:
                current = stack.pop()
                # a joining gateway waits until every branch that leads to it has been numbered
                if (
                    current not in seen
                    and _local(nodes[current].tag).endswith("Gateway")
                    and len(preds[current]) > 1
                    and not preds[current] <= seen
                    and (stack or deferred)
                ):
                    if current not in deferred:
                        deferred.append(current)
                    continue
            if current in seen:
                continue
            seen.add(current)
            ordered.append(nodes[current])
            # depth first, the upper / left-most branch first
            stack.extend(sorted(succ[current], key=place, reverse=True))

    for start in sorted(starts, key=place):
        visit(start)
    for rest in sorted(nodes, key=place):  # anything not reachable from a start event
        visit(rest)
    return ordered


def _pools_as_roles(root, pools: dict[str, str]) -> dict[str, str]:
    """{process id: name of its pool} where several pools have steps but no swimlanes: there each pool is a role."""
    processes = root.findall(f"{{{BPMN_NS}}}process")
    if sum(1 for p in processes if any(_is_flow_node(_local(c.tag)) for c in p)) < 2:
        return {}
    bare = [p for p in processes if p.find(f"{{{BPMN_NS}}}laneSet/{{{BPMN_NS}}}lane") is None]
    return {p.get("id", ""): pools[p.get("id")] for p in bare if pools.get(p.get("id"))}


def parse(xml: str) -> ParsedModel:
    if not xml or not xml.strip():
        raise BpmnError("The BPMN model is empty.")
    if len(xml.encode("utf-8")) > MAX_BPMN_BYTES:
        raise BpmnError("The BPMN model is larger than 2 MB.")
    try:
        root = SafeET.fromstring(modernise(xml).encode("utf-8"), forbid_dtd=True)
    except DefusedXmlException as exc:
        raise BpmnError("The BPMN file contains forbidden XML constructs.") from exc
    except SafeET.ParseError as exc:  # type: ignore[attr-defined]
        raise BpmnError(f"The BPMN file is not well-formed XML: {exc}") from exc
    if root.tag != f"{{{BPMN_NS}}}definitions":
        raise BpmnError("Root element must be bpmn:definitions (BPMN 2.0).")

    model = ParsedModel()
    lane_of: dict[str, str] = {}
    steps = {n for sub in l4_sub_processes(root).values() for n in sub.iter() if n is not sub}
    for lane in root.iter(f"{{{BPMN_NS}}}lane"):
        if lane in steps:  # a swimlane of the L5 tasks inside an activity
            continue
        name = (lane.get("name") or lane.get("id") or "").strip()
        mine = {(ref.text or "").strip() for ref in lane.findall(f"{{{BPMN_NS}}}flowNodeRef")}
        parts = [x for x in lane.iter(f"{{{BPMN_NS}}}lane") if x is not lane]
        # a lane that only groups others (“Finance” around “AP Clerk” and “AP Manager”) is not a role
        if not parts or mine - {(r.text or "").strip() for x in parts for r in x.findall(f"{{{BPMN_NS}}}flowNodeRef")}:
            model.lanes.append(name)
        lane_of |= dict.fromkeys(mine - {""}, name)
    pools = {p.get("processRef"): (p.get("name") or "").strip() for p in root.iter(f"{{{BPMN_NS}}}participant") if p.get("processRef")}
    if pools:
        model.process_name = next(iter(pools.values()))
    pool_role = _pools_as_roles(root, pools)
    model.lanes += [name for name in pool_role.values() if name not in model.lanes]

    pos = positions(root)
    l4_subs = l4_sub_processes(root)
    counter = 0

    def walk(container, parent_id: str = "", parent_name: str = "", parent_lane: str = ""):
        """Number the activities in the order the work flows: from the start event along the sequence flows."""
        nonlocal counter
        for child in flow_order(container, pos):
            current = child.get("id")
            kind = _local(child.tag)
            lane = lane_of.get(current, parent_lane)
            is_l4 = current in l4_subs or not any(_is_flow_node(_local(c.tag)) for c in child)
            if kind in SUB_PROCESS_TYPES and not is_l4:
                name = child.get("name", current)
                model.sub_processes[current] = name
                walk(child, current, name, lane)
            elif kind in TASK_TYPES or kind in SUB_PROCESS_TYPES:
                counter += 1
                model.tasks.append(
                    ParsedTask(
                        task_id=current,
                        name=" ".join((child.get("name") or current).split()),  # tools break long names into lines
                        bpmn_type=activity_type(child),
                        lane=lane,
                        parent_task=parent_id,
                        parent_name=parent_name,
                        order=counter,
                    )
                )

    for process in root.findall(f"{{{BPMN_NS}}}process"):
        walk(process, parent_lane=pool_role.get(process.get("id", ""), ""))
    if not model.tasks:
        raise BpmnError("The model has no activities (tasks).")
    ids = [t.task_id for t in model.tasks]
    if len(ids) != len(set(ids)):
        raise BpmnError("Activity ids must be unique inside a model.")
    return model
