"""The demo administrator xcore.admin is called hub.admin (same password and access)."""

from django.db import migrations


def forward(apps, schema_editor):
    users = apps.get_model("accounts", "User")
    if not users.objects.filter(username="hub.admin").exists():
        users.objects.filter(username="xcore.admin").update(username="hub.admin")


class Migration(migrations.Migration):
    dependencies = [("accounts", "0004_api_access")]
    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
