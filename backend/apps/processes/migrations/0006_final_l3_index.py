"""v3.0 (1/3) — the Final L3 attributes are added (data conversion in 0007, clean-up in 0008)."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("processes", "0005_lane_in_model"),
        ("hcm", "0001_initial"),
        ("governance", "0003_change_class"),
        ("core", "0006_final_l3_reference"),
    ]

    operations = [
        migrations.AddField(
            model_name="processnode",
            name="number",
            field=models.PositiveSmallIntegerField(blank=True, help_text="Function # (L1), e.g. 13 for Finance", null=True),
        ),
        migrations.AddField(
            model_name="processnode",
            name="scope_exclusion",
            field=models.TextField(blank=True, help_text="Scope start / end and exclusions"),
        ),
        migrations.AddField(
            model_name="processnode",
            name="outcome",
            field=models.CharField(blank=True, help_text="Outcome (end) - output: result when it completes", max_length=250),
        ),
        migrations.AddField(
            model_name="processnode",
            name="entities",
            field=models.JSONField(blank=True, default=list, help_text="Applicable entities: HLD, ISB, EQP, PRD"),
        ),
        migrations.AddField(
            model_name="processnode",
            name="domains",
            field=models.JSONField(blank=True, default=list, help_text="Applicable domain codes (Reference data: domains)"),
        ),
        migrations.AddField(
            model_name="processnode",
            name="in_projects",
            field=models.BooleanField(blank=True, help_text="Applicable in projects", null=True),
        ),
        migrations.AddField(
            model_name="processnode",
            name="delivery_location",
            field=models.CharField(
                blank=True, choices=[("Onshore", "Onshore"), ("Offshore", "Offshore")], help_text="Offshore / Onshore", max_length=10
            ),
        ),
        migrations.RenameField(model_name="processnode", old_name="regulatory_requirements", new_name="policies"),
        migrations.RenameField(model_name="processnode", old_name="annual_volume", new_name="volume"),
        migrations.AddField(
            model_name="processnode",
            name="automation_level",
            field=models.CharField(
                blank=True,
                choices=[("Manual", "Manual"), ("Partially Automated", "Partially Automated"), ("Fully Automated", "Fully Automated")],
                max_length=30,
            ),
        ),
        migrations.AddField(
            model_name="processnode",
            name="frequency",
            field=models.CharField(
                blank=True,
                choices=[
                    ("Daily", "Daily"),
                    ("Weekly", "Weekly"),
                    ("Monthly", "Monthly"),
                    ("Quarterly", "Quarterly"),
                    ("Semi-annual", "Semi-annual"),
                    ("Annual", "Annual"),
                    ("Event-Driven", "Event-Driven"),
                ],
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name="processnode",
            name="scores",
            field=models.JSONField(blank=True, default=dict, help_text="Prioritization scores 1–5 by criterion key"),
        ),
    ]
