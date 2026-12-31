from django.contrib import admin

from .models import Kpi


@admin.register(Kpi)
class KpiAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "node", "interval", "is_active")
    list_filter = ("interval", "direction", "is_active")
    search_fields = ("code", "name")
    raw_id_fields = ("node",)
