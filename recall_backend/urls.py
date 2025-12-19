"""
URL configuration for recall_backend project.
"""
from django.contrib import admin
from django.urls import path
from transcripts.views import (
    get_person_data, 
    save_conversation_transcript,
    get_all_transcripts,
    search_previous_meetings
)

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/person-data/', get_person_data, name='person-data'),
    path('api/save-transcript/', save_conversation_transcript, name='save-transcript'),
    path('api/transcripts/', get_all_transcripts, name='all-transcripts'),
    path('api/search-meetings/', search_previous_meetings, name='search-meetings'),
]

