"""An L4 activity with two or more L5 tasks is a collapsed sub-process whose own diagram shows the tasks."""

import re

import pytest
from defusedxml import ElementTree as ET

from apps.processes import bpmn, bpmn_meta, services
from apps.processes.models import Activity, ProcessNode, ProcessVersion, Task

CODE = "ACM-FIN-13-066"
B = "{http://www.omg.org/spec/BPMN/20100524/MODEL}"
DI = "{http://www.omg.org/spec/BPMN/20100524/DI}"
ACT = f"T-{CODE}-03"


def _draft(code=CODE):
    return ProcessVersion.objects.get(process__code=code, kind="To-Be", status="Draft")


def _act(task_id=ACT):
    return Activity.objects.get(process__code=CODE, task_id=task_id)


def _el(xml, element_id):
    return next((e for e in ET.fromstring(xml.encode()).iter() if e.get("id") == element_id), None)


def _kind(el):
    return el.tag.rsplit("}", 1)[-1]


def _chain(xml, task_id):
    """Names along the arrows from the start to the end event of an activity's own diagram."""
    sub = _el(xml, task_id)
    nodes = {c.get("id"): c for c in sub if c.get("id")}
    nxt = {f.get("sourceRef"): f.get("targetRef") for f in sub.findall(f"{B}sequenceFlow")}
    cur, names = sub.find(f"{B}startEvent").get("id"), []
    while cur in nxt:
        cur = nxt[cur]
        names.append(nodes[cur].get("name"))
    assert _kind(nodes[cur]) == "endEvent"
    return names[:-1]


def _tasks(act):
    return list(act.tasks.order_by("order").values_list("description", flat=True))


def _save(client, xml, base):
    r = client.put(f"/api/v1/processes/versions/{_draft().pk}/model/", {"bpmn_xml": xml, "base_xml": base}, format="json")
    assert r.status_code == 200, r.content


def _sound(xml):
    """Every reference resolves, ids are unique and everything drawn is in the diagram of its own (sub-)process."""
    bpmn.parse(xml)
    root = ET.fromstring(xml.encode())
    ids = [e.get("id") for e in root.iter() if e.get("id")]
    assert len(ids) == len(set(ids)), {i for i in ids if ids.count(i) > 1}
    for f in root.iter(f"{B}sequenceFlow"):
        assert {f.get("sourceRef"), f.get("targetRef")} <= set(ids)
    for tag in ("incoming", "outgoing"):
        assert {(e.text or "").strip() for e in root.iter(f"{B}{tag}")} <= set(ids)
    planes = {p.get("bpmnElement"): {d.get("bpmnElement") for d in p} for p in root.iter(f"{DI}BPMNPlane")}
    drawn = [d for refs in planes.values() for d in refs]
    assert set(drawn) | set(planes) <= set(ids) and len(drawn) == len(set(drawn))
    for sub_id, el in bpmn.l4_sub_processes(root).items():
        steps = {c.get("id") for c in el if c.get("id") and (_kind(c).endswith(("ask", "Event", "Gateway")) or _kind(c) == "sequenceFlow")}
        assert steps <= planes[sub_id]


@pytest.mark.django_db
def test_accounts_payable_models_have_an_l5_diagram_per_activity(lead):
    for code in ProcessNode.objects.filter(code__startswith="ACM-FIN-13-", level=3).values_list("code", flat=True):
        xml = _draft(code).bpmn_xml
        _sound(xml)
        assert "L5A-" not in xml  # the text lists are a view, not part of the model
        main = ET.fromstring(xml.encode()).find(f"{DI}BPMNDiagram/{DI}BPMNPlane")
        assert _kind(_el(xml, main.get("bpmnElement"))) == "collaboration"  # the process opens first
        for act in Activity.objects.filter(process__code=code, in_current_model=True):
            el, tasks = _el(xml, act.task_id), _tasks(act)
            assert act.bpmn_type != "subProcess"  # it keeps its own type
            if len(tasks) < 2:
                assert _kind(el) == act.bpmn_type
                continue
            assert _kind(el) == "subProcess"
            shape = next(s for s in main if s.get("bpmnElement") == act.task_id)
            assert shape.get("isExpanded") == "false"
            assert _chain(xml, act.task_id) == tasks


@pytest.mark.django_db
def test_task_edits_redraw_the_diagram(lead):
    act = _act()
    before = _tasks(act)
    r = lead.post("/api/v1/processes/tasks/", {"activity": act.pk, "description": "Attach the GRN", "order": 9}, format="json")
    assert r.status_code == 201, r.content
    new = Task.objects.get(pk=r.json()["id"])
    assert _chain(_draft().bpmn_xml, ACT) == [*before, "Attach the GRN"] and new.element_id
    # its type and details
    r = lead.patch(f"/api/v1/processes/tasks/{new.pk}/", {"description": "Attach the PO", "bpmn_type": "serviceTask"}, format="json")
    assert r.status_code == 200, r.content
    box = _el(_draft().bpmn_xml, new.element_id)
    assert _kind(box) == "serviceTask" and box.get("name") == "Attach the PO"
    assert lead.patch(f"/api/v1/processes/tasks/{new.pk}/", {"bpmn_type": "magic"}, format="json").status_code == 400
    # order
    ids = [new.pk, *[i for i in act.tasks.order_by("order").values_list("pk", flat=True) if i != new.pk]]
    assert lead.post("/api/v1/processes/tasks/reorder/", {"activity": act.pk, "order": ids}, format="json").status_code == 200
    assert _chain(_draft().bpmn_xml, ACT) == ["Attach the PO", *before]
    # down to one task the activity is a plain task box again, and nothing of the diagram is left behind
    for pk in ids[1:]:
        assert lead.delete(f"/api/v1/processes/tasks/{pk}/").status_code == 204
        _sound(_draft().bpmn_xml)
    xml = _draft().bpmn_xml
    assert _kind(_el(xml, ACT)) == act.bpmn_type and f'bpmnElement="{ACT}"' in xml and f"L5P-{ACT}" not in xml
    assert [t["description"] for t in bpmn_meta.read(xml)[ACT]["tasks"]] == ["Attach the PO"]
    # and it gets one again
    lead.post("/api/v1/processes/tasks/", {"activity": act.pk, "description": "Send the invoice", "order": 5}, format="json")
    assert _chain(_draft().bpmn_xml, ACT) == ["Attach the PO", "Send the invoice"]
    _sound(_draft().bpmn_xml)


@pytest.mark.django_db
def test_changes_in_the_l5_diagram_reach_the_tasks(lead):
    act = _act()
    first, *rest = act.tasks.order_by("order")
    Task.objects.filter(pk=first.pk).update(evidence_retained="Signed form")
    services.write_back(_draft())
    xml = _draft().bpmn_xml
    # rename a box, make another a system task
    edited = xml.replace(f'name="{first.description}"', 'name="Renamed in the diagram"')
    box = re.search(rf'<bpmn:(\w+) id="{re.escape(rest[0].element_id)}".*?</bpmn:\1>', edited, re.S)
    edited = edited.replace(
        box[0], box[0].replace(f"bpmn:{box[1]} ", "bpmn:serviceTask ").replace(f"</bpmn:{box[1]}>", "</bpmn:serviceTask>")
    )
    _save(lead, edited, xml)
    first.refresh_from_db()  # the same record, with its details
    assert first.description == "Renamed in the diagram" and first.evidence_retained == "Signed form"
    assert Task.objects.get(pk=rest[0].pk).bpmn_type == "serviceTask"

    # a box drawn after the last one, joined to it: a new task of the activity's role
    xml = _draft().bpmn_xml
    last = act.tasks.order_by("order").last()
    sub = re.search(rf'<bpmn:subProcess id="{ACT}".*?</bpmn:subProcess>', xml, re.S)[0]
    out = re.search(rf'<bpmn:sequenceFlow id="([^"]+)" sourceRef="{re.escape(last.element_id)}" targetRef="([^"]+)" />', sub)
    drawn = sub.replace(
        out[0],
        out[0].replace(out[2], "Activity_0new")
        + '<bpmn:manualTask id="Activity_0new" name="File the paper copy" />'
        + f'<bpmn:sequenceFlow id="Flow_0new" sourceRef="Activity_0new" targetRef="{out[2]}" />',
    )
    _save(lead, xml.replace(sub, drawn), xml)
    new = act.tasks.get(element_id="Activity_0new")
    assert _tasks(act)[-1] == "File the paper copy"
    assert new.bpmn_type == "manualTask" and new.performer == act.lane and new.system_screen == act.system
    # a box only appended to a step (two arrows out, none to the end) is lined up after it
    xml = _draft().bpmn_xml
    sub = re.search(rf'<bpmn:subProcess id="{ACT}".*?</bpmn:subProcess>', xml, re.S)[0]
    loose = '<bpmn:task id="Activity_1new" name="Inform the site" />'
    loose += '<bpmn:sequenceFlow id="Flow_1new" sourceRef="Activity_0new" targetRef="Activity_1new" />'
    _save(lead, xml.replace(sub, sub.replace("</bpmn:subProcess>", loose + "</bpmn:subProcess>")), xml)
    assert _tasks(act)[-2:] == ["File the paper copy", "Inform the site"] and _chain(_draft().bpmn_xml, ACT) == _tasks(act)
    assert act.tasks.get(element_id="Activity_1new").bpmn_type == ""  # like its activity
    # the L5 boxes never become activities
    assert not Activity.objects.filter(process__code=CODE, task_id="Activity_0new").exists()


@pytest.mark.django_db
def test_an_edit_made_meanwhile_on_the_activities_tab_is_kept(lead):
    base = _draft().bpmn_xml
    other = _act(f"T-{CODE}-02")
    r = lead.post("/api/v1/processes/tasks/", {"activity": other.pk, "description": "Check the VAT number", "order": 9}, format="json")
    assert r.status_code == 201
    first = _act().tasks.order_by("order").first()
    _save(lead, base.replace(f'name="{first.description}"', 'name="Renamed meanwhile"'), base)
    assert "Check the VAT number" in _tasks(other) and "Renamed meanwhile" in _tasks(_act())
    assert _chain(_draft().bpmn_xml, other.task_id)[-1] == "Check the VAT number"


@pytest.mark.django_db
def test_turning_an_activity_into_a_plain_box_keeps_its_tasks(lead):
    before = _tasks(_act())
    xml = _draft().bpmn_xml
    sub = re.search(rf'<bpmn:subProcess id="{ACT}".*?</bpmn:subProcess>', xml, re.S)[0]
    refs = "".join(re.findall(r"^.*?(<bpmn:incoming>.*?</bpmn:outgoing>)", sub, re.S)[:1])
    plain = f'<bpmn:manualTask id="{ACT}" name="{_act().name}">{refs}</bpmn:manualTask>'
    no_plane = re.sub(rf'<bpmndi:BPMNDiagram id="L5D-{ACT}">.*?</bpmndi:BPMNDiagram>', "", xml.replace(sub, plain), flags=re.S)
    _save(lead, no_plane, xml)
    act = _act()
    assert act.bpmn_type == "manualTask" and _tasks(act) == before
    assert _chain(_draft().bpmn_xml, ACT) == before


@pytest.mark.django_db
def test_a_diagram_with_a_decision_is_kept(lead):
    """Someone drew a decision inside the activity: tasks are added, renamed and removed around it."""
    act = _act()
    a, b = act.tasks.order_by("order")[:2]
    xml = _draft().bpmn_xml
    sub = re.search(rf'<bpmn:subProcess id="{ACT}".*?</bpmn:subProcess>', xml, re.S)[0]
    flow = re.search(
        rf'<bpmn:sequenceFlow id="([^"]+)" sourceRef="{re.escape(a.element_id)}" targetRef="{re.escape(b.element_id)}" />', sub
    )
    end = re.search(r'<bpmn:endEvent id="([^"]+)"', sub)[1]
    drawn = sub.replace(
        flow[0],
        f'<bpmn:sequenceFlow id="{flow[1]}" sourceRef="{a.element_id}" targetRef="Gateway_1" />'
        '<bpmn:exclusiveGateway id="Gateway_1" name="Any hold?" />'
        f'<bpmn:sequenceFlow id="Flow_y" name="Yes" sourceRef="Gateway_1" targetRef="{b.element_id}" />'
        f'<bpmn:sequenceFlow id="Flow_n" name="No" sourceRef="Gateway_1" targetRef="{end}" />',
    )
    plane = f'<bpmndi:BPMNPlane id="L5P-{ACT}" bpmnElement="{ACT}">'
    di = "".join(
        f'<bpmndi:BPMNEdge id="{i}_di" bpmnElement="{i}"><di:waypoint x="1" y="1" /><di:waypoint x="9" y="1" /></bpmndi:BPMNEdge>'
        for i in ("Flow_y", "Flow_n")
    )
    di += '<bpmndi:BPMNShape id="Gateway_1_di" bpmnElement="Gateway_1"><dc:Bounds x="1" y="1" width="50" height="50" /></bpmndi:BPMNShape>'
    assert plane in xml
    _save(lead, xml.replace(sub, drawn).replace(plane, plane + di), xml)
    before = _tasks(act)
    _sound(_draft().bpmn_xml)
    assert "Gateway_1" in _draft().bpmn_xml

    r = lead.post("/api/v1/processes/tasks/", {"activity": act.pk, "description": "Attach the GRN", "order": 9}, format="json")
    new = Task.objects.get(pk=r.json()["id"])
    xml = _draft().bpmn_xml
    _sound(xml)
    into_end = [f for f in _el(xml, ACT).findall(f"{B}sequenceFlow") if f.get("targetRef") == end]
    assert [f.get("sourceRef") for f in into_end] == [new.element_id] and 'name="Any hold?"' in xml
    assert _tasks(act) == [*before, "Attach the GRN"]
    # taking out the first task joins its neighbours
    assert lead.delete(f"/api/v1/processes/tasks/{a.pk}/").status_code == 204
    xml = _draft().bpmn_xml
    _sound(xml)
    start = _el(xml, ACT).find(f"{B}startEvent").get("id")
    assert any(f.get("sourceRef") == start and f.get("targetRef") == "Gateway_1" for f in _el(xml, ACT).findall(f"{B}sequenceFlow"))


@pytest.mark.django_db
def test_grouping_sub_processes_still_hold_activities(lead):
    """PRO-SCM-15-030 groups L4 activities in sub-processes: they stay activities, with their own L5 diagrams."""
    process = ProcessNode.objects.get(code="PRO-SCM-15-030")
    grouped = set(process.activities.filter(in_current_model=True).exclude(parent_task="").values_list("task_id", flat=True))
    assert grouped
    act = process.activities.get(task_id=sorted(grouped)[0])
    act.tasks.all().delete()
    for i, d in enumerate(("Open the order", "Call the supplier"), start=1):
        Task.objects.create(activity=act, order=i, description=d, performer=act.lane, system_screen="ERP")
    draft = services.working_version(process)
    ProcessVersion.objects.filter(pk=draft.pk).update(status="Draft")  # the sample is waiting for approval
    draft.refresh_from_db()
    assert services.write_back(draft)
    draft.refresh_from_db()
    _sound(draft.bpmn_xml)
    model = bpmn.parse(draft.bpmn_xml)
    assert grouped <= {t.task_id for t in model.tasks} and set(model.sub_processes) == {"SP-030-A", "SP-030-B"}
    assert _chain(draft.bpmn_xml, act.task_id) == ["Open the order", "Call the supplier"]


@pytest.mark.django_db
def test_builder_copy_and_repeat_runs(lead):
    draft = _draft()
    xml = draft.bpmn_xml
    services.write_back(draft)
    assert _draft().bpmn_xml == xml  # nothing to do → nothing changes
    # the builder reads an activity with its diagram as one step and draws it again
    Task.objects.filter(pk=_act().tasks.first().pk).update(bpmn_type="manualTask")
    before = {a.task_id: (a.bpmn_type, _tasks(a)) for a in Activity.objects.filter(process__code=CODE, in_current_model=True)}
    spec = lead.get(f"/api/v1/processes/nodes/{CODE}/model-spec/").json()
    r = lead.post(f"/api/v1/processes/nodes/{CODE}/generate-model/", {"spec": spec}, format="json")
    assert r.status_code in (200, 201), r.content
    after = {a.task_id: (a.bpmn_type, _tasks(a)) for a in Activity.objects.filter(process__code=CODE, in_current_model=True)}
    assert after == before and _act().tasks.first().bpmn_type == "manualTask"
    _sound(_draft().bpmn_xml)
    # a copied process owns its boxes
    source = ProcessNode.objects.get(code=CODE)
    from apps.accounts.models import User

    copy = services.copy_process(source, User.objects.get(username="hub.admin"), code="ACM-FIN-13-999", name="Copy", parent=source.parent)
    copied = _draft("ACM-FIN-13-999").bpmn_xml
    _sound(copied)
    assert CODE not in copied
    for t in Task.objects.filter(activity__process=copy).exclude(element_id=""):
        assert t.element_id in copied


VIEW = "/api/v1/processes/versions/task-view/"


def _view(client, xml):
    r = client.post(VIEW, {"bpmn_xml": xml}, format="json")
    assert r.status_code == 200, r.content
    return r.json()


def _lane_of(xml, element_id):
    return [
        lane.get("name")
        for lane in ET.fromstring(xml.encode()).iter(f"{B}lane")
        if element_id in [(r.text or "").strip() for r in lane.findall(f"{B}flowNodeRef")]
    ]


def _shown_tasks(xml):
    """[(activity, order, name, element id)] of the task boxes in a Tasks (L5) view."""
    found = []
    for el in ET.fromstring(xml.encode()).iter():
        meta = el.find(f"{B}extensionElements/{{{bpmn.HUB_NS}}}task") if el.tag.startswith(B) else None
        if meta is not None and meta.get("activity"):
            found.append((meta.get("activity"), int(meta.get("order")), el.get("name"), el.get("id")))
    return sorted(found)


@pytest.mark.django_db
def test_tasks_view_replaces_every_activity_with_its_tasks(viewer):
    drafts = ProcessVersion.objects.filter(process__code__startswith="ACM-FIN", kind="To-Be", status="Draft")
    assert drafts.count() >= 7
    for draft in drafts:
        code, before = draft.process.code, draft.bpmn_xml
        view = _view(viewer, before)
        xml = view["bpmn_xml"]
        assert view["kept"] == []
        _sound(xml)
        root = ET.fromstring(xml.encode())
        assert not list(root.iter(f"{B}subProcess"))
        shown = _shown_tasks(xml)
        wanted = []
        for act in Activity.objects.filter(process__code=code, in_current_model=True):
            assert _el(xml, act.task_id) is None or act.task_id in {s[3] for s in shown}
            for i, t in enumerate(act.tasks.order_by("order"), start=1):
                wanted.append((act.task_id, i, " ".join(t.description.split())))
                box = next(s[3] for s in shown if s[:2] == (act.task_id, i))
                assert _lane_of(xml, box) == [t.performer or act.lane]
        assert [s[:3] for s in shown] == sorted(wanted)
        # the tasks of an activity follow each other
        flows = {(f.get("sourceRef"), f.get("targetRef")) for f in root.iter(f"{B}sequenceFlow")}
        for one, two in zip(shown, shown[1:], strict=False):
            if one[0] == two[0]:
                assert (one[3], two[3]) in flows
        draft.refresh_from_db()
        assert draft.bpmn_xml == before  # a view: nothing is saved
    assert viewer.post(VIEW, {"bpmn_xml": "<x/>"}, format="json").status_code == 409


@pytest.mark.django_db
def test_tasks_view_other_roles_and_activities_without_tasks(lead, viewer):
    act = _act()
    first = act.tasks.order_by("order").first()
    Task.objects.filter(pk=first.pk).update(performer="Treasury Officer")
    bare = Activity.objects.filter(process__code=CODE, in_current_model=True).exclude(pk=act.pk).first()
    bare.tasks.all().delete()
    draft = _draft()
    services.write_back(draft)
    draft.refresh_from_db()
    view = _view(viewer, draft.bpmn_xml)
    xml = view["bpmn_xml"]
    _sound(xml)
    box = next(s[3] for s in _shown_tasks(xml) if s[:2] == (ACT, 1))
    assert _lane_of(xml, box) == ["Treasury Officer"]
    assert view["kept"] == [bare.name]
    assert _el(xml, bare.task_id) is not None


@pytest.mark.django_db
def test_tasks_view_opens_groups_and_uses_the_lanes_that_are_there(viewer):
    """PRO-SCM-15-030 groups activities in two sub-processes: they open in the lanes of the process, none is doubled."""
    version = ProcessVersion.objects.filter(process__code="PRO-SCM-15-030", kind="To-Be").first()
    ProcessVersion.objects.filter(pk=version.pk).update(status="Draft")
    version.refresh_from_db()
    services.write_back(version)
    version.refresh_from_db()
    xml = _view(viewer, version.bpmn_xml)["bpmn_xml"]
    _sound(xml)
    names = [n.get("name") for n in ET.fromstring(xml.encode()).iter(f"{B}lane")]
    assert len(names) == len(set(names))
    assert _el(xml, "SP-030-A") is None


@pytest.mark.django_db
def test_drafts_of_v3_10_lose_their_task_lists(lead):
    draft = _draft()
    xml = draft.bpmn_xml
    note = f'<bpmn:textAnnotation id="L5-{ACT}"><bpmn:text>1. Old list</bpmn:text></bpmn:textAnnotation>'
    link = f'<bpmn:association id="L5A-{ACT}" sourceRef="{ACT}" targetRef="L5-{ACT}" />'
    process = xml.index("</bpmn:process>", xml.index(f'id="{ACT}"'))
    draft.bpmn_xml = xml[:process] + note + link + xml[process:]
    draft.save()
    services.write_back(draft)
    clean = _draft().bpmn_xml
    assert "Old list" not in clean and "L5A-" not in clean
    _sound(clean)


@pytest.mark.django_db
def test_tasks_follow_their_activity_to_another_role(lead):
    act = _act()
    xml = _draft().bpmn_xml
    ref = f"<bpmn:flowNodeRef>{ACT}</bpmn:flowNodeRef>"
    lanes = re.findall(r'<bpmn:lane id="[^"]+" name="([^"]+)">', xml)
    other = next(name for name in lanes if name != act.lane)
    moved = xml.replace(ref, "")
    moved = re.sub(rf'(<bpmn:lane id="[^"]+" name="{re.escape(other)}">)', rf"\1{ref}", moved)
    _save(lead, moved, xml)
    act.refresh_from_db()
    assert act.lane == other and set(act.tasks.values_list("performer", flat=True)) == {other}


# ------------------------------------------------------------------ swimlanes of the L5 tasks
ACC, SUP = "Accountant, AP and AR", "Supervisor, AP and AR"


def _lanes(xml, task_id=ACT):
    """{lane name: [names of the tasks in it]} of an L5 diagram, checked against where the boxes are drawn."""
    sub = _el(xml, task_id)
    frame = sub.find(f"{B}laneSet/{B}lane")
    assert frame.get("name") == sub.get("name")
    bounds = {}
    for s in ET.fromstring(xml.encode()).iter(f"{DI}BPMNShape"):
        b = s.find("{http://www.omg.org/spec/DD/20100524/DC}Bounds")
        bounds[s.get("bpmnElement")] = tuple(float(b.get(k)) for k in ("x", "y", "width", "height"))
    nodes = {c.get("id"): c for c in sub if c.get("id")}
    fx, fy, fw, fh = bounds[frame.get("id")]
    out, listed, bottom = {}, [], fy
    for lane in frame.findall(f"{B}childLaneSet/{B}lane"):
        x, y, w, h = bounds[lane.get("id")]
        assert y == pytest.approx(bottom) and x + w == pytest.approx(fx + fw)  # stacked without gaps
        bottom = y + h
        refs = [r.text for r in lane.findall(f"{B}flowNodeRef")]
        listed += refs
        for r in refs:
            bx, by, bw, bh = bounds[r]
            assert x <= bx and bx + bw <= x + w and y <= by and by + bh <= y + h, (lane.get("name"), r)
        out[lane.get("name")] = [nodes[r].get("name") for r in refs if _kind(nodes[r]).endswith("ask")]
    assert bottom == pytest.approx(fy + fh)
    flow_nodes = [i for i, c in nodes.items() if _kind(c).endswith(("ask", "Event", "Gateway"))]
    assert sorted(listed) == sorted(flow_nodes)  # every step stands in exactly one lane
    return out


@pytest.mark.django_db
def test_every_l5_diagram_has_the_swimlanes_of_its_performers(lead):
    for code in ProcessNode.objects.filter(code__startswith="ACM-FIN-13-", level=3).values_list("code", flat=True):
        xml = _draft(code).bpmn_xml
        for act in Activity.objects.filter(process__code=code, in_current_model=True):
            if act.tasks.count() > 1:
                assert _lanes(xml, act.task_id) == {act.lane: _tasks(act)}
        assert bpmn.parse(xml).lanes == [ACC, SUP]  # the lanes inside are not swimlanes of the process


@pytest.mark.django_db
def test_performers_and_swimlanes_follow_each_other(lead):
    act = _act()
    first, second = act.tasks.order_by("order")[:2]
    # task list → diagram, also for a role the process did not have
    r = lead.patch(f"/api/v1/processes/tasks/{second.pk}/", {"performer": "Tax Specialist"}, format="json")
    assert r.status_code == 200, r.content
    xml = _draft().bpmn_xml
    _sound(xml)
    assert _lanes(xml) == {act.lane: [first.description], "Tax Specialist": [second.description]}
    assert _chain(xml, ACT) == _tasks(act)
    role = act.process.lanes.get(name="Tax Specialist")
    assert role.in_model and "Tax Specialist" not in bpmn.parse(xml).lanes
    assert lead.delete(f"/api/v1/processes/lanes/{role.pk}/").status_code == 409
    # diagram → task list: the box is dragged into the other lane
    sub = re.search(rf'<bpmn:subProcess id="{ACT}".*?</bpmn:subProcess>', xml, re.S)[0]
    ref = f"<bpmn:flowNodeRef>{first.element_id}</bpmn:flowNodeRef>"
    moved = sub.replace(ref, "")
    moved = re.sub(r'(<bpmn:lane id="[^"]+" name="Tax Specialist">)', rf"\1{ref}", moved)
    _save(lead, xml.replace(sub, moved), xml)
    first.refresh_from_db()
    assert first.performer == "Tax Specialist"
    assert _lanes(_draft().bpmn_xml) == {"Tax Specialist": [first.description, second.description]}
    # a lane renamed in the diagram gives its tasks to that role; a role renamed in the list renames the lane
    xml = _draft().bpmn_xml
    _save(lead, xml.replace('name="Tax Specialist"', 'name="Tax Analyst"'), xml)
    assert set(act.tasks.values_list("performer", flat=True)) == {"Tax Analyst"}
    role = act.process.lanes.get(name="Tax Analyst")
    assert lead.patch(f"/api/v1/processes/lanes/{role.pk}/", {"name": "Tax Officer"}, format="json").status_code == 200
    assert set(act.tasks.values_list("performer", flat=True)) == {"Tax Officer"}
    assert 'name="Tax Officer"' in _draft().bpmn_xml and "Tax Analyst" not in _draft().bpmn_xml
    # back to the role of the activity: the other role leaves the model
    for t in act.tasks.all():
        lead.patch(f"/api/v1/processes/tasks/{t.pk}/", {"performer": act.lane}, format="json")
    assert _lanes(_draft().bpmn_xml) == {act.lane: _tasks(act)}
    assert not act.process.lanes.get(name="Tax Officer").in_model


@pytest.mark.django_db
def test_one_task_of_another_role_gets_a_diagram(lead):
    act = _act()
    keep, *rest = act.tasks.order_by("order")
    for t in rest:
        lead.delete(f"/api/v1/processes/tasks/{t.pk}/")
    assert _kind(_el(_draft().bpmn_xml, ACT)) == act.bpmn_type
    lead.patch(f"/api/v1/processes/tasks/{keep.pk}/", {"performer": "Tax Specialist"}, format="json")
    assert _lanes(_draft().bpmn_xml) == {"Tax Specialist": [keep.description]}


@pytest.mark.django_db
def test_swimlanes_of_a_diagram_with_a_decision(lead):
    """The drawing of the modeler is kept: only the box whose performer changed moves."""
    act = _act()
    a, b = act.tasks.order_by("order")[:2]
    xml = _draft().bpmn_xml
    sub = re.search(rf'<bpmn:subProcess id="{ACT}".*?</bpmn:subProcess>', xml, re.S)[0]
    flow = re.search(
        rf'<bpmn:sequenceFlow id="([^"]+)" sourceRef="{re.escape(a.element_id)}" targetRef="{re.escape(b.element_id)}" />', sub
    )
    end = re.search(r'<bpmn:endEvent id="([^"]+)"', sub)[1]
    drawn = sub.replace(
        flow[0],
        f'<bpmn:sequenceFlow id="{flow[1]}" sourceRef="{a.element_id}" targetRef="Gateway_1" />'
        '<bpmn:exclusiveGateway id="Gateway_1" name="Any hold?" />'
        f'<bpmn:sequenceFlow id="Flow_y" sourceRef="Gateway_1" targetRef="{b.element_id}" />'
        f'<bpmn:sequenceFlow id="Flow_n" sourceRef="Gateway_1" targetRef="{end}" />',
    ).replace(
        f"<bpmn:flowNodeRef>{a.element_id}</bpmn:flowNodeRef>",
        f"<bpmn:flowNodeRef>{a.element_id}</bpmn:flowNodeRef><bpmn:flowNodeRef>Gateway_1</bpmn:flowNodeRef>",
    )
    where = re.search(rf'bpmnElement="{re.escape(b.element_id)}"[^>]*>\s*<dc:Bounds x="([\d.]+)" y="([\d.]+)"', xml)
    gx, gy = float(where[1]) - 52, float(where[2]) + 15
    plane = f'<bpmndi:BPMNPlane id="L5P-{ACT}" bpmnElement="{ACT}">'
    di = f'<bpmndi:BPMNShape id="Gateway_1_di" bpmnElement="Gateway_1"><dc:Bounds x="{gx}" y="{gy}" width="50" height="50" /></bpmndi:BPMNShape>'
    di += "".join(
        f'<bpmndi:BPMNEdge id="{i}_di" bpmnElement="{i}"><di:waypoint x="{gx + 50}" y="{gy}" /><di:waypoint x="{gx + 60}" y="{gy}" /></bpmndi:BPMNEdge>'
        for i in ("Flow_y", "Flow_n")
    )
    _save(lead, xml.replace(sub, drawn).replace(plane, plane + di), xml)
    before = _lanes(_draft().bpmn_xml)
    assert list(before) == [act.lane]
    lead.patch(f"/api/v1/processes/tasks/{b.pk}/", {"performer": SUP}, format="json")
    xml = _draft().bpmn_xml
    _sound(xml)
    lanes = _lanes(xml)
    assert lanes[SUP] == [b.description] and 'name="Any hold?"' in xml
    lead.patch(f"/api/v1/processes/tasks/{b.pk}/", {"performer": act.lane}, format="json")
    assert set(_lanes(_draft().bpmn_xml)[act.lane]) == set(before[act.lane])
    assert list(_lanes(_draft().bpmn_xml)) == [act.lane]
    r = lead.post(
        "/api/v1/processes/tasks/", {"activity": act.pk, "description": "Attach the GRN", "performer": SUP, "order": 9}, format="json"
    )
    assert r.status_code == 201
    _sound(_draft().bpmn_xml)
    assert _lanes(_draft().bpmn_xml)[SUP] == ["Attach the GRN"]


@pytest.mark.django_db
def test_the_builder_sets_performers_types_and_swimlanes(lead):
    url = f"/api/v1/processes/nodes/{CODE}/"
    spec = lead.get(url + "model-spec/").json()
    step = next(a for a in spec["activities"] if a.get("task_id") == ACT)
    step["tasks"][0] |= {"performer": "Tax Specialist", "bpmn_type": "manualTask"}
    step["tasks"].append({"description": "Archive the package", "performer": SUP, "bpmn_type": "User task"})
    shown = lead.post(url + "generate-model/", {"spec": spec, "preview": True}, format="json").json()
    assert shown["ok"], shown
    lanes = _lanes(shown["bpmn_xml"])  # the preview shows the L5 diagrams too
    assert lanes["Tax Specialist"] == [step["tasks"][0]["description"]] and lanes[SUP] == ["Archive the package"]
    _sound(shown["bpmn_xml"])
    assert bpmn.parse(shown["bpmn_xml"]).lanes == [ACC, SUP]  # no empty swimlane in the process
    assert not Task.objects.filter(performer="Tax Specialist").exists()
    r = lead.post(url + "generate-model/", {"spec": spec}, format="json")
    assert r.status_code in (200, 201), r.content
    assert _lanes(_draft().bpmn_xml) == lanes
    act = _act()
    assert act.tasks.order_by("order").first().bpmn_type == "manualTask" and act.process.lanes.get(name="Tax Specialist").in_model
    again = lead.get(url + "model-spec/").json()
    step = next(a for a in again["activities"] if a.get("task_id") == ACT)
    assert step["tasks"][0]["performer"] == "Tax Specialist" and step["tasks"][0]["bpmn_type"] == "manualTask"
    step["tasks"][0]["bpmn_type"] = "magic"
    bad = lead.post(url + "generate-model/", {"spec": again, "preview": True}, format="json").json()
    assert not bad["ok"] and "magic" in bad["problems"][0]["message"]


@pytest.mark.django_db
def test_every_existing_process_has_its_model_at_l4_and_l5(viewer):
    """The 8 Accounting Management and 2 Procurement Operations processes, in every To-Be version."""
    processes = ProcessNode.objects.filter(level=3)
    assert processes.count() == 10
    for process in processes:
        acts = {a.task_id: _tasks(a) for a in process.activities.filter(in_current_model=True)}
        assert acts and all(acts.values()), process.code
        for version in process.versions.filter(kind="To-Be"):
            _sound(version.bpmn_xml)
            model = bpmn.parse(version.bpmn_xml)
            assert {t.task_id for t in model.tasks} == set(acts) and all(t.lane for t in model.tasks)
            for task_id, tasks in acts.items():
                if len(tasks) > 1:
                    assert _kind(_el(version.bpmn_xml, task_id)) == "subProcess", (process.code, version.version, task_id)
            view = _view(viewer, version.bpmn_xml)
            assert view["kept"] == []
            assert len(_shown_tasks(view["bpmn_xml"])) == sum(len(t) for t in acts.values())


@pytest.mark.django_db
def test_recorded_tasks_are_drawn_into_an_approved_model_once(viewer):
    from apps.core.models import AuditEntry

    version = ProcessVersion.objects.get(process__code="PRO-SCM-15-028", kind="To-Be", status="Approved")
    drawn = version.bpmn_xml
    # the model as it was approved, without tasks
    act = version.process.activities.filter(in_current_model=True).first()
    plain = services.starter_bpmn("X", "Y")
    first = bpmn.parse(plain).tasks[0].task_id
    version.process.activities.exclude(pk=act.pk).update(in_current_model=False)
    plain = plain.replace(first, act.task_id)
    ProcessVersion.objects.filter(pk=version.pk).update(bpmn_xml=plain)
    before = [(t.name, t.bpmn_type, t.lane) for t in bpmn.parse(plain).tasks]
    Activity.objects.filter(pk=act.pk).update(bpmn_type=before[0][1])
    entries = AuditEntry.objects.count()
    assert [v.pk for v in services.complete_tasks(version.process)] == [version.pk]
    assert services.complete_tasks(version.process) == []  # once
    version.refresh_from_db()
    assert version.status == "Approved" and version.bpmn_xml != drawn
    assert [(t.name, t.bpmn_type, t.lane) for t in bpmn.parse(version.bpmn_xml).tasks] == before
    assert all(t in version.bpmn_xml for t in _tasks(act))
    assert AuditEntry.objects.count() == entries + 1
