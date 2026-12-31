"""Models from the TO-BE activities: the two styles, the supply chain designs, and drafts that are kept to be compared."""

import xml.etree.ElementTree as ET

import pytest

from apps.core.config import DEFAULTS, word_list
from apps.processes import activity_list, bpmn, generator, list_model, process_bank, services, standard
from apps.processes.models import Activity, ProcessNode, ProcessVersion, Task
from apps.processes.task_view import task_view

NODES = "/api/v1/processes/nodes"
VERSIONS = "/api/v1/processes/versions"
VERBS = {v.capitalize() for v in word_list(DEFAULTS["standard"]["approved_verbs"])}
LIST = """1. Receive the purchase requisition and check its completeness
2. Verify the budget
3. Return the requisition if the budget is missing
4. Obtain approval per the DOA matrix
5. Create the order in Oracle and notify the requester"""


@pytest.fixture(scope="module")
def bank():
    return {p["code"]: p for p in process_bank.bank_data()["processes"]}


# ---------------------------------------------------------------------------------------------- the designs
def test_every_supply_chain_process_has_a_design_that_covers_its_whole_list(bank):
    scm = {c for c in bank if "-SCM-" in c}
    assert set(list_model.designs()) == scm and len(scm) == 82
    for code, design in list_model.designs().items():
        n = sum(len(g["steps"]) for g in activity_list.outline(bank[code]["to_be_activities"]))
        assert {s for a in design["activities"] for s in a["steps"]} == set(range(1, n + 1)), code
        assert design["trigger"] and design["outcome"], code


def test_the_designs_follow_the_modelling_standard():
    st = DEFAULTS["standard"]
    for code, design in list_model.designs().items():
        acts = design["activities"]
        assert st["activities_min"] <= len(acts) <= st["activities_max"], code
        for a in acts:
            assert a["name"].split()[0] in VERBS and a["tasks"], (code, a["name"])
            assert a["type"] != "system" or a["system"], (code, a["name"])
            for _performer, task in a["tasks"]:
                assert task.split()[0] in VERBS and len(task.split()) <= st["task_max_words"], (code, task)
            assert ("exits" in a) == ("decision_point" in a)
            for _label, target in a.get("exits", []):
                assert target == "end" or 1 <= int(target) <= len(acts), (code, target)


def test_a_design_file_with_a_mistake_is_refused():
    with pytest.raises(ValueError, match="line 2"):
        list_model.read_designs("## A\n1. Check it | = | x | 1 | Out |")


# ---------------------------------------------------------------------------------------------- reading a list
@pytest.mark.parametrize(
    ("text", "parts"),
    [
        ("Receive the PR and check its completeness.", ["Receive the PR", "Check its completeness"]),
        ("Submit and negotiate the variation", ["Submit and negotiate the variation"]),
        ("Coordinate loading and dispatch with the teams", ["Coordinate loading and dispatch with the teams"]),
        ("Verify legal documents (CR, VAT, bank letter)", ["Verify CR", "Verify VAT", "Verify bank letter"]),
        ("Verify acquisition and purchase requisitions", ["Verify acquisition and purchase requisitions"]),
    ],
)
def test_a_step_is_split_only_where_a_second_action_starts(db, text, parts):
    assert list_model.split_step(text, list_model._verbs()) == parts


@pytest.mark.parametrize(
    ("text", "steps"),
    [
        ("Prepare audit plan2. Review requirements3. Collect evidence", ["Prepare audit plan", "Review requirements", "Collect evidence"]),
        ("1. Verify the item; 2. Check the status; 3. Release it", ["Verify the item", "Check the status", "Release it"]),
        ("1. Follow clause 4. General rules apply", ["Follow clause 4. General rules apply"]),
        ("1. First\n2. 2. Second", ["First", "Second"]),
    ],
)
def test_steps_that_were_written_on_one_line(text, steps):
    assert [s for g in activity_list.outline(text) for s in g["steps"]] == steps


@pytest.mark.django_db
def test_the_rules_give_a_valid_model_for_every_process_of_the_bank(bank, demo):
    parent = ProcessNode.objects.get(code="PRO")
    for p in bank.values():
        node = ProcessNode(
            code=p["code"], name=p["name"], level=3, parent=parent, to_be_activities=p["to_be_activities"], sub_job_family="X"
        )
        spec = list_model._by_rules(node)
        n = len(list_model.steps_of(node))
        assert sorted(s for a in spec["activities"] for s in a["steps"]) == list(range(1, n + 1)), p["code"]
        for a in spec["activities"]:
            assert a["name"] and len(a["name"]) <= 250


@pytest.mark.django_db
def test_checks_and_approvals_become_decisions(demo):
    node = ProcessNode.objects.get(code="PRO-SCM-15-030")
    node.to_be_activities = LIST
    acts = list_model._by_rules(node)["activities"]
    assert [t["description"] for t in acts[0]["tasks"]] == ["Receive the purchase requisition", "Check its completeness"]
    assert acts[1]["exits"] == [{"label": "Yes", "target": "04"}, {"label": "No", "target": "03"}] and acts[2]["next"] == "02"
    assert acts[3]["role"] == list_model.APPROVER and acts[3]["exits"][1]["target"] == "03"
    assert acts[4]["system"] == "Oracle" and acts[0]["description"].startswith("Receive the purchase requisition and check")
    clean, problems = generator.normalise(node, list_model._by_rules(node))
    assert not problems and not [w for w in clean["warnings"] if "No path" in w["message"]]


# ---------------------------------------------------------------------------------------------- generating
@pytest.fixture
def process(demo):
    p = ProcessNode.objects.create(
        code="PRO-SCM-15-900", name="Buy an item", level=3, parent=ProcessNode.objects.get(code="PRO"), to_be_activities=LIST
    )
    return p


def test_both_versions_are_made_and_can_be_compared(modeler, process):
    r = modeler.post(f"{NODES}/{process.code}/model-from-list/", {"style": "both"}, format="json")
    assert r.status_code == 201, r.data
    first, second = ProcessVersion.objects.filter(process=process).order_by("created_at")
    assert [(v.version, v.status) for v in (first, second)] == [("1.0", "Superseded"), ("1.1", "Draft")]
    assert second.based_on == first and second.note.startswith("Enhanced: 5 listed steps as 5 activities")
    d = modeler.get(f"{VERSIONS}/compare/", {"a": first.pk, "b": second.pk}).data
    assert (d["added"], d["removed"]) == ([], []) and d["changed"] and d["target"]["gateways"] == 2 and d["target"]["l5_tasks"] > 0
    # the activities, roles and tasks are those of the newest draft; the profile is not filled in with labels
    names = list(Activity.objects.filter(process=process, in_current_model=True).order_by("order").values_list("name", flat=True))
    assert "Obtain approval" in names[3] and Task.objects.filter(activity__process=process).exists()
    process.refresh_from_db()
    assert (process.start_trigger, process.outcome) == ("", "")


def test_a_draft_somebody_worked_on_is_kept(modeler, process):
    modeler.post(f"{NODES}/{process.code}/model-from-list/", {"style": "listed"}, format="json")
    act = Activity.objects.filter(process=process).order_by("order").first()
    modeler.patch(f"/api/v1/processes/activities/{act.pk}/", {"description": "My own words"}, format="json")
    modeler.post(f"{NODES}/{process.code}/model-from-list/", {"style": "enhanced"}, format="json")
    old, new = ProcessVersion.objects.filter(process=process).order_by("created_at")
    assert "My own words" in old.bpmn_xml and "My own words" not in new.bpmn_xml
    # an earlier version cannot be edited or submitted
    assert modeler.put(f"{VERSIONS}/{old.pk}/model/", {"bpmn_xml": old.bpmn_xml}, format="json").status_code == 409
    assert modeler.post(f"{VERSIONS}/{old.pk}/submit/", {}, format="json").status_code == 409
    # discarding the new draft opens it again, with its details
    assert modeler.delete(f"{VERSIONS}/{new.pk}/").status_code == 204
    old.refresh_from_db()
    act.refresh_from_db()
    assert (old.status, act.description) == ("Draft", "My own words")


def test_the_tasks_follow_the_version_that_is_worked_on(modeler, process):
    modeler.post(f"{NODES}/{process.code}/model-from-list/", {"style": "both"}, format="json")
    first, second = ProcessVersion.objects.filter(process=process).order_by("created_at")
    tasks = Task.objects.filter(activity__process=process, activity__in_current_model=True)
    drawn = [t.description for t in tasks.order_by("activity__order", "order")]
    assert drawn
    # the first version has activities only: on going on from it there are no tasks; discarding that brings none either
    modeler.post(f"{VERSIONS}/{first.pk}/new-draft/", {}, format="json")
    assert not tasks.exists()
    r = modeler.post(f"{VERSIONS}/{second.pk}/new-draft/", {}, format="json")
    assert [t.description for t in tasks.order_by("activity__order", "order")] == drawn
    assert modeler.delete(f"{VERSIONS}/{r.data['id']}/").status_code == 204
    second.refresh_from_db()
    assert second.status == "Draft" and [t.description for t in tasks.order_by("activity__order", "order")] == drawn


def test_going_on_from_an_earlier_version(modeler, process):
    modeler.post(f"{NODES}/{process.code}/model-from-list/", {"style": "both"}, format="json")
    first, second = ProcessVersion.objects.filter(process=process).order_by("created_at")
    r = modeler.post(f"{VERSIONS}/{first.pk}/new-draft/", {}, format="json")
    assert r.status_code == 201 and r.data["version"] == "1.2"
    second.refresh_from_db()
    assert second.status == "Superseded"
    names = set(Activity.objects.filter(process=process, in_current_model=True).values_list("name", flat=True))
    assert names == {t.name for t in bpmn.parse(first.bpmn_xml).tasks}
    # and from the open draft itself: it is kept, work goes on in a copy
    r = modeler.post(f"{VERSIONS}/{r.data['id']}/new-draft/", {"note": "Next idea"}, format="json")
    assert r.data["version"] == "1.3" and ProcessVersion.objects.filter(process=process, status="Draft").count() == 1


def test_a_preview_saves_nothing_and_rights_hold(modeler, viewer, client_for, process):
    r = viewer.get(f"{NODES}/{process.code}/model-from-list/")
    assert r.status_code == 200 and r.data["bpmn_xml"].startswith("<?xml") and len(r.data["steps"]) == 5 and not r.data["designed"]
    assert not process.versions.exists()
    for client in (viewer, client_for("modeler.accounting")):
        assert client.post(f"{NODES}/{process.code}/model-from-list/", {}, format="json").status_code in (403, 404)
    assert modeler.post(f"{NODES}/{process.code}/model-from-list/", {"style": "nice"}, format="json").status_code == 409
    ProcessNode.objects.filter(pk=process.pk).update(to_be_activities="")
    assert modeler.get(f"{NODES}/{process.code}/model-from-list/").status_code == 409


def test_a_model_in_review_or_approved_is_never_replaced(modeler, demo):
    node = ProcessNode.objects.filter(versions__status="In review", versions__kind="To-Be", parent__parent__code="SCM").first()
    ProcessNode.objects.filter(pk=node.pk).update(to_be_activities=LIST)
    assert modeler.post(f"{NODES}/{node.code}/model-from-list/", {}, format="json").data["error"]["code"] == "in_review"
    node.versions.filter(status="In review").update(status="Draft")
    approved = services.current_version(node)
    before = approved.bpmn_xml
    assert modeler.post(f"{NODES}/{node.code}/model-from-list/", {}, format="json").status_code == 201
    approved.refresh_from_db()
    assert (approved.status, approved.bpmn_xml) == ("Approved", before)


# ---------------------------------------------------------------------------------------------- the first models of supply chain
@pytest.mark.django_db
def test_the_supply_chain_models_are_loaded_once(demo):
    from apps.processes import process_index

    process_index.load_hierarchy()
    process_bank.load()
    keep = {"PRO-SCM-15-028", "PRO-SCM-15-030"}  # they have models already
    some = {"PTP-SCM-15-001", "WHM-SCM-15-042", *keep}
    ProcessNode.objects.filter(level=3, parent__parent__code="SCM").exclude(code__in=some).delete()
    before = {v.pk for v in ProcessVersion.objects.filter(process__code__in=keep)}
    out = list_model.load_starters()
    assert set(out["added"]) == some - keep and set(out["skipped"]) == keep
    assert {v.pk for v in ProcessVersion.objects.filter(process__code__in=keep)} == before
    p = ProcessNode.objects.get(code="WHM-SCM-15-042")
    assert [(v.version, v.status) for v in p.versions.order_by("created_at")] == [("1.0", "Superseded"), ("1.1", "Draft")]
    d = services.compare_versions(*p.versions.order_by("created_at"))
    assert d["base"]["tasks"] == 10 and d["target"]["tasks"] == 8 and d["changed"] and not d["added"]
    lanes = set(p.lanes.values_list("name", flat=True))
    assert p.sub_job_family in lanes and p.lanes.get(name=p.sub_job_family).sub_job_family_id
    checks = {c["id"]: c["ok"] for c in standard.checks(p)}
    assert all(checks[k] for k in ("l4_size", "l4_role", "l4_naming", "l4_decisions", "l5_coverage", "l5_wording", "l5_verb"))
    # deleted models do not come back
    p.versions.all().delete()
    assert list_model.load_starters() == {"added": [], "skipped": []}


def test_another_list_is_not_modelled_with_the_design(modeler, demo):
    node = ProcessNode.objects.create(
        code="PTP-SCM-15-002", name="Other", level=3, parent=ProcessNode.objects.get(code="PRO"), to_be_activities="1. Count the stock"
    )
    r = modeler.get(f"{NODES}/{node.code}/model-from-list/").data
    assert not r["designed"] and [a["name"] for a in r["spec"]["activities"]] == ["Count the stock"]


# ---------------------------------------------------------------------------------------------- the drawing
def _collisions(xml: str) -> list[tuple]:
    """Sequence flows that run through a box, an event or a gateway, or over the name of one."""
    root = ET.fromstring(xml)
    boxes, names, lines, ends = {}, {}, {}, {}
    flows = [el for el in root.iter() if el.tag.endswith("}sequenceFlow")]
    plane = next(el for el in root.iter() if el.tag.endswith("}BPMNPlane"))  # the model itself, not the drawings inside activities
    for el in [*flows, *plane]:
        tag, ref = el.tag.split("}")[1], el.get("bpmnElement", "")
        if tag == "sequenceFlow":
            ends[el.get("id")] = (el.get("sourceRef"), el.get("targetRef"))
        elif tag == "BPMNShape" and el.get("isHorizontal") != "true":
            boxes[ref] = tuple(float(el[0].get(k)) for k in ("x", "y", "width", "height"))
            if len(el) > 1:
                names[ref] = tuple(float(el[1][0].get(k)) for k in ("x", "y", "width", "height"))
        elif tag == "BPMNEdge":
            lines[ref] = [(float(p.get("x")), float(p.get("y"))) for p in el if p.tag.endswith("waypoint")]
    found = []
    for flow in ends.keys() & lines.keys():
        for (ax, ay), (bx, by) in zip(lines[flow], lines[flow][1:], strict=False):
            for ref, (x, y, w, h) in [*boxes.items(), *names.items()]:
                if min(ax, bx) < x + w - 2 and max(ax, bx) > x + 2 and min(ay, by) < y + h - 2 and max(ay, by) > y + 2:
                    found.append((flow, ref))
    return found


@pytest.mark.django_db
def test_no_line_runs_through_a_shape_or_a_name(demo, bank):
    parent = ProcessNode.objects.get(code="PRO")
    for code in list_model.designs():
        p = ProcessNode(pk=0, code=code, name=bank[code]["name"], level=3, parent=parent, to_be_activities=bank[code]["to_be_activities"])
        xml = generator.preview(p, list_model.spec(p, "enhanced", ""), with_tasks=True)["bpmn_xml"]
        assert not _collisions(xml), code
        assert not _collisions(task_view(xml)["bpmn_xml"]), code


@pytest.mark.django_db
def test_every_box_of_the_tasks_view_names_its_activity(demo, bank):
    """The frames around the tasks of an activity are drawn from this."""
    code = "PRO-SCM-15-029"
    p = ProcessNode(pk=0, code=code, name="Track the submittals", level=3, parent=ProcessNode.objects.get(code="PRO"))
    p.to_be_activities = bank[code]["to_be_activities"]
    xml = generator.preview(p, list_model.spec(p, "enhanced", ""), with_tasks=True)["bpmn_xml"]
    names = {el.get("id"): el.get("name") for el in ET.fromstring(xml).iter() if el.get("id", "").startswith("T-")}
    marks = [el for el in ET.fromstring(task_view(xml)["bpmn_xml"]).iter() if el.tag.endswith("}task") and el.get("activity")]
    assert len(marks) > 5
    for m in marks:
        assert m.get("activityName") and m.get("activityName") == names[m.get("activity")]


@pytest.mark.parametrize("words", [2, 12, 30, 45])
def test_the_whole_name_fits_into_its_box(words):
    """A box is as large as its name needs, stays inside its lane, and all boxes of a model have the same height."""
    from xml.etree import ElementTree as ET

    from apps.processes import generator
    from apps.processes.routing import box_size

    name = " ".join(["Verify", "the", "supporting", "documents"] * 12).split()[:words]
    row = {"role": "Buyer", "kind": "user", "gateway": "exclusive", "tasks": []}
    clean = {
        "roles": [{"name": "Buyer"}],
        "activities": [row | {"seq": "01", "id": "T-1", "name": " ".join(name)}, row | {"seq": "02", "id": "T-2", "name": "Pay"}],
        "start_event": "none",
        "end_event": "end",
    }
    xml = generator.build_xml("X", "Check", clean, "Start", "End")
    box = {}
    for shape in ET.fromstring(xml).iter("{http://www.omg.org/spec/BPMN/20100524/DI}BPMNShape"):  # noqa: S314 — our own text
        b = shape.find("{http://www.omg.org/spec/DD/20100524/DC}Bounds")
        box[shape.get("bpmnElement")] = [float(b.get(k)) for k in ("x", "y", "width", "height")]
    (x1, y1, w1, h1), (x2, y2, _w2, h2) = box["T-1"], box["T-2"]
    assert w1 * h1 >= 80 * 140 and h1 >= box_size(" ".join(name), w1)[1] and (y1, h1) == (y2, h2)
    lane = box["L-X-01"]
    assert lane[1] < y1 and y1 + h1 < lane[1] + lane[3] and x1 + w1 + 40 <= x2


@pytest.mark.django_db
def test_models_drawn_earlier_get_room_for_their_names(demo):
    """Open drafts and earlier versions get larger boxes; the meaning stays, and what was approved or is in review is not touched."""
    from apps.processes import bpmn, generator
    from apps.processes.models import ProcessVersion
    from apps.processes.roomy import make_room, roomy

    row = {"role": "Buyer", "kind": "user", "gateway": "exclusive", "tasks": []}
    long = "Verify that the request is approved by the authorised person and review all of its supporting documents and terms"
    clean = {
        "roles": [{"name": "Buyer"}],
        "activities": [row | {"seq": "01", "id": "T-1", "name": "Pay the invoice"}, row | {"seq": "02", "id": "T-2", "name": "Close it"}],
        "start_event": "none",
        "end_event": "end",
    }
    old = generator.build_xml("X", "Check", clean, "Start", "End").replace('name="Close it"', f'name="{long}"')
    new = roomy(old)
    assert new and roomy(new) is None and repr(bpmn.parse(new)) == repr(bpmn.parse(old)) and not _collisions(new)

    make_room()
    draft = ProcessVersion.objects.filter(status="Draft").first()
    approved = ProcessVersion.objects.filter(status="Approved").first()
    ProcessVersion.objects.filter(pk__in=(draft.pk, approved.pk)).update(bpmn_xml=old)
    assert make_room() == 1 and make_room() == 0
    draft.refresh_from_db()
    approved.refresh_from_db()
    assert draft.bpmn_xml == new and approved.bpmn_xml == old
