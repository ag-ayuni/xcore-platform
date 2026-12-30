"""The approval chains of System settings become named workflows; pending steps get their start."""

from django.db import migrations

OLD_CHAIN = ["sub_function", "function"]
OLD_CLASSES = {
    "editorial": ["sub_function"],
    "minor": ["sub_function"],
    "major": ["sub_function", "function"],
    "structural": ["sub_function", "function", "all"],
}
NAMES = {
    ("sub_function",): ("Short approval", "One step, for small changes."),
    ("sub_function", "function"): ("Standard approval", "The sub-function, then the function."),
    ("sub_function", "function", "all"): ("Full approval", "Up to the approvers of the whole library."),
}
WORDS = {"sub_function": "sub-function", "function": "function", "all": "whole library"}


def forwards(apps, schema_editor):
    Workflow = apps.get_model("governance", "ApprovalWorkflow")
    Step = apps.get_model("governance", "ApprovalStep")
    Request = apps.get_model("governance", "ApprovalRequest")
    Setting = apps.get_model("core", "SystemSetting")
    row = Setting.objects.first()
    saved = ((row.data if row else {}) or {}).get("approvals") or {}
    known = lambda chain: [x for x in chain or [] if x in WORDS]  # noqa: E731
    general = known(saved.get("chain")) or OLD_CHAIN
    chains = {**OLD_CLASSES, **(saved.get("class_chains") or {})}
    groups: dict[tuple, list[str]] = {}
    for cls in ("editorial", "minor", "major", "structural"):
        groups.setdefault(tuple(known(chains.get(cls)) or general), []).append(cls)
    default_class = saved.get("default_change_class") or "major"
    made = {}
    for i, (chain, classes) in enumerate(sorted(groups.items(), key=lambda g: len(g[0])), start=1):
        name, text = NAMES.get(chain, (f"Approval: {', then '.join(WORDS[x] for x in chain)}", ""))
        flow, _ = Workflow.objects.get_or_create(
            name=name,
            defaults={
                "description": text,
                "change_classes": classes,
                "steps": [{"level": x, "name": "", "people": [], "rule": "one", "due_days": None} for x in chain],
                "is_default": default_class in classes,
                "order": i * 10,
            },
        )
        made.update(dict.fromkeys(classes, flow))
    for req in Request.objects.filter(status="pending"):
        flow = made.get(req.change_class)
        if flow:
            Request.objects.filter(pk=req.pk).update(workflow=flow, workflow_name=flow.name)
        Step.objects.filter(request=req, status="pending").update(started_at=req.submitted_at)


class Migration(migrations.Migration):
    dependencies = [
        ("governance", "0005_workflows"),
        ("core", "0008_process_hub_name"),
    ]
    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
