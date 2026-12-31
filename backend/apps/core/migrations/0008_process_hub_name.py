"""The platform is called Business Process Hub: update a stored platform name that still has the former name."""

from django.db import migrations


def forward(apps, schema_editor):
    from django.core.cache import cache

    settings = apps.get_model("core", "SystemSetting")
    for row in settings.objects.all():
        org = (row.data or {}).get("organization") or {}
        if "x-core" in str(org.get("platform_name", "")).lower():
            org["platform_name"] = "Business Process Hub"
            row.data["organization"] = org
            row.save(update_fields=["data"])
    cache.clear()


class Migration(migrations.Migration):
    dependencies = [("core", "0007_usage_daily")]
    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
