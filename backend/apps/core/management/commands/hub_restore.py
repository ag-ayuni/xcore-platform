from django.core.management.base import BaseCommand, CommandError

from apps.core import backup
from apps.core.exceptions import DomainError


class Command(BaseCommand):
    help = "Replace all Process Hub application data with a backup .zip (a safety copy is taken first)."

    def add_arguments(self, parser):
        parser.add_argument("file", help="Backup .zip made by the Process Hub")
        parser.add_argument("--yes", action="store_true", help="Confirm that current data will be replaced")

    def handle(self, *args, **opts):
        with open(opts["file"], "rb") as fh:
            blob = fh.read()
        try:
            manifest, _ = backup.read(blob)
            if problems := backup.compatibility(manifest):
                raise CommandError("Incompatible backup: " + "; ".join(problems))
            self.stdout.write(f"Backup of {manifest['created_at']} (v{manifest['app_version']}), {sum(manifest['counts'].values())} rows.")
            if not opts["yes"]:
                raise CommandError("Add --yes to replace the current data.")
            result = backup.restore(blob, "manage.py")
        except DomainError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(self.style.SUCCESS(f"Restored. Safety copy of the previous data: backup {result['safety_backup']}."))
