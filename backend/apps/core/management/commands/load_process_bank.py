"""
Load another edition of the Process Data Bank from its Excel workbook.

    python manage.py load_process_bank Process_Data_Bank_v1.6.xlsx --dry-run   # check the workbook and count
    python manage.py load_process_bank Process_Data_Bank_v1.6.xlsx             # apply it to the library
    python manage.py load_process_bank Process_Data_Bank_v1.6.xlsx --write fixtures/reference/process_bank.json
"""

import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.core.exceptions import DomainError
from apps.processes import process_bank, process_index


class Command(BaseCommand):
    help = "Load functions, sub-functions, processes and their details from the Process Data Bank workbook."

    def add_arguments(self, parser):
        parser.add_argument("workbook", help="The .xlsx workbook")
        parser.add_argument("--name", default="", help="Name of the edition (default: the file name)")
        parser.add_argument("--dry-run", action="store_true", help="Check the workbook and show what would change")
        parser.add_argument("--write", default="", help="Write the data to this JSON file instead of the database")

    def handle(self, *args, workbook, name="", dry_run=False, write="", **opts):
        path = Path(workbook)
        if not path.is_file():
            raise CommandError(f"{path} was not found.")
        try:
            with path.open("rb") as f:
                data, problems = process_bank.read_workbook(f)
        except DomainError as exc:
            raise CommandError(exc.message) from exc
        if problems:
            raise CommandError("The workbook was not loaded:\n  " + "\n  ".join(problems[:40]))
        data = {"source": name or path.stem.replace("_", " "), **data}
        subs = sum(len(f["sub_functions"]) for f in data["functions"])
        self.stdout.write(
            f"{data['source']}: {len(data['functions'])} functions, {subs} sub-functions, {len(data['processes'])} processes."
        )
        if write:
            Path(write).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            self.stdout.write(self.style.SUCCESS(f"Written to {write}."))
            return
        with transaction.atomic():
            process_index.load_hierarchy(update=True, functions=data["functions"])
            result = process_bank.load(data, force=True)
            if dry_run:
                transaction.set_rollback(True)
        text = f"+{result['added']} processes, {result['updated']} updated, {result['unchanged']} unchanged, {result['extra']} not in the workbook"
        self.stdout.write(self.style.SUCCESS(f"{'Would be: ' if dry_run else ''}{text}."))
        for s in result["skipped"]:
            self.stdout.write(f"  skipped: {s}")
