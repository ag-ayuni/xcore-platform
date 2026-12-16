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
        "5. Roles and responsibilities",
        "7. Procedure",
        "9. Performance measures",
        "11. Revision history",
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
