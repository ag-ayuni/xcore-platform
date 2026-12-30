"""SOP generation (Word) for a process."""

import base64
import io

import pytest
from docx import Document


def _png() -> str:
    """A valid 2×2 white PNG."""
    import struct
    import zlib

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + b"\xff\xff\xff" * 2 for _ in range(2))
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    return base64.b64encode(png).decode()


PNG = _png()


@pytest.mark.django_db
def test_sop_word_document(viewer):
    r = viewer.post("/api/v1/processes/nodes/ACM-FIN-13-097/sop/", {"diagram_png": f"data:image/png;base64,{PNG}"}, format="json")
    assert r.status_code == 200, r.content[:300]
    assert r["Content-Type"].startswith("application/vnd.openxmlformats-officedocument.wordprocessingml")
    assert 'filename="SOP-ACM-FIN-13-097_' in r["Content-Disposition"]
    doc = Document(io.BytesIO(r.content))
    text = "\n".join(p.text for p in doc.paragraphs)
    for heading in (
        "1. Purpose",
        "2. Scope",
        "3. Definitions and abbreviations",
        "4. References",
        "5. Responsibility and authority",
        "6. Process overview",
        "7. Procedure",
        "8. Controls and risks",
        "9. Exceptions and escalation",
        "10. Performance measures",
        "11. Records",
        "12. Review and change of this SOP",
    ):
        assert heading in text
    assert "7.1 Register the IPC notification" in text
    cells = " ".join(c.text for t in doc.tables for row in t.rows for c in row.cells)
    assert "Working days from notification to accounting" in cells  # the KPI
    assert "Retrieve the IPC notification" in cells  # an L5 task
    assert len(doc.inline_shapes) >= 1  # the diagram


@pytest.mark.django_db
def test_sop_rules(viewer):
    assert viewer.post("/api/v1/processes/nodes/ACM/sop/", {}, format="json").status_code == 409
    for junk in ("aGVsbG8=", base64.b64encode(b"\x89PNG\r\n\x1a\nbroken").decode()):
        bad = viewer.post("/api/v1/processes/nodes/ACM-FIN-13-097/sop/", {"diagram_png": f"data:image/png;base64,{junk}"}, format="json")
        assert bad.status_code == 409 and bad.json()["error"]["code"] == "bad_image"
    lean = viewer.post("/api/v1/processes/nodes/ACM-FIN-13-097/sop/", {"include_tasks": False}, format="json")
    assert lean.status_code == 200
    cells = " ".join(c.text for t in Document(io.BytesIO(lean.content)).tables for row in t.rows for c in row.cells)
    assert "Retrieve the IPC notification" not in cells


@pytest.mark.django_db
def test_sop_with_the_diagrams_of_both_levels(viewer):
    """The browser sends the diagrams as files: one page each, activities first, then the parts of the tasks."""
    from django.core.files.uploadedfile import SimpleUploadedFile

    png = base64.b64decode(PNG)
    files = {
        "diagram_l4": SimpleUploadedFile("a.png", png),
        "diagram_l5": [SimpleUploadedFile("b.png", png), SimpleUploadedFile("c.png", png)],
        "include_tasks": "false",
    }
    r = viewer.post("/api/v1/processes/nodes/PRO-SCM-15-028/sop/", files, format="multipart")
    assert r.status_code == 200, r.content[:300]
    doc = Document(io.BytesIO(r.content))
    titles = [p.text for p in doc.paragraphs if p.text.startswith("Process diagram")]
    assert titles == [
        "Process diagram: activities",
        "Process diagram: tasks (part 1 of 2)",
        "Process diagram: tasks (part 2 of 2)",
    ]
    assert len(doc.inline_shapes) == 4  # and the logo on the cover
    bad = viewer.post("/api/v1/processes/nodes/PRO-SCM-15-028/sop/", {"diagram_l5": SimpleUploadedFile("b.png", b"no")}, format="multipart")
    assert bad.status_code == 409


def _text(doc) -> str:
    return "\n".join([p.text for p in doc.paragraphs] + [c.text for t in doc.tables for row in t.rows for c in row.cells])


def _sop(client, code, **data) -> tuple[Document, str]:
    r = client.post(f"/api/v1/processes/nodes/{code}/sop/", data, format="json")
    assert r.status_code == 200, r.content[:300]
    return Document(io.BytesIO(r.content)), r["Content-Disposition"]


@pytest.mark.django_db
def test_every_modelled_process_has_a_procedure_that_can_be_followed(viewer):
    """Each step says who does it and what comes next, and every step it points to exists."""
    import re

    from apps.processes.models import ProcessNode

    codes = list(ProcessNode.objects.filter(level=3, versions__isnull=False).distinct().values_list("code", flat=True))
    assert len(codes) >= 10
    for code in codes:
        doc, _ = _sop(viewer, code)
        heads = [p.text for p in doc.paragraphs if p.style.name == "Heading 2"]
        lines = [p.text for p in doc.paragraphs]
        assert heads, code
        assert [int(h.split()[0][2:]) for h in heads] == list(range(1, len(heads) + 1)), code
        said = sum(1 for x in lines if x.startswith(("Next:", "Decision:")))
        assert said == len(heads), (code, said, len(heads))
        for x in lines:
            for target in re.findall(r"go to (7\.\d+ .+?)\.(?:\s|$)", x, re.I):
                assert target in heads, (code, target)
        assert any("the procedure ends" in x.lower() for x in lines), code


@pytest.mark.django_db
def test_a_draft_says_so_and_an_approved_sop_carries_its_approval(viewer):
    from django.utils import timezone

    from apps.processes import services
    from apps.processes.models import ProcessNode, ProcessVersion

    node = ProcessNode.objects.get(code="ACM-FIN-13-095")
    doc, name = _sop(viewer, node.code, classification="Internal")
    assert "Draft, not approved. Do not use it for work." in _text(doc) and "_DRAFT.docx" in name
    foot = doc.sections[0].footer.paragraphs[0].text
    assert foot.startswith("Internal · Printed copies are not controlled") and " of " in foot
    v = services.working_version(node)
    v.status, v.approved_at, v.approved_by = ProcessVersion.Status.APPROVED, timezone.now(), "Someone"
    v.save()
    doc, name = _sop(viewer, node.code)
    head = " ".join(c.text for c in doc.sections[0].header.tables[0].rows[0].cells)
    assert "Approved" in head and "DRAFT" not in head and "DRAFT" not in name
    assert "Draft, not approved" not in _text(doc)


@pytest.mark.django_db
def test_nothing_is_made_up_and_the_gaps_are_listed(viewer):
    from apps.processes.models import ProcessNode

    node = ProcessNode.objects.get(code="ACM-FIN-13-095")
    ProcessNode.objects.filter(pk=node.pk).update(owner="", policies="", scope_exclusion="In: the invoice. Out: the payment.")
    doc, _ = _sop(viewer, node.code)
    text = _text(doc)
    assert "To be completed" in text and "Not included" in text and "The payment" in text
    gaps = viewer.get(f"/api/v1/processes/nodes/{node.code}/sop-check/").json()["gaps"]
    said = " ".join(g["what"] for g in gaps)
    assert "the process owner" in said and "the policies" in said and "not approved" in said
    assert viewer.get("/api/v1/processes/nodes/ACM/sop-check/").status_code == 409


def test_what_comes_next_follows_joins_waits_and_ends():
    from apps.processes.bpmn_meta import next_steps

    xml = """<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="x">
    <bpmn:process id="P"><bpmn:startEvent id="s"/><bpmn:userTask id="a" name="Check"/><bpmn:exclusiveGateway id="g" name="Fine?"/>
    <bpmn:exclusiveGateway id="j"/><bpmn:intermediateCatchEvent id="w" name="Two days"/><bpmn:userTask id="b" name="Pay"/>
    <bpmn:endEvent id="e" name="Paid"/>
    <bpmn:sequenceFlow id="1" sourceRef="s" targetRef="j"/><bpmn:sequenceFlow id="2" sourceRef="j" targetRef="a"/>
    <bpmn:sequenceFlow id="3" sourceRef="a" targetRef="g"/><bpmn:sequenceFlow id="4" name="Yes" sourceRef="g" targetRef="b"/>
    <bpmn:sequenceFlow id="5" name="No" sourceRef="g" targetRef="w"/><bpmn:sequenceFlow id="6" sourceRef="w" targetRef="j"/>
    <bpmn:sequenceFlow id="7" sourceRef="b" targetRef="e"/></bpmn:process></bpmn:definitions>"""
    row = next_steps(xml)
    assert row["a"]["question"] == "Fine?"
    assert [(p["label"], p["to"], p["via"]) for p in row["a"]["paths"]] == [("Yes", "b", []), ("No", "a", ["Two days"])]
    assert row["b"]["paths"] == [{"label": "", "to": "", "end": "Paid", "via": []}]


def test_repeated_facts_of_imported_models_stay_out_of_the_description():
    from apps.processes.sop import _what

    assert (
        _what("(3) Put the segment on the order.\nSteps: Add · Set\nRole: Buyer\nTypical duration: mins") == "Put the segment on the order."
    )
    assert _what("Check (3) copies.") == "Check (3) copies."


def test_abbreviations_are_explained_or_reported():
    from apps.processes.sop import _abbreviations

    known, unknown = _abbreviations(["Issue the technical comparison sheet (TCS) within DoA; send the QXZ and the GRN"])
    assert dict(known)["TCS"] == "Technical comparison sheet" and {"DOA", "GRN"} <= dict(known).keys()
    assert unknown == ["QXZ"]
