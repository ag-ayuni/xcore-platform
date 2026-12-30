"""Saved models: the details of activities and tasks move to the Business Process Hub namespace."""

from django.db import migrations


def forward(apps, schema_editor):
    from apps.processes.bpmn import modernise

    versions = apps.get_model("processes", "ProcessVersion")
    for pk, xml in versions.objects.values_list("pk", "bpmn_xml").iterator():
        new = modernise(xml or "")
        if new != xml:
            versions.objects.filter(pk=pk).update(bpmn_xml=new)


class Migration(migrations.Migration):
    dependencies = [("processes", "0009_l5_task_boxes")]
    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
