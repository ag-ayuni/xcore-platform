from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerSplitView
from rest_framework.routers import DefaultRouter

from apps.core.views import (
    AnalyticsView,
    BackupViewSet,
    CategoriesView,
    HealthView,
    OverviewView,
    ReferenceItemViewSet,
    SettingsView,
    SystemInfoView,
    UsageTrackView,
)

ref_router = DefaultRouter()
ref_router.register("items", ReferenceItemViewSet)
backup_router = DefaultRouter()
backup_router.register("backups", BackupViewSet, basename="backup")

api = [
    path("health/", HealthView.as_view(), name="health"),
    path("overview/", OverviewView.as_view(), name="overview"),
    path("auth/", include("apps.accounts.urls")),
    path("hcm/", include("apps.hcm.urls")),
    path("processes/", include("apps.processes.urls")),
    path("reference/", include(ref_router.urls)),
    path("reference-categories/", CategoriesView.as_view(), name="reference-categories"),
    path("settings/", SettingsView.as_view(), name="settings"),
    path("system-info/", SystemInfoView.as_view(), name="system-info"),
    path("usage/track/", UsageTrackView.as_view(), name="usage-track"),
    path("usage/analytics/", AnalyticsView.as_view(), name="usage-analytics"),
    path("system/", include(backup_router.urls)),
    path("governance/", include("apps.governance.urls")),
    path("kpis/", include("apps.kpis.urls")),
    path("notifications/", include("apps.notifications.urls")),
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    path("docs/", SpectacularSwaggerSplitView.as_view(url_name="schema"), name="docs"),
]

urlpatterns = [
    path(settings.ADMIN_URL if hasattr(settings, "ADMIN_URL") else "admin/", admin.site.urls),
    path("api/v1/", include(api)),
]

if settings.SPA_DIR:
    # every other URL belongs to the React router (assets are served by WhiteNoise before this)
    from django.urls import re_path

    from apps.core.spa import spa_index

    urlpatterns.append(re_path(r"^(?!api/|static/)(?P<path>.*)$", spa_index, name="spa"))
