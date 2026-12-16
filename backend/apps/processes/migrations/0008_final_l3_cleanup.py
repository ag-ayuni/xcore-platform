"""v3.0 (3/3) — attributes that are not in the Final L3 template are removed; L0 domain level retired."""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("processes", "0007_final_l3_data"),
    ]

    operations = [
        *(
            migrations.RemoveField(model_name="processnode", name=name)
            for name in (
                "owner_job",
                "process_type",
                "business_units",
                "criticality",
                "category",
                "applicable_domains",
                "modelling_standard",
                "avg_cycle_tobe",
                "residual_bottlenecks",
                "review_months",
                "business_objective",
                "inputs",
                "outputs",
                "customers",
                "suppliers",
                "department",
                "steward",
                "system_owner",
                "automation_feasibility",
            )
        ),
        migrations.AlterField(
            model_name="processnode",
            name="level",
            field=models.PositiveSmallIntegerField(choices=[(1, "L1 · Function"), (2, "L2 · Sub-function"), (3, "L3 · Process")]),
        ),
        migrations.AlterField(
            model_name="processnode",
            name="owner",
            field=models.CharField(blank=True, help_text="Process Owner (Functional Head / Group Leader)", max_length=150),
        ),
        migrations.AlterField(
            model_name="processnode",
            name="policies",
            field=models.TextField(blank=True, help_text="Policies and regulations"),
        ),
        migrations.AlterField(
            model_name="processnode",
            name="volume",
            field=models.CharField(blank=True, help_text="Number with unit, e.g. 50 invoices / day", max_length=120),
        ),
        migrations.AlterField(
            model_name="processnode",
            name="sme",
            field=models.CharField(blank=True, help_text="Process SME (Group Coordinator)", max_length=250),
        ),
        migrations.AlterField(
            model_name="processnode",
            name="start_trigger",
            field=models.CharField(blank=True, help_text="Trigger (start) - input: business event", max_length=250),
        ),
        migrations.AlterField(
            model_name="processnode",
            name="systems",
            field=models.CharField(blank=True, help_text="Executing systems, comma separated", max_length=250),
        ),
        migrations.AlterField(
            model_name="accessgrant",
            name="node",
            field=models.ForeignKey(
                blank=True,
                help_text="Empty = the whole library",
                limit_choices_to={"level__in": [1, 2]},
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="access_grants",
                to="processes.processnode",
            ),
        ),
    ]
