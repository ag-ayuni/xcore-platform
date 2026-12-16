"""
Job architecture lists (business units, job families, sub job families, jobs). Maintained by
administrators on the Reference data page until the Oracle Fusion HCM sync is connected; everyone reads.
"""

from django.db.models import Count, ProtectedError
from rest_framework import viewsets

from apps.core.audit import AuditedViewSetMixin
from apps.core.exceptions import DomainError
from apps.core.permissions import AdminWriteOrReadOnly

from .models import BusinessUnit, Employee, Job, JobFamily, SubJobFamily
from .serializers import BusinessUnitSerializer, EmployeeSerializer, JobFamilySerializer, JobSerializer, SubJobFamilySerializer


class _AdminMaintained(AuditedViewSetMixin, viewsets.ModelViewSet):
    permission_classes = [AdminWriteOrReadOnly]
    audit_entity = "reference"

    def perform_destroy(self, instance):
        try:
            super().perform_destroy(instance)
        except ProtectedError as exc:
            raise DomainError(f"{instance} is still in use and cannot be deleted.", code="in_use") from exc


class BusinessUnitViewSet(_AdminMaintained):
    queryset = BusinessUnit.objects.all()
    serializer_class = BusinessUnitSerializer


class JobFamilyViewSet(_AdminMaintained):
    queryset = JobFamily.objects.all()
    serializer_class = JobFamilySerializer


class SubJobFamilyViewSet(_AdminMaintained):
    queryset = SubJobFamily.objects.select_related("job_family").annotate(employee_count=Count("employees"))
    serializer_class = SubJobFamilySerializer
    filterset_fields = ["job_family"]


class JobViewSet(_AdminMaintained):
    queryset = Job.objects.select_related("sub_job_family")
    serializer_class = JobSerializer
    filterset_fields = ["sub_job_family"]


class EmployeeViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Employee.objects.select_related("sub_job_family__job_family")
    serializer_class = EmployeeSerializer
    permission_classes = [AdminWriteOrReadOnly]
    filterset_fields = ["sub_job_family", "business_unit"]
