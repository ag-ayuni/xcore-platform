from django.apps import AppConfig


class KpisConfig(AppConfig):
    name = "apps.kpis"
    verbose_name = "Enterprise KPI library"

    def ready(self):
        from . import links  # noqa: F401  (connects the KPIs on the process profiles)
