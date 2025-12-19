from django.db import models
from django.utils import timezone


class Person(models.Model):
    """Model to store person details."""
    name = models.CharField(max_length=200)
    person_details = models.TextField(blank=True, null=True, verbose_name="Person Details")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Person Detail'
        verbose_name_plural = 'Person Details'

    def __str__(self):
        return self.name


class ConversationTranscript(models.Model):
    """Model to store conversation transcripts."""
    title = models.CharField(max_length=300, blank=True, null=True)
    transcript_text = models.TextField()
    meeting_id = models.CharField(max_length=200, blank=True, null=True, unique=True)
    meeting_date = models.DateTimeField(default=timezone.now)
    duration_seconds = models.IntegerField(blank=True, null=True, help_text="Duration in seconds")
    meet_coaching = models.TextField(blank=True, null=True, verbose_name="Meet Coaching")
    metadata = models.JSONField(default=dict, blank=True, help_text="Additional metadata as JSON")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-meeting_date', '-created_at']
        verbose_name_plural = 'Conversation Transcripts'

    def __str__(self):
        return self.title or f"Conversation {self.id} - {self.meeting_date.strftime('%Y-%m-%d %H:%M')}"

    @property
    def duration_formatted(self):
        """Return duration in a human-readable format."""
        if not self.duration_seconds:
            return "N/A"
        hours = self.duration_seconds // 3600
        minutes = (self.duration_seconds % 3600) // 60
        seconds = self.duration_seconds % 60
        if hours > 0:
            return f"{hours}h {minutes}m {seconds}s"
        elif minutes > 0:
            return f"{minutes}m {seconds}s"
        else:
            return f"{seconds}s"

