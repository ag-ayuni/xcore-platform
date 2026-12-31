from rest_framework.routers import DefaultRouter

from .views import KpiViewSet

router = DefaultRouter()
router.register("", KpiViewSet, basename="kpi")
urlpatterns = router.urls
