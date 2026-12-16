"""
Activity (L4) and task (L5) metadata inside BPMN 2.0 files.

Follows the BPMN 2.0 extension mechanism (OMG BPMN 2.0.2, §8.2.3): human-readable text goes in
``bpmn:documentation``; structured attributes go in ``bpmn:extensionElements`` under X-Core's own namespace, so
any compliant tool (bpmn.io, Camunda Modeler, ARIS, Signavio) opens the file and simply keeps what it does not know.

    <bpmn:userTask id="T-030-02" name="Release purchase order">
      <bpmn:documentation>Release the purchase order automatically at the agreed rate.</bpmn:documentation>
      <bpmn:extensionElements>
        <xcore:activity sequence="02" role="Buyer" system="Oracle Fusion Procurement" sla="Same day"
                        input="Confirmed award" output="Released PO" controlPoint="Control: …"/>
        <xcore:task sequence="02.01" performer="Buyer" systemScreen="Fusion > Purchase Orders">Verify the rate</xcore:task>
      </bpmn:extensionElements>
    </bpmn:userTask>

``enrich`` writes the metadata into a model — every save of a working draft, so the model always carries the
activity details and L5 tasks — and ``read`` gets it back when the model is edited or a file is imported.
"""

from __future__ import annotations

import io
from xml.etree import ElementTree as ET  # noqa: S405 — only used to *serialise* trees parsed by defusedxml

from defusedxml import ElementTree as SafeET

from .bpmn import BPMN_NS, TASK_TYPES, BpmnError

XCORE_NS = "https://schemas.al-ayuni.com/xcore/bpmn/1.0"
_B = f"{{{BPMN_NS}}}"
_X = f"{{{XCORE_NS}}}"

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
    """Remove X-Core documentation / extension content written by an earlier export."""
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


def enrich(xml: str, process, activities: list, sequence: dict[int, str]) -> str:
    """Return the model with documentation and xcore:* metadata for the process, its activities and tasks."""
    data = xml.encode("utf-8")
    try:
        root = SafeET.fromstring(data, forbid_dtd=True)
    except Exception as exc:  # noqa: BLE001
        raise BpmnError("The stored model is not valid XML.") from exc
    for prefix, uri in _namespaces(data).items():
        if prefix and prefix != "xcore":
            ET.register_namespace(prefix, uri)
    ET.register_namespace("xcore", XCORE_NS)

    by_id = {a.task_id: a for a in activities}
    _draw_details(root, by_id)
    for proc in root.iter(f"{_B}process"):
        _strip_ours(proc)
        _set_documentation(proc, process.description)
        ET.SubElement(_extension(proc), f"{_X}process", _attrs({x: getattr(process, f, "") for f, x in PROCESS_ATTRS.items()}))
        break
    for el in root.iter():
        kind = el.tag.rsplit("}", 1)[-1]
        if kind not in TASK_TYPES:
            continue
        act = by_id.get(el.get("id", ""))
        if act is None:
            continue
        _strip_ours(el)
        _set_documentation(el, act.description)
        ext = _extension(el)
        values = {x: getattr(act, f, "") for f, x in ACTIVITY_ATTRS.items() if f not in ("sequence", "handoff_to")}
        values["sequence"] = sequence.get(act.pk, "")
        values["handoffTo"] = act.handoff_to.code if act.handoff_to_id else ""
        ET.SubElement(ext, f"{_X}activity", _attrs(values))
        for t in act.tasks.all():
            tv = {x: getattr(t, f, "") for f, x in TASK_ATTRS.items() if f != "sequence"}
            tv["sequence"] = f"{sequence.get(act.pk, '00')}.{t.order:02d}"
            node = ET.SubElement(ext, f"{_X}task", _attrs(tv))
            node.text = t.description
    body = ET.tostring(root, encoding="unicode")
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + body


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
        act = by_id.get(el.get("id", "")) if el.tag.rsplit("}", 1)[-1] in TASK_TYPES else None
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


def rename_lane(xml: str, old: str, new: str) -> str:
    """Rename a swimlane in a model (same element, new name)."""
    data = xml.encode("utf-8")
    root = SafeET.fromstring(data, forbid_dtd=True)
    for prefix, uri in _namespaces(data).items():
        if prefix:
            ET.register_namespace(prefix, uri)
    changed = False
    for lane in root.iter(f"{_B}lane"):
        if " ".join((lane.get("name") or "").split()).lower() == " ".join(old.split()).lower():
            lane.set("name", new)
            changed = True
    if not changed:
        return xml
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")


def read(xml: str) -> dict[str, dict]:
    """{task_id: {"documentation": str, "activity": {field: value}, "tasks": [{field: value}]}} from a model."""
    try:
        root = SafeET.fromstring(xml.encode("utf-8"), forbid_dtd=True)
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
    for el in root.iter():
        kind = el.tag.rsplit("}", 1)[-1]
        if kind not in TASK_TYPES or not el.get("id"):
            continue
        doc = el.find(f"{_B}documentation")
        item: dict = {"documentation": (doc.text or "").strip() if doc is not None else "", "activity": {}, "tasks": []}
        ext = el.find(f"{_B}extensionElements")
        if ext is not None:
            a = ext.find(f"{_X}activity")
            if a is not None:
                item["activity"] = {back_a[k]: v for k, v in a.attrib.items() if k in back_a}
            for i, t in enumerate(ext.findall(f"{_X}task"), start=1):
                rec = {back_t[k]: v for k, v in t.attrib.items() if k in back_t}
                rec["description"] = (t.text or "").strip()
                seq = rec.pop("sequence", "")
                tail = seq.rsplit(".", 1)[-1]
                rec["order"] = int(tail) if tail.isdigit() else i
                for flag in ("is_control", "may_wait"):
                    rec[flag] = str(rec.get(flag, "")).lower() == "true"
                item["tasks"].append(rec)
        for key, value in _standard_details(el, index, flows_from).items():
            if key == "documentation":
                item["documentation"] = item["documentation"] or value
            elif key in DIAGRAM_FIELDS:
                item["activity"][key] = value  # what the diagram shows wins over the stored attribute
            else:
                item["activity"].setdefault(key, value)
        if item["documentation"] or item["activity"] or item["tasks"]:
            out[el.get("id")] = item
    return out


def _standard_details(el, index: dict, flows_from: dict) -> dict:
    """
    Details any BPMN tool can draw, read when the file has no X-Core metadata: data objects / stores flowing
    in and out of the activity (input / output), a text annotation attached to it (description) and a named
    exclusive gateway right after it (decision question and its labelled exits).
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
        if node is not None and node.tag == f"{_B}textAnnotation":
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
        exits = [
            f"{(f2.get('name') or 'Path').strip()} → {name_of(f2.get('targetRef', '')) or f2.get('targetRef', '')}"
            for f2 in flows_from.get(gw.get("id"), [])
        ]
        if exits:
            found["decision_exits"] = "; ".join(exits)[:250]
        break
    return found
