"""The progress that long actions send while they work."""

import io
import json

import pytest

from apps.core import backup, progress
from apps.core.exceptions import DomainError
from apps.core.models import AuditEntry, Backup
from apps.core.progress import Step, drain
from apps.processes.models import Activity, ProcessNode, Task

BACKUPS = "/api/v1/system/backups/"
WORKBOOK = "/api/v1/processes/workbook/"
ASK = {"HTTP_X_PROGRESS": "1"}


@pytest.fixture(autouse=True)
def every_step(monkeypatch):
    monkeypatch.setattr(progress, "EVERY", 0)


def lines(response) -> list[dict]:
    assert response.status_code == 200 and response["Content-Type"] == "application/x-ndjson"
    assert response["X-Accel-Buffering"] == "no"  # nginx must not hold the lines back
    return [json.loads(x) for x in b"".join(response.streaming_content).decode().splitlines()]


def keys(steps: list[dict]) -> list[str]:
    return list(dict.fromkeys(s["step"] for s in steps))


def rising(steps: list[dict]) -> bool:
    percent = [s["percent"] for s in steps]
    return percent == sorted(percent) and percent[0] >= 0 and percent[-1] <= 100


@pytest.mark.django_db
def test_backup_tells_its_progress(admin_client):
    *steps, last = lines(admin_client.post(BACKUPS, {"note": "Before go-live"}, format="json", **ASK))
    assert keys(steps) == ["collect", "pack", "save"] and rising(steps)
    collected = [s for s in steps if s["step"] == "collect"]
    assert collected[-1]["done"] == collected[-1]["total"] == sum(last["result"]["counts"].values())
    b = Backup.objects.get(pk=last["result"]["id"])
    assert b.note == "Before go-live" and AuditEntry.objects.filter(action="backup", entity_id=str(b.pk)).exists()
    # the file is a whole backup
    manifest, data = backup.read(bytes(b.file))
    assert len(json.loads(data)) == sum(manifest["counts"].values())


@pytest.mark.django_db
def test_restore_tells_its_progress(admin_client):
    b = admin_client.post(BACKUPS, {}, format="json").json()
    created = ProcessNode.objects.get(code="PRO").created_at
    tasks = Task.objects.count()
    Task.objects.all().delete()
    *steps, last = lines(admin_client.post(f"{BACKUPS}{b['id']}/restore/", {"confirm": "RESTORE"}, format="json", **ASK))
    assert keys(steps) == ["check", "safety", "clear", "load", "finish"] and rising(steps)
    assert Backup.objects.get(pk=last["result"]["safety_backup"]).kind == "pre_restore"
    assert Task.objects.count() == tasks and AuditEntry.objects.filter(action="restore").exists()
    # dates come back as they were (JSON keeps milliseconds)
    assert abs(ProcessNode.objects.get(code="PRO").created_at - created).total_seconds() < 0.001


@pytest.mark.django_db
def test_a_problem_is_told_in_the_usual_envelope(admin_client):
    b = admin_client.post(BACKUPS, {}, format="json").json()
    # before the work starts: a plain refusal
    r = admin_client.post(f"{BACKUPS}{b['id']}/restore/", {}, format="json", **ASK)
    assert r.status_code == 409 and r.json()["error"]["code"] == "confirm"
    # during the work: the last line, and nothing has changed
    Backup.objects.filter(pk=b["id"]).update(file=b"not a zip")
    nodes = ProcessNode.objects.count()
    last = lines(admin_client.post(f"{BACKUPS}{b['id']}/restore/", {"confirm": "RESTORE"}, format="json", **ASK))[-1]
    assert last["error"]["status"] == 409 and last["error"]["code"] == "bad_backup" and last["error"]["message"]
    assert ProcessNode.objects.count() == nodes


def test_an_unexpected_error_says_nothing_about_the_inside():
    def job():
        yield Step("one", 0)
        raise RuntimeError("secret detail")

    *_, last = (json.loads(x) for x in progress._lines(job()))
    assert last["error"]["status"] == 500 and "secret" not in json.dumps(last)


def test_the_work_ends_also_when_the_browser_leaves():
    reached = []

    def job():
        for i in range(5):
            reached.append(i)
            yield Step("work", i * 20)
        reached.append("saved")
        return "result"

    stream = progress._lines(job())
    next(stream)
    stream.close()  # what the server does when the connection is gone
    assert reached == [0, 1, 2, 3, 4, "saved"]


def test_drain_gives_the_result_or_the_error():
    def job(fail):
        yield Step("one", 0)
        if fail:
            raise DomainError("No.")
        return 7

    assert drain(job(False)) == 7
    with pytest.raises(DomainError):
        drain(job(True))


@pytest.mark.django_db
def test_import_of_the_register_tells_its_progress_and_takes_it_back_unchanged(admin_client):
    # an activity that does not meet a rule yet (assisted, without a system) must not block the whole register
    act = Activity.objects.filter(in_current_model=True).first()
    Activity.objects.filter(pk=act.pk).update(automation="Assisted", system="")
    book = admin_client.get(WORKBOOK).content

    def send(**extra):
        f = io.BytesIO(book)
        f.name = "register.xlsx"
        return admin_client.post(f"{WORKBOOK}?dry_run=1", {"file": f}, format="multipart", **extra)

    *steps, last = lines(send(**ASK))
    assert last["result"]["ok"], last["result"]["errors"][:3]
    assert keys(steps) == ["read", "processes", "activities", "tasks"] and rising(steps)
    r = send()  # without the header: the usual answer
    assert r.status_code == 200 and r.json() == last["result"]
