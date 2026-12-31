"""Keep the L5 tasks in the To-Be models in step with the activity lists (safe to run on every start)."""

from django.core.management.base import BaseCommand

from apps.processes import roomy, services
from apps.processes.models import ProcessNode, ProcessVersion


class Command(BaseCommand):
    help = "Bring every working draft in step with its activities and tasks, and draw recorded L5 tasks missing from a model."

    def handle(self, *args, **options):
        ids = (
            ProcessVersion.objects.filter(status=ProcessVersion.Status.DRAFT, kind=ProcessVersion.Kind.TO_BE)
            .values_list("process_id", flat=True)
            .distinct()
        )
        done = 0
        for process in ProcessNode.objects.filter(pk__in=list(ids)):
            if services.write_back_process(process):
                done += 1
        filled = 0
        for process in ProcessNode.objects.filter(versions__kind=ProcessVersion.Kind.TO_BE, activities__tasks__isnull=False).distinct():
            filled += len(services.complete_tasks(process))
        paths = 0
        for process in ProcessNode.objects.filter(versions__kind=ProcessVersion.Kind.TO_BE).distinct():
            paths += services.refresh_paths(services.working_version(process))
        self.stdout.write(self.style.SUCCESS(f"Models with more room for long names: {roomy.make_room()}"))
        self.stdout.write(self.style.SUCCESS(f"Decision paths renumbered: {paths}"))
        self.stdout.write(self.style.SUCCESS(f"Approved models completed with their recorded L5 tasks: {filled}"))
        self.stdout.write(self.style.SUCCESS(f"Draft models in step with their activities and tasks: {done}"))
