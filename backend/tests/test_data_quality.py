"""The data quality check: what it finds, how it counts, who sees what, and the Excel report."""

import io

import pytest
from django.core.management import call_command
from openpyxl import load_workbook

from apps.processes import data_quality as dq
from apps.processes.models import ProcessNode, Task

NODES = "/api/v1/processes/nodes"


@pytest.fixture
def library(demo):
    call_command("load_process_index", verbosity=0)


def process(code, name, steps, **more):
    sub = ProcessNode.objects.get(code=code[:3], level=2)
    values = {
        "job_family": sub.job_family,
        "sub_job_family": sub.sub_job_family,
        "entities": ["ISB"],
        "domains": ["PMS"],
        "delivery_location": "Onshore",
    } | more
    return ProcessNode.objects.create(code=code, name=name, level=3, parent=sub, to_be_activities=steps, **values)


def check(client, code):
    r = client.get(f"{NODES}/{code}/data-quality/")
    assert r.status_code == 200, r.content
    return r.json()


def found(out, name):
    return [f for f in out["findings"] if f["check"] == name]


def test_a_clean_process(lead, library):
    process(
        "WHM-SCM-15-901",
        "Return Pallets to the Warehouse",
        "1. Receive the empty pallets at the warehouse\n2. Inspect the condition of the pallets\n3. Store the pallets in the warehouse",
    )
    out = check(lead, "WHM-SCM-15-901")
    assert {f["check"] for f in out["findings"]} == {"profile"}  # owner, SME and scores are not filled in yet
    assert [a["status"] for a in out["activities"]] == ["related"] * 3 and out["grade"] == "Good"


def test_what_is_wrong_with_a_list(lead, library):
    process(
        "WHM-SCM-15-902",
        "Receive Pallets in the Warehouse",
        "1. Receive the pallets\n2. Pallet inspection\n4. Receive the pallets\n5. Prepare the payroll and the salaries of the employees",
        entities=["XXX"],
        domains=[],
        delivery_location="",
        job_family="Finance",
    )
    out = check(lead, "WHM-SCM-15-902")
    assert found(out, "wording")[0]["step"] == 2
    assert "step 4" in found(out, "numbering")[0]["detail"]
    assert found(out, "repeated")[0]["detail"] == "The same as step 1."
    assert [f["step"] for f in found(out, "related")] == [4]
    assert "entity XXX" in found(out, "references")[0]["detail"]
    for name in ("location", "applicability", "job_family"):
        assert found(out, name), name
    assert out["findings"][0]["severity"] == "high" and out["percent"] < 90


def test_an_empty_list_is_the_first_thing_to_say(lead, library):
    process("WHM-SCM-15-903", "Count the Warehouse Stock", "")
    out = check(lead, "WHM-SCM-15-903")
    assert out["findings"][0]["check"] == "list" and out["totals"]["without_list"] == 1 and out["activities"] == []
    assert out["grade"] == "Needs attention"


def test_lists_that_stand_with_the_wrong_process_are_found(lead, library):
    """In the Process Data Bank v1.5 names and lists of some sub-functions are in different orders."""
    acm = check(lead, "ACM")
    assert len(found(acm, "matched")) >= 40 and "Accounting Management" in acm["alerts"][0]
    assert acm["grade"] == "Needs attention" and acm["totals"]["attention"] >= 40
    one = check(lead, "BIM-TCO-10-018")
    assert "BIM-TCO-10-017" in found(one, "matched")[0]["detail"]
    assert one["percent"] <= 50 and {a["status"] for a in one["activities"]} == {"check"} and not found(one, "related")
    assert "BIM-TCO-10-017" in one["activities"][0]["closer"]
    scm = check(lead, "SCM")
    assert not found(scm, "matched") and not scm["alerts"] and scm["totals"]["processes"] == 82


def test_two_swapped_lists_are_found_and_shared_words_alone_are_no_sign(lead, library):
    a, b = (ProcessNode.objects.get(code=c) for c in ("INM-SCM-15-055", "INM-SCM-15-058"))
    before = [check(lead, p.code)["percent"] for p in (a, b)]
    a.to_be_activities, b.to_be_activities = b.to_be_activities, a.to_be_activities
    a.save()
    b.save()
    for p, score in zip((a, b), before, strict=True):
        out = check(lead, p.code)
        assert found(out, "matched") and out["percent"] <= 50 < score
    # its list says nothing of its name and uses words of a neighbour, but it is its own
    assert not found(check(lead, "CTM-CCM-09-007"), "matched")


def test_the_model_is_compared_with_the_list(lead, library):
    code = "PTP-SCM-15-002"
    assert not found(check(lead, code), "model")
    node = ProcessNode.objects.get(code=code)
    node.to_be_activities += "\n6. Photograph the excavation trench"
    node.save()
    assert [f["step"] for f in found(check(lead, code), "model")] == [6]


@pytest.mark.parametrize(
    ("wrong", "right"),
    [("cabability", "capability"), ("mangement", "management"), ("foriegn", "foreign"), ("contracts", None), ("organisation", None)],
)
def test_typing_errors(library, wrong, right):
    c = dq.Corpus()
    if right:
        c.vocabulary[0][right] = max(9, c.vocabulary[0][right])
        c.vocabulary[1][f"{right[0]}{len(right)}"].append(right)
    assert dq.typing_errors(f"Check the {wrong} now", c) == ([(wrong, right)] if right else [])


def test_the_report_counts_what_it_lists(lead, library):
    out = check(lead, "PRO")
    t = out["totals"]
    assert t["related"] + t["general"] + t["check"] == t["steps"] and t["good"] + t["fair"] + t["attention"] == t["processes"] == len(
        out["processes"]
    )
    assert t["high"] + t["medium"] + t["low"] == len(out["findings"]) and "activities" not in out
    assert all(c["passed"] <= c["checked"] <= t["processes"] for c in out["checks"])


def test_only_the_own_part_of_the_library(client_for, library):
    scm = client_for("viewer.scm")
    assert scm.get(f"{NODES}/ACM/data-quality/").status_code == 404
    out = check(scm, "SSM")
    assert out["totals"]["processes"] == 11
    # a namesake in another function is mentioned, not named
    process("ACM-FIN-13-950", "Spend Analysis & Category Management", "1. Pull the data")
    detail = found(check(scm, "SSM-SCM-15-005"), "same_name")[0]["detail"]
    assert "outside your access" in detail and "ACM-FIN" not in detail


def test_excel_report(lead, library):
    r = lead.get(f"{NODES}/SCM/data-quality/excel/")
    assert r.status_code == 200 and "Data_quality_SCM" in r["Content-Disposition"]
    wb = load_workbook(io.BytesIO(r.content))
    assert wb.sheetnames == ["Summary", "Sub-functions", "Processes", "Findings", "TO-BE activities"]
    out = check(lead, "SCM")
    assert wb["Processes"].max_row == 83 and wb["Findings"].max_row == len(out["findings"]) + 1
    assert wb["TO-BE activities"].max_row == out["totals"]["steps"] + 1
    assert not [c for ws in wb for line in ws.iter_rows() for c in line if c.data_type == "f"]
    assert wb["Sub-functions"].max_row == 12 and wb["Sub-functions"]["C2"].value == out["groups"][0]["percent"] / 100
    one = load_workbook(io.BytesIO(lead.get(f"{NODES}/ACM-FIN-13-059/data-quality/excel/").content))
    parts = {p["name"]: p["compared"] for p in check(lead, "ACM-FIN-13-059")["context"]["parts"]}
    assert one["Details and tasks"].max_row == 1 + parts["Process details"] + parts["Tasks"]


def test_it_changes_nothing(lead, library):
    before = list(ProcessNode.objects.order_by("pk").values())
    check(lead, "FIN")
    assert list(ProcessNode.objects.order_by("pk").values()) == before


def test_details_and_tasks_are_compared_with_the_activities(lead, library):
    """The purpose, the trigger … and the tasks of the model have to speak of the same work as the TO-BE activities."""
    code = "ACM-FIN-13-059"
    one = check(lead, code)
    parts = {p["name"]: p for p in one["context"]["parts"]}
    assert parts["Process details"]["compared"] >= 4 and parts["Tasks"]["compared"] >= 5 and one["match"] == one["processes"][0]["match"]
    for name in ("details", "model_fit", "tasks_fit"):
        assert next(c for c in one["checks"] if c["id"] == name)["checked"] == 1 and not found(one, name)

    node = ProcessNode.objects.get(code=code)
    node.description = (
        "Recruit candidates: advertise the vacancy, interview the shortlisted candidates and issue the employment offer letter."
    )
    node.save()
    task = Task.objects.filter(activity__process=node, activity__in_current_model=True).first()
    task.description = "Pour the concrete of the foundation slab and cure it"
    task.save()
    two = check(lead, code)
    assert found(two, "details")[0]["severity"] == "high" and "Description / Purpose" in found(two, "details")[0]["detail"]
    assert [f["text"] for f in found(two, "tasks_fit")] == [task.description]
    relevance = [next(a["percent"] for a in x["areas"] if a["area"] == "Relevance") for x in (one, two)]
    assert two["match"] < one["match"] and relevance[1] < relevance[0]
    assert [d["status"] for d in two["context"]["details"]][0] == "check"


def test_nothing_to_compare_is_said_and_costs_nothing(lead, library):
    out = check(lead, "INM-SCM-15-055")
    parts = {p["name"]: p for p in out["context"]["parts"]}
    assert parts["Process details"]["match"] is None and next(c for c in out["checks"] if c["id"] == "details")["checked"] == 0


def test_percentages_of_functions_and_sub_functions(lead, client_for, library):
    out = lead.get(f"{NODES}/data-quality/").json()
    assert out["size"]["processes"] == 1212 and len(out["groups"]) == 20
    assert [g["percent"] for g in out["groups"]] == sorted((g["percent"] for g in out["groups"]), reverse=True)
    n = sum(g["size"]["processes"] for g in out["groups"])
    assert n == 1212 and out["percent"] == pytest.approx(sum(g["percent"] * g["size"]["processes"] for g in out["groups"]) / n, abs=0.1)
    fin = next(g for g in out["groups"] if g["code"] == "FIN")
    page = check(lead, "FIN")
    assert page["percent"] == fin["percent"] and page["groups"] == fin["groups"] and page["areas"] == fin["areas"]
    acm = next(g for g in fin["groups"] if g["code"] == "ACM")
    assert acm["percent"] == check(lead, "ACM")["percent"] == min(g["percent"] for g in fin["groups"])
    assert {a["area"] for a in out["areas"]} == set(dq.AREAS) and all(0 <= a["percent"] <= 100 for a in out["areas"])
    # only what the person can see
    mine = client_for("viewer.scm").get(f"{NODES}/data-quality/").json()
    assert [g["code"] for g in mine["groups"]] == ["SCM"] and mine["size"]["processes"] == 82
