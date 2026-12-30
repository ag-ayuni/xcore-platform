"""The Enterprise KPI library: definitions, figures per period, roll-up, comparison, rights, Excel, samples."""

import datetime as dt
import io

import pytest
from django.core.management import call_command
from openpyxl import Workbook, load_workbook

from apps.kpis import links, periods, rollup
from apps.kpis.models import Kpi, KpiFigure
from apps.processes.models import ProcessMeasure, ProcessNode

URL = "/api/v1/kpis/"


# ---------------------------------------------------------------------------------------------- periods
@pytest.mark.parametrize(
    ("text", "key", "label"),
    [
        ("2026-Q1", "2026-Q1", "Q1 2026"),
        ("q3 2025", "2025-Q3", "Q3 2025"),
        ("2026-03", "2026-M03", "Mar 2026"),
        ("March 2026", "2026-M03", "Mar 2026"),
        ("H2 2026", "2026-H2", "H2 2026"),
        (2026, "2026", "2026"),
        ("2026.0", "2026", "2026"),
    ],
)
def test_periods_are_read_as_people_write_them(text, key, label):
    p = periods.parse(text)
    assert (p.key, p.label) == (key, label)


@pytest.mark.parametrize("text", ["", None, "2026-Q5", "2026-H3", "2026-13", "1899", "soon", "Q0 2026"])
def test_what_is_not_a_period(text):
    assert periods.parse(text) is None


def test_periods_hold_shorter_ones_and_know_their_end():
    year, half, feb = periods.parse("2026"), periods.parse("2026-H2"), periods.parse("2024-02")
    assert [p.key for p in half.parts("quarter")] == ["2026-Q3", "2026-Q4"]
    assert len(year.parts("month")) == 12 and feb.parts("quarter") == []
    assert feb.end == dt.date(2024, 2, 29) and year.end == dt.date(2026, 12, 31)
    assert periods.parse("2026-Q1").move(-1).key == "2025-Q4"
    assert periods.of_date("half", dt.date(2026, 7, 1)).key == "2026-H2"


# ---------------------------------------------------------------------------------------------- roll-up
def kpi_with(rule, direction="higher", target=100, actuals=(80, 100, 120, None), interval="quarter"):
    k = Kpi(code="K", interval=interval, rollup=rule, direction=direction, target=target, tolerance=10)
    rows = [KpiFigure(year=2026, number=i + 1, actual=a, target=target) for i, a in enumerate(actuals)]
    return k, {(f.year, f.number): f for f in rows}


@pytest.mark.parametrize(("rule", "actual", "target"), [("total", 300, 300), ("average", 100, 100), ("last", 120, 100)])
def test_a_longer_period_adds_up_by_the_rule_of_the_kpi(rule, actual, target):
    cell = rollup.cell(*kpi_with(rule), periods.parse("2026"))
    # three of four quarters: the target is that of the same three quarters
    assert (cell["actual"], cell["target"], cell["have"], cell["of"]) == (actual, target, 3, 4)


def test_a_period_without_figures_shows_its_target_only():
    cell = rollup.cell(*kpi_with("total"), periods.parse("2027"))
    assert (cell["actual"], cell["target"], cell["status"], cell["have"]) == (None, 400, "", 0)


def test_a_shorter_period_than_recorded_has_no_figure():
    assert rollup.cell(*kpi_with("total"), periods.parse("2026-01")) is None


@pytest.mark.parametrize(
    ("direction", "actual", "target", "share", "state"),
    [
        ("higher", 90, 100, 90, "near"),
        ("higher", 89, 100, 89, "off"),
        ("higher", 110, 100, 110, "good"),
        ("lower", 8, 10, 120, "good"),
        ("lower", 11, 10, 90, "near"),
        ("lower", 25, 10, 0, "off"),
        ("lower", 0, 0, None, "good"),
        ("lower", 1, 0, None, "off"),
        ("higher", -5, -10, 150, "good"),
        ("higher", None, 10, None, ""),
        ("higher", 10, None, None, ""),
    ],
)
def test_attainment_and_status(direction, actual, target, share, state):
    k = Kpi(direction=direction, tolerance=10)
    assert rollup.attainment(direction, actual, target) == share
    assert rollup.status(k, actual, target) == state


# ---------------------------------------------------------------------------------------------- KPIs of processes
@pytest.mark.parametrize(
    ("text", "read"),
    [
        ("<= 5 working days", ("lower", 5, "working days")),
        ("≥ 98%", ("higher", 98, "%")),
        ("1,250.5 SAR", (None, 1250.5, "SAR")),
        ("within 2 days", (None, None, "")),
    ],
)
def test_the_target_of_a_profile_is_read(text, read):
    assert links.read_target(text) == read


def test_every_kpi_of_a_process_is_in_the_library(demo):
    measures = ProcessMeasure.objects.filter(kind="KPI")
    assert measures.count() == Kpi.objects.count() > 0
    assert not ProcessMeasure.objects.filter(kind="KPI", kpi__isnull=True).exists()
    assert not Kpi.objects.filter(is_sample=True).exists() and not KpiFigure.objects.exists()  # nothing is made up


def test_an_update_brings_the_kpis_of_the_profiles_along(demo):
    from importlib import import_module

    from django.apps import apps

    fields = ("name", "node_id", "measure_id", "unit", "direction", "interval", "target", "data_source")
    before = sorted(map(str, Kpi.objects.values_list(*fields)))
    Kpi.objects.all().delete()
    import_module("apps.kpis.migrations.0002_kpis_of_processes").forwards(apps, None)
    assert sorted(map(str, Kpi.objects.values_list(*fields))) == before
    assert links.next_code() == f"KPI-{len(before) + 1:03d}"


def test_profile_and_library_stay_the_same(lead):
    m = ProcessMeasure.objects.filter(kind="KPI", process__code="PRO-SCM-15-028").first()
    code = m.kpi.code
    lead.patch(f"/api/v1/processes/measures/{m.pk}/", {"name": "RFx lead time", "target": "≤ 8 working days"}, format="json")
    got = lead.get(f"{URL}{code}/").data
    assert (got["name"], got["target"], got["direction"], got["target_text"]) == ("RFx lead time", 8.0, "lower", "≤ 8 days")
    r = lead.patch(f"{URL}{code}/", {"target": 7, "data_source": "Oracle"}, format="json")
    assert r.status_code == 200, r.data
    m.refresh_from_db()
    assert (m.target, m.data_source, m.name) == ("≤ 7 days", "Oracle", "RFx lead time")
    # an SLA is not a KPI
    sla = ProcessMeasure.objects.filter(kind="SLA").first()
    assert not Kpi.objects.filter(measure=sla).exists()


def test_a_kpi_that_returns_to_the_profile_finds_its_figures(lead):
    m = ProcessMeasure.objects.filter(kind="KPI", process__code="PRO-SCM-15-028").first()
    process, name, code = m.process, m.name, m.kpi.code
    lead.put(f"{URL}{code}/figures/", [{"period": "2026-01", "actual": 5}], format="json")
    m.delete()
    assert lead.get(f"{URL}{code}/").data["off_profile"] is True
    ProcessMeasure.objects.create(process=process, kind="KPI", name=name, target="≤ 6 days")
    got = lead.get(f"{URL}{code}/").data
    assert (got["off_profile"], got["figures"]) == (False, 1)
    # without figures it simply leaves the library
    other = ProcessMeasure.objects.filter(kind="KPI").exclude(name=name).first()
    gone = other.kpi.code
    other.delete()
    assert lead.get(f"{URL}{gone}/").status_code == 404


def test_a_new_kpi_of_a_process_stands_on_its_profile(lead):
    body = {"name": "Orders without change", "node": "PRO-SCM-15-030", "unit": "%", "interval": "quarter", "rollup": "last"}
    assert "target" in lead.post(URL, body, format="json").data["error"]["details"]
    r = lead.post(URL, {**body, "target": 95, "owner": "Procurement Manager"}, format="json")
    assert r.status_code == 201, r.data
    assert (r.data["level"], r.data["owner"], r.data["rollup"], r.data["interval"]) == ("process", "Procurement Manager", "last", "quarter")
    m = ProcessMeasure.objects.get(process__code="PRO-SCM-15-030", name="Orders without change")
    assert (m.target, m.frequency) == ("≥ 95%", "Quarterly")
    assert lead.delete(f"{URL}{r.data['code']}/").status_code == 204
    assert not ProcessMeasure.objects.filter(pk=m.pk).exists()


# ---------------------------------------------------------------------------------------------- figures and periods
@pytest.fixture
def revenue(lead):
    r = lead.post(URL, {"name": "Revenue", "unit": "SAR million", "interval": "quarter", "rollup": "total", "target": 100}, format="json")
    assert r.status_code == 201, r.data
    code = r.data["code"]
    rows = [{"period": f"2026-Q{i + 1}", "actual": a} for i, a in enumerate([90, 105, 110])]
    assert lead.put(f"{URL}{code}/figures/", rows, format="json").status_code == 200
    return code


def cells(client, by, code, **query):
    r = client.get(f"{URL}board/", {"by": by, "codes": code, **query})
    assert r.status_code == 200, r.data
    return {c["period"]: c for c in r.data["rows"][0]["cells"] if c}


def test_the_same_kpi_per_quarter_half_year_and_year(lead, revenue):
    q = cells(lead, "quarter", revenue, **{"from": "2026-Q1", "to": "2026-Q4"})
    assert [q[f"2026-Q{i}"]["actual"] for i in (1, 2, 3, 4)] == [90, 105, 110, None]
    assert [q[f"2026-Q{i}"]["status"] for i in (1, 2, 3, 4)] == ["near", "good", "good", ""]
    h = cells(lead, "half", revenue, **{"from": "2026-H1", "to": "2026-H2"})
    assert (h["2026-H1"]["actual"], h["2026-H1"]["target"]) == (195, 200)
    assert (h["2026-H2"]["actual"], h["2026-H2"]["target"], h["2026-H2"]["have"], h["2026-H2"]["of"]) == (110, 100, 1, 2)
    y = cells(lead, "year", revenue, **{"from": "2026", "to": "2026"})["2026"]
    assert (y["actual"], y["target"], y["attainment"]) == (305, 300, 101.7)
    assert cells(lead, "month", revenue, **{"from": "2026-01", "to": "2026-03"}) == {}


def test_a_new_target_does_not_rewrite_the_past(lead, revenue):
    lead.patch(f"{URL}{revenue}/", {"target": 200}, format="json")
    q = cells(lead, "quarter", revenue, **{"from": "2026-Q1", "to": "2026-Q4"})
    assert (q["2026-Q1"]["target"], q["2026-Q4"]["target"]) == (100, 200)


def test_figures_are_changed_and_cleared_one_by_one(lead, revenue):
    url = f"{URL}{revenue}/figures/"
    r = lead.put(
        url,
        [{"period": "Q1 2026", "actual": 95, "note": "Corrected"}, {"period": "2026-Q2", "actual": None, "target": None}],
        format="json",
    )
    got = {f["period"]: f for f in r.data}
    assert (got["2026-Q1"]["actual"], got["2026-Q1"]["target"], got["2026-Q1"]["note"]) == (95, 100, "Corrected")
    assert "2026-Q2" not in got and got["2026-Q3"]["actual"] == 110
    for wrong in ("2026-M01", "2026", "never"):
        assert lead.put(url, [{"period": wrong, "actual": 1}], format="json").status_code == 400
    assert lead.put(url, [{"period": "2026-Q1", "actual": 1}, {"period": "Q1 2026", "actual": 2}], format="json").status_code == 409


def test_the_interval_is_fixed_once_figures_are_recorded(lead, revenue):
    r = lead.patch(f"{URL}{revenue}/", {"interval": "month"}, format="json")
    assert r.status_code == 400 and "interval" in r.data["error"]["details"]
    assert lead.patch(f"{URL}{revenue}/", {"interval": "quarter", "name": "Total revenue"}, format="json").status_code == 200


def test_board_checks_what_is_asked(lead):
    assert lead.get(f"{URL}board/", {"by": "week"}).status_code == 400
    assert lead.get(f"{URL}board/", {"by": "quarter", "from": "2026"}).status_code == 400
    assert lead.get(f"{URL}board/", {"by": "month", "from": "2010-01", "to": "2026-01"}).status_code == 400
    r = lead.get(f"{URL}board/", {"by": "quarter", "from": "2026-Q4", "to": "2026-Q1"})
    assert [p["key"] for p in r.data["periods"]] == ["2026-Q1", "2026-Q2", "2026-Q3", "2026-Q4"]


# ---------------------------------------------------------------------------------------------- rights
def test_company_kpis_need_access_to_the_whole_library(lead, modeler, viewer, revenue):
    codes = {k["code"] for k in modeler.get(URL).data}
    assert codes and revenue not in codes
    assert all(k["sub_function"]["code"] == "PRO" for k in modeler.get(URL).data)
    assert {r["code"] for r in modeler.get(f"{URL}board/").data["rows"]} == codes
    assert modeler.get(f"{URL}{revenue}/").status_code == 404
    assert modeler.post(URL, {"name": "Company KPI"}, format="json").status_code == 403
    assert modeler.post(URL, {"name": "Function KPI", "node": "SCM"}, format="json").status_code == 403
    assert modeler.post(URL, {"name": "Own KPI", "node": "PRO"}, format="json").status_code == 201
    # a viewer reads everything and changes nothing
    assert viewer.get(f"{URL}{revenue}/").data["can_edit"] is False
    assert viewer.patch(f"{URL}{revenue}/", {"name": "x"}, format="json").status_code == 403
    assert viewer.put(f"{URL}{revenue}/figures/", [{"period": "2026-Q1", "actual": 1}], format="json").status_code == 403
    assert viewer.delete(f"{URL}{revenue}/").status_code == 403
    assert viewer.delete(f"{URL}sample/").status_code == 403


# ---------------------------------------------------------------------------------------------- samples
def make_samples():
    kpis = [Kpi.objects.create(code=c, name=f"Sample {c}", interval="quarter", target=5, is_sample=True) for c in ("KPI-S1", "KPI-S2")]
    for k in kpis:
        KpiFigure.objects.create(kpi=k, year=2025, number=1, actual=4, is_sample=True)
    return kpis


def test_sample_figures_of_an_earlier_version_are_marked_and_go(client_for, lead, revenue):
    admin = client_for("hub.admin")
    before = set(Kpi.objects.values_list("code", flat=True))
    _gone, kept = make_samples()
    assert admin.get(f"{URL}board/").data["samples"] is True
    lead.put(f"{URL}{kept.code}/figures/", [{"period": "2026-Q1", "actual": 1}], format="json")  # somebody works with it by now
    assert admin.post(f"{URL}sample/").status_code == 405  # none are added any more
    assert admin.delete(f"{URL}sample/").data == {"kpis": 1, "figures": 2}
    assert set(Kpi.objects.values_list("code", flat=True)) == before | {kept.code}
    assert admin.get(f"{URL}board/").data["samples"] is False


# ---------------------------------------------------------------------------------------------- Excel
def upload(client, wb, dry=False):
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    buf.name = "kpis.xlsx"
    return client.post(f"{URL}workbook/{'?dry_run=1' if dry else ''}", {"file": buf}, format="multipart")


def test_the_workbook_goes_out_and_comes_back(lead, revenue):
    r = lead.get(f"{URL}workbook/")
    wb = load_workbook(io.BytesIO(r.content))
    again = upload(lead, wb)
    assert again.status_code == 200, again.data
    assert (again.data["created"], again.data["updated"], again.data["figures"]) == (0, 0, 0)

    fs = wb["Figures"]
    row = next(r for r in fs.iter_rows(min_row=3) if r[0].value == revenue and r[3].value == "2026-Q4")
    row[5].value = "1,20.5"
    wb["KPIs"].append([None, "On-time payment", "Sub-function", "ACM", "", "", "%", "Higher", "Quarterly", "Average", 95, "", "", "Yes"])
    dry = upload(lead, wb, dry=True)
    assert dry.data["ok"] and (dry.data["created"], dry.data["figures"]) == (1, 1)
    assert not Kpi.objects.filter(name="On-time payment").exists()
    assert upload(lead, wb).data["created"] == 1
    assert float(KpiFigure.objects.get(kpi__code=revenue, number=4).actual) == 120.5
    assert Kpi.objects.get(name="On-time payment").node.code == "ACM"


def test_an_older_file_deletes_nothing(client_for, lead, revenue):
    make_samples()
    old = load_workbook(io.BytesIO(lead.get(f"{URL}workbook/").content))
    lead.put(f"{URL}{revenue}/figures/", [{"period": "2026-Q4", "actual": 130}], format="json")
    before = KpiFigure.objects.count()
    r = upload(lead, old)
    assert r.status_code == 200 and r.data["figures"] == 0
    assert KpiFigure.objects.count() == before and float(KpiFigure.objects.get(kpi__code=revenue, number=4).actual) == 130


def test_percent_cells_and_dates_of_excel(lead):
    code = lead.post(URL, {"name": "Share", "unit": "%", "interval": "month", "target": 98}, format="json").data["code"]
    wb = Workbook()
    ws = wb.active
    ws.title = "Figures"
    ws.append(["KPI Code", "Period", "Actual"])
    ws.append([code, dt.datetime(2026, 2, 1), 0.975])
    ws["C2"].number_format = "0.0%"
    assert upload(lead, wb).status_code == 200
    f = KpiFigure.objects.get(kpi__code=code)
    assert (f.number, float(f.actual), float(f.target)) == (2, 97.5, 98)


def test_one_wrong_row_stops_the_import(lead, modeler, revenue):
    wb = Workbook()
    ws = wb.active
    ws.title = "Figures"
    ws.append(["KPI Code", "Period", "Actual"])
    for row in (
        [revenue, "2026-Q4", 1],
        [revenue, "2026-13", 1],
        ["KPI-999", "2026-Q1", 1],
        [revenue, "2026-Q3", "many"],
        [revenue, "2026-Q4", 2],
    ):
        ws.append(row)
    r = upload(lead, wb)
    assert r.status_code == 400 and [e["row"] for e in r.data["errors"]] == [3, 4, 5, 6]
    assert not KpiFigure.objects.filter(kpi__code=revenue, number=4).exists()
    assert upload(modeler, wb).status_code == 400  # a KPI outside the scope is unknown there


def test_functions_and_sub_functions_with_one_code(lead):
    """PDM is both a function and a sub-function of the Process Data Bank: the level tells them apart."""
    call_command("load_process_index", verbosity=0)
    fn = ProcessNode.objects.get(level=1, code__contains="~")
    wb = load_workbook(io.BytesIO(lead.get(f"{URL}workbook/").content))
    wb["KPIs"].append([None, "Function KPI", "Function", fn.shown, "", "", "", "Higher", "Annual", "Latest", 5])
    assert upload(lead, wb).status_code == 200
    assert Kpi.objects.get(name="Function KPI").node == fn


# ---------------------------------------------------------------------------------------------- backup
def test_backup_and_restore_keep_the_library(client_for, lead, revenue):
    from apps.core import backup

    blob, manifest = backup.build("test")
    assert manifest["counts"]["kpis.kpi"] == Kpi.objects.count() and manifest["counts"]["kpis.kpifigure"] == 3
    before = sorted(Kpi.objects.values_list("code", "measure_id"))
    KpiFigure.objects.all().delete()
    backup.restore(blob, "test")
    assert KpiFigure.objects.count() == 3
    assert sorted(Kpi.objects.values_list("code", "measure_id")) == before
