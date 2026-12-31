"""
Sample figures of earlier versions (3.23 – 3.26). New ones are no longer made; where some were added, they are marked everywhere
and an administrator removes them with one click.
"""

from django.db import transaction

from .models import Kpi, KpiFigure


@transaction.atomic
def remove() -> dict:
    figures, _ = KpiFigure.objects.filter(is_sample=True).delete()
    gone = 0
    for kpi in Kpi.objects.filter(is_sample=True):
        if kpi.figures.exists():
            Kpi.objects.filter(pk=kpi.pk).update(is_sample=False)  # it has real figures by now
        else:
            kpi.delete()
            gone += 1
    return {"kpis": gone, "figures": figures}
