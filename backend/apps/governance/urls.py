from rest_framework.routers import DefaultRouter

from .views import ApprovalRequestViewSet, AuditViewSet

router = DefaultRouter()
router.register("approvals", ApprovalRequestViewSet)
router.register("audit", AuditViewSet)
urlpatterns = router.urls
