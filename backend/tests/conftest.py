import pytest
from django.core.management import call_command
from rest_framework.test import APIClient

PASSWORD = "Test-Passw0rd-123!"


@pytest.fixture
def demo(db, monkeypatch):
    monkeypatch.setenv("XCORE_DEMO_PASSWORD", PASSWORD)
    call_command("load_demo_data", verbosity=0)


def _client(username):
    from apps.accounts.models import User

    c = APIClient()
    c.force_authenticate(User.objects.get(username=username))
    return c


@pytest.fixture
def client_for(demo):
    return _client


@pytest.fixture
def lead(demo):
    """Modeler + Approver on the whole library."""
    return _client("process.lead")


@pytest.fixture
def editor(lead):
    return lead


@pytest.fixture
def viewer(demo):
    """Viewer on the whole library."""
    return _client("global.viewer")


@pytest.fixture
def modeler(demo):
    """Modeler @ PRO (Procurement Operations sub-function)."""
    return _client("modeler.procurement")


@pytest.fixture
def construction_modeler(demo):
    return _client("modeler.construction")


@pytest.fixture
def approver_pro(demo):
    return _client("approver.procurement")


@pytest.fixture
def approver_scm(demo):
    return _client("approver.scm")


@pytest.fixture
def viewer_scm(demo):
    return _client("viewer.scm")


@pytest.fixture
def admin_client(demo):
    return _client("xcore.admin")


@pytest.fixture(autouse=True)
def _clear_cache():
    from django.core.cache import cache

    cache.clear()
    yield
    cache.clear()
