"""v3.0 — reference lists of the Final L3 template: applicable domains and executing systems; retired lists removed."""

from django.db import migrations, models

RETIRED = ("criticality", "process_category", "department", "automation_feasibility", "business_objective")
NEW_SYSTEMS = [
    ("ORA-FUSION", "Oracle Fusion", "Oracle Fusion Cloud ERP (Financials, Procurement, Projects, SCM)"),
    ("ORA-UNIFIER", "Oracle Unifier", "Project controls and contract administration"),
    ("TEKWIN", "Tekwin", ""),
    ("CANDY", "Candy", "Estimating and project cost control"),
]


def forwards(apps, schema_editor):
    from apps.core.config import seed_reference

    ReferenceItem = apps.get_model("core", "ReferenceItem")
    ReferenceItem.objects.filter(category__in=RETIRED).delete()
    if ReferenceItem.objects.filter(category="system").exists():
        top = min(ReferenceItem.objects.filter(category="system").values_list("order", flat=True) or [10])
        for i, (code, name, desc) in enumerate(NEW_SYSTEMS):
            if not ReferenceItem.objects.filter(category="system", name__iexact=name).exists() and not ReferenceItem.objects.filter(
                category="system", code=code
            ).exists():
                ReferenceItem.objects.create(category="system", code=code, name=name, description=desc, order=max(top - 5 + i, 0))
    seed_reference(ReferenceItem)


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0005_backups"),
    ]

    operations = [
        migrations.AlterField(
            model_name="referenceitem",
            name="category",
            field=models.CharField(
                choices=[
                    ("system", "Executing systems"),
                    ("domain", "Applicable domains"),
                    ("document_type", "Document types"),
                    ("control_type", "Control types"),
                    ("external_party", "External parties (lanes)"),
                    ("frequency", "Task frequencies"),
                ],
                db_index=True,
                max_length=40,
            ),
        ),
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
