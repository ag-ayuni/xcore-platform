"""SOP templates, built in and uploaded."""

import io
import re
import zipfile

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from docx import Document

from apps.processes import word_template
from apps.processes.models import DocumentTemplate, ProcessNode

NODES = "/api/v1/processes/nodes"
TEMPLATES = "/api/v1/processes/templates"
AP = "ACM-FIN-13-095"
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360606060000000050001a5f645400000000049454e44ae426082"
)


def everything(doc) -> str:
    parts = [doc.element.body]
    for s in doc.sections:
        parts += [s.header._element, s.footer._element]
    return "\n".join("".join(t.text or "" for t in p.iter(word_template.qn("w:t"))) for r in parts for p in r.iter(word_template.qn("w:p")))


def sop(client, code=AP, **data):
    r = client.post(f"{NODES}/{code}/sop/", data, format="json")
    assert r.status_code == 200, r.content[:300]
    return Document(io.BytesIO(r.content)), r["Content-Disposition"]


def blob(doc) -> bytes:
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def company_template() -> bytes:
    """As a person makes it in Word: its own words, and a placeholder cut into pieces by formatting."""
    doc = Document()
    p = doc.add_paragraph("Title: {{proc")
    p.add_run("ess_").bold = True
    p.add_run("name}} (v{{version}})")
    doc.sections[0].header.paragraphs[0].text = "{{ SOP_Number }} / {{status}}"
    doc.add_table(1, 1).rows[0].cells[0].text = "Owner: {{process_owner}}"
    doc.add_paragraph("4. How it is done", style="Heading 1")
    doc.add_paragraph("{{procedure}}")
    doc.add_paragraph("{{diagram_l4}}")
    doc.add_paragraph("Company text after the steps")
    return blob(doc)


def upload(client, content=None, name="Company SOP", file_name="company.docx", **more):
    f = SimpleUploadedFile(file_name, company_template() if content is None else content)
    return client.post(f"{TEMPLATES}/", {"name": name, "file": f, **more}, format="multipart")


@pytest.mark.django_db
def test_the_built_in_templates_differ_and_number_their_steps_correctly(viewer):
    ids = [t["id"] for t in viewer.get(f"{TEMPLATES}/choices/").json()["templates"]]
    assert ids == ["full", "short", "work_instruction"]
    sizes = {}
    for layout, section, name in (("full", 7, "SOP-"), ("short", 4, "SOP-"), ("work_instruction", 2, "WI-")):
        doc, disposition = sop(viewer, template=layout)
        text = everything(doc)
        assert f'filename="{name}{AP}' in disposition
        heads = [p.text for p in doc.paragraphs if p.style.name == "Heading 2"]
        assert heads[0].startswith(f"{section}.1 ")
        for target in re.findall(r"go to (\d+\.\d+ .+?)\.(?:\n|$)", text, re.I):
            assert target in heads, (layout, target)
        assert "DRAFT" in text
        sizes[layout] = len(text)
    assert sizes["full"] > sizes["short"] > 0 and sizes["full"] > sizes["work_instruction"] > 0
    assert viewer.post(f"{NODES}/{AP}/sop/", {"template": "fancy"}, format="json").status_code == 409


@pytest.mark.django_db
def test_settings_decide_which_templates_and_whether_sops_exist(viewer, admin_client):
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["documents"] |= {"sop_layouts": ["short"], "sop_default": "full"}
    assert admin_client.put("/api/v1/settings/", {"settings": s}, format="json").status_code == 200
    got = viewer.get(f"{TEMPLATES}/choices/").json()
    assert [t["id"] for t in got["templates"]] == ["short"] and got["default"] == "short"
    assert viewer.post(f"{NODES}/{AP}/sop/", {"template": "full"}, format="json").status_code == 409
    s["documents"]["sop_enabled"] = False
    admin_client.put("/api/v1/settings/", {"settings": s}, format="json")
    assert viewer.post(f"{NODES}/{AP}/sop/", {}, format="json").status_code == 409


@pytest.mark.django_db
def test_an_uploaded_template_is_filled(viewer, admin_client):
    r = upload(admin_client)
    assert r.status_code == 201, r.content
    row = r.json()
    assert set(row["placeholders"]) == {"process_name", "version", "sop_number", "status", "process_owner", "procedure", "diagram_l4"}
    assert "file" not in row and not row["notes"]
    form = {"template": f"template:{row['id']}", "diagram_l4": SimpleUploadedFile("d.png", PNG)}
    r = viewer.post(f"{NODES}/{AP}/sop/", form, format="multipart")
    assert r.status_code == 200, r.content[:300]
    doc = Document(io.BytesIO(r.content))
    text = everything(doc)
    node = ProcessNode.objects.get(code=AP)
    assert f"Title: {node.name} (v1.0)" in text and f"Owner: {node.owner}" in text
    assert f"SOP-{AP} / DRAFT, not approved" in text and "{{" not in text
    body = [p.text for p in doc.paragraphs]
    first = next(i for i, t in enumerate(body) if t.startswith("4.1 "))  # numbered after the heading above it
    assert body.index("4. How it is done") < first < body.index("Company text after the steps")
    assert [s.page_width > s.page_height for s in doc.sections] == [False, True, False]  # the diagram has a wide page
    assert len(doc.inline_shapes) == 1


@pytest.mark.django_db
def test_a_draft_cannot_pass_for_an_approved_sop_in_a_template_without_status(viewer, admin_client):
    doc = Document()
    doc.add_paragraph("{{procedure}}")
    r = upload(admin_client, blob(doc))
    assert any("status" in n for n in r.json()["notes"]) and any("version" in n for n in r.json()["notes"])
    made, _ = sop(viewer, template=f"template:{r.json()['id']}")
    assert "DRAFT, not approved" in made.sections[0].header.paragraphs[0].text


@pytest.mark.django_db
def test_the_starter_template_works_as_it_is(viewer, admin_client):
    r = admin_client.get(f"{TEMPLATES}/starter/")
    assert r.status_code == 200
    made = upload(admin_client, r.content, name="Starter")
    assert made.status_code == 201 and not made.json()["notes"], made.content
    for code in (AP, "PRO-SCM-15-030"):
        doc, _ = sop(viewer, code, template=f"template:{made.json()['id']}")
        text = everything(doc)
        assert "{{" not in text and "7.1 " in text and "To be completed" in text
    assert viewer.get(f"{TEMPLATES}/starter/").status_code == 403


@pytest.mark.django_db
def test_values_are_text_and_never_placeholders(viewer, admin_client):
    ProcessNode.objects.filter(code=AP).update(owner="{{status}} <w:p/> & {{procedure}}")
    row = upload(admin_client).json()
    text = everything(sop(viewer, template=f"template:{row['id']}")[0])
    assert "Owner: { {status}} <w:p/> & { {procedure}}" in text


def _with(content: bytes, extra: dict[str, bytes], edit=None) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(content)) as a, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as b:
        for i in a.infolist():
            data = a.read(i)
            b.writestr(i.filename, edit(i.filename, data) if edit else data)
        for k, v in extra.items():
            b.writestr(k, v)
    return out.getvalue()


@pytest.mark.django_db
def test_unsafe_or_useless_templates_are_refused(admin_client, modeler):
    good = company_template()
    image = b'<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="http://evil.example/x.png" TargetMode="External"/></Relationships>'
    remote = lambda n, d: d.replace(b"</Relationships>", image) if n == "word/_rels/document.xml.rels" else d  # noqa: E731

    def dde(n, d):
        return (
            d.replace(b"<w:sectPr", b"<w:p><w:r><w:instrText>DDEAUTO c:\\\\x</w:instrText></w:r></w:p><w:sectPr")
            if n == "word/document.xml"
            else d
        )  # noqa: E731, E501

    entity = lambda n, d: b"<?xml version='1.0'?><!DOCTYPE x [<!ENTITY a 'b'>]>" + d.split(b"?>", 1)[1] if n == "word/document.xml" else d  # noqa: E731
    no_steps, in_table, twice = Document(), Document(), Document()
    no_steps.add_paragraph("{{process_name}}")
    in_table.add_table(1, 1).rows[0].cells[0].text = "{{procedure}}"
    twice.add_paragraph("{{procedure}}")
    twice.add_paragraph("{{procedure}}")
    bad = {
        "macro": _with(good, {"word/vbaProject.bin": b"x"}),
        "object": _with(good, {"word/embeddings/oleObject1.bin": b"x"}),
        "remote": _with(good, {}, remote),
        "dde": _with(good, {}, dde),
        "entity": _with(good, {}, entity),
        "text": b"hello",
        "zip": _with(b"PK\x05\x06" + b"\0" * 18, {"a.txt": b"x"}),
        "bomb": _with(good, {"word/media/x.bin": b"\0" * (61 * 1024 * 1024)}),
        "no steps": blob(no_steps),
        "in table": blob(in_table),
        "twice": blob(twice),
    }
    for why, content in bad.items():
        r = upload(admin_client, content, name=why)
        assert r.status_code in (400, 409), (why, r.status_code)
    assert upload(admin_client, good, file_name="x.docm").status_code == 400
    assert upload(modeler, good).status_code == 403
    assert not DocumentTemplate.objects.exists()


@pytest.mark.django_db
def test_a_deleted_template_is_no_longer_the_default(viewer, admin_client):
    pk = upload(admin_client).json()["id"]
    s = admin_client.get("/api/v1/settings/").json()["settings"]
    s["documents"]["sop_default"] = f"template:{pk}"
    assert admin_client.put("/api/v1/settings/", {"settings": s}, format="json").status_code == 200
    assert viewer.get(f"{TEMPLATES}/choices/").json()["default"] == f"template:{pk}"
    admin_client.patch(f"{TEMPLATES}/{pk}/", {"is_active": False}, format="json")
    assert viewer.get(f"{TEMPLATES}/").json() == [] and viewer.get(f"{TEMPLATES}/choices/").json()["default"] == "full"
    assert admin_client.delete(f"{TEMPLATES}/{pk}/").status_code == 204
    assert admin_client.get("/api/v1/settings/").json()["settings"]["documents"]["sop_default"] == "full"


# ------------------------------------------------------------------------------------------ backup
@pytest.mark.django_db
def test_backup_holds_templates_and_workflows(admin_client):
    from apps.core import backup
    from apps.governance.models import ApprovalWorkflow

    upload(admin_client)
    file = bytes(DocumentTemplate.objects.get().file)
    content, _ = backup.build("test")
    for m in (DocumentTemplate, ApprovalWorkflow):
        m.objects.all().delete()
    backup.restore(content, "test")
    assert bytes(DocumentTemplate.objects.get().file) == file
    assert ApprovalWorkflow.objects.filter(is_default=True).count() == 1


# ------------------------------------------------------------------------------------------ the service catalogue is gone
@pytest.mark.django_db
def test_nothing_is_left_of_the_service_catalogue(viewer, admin_client):
    from apps.core.config import get_settings
    from apps.core.models import SystemSetting

    for path in ("service-catalogue", "service"):
        assert viewer.get(f"{NODES}/{AP}/{path}/").status_code == 404
    # settings saved by an earlier version still hold its switch
    SystemSetting.objects.all().delete()
    SystemSetting.objects.create(data={"documents": {"catalogue_enabled": True, "catalogue_levels": ["function"], "sop_default": "short"}})
    docs = get_settings()["documents"]
    assert docs["sop_default"] == "short" and not [k for k in docs if "catalogue" in k]
