"""The KPIs that stand on the process profiles already become entries of the library."""

import re
from decimal import Decimal

from django.db import migrations

TARGET = re.compile(r"^\s*(<=|>=|≤|≥|<|>|=)?\s*(-?\d[\d,]*(?:\.\d+)?)\s*(.*)$", re.S)
INTERVAL = {"quarterly": "quarter", "semi-annual": "half", "annually": "year", "annual": "year"}


def forwards(apps, _schema_editor):
    Kpi = apps.get_model("kpis", "Kpi")
    ProcessMeasure = apps.get_model("processes", "ProcessMeasure")
    rows = []
    for n, m in enumerate(ProcessMeasure.objects.filter(kind="KPI").order_by("process__code", "order", "id"), start=1):
        found = TARGET.match(m.target or "")
        sign, value, rest = (found[1] or "", Decimal(found[2].replace(",", "")), found[3].strip()) if found else ("", None, "")
        if value is not None and abs(value) >= Decimal(10) ** 16:
            sign, value, rest = "", None, ""
        rows.append(
            Kpi(
                code=f"KPI-{n:03d}",
                name=m.name,
                node_id=m.process_id,
                measure_id=m.pk,
                unit=m.unit or rest[:40],
                direction="lower" if sign in ("<", "<=", "≤") else "higher",
                interval=INTERVAL.get(m.frequency.strip().lower(), "month"),
                target=None if value is None else round(value, 4),
                data_source=m.data_source,
                created_by_id=m.created_by_id,
                updated_by_id=m.updated_by_id,
            )
        )
    Kpi.objects.bulk_create(rows)


class Migration(migrations.Migration):
    dependencies = [("kpis", "0001_library")]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop, elidable=True)]
