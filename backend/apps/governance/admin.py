from django.contrib import admin

from .models import ApprovalRequest, ApprovalStep, ApprovalWorkflow


class StepInline(admin.TabularInline):
    model = ApprovalStep
    extra = 0
    can_delete = False
    readonly_fields = [f.name for f in ApprovalStep._meta.fields]


@admin.register(ApprovalRequest)
class ApprovalRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "entity_type", "status", "submitted_label", "decided_label")
    list_filter = ("status", "entity_type")
    readonly_fields = [f.name for f in ApprovalRequest._meta.fields]
    inlines = [StepInline]


@admin.register(ApprovalWorkflow)
class ApprovalWorkflowAdmin(admin.ModelAdmin):
    """Read only here: the application checks the steps, the Django admin would not."""

    list_display = ("name", "is_default", "is_active", "order")
    readonly_fields = [f.name for f in ApprovalWorkflow._meta.fields] + ["nodes"]
    exclude = ("nodes",)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
