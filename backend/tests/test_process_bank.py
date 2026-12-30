"""The Process Data Bank is the default library: complete, without repetition, applied once, and fast to show."""

import io
import re
from collections import Counter

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from openpyxl import Workbook

from apps.core.exceptions import DomainError
from apps.processes import list_model, process_bank, process_index
from apps.processes.activity_list import as_activities, outline, tidy
from apps.processes.models import Activity, LibrarySource, ProcessNode, ProcessVersion

NODES = "/api/v1/processes/nodes"


@pytest.fixture
def bank(demo):
    return process_index.load()["bank"]


@pytest.mark.django_db
def test_the_library_is_the_bank(bank):
    data = process_bank.bank_data()
    assert bank["applied"] and not bank["skipped"] and len(data["processes"]) == 1212
    assert len({p["code"] for p in data["processes"]}) == len({p["name"].lower() for p in data["processes"]}) == 1212
    nodes = {n.code: n for n in ProcessNode.objects.select_related("parent__parent")}
    for f in data["functions"]:
        assert nodes[f["code"]].name == f["name"] and nodes[f["code"]].number == f["number"]
        for s in f["sub_functions"]:
            sub = nodes[s["code"]]
            assert (sub.name, sub.parent.code, sub.job_family, sub.sub_job_family) == (
                s["name"],
                f["code"],
                s["job_family"],
                s["sub_job_family"],
            )
    for p in data["processes"]:
        n = nodes[p["code"]]
        assert n.parent.code == p["parent"] and n.status == "Active"
        for field in process_bank.FIELDS:
            if field in p and (p[field] or field != "delivery_location"):
                assert getattr(n, field) == p[field], (p["code"], field)
    assert Counter(n.level for n in nodes.values() if n.status != "Retired") == {1: 20, 2: 99, 3: 1212}


@pytest.mark.django_db
def test_an_edition_is_applied_once_and_the_library_then_belongs_to_its_users(bank, lead):
    ProcessNode.objects.filter(code="ECM-CCL-01-001").update(name="Renamed by the team")
    ProcessNode.objects.filter(code="ECM-CCL-01-002").delete()
    again = process_index.load()["bank"]
    assert not again["applied"] and LibrarySource.objects.exclude(name__startswith=list_model.STARTER).count() == 1
    assert ProcessNode.objects.get(code="ECM-CCL-01-001").name == "Renamed by the team"
    assert not ProcessNode.objects.filter(code="ECM-CCL-01-002").exists()


@pytest.mark.django_db
def test_what_the_library_had_already_keeps_its_details(demo):
    """An installation of an earlier version: names and applicability follow the bank; models, KPIs and own processes stay."""
    p = ProcessNode.objects.get(code="ACM-FIN-13-095")
    before = (p.versions.count(), p.activities.count(), p.measures.count(), p.owner, p.description)
    ProcessNode.objects.filter(pk=p.pk).update(name="An old name", entities=["PRD"])
    v = p.versions.first()
    ProcessVersion.objects.filter(pk=v.pk).update(bpmn_xml=v.bpmn_xml.replace(p.name, "An old name"))
    own = ProcessNode.objects.create(code="ACM-FIN-13-900", level=3, parent=p.parent, name="Our own process")
    # the function had another code before
    ProcessNode.objects.filter(code="PDM~1").update(code="PDL")
    pim = ProcessNode.objects.get(code="PIM")
    ProcessNode.objects.create(code="PIM-PDL-07-001", level=3, parent=pim, name="Project interface", owner="Interface Lead")
    # the code of a process that the bank gives to another one
    old = ProcessNode.objects.get(code="ACM-FIN-13-115")
    from apps.processes.services import change_code

    change_code(old, "ACM-FIN-13-098")
    assert Activity.objects.filter(process=old, task_id__startswith="T-ACM-FIN-13-098").count() == 6
    out = process_index.load()
    p.refresh_from_db()
    assert p.name == "Create the advance payment invoice for subcontractors" and p.entities == ["ISB"]
    assert (p.versions.count(), p.activities.count(), p.measures.count(), p.owner, p.description) == before
    assert "An old name" not in p.versions.first().bpmn_xml and p.name in p.versions.first().bpmn_xml
    assert ProcessNode.objects.filter(pk=own.pk, name="Our own process").exists()
    assert out["moved"] == ["ACM-FIN-13-098 → ACM-FIN-13-115"]
    assert ProcessNode.objects.get(code="PIM-PDM-07-001").owner == "Interface Lead"
    assert not ProcessNode.objects.filter(code__contains="PDL").exists()
    old.refresh_from_db()
    assert (old.code, old.status, old.activities.count()) == ("ACM-FIN-13-115", "Retired", 6)
    assert "13-098" not in old.versions.first().bpmn_xml
    assert ProcessNode.objects.get(code="ACM-FIN-13-098").name == "Record Output VAT Accrual for Unbilled Revenues"


@pytest.mark.django_db
def test_names_and_texts_are_kept_as_given_and_can_be_edited(bank, lead):
    """The names of the workbook are accepted, however long; activities are stored as written and shown as steps."""
    url = f"{NODES}/CBC-CCL-01-028/"
    checks = {c["id"]: c for c in lead.get(f"{url}quality/").json()}
    assert checks["l3_name_length"]["ok"] and checks["l3_name_verb"]["ok"]
    assert lead.patch(url, {"description": "Text"}, format="json").status_code == 200
    raw = "Receive the request; Create the invoice"
    got = lead.patch(url, {"name": "One name that has clearly more than seven words", "to_be_activities": raw}, format="json").json()
    assert got["to_be_activities"] == raw
    assert got["to_be_outline"] == [{"title": "", "from": 1, "steps": ["Receive the request", "Create the invoice"]}]
    checks = {c["id"]: c for c in lead.get(f"{url}quality/").json()}
    assert not checks["l3_name_length"]["ok"] and not checks["l3_name_length"]["required"]  # advice for a new name
    assert lead.patch(url, {"max_level": "Moon"}, format="json").status_code == 400


@pytest.mark.django_db
def test_a_code_that_the_workbook_uses_twice(bank, lead):
    """PDM is a function (Project Delivery Management) and a sub-function (Project Document Management)."""
    fn, sub = ProcessNode.objects.get(code="PDM~1"), ProcessNode.objects.get(code="PDM")
    assert (fn.level, fn.shown, str(fn)) == (1, "PDM", "PDM · Project Delivery Management") and sub.level == 2
    assert lead.get(f"{NODES}/PDM~1/").json()["name"] == "Project Delivery Management"
    assert lead.get(f"{NODES}/PDM/").json()["name"] == "Project Document Management"
    assert ProcessNode.objects.filter(parent__parent=fn).count() == ProcessNode.objects.filter(code__contains="-PDM-07-").count() == 43


@pytest.mark.django_db
def test_detailing_starts_from_the_activities_of_the_bank(bank, lead):
    # steps become activities; headings become activities with their steps as tasks
    for code, activities, tasks in (("ECM-CCL-01-001", 6, 0), ("CBC-CCL-01-028", 3, 33)):
        r = lead.post(f"{NODES}/{code}/start-detailing/", {"from_list": True}, format="json")
        assert r.status_code == 201, r.content
        acts = Activity.objects.filter(process__code=code, in_current_model=True)
        assert (acts.count(), sum(a.tasks.count() for a in acts)) == (activities, tasks)
        assert len(set(acts.values_list("lane", flat=True))) == 1
    ProcessNode.objects.filter(code="ECM-CCL-01-003").update(to_be_activities="")
    assert lead.post(f"{NODES}/ECM-CCL-01-003/start-detailing/", {"from_list": True}, format="json").status_code == 409


@pytest.mark.django_db
def test_lists_of_the_whole_library_take_few_queries(bank, viewer):
    for path, most in (("tree/", 12), ("index/", 48), ("organization/", 48)):
        with CaptureQueriesContext(
            connection,
        ) as first:
            r = viewer.get(f"{NODES}/{path}")
        assert r.status_code == 200 and len(first) <= most, (path, len(first))
        assert b"Compare with fleet position" not in r.content  # long texts stay out of the lists


def test_activity_lists_are_read_as_people_write_them():
    assert tidy("Request creation; Approval") == "1. Request creation\n2. Approval"
    assert tidy("• One\n•Two") == "1. One\n2. Two"
    assert tidy("1. One.Sub-process 2: Next\n1. Two") == "1. One.\nSub-process 2: Next\n1. Two"
    text = "A. Plan\n1. One\n2. Two\n\nB. Do\n3. Three"
    assert outline(text) == [{"title": "A. Plan", "from": 1, "steps": ["One", "Two"]}, {"title": "B. Do", "from": 3, "steps": ["Three"]}]
    assert as_activities(text)[0] == {"name": "Plan", "tasks": ["One", "Two"]}
    for p in process_bank.bank_data()["processes"]:
        text = p["to_be_activities"]
        words = re.findall(r"[^\W\d_]+", text)
        assert re.findall(r"[^\W\d_]+", tidy(text)) == words and as_activities(text), p["code"]  # not a word is lost


HEAD = [label.title() for label in process_bank.COLUMNS]
ROW = ["Finance", "FIN", "Accounting Management", "ACM", "Close the books", "13-001", "COS - PMS", "PRD - HLD"]
ROW += ["BU (L2)", "Yes", "Onshore", "Accounting", "Finance", "1. One"]


def workbook(*rows):
    wb = Workbook()
    for r in ([], HEAD, *rows):
        wb.active.append(r)
    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return out


def test_a_workbook_is_read_or_refused_with_the_reasons():
    data, problems = process_bank.read_workbook(workbook(ROW))
    assert not problems
    p = data["processes"][0]
    assert (p["code"], p["entities"], p["domains"]) == ("ACM-FIN-13-001", ["PRD", "HLD"], ["COS", "PMS"])
    assert (p["max_level"], p["in_projects"], p["sub_job_family"]) == ("BU (L2)", True, "Accounting")
    twice, unknown, broken = list(ROW), list(ROW), list(ROW)
    unknown[5], unknown[4], unknown[11] = "13-002", "Another", "Astronomy"
    broken[5] = "13"
    _, problems = process_bank.read_workbook(workbook(ROW, twice, unknown, broken))
    assert len(problems) == 4 and any("Astronomy" in x for x in problems) and any("listed 2 times" in x for x in problems)
    with pytest.raises(DomainError):
        process_bank.read_workbook(workbook_without_head())


def workbook_without_head():
    out = io.BytesIO()
    Workbook().save(out)
    out.seek(0)
    return out
