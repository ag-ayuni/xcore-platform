from django.core.management.base import BaseCommand

from apps.core import backup


class Command(BaseCommand):
    help = "Write a backup of all Process Hub application data to a .zip file (and keep a copy in the database)."

    def add_arguments(self, parser):
        parser.add_argument("output", help="Path of the .zip file to write")
        parser.add_argument("--note", default="Command line backup")
        parser.add_argument("--no-store", action="store_true", help="Do not keep a copy in the database")

    def handle(self, *args, **opts):
        blob, manifest = backup.build("manage.py")
        with open(opts["output"], "wb") as fh:
            fh.write(blob)
        if not opts["no_store"]:
            backup.save_record(blob, manifest, "scheduled", opts["note"], "manage.py")
        total = sum(manifest["counts"].values())
        self.stdout.write(self.style.SUCCESS(f"Backup written to {opts['output']} ({len(blob) // 1024} KB, {total} rows)."))
