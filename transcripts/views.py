from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods
from django.utils import timezone
from django.db.models import Q
import json
from datetime import datetime
from .models import Person, ConversationTranscript


@csrf_exempt
@require_http_methods(["GET", "POST"])
def get_person_data(request):
    """
    API endpoint to get person details and conversation transcripts by name.
    POST/GET: ?name=subaa shree
    """
    try:
        # Get name from query params (GET) or body (POST)
        if request.method == 'POST':
            body = json.loads(request.body) if request.body else {}
            name = body.get('name', '').strip()
        else:
            name = request.GET.get('name', '').strip()
        
        if not name:
            return JsonResponse({
                'success': False,
                'error': 'Name parameter is required'
            }, status=400)
        
        # Find person by name (case-insensitive)
        try:
            person = Person.objects.get(name__iexact=name)
        except Person.DoesNotExist:
            return JsonResponse({
                'success': False,
                'error': f'Person "{name}" not found'
            }, status=404)
        
        # Get conversation transcripts for this person
        # Since we removed the participants field, we'll search by name in transcript text
        # or get recent transcripts (you may need to adjust this logic based on your needs)
        transcripts = ConversationTranscript.objects.filter(
            transcript_text__icontains=name
        ).order_by('-meeting_date')[:10]  # Get last 10 transcripts
        
        # Format response
        response_data = {
            'success': True,
            'person': {
                'id': person.id,
                'name': person.name,
                'person_details': person.person_details or '',
                'created_at': person.created_at.isoformat(),
                'updated_at': person.updated_at.isoformat()
            },
            'transcripts': [
                {
                    'id': t.id,
                    'title': t.title or '',
                    'transcript_text': t.transcript_text,
                    'meeting_id': t.meeting_id or '',
                    'meeting_date': t.meeting_date.isoformat(),
                    'duration_seconds': t.duration_seconds,
                    'meet_coaching': t.meet_coaching or ''
                }
                for t in transcripts
            ]
        }
        
        return JsonResponse(response_data)
        
    except Exception as e:
        return JsonResponse({
            'success': False,
            'error': str(e)
        }, status=500)


@csrf_exempt
@require_http_methods(["POST"])
def save_conversation_transcript(request):
    """
    API endpoint to save a conversation transcript with all meeting data.
    POST body should contain:
    {
        "title": "Meeting Title",
        "transcript_text": "Full transcript...",
        "meeting_id": "unique-meeting-id",
        "meeting_date": "2025-12-07T12:00:00Z" (ISO format, optional),
        "duration_seconds": 3600,
        "meet_coaching": "Coaching content...",
        "metadata": {"key": "value"}
    }
    """
    try:
        body = json.loads(request.body) if request.body else {}
        
        # Extract data
        title = body.get('title', '').strip()
        transcript_text = body.get('transcript_text', '').strip()
        meeting_id = body.get('meeting_id', '').strip()
        duration_seconds = body.get('duration_seconds')
        meet_coaching = body.get('meet_coaching', '').strip()
        metadata = body.get('metadata', {})
        
        # Parse meeting_date if provided
        meeting_date = timezone.now()
        if body.get('meeting_date'):
            try:
                meeting_date = datetime.fromisoformat(body['meeting_date'].replace('Z', '+00:00'))
                if timezone.is_naive(meeting_date):
                    meeting_date = timezone.make_aware(meeting_date)
            except (ValueError, AttributeError):
                meeting_date = timezone.now()
        
        # Validate required fields
        if not transcript_text:
            return JsonResponse({
                'success': False,
                'error': 'transcript_text is required'
            }, status=400)
        
        # Check if meeting_id already exists (update if exists, create if not)
        transcript = None
        if meeting_id:
            try:
                transcript = ConversationTranscript.objects.get(meeting_id=meeting_id)
                # Update existing transcript
                transcript.title = title or transcript.title
                transcript.transcript_text = transcript_text
                transcript.meeting_date = meeting_date
                transcript.duration_seconds = duration_seconds
                transcript.meet_coaching = meet_coaching or transcript.meet_coaching
                if metadata:
                    transcript.metadata = {**transcript.metadata, **metadata}
                transcript.save()
            except ConversationTranscript.DoesNotExist:
                pass
        
        # Create new transcript if not found
        if not transcript:
            transcript = ConversationTranscript.objects.create(
                title=title,
                transcript_text=transcript_text,
                meeting_id=meeting_id or None,
                meeting_date=meeting_date,
                duration_seconds=duration_seconds,
                meet_coaching=meet_coaching or None,
                metadata=metadata
            )
        
        return JsonResponse({
            'success': True,
            'id': transcript.id,
            'message': 'Conversation transcript saved successfully'
        })
        
    except Exception as e:
        return JsonResponse({
            'success': False,
            'error': str(e)
        }, status=500)


@csrf_exempt
@require_http_methods(["GET", "POST"])
def get_all_transcripts(request):
    """
    API endpoint to get all conversation transcripts with optional search.
    POST/GET: ?search=keyword&limit=10
    Returns transcripts with full details for previous meeting references.
    """
    try:
        # Get parameters
        if request.method == 'POST':
            body = json.loads(request.body) if request.body else {}
            search = body.get('search', '').strip()
            limit = body.get('limit', 20)
            attendee_name = body.get('attendee_name', '').strip()
        else:
            search = request.GET.get('search', '').strip()
            limit = int(request.GET.get('limit', 20))
            attendee_name = request.GET.get('attendee_name', '').strip()
        
        # Build query
        queryset = ConversationTranscript.objects.all()
        
        # Filter by search keyword if provided
        if search:
            queryset = queryset.filter(
                Q(transcript_text__icontains=search) |
                Q(title__icontains=search) |
                Q(meet_coaching__icontains=search)
            )
        
        # Filter by attendee name if provided
        if attendee_name:
            queryset = queryset.filter(transcript_text__icontains=attendee_name)
        
        # Order by most recent and limit
        transcripts = queryset.order_by('-meeting_date')[:limit]
        
        # Format response with full transcript details
        response_data = {
            'success': True,
            'count': len(transcripts),
            'transcripts': [
                {
                    'id': t.id,
                    'title': t.title or f'Meeting on {t.meeting_date.strftime("%Y-%m-%d")}',
                    'transcript_text': t.transcript_text,
                    'meeting_id': t.meeting_id or '',
                    'meeting_date': t.meeting_date.isoformat(),
                    'duration_seconds': t.duration_seconds,
                    'duration_formatted': t.duration_formatted,
                    'meet_coaching': t.meet_coaching or '',
                    'metadata': t.metadata or {}
                }
                for t in transcripts
            ]
        }
        
        return JsonResponse(response_data)
        
    except Exception as e:
        return JsonResponse({
            'success': False,
            'error': str(e)
        }, status=500)


@csrf_exempt
@require_http_methods(["POST"])
def search_previous_meetings(request):
    """
    API endpoint to search previous meetings by topic/keyword.
    Used when client asks about previous meetings.
    POST body: { "query": "search term", "attendee_name": "optional name" }
    """
    try:
        body = json.loads(request.body) if request.body else {}
        query = body.get('query', '').strip()
        attendee_name = body.get('attendee_name', '').strip()
        
        if not query and not attendee_name:
            # Return all recent transcripts if no query
            transcripts = ConversationTranscript.objects.all().order_by('-meeting_date')[:10]
        else:
            # Search for matching transcripts
            queryset = ConversationTranscript.objects.all()
            
            if query:
                # Search in transcript text, title, and coaching
                queryset = queryset.filter(
                    Q(transcript_text__icontains=query) |
                    Q(title__icontains=query) |
                    Q(meet_coaching__icontains=query)
                )
            
            if attendee_name:
                queryset = queryset.filter(transcript_text__icontains=attendee_name)
            
            transcripts = queryset.order_by('-meeting_date')[:10]
        
        # Extract key topics/discussions from each transcript
        results = []
        for t in transcripts:
            # Extract key phrases from transcript
            transcript_text = t.transcript_text or ''
            
            # Get a summary of topics discussed
            topics_discussed = []
            
            # Look for tool mentions
            import re
            tool_mentions = re.findall(r'(?:the|a|an)?\s*([a-zA-Z]+(?:\s+[a-zA-Z]+){0,3})\s+(?:tool|software|platform|system|app|application)', transcript_text, re.IGNORECASE)
            topics_discussed.extend([tm.strip() for tm in tool_mentions if len(tm.strip()) > 3][:5])
            
            # Look for project mentions
            project_mentions = re.findall(r'([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*(?:\s+(?:project|initiative|feature)))', transcript_text)
            topics_discussed.extend([p.strip() for p in project_mentions if len(p.strip()) > 3][:5])
            
            results.append({
                'id': t.id,
                'title': t.title or f'Meeting on {t.meeting_date.strftime("%Y-%m-%d")}',
                'meeting_date': t.meeting_date.isoformat(),
                'duration_formatted': t.duration_formatted,
                'transcript_preview': transcript_text[:500] + ('...' if len(transcript_text) > 500 else ''),
                'full_transcript': transcript_text,
                'topics_discussed': list(set(topics_discussed)),
                'meet_coaching': t.meet_coaching or '',
                'metadata': t.metadata or {}
            })
        
        return JsonResponse({
            'success': True,
            'count': len(results),
            'previous_meetings': results
        })
        
    except Exception as e:
        return JsonResponse({
            'success': False,
            'error': str(e)
        }, status=500)

