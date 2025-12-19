from django.contrib import admin
from .models import Person, ConversationTranscript


@admin.register(Person)
class PersonAdmin(admin.ModelAdmin):
    list_display = ['name', 'created_at']
    list_filter = ['created_at']
    search_fields = ['name']
    readonly_fields = ['created_at', 'updated_at']
    fieldsets = (
        (None, {
            'fields': ('name', 'person_details')
        }),
        ('Timestamps', {
            'fields': ('created_at', 'updated_at'),
            'classes': ('collapse',)
        }),
    )


@admin.register(ConversationTranscript)
class ConversationTranscriptAdmin(admin.ModelAdmin):
    list_display = ['title', 'meeting_date', 'duration_formatted', 'created_at']
    list_filter = ['meeting_date', 'created_at']
    search_fields = ['title', 'transcript_text', 'meeting_id']
    readonly_fields = ['created_at', 'updated_at', 'duration_formatted']
    fieldsets = (
        ('Meeting Information', {
            'fields': ('title', 'meeting_id', 'meeting_date', 'duration_seconds', 'duration_formatted')
        }),
        ('Transcript', {
            'fields': ('transcript_text',)
        }),
        ('Meet Coaching', {
            'fields': ('meet_coaching',)
        }),
        ('Metadata', {
            'fields': ('metadata',),
            'classes': ('collapse',)
        }),
        ('Timestamps', {
            'fields': ('created_at', 'updated_at'),
            'classes': ('collapse',)
        }),
    )

