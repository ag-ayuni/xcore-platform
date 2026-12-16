"""Backup and restore of all application data."""

import io
import json
import zipfile

import pytest
from django.core.management import call_command

from apps.accounts.models import User
from apps.core import backup
from apps.core.models import AuditEntry, Backup, ReferenceItem
from apps.processes.models import AccessGrant, Activity, ProcessNode, Task

URL = "/api/v1/system/backups/"


@pytest.mark.django_db
def test_only_admins(lead, viewer):
    for c in (lead, viewer):
        assert c.get(URL).status_code == 403
        assert c.post(URL, {}, format="json").status_code == 403


@pytest.mark.django_db
def test_create_download_and_verify(admin_client):
    r = admin_client.post(URL, {"note": "Before go-live"}, format="json")
    assert r.status_code == 201, r.content
    b = r.json()
    assert b["compatible"] and b["counts"]["processes.processnode"] == 129 and b["kind"] == "manual"
    lst = admin_client.get(URL).json()
    assert lst["backups"][0]["id"] == b["id"] and lst["current"]["counts"]["processes.task"] > 0
    d = admin_client.get(f"{URL}{b['id']}/download/")
    assert d.status_code == 200 and d["Content-Type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(d.content)) as z:
        manifest = json.loads(z.read("manifest.json"))
        rows = json.loads(z.read("data.json"))
    assert manifest["format"] == "xcore-backup/1" and manifest["schema"]["processes"]
    assert not any(r["model"] == "core.backup" for r in rows)
    assert AuditEntry.objects.filter(action="backup").exists()


@pytest.mark.django_db
def test_restore_replaces_data_and_keeps_safety_copy(admin_client):
    b = admin_client.post(URL, {}, format="json").json()
    nodes, tasks = ProcessNode.objects.count(), Task.objects.count()
    # change the data after the backup
    ProcessNode.objects.filter(code="PRO-SCM-15-030").update(name="Changed after backup")
    Task.objects.all().delete()
    ReferenceItem.objects.create(category="system", code="NEW", name="Added after backup")
    assert admin_client.post(f"{URL}{b['id']}/restore/", {}, format="json").status_code == 409  # needs confirmation
    r = admin_client.post(f"{URL}{b['id']}/restore/", {"confirm": "RESTORE"}, format="json")
    assert r.status_code == 200, r.content
    assert ProcessNode.objects.count() == nodes and Task.objects.count() == tasks
    assert ProcessNode.objects.get(code="PRO-SCM-15-030").name == "Manage Purchase Order Lifecycle"
    assert not ReferenceItem.objects.filter(code="NEW").exists()
    assert AccessGrant.objects.count() == 11 and User.objects.filter(username="xcore.admin").exists()
    safety = Backup.objects.get(pk=r.json()["safety_backup"])
    assert safety.kind == "pre_restore" and Backup.objects.get(pk=b["id"]).restored_at
    assert AuditEntry.objects.filter(action="restore").exists()
    # new rows get fresh ids after a restore (sequences are reset)
    p = ProcessNode.objects.get(code="PRO")
    assert ProcessNode.objects.create(code="PRO-SCM-15-095", level=3, parent=p, name="After restore").pk


@pytest.mark.django_db
def test_upload_validates_files(admin_client):
    blob, _ = backup.build("test")
    up = io.BytesIO(blob)
    up.name = "backup.zip"
    r = admin_client.post(f"{URL}upload/", {"file": up}, format="multipart")
    assert r.status_code == 201 and r.json()["kind"] == "uploaded"
    bad = io.BytesIO(b"not a zip")
    bad.name = "bad.zip"
    assert admin_client.post(f"{URL}upload/", {"file": bad}, format="multipart").status_code == 409
    # tampered data fails the checksum
    tampered = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(blob)) as src, zipfile.ZipFile(tampered, "w") as dst:
        dst.writestr("manifest.json", src.read("manifest.json"))
        dst.writestr("data.json", src.read("data.json").replace(b"Manage", b"Hacked"))
    tampered.seek(0)
    tampered.name = "t.zip"
    r = admin_client.post(f"{URL}upload/", {"file": tampered}, format="multipart")
    assert r.status_code == 409 and "integrity" in r.json()["error"]["message"]


@pytest.mark.django_db
def test_incompatible_schema_is_refused(admin_client):
    blob, manifest = backup.build("test")
    manifest["schema"]["processes"] = "0001_initial"
    old = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(blob)) as src, zipfile.ZipFile(old, "w") as dst:
        dst.writestr("manifest.json", json.dumps(manifest))
        dst.writestr("data.json", src.read("data.json"))
    obj = backup.save_record(old.getvalue(), manifest, "uploaded")
    assert admin_client.get(URL).json()["backups"][0]["compatible"] is False
    r = admin_client.post(f"{URL}{obj.pk}/restore/", {"confirm": "RESTORE"}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "incompatible_backup"


@pytest.mark.django_db
def test_management_commands(demo, tmp_path):
    out = tmp_path / "b.zip"
    call_command("xcore_backup", str(out), verbosity=0)
    Activity.objects.filter(process__code="PRO-SCM-15-028").update(description="x")
    call_command("xcore_restore", str(out), "--yes", verbosity=0)
    assert Activity.objects.get(process__code="PRO-SCM-15-028", task_id="T-028-01").description.startswith("Choose")
