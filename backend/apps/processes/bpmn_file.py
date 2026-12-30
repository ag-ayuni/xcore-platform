"""
Reading model files as other tools write them: any encoding, any namespace prefix, with or without a diagram, one or
several pools. The result is always a UTF-8 BPMN 2.0 model that can be drawn, and notes on what to check.
"""

from __future__ import annotations

import re

from defusedxml import ElementTree as SafeET
from defusedxml.common import DefusedXmlException

from . import bpmn
from .bpmn import BPMN_NS, MAX_BPMN_BYTES, BpmnError

DECLARATION = re.compile(r"^\s*<\?xml[^>]*\?>\s*", re.I)
# what people try to import, by the name of its first element
OTHER_FORMATS = {
    "mxfile": "a draw.io drawing. In draw.io use a BPMN tool instead, or export the drawing as Visio (.vsdx)",
    "mxgraphmodel": "a draw.io drawing. Export the drawing as Visio (.vsdx)",
    "package": "an XPDL file. Export the model as BPMN 2.0",
    "aml": "an ARIS export (AML). Export the model as BPMN 2.0",
    "html": "a web page, not a model. Download the .bpmn file itself",
    "svg": "a picture of a model. Export the model as BPMN 2.0",
    "visiodocument": "an old Visio file. Save the drawing as .vsdx",
    "xmi": "a UML file. Export the model as BPMN 2.0",
}


def to_text(data: bytes) -> str:
    """The text of an XML file, by its byte order mark or its declaration; the declaration then says UTF-8."""
    if not data.strip():
        raise BpmnError("The file is empty.")
    if data[:2] == b"PK":
        raise BpmnError("This is a zip or Office file, not a BPMN model. Visio drawings need the extension .vsdx.")
    if data[:3] == b"\xef\xbb\xbf":
        encoding = "utf-8-sig"
    elif data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        encoding = "utf-16"
    elif data[:4] == b"<\x00?\x00":
        encoding = "utf-16-le"
    elif data[:4] == b"\x00<\x00?":
        encoding = "utf-16-be"
    else:
        named = re.search(rb"<\?xml[^>]*encoding\s*=\s*[\"']([A-Za-z0-9._-]+)", data[:300])
        encoding = named.group(1).decode() if named else "utf-8"
        if encoding.lower().startswith("utf-16"):
            encoding = "utf-8"  # the text says so, the bytes do not
    try:
        text = data.decode(encoding)
    except (LookupError, UnicodeDecodeError) as exc:
        raise BpmnError(f"The characters of the file cannot be read as {encoding}. Export it again as UTF-8.") from exc
    return tidy(text)


def tidy(xml: str) -> str:
    """No byte order mark or blank lines before the XML, and a declaration that fits how it is stored."""
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + DECLARATION.sub("", xml.lstrip("\ufeff \t\r\n"), count=1)


def prepare(xml: str) -> tuple[str, bool]:
    """
    A model ready to be stored and drawn: (xml, whether a diagram had to be made). Raises BpmnError with a message for
    the user.
    """
    from . import layout
    from .bpmn_meta import _root, _text

    xml = tidy(xml)
    if len(xml.encode("utf-8")) > MAX_BPMN_BYTES:
        raise BpmnError("The BPMN model is larger than 2 MB.")
    try:
        first = SafeET.fromstring(xml.encode("utf-8"), forbid_dtd=True)
    except DefusedXmlException as exc:
        raise BpmnError("The BPMN file contains forbidden XML constructs.") from exc
    except SafeET.ParseError as exc:  # type: ignore[attr-defined]
        raise BpmnError(f"The BPMN file is not well-formed XML: {exc}. It may be cut off; export it again.") from exc
    name = first.tag.rsplit("}", 1)[-1]
    if first.tag != f"{{{BPMN_NS}}}definitions":
        if known := OTHER_FORMATS.get(name.lower()):
            raise BpmnError(f"This is {known}.")
        raise BpmnError(f"This is not a BPMN 2.0 file (its root is “{name}”, not bpmn:definitions).")
    bpmn.parse(xml)
    if layout.is_drawn(first):
        return xml, False
    root = _root(xml)
    layout.draw(root)
    return _text(root), True


def read(data: bytes, name: str = "Model") -> dict:
    """One page as the Visio import gives it: {name, bpmn_xml, tasks, lanes, flows, notes}."""
    xml, made = prepare(to_text(data))
    model = bpmn.parse(xml)
    root = SafeET.fromstring(xml.encode("utf-8"), forbid_dtd=True)
    B = f"{{{BPMN_NS}}}"
    notes = []
    if made:
        notes.append("The file has no complete diagram, so one was drawn. Move the steps on the Model tab if you like.")
    filled = [p for p in root.findall(f"{B}process") if any(bpmn._is_flow_node(c.tag.rsplit("}", 1)[-1]) for c in p)]  # noqa: SLF001
    if len(filled) > 1:
        notes.append(f"The file has {len(filled)} pools with steps. All their activities are imported, numbered pool by pool.")
    if homeless := [t for t in model.tasks if not t.lane]:
        n = len(homeless)
        some = "No activity has" if n == len(model.tasks) else "1 activity has no" if n == 1 else f"{n} activities have no"
        notes.append(f"{some} {'a ' if some.startswith('No') else ''}swimlane. Give each a role after the import.")
    if unnamed := [t for t in model.tasks if t.name == t.task_id]:
        some = "1 activity has" if len(unnamed) == 1 else f"{len(unnamed)} activities have"
        notes.append(f"{some} no name; the technical ID is shown instead.")
    if model.sub_processes:
        notes.append(f"Sub-processes are kept as frames around their activities: {', '.join(model.sub_processes.values())}.")
    if not any(True for _ in root.iter(f"{B}startEvent")) or not any(True for _ in root.iter(f"{B}endEvent")):
        notes.append("The model has no start or no end event.")
    return {
        "name": name,
        "bpmn_xml": xml,
        "tasks": len(model.tasks),
        "lanes": len({x.lower() for x in model.lanes}),
        "flows": sum(len(p.findall(f"{B}sequenceFlow")) for p in filled),
        "notes": notes,
    }
