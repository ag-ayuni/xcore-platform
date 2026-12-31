from rest_framework.routers import DefaultRouter

from .views import ApprovalRequestViewSet, AuditViewSet, WorkflowViewSet

router = DefaultRouter()
router.register("approvals", ApprovalRequestViewSet)
router.register("workflows", WorkflowViewSet)
router.register("audit", AuditViewSet)
urlpatterns = router.urls
