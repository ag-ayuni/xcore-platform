"""
Safe BPMN 2.0 parsing. defusedxml blocks XXE, entity expansion and external DTDs —
never parse user-supplied XML with the standard library directly.
"""

from __future__ import annotations

import contextlib
from dataclasses import dataclass, field

from defusedxml import ElementTree as SafeET
from defusedxml.common import DefusedXmlException

BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL"
BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI"
DC_NS = "http://www.omg.org/spec/DD/20100524/DC"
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


def _is_flow_node(tag: str) -> bool:
    return tag in TASK_TYPES or tag.endswith(("Event", "Gateway")) or tag in ("subProcess", "transaction", "adHocSubProcess")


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


def parse(xml: str) -> ParsedModel:
    if not xml or not xml.strip():
        raise BpmnError("The BPMN model is empty.")
    if len(xml.encode("utf-8")) > MAX_BPMN_BYTES:
        raise BpmnError("The BPMN model is larger than 2 MB.")
    try:
        root = SafeET.fromstring(xml.encode("utf-8"), forbid_dtd=True)
    except DefusedXmlException as exc:
        raise BpmnError("The BPMN file contains forbidden XML constructs.") from exc
    except SafeET.ParseError as exc:  # type: ignore[attr-defined]
        raise BpmnError(f"The BPMN file is not well-formed XML: {exc}") from exc
    if root.tag != f"{{{BPMN_NS}}}definitions":
        raise BpmnError("Root element must be bpmn:definitions (BPMN 2.0).")

    model = ParsedModel()
    lane_of: dict[str, str] = {}
    for lane in root.iter(f"{{{BPMN_NS}}}lane"):
        name = (lane.get("name") or lane.get("id") or "").strip()
        model.lanes.append(name)
        for ref in lane.findall(f"{{{BPMN_NS}}}flowNodeRef"):
            if ref.text:
                lane_of[ref.text.strip()] = name
    participant = root.find(f".//{{{BPMN_NS}}}participant")
    if participant is not None:
        model.process_name = participant.get("name", "")

    # position of each shape, used to order parallel branches top-to-bottom / left-to-right
    pos: dict[str, tuple[float, float]] = {}
    for shape in root.iter(f"{{{BPMNDI_NS}}}BPMNShape"):
        bounds = shape.find(f"{{{DC_NS}}}Bounds")
        if bounds is not None:
            with contextlib.suppress(ValueError):
                pos[shape.get("bpmnElement", "")] = (float(bounds.get("x", 0)), float(bounds.get("y", 0)))

    def place(node_id: str) -> tuple[float, float]:
        return pos.get(node_id, (1e9, 1e9))

    counter = 0

    def walk(container, parent_id: str = "", parent_name: str = "", parent_lane: str = ""):
        """Number the activities in the order the work flows: from the start event along the sequence flows."""
        nonlocal counter
        nodes = {c.get("id", ""): c for c in container if _local(c.tag) not in NON_NODES and c.get("id")}
        succ: dict[str, list[str]] = {k: [] for k in nodes}
        incoming: dict[str, int] = dict.fromkeys(nodes, 0)
        for flow in container:
            if _local(flow.tag) == "sequenceFlow":
                src, tgt = flow.get("sourceRef", ""), flow.get("targetRef", "")
                if src in nodes and tgt in nodes:
                    succ[src].append(tgt)
                    incoming[tgt] += 1
        starts = [k for k, n in nodes.items() if _local(n.tag) == "startEvent"] or [k for k in nodes if not incoming[k]]
        seen: set[str] = set()

        preds: dict[str, set[str]] = {k: set() for k in nodes}
        for src, targets in succ.items():
            for t in targets:
                preds[t].add(src)

        def visit(node_id: str):
            nonlocal counter
            stack = [node_id]
            deferred: list[str] = []
            while stack or deferred:
                if not stack:
                    stack.append(deferred.pop(0))
                    current = stack.pop()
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
                child = nodes[current]
                kind = _local(child.tag)
                if kind in ("subProcess", "transaction", "adHocSubProcess") and not any(_is_flow_node(_local(c.tag)) for c in child):
                    kind = "subProcess_collapsed"
                if kind in ("subProcess", "transaction", "adHocSubProcess"):
                    name = child.get("name", current)
                    model.sub_processes[current] = name
                    walk(child, current, name, lane_of.get(current, parent_lane))
                elif kind in TASK_TYPES or kind == "subProcess_collapsed":
                    kind = "subProcess" if kind == "subProcess_collapsed" else kind
                    counter += 1
                    model.tasks.append(
                        ParsedTask(
                            task_id=current,
                            name=(child.get("name") or current).strip(),
                            bpmn_type=kind,
                            lane=lane_of.get(current, parent_lane),
                            parent_task=parent_id,
                            parent_name=parent_name,
                            order=counter,
                        )
                    )
                # depth first, the upper / left-most branch first
                stack.extend(sorted(succ[current], key=place, reverse=True))

        for start in sorted(starts, key=place):
            visit(start)
        for rest in sorted(nodes, key=place):  # anything not reachable from a start event
            visit(rest)

    for process in root.findall(f"{{{BPMN_NS}}}process"):
        walk(process)
    if not model.tasks:
        raise BpmnError("The model has no activities (tasks).")
    ids = [t.task_id for t in model.tasks]
    if len(ids) != len(set(ids)):
        raise BpmnError("Activity ids must be unique inside a model.")
    return model
