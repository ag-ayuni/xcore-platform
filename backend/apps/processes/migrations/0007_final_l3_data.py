"""
v3.0 — the Al-Ayuni Business Process Index and the Final L3 template.

1. New L3 attributes (Final L3 template) are added.
2. Existing data is converted: business units → entity codes, the L0 domain and "applicable domains" → domain
   codes, outputs → outcome; regulatory requirements → policies and annual volume → volume (renamed).
3. The domain level is removed: L1 functions become the roots, access grants on a domain are removed (the
   grantees keep the grants they have below it), pending domain approval steps move to the whole library.
4. Process IDs in the old NN-NNN form are renumbered SubFunction-Function-NN-NNN (history follows).
5. The attributes that are not in the Final L3 template are removed.
"""

import re

from django.db import migrations

OLD_PROCESS_CODE = re.compile(r"^\d{2}-\d{3}$")
NEW_PROCESS_CODE = re.compile(r"^[A-Z]{2,6}-[A-Z]{2,6}-\d{2}-\d{3}$")


def forwards(apps, schema_editor):
    ProcessNode = apps.get_model("processes", "ProcessNode")
    AccessGrant = apps.get_model("processes", "AccessGrant")
    BusinessUnit = apps.get_model("hcm", "BusinessUnit")
    ApprovalRequest = apps.get_model("governance", "ApprovalRequest")
    ApprovalStep = apps.get_model("governance", "ApprovalStep")
    AuditEntry = apps.get_model("core", "AuditEntry")
    SystemSetting = apps.get_model("core", "SystemSetting")

    bu_codes = {b.name.lower(): b.code for b in BusinessUnit.objects.all()} | {b.code.lower(): b.code for b in BusinessUnit.objects.all()}
    domain_codes = set(ProcessNode.objects.filter(level=0).values_list("code", flat=True)) | {"CON", "CSP", "PMG", "PMS", "COS", "CMG"}
    by_pk = {n.pk: n for n in ProcessNode.objects.all()}

    def root(n):
        while n.parent_id:
            n = by_pk[n.parent_id]
        return n

    for p in ProcessNode.objects.filter(level=3):
        p.entities = [bu_codes[u.lower()] for u in (p.business_units or []) if u.lower() in bu_codes]
        doms = [t for t in re.split(r"[^A-Z]+", p.applicable_domains or "") if t in domain_codes]
        top = root(p)
        if top.level == 0 and top.code not in doms:
            doms.insert(0, top.code)
        p.domains = list(dict.fromkeys(doms))
        if not p.outcome and p.outputs:
            p.outcome = p.outputs.strip().splitlines()[0][:250]
        p.save(update_fields=["entities", "domains", "outcome"])

    # the demo library called Construction Control "CSP-01"; the index code is CCL
    if not ProcessNode.objects.filter(code="CCL").exists():
        ProcessNode.objects.filter(level=1, code="CSP-01", name__iexact="Construction Control").update(code="CCL")

    # remove the domain level
    domains = list(ProcessNode.objects.filter(level=0))
    AccessGrant.objects.filter(node__in=domains).delete()
    ApprovalStep.objects.filter(level="domain").exclude(status__in=["approved", "rejected", "skipped", "cancelled"]).update(
        level="all", scope_label="Whole library"
    )
    ProcessNode.objects.filter(level=1).update(parent=None)
    for d in domains:
        d.delete()

    # renumber NN-NNN processes to SubFunction-Function-NN-NNN
    by_pk = {n.pk: n for n in ProcessNode.objects.all()}
    taken = set(by_pk[k].code for k in by_pk)
    for p in [n for n in by_pk.values() if n.level == 3 and OLD_PROCESS_CODE.match(n.code)]:
        sub = by_pk.get(p.parent_id)
        fn = by_pk.get(sub.parent_id) if sub else None
        if not (sub and fn):
            continue
        new = f"{sub.code}-{fn.code}-{p.code}"
        if not NEW_PROCESS_CODE.match(new) or new in taken:
            continue
        old = p.code
        ProcessNode.objects.filter(pk=p.pk).update(code=new)
        AuditEntry.objects.filter(process_code=old).update(process_code=new)
        ApprovalRequest.objects.filter(process_code=old).update(process_code=new)
        taken.add(new)

    # settings saved by v2: no domain level in the chains, the new process-code rule, SLA recommended
    for row in SystemSetting.objects.all():
        data = row.data or {}
        ap = data.get("approvals") or {}
        if isinstance(ap.get("chain"), list):
            ap["chain"] = [c for c in ap["chain"] if c != "domain"] or ["sub_function", "function"]
        for k, v in (ap.get("class_chains") or {}).items():
            if isinstance(v, list):
                ap["class_chains"][k] = [c for c in v if c != "domain"]
        codes = data.get("codes") or {}
        for k in [k for k in codes if k.startswith("domain")]:
            codes.pop(k)
        if codes.get("process") == r"\d{2}-\d{3}":
            codes.pop("process", None)
            codes.pop("process_hint", None)
        for k in ("function", "sub_function"):
            if codes.get(k) == r"[A-Z0-9][A-Z0-9-]{1,11}":
                codes.pop(k, None)
                codes.pop(f"{k}_hint", None)
        if isinstance(data.get("standard"), dict) and data["standard"].get("require_sla") is True:
            data["standard"]["require_sla"] = False
        row.data = data
        row.save(update_fields=["data"])


class Migration(migrations.Migration):
    dependencies = [
        ("processes", "0006_final_l3_index"),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
