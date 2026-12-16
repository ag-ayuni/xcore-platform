"""
Load the Al-Ayuni Business Process Index (functions and sub-functions) and the process packs.

    python manage.py load_process_index              # add what is missing (safe on every start)
    python manage.py load_process_index --update     # also refresh function / sub-function names
    python manage.py load_process_index --no-packs   # hierarchy only
    python manage.py load_process_index --refresh-packs  # rebuild pack processes never submitted (newer pack)
"""

from django.core.management.base import BaseCommand

from apps.processes import process_index


class Command(BaseCommand):
    help = "Load the Business Process Index hierarchy (20 functions, 99 sub-functions) and the process packs."

    def add_arguments(self, parser):
        parser.add_argument("--update", action="store_true", help="Refresh the names of functions and sub-functions")
        parser.add_argument("--no-packs", action="store_true", help="Load the hierarchy only")
        parser.add_argument(
            "--refresh-packs",
            action="store_true",
            help="Rebuild the KPIs / SLAs, model, activities and tasks of pack processes that were never submitted",
        )

    def handle(self, *args, update=False, no_packs=False, refresh_packs=False, **opts):
        out = process_index.load(update=update, with_packs=not no_packs, refresh=refresh_packs)
        h = out["hierarchy"]
        self.stdout.write(
            self.style.SUCCESS(
                f"Process index: +{h['functions']} functions, +{h['sub_functions']} sub-functions, +{h['domains']} domains, "
                f"+{h['entities']} entities, +{h['job_families']} job families, +{h['sub_job_families']} sub job families."
            )
        )
        for s in h["skipped"]:
            self.stdout.write(f"  skipped: {s}")
        for p in out["packs"]:
            if p["added"]:
                self.stdout.write(f"  {p['pack']}: added {', '.join(p['added'])}")
            if p.get("refreshed"):
                self.stdout.write(f"  {p['pack']}: refreshed {', '.join(p['refreshed'])}")
