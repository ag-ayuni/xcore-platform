from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from apps.processes.models import AccessGrant

from .models import User


class BranchInline(admin.TabularInline):
    model = AccessGrant
    fk_name = "user"
    extra = 1
    autocomplete_fields = ["node"]


@admin.register(User)
class HubUserAdmin(UserAdmin):
    fieldsets = UserAdmin.fieldsets + (("Process Hub", {"fields": ("role", "display_name", "job_title", "business_unit")}),)
    list_display = ("username", "display_name", "role", "is_active", "last_login")
    list_filter = ("role", "is_active", "is_superuser")
    inlines = [BranchInline]
