"""
Load the Al-Ayuni Business Process Index: functions, sub-functions, the processes of the Process Data Bank, the process packs.

    python manage.py load_process_index              # add what is missing (safe on every start)
    python manage.py load_process_index --update     # also refresh function / sub-function names
    python manage.py load_process_index --no-packs   # without the process packs
    python manage.py load_process_index --no-bank    # without the processes of the Process Data Bank
    python manage.py load_process_index --refresh-packs  # rebuild pack processes never submitted (newer pack)
"""

from django.core.management.base import BaseCommand

from apps.processes import process_index


class Command(BaseCommand):
    help = "Load the Business Process Index: 20 functions, 99 sub-functions, 1,212 processes, and the process packs."

    def add_arguments(self, parser):
        parser.add_argument("--update", action="store_true", help="Refresh the names of functions and sub-functions")
        parser.add_argument("--no-packs", action="store_true", help="Leave out the process packs")
        parser.add_argument("--no-bank", action="store_true", help="Leave out the processes of the Process Data Bank")
        parser.add_argument(
            "--refresh-packs",
            action="store_true",
            help="Rebuild the KPIs / SLAs, model, activities and tasks of pack processes that were never submitted",
        )

    def handle(self, *args, update=False, no_packs=False, no_bank=False, refresh_packs=False, **opts):
        out = process_index.load(update=update, with_packs=not no_packs, refresh=refresh_packs, with_bank=not no_bank)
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
        for m in out["moved"]:
            self.stdout.write(f"  not in the Process Data Bank, kept as retired under another code: {m}")
        bank = out["bank"]
        if bank and bank["applied"]:
            self.stdout.write(
                self.style.SUCCESS(
                    f"{bank['source']}: +{bank['added']} processes, {bank['updated']} updated, {bank['unchanged']} unchanged."
                )
            )
            for s in bank["skipped"]:
                self.stdout.write(f"  skipped: {s}")
        elif bank:
            self.stdout.write(f"{bank['source']}: already loaded.")
        if (out.get("starters") or {}).get("added"):
            self.stdout.write(
                self.style.SUCCESS(f"Models from the TO-BE activities: {len(out['starters']['added'])} processes with v1.0 and v1.1.")
            )
