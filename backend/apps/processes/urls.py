from rest_framework.routers import DefaultRouter

from .views import (
    ActivityViewSet,
    DocumentTemplateViewSet,
    LaneViewSet,
    MeasureViewSet,
    ProcessDocumentViewSet,
    ProcessNodeViewSet,
    ProcessVersionViewSet,
    RiskViewSet,
    SearchViewSet,
    TaskViewSet,
    WorkbookViewSet,
)

router = DefaultRouter()
router.register("nodes", ProcessNodeViewSet)
router.register("versions", ProcessVersionViewSet)
router.register("activities", ActivityViewSet, basename="activity")
router.register("lanes", LaneViewSet)
router.register("risks", RiskViewSet)
router.register("documents", ProcessDocumentViewSet)
router.register("templates", DocumentTemplateViewSet)
router.register("tasks", TaskViewSet)
router.register("measures", MeasureViewSet)
router.register("workbook", WorkbookViewSet, basename="workbook")
router.register("search", SearchViewSet, basename="search")
urlpatterns = router.urls
