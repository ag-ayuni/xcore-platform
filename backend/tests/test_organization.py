"""The organization structure comes from the library: applicable entities and domains of the processes the user can see."""

import pytest
from django.utils import timezone

from apps.processes.models import ProcessNode

URL = "/api/v1/processes/nodes/organization/"
AP = "ACM-FIN-13-095"


@pytest.mark.django_db
def test_units_and_domains_are_those_of_the_processes(viewer):
    data = viewer.get(URL).json()
    names = {u["code"]: u["name"] for u in data["units"]}
    assert names == {"EQP": "Equipment BU", "HLD": "HQ", "ISB": "Infrastructure BU", "PRD": "Production BU"}
    assert [d["code"] for d in data["domains"]] == ["CSP", "PMS", "COS"]  # only those in use, in the order of the reference data
    rows = {p["code"]: p for p in data["processes"]}
    for p in ProcessNode.objects.filter(level=3).exclude(status="Retired"):
        assert rows[p.code]["units"] == p.entities and rows[p.code]["domains"] == p.domains
        assert rows[p.code]["parent"] == p.parent.code
    assert len(data["functions"]) == 20 and len(data["sub_functions"]) == 99
    assert rows["PRO-SCM-15-028"]["approved"] and not rows[AP]["approved"]


@pytest.mark.django_db
def test_it_follows_every_change_and_leaves_retired_processes_out(viewer, lead):
    def row(code=AP):
        return next((p for p in viewer.get(URL).json()["processes"] if p["code"] == code), None)

    assert lead.patch(f"/api/v1/processes/nodes/{AP}/", {"entities": ["HLD"], "domains": ["CON"]}, format="json").status_code == 200
    assert row()["units"] == ["HLD"] and row()["domains"] == ["CON"]
    assert "CON" in [d["code"] for d in viewer.get(URL).json()["domains"]]
    ProcessNode.objects.filter(code=AP).update(entities=["XYZ"], domains=[], updated_at=timezone.now())
    assert {"code": "XYZ", "name": "XYZ"} in viewer.get(URL).json()["units"]  # a code nobody named is shown as it is
    ProcessNode.objects.filter(code=AP).update(status="Retired", updated_at=timezone.now())
    assert row() is None


@pytest.mark.django_db
def test_everybody_sees_only_their_part(client_for, demo):
    from rest_framework.test import APIClient

    data = client_for("viewer.scm").get(URL).json()
    assert {p["code"].split("-")[1] for p in data["processes"]} == {"SCM"}
    assert [f["code"] for f in data["functions"]] == ["SCM"]
    assert APIClient().get(URL).status_code in (401, 403)
