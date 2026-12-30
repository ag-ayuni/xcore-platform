"""
The model builder and the model say the same thing: whatever is changed in the wizard is in the BPMN model — on the
diagram (L4), inside every activity (L5) and in both views — and nothing else changes.
"""

from __future__ import annotations

import copy

import pytest
from defusedxml import ElementTree as ET

from apps.processes import bpmn, services
from apps.processes.models import Lane, ProcessNode, ProcessVersion

from .conftest import _client

B = f"{{{bpmn.BPMN_NS}}}"
CODE = "ACM-FIN-13-095"
AP = ["ACM-FIN-13-059", "ACM-FIN-13-066", "ACM-FIN-13-069", "ACM-FIN-13-086"]
AP += ["ACM-FIN-13-094", "ACM-FIN-13-095", "ACM-FIN-13-097", "ACM-FIN-13-115"]
URL = "/api/v1/processes/nodes/{}/{}/"


def local(el):
    return el.tag.rsplit("}", 1)[-1]


class Model:
    """The working model read with a plain XML parser, not with the code under test."""

    def __init__(self, code=CODE, xml=None):
        self.process = ProcessNode.objects.get(code=code)
        self.xml = xml or services.working_version(self.process).bpmn_xml
        self.root = ET.fromstring(self.xml.encode())
        self.proc = self.root.find(f"{B}process")
        self.nodes = {n.get("id"): n for n in self.proc if n.get("id")}

    def label(self, node_id):
        n = self.nodes[node_id]
        return (n.get("name") or "").strip() or local(n)

    @property
    def flows(self):
        rows = self.proc.findall(f"{B}sequenceFlow")
        return sorted((self.label(f.get("sourceRef")), f.get("name") or "", self.label(f.get("targetRef"))) for f in rows)

    @property
    def lanes(self):
        lanes = self.proc.findall(f"{B}laneSet/{B}lane")
        return [(x.get("name"), sorted(self.label(r.text.strip()) for r in x.findall(f"{B}flowNodeRef"))) for x in lanes]

    @property
    def activities(self):
        return {n.get("name"): n for n in self.nodes.values() if local(n) in bpmn.TASK_TYPES | {"subProcess"}}

    def tasks(self, activity):
        """[(task, its swimlane)] drawn inside an activity, from left to right."""
        sub = self.activities[activity]
        where = {r.text.strip(): x.get("name") for x in sub.iter(f"{B}lane") for r in x.findall(f"{B}flowNodeRef")}
        pos = bpmn.positions(self.root)
        boxes = [n for n in sub if local(n) in bpmn.TASK_TYPES]
        return [(" ".join(n.get("name").split()), where.get(n.get("id"))) for n in sorted(boxes, key=lambda n: pos[n.get("id")])]

    def same_as(self, other):
        return (self.flows, self.lanes, self.start_end) == (other.flows, other.lanes, other.start_end)

    @property
    def start_end(self):
        return [
            (n.get("name"), [local(c) for c in n if local(c).endswith("Definition")])
            for n in self.proc
            if local(n) in ("startEvent", "endEvent")
        ]


@pytest.fixture
def admin(demo):
    return _client("hub.admin")


def spec_of(client, code=CODE):
    s = client.get(URL.format(code, "model-spec")).data
    s = copy.deepcopy(s)
    s["roles_exact"] = True
    for r in s["roles"]:
        r["was"] = r["name"]
    return s


def generate(client, spec, code=CODE):
    seen = client.post(URL.format(code, "generate-model"), {"spec": spec, "preview": True}, format="json")
    assert seen.status_code == 200 and seen.data["ok"], seen.data
    r = client.post(URL.format(code, "generate-model"), {"spec": spec}, format="json")
    assert r.status_code == 201, r.data
    return r.data


def details(code=CODE):
    skip = {"id", "process_id", "updated_at", "created_at", "activity_id"}
    out = []
    for a in ProcessNode.objects.get(code=code).activities.filter(in_current_model=True).order_by("order"):
        out.append({k: v for k, v in vars(a).items() if not k.startswith("_") and k not in skip})
        out.append([{k: v for k, v in vars(t).items() if not k.startswith("_") and k not in skip} for t in a.tasks.order_by("order")])
    return out


# ---------------------------------------------------------------- nothing changed
@pytest.mark.parametrize("code", AP)
def test_opening_and_generating_changes_nothing(admin, code):
    before, rows = Model(code), details(code)
    node = ProcessNode.objects.get(code=code)
    generate(admin, spec_of(admin, code), code)
    assert Model(code).same_as(before) and details(code) == rows
    after = ProcessNode.objects.get(code=code)
    assert (after.start_trigger, after.outcome) == (node.start_trigger, node.outcome)


# ---------------------------------------------------------------- one change at a time
def test_start_end_and_their_event_types(admin):
    s = spec_of(admin)
    s |= {"trigger": "Certificate received by e-mail", "start_event": "message", "outcome": "Advance paid", "end_event": "message"}
    generate(admin, s)
    assert ("Certificate received by e-mail", ["messageEventDefinition"]) in Model().start_end
    assert ("Advance paid", ["messageEventDefinition"]) in Model().start_end
    node = ProcessNode.objects.get(code=CODE)
    assert (node.start_trigger, node.outcome) == ("Certificate received by e-mail", "Advance paid")
    again = spec_of(admin)
    assert (again["trigger"], again["outcome"], again["start_event"]) == (s["trigger"], s["outcome"], "message")


def test_rename_move_and_retype_an_activity(admin):
    s = spec_of(admin)
    other = next(r["name"] for r in s["roles"] if r["name"] != s["activities"][0]["role"])
    a = s["activities"][0]
    old = a["name"]
    a |= {"name": "Register the certificate", "role": other, "type": "manual", "marker": "loop"}
    generate(admin, s)
    m = Model()
    el = m.activities["Register the certificate"]
    assert old not in m.activities and el.get("id") == a["task_id"]
    assert bpmn.activity_type(el) == "manualTask" and any(local(c) == "standardLoopCharacteristics" for c in el)
    assert "Register the certificate" in dict(m.lanes)[other]
    act = m.process.activities.get(task_id=a["task_id"])
    assert (act.name, act.lane, act.bpmn_type) == ("Register the certificate", other, "manualTask")


def test_add_and_remove_an_activity(admin):
    s = spec_of(admin)
    names = [a["name"] for a in s["activities"]]
    role = s["activities"][-1]["role"]
    s["activities"].append(
        {
            "name": "Archive the advance file",
            "role": role,
            "type": "user",
            "tasks": [{"description": "Scan the file"}, {"description": "Store the scan"}],
        }
    )
    generate(admin, s)
    m = Model()
    assert "Archive the advance file" in m.activities
    assert [t for t, _ in m.tasks("Archive the advance file")] == ["Scan the file", "Store the scan"]
    s = spec_of(admin)
    s["activities"].pop()
    generate(admin, s)
    assert "Archive the advance file" not in Model().activities
    assert [a["name"] for a in spec_of(admin)["activities"]] == names


def test_the_paths_of_a_decision_follow_their_steps(admin):
    s = spec_of(admin)
    i = next(i for i, a in enumerate(s["activities"]) if a.get("exits"))
    before = {x["label"]: x["target"] for x in s["activities"][i]["exits"]}
    assert len(before) == 2 and all(before.values())
    s["activities"][i] |= {
        "decision_point": "Is it complete?",
        "exits": [{"label": "Complete", "target": "end"}, {"label": "Missing; or > 5 %", "target": "01"}],
    }
    generate(admin, s)
    m = Model()
    act = s["activities"][i]
    assert ("Is it complete?", "Missing; or > 5 %", s["activities"][0]["name"]) in m.flows
    assert next(a for a in spec_of(admin)["activities"] if a["name"] == act["name"])["exits"] == act["exits"]
    assert (act["name"], "", "Is it complete?") in m.flows and any(f[:2] == ("Is it complete?", "Complete") for f in m.flows)


def test_paths_are_shown_with_activity_numbers(admin):
    """An event is a step of the builder but has no activity number: its name is shown."""
    services.refresh_paths(services.working_version(ProcessNode.objects.get(code="ACM-FIN-13-086")))
    acts = {f"{a.order:02d}": a for a in ProcessNode.objects.get(code="ACM-FIN-13-086").activities.filter(in_current_model=True)}
    text = next(a.decision_exits for a in acts.values() if a.decision_exits.startswith("Yes"))
    yes, no = text.split("; ")
    assert yes.removeprefix("Yes → ") in acts and no.startswith("No → end (")


def test_paths_are_renumbered_when_an_activity_is_put_before_them(admin):
    s = spec_of(admin)
    i = next(i for i, a in enumerate(s["activities"]) if a.get("exits"))
    old = ProcessNode.objects.get(code=CODE).activities.get(task_id=s["activities"][i]["task_id"]).decision_exits
    shift = lambda t: t if not t.isdigit() else f"{int(t) + 1:02d}"  # noqa: E731
    for a in s["activities"]:
        for x in a.get("exits") or []:
            x["target"] = shift(x["target"])
        a["next"] = shift(a.get("next") or "")
    s["activities"].insert(0, {"name": "Receive the request", "role": s["roles"][0]["name"], "type": "user"})
    generate(admin, s)
    new = ProcessNode.objects.get(code=CODE).activities.get(task_id=s["activities"][i + 1]["task_id"]).decision_exits
    number = lambda t: int(t.split("→ ")[1][:2])  # noqa: E731
    assert number(new) == number(old) + 1


def test_every_kind_of_split_join_event_and_partner(admin):
    s = spec_of(admin)
    role = s["roles"][0]["name"]
    step = lambda name, **k: {"name": name, "role": role, "type": "user", **k}  # noqa: E731
    s["partners"] = ["Subcontractor"]
    s["activities"] = [
        step("Prepare the file", gateway="parallel", exits=[{"label": "", "target": "02"}, {"label": "", "target": "03"}]),
        step("Check the bond", next="04", boundary={"type": "timer", "label": "2 days", "interrupting": False, "target": "end"}),
        step("Check the contract", next="04", partner="Subcontractor"),
        step("Approve the advance", join="parallel", note="Within the authority matrix"),
        step("", type="timer"),
        step("Pay the advance", type="system", system="Oracle Fusion"),
    ]
    generate(admin, s)
    m = Model()
    tags = [local(n) for n in m.nodes.values()]
    assert tags.count("parallelGateway") == 2 and "boundaryEvent" in tags and "intermediateCatchEvent" in tags
    assert any(n.get("name") == "Subcontractor" for n in m.root.iter(f"{B}participant")) and m.root.find(f".//{B}messageFlow") is not None
    again = spec_of(admin)["activities"]
    assert [x["target"] for x in again[0]["exits"]] == ["02", "03"] and again[1]["boundary"]["label"] == "2 days"
    assert again[3]["join"] == "parallel" and again[3]["note"] == "Within the authority matrix" and again[4]["type"] == "timer"
    before = Model()
    generate(admin, spec_of(admin))
    assert Model().same_as(before)


def test_a_step_that_nothing_leads_to_is_reported(admin):
    s = spec_of(admin)
    s["activities"] = [
        {
            "name": "Check it",
            "role": "Clerk",
            "type": "user",
            "decision_point": "OK?",
            "exits": [{"label": "Yes", "target": "end"}, {"label": "No", "target": "01"}],
        },
        {"name": "File it", "role": "Clerk", "type": "user"},
    ]
    r = admin.post(URL.format(CODE, "generate-model"), {"spec": s, "preview": True}, format="json").data
    assert r["ok"] and any("No path leads to “File it”" in w["message"] for w in r["warnings"])


def test_a_path_without_a_target_is_reported(admin):
    s = spec_of(admin)
    a = next(a for a in s["activities"] if a.get("exits"))
    a["exits"][1]["target"] = ""
    r = admin.post(URL.format(CODE, "generate-model"), {"spec": s, "preview": True}, format="json").data
    assert any("leads nowhere" in w["message"] for w in r["warnings"])


# ---------------------------------------------------------------- L5
def test_tasks_reach_the_diagram_inside_the_activity(admin):
    s = spec_of(admin)
    a = next(a for a in s["activities"] if len(a.get("tasks") or []) >= 2)
    first, second, *rest = a["tasks"]
    second = second | {"description": "Compare the amount with the contract", "performer": "Quantity Surveyor", "bpmn_type": "manualTask"}
    a["tasks"] = [second, first, *rest, {"description": "Confirm the result"}]
    want = [t["description"] for t in a["tasks"]]
    s["roles"].append({"name": "Quantity Surveyor", "external": False, "sub_job_family": None})
    generate(admin, s)
    m = Model()
    drawn = m.tasks(a["name"])
    assert [t for t, _ in drawn] == [" ".join(t.split()) for t in want]
    assert dict(drawn)["Compare the amount with the contract"] == "Quantity Surveyor"
    act = m.process.activities.get(task_id=a["task_id"])
    assert list(act.tasks.order_by("order").values_list("description", flat=True)) == want
    assert Lane.objects.get(process=m.process, name="Quantity Surveyor").in_model
    # and the Tasks (L5) view of the whole process shows them
    view = admin.post("/api/v1/processes/versions/task-view/", {"bpmn_xml": m.xml}, format="json").data["bpmn_xml"]
    names = {" ".join((n.get("name") or "").split()) for n in ET.fromstring(view.encode()).iter() if local(n) in bpmn.TASK_TYPES}
    assert {" ".join(t.split()) for t in want} <= names


def test_details_reach_the_model(admin):
    s = spec_of(admin)
    a = s["activities"][0]
    a |= {
        "description": "First line.\nSecond line.",
        "system": "Aconex",
        "data_in": "Certificate",
        "data_out": "Log entry",
        "sla": "≤ 2 days",
    }
    generate(admin, s)
    el = Model().activities[a["name"]]
    meta = el.find(f"{B}extensionElements/{{{bpmn.HUB_NS}}}activity")
    assert el.findtext(f"{B}documentation") == "First line.\nSecond line."
    assert (meta.get("system"), meta.get("input") or meta.get("dataIn")) == ("Aconex", "Certificate")


# ---------------------------------------------------------------- roles
def test_roles_rename_order_and_mapping(admin):
    from apps.hcm.models import SubJobFamily

    s = spec_of(admin)
    first = s["roles"][0]
    old, job = first["name"], SubJobFamily.objects.first()
    lane = Lane.objects.get(process__code=CODE, name=old)
    first |= {"name": "Payables Officer", "sub_job_family": job.code}
    for a in s["activities"]:
        a["role"] = first["name"] if a["role"] == old else a["role"]
        for t in a.get("tasks") or []:
            t["performer"] = first["name"] if t["performer"] == old else t["performer"]
    s["roles"].reverse()
    generate(admin, s)
    names = [n for n, _ in Model().lanes]
    assert names[-1] == "Payables Officer" and old not in names
    lane.refresh_from_db()
    assert lane.name == "Payables Officer" and lane.sub_job_family_id == job.code
    assert not Lane.objects.filter(process__code=CODE, name=old).exists()
    # cleared in the wizard = cleared
    s = spec_of(admin)
    next(r for r in s["roles"] if r["name"] == "Payables Officer")["sub_job_family"] = None
    generate(admin, s)
    lane.refresh_from_db()
    assert lane.sub_job_family_id is None


def test_an_external_role_can_become_internal_again(admin):
    for external in (True, False):
        s = spec_of(admin)
        s["roles"][0] |= {"external": external, "sub_job_family": None}
        generate(admin, s)
        assert Lane.objects.get(process__code=CODE, name=s["roles"][0]["name"]).is_external is external


# ---------------------------------------------------------------- sub-processes drawn by hand
def test_steps_inside_a_frame_join_the_flow(admin):
    code = "PRO-SCM-15-030"
    node = ProcessNode.objects.get(code=code)
    s = admin.get(URL.format(code, "model-spec")).data
    known = set(node.activities.filter(in_current_model=True).values_list("task_id", flat=True))
    assert s["groups"] and known <= {a.get("task_id") for a in s["activities"]}
    r = admin.post(URL.format(code, "generate-model"), {"spec": s, "preview": True}, format="json").data
    assert r["ok"] and not any("No path leads" in w["message"] for w in r["warnings"]), r["warnings"]


def test_an_approved_model_gets_a_new_draft(admin):
    code = "PRO-SCM-15-028"
    approved = ProcessVersion.objects.get(process__code=code, kind="To-Be", status="Approved")
    xml = approved.bpmn_xml
    r = generate(admin, spec_of(admin, code), code)
    approved.refresh_from_db()
    assert r["version"] != approved.pk and approved.bpmn_xml == xml and approved.status == "Approved"
