"""The Al-Ayuni Business Process Index (Reference sheet) and the Accounts payable process pack."""

import pytest

from apps.hcm.models import SubJobFamily
from apps.processes import process_index
from apps.processes.models import Activity, Lane, ProcessMeasure, ProcessNode, ProcessVersion, Task

AP = {
    "ACM-FIN-13-059": 5,
    "ACM-FIN-13-066": 5,
    "ACM-FIN-13-069": 5,
    "ACM-FIN-13-086": 6,
    "ACM-FIN-13-094": 5,
    "ACM-FIN-13-095": 7,
    "ACM-FIN-13-097": 6,
    "ACM-FIN-13-115": 6,
}


@pytest.mark.django_db
def test_reference_hierarchy(viewer):
    fin = ProcessNode.objects.get(code="FIN")
    assert fin.level == 1 and fin.parent is None and fin.number == 13 and fin.name == "Finance"
    subs = list(fin.children.order_by("order").values_list("code", flat=True))
    assert subs == ["BCF", "ZTC", "FAS", "FIA", "CSM", "BFR", "ACM", "COL"]  # as in the Process Data Bank
    acm = ProcessNode.objects.get(code="ACM")
    assert (acm.job_family, acm.sub_job_family) == ("Finance", "Accounting")
    assert SubJobFamily.objects.get(name="Accounting").job_family.name == "Finance"
    doms = viewer.get("/api/v1/reference/items/", {"category": "domain"}).json()
    assert [d["code"] for d in doms] == ["CON", "CSP", "PMG", "PMS", "COS", "CMG"]


@pytest.mark.django_db
def test_loader_is_idempotent_and_keeps_edits(demo):
    process_index.load()
    ProcessNode.objects.filter(code="ACM").update(name="Accounting (renamed by the team)")
    out = process_index.load()
    assert out["hierarchy"]["functions"] == 0 and out["hierarchy"]["sub_functions"] == 0
    assert all(not p["added"] for p in out["packs"])
    assert ProcessNode.objects.get(code="ACM").name == "Accounting (renamed by the team)"
    process_index.load(update=True, with_packs=False)
    assert ProcessNode.objects.get(code="ACM").name == "Accounting Management"


@pytest.mark.django_db
def test_accounts_payable_pack(viewer):
    for code, n in AP.items():
        p = ProcessNode.objects.get(code=code)
        assert p.parent.code == "ACM" and p.level == 3
        acts = Activity.objects.filter(process=p, in_current_model=True)
        assert acts.count() == n, code
        assert all(a.tasks.exists() for a in acts), code
        assert p.priority["percent"] is not None and p.entities and p.domains and p.systems
        v = ProcessVersion.objects.get(process=p)
        assert (v.kind, v.status, v.version) == ("To-Be", "Draft", "1.0")
        lanes = {lane.name: lane for lane in Lane.objects.filter(process=p)}
        assert lanes["Accountant, AP and AR"].sub_job_family_id == "FIN-01"
        assert lanes["Supervisor, AP and AR"].sub_job_family_id == "FIN-01"
    # the accrual entry is created by a scheduled process: a service task in the accountant's lane (roles are people)
    assert not Lane.objects.filter(process__code="ACM-FIN-13-094", name__startswith="System").exists()
    last = Activity.objects.get(process__code="ACM-FIN-13-094", task_id="T-ACM-FIN-13-094-04")
    assert last.bpmn_type == "serviceTask" and last.lane == "Accountant, AP and AR"
    # roles as given: credit memos = 3 accountant and 3 supervisor activities
    lanes = list(Activity.objects.filter(process__code="ACM-FIN-13-115").order_by("order").values_list("lane", flat=True))
    assert lanes == ["Accountant, AP and AR"] * 3 + ["Supervisor, AP and AR"] * 3
    # BPMN: message start from the supplier, a decision gateway and the rejection end event
    xml = ProcessVersion.objects.get(process__code="ACM-FIN-13-059").bpmn_xml
    assert "exclusiveGateway" in xml and "Invoice returned to the supplier" in xml and "messageEventDefinition" in xml
    assert 'name="Supplier"' in xml and "laneSet" in xml
    # the rejection informs the supplier: a message end event with a message flow to the supplier pool
    assert 'id="MF-EV-ACM-FIN-13-059-06"' in xml and "receiveTask" not in xml
    # links and controls
    p97 = ProcessNode.objects.get(code="ACM-FIN-13-097")
    assert set(p97.previous_processes.values_list("code", flat=True)) == {"ACM-FIN-13-094", "ACM-FIN-13-095"}
    assert Task.objects.filter(activity__process=p97, is_control=True).exclude(evidence_retained="").exists()
    rows = {r["code"]: r for r in viewer.get("/api/v1/processes/nodes/index/").json()}
    assert rows["ACM-FIN-13-066"]["priority"]["percent"] >= 75 and rows["ACM-FIN-13-066"]["frequency"] == "Daily"
    assert not rows["ACM-FIN-13-066"]["missing"]


@pytest.mark.django_db
def test_new_process_code_rule(lead):
    acm = ProcessNode.objects.get(code="ACM")
    bad = lead.post("/api/v1/processes/nodes/", {"code": "13-070", "level": 3, "parent": acm.id, "name": "Close AP Period"}, format="json")
    assert bad.status_code == 400 and "code" in bad.json()["error"]["details"]
    ok = lead.post(
        "/api/v1/processes/nodes/", {"code": "ACM-FIN-13-070", "level": 3, "parent": acm.id, "name": "Close AP Period"}, format="json"
    )
    assert ok.status_code == 201, ok.content
    domain = lead.post("/api/v1/processes/nodes/", {"code": "XYZ", "level": 0, "name": "Old domain"}, format="json")
    assert domain.status_code == 400  # there is no L0 any more


@pytest.mark.django_db
def test_accounts_payable_models_meet_the_standard(demo):
    """Every pack process passes every quality check and its model is clean BPMN (no stray receive tasks, all
    shapes inside the pool, exception ends under their split, the start message from the partner)."""
    import re

    from apps.processes import standard

    for code in AP:
        p = ProcessNode.objects.get(code=code)
        # ACM-FIN-13-115 has no KPI on purpose (only the seven processes with an agreed KPI have one)
        # the names are those of the Process Data Bank, also where they do not start with a verb
        allowed = {"model_asis", "model_tobe", "asis", "tobe", "l3_name_verb", "l3_name_length"} | (
            {"l3_kpi", "l3_profile"} if code == "ACM-FIN-13-115" else set()
        )
        failed = [c["id"] for c in standard.checks(p) if not c["ok"] and c["id"] not in allowed]
        assert not failed, (code, failed)
        xml = ProcessVersion.objects.get(process=p).bpmn_xml
        assert "receiveTask" not in xml and xml.count(f'<bpmn:startEvent id="S-{code}"') == 1, code
        assert f'id="MF-S-{code}"' in xml, code  # the start message comes from the partner pool
        pool = re.search(rf'bpmnElement="Pool-{code}"[^>]*>\s*<dc:Bounds x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"', xml)
        px, py, pw, ph = map(float, pool.groups())
        for m in re.finditer(
            r'bpmnElement="((?:T|G|S|E|EV|J)-[^"]+)"[^>]*>\s*<dc:Bounds x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"', xml
        ):
            x, y, w, h = map(float, m.groups()[1:])
            assert px <= x and x + w <= px + pw and py <= y and y + h <= py + ph, (code, m.group(1))


@pytest.mark.django_db
def test_refresh_packs_rebuilds_untouched_processes(demo):
    p = ProcessNode.objects.get(code="ACM-FIN-13-059")
    Activity.objects.filter(process=p).update(description="edited")
    out = process_index.load(with_packs=True, refresh=True, with_bank=False)
    refreshed = {c for pack in out["packs"] for c in pack.get("refreshed", [])}
    assert set(AP) <= refreshed
    assert Activity.objects.filter(process=p, in_current_model=True).count() == AP["ACM-FIN-13-059"]
    assert not Activity.objects.filter(process=p, in_current_model=True, description="edited").exists()


KPIS = {
    "ACM-FIN-13-059": ("Working days from create to accounting", "working days"),
    "ACM-FIN-13-066": ("Working days from create to accounting", "working days"),
    "ACM-FIN-13-069": ("Days from agreement letter to settlement", "days"),
    "ACM-FIN-13-086": ("Working days from notification to accounting", "working days"),
    "ACM-FIN-13-094": ("IPAs accrued in the period they are received", "%"),
    "ACM-FIN-13-095": ("Working days from notification to accounting", "working days"),
    "ACM-FIN-13-097": ("Working days from notification to accounting", "working days"),
}


@pytest.mark.django_db
def test_accounts_payable_kpis(demo):
    """Exactly one agreed KPI per process (with a target); no KPI on the credit memo process."""
    for code in AP:
        kpis = list(ProcessMeasure.objects.filter(process__code=code, kind="KPI"))
        if code in KPIS:
            assert [(k.name, k.unit) for k in kpis] == [KPIS[code]], code
            assert kpis[0].target, code
        else:
            assert kpis == [], code
