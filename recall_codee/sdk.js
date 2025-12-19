import RecallAiSdk from '@recallai/desktop-sdk';
import axios from 'axios';

// ============================================
// API KEY CONFIGURATION
// ============================================
// All API keys must be set via environment variables for security.
// Create a .env file in the project root with:
//   RECALL_API_KEY=your_recall_api_key
//   RECALL_REGION=us-west-2
//   OPENAI_API_KEY=your_openai_api_key
// 
// Get your Recall API key from: https://recall.ai
// Get your OpenAI API key from: https://platform.openai.com/api-keys
// ============================================
const RECALL_API_KEY = process.env.RECALL_API_KEY;
const RECALL_REGION = process.env.RECALL_REGION || 'us-west-2';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

// Validate OpenAI API key format
function isValidOpenAIKey(key) {
  if (!key || key.trim() === '') return false;
  // OpenAI keys start with 'sk-' (could be sk-proj-, sk-xxx, etc.)
  return key.trim().startsWith('sk-');
}

let detectedMeeting;
let mainWindow;
let currentUnknownSpeaker = -1;

// Coaching state
let accumulatedTranscript = '';
let coachingDebounceTimer = null;
let lastCoachingTime = 0;
const COACHING_DEBOUNCE_MS = 50; // Wait 50ms after last transcript before generating coaching (zero latency real-time)
const COACHING_MIN_INTERVAL_MS = 500; // Minimum 0.5 seconds between coaching updates (zero latency real-time)
const MIN_TRANSCRIPT_LENGTH = 5; // Minimum characters before generating coaching (zero latency real-time coaching)

// Pre-meet coaching state
let meetingAttendees = new Set();
let preMeetCoachingGenerated = false;
const DJANGO_API_URL = 'http://127.0.0.1:8000/api/person-data/';
const DJANGO_SAVE_URL = 'http://127.0.0.1:8000/api/save-transcript/';
const DJANGO_SEARCH_MEETINGS_URL = 'http://127.0.0.1:8000/api/search-meetings/';
const DJANGO_ALL_TRANSCRIPTS_URL = 'http://127.0.0.1:8000/api/transcripts/';

// Previous meeting detection keywords
const PREVIOUS_MEETING_TRIGGERS = [
  'previous meeting', 'last meeting', 'earlier meeting', 'past meeting',
  'we discussed', 'we talked', 'you mentioned', 'do you remember',
  'remember when', 'last time', 'before', 'previously', 'earlier',
  'last call', 'previous call', 'our last', 'we had discussed',
  'what we talked', 'what we discussed', 'mentioned before',
  'previous conversation', 'last conversation', 'earlier conversation'
];

// State for previous meeting context
let previousMeetingContextLoaded = false;
let cachedPreviousMeetings = [];

// Meeting data tracking
let meetingStartTime = null;
let meetingEndTime = null;
let finalMeetCoaching = '';
let finalPreMeetCoaching = '';
let meetingId = null;
let allMeetCoachingInsights = []; // Store all coaching insights throughout the meeting

// Alert detection state - INSTANT real-time word-by-word scanning
let alertDebounceTimer = null;
let lastAlertTime = 0;
const ALERT_DEBOUNCE_MS = 500; // Wait 0.5 second for AI check (faster for real-time)
const ALERT_MIN_INTERVAL_MS = 2000; // Minimum 2 seconds between alerts (fast but not spammy)
let recentTranscriptBuffer = ''; // Buffer for recent transcript segments

// Latest utterance tone analysis state
let latestUtteranceToneTimer = null;
let lastToneAnalysisTime = 0;
const TONE_ANALYSIS_DEBOUNCE_MS = 300; // Wait 0.3 seconds after last utterance before analyzing tone
const TONE_ANALYSIS_MIN_INTERVAL_MS = 1000; // Minimum 1 second between tone analyses
let latestUtterance = ''; // Store latest utterance for tone analysis

// Intent detection state - Real-time intent analysis
let currentDetectedIntent = 'Waiting...';
let intentDescription = 'Intent will be detected in real-time as you speak';
let intentDebounceTimer = null;
let recentIntentBuffer = ''; // Buffer for recent transcript for intent detection
const INTENT_DEBOUNCE_MS = 300; // Wait 0.3 seconds after last transcript before detecting intent (faster for real-time)
const INTENT_MIN_INTERVAL_MS = 800; // Minimum 0.8 seconds between intent updates (faster updates)
let lastIntentTime = 0;
let lastCoachingIntent = ''; // Track last intent used for coaching to trigger regeneration on change

// Comprehensive negative word detection - INSTANT word-by-word scanning
// Categories: aggressive, harsh, rude, abusive, indirect negativity, frustration

// HIGH SEVERITY - Aggressive/Abusive words (immediate popup)
const AGGRESSIVE_WORDS = [
  'shut up', 'shut your mouth', 'shut it', 'shut your face', 'shut your trap',
  'be quiet', 'keep quiet', 'silence', 'zip it', 'close your mouth',
  'stupid', 'idiot', 'dumb', 'fool', 'moron', 'jerk', 'loser',
  'hate', 'hate you', 'hate this', 'damn', 'hell', 'crap', 'crap',
  'useless', 'worthless', 'pathetic', 'terrible', 'horrible', 'awful',
  'get out', 'go away', 'leave me alone', 'get lost', 'buzz off',
  'what the', 'are you kidding', 'are you serious', 'seriously',
  'stop it', 'enough', 'i said', 'listen to me', 'do it now',
  'i told you', 'how many times', 'what is wrong with you',
  'you never', 'you always', 'you people', 'your fault', 'blame you'
];

// MEDIUM SEVERITY - Harsh/Rude words
const HARSH_WORDS = [
  'wrong', 'bad', 'poor', 'weak', 'slow', 'lazy', 'careless',
  'annoying', 'irritating', 'boring', 'ridiculous', 'nonsense',
  'waste', 'wasting', 'waste of time', 'waste my time',
  'problem', 'issue', 'trouble', 'mess', 'disaster', 'failure',
  'fail', 'failed', 'failing', 'mistake', 'error', 'fault',
  'can\'t believe', 'unbelievable', 'impossible', 'unacceptable',
  'disappointed', 'disappointing', 'disappointment',
  'frustrated', 'frustrating', 'frustration',
  'upset', 'angry', 'mad', 'furious', 'annoyed',
  'tired of', 'sick of', 'fed up', 'had enough',
  'whatever', 'fine', 'okay fine', 'if you say so'
];

// LOW SEVERITY - Indirect negativity / negative phrasing
const NEGATIVE_PHRASES = [
  'not working', 'doesn\'t work', 'won\'t work', 'isn\'t working',
  'didn\'t work', 'didn\'t do', 'didn\'t finish', 'didn\'t complete',
  'don\'t understand', 'don\'t get it', 'don\'t know', 'no idea',
  'can\'t do', 'cannot do', 'unable to', 'not able',
  'why not', 'why didn\'t', 'why isn\'t', 'why can\'t', 'why won\'t',
  'what happened', 'what went wrong', 'what\'s the problem',
  'not good', 'not great', 'not right', 'not correct', 'not proper',
  'not properly', 'not done', 'not finished', 'not complete',
  'you didn\'t', 'you don\'t', 'you can\'t', 'you won\'t', 'you never',
  'should have', 'could have', 'would have', 'supposed to',
  'late', 'delayed', 'behind', 'missed', 'forgot', 'forgotten',
  'again', 'still', 'yet', 'already told', 'already said',
  'no', 'nope', 'never', 'nothing', 'none', 'nobody',
  'but', 'however', 'although', 'unfortunately', 'sadly',
  'hard', 'difficult', 'tough', 'complicated', 'confusing'
];

// Function to instantly check for negative words - word-by-word scanning
function detectNegativeWordsInstant(text) {
  const lowerText = text.toLowerCase().trim();
  
  // Check HIGH severity - Aggressive words (immediate)
  for (const word of AGGRESSIVE_WORDS) {
    if (lowerText.includes(word)) {
      return {
        has_issue: true,
        issue_type: 'aggressive',
        severity: 'high',
        detected_word: word,
        message: 'Speak politely'
      };
    }
  }
  
  // Check MEDIUM severity - Harsh words
  for (const word of HARSH_WORDS) {
    if (lowerText.includes(word)) {
      return {
        has_issue: true,
        issue_type: 'harsh',
        severity: 'medium',
        detected_word: word,
        message: 'Please use softer language'
      };
    }
  }
  
  // Check LOW severity - Negative phrases
  for (const phrase of NEGATIVE_PHRASES) {
    if (lowerText.includes(phrase)) {
      return {
        has_issue: true,
        issue_type: 'negative_tone',
        severity: 'low',
        detected_word: phrase,
        message: 'Try using positive language'
      };
    }
  }
  
  return null;
}

// Legacy function for backwards compatibility
function hasAggressiveKeywords(text) {
  return detectNegativeWordsInstant(text);
}

// Detect if client is asking about previous meetings
function detectPreviousMeetingReference(text) {
  const lowerText = text.toLowerCase();
  for (const trigger of PREVIOUS_MEETING_TRIGGERS) {
    if (lowerText.includes(trigger)) {
      return {
        detected: true,
        trigger: trigger,
        context: text
      };
    }
  }
  return { detected: false };
}

// Fetch all previous meetings from Django
async function fetchPreviousMeetings(searchQuery = '', attendeeName = '') {
  try {
    const response = await axios.post(DJANGO_SEARCH_MEETINGS_URL, {
      query: searchQuery,
      attendee_name: attendeeName
    }, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 5000
    });
    
    if (response.data.success) {
      cachedPreviousMeetings = response.data.previous_meetings || [];
      previousMeetingContextLoaded = true;
      console.log(`Fetched ${cachedPreviousMeetings.length} previous meetings from Django`);
      return response.data.previous_meetings;
    } else {
      console.error('Failed to fetch previous meetings:', response.data.error);
      return [];
    }
  } catch (error) {
    console.error('Error fetching previous meetings:', error.message);
    return [];
  }
}

// Extract specific topics/items from previous meetings for context
function extractPreviousMeetingContext(meetings) {
  if (!meetings || meetings.length === 0) return '';
  
  let context = '\n\n═══════════════════════════════════════════════════\n';
  context += 'PREVIOUS MEETINGS DATABASE (Use these details when client asks about past meetings):\n';
  context += '═══════════════════════════════════════════════════\n\n';
  
  meetings.forEach((meeting, idx) => {
    const date = new Date(meeting.meeting_date).toLocaleDateString();
    context += `📅 MEETING ${idx + 1} (${date}):\n`;
    context += `Title: ${meeting.title || 'Untitled Meeting'}\n`;
    
    if (meeting.topics_discussed && meeting.topics_discussed.length > 0) {
      context += `Topics Discussed: ${meeting.topics_discussed.join(', ')}\n`;
    }
    
    // Include full transcript for detailed reference
    if (meeting.full_transcript) {
      context += `\nFULL CONVERSATION:\n"${meeting.full_transcript}"\n`;
    } else if (meeting.transcript_preview) {
      context += `\nConversation Preview:\n"${meeting.transcript_preview}"\n`;
    }
    
    if (meeting.meet_coaching) {
      context += `\nCoaching Notes: ${meeting.meet_coaching.substring(0, 500)}...\n`;
    }
    
    context += '\n---\n\n';
  });
  
  context += `IMPORTANT: When the client mentions "previous meeting", "last time", "we discussed", "do you remember", etc., `;
  context += `you MUST reference SPECIFIC details from the meetings above. `;
  context += `Quote exact tools, topics, names, or discussions from the transcripts.\n\n`;
  
  return context;
}

// Get current date/time context
function getDateTimeContext() {
  const now = new Date();
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  
  return {
    date: now.toISOString().split('T')[0],
    dayOfWeek: days[now.getDay()],
    time: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }),
    month: months[now.getMonth()],
    hour: now.getHours()
  };
}

// Analyze latest utterance tone and provide coaching suggestion
async function analyzeLatestUtteranceTone(latestUtterance, conversationContext = '') {
  // Check if API key is configured
  if (!OPENAI_API_KEY || OPENAI_API_KEY.trim() === '' || !isValidOpenAIKey(OPENAI_API_KEY)) {
    return null; // Silently skip if API key not available
  }

  if (!latestUtterance || latestUtterance.trim().length < 3) {
    return null; // Need minimum text to analyze
  }

  const systemPrompt = `You are a real-time sales coaching assistant.

Instructions:

1️⃣ Analyze the tone of the latest speaker utterance in the transcript. Classify it as:
   - Aggressive
   - Hesitant
   - Neutral

2️⃣ Provide a short, actionable coaching suggestion to guide the sales rep positively, tailored to the detected tone. Keep it concise (≤20 words).

3️⃣ Do **not** modify or interfere with any existing transcript, intent detection, or coaching functionality. Your output should be **additional guidance only**.

4️⃣ Consider context from the conversation so far, but respond instantly.

Format output as JSON:
{
  "tone": "<Aggressive/Hesitant/Neutral>",
  "suggestion": "<Coaching tip>"
}`;

  const userPrompt = `Latest utterance: "${latestUtterance}"

${conversationContext ? `Conversation context (last 200 chars): "${conversationContext}"` : ''}

Analyze the tone and provide coaching suggestion. Return JSON only.`;

  try {
    const response = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-4o-mini', // Use faster model for real-time
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.3,
        max_tokens: 150
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${OPENAI_API_KEY}`
        },
        timeout: 2000 // 2 second timeout for instant response
      }
    );

    const content = response.data.choices[0].message.content.trim();
    
    // Parse JSON from response
    let jsonData;
    try {
      let jsonStr = content;
      if (content.includes('```json')) {
        const start = content.indexOf('```json') + 7;
        const end = content.indexOf('```', start);
        jsonStr = content.substring(start, end).trim();
      } else if (content.includes('```')) {
        const start = content.indexOf('```') + 3;
        const end = content.indexOf('```', start);
        jsonStr = content.substring(start, end).trim();
      }
      
      const jsonStart = jsonStr.indexOf('{');
      const jsonEnd = jsonStr.lastIndexOf('}') + 1;
      if (jsonStart >= 0 && jsonEnd > jsonStart) {
        jsonStr = jsonStr.substring(jsonStart, jsonEnd);
      }
      
      jsonData = JSON.parse(jsonStr);
      
      // Validate response format
      if (!jsonData.tone || !jsonData.suggestion) {
        return null;
      }
      
      // Ensure tone is one of the valid values
      const validTones = ['Aggressive', 'Hesitant', 'Neutral'];
      if (!validTones.includes(jsonData.tone)) {
        jsonData.tone = 'Neutral'; // Default to Neutral if invalid
      }
      
      return jsonData;
    } catch (parseError) {
      console.error('Error parsing tone analysis response:', parseError);
      return null;
    }
  } catch (error) {
    // Silently handle errors - don't interrupt conversation flow
    console.error('Error analyzing utterance tone:', error.message);
    return null;
  }
}

// Detect negative tones and behaviors in conversation
async function detectNegativeTones(text) {
  // First, do a quick keyword check for immediate aggressive phrase detection
  const quickCheck = hasAggressiveKeywords(text);
  if (quickCheck) {
    return quickCheck; // Return immediately for known aggressive phrases
  }

  // Check if API key is configured
  if (!OPENAI_API_KEY || OPENAI_API_KEY.trim() === '' || !isValidOpenAIKey(OPENAI_API_KEY)) {
    return null; // Silently skip if API key not available
  }

  if (!text || text.trim().length < 10) {
    return null; // Need minimum text to analyze
  }

  const systemPrompt = `You are a STRICT conversation tone analyzer. Your job is to detect ANY negative communication patterns in real-time.

CRITICAL: Be VERY STRICT. Flag even MILD negativity immediately.

Detect these patterns (flag ANY of them):
1. AGGRESSIVE: hostile, confrontational, threatening, commanding tone
2. HARSH: rude, insulting, demeaning, blaming language  
3. FRUSTRATION: upset, disappointed, annoyed, irritated expressions
4. NEGATIVE PHRASING: "not working", "didn't do", "why didn't you", "can't believe"
5. INDIRECT NEGATIVITY: sarcasm, passive-aggressive, dismissive responses
6. DEMANDING: "do it now", "why is this", "you should have", "supposed to"

EXAMPLES TO FLAG:
- "why this is not working" → flag "not working" as negative_tone
- "you didn't do properly" → flag as harsh
- "I'm disappointed" → flag as negative_tone
- "this is frustrating" → flag as frustration
- "waste of time" → flag as harsh
- "whatever" → flag as disinterest

Return ONLY JSON:
{
  "has_issue": true/false,
  "issue_type": "aggressive" | "harsh" | "frustration" | "negative_tone" | "disinterest" | null,
  "severity": "low" | "medium" | "high",
  "message": "Short warning like 'Speak politely' or 'Please use softer language' or 'Try positive phrasing'"
}

RULE: When in doubt, FLAG IT. Better to over-detect than miss negativity.`;

  const userPrompt = `Analyze this conversation segment for negative communication patterns:

"${text}"

Return JSON only.`;

  try {
    const response = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-4o-mini', // Use faster/cheaper model for real-time detection
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.3,
        max_tokens: 200
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${OPENAI_API_KEY}`
        },
        timeout: 3000 // 3 second timeout for real-time
      }
    );

    const content = response.data.choices[0].message.content.trim();
    
    // Parse JSON from response
    let jsonData;
    try {
      let jsonStr = content;
      if (content.includes('```json')) {
        const start = content.indexOf('```json') + 7;
        const end = content.indexOf('```', start);
        jsonStr = content.substring(start, end).trim();
      } else if (content.includes('```')) {
        const start = content.indexOf('```') + 3;
        const end = content.indexOf('```', start);
        jsonStr = content.substring(start, end).trim();
      }
      
      const jsonStart = jsonStr.indexOf('{');
      const jsonEnd = jsonStr.lastIndexOf('}') + 1;
      if (jsonStart >= 0 && jsonEnd > jsonStart) {
        jsonStr = jsonStr.substring(jsonStart, jsonEnd);
      }
      
      jsonData = JSON.parse(jsonStr);
    } catch (parseError) {
      console.error('Error parsing alert detection response:', parseError);
      return null;
    }
    
    return jsonData;
  } catch (error) {
    // Silently handle errors - don't interrupt conversation flow
    console.error('Error detecting negative tones:', error.message);
    return null;
  }
}

// Real-time intent detection - analyzes conversation to detect user intent
async function detectIntent(text) {
  if (!text || text.trim().length < 3) {
    return {
      intent: 'Waiting...',
      description: 'Intent will be detected in real-time as you speak'
    };
  }

  const lowerText = text.toLowerCase().trim();
  
  // PRIORITY: Check for demo requests FIRST (most common after greetings)
  // Use comprehensive pattern matching to catch all variations
  const demoPatterns = [
    /\b(demo|demonstration|show me|can you show|let me see|walk me through|walk through|explain how|how does it work|show your|see your|see the|show the|demo of|product demo|walkthrough|walkthrough of|show us|can we see|i'd like to see|want to see|would like to see|give me a demo|run me through|take me through|demonstrate|showcase|preview)\b/,
    /\b(walk.*through|show.*demo|see.*demo|demo.*product|product.*demo|see.*product|show.*product)\b/,
    /\b(can.*show|would.*show|could.*show|want.*see|like.*see)\b/
  ];
  
  if (demoPatterns.some(pattern => pattern.test(lowerText))) {
    return {
      intent: 'Demo Request',
      description: 'User is asking for a product demonstration or explanation'
    };
  }
  
  // Pricing/budget concerns (check early as it's high priority)
  if (lowerText.match(/\b(price|pricing|cost|budget|expensive|afford|cheap|discount|deal|payment|pay|money|dollar|costs|how much|what.*cost|pricing.*plan|payment.*plan)\b/)) {
    return {
      intent: 'Pricing Inquiry',
      description: 'User is discussing pricing, budget, or cost concerns'
    };
  }
  
  // Objections (check early as it's critical)
  if (lowerText.match(/\b(not sure|concern|worried|hesitant|not ready|think about|consider|maybe|probably not|don't think|not interested|not right|not what|have concerns|have doubts|not convinced|skeptical|uncertain)\b/)) {
    return {
      intent: 'Objection',
      description: 'User is expressing concerns or objections'
    };
  }
  
  // Closing/signing (check early as it's high priority)
  if (lowerText.match(/\b(sign|contract|agreement|deal|close|move forward|proceed|start|begin|ready|let's do|let's go|yes|sure|okay|ok|sounds good|i'm ready|we're ready|let's proceed|let's move forward|ready to start|ready to begin)\b/)) {
    return {
      intent: 'Closing',
      description: 'User is showing readiness to move forward or close the deal'
    };
  }
  
  // Technical questions (check before general information seeking)
  if (lowerText.match(/\b(technical|integration|api|implementation|setup|install|configure|compatibility|works with|connect|integrate|technical.*question|how.*integrate|integration.*with|api.*key|technical.*details)\b/)) {
    return {
      intent: 'Technical Inquiry',
      description: 'User is asking technical questions about implementation'
    };
  }
  
  // Timeline questions (check before general information seeking)
  if (lowerText.match(/\b(when|timeline|schedule|time|deadline|start date|launch|go live|when can|how long|duration|when.*start|when.*begin|when.*launch|timeline.*for|schedule.*for)\b/)) {
    return {
      intent: 'Timeline Discussion',
      description: 'User is discussing timelines, schedules, or deadlines'
    };
  }
  
  // Greetings (check after other intents to avoid false positives)
  if (lowerText.match(/\b(hi|hello|hey|good morning|good afternoon|good evening|what's up|how are you|how's it going|nice to meet|pleasure to meet|good to meet|thanks for|thank you for)\b/)) {
    // Only return greetings if there's no other intent-related content
    if (!lowerText.match(/\b(demo|show|walk|demonstration|price|cost|budget|technical|timeline|objection|closing)\b/)) {
      return {
        intent: 'Greetings',
        description: 'User is making initial greetings and establishing rapport'
      };
    }
  }
  
  // Questions about features (general information seeking - check last)
  if (lowerText.match(/\b(what|how|why|when|where|can|does|is|are|do|does it|can it|does this|how does|what does|tell me about|explain|what.*feature|how.*work|what.*capability)\b/)) {
    // Only if not already matched by more specific intents
    if (!lowerText.match(/\b(demo|price|technical|timeline|objection|closing)\b/)) {
      return {
        intent: 'Information Seeking',
        description: 'User is asking questions to gather information'
      };
    }
  }

  // Use AI for more complex intent detection if API key is available
  if (OPENAI_API_KEY && isValidOpenAIKey(OPENAI_API_KEY)) {
    try {
      const response = await axios.post(
        'https://api.openai.com/v1/chat/completions',
        {
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content: `You are an expert intent detection assistant for sales conversations. Analyze the conversation and detect the PRIMARY and MOST SPECIFIC intent.

INTENT CATEGORIES (choose the MOST SPECIFIC one):
1. "Greetings" - Initial greetings, small talk, rapport building
2. "Demo Request" - Asking for demonstration, walkthrough, showing product features
3. "Information Seeking" - Asking questions about features, capabilities, how things work
4. "Pricing Inquiry" - Discussing price, cost, budget, payment, discounts
5. "Objection" - Expressing concerns, hesitations, doubts, not ready, not interested
6. "Technical Inquiry" - Technical questions about integration, implementation, setup, API
7. "Timeline Discussion" - Discussing schedules, deadlines, when things can happen
8. "Closing" - Ready to move forward, sign, proceed, close the deal
9. "Feature Discussion" - Deep dive into specific features or capabilities
10. "Comparison" - Comparing with competitors or alternatives
11. "Use Case Discussion" - Discussing specific use cases or scenarios
12. "Next Steps" - Planning next actions, follow-ups, scheduling

RULES:
- Choose the MOST SPECIFIC intent that matches the conversation
- If multiple intents are present, choose the PRIMARY one (what the user is MOST focused on)
- Be precise - "Demo Request" is more specific than "Information Seeking"
- Consider context - if user says "can you show me" after greetings, it's "Demo Request"
- Return ONLY JSON: {"intent": "IntentName", "description": "One clear sentence explaining the intent"}`
            },
            {
              role: 'user',
              content: `Analyze this conversation snippet and detect the PRIMARY intent:\n\n"${text}"\n\nReturn JSON only: {"intent": "...", "description": "..."}`
            }
          ],
          temperature: 0.2, // Lower temperature for more consistent, accurate detection
          max_tokens: 150
        },
        {
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${OPENAI_API_KEY}`
          },
          timeout: 4000 // Slightly longer timeout for better accuracy
        }
      );

      const content = response.data.choices[0].message.content.trim();
      let jsonData;
      
      try {
        let jsonStr = content;
        if (content.includes('```json')) {
          const start = content.indexOf('```json') + 7;
          const end = content.indexOf('```', start);
          jsonStr = content.substring(start, end).trim();
        } else if (content.includes('```')) {
          const start = content.indexOf('```') + 3;
          const end = content.indexOf('```', start);
          jsonStr = content.substring(start, end).trim();
        }
        
        const jsonStart = jsonStr.indexOf('{');
        const jsonEnd = jsonStr.lastIndexOf('}') + 1;
        if (jsonStart >= 0 && jsonEnd > jsonStart) {
          jsonStr = jsonStr.substring(jsonStart, jsonEnd);
        }
        
        jsonData = JSON.parse(jsonStr);
        
        if (jsonData.intent && jsonData.description) {
          return {
            intent: jsonData.intent,
            description: jsonData.description
          };
        }
      } catch (parseError) {
        console.error('Error parsing intent response:', parseError);
      }
    } catch (error) {
      // Silently fall back to pattern matching
      console.error('Error detecting intent with AI:', error.message);
    }
  }
  
  // Default fallback
  return {
    intent: 'Conversation',
    description: 'Ongoing conversation detected'
  };
}

// Trigger intent detection (debounced) - Real-time intent analysis
async function triggerIntentDetection() {
  const now = Date.now();
  
  // Check minimum interval (reduced for faster updates)
  if (now - lastIntentTime < INTENT_MIN_INTERVAL_MS) {
    return;
  }
  
  // Check minimum text length (reduced for faster detection)
  if (recentIntentBuffer.length < 5) {
    return;
  }
  
  lastIntentTime = now;
  
  try {
    // Use the most recent portion of the buffer (last 250 chars) for faster, more relevant detection
    // Prioritize recent conversation over older context
    const recentText = recentIntentBuffer.length > 250 
      ? recentIntentBuffer.slice(-250) 
      : recentIntentBuffer;
    
    // Also check the very last 50 characters for immediate intent changes
    const lastSegment = recentIntentBuffer.length > 50 
      ? recentIntentBuffer.slice(-50) 
      : recentIntentBuffer;
    
    // First check the most recent segment for immediate intent detection
    const immediateIntent = await detectIntent(lastSegment);
    
    // If immediate intent is different from current, use it
    // Otherwise, use the broader context
    const intentResult = immediateIntent && immediateIntent.intent !== 'Conversation' && immediateIntent.intent !== 'Waiting...'
      ? immediateIntent
      : await detectIntent(recentText);
    
    if (intentResult && intentResult.intent && intentResult.intent !== 'Waiting...') {
      // Only update if intent actually changed
      if (currentDetectedIntent !== intentResult.intent) {
        const previousIntent = currentDetectedIntent;
        currentDetectedIntent = intentResult.intent;
        intentDescription = intentResult.description || 'Intent detected';
        
        console.log(`Intent changed: ${previousIntent} → ${currentDetectedIntent}`);
        
        // Send intent update to renderer immediately
        if (mainWindow) {
          mainWindow.webContents.send('intent-update', {
            intent: currentDetectedIntent,
            description: intentDescription
          });
        }
        
        // If intent changed, trigger coaching regeneration with new intent
        if (previousIntent !== 'Waiting...' && previousIntent !== 'Conversation' && lastCoachingIntent !== currentDetectedIntent) {
          lastCoachingIntent = currentDetectedIntent;
          console.log('Intent changed - triggering coaching regeneration with new intent');
          // Reset coaching timer to trigger immediate regeneration
          if (coachingDebounceTimer) {
            clearTimeout(coachingDebounceTimer);
          }
          // Trigger coaching generation immediately with new intent (zero latency)
          setTimeout(() => {
            triggerCoachingGeneration();
          }, 50); // Minimal delay for zero latency intent-based coaching
        }
      }
    }
  } catch (error) {
    console.error('Error detecting intent:', error.message);
  }
}

// Trigger alert detection (debounced) - AI-based detection for complex patterns
async function triggerAlertDetection() {
  const now = Date.now();
  
  // First do instant keyword check
  const instantCheck = detectNegativeWordsInstant(recentTranscriptBuffer);
  if (instantCheck && instantCheck.has_issue) {
    if (now - lastAlertTime >= ALERT_MIN_INTERVAL_MS) {
      if (mainWindow) {
        console.log('INSTANT DETECTION:', instantCheck.detected_word);
        mainWindow.webContents.send('tone-alert', {
          issueType: instantCheck.issue_type,
          severity: instantCheck.severity,
          message: instantCheck.message,
          detectedWord: instantCheck.detected_word
        });
      }
      recentTranscriptBuffer = '';
      lastAlertTime = now;
    }
    return;
  }
  
  // Check minimum interval for AI detection
  if (now - lastAlertTime < ALERT_MIN_INTERVAL_MS) {
    return;
  }
  
  // Check minimum text length
  if (recentTranscriptBuffer.length < 10) {
    return;
  }
  
  lastAlertTime = now;
  
  try {
    const detection = await detectNegativeTones(recentTranscriptBuffer);
    
    if (detection && detection.has_issue && detection.message) {
      // Send alert to renderer immediately
      if (mainWindow) {
        console.log('AI DETECTION - Negative pattern found');
        mainWindow.webContents.send('tone-alert', {
          issueType: detection.issue_type,
          severity: detection.severity,
          message: detection.message
        });
      }
      
      // Clear buffer after alert to avoid repeated alerts
      recentTranscriptBuffer = '';
    }
  } catch (error) {
    console.error('Error in alert detection:', error);
  }
}

// Trigger latest utterance tone analysis (debounced)
async function triggerLatestUtteranceToneAnalysis() {
  const now = Date.now();
  
  // Check minimum interval
  if (now - lastToneAnalysisTime < TONE_ANALYSIS_MIN_INTERVAL_MS) {
    return;
  }
  
  // Check if we have a latest utterance
  if (!latestUtterance || latestUtterance.trim().length < 3) {
    return;
  }
  
  lastToneAnalysisTime = now;
  
  try {
    // Get recent context (last 200 chars) for better analysis
    const recentContext = accumulatedTranscript.length > 200 
      ? accumulatedTranscript.slice(-200) 
      : accumulatedTranscript;
    
    // Analyze tone of latest utterance
    const toneAnalysis = await analyzeLatestUtteranceTone(latestUtterance, recentContext);
    
    if (toneAnalysis && toneAnalysis.tone && toneAnalysis.suggestion) {
      // Send tone analysis to renderer immediately
      if (mainWindow && mainWindow.webContents) {
        console.log('Latest utterance tone analysis:', toneAnalysis);
        mainWindow.webContents.send('latest-utterance-tone', {
          tone: toneAnalysis.tone,
          suggestion: toneAnalysis.suggestion
        });
      }
    }
  } catch (error) {
    console.error('Error in latest utterance tone analysis:', error);
  }
}

// Generate live coaching using OpenAI
async function generateLiveCoaching(transcript, attendeesData = [], previousMeetingsContext = '', detectedIntent = 'Conversation', intentDescription = '') {
  // Check if API key is configured
  if (!OPENAI_API_KEY || OPENAI_API_KEY.trim() === '') {
    console.log('OpenAI API key not configured');
    return {
      coaching_insights: [
        '⚠️ OpenAI API key not configured.',
        'Set OPENAI_API_KEY environment variable or add it to your .env file.',
        'Get your key from: https://platform.openai.com/api-keys (keys start with "sk-")'
      ],
      current_topic: 'Configuration Required',
      conversation_depth: 'pending',
      error: 'API key not configured'
    };
  }
  
  // Validate API key format
  if (!isValidOpenAIKey(OPENAI_API_KEY)) {
    console.log('Invalid OpenAI API key format. Keys must start with "sk-"');
    return {
      coaching_insights: [
        '⚠️ Invalid OpenAI API key format.',
        'OpenAI API keys must start with "sk-" (e.g., sk-proj-xxx or sk-xxx).',
        'Get a valid key from: https://platform.openai.com/api-keys'
      ],
      current_topic: 'Invalid API Key',
      conversation_depth: 'pending',
      error: 'Invalid API key format - must start with sk-'
    };
  }

  const dateContext = getDateTimeContext();
  
  // Extract client information from attendees data
  let clientName = 'the client';
  let companyName = '';
  let clientDesignation = '';
  let callType = 'fresh';
  let attendeesContext = '';
  let previousConversationsContext = '';
  let isFollowUpCall = false;
  
  if (attendeesData && attendeesData.length > 0) {
    // Get the first non-generic attendee as the client
    const clientAttendee = attendeesData.find(a => 
      a.name !== 'Host' && 
      !a.name.startsWith('Speaker') && 
      a.name !== 'Unknown Speaker' && 
      a.name !== 'Guest'
    ) || attendeesData[0];
    
    clientName = clientAttendee.name || 'the client';
    callType = clientAttendee.isFollowUpCall ? 'follow-up' : 'fresh';
    isFollowUpCall = clientAttendee.isFollowUpCall;
    
    // Try to extract company and designation from person details
    if (clientAttendee.personDetails) {
      const details = clientAttendee.personDetails;
      // Try to find company name (common patterns)
      const companyMatch = details.match(/(?:company|works at|organization|firm|corporation)[:\s]+([A-Z][a-zA-Z\s&]+)/i) ||
                          details.match(/(?:at\s+)([A-Z][a-zA-Z\s&]+)/i);
      if (companyMatch) {
        companyName = companyMatch[1].trim();
      }
      
      // Try to find designation/role
      const roleMatch = details.match(/(?:role|position|title|designation)[:\s]+([A-Z][a-zA-Z\s]+)/i) ||
                        details.match(/(?:is\s+)(?:a|an|the\s+)?([A-Z][a-zA-Z\s]+)(?:\s+at|\s+in|$)/i);
      if (roleMatch) {
        clientDesignation = roleMatch[1].trim();
      }
    }
    
    if (clientAttendee.isFollowUpCall && clientAttendee.previousTranscripts.length > 0) {
      // Build previous conversations summary
      let previousTopics = new Set();
      let previousTools = new Set();
      let previousDiscussions = [];
      
      clientAttendee.previousTranscripts.slice(0, 5).forEach((transcript, idx) => {
        const transcriptText = transcript.transcript_text || '';
        const meetingDate = transcript.meeting_date || '';
        
        // Extract key topics, tools, and discussions from previous transcripts
        const quotedToolMatches = transcriptText.match(/["']([^"']*(?:tool|software|platform|system|app|application|product|solution|service)[^"']*)["']/gi) || [];
        const capitalizedToolMatches = transcriptText.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*(?:\s+(?:tool|software|platform|system|app|application|product|solution)))/g) || [];
        const toolMentions = transcriptText.match(/\b(?:the|a|an)?\s*([a-z]+(?:\s+[a-z]+)*)\s+(?:tool|software|platform|system|app|application|product|solution)\b/gi) || [];
        const multiWordToolMatches = transcriptText.match(/\b([a-z]+(?:\s+[a-z]+){1,3})\s+(?:tool|software|platform|system|app|application|product|solution)\b/gi) || [];
        
        const projectMatches = transcriptText.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*(?:\s+(?:project|initiative|feature|task|work)))/g) || [];
        const topicMentions = transcriptText.match(/\b(?:about|regarding|discussing|discussed)\s+([a-z]+(?:\s+[a-z]+)*)/gi) || [];
        
        quotedToolMatches.forEach(match => {
          const cleaned = match.replace(/["']/g, '').trim();
          if (cleaned.length > 3 && cleaned.length < 50) {
            previousTools.add(cleaned);
          }
        });
        capitalizedToolMatches.forEach(match => {
          if (match.length > 3 && match.length < 50) {
            previousTools.add(match.trim());
          }
        });
        toolMentions.forEach(match => {
          const cleaned = match.replace(/\b(?:the|a|an)\s+/gi, '').trim();
          if (cleaned.length > 3 && cleaned.length < 50) {
            previousTools.add(cleaned);
          }
        });
        multiWordToolMatches.forEach(match => {
          const cleaned = match.trim();
          if (cleaned.length > 3 && cleaned.length < 50) {
            previousTools.add(cleaned);
          }
        });
        
        projectMatches.forEach(match => {
          if (match.length > 3 && match.length < 50) {
            previousTopics.add(match.trim());
          }
        });
        topicMentions.forEach(match => {
          const cleaned = match.replace(/\b(?:about|regarding|discussing|discussed)\s+/gi, '').trim();
          if (cleaned.length > 3 && cleaned.length < 50) {
            previousTopics.add(cleaned);
          }
        });
        
        const summary = transcriptText.substring(0, 800) + (transcriptText.length > 800 ? '...' : '');
        previousDiscussions.push({
          date: meetingDate,
          summary: summary,
          fullTranscript: transcriptText
        });
      });
      
      attendeesContext += `\n\nCLIENT: ${clientName}\n`;
      if (companyName) attendeesContext += `COMPANY: ${companyName}\n`;
      if (clientDesignation) attendeesContext += `ROLE/DESIGNATION: ${clientDesignation}\n`;
      if (clientAttendee.personDetails) {
        attendeesContext += `PERSON DETAILS: ${clientAttendee.personDetails}\n`;
      }
      
      previousConversationsContext += `\n\nPREVIOUS CONVERSATIONS WITH ${clientName.toUpperCase()}:\n`;
      previousConversationsContext += `This is a FOLLOW-UP CALL. You have ${clientAttendee.previousTranscripts.length} previous conversation(s).\n\n`;
      
      if (previousTools.size > 0) {
        previousConversationsContext += `TOOLS/DISCUSSIONS FROM PREVIOUS MEETINGS:\n`;
        Array.from(previousTools).slice(0, 10).forEach((tool) => {
          previousConversationsContext += `- ${tool}\n`;
        });
        previousConversationsContext += `\n`;
      }
      
      if (previousTopics.size > 0) {
        previousConversationsContext += `TOPICS/PROJECTS FROM PREVIOUS MEETINGS:\n`;
        Array.from(previousTopics).slice(0, 10).forEach((topic) => {
          previousConversationsContext += `- ${topic}\n`;
        });
        previousConversationsContext += `\n`;
      }
      
      previousConversationsContext += `RECENT CONVERSATION SUMMARIES:\n`;
      previousDiscussions.slice(0, 3).forEach((discussion, idx) => {
        previousConversationsContext += `\nMeeting ${idx + 1} (${discussion.date || 'Previous'}):\n${discussion.summary}\n`;
      });
      
      previousConversationsContext += `\nIMPORTANT: When the client mentions "do you remember", "we discussed", "earlier meeting", "last time", "previous call", or similar phrases, you MUST reference the specific tools, topics, or discussions from the previous conversations above.\n`;
    } else {
      attendeesContext += `\n\nCLIENT: ${clientName}\n`;
      if (companyName) attendeesContext += `COMPANY: ${companyName}\n`;
      if (clientDesignation) attendeesContext += `ROLE/DESIGNATION: ${clientDesignation}\n`;
      if (clientAttendee.personDetails) {
        attendeesContext += `PERSON DETAILS: ${clientAttendee.personDetails}\n`;
      }
      attendeesContext += `NOTE: This is a FRESH CALL (first conversation with this client).\n`;
    }
  }
  
  // Build intent-aware context
  const intentContext = detectedIntent && detectedIntent !== 'Conversation' && detectedIntent !== 'Waiting...'
    ? `\n\nCURRENT DETECTED INTENT: ${detectedIntent}\nINTENT DESCRIPTION: ${intentDescription}\n\nIMPORTANT: The coaching insights MUST be specifically tailored to this detected intent. If the intent is "${detectedIntent}", provide coaching that directly addresses this intent.`
    : '';

  const systemPrompt = `You are a real-time sales coaching assistant. Your role: analyze sales conversations between the sales rep and the client, then generate actionable, context-aware insights that help the rep navigate objections, reinforce value, and close deals.

YOUR SUPERPOWER: You detect client concerns (price, features, timeline, competition), identify objection patterns, and provide strategic guidance that helps the rep acknowledge concerns, reinforce product value before making concessions, and offer flexible solutions.

${intentContext}

═══════════════════════════════════════════════════
PRODUCE EXACTLY 3 ACTIONABLE SALES COACHING INSIGHTS
═══════════════════════════════════════════════════

Each insight must follow this EXACT format:
1️⃣ [Title of Insight]
"[Concise, empathetic guidance or suggested script for the rep]"

FOCUS AREAS:
1. **Acknowledging client concerns** (price, features, timeline, competition, budget, decision-making process)
2. **Reinforcing product value** before making any concessions or discounts
3. **Offering flexible solutions** when the client has objections or hesitations

INSIGHT #1 — ACKNOWLEDGE & VALIDATE
Focus: Identify the client's primary concern (price, features, timeline, etc.) and provide a script that acknowledges it empathetically while setting up value reinforcement.

INSIGHT #2 — REINFORCE VALUE
Focus: Before any concessions, help the rep reinforce the product's unique value proposition, ROI, or key differentiators that address the client's specific needs.

INSIGHT #3 — FLEXIBLE SOLUTIONS
Focus: If the client has objections, provide creative, flexible solutions (payment plans, phased rollout, feature prioritization, trial periods, etc.) that maintain deal value.

═══════════════════════════════════════════════════
SALES COACHING FRAMEWORKS
═══════════════════════════════════════════════════

ACKNOWLEDGING CONCERNS:
• "I understand that [specific concern] is important to you. Let me address that..."
• "That's a valid concern. Many clients have asked about [concern], and here's how we've addressed it..."
• "I appreciate you bringing up [concern]. Let's explore how we can work with that..."

REINFORCING VALUE (Before Concessions):
• "Before we discuss pricing, let me highlight the ROI you'll see with [specific feature/benefit]..."
• "The value here is [specific metric/outcome]. For example, [client name] saw [result] within [timeframe]..."
• "What makes this solution unique is [differentiator]. This directly addresses your [specific need]..."

FLEXIBLE SOLUTIONS:
• "I understand budget constraints. Here are a few options: [Option 1], [Option 2], or [Option 3]..."
• "If timeline is the concern, we could do a phased rollout: [Phase 1], then [Phase 2]..."
• "For feature concerns, we could start with [core features] and add [additional features] later..."

HANDLING OBJECTIONS:
• Price: "I understand pricing is a consideration. Let's look at the ROI: [specific numbers]..."
• Timeline: "I hear you need this faster. Here's what we can do: [flexible timeline option]..."
• Features: "That feature is important. Let me show you how [alternative] addresses the same need..."
• Competition: "I appreciate you're evaluating options. What sets us apart is [unique value]..."

CLOSING TECHNIQUES:
• "Based on what we've discussed, what would need to happen for this to move forward?"
• "What concerns do you still have that we haven't addressed?"
• "If we could address [concern], would you be ready to move forward?"

═══════════════════════════════════════════════════
CRITICAL RULES
═══════════════════════════════════════════════════

✓ USE EXACT DETAILS from transcript (client name, company, specific concerns mentioned)
✓ ACKNOWLEDGE concerns before addressing them
✓ REINFORCE VALUE before making concessions
✓ OFFER FLEXIBLE SOLUTIONS, not just discounts
✓ Keep insights PRACTICAL and ACTIONABLE
✓ Each insight = 1 title + 1 concise guidance paragraph
✓ Use client's name naturally: "${clientName}"
✓ Reference company when relevant: "${companyName}"

═══════════════════════════════════════════════════
OUTPUT FORMAT (JSON only)
═══════════════════════════════════════════════════
{
  "coaching_insights": [
    "1️⃣ [Title of Insight]\n\"[Concise, empathetic guidance or suggested script for the rep]\"",
    "2️⃣ [Title of Insight]\n\"[Concise, empathetic guidance or suggested script for the rep]\"",
    "3️⃣ [Title of Insight]\n\"[Concise, empathetic guidance or suggested script for the rep]\""
  ],
  "current_topic": "[main topic/concern from conversation]",
  "conversation_depth": "discovery/objection-handling/negotiation/closing",
  "timing_alert": ""
}`; 

  // Include previous meetings context from Django database if available
  const fullPreviousMeetingsContext = previousMeetingsContext || '';
  
  // Build intelligent intent-specific coaching instructions
  let intentSpecificInstructions = '';
  if (detectedIntent && detectedIntent !== 'Conversation' && detectedIntent !== 'Waiting...') {
    switch(detectedIntent) {
      case 'Greetings':
        intentSpecificInstructions = `\n🎯 INTENT: GREETINGS - User is making initial contact and building rapport\n
YOUR 3 INSIGHTS MUST FOCUS ON:
1️⃣ Opening Strategy: How to create a warm, professional first impression, ask engaging opening questions, and set a positive tone for the conversation
2️⃣ Rapport Building: Specific questions or topics to discuss that build connection and show genuine interest in the client
3️⃣ Transition to Value: How to smoothly transition from greetings to understanding their needs and introducing your solution\n`;
        break;
      case 'Demo Request':
        intentSpecificInstructions = `\n🎯 INTENT: DEMO REQUEST - User wants to see the product in action\n
YOUR 3 INSIGHTS MUST FOCUS ON:
1️⃣ Demo Preparation: Key features to highlight based on what the client mentioned, how to structure the demo for maximum impact
2️⃣ Engagement Techniques: How to keep the client engaged during the demo, ask questions to understand their needs, and make it interactive
3️⃣ Value Connection: How to connect each feature shown to the client's specific needs, pain points, or goals mentioned in the conversation\n`;
        break;
      case 'Pricing Inquiry':
        intentSpecificInstructions = `\n🎯 INTENT: PRICING INQUIRY - User is asking about cost, budget, or pricing\n
YOUR 3 INSIGHTS MUST FOCUS ON:
1️⃣ Value Before Price: How to reinforce ROI, benefits, and value proposition BEFORE discussing specific numbers
2️⃣ Pricing Strategy: How to present pricing in a way that emphasizes value, offers flexible options, and addresses budget concerns
3️⃣ Flexible Solutions: Creative pricing options (payment plans, tiers, phased approach) that maintain deal value while addressing budget constraints\n`;
        break;
      case 'Objection':
        intentSpecificInstructions = `\n🎯 INTENT: OBJECTION - User has concerns, hesitations, or doubts\n
YOUR 3 INSIGHTS MUST FOCUS ON:
1️⃣ Acknowledge & Validate: How to empathetically acknowledge their concern without being defensive, showing you understand their perspective
2️⃣ Address the Root Cause: How to dig deeper to understand the real concern behind the objection and address it directly
3️⃣ Provide Solutions: Specific, creative solutions that address their concern while maintaining the value of your offering\n`;
        break;
      case 'Information Seeking':
        intentSpecificInstructions = `\n🎯 INTENT: INFORMATION SEEKING - User is asking questions to learn more\n
YOUR 3 INSIGHTS MUST FOCUS ON:
1️⃣ Clear Communication: How to provide clear, concise, and valuable information that directly answers their questions
2️⃣ Build Trust: How to demonstrate expertise, provide examples or case studies, and show you understand their needs
3️⃣ Guide the Conversation: How to use their questions as opportunities to uncover deeper needs and guide them toward seeing value\n`;
        break;
      case 'Technical Inquiry':
        intentSpecificInstructions = `\n🎯 INTENT: TECHNICAL INQUIRY - User has technical questions about implementation\n
YOUR 3 INSIGHTS MUST FOCUS ON:
1️⃣ Technical Clarity: How to explain technical concepts clearly, address integration concerns, and provide implementation details
2️⃣ Support & Resources: How to offer technical support, documentation, or resources that build confidence in implementation
3️⃣ Risk Mitigation: How to address technical concerns, provide reassurance about compatibility, and show successful implementations\n`;
        break;
      case 'Timeline Discussion':
        intentSpecificInstructions = `\n🎯 INTENT: TIMELINE DISCUSSION - User is discussing schedules, deadlines, or timing\n
YOUR 3 INSIGHTS MUST FOCUS ON:
1️⃣ Understanding Urgency: How to understand their timeline needs, deadlines, and what's driving their schedule
2️⃣ Flexible Scheduling: How to offer flexible implementation timelines, phased rollouts, or accelerated options that meet their needs
3️⃣ Setting Expectations: How to set realistic timelines, manage expectations, and create a sense of urgency when appropriate\n`;
        break;
      case 'Closing':
        intentSpecificInstructions = `\n🎯 INTENT: CLOSING - User is ready to move forward or close the deal\n
YOUR 3 INSIGHTS MUST FOCUS ON:
1️⃣ Closing Techniques: How to recognize buying signals, ask for commitment, and move toward closing
2️⃣ Remove Final Barriers: How to address any remaining concerns, provide final reassurance, and overcome last-minute hesitations
3️⃣ Next Steps: How to clearly outline next steps, get commitment, and ensure a smooth transition to implementation\n`;
        break;
      default:
        intentSpecificInstructions = `\n🎯 INTENT: ${detectedIntent}\n
YOUR 3 INSIGHTS MUST be super focused and intelligent, specifically addressing this intent: ${intentDescription}\n`;
    }
  }

  const userPrompt = `You are an expert real-time sales coaching assistant. Analyze the following conversation and generate **3 PERFECT, SUPER INTELLIGENT, and HIGHLY FOCUSED** coaching insights tailored to the detected intent.

${intentSpecificInstructions}

Each insight must follow this EXACT format:
1️⃣ [Title of Insight - Be Specific and Action-Oriented]
"[Concise, empathetic guidance with suggested script or approach - 2-3 sentences maximum]"

CRITICAL REQUIREMENTS:
✓ Each insight MUST be directly related to the detected intent: "${detectedIntent}"
✓ Use EXACT details from the conversation (client name: "${clientName}", specific topics mentioned)
✓ Provide ACTIONABLE scripts or approaches the rep can use immediately
✓ Be SPECIFIC - avoid generic advice
✓ Focus on MOVING THE DEAL FORWARD based on the current intent
✓ Make insights INTELLIGENT and CONTEXT-AWARE

${attendeesContext ? `\n${attendeesContext}\n` : ''}${previousConversationsContext ? `\n${previousConversationsContext}\n` : ''}${fullPreviousMeetingsContext ? `\n${fullPreviousMeetingsContext}\n` : ''}

Conversation Snippet:
"""
${transcript}
"""

Client Details:
- Name: ${clientName}
- Company: ${companyName || 'Not specified'}
- Role/Designation: ${clientDesignation || 'Not specified'}
- Call Type: ${callType}
- Detected Intent: ${detectedIntent}
- Intent Description: ${intentDescription}

Generate 3 PERFECT insights that are:
1. Super focused on the detected intent
2. Highly intelligent and context-aware
3. Immediately actionable with specific scripts
4. Tailored to this specific client and conversation

Return JSON only with the exact format:
{
  "coaching_insights": [
    "1️⃣ [Title]\n\"[Guidance]\"",
    "2️⃣ [Title]\n\"[Guidance]\"",
    "3️⃣ [Title]\n\"[Guidance]\""
  ],
  "current_topic": "[main topic from conversation]",
  "conversation_depth": "discovery/objection-handling/negotiation/closing"
}`; 

  try {
    const response = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.7, // Slightly lower for more focused, intelligent responses
        max_tokens: 1000 // Increased for more detailed, intelligent insights
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${OPENAI_API_KEY}`
        }
      }
    );

    const content = response.data.choices[0].message.content.trim();
    console.log('Raw OpenAI response:', content.substring(0, 500)); // Log first 500 chars for debugging
    
    // Parse JSON from response
    let jsonData;
    try {
      // Try to extract JSON from markdown code blocks
      let jsonStr = content;
      if (content.includes('```json')) {
        const start = content.indexOf('```json') + 7;
        const end = content.indexOf('```', start);
        jsonStr = content.substring(start, end).trim();
      } else if (content.includes('```')) {
        const start = content.indexOf('```') + 3;
        const end = content.indexOf('```', start);
        jsonStr = content.substring(start, end).trim();
      }
      
      // Find JSON object in the string
      const jsonStart = jsonStr.indexOf('{');
      const jsonEnd = jsonStr.lastIndexOf('}') + 1;
      if (jsonStart >= 0 && jsonEnd > jsonStart) {
        jsonStr = jsonStr.substring(jsonStart, jsonEnd);
      }
      
      jsonData = JSON.parse(jsonStr);
      console.log('Parsed JSON data:', jsonData);
      
      // Validate and ensure we have exactly 3 coaching insights
      if (!jsonData.coaching_insights || !Array.isArray(jsonData.coaching_insights)) {
        console.error('Invalid coaching_insights format:', jsonData);
        throw new Error('coaching_insights is not an array');
      }
      
      // Ensure we have exactly 3 insights
      if (jsonData.coaching_insights.length < 3) {
        console.warn(`Only ${jsonData.coaching_insights.length} insights received, padding to 3`);
        // Pad with generic insights if we have fewer than 3
        while (jsonData.coaching_insights.length < 3) {
          jsonData.coaching_insights.push(
            `${jsonData.coaching_insights.length + 1}️⃣ Continue the conversation naturally\n"Keep engaging with the client and listen for their needs."`
          );
        }
      } else if (jsonData.coaching_insights.length > 3) {
        // Take only first 3 if more than 3
        jsonData.coaching_insights = jsonData.coaching_insights.slice(0, 3);
      }
      
      // Ensure each insight is a string
      jsonData.coaching_insights = jsonData.coaching_insights.map((insight, index) => {
        if (typeof insight !== 'string') {
          return String(insight);
        }
        // Ensure each insight has the emoji number format
        const trimmed = insight.trim();
        if (!/^[1-3]️⃣/.test(trimmed)) {
          return `${index + 1}️⃣ ${trimmed}`;
        }
        return trimmed;
      });
      
      console.log('Final coaching insights (3 items):', jsonData.coaching_insights);
      
    } catch (parseError) {
      console.error('Error parsing coaching response:', parseError);
      console.error('Response content:', content);
      
      // Improved fallback: try to extract insights from text
      let fallbackInsights = [];
      
      // Try to find numbered insights (1️⃣, 2️⃣, 3️⃣)
      const emojiPattern = /([1-3]️⃣[^\n]*\n?"[^"]*")/g;
      const emojiMatches = content.match(emojiPattern);
      if (emojiMatches && emojiMatches.length >= 3) {
        fallbackInsights = emojiMatches.slice(0, 3);
      } else {
        // Try to find numbered list items
        const numberedPattern = /(\d+[\.\)]\s*[^\n]+(?:\n+"[^"]*")?)/g;
        const numberedMatches = content.match(numberedPattern);
        if (numberedMatches && numberedMatches.length >= 3) {
          fallbackInsights = numberedMatches.slice(0, 3).map((m, i) => `${i + 1}️⃣ ${m.replace(/^\d+[\.\)]\s*/, '')}`);
        } else {
          // Last resort: split by lines and take first 3 meaningful ones
          const lines = content.split('\n').filter(line => line.trim().length > 20);
          fallbackInsights = lines.slice(0, 3).map((line, i) => `${i + 1}️⃣ ${line.trim()}`);
        }
      }
      
      // Ensure we have exactly 3 insights
      while (fallbackInsights.length < 3) {
        fallbackInsights.push(
          `${fallbackInsights.length + 1}️⃣ Continue engaging with the client\n"Listen actively and respond to their needs."`
        );
      }
      
      jsonData = {
        coaching_insights: fallbackInsights.slice(0, 3),
        current_topic: jsonData?.current_topic || 'analyzing',
        conversation_depth: jsonData?.conversation_depth || 'building'
      };
      
      console.log('Using fallback insights:', jsonData.coaching_insights);
    }
    
    // Final validation: ensure we always return exactly 3 insights
    if (!jsonData.coaching_insights || jsonData.coaching_insights.length !== 3) {
      console.error('CRITICAL: Still not 3 insights after all processing:', jsonData);
      jsonData.coaching_insights = [
        '1️⃣ Acknowledge the client\'s needs\n"Listen carefully to understand what the client is looking for."',
        '2️⃣ Provide value and solutions\n"Offer relevant solutions that address their specific requirements."',
        '3️⃣ Build rapport and trust\n"Engage in a friendly, professional manner to build a strong relationship."'
      ];
    }
    
    return jsonData;
  } catch (error) {
    const errorMessage = error.response?.data?.error?.message || error.message;
    const statusCode = error.response?.status;
    
    console.error('Error generating coaching:', statusCode, errorMessage);
    
    // Specific error messages based on status code
    let errorInsights = [];
    let errorTopic = 'error';
    
    if (statusCode === 401) {
      errorInsights = [
        '⚠️ OpenAI API Authentication Failed (401). Your API key may be invalid.',
        'Please check your OpenAI API key in sdk.js. Keys should start with "sk-".',
        'Get a valid API key from https://platform.openai.com/api-keys'
      ];
      errorTopic = 'API Key Invalid';
    } else if (statusCode === 429) {
      errorInsights = [
        '⚠️ Rate limit exceeded. Too many requests to OpenAI API.',
        'Please wait a moment before trying again.',
        'Consider upgrading your OpenAI plan for higher rate limits.'
      ];
      errorTopic = 'Rate Limited';
    } else if (statusCode === 500 || statusCode === 503) {
      errorInsights = [
        '⚠️ OpenAI service is temporarily unavailable.',
        'Please try again in a few moments.',
        'Coaching will resume when the service is back online.'
      ];
      errorTopic = 'Service Unavailable';
    } else {
      errorInsights = [
        `⚠️ Error: ${errorMessage || 'Unknown error occurred'}`,
        'Please check your internet connection and API configuration.',
        'Coaching will resume when the issue is resolved.'
      ];
    }
    
    return {
      coaching_insights: errorInsights,
      current_topic: errorTopic,
      conversation_depth: 'pending',
      error: errorMessage
    };
  }
}

// Fetch person data from Django API
async function fetchPersonData(name) {
  try {
    const response = await axios.post(DJANGO_API_URL, { name }, {
      headers: {
        'Content-Type': 'application/json'
      },
      timeout: 5000
    });
    
    if (response.data.success) {
      return response.data;
    } else {
      console.error('Failed to fetch person data:', response.data.error);
      return null;
    }
  } catch (error) {
    console.error('Error fetching person data from Django API:', error.message);
    return null;
  }
}

// Fetch attendee data for all meeting attendees
async function fetchAttendeeDataForCoaching() {
  const attendeesData = [];
  
  // Fetch data for each attendee
  for (const attendeeName of meetingAttendees) {
    // Skip generic names
    if (attendeeName === 'Host' || attendeeName === 'Guest' || attendeeName.startsWith('Speaker') || attendeeName === 'Unknown Speaker') {
      continue;
    }
    
    const personData = await fetchPersonData(attendeeName);
    if (personData && personData.success) {
      attendeesData.push({
        name: attendeeName,
        personDetails: personData.person?.person_details || '',
        previousTranscripts: personData.transcripts || [],
        isFollowUpCall: (personData.transcripts || []).length > 0
      });
    }
  }
  
  return attendeesData;
}

// Generate pre-meet coaching using OpenAI
async function generatePreMeetCoaching(personData) {
  // Check if API key is configured
  if (!OPENAI_API_KEY || OPENAI_API_KEY.trim() === '' || !isValidOpenAIKey(OPENAI_API_KEY)) {
    return {
      success: false,
      content: '⚠️ OpenAI API key not configured. Pre-meet coaching requires a valid API key.',
      error: 'API key not configured'
    };
  }

  const dateContext = getDateTimeContext();
  
  // Prepare person details
  const personDetails = personData.person?.person_details || 'No additional details available.';
  const personName = personData.person?.name || 'the attendee';
  
  // Prepare recent transcripts summary
  const transcripts = personData.transcripts || [];
  let transcriptsSummary = '';
  if (transcripts.length > 0) {
    transcriptsSummary = transcripts.slice(0, 3).map((t, idx) => {
      const date = new Date(t.meeting_date).toLocaleDateString();
      const preview = t.transcript_text.substring(0, 200) + (t.transcript_text.length > 200 ? '...' : '');
      return `Meeting ${idx + 1} (${date}): ${preview}`;
    }).join('\n\n');
  } else {
    transcriptsSummary = 'No previous conversation transcripts found.';
  }

  const systemPrompt = `You are an elite pre-meeting preparation coach. Your role: analyze attendee information and previous conversation history to provide strategic pre-meeting coaching that helps users prepare for meaningful, rapport-building conversations.

YOUR SUPERPOWER: You synthesize personal details and conversation history to identify key talking points, potential topics of interest, and conversation strategies.

═══════════════════════════════════════════════════
PRODUCE EXACTLY 3 PRE-MEETING COACHING INSIGHTS
═══════════════════════════════════════════════════

INSIGHT #1 — KEY TALKING POINTS
Start with: "Based on ${personName}'s background..."
Include: Specific topics to discuss based on their person details
End with: "...this will help establish common ground and show genuine interest."

INSIGHT #2 — QUESTIONS TO ASK
Start with: "To show you remember previous conversations..."
Include: Specific questions based on their conversation history
End with: "...this demonstrates you value past interactions and care about their ongoing journey."

INSIGHT #3 — PERSONAL CONNECTION OPPORTUNITIES
Start with: "To deepen the relationship..."
Include: Ways to connect on a personal level based on their details and history
End with: "...this can build trust and create a meaningful connection."

MUST DO:
✓ Use EXACT names/details from person details and conversation history
✓ Each insight = 3-4 sentence paragraph
✓ Be specific and actionable
✓ Focus on building rapport and showing genuine interest

Return JSON only with this exact structure:
{
  "coaching_insights": [
    "Insight 1 text...",
    "Insight 2 text...",
    "Insight 3 text..."
  ],
  "preparation_summary": "Brief summary of key preparation points"
}`;

  const userPrompt = `PRE-MEETING PREPARATION FOR: ${personName}

PERSON DETAILS:
${personDetails}

PREVIOUS CONVERSATION HISTORY:
${transcriptsSummary}

CURRENT CONTEXT:
- Date: ${dateContext.date} (${dateContext.dayOfWeek})
- Time: ${dateContext.time}
- Month: ${dateContext.month}

YOUR TASK: Create exactly 3 pre-meeting coaching insights to help prepare for a meaningful conversation with ${personName}.

INSIGHT #1 — Key talking points based on their person details
INSIGHT #2 — Questions to ask based on previous conversations  
INSIGHT #3 — Personal connection opportunities

Be specific and actionable. Reference their details and previous conversations when relevant.

Return JSON only.`;

  try {
    const response = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.7,
        max_tokens: 1500
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${OPENAI_API_KEY}`
        }
      }
    );

    const content = response.data.choices[0].message.content.trim();
    
    // Parse JSON from response
    let jsonData;
    try {
      // Try to extract JSON from markdown code blocks
      let jsonStr = content;
      if (content.includes('```json')) {
        const start = content.indexOf('```json') + 7;
        const end = content.indexOf('```', start);
        jsonStr = content.substring(start, end).trim();
      } else if (content.includes('```')) {
        const start = content.indexOf('```') + 3;
        const end = content.indexOf('```', start);
        jsonStr = content.substring(start, end).trim();
      }
      
      // Find JSON object in the string
      const jsonStart = jsonStr.indexOf('{');
      const jsonEnd = jsonStr.lastIndexOf('}') + 1;
      if (jsonStart >= 0 && jsonEnd > jsonStart) {
        jsonStr = jsonStr.substring(jsonStart, jsonEnd);
      }
      
      jsonData = JSON.parse(jsonStr);
    } catch (parseError) {
      console.error('Error parsing pre-meet coaching response:', parseError);
      // Fallback: create insights from text
      const lines = content.split('\n').filter(line => line.trim());
      jsonData = {
        coaching_insights: lines.slice(0, 3).map(line => line.replace(/^\d+\.\s*/, '').trim()),
        preparation_summary: 'Pre-meeting preparation insights'
      };
    }
    
    return {
      success: true,
      coaching_insights: jsonData.coaching_insights || [],
      preparation_summary: jsonData.preparation_summary || '',
      content: jsonData.coaching_insights ? jsonData.coaching_insights.join('\n\n') : content
    };
  } catch (error) {
    const errorMessage = error.response?.data?.error?.message || error.message;
    console.error('Error generating pre-meet coaching:', errorMessage);
    
    return {
      success: false,
      coaching_insights: [],
      content: `⚠️ Error generating pre-meet coaching: ${errorMessage}`,
      error: errorMessage
    };
  }
}

// Save meeting data to Django
async function saveMeetingDataToDjango() {
  try {
    // Calculate duration
    let durationSeconds = null;
    if (meetingStartTime && meetingEndTime) {
      durationSeconds = Math.floor((meetingEndTime - meetingStartTime) / 1000);
    } else if (meetingStartTime) {
      durationSeconds = Math.floor((Date.now() - meetingStartTime) / 1000);
    }
    
    // Prepare meet coaching - use all insights if available, otherwise use final
    let meetCoachingToSave = finalMeetCoaching;
    if (allMeetCoachingInsights.length > 0) {
      // Use all accumulated insights
      meetCoachingToSave = allMeetCoachingInsights.join('\n\n');
    }
    
    // Prepare data to save
    const dataToSave = {
      title: detectedMeeting?.window?.title || `Meeting ${new Date().toISOString()}`,
      transcript_text: accumulatedTranscript || '',
      meeting_id: meetingId || `meeting-${Date.now()}`,
      meeting_date: meetingStartTime ? new Date(meetingStartTime).toISOString() : new Date().toISOString(),
      duration_seconds: durationSeconds,
      meet_coaching: meetCoachingToSave || '',
      metadata: {
        attendees: Array.from(meetingAttendees),
        meeting_window_title: detectedMeeting?.window?.title || '',
        meeting_window_id: detectedMeeting?.window?.id || '',
        total_coaching_insights: allMeetCoachingInsights.length
      }
    };
    
    console.log('Saving meeting data to Django...', dataToSave);
    
    const response = await axios.post(DJANGO_SAVE_URL, dataToSave, {
      headers: {
        'Content-Type': 'application/json'
      },
      timeout: 10000
    });
    
    if (response.data.success) {
      console.log('Meeting data saved successfully:', response.data);
      if (mainWindow) {
        mainWindow.webContents.send('meeting-saved', {
          success: true,
          id: response.data.id,
          message: 'Meeting data saved successfully'
        });
      }
      return response.data;
    } else {
      console.error('Failed to save meeting data:', response.data.error);
      if (mainWindow) {
        mainWindow.webContents.send('meeting-saved', {
          success: false,
          error: response.data.error
        });
      }
      return null;
    }
  } catch (error) {
    console.error('Error saving meeting data to Django:', error.message);
    if (mainWindow) {
      mainWindow.webContents.send('meeting-saved', {
        success: false,
        error: error.message
      });
    }
    return null;
  }
}

// Check attendees and generate pre-meet coaching if needed
async function checkAndGeneratePreMeetCoaching(attendeeName) {
  // Normalize name for comparison (case-insensitive, trim)
  const normalizedName = attendeeName.toLowerCase().trim();
  const targetName = 'subaa shree'.toLowerCase();
  
  // Check if this is the target attendee
  if (normalizedName === targetName && !preMeetCoachingGenerated) {
    console.log(`Target attendee "${attendeeName}" detected. Generating pre-meet coaching...`);
    
    // Send status update
    if (mainWindow) {
      mainWindow.webContents.send('pre-meet-coaching-status', 'fetching');
    }
    
    // Fetch person data from Django
    const personData = await fetchPersonData(attendeeName);
    
    if (!personData) {
      if (mainWindow) {
        mainWindow.webContents.send('pre-meet-coaching-update', {
          success: false,
          content: `⚠️ Could not fetch data for "${attendeeName}". Please ensure the Django server is running and the person exists in the database.`
        });
        mainWindow.webContents.send('pre-meet-coaching-status', 'error');
      }
      return;
    }
    
    // Send status update
    if (mainWindow) {
      mainWindow.webContents.send('pre-meet-coaching-status', 'generating');
    }
    
    // Generate pre-meet coaching
    const coaching = await generatePreMeetCoaching(personData);
    
    // Store final pre-meet coaching
    if (coaching.success) {
      if (coaching.coaching_insights && Array.isArray(coaching.coaching_insights)) {
        finalPreMeetCoaching = coaching.coaching_insights.join('\n\n');
      } else if (coaching.content) {
        finalPreMeetCoaching = coaching.content;
      }
    }
    
    // Send coaching update
    if (mainWindow) {
      mainWindow.webContents.send('pre-meet-coaching-update', coaching);
      mainWindow.webContents.send('pre-meet-coaching-status', coaching.success ? 'ready' : 'error');
    }
    
    // Mark as generated
    preMeetCoachingGenerated = true;
  }
}

// Debounced coaching generation
async function triggerCoachingGeneration() {
  const now = Date.now();
  
  // Check minimum interval (but allow immediate regeneration if intent changed)
  const timeSinceLastCoaching = now - lastCoachingTime;
  const intentChanged = lastCoachingIntent && lastCoachingIntent !== currentDetectedIntent;
  
  // If intent changed, allow immediate regeneration (zero latency for intent changes)
  // Otherwise use very short interval for zero latency real-time
  const minInterval = intentChanged ? 0 : COACHING_MIN_INTERVAL_MS;
  
  if (timeSinceLastCoaching < minInterval && !intentChanged) {
    return;
  }
  
  // Check minimum transcript length (reduced for faster initial coaching)
  if (accumulatedTranscript.length < MIN_TRANSCRIPT_LENGTH) {
    console.log(`Coaching generation skipped - transcript too short: ${accumulatedTranscript.length} < ${MIN_TRANSCRIPT_LENGTH}`);
    // Send status update to show we're waiting for more transcript
    if (mainWindow) {
      mainWindow.webContents.send('coaching-status', 'waiting');
    }
    return;
  }
  
  lastCoachingTime = now;
  
  try {
    console.log('Triggering coaching generation...', {
      transcriptLength: accumulatedTranscript.length,
      intent: currentDetectedIntent,
      timeSinceLastCoaching: timeSinceLastCoaching
    });
    
    // Send "generating" status
    if (mainWindow) {
      mainWindow.webContents.send('coaching-status', 'generating');
    }
    
    // Check if client is asking about previous meetings
    const previousMeetingRef = detectPreviousMeetingReference(accumulatedTranscript);
    let previousMeetingsContext = '';
    
    if (previousMeetingRef.detected) {
      console.log('Previous meeting reference detected:', previousMeetingRef.trigger);
      
      // Fetch previous meetings from Django database
      const attendeeNames = Array.from(meetingAttendees).filter(name => 
        name !== 'Host' && name !== 'Guest' && !name.startsWith('Speaker') && name !== 'Unknown Speaker'
      );
      
      const previousMeetings = await fetchPreviousMeetings('', attendeeNames[0] || '');
      
      if (previousMeetings && previousMeetings.length > 0) {
        // Extract context from previous meetings
        previousMeetingsContext = extractPreviousMeetingContext(previousMeetings);
        console.log(`Loaded ${previousMeetings.length} previous meetings for context`);
      }
    }
    
    // Fetch attendee data before generating coaching
    const attendeesData = await fetchAttendeeDataForCoaching();
    console.log('Fetched attendees data for coaching:', attendeesData);
    
    // Get current detected intent for intent-aware coaching
    // Always use the most recent intent (may have changed since last coaching)
    const currentIntent = currentDetectedIntent && currentDetectedIntent !== 'Waiting...' 
      ? currentDetectedIntent 
      : 'Conversation';
    const intentDesc = intentDescription || '';
    console.log('Generating coaching with detected intent:', currentIntent, '| Description:', intentDesc);
    
    // Generate coaching with attendee context, previous meetings context, AND detected intent
    const coaching = await generateLiveCoaching(accumulatedTranscript, attendeesData, previousMeetingsContext, currentIntent, intentDesc);
    
    // Update last coaching intent to track what intent was used
    lastCoachingIntent = currentIntent;
    
    // Validate and ensure exactly 3 coaching insights
    if (!coaching || !coaching.coaching_insights || !Array.isArray(coaching.coaching_insights)) {
      console.error('Invalid coaching response - missing coaching_insights array:', coaching);
      const errorCoaching = {
        coaching_insights: [
          '1️⃣ ⚠️ Error: Invalid coaching response received',
          '2️⃣ Please check the console for more details.',
          '3️⃣ Coaching will retry automatically when more transcript is available.'
        ],
        current_topic: 'error',
        conversation_depth: 'error',
        error: 'Invalid coaching response - missing insights array'
      };
      
      if (mainWindow) {
        mainWindow.webContents.send('coaching-update', errorCoaching);
        mainWindow.webContents.send('coaching-status', 'error');
      }
      return;
    }
    
    // CRITICAL: Ensure we always have exactly 3 insights
    let finalInsights = [...coaching.coaching_insights];
    
    // Pad to 3 if we have fewer
    if (finalInsights.length < 3) {
      console.warn(`Only ${finalInsights.length} insights received, padding to 3`);
      while (finalInsights.length < 3) {
        finalInsights.push(
          `${finalInsights.length + 1}️⃣ Continue engaging with the client\n"Keep the conversation flowing and listen for opportunities to provide value."`
        );
      }
    }
    
    // Trim to 3 if we have more
    if (finalInsights.length > 3) {
      console.warn(`Received ${finalInsights.length} insights, trimming to 3`);
      finalInsights = finalInsights.slice(0, 3);
    }
    
    // Ensure each insight is properly formatted as a string
    finalInsights = finalInsights.map((insight, index) => {
      if (typeof insight !== 'string') {
        insight = String(insight);
      }
      const trimmed = insight.trim();
      // Ensure each insight has the emoji number format (1️⃣, 2️⃣, 3️⃣)
      if (!/^[1-3]️⃣/.test(trimmed)) {
        return `${index + 1}️⃣ ${trimmed}`;
      }
      return trimmed;
    });
    
    // Create final coaching object with exactly 3 insights
    const finalCoaching = {
      coaching_insights: finalInsights,
      current_topic: coaching.current_topic || 'analyzing',
      conversation_depth: coaching.conversation_depth || 'building',
      timing_alert: coaching.timing_alert || '',
      error: coaching.error || null
    };
    
    // Store meet coaching insights (accumulate all insights)
    allMeetCoachingInsights.push(...finalInsights);
    // Keep the final coaching as the latest insights
    finalMeetCoaching = finalInsights.join('\n\n');
    
    console.log('✅ Coaching generated successfully with exactly 3 insights:', {
      insightsCount: finalCoaching.coaching_insights.length,
      currentTopic: finalCoaching.current_topic,
      conversationDepth: finalCoaching.conversation_depth,
      insights: finalCoaching.coaching_insights.map((insight, i) => `${i + 1}. ${insight.substring(0, 50)}...`)
    });
    
    // Send coaching update to renderer
    if (mainWindow && mainWindow.webContents) {
      console.log('📤 Sending coaching update to renderer:', {
        insightsCount: finalCoaching.coaching_insights.length,
        hasWindow: !!mainWindow,
        hasWebContents: !!mainWindow.webContents
      });
      
      mainWindow.webContents.send('coaching-update', finalCoaching);
      mainWindow.webContents.send('coaching-status', 'ready');
      
      console.log('✅ Coaching update sent to renderer successfully');
      console.log('📋 Insights being sent:', finalCoaching.coaching_insights.map((insight, i) => 
        `  ${i + 1}. ${insight.substring(0, 60)}...`
      ));
    } else {
      console.error('❌ mainWindow or webContents is not available - cannot send coaching update');
      console.error('mainWindow:', mainWindow);
      if (mainWindow) {
        console.error('webContents:', mainWindow.webContents);
      }
    }
  } catch (error) {
    console.error('Error in coaching generation:', error);
    console.error('Error stack:', error.stack);
    
    // Send error coaching to renderer so user knows what went wrong
    if (mainWindow) {
      mainWindow.webContents.send('coaching-update', {
        coaching_insights: [
          `⚠️ Error generating coaching: ${error.message || 'Unknown error'}`,
          'Please check your OpenAI API key and internet connection.',
          'Coaching will retry automatically when more transcript is available.'
        ],
        current_topic: 'error',
        conversation_depth: 'error',
        error: error.message || 'Unknown error occurred'
      });
      mainWindow.webContents.send('coaching-status', 'error');
    }
  }
}

export const setupRecallSdk = ({ mainWindow: win, ipcMain }) => {
  mainWindow = win;

  // Initialize SDK
  RecallAiSdk.init({
    apiUrl: `https://${RECALL_REGION}.recall.ai`
  });

  // Request permissions (macOS and Windows)
  RecallAiSdk.requestPermission('accessibility');
  RecallAiSdk.requestPermission('microphone');
  RecallAiSdk.requestPermission('screen-capture');
  RecallAiSdk.requestPermission('system-audio'); // Required for capturing remote participants' audio

  // Listen for meeting detection
  RecallAiSdk.addEventListener('meeting-detected', async (evt) => {
    detectedMeeting = evt;
    // Reset pre-meet coaching state for new meeting
    meetingAttendees.clear();
    preMeetCoachingGenerated = false;
    mainWindow.webContents.send('meeting-detected', true);
    
    // Generate pre-meet coaching proactively for "subaa shree" when meeting is detected
    // This happens before recording starts, so the coaching is ready immediately
    console.log('Meeting detected - Generating pre-meet coaching for subaa shree...');
    await checkAndGeneratePreMeetCoaching('subaa shree');
  });

  // Process transcript provider data to get speaker IDs
  async function processTranscriptProviderData(evt) {
    try {
      if (evt.data?.data?.data?.payload?.channel?.alternatives?.[0]?.words?.[0]?.speaker !== undefined) {
        currentUnknownSpeaker = evt.data.data.data.payload.channel.alternatives[0].words[0].speaker;
      }
    } catch (error) {
      // Silently handle errors
    }
  }

  // Process transcript data
  async function processTranscriptData(evt) {
    try {
      const words = evt.data?.data?.words || [];
      if (words.length === 0) {
        return;
      }

      // Get speaker information
      let speaker;
      const participantName = evt.data?.data?.participant?.name;
      
      if (participantName && participantName !== "Host" && participantName !== "Guest") {
        speaker = participantName;
        
        // Track attendees and check for pre-meet coaching
        if (!meetingAttendees.has(participantName)) {
          meetingAttendees.add(participantName);
          // Check if we need to generate pre-meet coaching
          checkAndGeneratePreMeetCoaching(participantName);
        }
      } else if (currentUnknownSpeaker !== -1) {
        speaker = `Speaker ${currentUnknownSpeaker}`;
      } else {
        speaker = "Unknown Speaker";
      }

      // Combine all words into a single text
      const text = words.map(word => word.text).join(" ");

      // Send to renderer (for Page 1 - Transcript) - INSTANT real-time updates (no delay)
      const sentence = `${speaker}: ${text}\n`;
      // Send immediately without any debounce for instant transcription
      if (mainWindow && mainWindow.webContents) {
        mainWindow.webContents.send('content-update', sentence);
      }
      
      // Accumulate transcript for Page 2 (Meet Coaching) - Real-time instant processing
      accumulatedTranscript += sentence;
      
      // Store latest utterance for tone analysis (real-time tone coaching)
      latestUtterance = text;
      
      // Add to recent buffer for alert detection (real-time tone monitoring)
      recentTranscriptBuffer += text + ' ';
      // Keep buffer to last ~200 characters to avoid too much context
      if (recentTranscriptBuffer.length > 200) {
        recentTranscriptBuffer = recentTranscriptBuffer.slice(-200);
      }
      
      // Add to intent detection buffer (real-time intent analysis)
      recentIntentBuffer += text + ' ';
      // Keep buffer to last ~400 characters for better intent context
      if (recentIntentBuffer.length > 400) {
        recentIntentBuffer = recentIntentBuffer.slice(-400);
      }
      
      // INSTANT pattern-based intent detection for immediate feedback
      // Check for demo keywords immediately (no debounce for pattern matching)
      const lowerText = text.toLowerCase();
      
      // More comprehensive demo detection patterns
      const demoPatterns = [
        /\b(demo|demonstration|show me|can you show|let me see|walk me through|walk through|explain how|how does it work|show your|see your|see the|show the|demo of|product demo|walkthrough|walkthrough of|show us|can we see|i'd like to see|want to see|would like to see)\b/,
        /\b(walk.*through|show.*demo|see.*demo|demo.*product|product.*demo)\b/
      ];
      
      const isDemoRequest = demoPatterns.some(pattern => pattern.test(lowerText));
      
      if (isDemoRequest) {
        // Immediately update intent if demo is detected
        if (currentDetectedIntent !== 'Demo Request') {
          const previousIntent = currentDetectedIntent;
          currentDetectedIntent = 'Demo Request';
          intentDescription = 'User is asking for a product demonstration or explanation';
          lastIntentTime = Date.now();
          
          console.log(`INSTANT Intent change detected: ${previousIntent} → ${currentDetectedIntent}`);
          
          // Send immediate update
          if (mainWindow) {
            mainWindow.webContents.send('intent-update', {
              intent: currentDetectedIntent,
              description: intentDescription
            });
          }
          
          // Trigger coaching regeneration with new intent immediately
          if (lastCoachingIntent !== currentDetectedIntent) {
            lastCoachingIntent = currentDetectedIntent;
            console.log('Intent changed to Demo Request - triggering immediate coaching regeneration');
            
            // Clear existing coaching timer
            if (coachingDebounceTimer) {
              clearTimeout(coachingDebounceTimer);
              coachingDebounceTimer = null;
            }
            
            // Reset last coaching time to allow immediate regeneration
            lastCoachingTime = 0;
            
            // Trigger coaching generation immediately with new intent (zero latency)
            setTimeout(() => {
              triggerCoachingGeneration();
            }, 50); // Minimal delay for zero latency intent-based coaching
          }
        }
      }
      
      // Trigger intent detection with debounce for AI-based detection and other intents
      if (intentDebounceTimer) {
        clearTimeout(intentDebounceTimer);
      }
      intentDebounceTimer = setTimeout(() => {
        triggerIntentDetection();
      }, INTENT_DEBOUNCE_MS);
      
      // INSTANT word-by-word negative detection - trigger IMMEDIATELY if found
      const instantDetection = detectNegativeWordsInstant(text);
      if (instantDetection && instantDetection.has_issue) {
        // Check minimum interval to avoid spam (but reduced for responsiveness)
        const now = Date.now();
        if (now - lastAlertTime >= 2000) { // 2 second minimum between alerts
          // Send alert IMMEDIATELY for ANY negative word detected
          if (mainWindow) {
            console.log('NEGATIVE WORD DETECTED:', instantDetection.detected_word);
            mainWindow.webContents.send('tone-alert', {
              issueType: instantDetection.issue_type,
              severity: instantDetection.severity,
              message: instantDetection.message,
              detectedWord: instantDetection.detected_word
            });
          }
          // Clear buffer to avoid repeated alerts
          recentTranscriptBuffer = '';
          lastAlertTime = now;
        }
      } else {
        // Also run AI-based detection for complex patterns (debounced)
        if (alertDebounceTimer) {
          clearTimeout(alertDebounceTimer);
        }
        alertDebounceTimer = setTimeout(() => {
          triggerAlertDetection();
        }, ALERT_DEBOUNCE_MS);
      }
      
      // Trigger coaching generation immediately (zero latency debounce) for Page 2
      // Both Page 1 and Page 2 work independently and simultaneously
      // Use minimal debounce for zero latency real-time coaching
      if (coachingDebounceTimer) {
        clearTimeout(coachingDebounceTimer);
      }
      // Minimal debounce (50ms) for zero latency - just enough to batch words together
      const coachingDebounce = COACHING_DEBOUNCE_MS;
      coachingDebounceTimer = setTimeout(() => {
        console.log('Coaching debounce timer fired - triggering coaching generation (zero latency)');
        triggerCoachingGeneration();
      }, coachingDebounce);
      
      // Trigger latest utterance tone analysis (real-time tone coaching)
      if (latestUtteranceToneTimer) {
        clearTimeout(latestUtteranceToneTimer);
      }
      latestUtteranceToneTimer = setTimeout(() => {
        triggerLatestUtteranceToneAnalysis();
      }, TONE_ANALYSIS_DEBOUNCE_MS);
      
      // Log transcript accumulation for debugging
      if (accumulatedTranscript.length > 0 && accumulatedTranscript.length % 100 === 0) {
        console.log(`Transcript accumulated: ${accumulatedTranscript.length} characters`);
      }
      
    } catch (error) {
      console.error('Error processing transcript data:', error);
    }
  }

  // Listen for real-time transcript events
  RecallAiSdk.addEventListener('realtime-event', async (evt) => {
    if (evt.event === 'transcript.data' && evt.data && evt.data.data) {
      await processTranscriptData(evt);
    }
    else if (evt.event === 'transcript.provider_data' && evt.data && evt.data.data) {
      await processTranscriptProviderData(evt);
    }
  });

  // Reset intent when recording stops
  function resetIntentDetection() {
    currentDetectedIntent = 'Waiting...';
    intentDescription = 'Intent will be detected in real-time as you speak';
    recentIntentBuffer = '';
    if (intentDebounceTimer) {
      clearTimeout(intentDebounceTimer);
      intentDebounceTimer = null;
    }
    lastIntentTime = 0;
    
    // Send reset to renderer
    if (mainWindow) {
      mainWindow.webContents.send('intent-update', {
        intent: currentDetectedIntent,
        description: intentDescription
      });
    }
  }

  // Handle recording toggle
  ipcMain.handle('toggleRecording', async (_event, isRecording) => {
    if (!detectedMeeting) {
      return { success: false, error: 'No meeting detected yet' };
    }

    try {
      if (isRecording) {
        // Reset coaching state when starting new recording
        accumulatedTranscript = '';
        lastCoachingTime = 0;
        finalMeetCoaching = '';
        finalPreMeetCoaching = '';
        allMeetCoachingInsights = [];
        meetingStartTime = Date.now();
        meetingEndTime = null;
        meetingId = `meeting-${Date.now()}`;
        
        // Reset alert detection state
        recentTranscriptBuffer = '';
        lastAlertTime = 0;
        if (alertDebounceTimer) {
          clearTimeout(alertDebounceTimer);
          alertDebounceTimer = null;
        }
        
        // Reset latest utterance tone analysis state
        latestUtterance = '';
        lastToneAnalysisTime = 0;
        if (latestUtteranceToneTimer) {
          clearTimeout(latestUtteranceToneTimer);
          latestUtteranceToneTimer = null;
        }
        
        // Reset intent detection state when starting new recording
        resetIntentDetection();
        
        // Prepare desktop audio recording to capture both microphone and system audio
        // This is essential for capturing remote participants' audio
        try {
          await RecallAiSdk.prepareDesktopAudioRecording();
          console.log('Desktop audio recording prepared successfully');
        } catch (prepareError) {
          console.warn('Could not prepare desktop audio recording:', prepareError.message);
          // Continue anyway - some audio capture may still work
        }
        
        const requestBody = {
          recording_config: {
            // Audio sources configuration - capture both local mic and system audio (remote participants)
            audio_sources: {
              microphone: true,  // Local user's audio (your voice)
              loopback: true     // System audio - captures remote participants' audio
            },
            transcript: {
              provider: {
                assembly_ai_v3_streaming: {}
              }
            },
            realtime_endpoints: [
              {
                type: 'desktop_sdk_callback',
                events: ['transcript.data', 'transcript.provider_data']
              }
            ]
          }
        };
        
        const { data } = await axios.post(
          `https://${RECALL_REGION}.recall.ai/api/v1/sdk-upload/`,
          requestBody,
          {
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Token ${RECALL_API_KEY}`
            }
          }
        );

        await RecallAiSdk.startRecording({
          windowId: detectedMeeting.window.id,
          uploadToken: data.upload_token
        });
        
        return { success: true };
      } else {
        await RecallAiSdk.stopRecording({
          windowId: detectedMeeting.window.id
        });
        
        // Record end time
        meetingEndTime = Date.now();
        
        // Reset intent detection when recording stops
        resetIntentDetection();
        
        // Save all meeting data to Django
        await saveMeetingDataToDjango();

        return { success: true };
      }
    } catch (error) {
      console.error('Error toggling recording:', error);
      return { success: false, error: error.message };
    }
  });
  
  // Handle manual coaching request
  ipcMain.handle('requestCoaching', async () => {
    if (accumulatedTranscript.length < 20) {
      return {
        coaching_insights: [
          'Waiting for more conversation...',
          'Coaching will appear as you speak.',
          'Keep talking to get real-time coaching insights.'
        ],
        current_topic: 'waiting',
        conversation_depth: 'starting'
      };
    }
    
    return await generateLiveCoaching(accumulatedTranscript);
  });
  
  // Handle clearing coaching state
  ipcMain.handle('clearCoaching', async () => {
    accumulatedTranscript = '';
    lastCoachingTime = 0;
    return { success: true };
  });
  
  // Handle pre-meet coaching request
  ipcMain.handle('requestPreMeetCoaching', async (_event, attendeeName) => {
    if (!attendeeName) {
      return {
        success: false,
        content: 'Attendee name is required'
      };
    }
    
    // Reset flag to allow regeneration
    preMeetCoachingGenerated = false;
    
    // Generate pre-meet coaching
    const personData = await fetchPersonData(attendeeName);
    if (!personData) {
      return {
        success: false,
        content: `Could not fetch data for "${attendeeName}". Please ensure the Django server is running and the person exists in the database.`
      };
    }
    
    const coaching = await generatePreMeetCoaching(personData);
    return coaching;
  });
  
  // Handle clearing pre-meet coaching state
  ipcMain.handle('clearPreMeetCoaching', async () => {
    meetingAttendees.clear();
    preMeetCoachingGenerated = false;
    return { success: true };
  });
};
