"""Kept answers: sent from memory while nothing changed, never older than the data, never those of somebody with other access."""

import threading

import pytest
from django.db import connection, transaction
from django.test import Client

from apps.core import answers, warmup
from apps.processes.models import AccessGrant, ProcessNode, Task

LISTS = [
    "/processes/nodes/tree/",
    "/processes/nodes/index/",
    "/processes/nodes/organization/",
    "/overview/",
    "/processes/nodes/SCM/data-quality/",
]


@pytest.fixture(autouse=True)
def nothing_kept():
    answers.forget()


@pytest.mark.django_db
@pytest.mark.parametrize("path", LISTS)
def test_unchanged_lists_are_not_sent_again(viewer, path):
    first = viewer.get(f"/api/v1{path}")
    assert first.status_code == 200 and first["Cache-Control"] == "private, no-cache" and "Cookie" in first["Vary"]
    again = viewer.get(f"/api/v1{path}", HTTP_IF_NONE_MATCH=first["ETag"])
    assert again.status_code == 304 and not again.content
    packed = viewer.get(f"/api/v1{path}", HTTP_ACCEPT_ENCODING="gzip")
    assert packed["Content-Encoding"] == "gzip" and packed["ETag"] == first["ETag"]
    # somebody with other rights, and somebody without a session, never gets it with that tag
    assert Client().get(f"/api/v1{path}", HTTP_IF_NONE_MATCH=first["ETag"]).status_code in (401, 403)


@pytest.mark.django_db
def test_a_change_gives_another_answer(viewer, lead):
    def name():
        r = viewer.get("/api/v1/processes/nodes/tree/")
        return r["ETag"], next(n["name"] for n in r.json() if n["code"] == "ACM-FIN-13-095")

    tag, before = name()
    r = lead.patch("/api/v1/processes/nodes/ACM-FIN-13-095/", {"name": "Settle the supplier invoices"}, format="json")
    assert r.status_code == 200
    after = name()
    assert after[0] != tag and after[1] == "Settle the supplier invoices" != before


@pytest.mark.django_db
def test_every_kind_of_write_changes_the_state(demo):
    seen = [answers.state()]

    def changed():
        seen.append(answers.state())
        return seen[-1] != seen[-2]

    def write(*work):
        for w in work:
            with transaction.atomic():  # as in real life: every request has a transaction of its own
                w()
            assert changed(), w

    node = ProcessNode.objects.filter(level=3).first()
    other = ProcessNode.objects.filter(level=3).exclude(pk=node.pk).exclude(pk__in=node.next_processes.all()).first()
    write(node.save, Task.objects.first().delete, lambda: node.next_processes.add(other), AccessGrant.objects.first().delete)
    if connection.vendor == "postgresql":  # there also what does not name updated_at
        write(lambda: ProcessNode.objects.filter(pk=node.pk).update(owner="Somebody else"))
    assert not changed()


@pytest.mark.django_db
def test_answers_follow_the_access_of_the_person(admin_client, client_for):
    full = admin_client.get("/api/v1/processes/nodes/tree/")
    scm = client_for("viewer.scm").get("/api/v1/processes/nodes/tree/", HTTP_IF_NONE_MATCH=full["ETag"])
    assert scm.status_code == 200 and scm["ETag"] != full["ETag"]
    codes = {n["code"] for n in scm.json()}
    assert "SCM" in codes and not any("-FIN-" in c for c in codes)


@pytest.mark.django_db
def test_the_overview_is_personal(client_for):
    a, b = (client_for(u).get("/api/v1/overview/") for u in ("global.viewer", "process.lead"))
    assert a["ETag"] != b["ETag"]


@pytest.mark.django_db
def test_memory_stays_within_its_limit(monkeypatch):
    monkeypatch.setattr(answers, "MOST_BYTES", 100)
    for i in range(9):
        answers._remember(str(i), b"x" * 40)
    assert list(answers._answers) == ["7", "8"]


def test_a_crowd_waits_for_one_answer(monkeypatch, rf):
    """Many people open the page right after a change: it is worked out once."""
    made, gate = [], threading.Barrier(6)
    monkeypatch.setattr(answers, "state", lambda models=None: "same")
    monkeypatch.setattr(answers, "_access", lambda user: ["admin"])

    def make():
        made.append(1)
        threading.Event().wait(0.1)
        return {"n": 1}

    out = []

    def ask():
        request = rf.get("/")
        request.user = type("U", (), {"pk": 1})()
        gate.wait()
        out.append(answers.kept(request, "crowd", make).content)

    people = [threading.Thread(target=ask) for _ in range(6)]
    [p.start() for p in people]
    [p.join() for p in people]
    assert len(made) == 1 and set(out) == {b'{"n":1}'}


@pytest.mark.django_db
def test_a_new_server_process_prepares_itself(demo, monkeypatch):
    from apps.processes import facts

    facts._kept.clear()
    assert warmup.warm() and len(facts._kept) == ProcessNode.objects.filter(level=3).count()

    def broken(*_a, **_k):
        raise RuntimeError("no database yet")

    monkeypatch.setattr(facts, "for_processes", broken)
    assert warmup.warm() is False
