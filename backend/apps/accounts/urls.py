from django.urls import path
from rest_framework.routers import DefaultRouter

from .api_access import ApiClientViewSet, TokenInfoView, TokenObtainView, TokenRevokeView
from .views import CsrfView, GrantViewSet, LoginView, LogoutView, MeView, UserViewSet

router = DefaultRouter()
router.register("users", UserViewSet)
router.register("grants", GrantViewSet, basename="grant")
router.register("api-clients", ApiClientViewSet, basename="api-client")

urlpatterns = [
    path("csrf/", CsrfView.as_view(), name="csrf"),
    path("login/", LoginView.as_view(), name="login"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("me/", MeView.as_view(), name="me"),
    path("token/", TokenObtainView.as_view(), name="token"),
    path("token/info/", TokenInfoView.as_view(), name="token-info"),
    path("token/revoke/", TokenRevokeView.as_view(), name="token-revoke"),
] + router.urls
