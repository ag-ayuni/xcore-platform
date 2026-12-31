from django.urls import path

from .views import EmailAgainView, EmailLogView, EmailSettingsView, EmailTestView

urlpatterns = [
    path("email/", EmailSettingsView.as_view(), name="email-settings"),
    path("email/test/", EmailTestView.as_view(), name="email-test"),
    path("email/log/", EmailLogView.as_view(), name="email-log"),
    path("email/log/<int:pk>/again/", EmailAgainView.as_view(), name="email-again"),
]
