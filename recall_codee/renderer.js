// ============================================
// DOM Elements - Define ALL elements first
// ============================================

// Tab Navigation
const navTabs = document.querySelectorAll('.nav-tab');
const pages = document.querySelectorAll('.page');

// Page 1: Transcript elements
const startBtn = document.getElementById('start-btn');
const stopBtn = document.getElementById('stop-btn');
const transcriptArea = document.getElementById('transcript');
const statusText = document.getElementById('status');

// Page 2: Coaching elements
const coachingStatusText = document.getElementById('coaching-status-text');
const coachingErrorBox = document.getElementById('coaching-error-box');
const coachingErrorContent = document.getElementById('coaching-error-content');
const timingAlertBox = document.getElementById('timing-alert-box');
const timingAlertContent = document.getElementById('timing-alert-content');
const insightsListEl = document.getElementById('coaching-insights-list');
const emptyStateEl = document.getElementById('coaching-empty-state');
const detectedIntentEl = document.getElementById('detected-intent');
const intentDescriptionEl = document.getElementById('intent-description');

// Tone Alert Popup elements
const toneAlertPopup = document.getElementById('tone-alert-popup');
const toneAlertBackdrop = document.getElementById('tone-alert-backdrop');
const toneAlertMessage = document.getElementById('tone-alert-message');
const toneAlertSeverity = document.getElementById('tone-alert-severity');
const toneAlertClose = document.getElementById('tone-alert-close');

// State
let isRecording = false;
let alertAutoCloseTimer = null;

// Session state management
let sessionActive = false;
let transcriptEnabled = false;
let coachingEnabled = false;
let toneAlertsEnabled = false;

// ============================================
// Audio Recording State
// ============================================
let mediaRecorder = null;
let audioChunks = [];
let audioStream = null;
let microphoneStream = null;
let systemAudioStream = null;
let audioContext = null;
let recordingStartTime = null;

// ============================================
// Audio Recording Functions
// ============================================

// Start capturing BOTH microphone (local user) AND system audio (remote participants)
// This ensures we record ALL participants in the meeting (local + remote)
async function startAudioRecording() {
  try {
    audioChunks = [];
    recordingStartTime = Date.now();
    
    console.log('========================================');
    console.log('🎤 Starting audio recording for ALL participants');
    console.log('========================================');
    
    // Get desktop sources for audio capture
    const sources = await window.recallSdk.getDesktopSources();
    console.log('Available desktop sources:', sources);
    
    let hasMicrophone = false;
    let hasSystemAudio = false;
    
    // Step 1: Capture microphone audio (LOCAL USER's voice)
    try {
      microphoneStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          // Request high quality audio
          sampleRate: 48000,
          channelCount: 1
        }
      });
      hasMicrophone = true;
      console.log('✓ LOCAL USER audio (microphone) captured successfully');
    } catch (micError) {
      console.warn('⚠ Could not capture LOCAL USER microphone audio:', micError.message);
      console.warn('   This means local user audio will not be recorded');
    }
    
    // Step 2: Capture system audio (REMOTE PARTICIPANTS' voices)
    // This captures all audio coming from the meeting application (Zoom, Teams, etc.)
    try {
      // Method 1: Try getDisplayMedia (most reliable for system audio in Electron)
      try {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            width: { ideal: 1 },
            height: { ideal: 1 }
          },
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            // Request system audio specifically
            suppressLocalAudioPlayback: false
          }
        });
        
        // Get audio tracks from display capture (this includes system audio)
        const audioTracks = displayStream.getAudioTracks();
        
        if (audioTracks.length > 0) {
          systemAudioStream = new MediaStream(audioTracks);
          hasSystemAudio = true;
          console.log('✓ REMOTE PARTICIPANTS audio (system audio) captured via display media');
          console.log(`   Captured ${audioTracks.length} audio track(s) from system`);
        }
        
        // Stop video tracks immediately (we only need audio)
        displayStream.getVideoTracks().forEach(track => {
          track.stop();
          console.log('   Stopped video track (not needed)');
        });
      } catch (displayError) {
        console.log('   Display media method failed, trying desktop source method...');
        
        // Method 2: Try desktop audio capture (Electron-specific fallback)
        try {
          const desktopStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              mandatory: {
                chromeMediaSource: 'desktop',
                chromeMediaSourceId: sources[0]?.id || 'screen:0:0'
              }
            },
            video: {
              mandatory: {
                chromeMediaSource: 'desktop',
                chromeMediaSourceId: sources[0]?.id || 'screen:0:0',
                minWidth: 1,
                maxWidth: 1,
                minHeight: 1,
                maxHeight: 1
              }
            }
          });
          
          // Remove video track as we only need audio
          desktopStream.getVideoTracks().forEach(track => track.stop());
          
          // Get only audio tracks
          const audioTracks = desktopStream.getAudioTracks();
          if (audioTracks.length > 0) {
            systemAudioStream = new MediaStream(audioTracks);
            hasSystemAudio = true;
            console.log('✓ REMOTE PARTICIPANTS audio (system audio) captured via desktop source');
            console.log(`   Captured ${audioTracks.length} audio track(s) from desktop`);
          }
        } catch (desktopError) {
          console.warn('⚠ Could not capture REMOTE PARTICIPANTS audio via desktop source:', desktopError.message);
        }
      }
    } catch (systemError) {
      console.warn('⚠ Could not capture REMOTE PARTICIPANTS system audio:', systemError.message);
      console.warn('   This means remote participants audio will not be recorded');
    }
    
    // Step 3: Mix audio streams to capture ALL participants (local + remote)
    if (hasMicrophone && hasSystemAudio) {
      // BEST CASE: We have both local and remote audio - mix them together
      // Create AudioContext to mix both streams
      audioContext = new AudioContext({ sampleRate: 48000 });
      const destination = audioContext.createMediaStreamDestination();
      
      // Add LOCAL USER audio (microphone) to mix
      const micSource = audioContext.createMediaStreamSource(microphoneStream);
      micSource.connect(destination);
      console.log('   ✓ Connected LOCAL USER audio to mixer');
      
      // Add REMOTE PARTICIPANTS audio (system audio) to mix
      const systemSource = audioContext.createMediaStreamSource(systemAudioStream);
      systemSource.connect(destination);
      console.log('   ✓ Connected REMOTE PARTICIPANTS audio to mixer');
      
      // Use the mixed stream for recording (contains ALL participants)
      audioStream = destination.stream;
      console.log('========================================');
      console.log('✅ SUCCESS: Recording ALL participants');
      console.log('   - LOCAL USER: ✓ (microphone)');
      console.log('   - REMOTE PARTICIPANTS: ✓ (system audio)');
      console.log('   - Mixed audio stream ready');
      console.log('========================================');
    } else if (hasMicrophone) {
      // Only local user audio available
      audioStream = microphoneStream;
      console.log('========================================');
      console.log('⚠️ PARTIAL: Recording LOCAL USER only');
      console.log('   - LOCAL USER: ✓ (microphone)');
      console.log('   - REMOTE PARTICIPANTS: ✗ (system audio not available)');
      console.log('   Note: Remote participants audio may not be recorded');
      console.log('========================================');
    } else if (hasSystemAudio) {
      // Only remote participants audio available
      audioStream = systemAudioStream;
      console.log('========================================');
      console.log('⚠️ PARTIAL: Recording REMOTE PARTICIPANTS only');
      console.log('   - LOCAL USER: ✗ (microphone not available)');
      console.log('   - REMOTE PARTICIPANTS: ✓ (system audio)');
      console.log('   Note: Local user audio may not be recorded');
      console.log('========================================');
    } else {
      // No audio available
      console.error('========================================');
      console.error('❌ ERROR: No audio sources available');
      console.error('   - LOCAL USER: ✗');
      console.error('   - REMOTE PARTICIPANTS: ✗');
      console.error('========================================');
      return { success: false, error: 'No audio sources available. Please check microphone and system audio permissions.' };
    }
    
    // Create MediaRecorder with the final audio stream (mixed or single source)
    // Use best available codec for quality recording of all participants
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') 
      ? 'audio/webm;codecs=opus' 
      : MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : 'audio/mp4';
    
    mediaRecorder = new MediaRecorder(audioStream, {
      mimeType: mimeType,
      audioBitsPerSecond: 192000, // Higher bitrate for better quality (all participants)
      // Record all tracks to ensure we capture everything
      videoBitsPerSecond: 0
    });
    
    console.log(`MediaRecorder configured with: ${mimeType} at ${mediaRecorder.audioBitsPerSecond} bps`);
    
    // Collect audio data
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        audioChunks.push(event.data);
      }
    };
    
    // Handle recording stop
    mediaRecorder.onstop = async () => {
      console.log('MediaRecorder stopped, saving audio to local storage...');
      if (sessionActive) {
        // Only save if session was active (not if it was stopped due to error)
        await saveAudioToLocalStorage();
      } else {
        console.log('Session not active, skipping audio save');
      }
    };
    
    // Handle errors
    mediaRecorder.onerror = (event) => {
      console.error('MediaRecorder error:', event.error);
    };
    
    // Start recording with timeslice to get data in chunks
    mediaRecorder.start(1000); // Get data every second
    
    const audioSourceInfo = [];
    if (hasMicrophone) audioSourceInfo.push('LOCAL USER (microphone)');
    if (hasSystemAudio) audioSourceInfo.push('REMOTE PARTICIPANTS (system audio)');
    
    console.log(`\n🎙️ Audio recording ACTIVE - Capturing: ${audioSourceInfo.join(' + ')}`);
    console.log(`   Recording format: ${mimeType}`);
    console.log(`   Bitrate: ${mediaRecorder.audioBitsPerSecond} bps`);
    console.log(`   All participants will be recorded in the saved file\n`);
    
    return { 
      success: true, 
      sources: audioSourceInfo,
      hasLocal: hasMicrophone,
      hasRemote: hasSystemAudio,
      hasAllParticipants: hasMicrophone && hasSystemAudio
    };
    
  } catch (error) {
    console.error('Error starting audio recording:', error);
    return { success: false, error: error.message };
  }
}

// Stop audio recording
async function stopAudioRecording() {
  try {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    }
    
    // Stop all audio tracks from the mixed stream
    if (audioStream) {
      audioStream.getTracks().forEach(track => track.stop());
      audioStream = null;
    }
    
    // Stop microphone stream
    if (microphoneStream) {
      microphoneStream.getTracks().forEach(track => track.stop());
      microphoneStream = null;
    }
    
    // Stop system audio stream
    if (systemAudioStream) {
      systemAudioStream.getTracks().forEach(track => track.stop());
      systemAudioStream = null;
    }
    
    // Close audio context if it was created for mixing
    if (audioContext && audioContext.state !== 'closed') {
      await audioContext.close();
      audioContext = null;
    }
    
    console.log('Audio recording stopped - all audio sources released');
    return { success: true };
    
  } catch (error) {
    console.error('Error stopping audio recording:', error);
    return { success: false, error: error.message };
  }
}

// Save audio recording to local storage
async function saveAudioToLocalStorage() {
  try {
    if (audioChunks.length === 0) {
      console.log('No audio chunks to save');
      return;
    }
    
    // Create blob from audio chunks
    const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
    
    // Generate filename with timestamp
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `meeting-recording-${timestamp}.webm`;
    
    // Convert blob to ArrayBuffer
    const arrayBuffer = await audioBlob.arrayBuffer();
    
    // Save to local storage via IPC
    const result = await window.recallSdk.saveAudioRecording(
      Array.from(new Uint8Array(arrayBuffer)),
      filename
    );
    
    if (result.success) {
      console.log('Audio recording saved:', result.filePath);
      
      // Show success notification
      if (statusText) {
        const duration = Math.round((Date.now() - recordingStartTime) / 1000);
        statusText.textContent = `Audio saved! (${formatDuration(duration)})`;
        statusText.className = 'ready';
      }
      
      // Open the recordings folder in file explorer
      try {
        const openResult = await window.recallSdk.openRecordingsFolder();
        if (openResult.success) {
          console.log('Opened recordings folder:', openResult.path);
        } else {
          console.warn('Failed to open recordings folder:', openResult.error);
        }
      } catch (openError) {
        console.error('Error opening recordings folder:', openError);
      }
    } else {
      console.error('Failed to save audio recording:', result.error);
    }
    
    // Clear chunks
    audioChunks = [];
    
  } catch (error) {
    console.error('Error saving audio to local storage:', error);
  }
}

// Format duration in mm:ss
function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// ============================================
// Tab Navigation
// ============================================
navTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    const targetPage = tab.dataset.page;
    
    // Update active tab
    navTabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    
    // Update active page
    pages.forEach(page => {
      page.classList.remove('active');
      if (page.id === `page-${targetPage}`) {
        page.classList.add('active');
      }
    });
  });
});

// ============================================
// Meet Coaching Functions (Page 2)
// ============================================

// Update coaching status text
function updateCoachingStatus(status, text) {
  if (!coachingStatusText) return;
  coachingStatusText.textContent = text;
}

// Show error message
function showCoachingError(errorMessage) {
  if (!coachingErrorBox || !coachingErrorContent) return;
  
  coachingErrorContent.textContent = errorMessage;
  coachingErrorBox.style.display = 'block';
}

// Hide error message
function hideCoachingError() {
  if (!coachingErrorBox) return;
  coachingErrorBox.style.display = 'none';
}

// Clear coaching insights
function clearCoachingInsights() {
  if (!insightsListEl || !emptyStateEl) return;
  
  // Remove all insight cards
  const insights = insightsListEl.querySelectorAll('.coaching-insight-card');
  insights.forEach(insight => insight.remove());
  
  // Show empty state
  emptyStateEl.style.display = 'flex';
  
  // Hide timing alert and error
  if (timingAlertBox) timingAlertBox.style.display = 'none';
  hideCoachingError();
  
  // Reset status
  updateCoachingStatus('waiting', 'Waiting for recording to start...');
  
  // Reset intent display
  if (detectedIntentEl) {
    detectedIntentEl.textContent = 'Waiting...';
    detectedIntentEl.classList.remove('detecting');
  }
  if (intentDescriptionEl) {
    intentDescriptionEl.textContent = 'Intent will be detected in real-time as you speak';
  }
}

// Format insight text with highlighting
function formatInsightText(text) {
  let formatted = String(text);
  
  // Handle new format with emoji numbers (1️⃣, 2️⃣, 3️⃣) - preserve them
  // Convert newlines to <br> for better display
  formatted = formatted.replace(/\n/g, '<br>');
  
  // Remove leading number if present (e.g., "1. " or "2. ") but keep emoji numbers
  formatted = formatted.replace(/^(?![0-9]️⃣)\d+\.\s*/, '');
  
  // Helper function to check if text is already inside a span
  function isAlreadyHighlighted(text, index) {
    const before = text.substring(0, index);
    const openSpans = (before.match(/<span[^>]*>/g) || []).length;
    const closeSpans = (before.match(/<\/span>/g) || []).length;
    return openSpans > closeSpans;
  }
  
  // Highlight questions in quotes with blue
  formatted = formatted.replace(/'([^']*\?[^']*)'/g, '<span class="question">\'$1\'</span>');
  formatted = formatted.replace(/"([^"]*\?[^"]*)"/g, '<span class="question">"$1"</span>');
  
  // Highlight key phrases and action words (in order of specificity - most specific first)
  // Use a function to avoid double-highlighting
  const highlightPatterns = [
    // Specific phrases
    { pattern: /\b(Based on [A-Z][a-z]+(?: [A-Z][a-z]+)*'s background)/g },
    { pattern: /\b(To show you remember previous conversations)/g },
    { pattern: /\b(To deepen the relationship)/g },
    { pattern: /\b(ask (?:her|him|them|Subaa|subaa) about)/gi },
    { pattern: /\b(you can ask)/gi },
    { pattern: /\b(you might explore)/gi },
    { pattern: /\b(You could ask)/gi },
    { pattern: /\b(You could inquire)/gi },
    
    // Action verbs
    { pattern: /\b(inquire about)/gi },
    { pattern: /\b(explore)/gi },
    { pattern: /\b(discuss)/gi },
    
    // Key topics and phrases
    { pattern: /\b(work on)/gi },
    { pattern: /\b(advanced tech projects)/gi },
    { pattern: /\b(cross-team collaborations)/gi },
    { pattern: /\b(favorite project)/gi },
    { pattern: /\b(team collaborations)/gi },
    { pattern: /\b(relocation to)/gi },
    { pattern: /\b(work-life balance)/gi },
    { pattern: /\b(career trajectory)/gi },
    { pattern: /\b(interests in)/gi },
    { pattern: /\b(learning and upskilling)/gi },
    { pattern: /\b(weekend hobbies)/gi },
    { pattern: /\b(most interesting thing)/gi },
    { pattern: /\b(most rewarding)/gi },
    { pattern: /\b(typically unwinds)/gi },
  ];
  
  // Apply all patterns
  highlightPatterns.forEach(({ pattern }) => {
    formatted = formatted.replace(pattern, (match) => {
      // Skip if already inside a span tag
      if (match.includes('<span')) {
        return match;
      }
      return `<span class="question">${match}</span>`;
    });
  });
  
  // Highlight names (two-word capitalized names) - special handling
  formatted = formatted.replace(/\b([A-Z][a-z]+ [A-Z][a-z]+)(?='s| |$)/g, (match) => {
    // Skip if already inside a span tag
    if (match.includes('<span')) {
      return match;
    }
    const commonPhrases = ['Based on', 'To show', 'To deepen', 'This will', 'This can', 'This demonstrates'];
    if (commonPhrases.some(phrase => match.includes(phrase))) {
      return match;
    }
    return `<span class="question">${match}</span>`;
  });
  
  // Highlight "You could ask," with blue (if not already highlighted)
  formatted = formatted.replace(/You could ask,/gi, '<span class="question">You could ask,</span>');
  
  // Highlight "SAY THIS:" with green
  formatted = formatted.replace(/SAY THIS:/gi, '<span class="action">SAY THIS:</span>');
  
  return formatted;
}

// Display coaching insights
function displayCoachingInsights(coaching) {
  if (!insightsListEl || !emptyStateEl) {
    console.error('Coaching display elements not found:', { insightsListEl, emptyStateEl });
    return;
  }
  
  console.log('Displaying coaching insights:', coaching);
  
  const insights = coaching.coaching_insights || [];
  const timingAlert = coaching.timing_alert || '';
  const error = coaching.error || null;
  const currentTopic = coaching.current_topic || '';
  
  // Check if this is an error response
  if (error || (currentTopic && currentTopic.toLowerCase() === 'error')) {
    console.log('Displaying coaching error:', error || currentTopic);
    showCoachingError(error || 'Error generating coaching. Please check your OpenAI API key.');
    updateCoachingStatus('error', 'Error generating coaching');
    
    // Still try to display insights if they exist (might be error messages)
    if (insights.length > 0) {
      emptyStateEl.style.display = 'none';
    } else {
      emptyStateEl.style.display = 'flex';
    }
  } else {
    // Hide error box if no error
    hideCoachingError();
    
    // Hide empty state if we have insights
    if (insights.length > 0) {
      emptyStateEl.style.display = 'none';
    } else {
      // Show empty state with helpful message if no insights
      console.log('No insights to display, showing empty state');
      emptyStateEl.style.display = 'flex';
    }
  }
  
  // Show timing alert if present
  if (timingAlertBox && timingAlertContent && timingAlert && timingAlert.trim()) {
    timingAlertContent.textContent = timingAlert;
    timingAlertBox.style.display = 'block';
  } else if (timingAlertBox) {
    timingAlertBox.style.display = 'none';
  }
  
  // Clear previous insights
  const existingInsights = insightsListEl.querySelectorAll('.coaching-insight-card');
  existingInsights.forEach(insight => insight.remove());
  
  // Add new insights - ensure we display exactly 3 insights
  if (insights.length === 0) {
    console.warn('⚠️ No insights to display - this should not happen!');
    // Show empty state
    emptyStateEl.style.display = 'flex';
    updateCoachingStatus('waiting', 'Waiting for coaching insights...');
    return;
  }
  
  console.log(`✅ Displaying ${insights.length} coaching insights`);
  
  // Ensure we have at least 3 insights (pad if needed)
  let displayInsights = [...insights];
  if (displayInsights.length < 3) {
    console.warn(`⚠️ Only ${displayInsights.length} insights, padding to 3`);
    while (displayInsights.length < 3) {
      displayInsights.push(
        `${displayInsights.length + 1}️⃣ Continue engaging\n"Keep the conversation flowing naturally."`
      );
    }
  }
  
  // Take only first 3 if more than 3
  if (displayInsights.length > 3) {
    console.warn(`⚠️ Received ${displayInsights.length} insights, showing first 3`);
    displayInsights = displayInsights.slice(0, 3);
  }
  
  // Display all insights
  displayInsights.forEach((insight, index) => {
    if (!insight || String(insight).trim() === '') {
      console.warn(`⚠️ Skipping empty insight at index ${index}, using fallback`);
      insight = `${index + 1}️⃣ Continue the conversation\n"Engage naturally with the client."`;
    }
    
    const insightCard = document.createElement('div');
    insightCard.className = 'coaching-insight-card new';
    
    const formattedText = formatInsightText(insight);
    
    // Check if insight already has emoji number (1️⃣, 2️⃣, 3️⃣)
    const hasEmojiNumber = /^[1-3]️⃣/.test(String(insight).trim());
    
    insightCard.innerHTML = hasEmojiNumber 
      ? `<span class="insight-content">${formattedText}</span>`
      : `<span class="insight-number">${index + 1}</span>
         <span class="insight-content">${formattedText}</span>`;
    
    insightsListEl.appendChild(insightCard);
    console.log(`✅ Added insight ${index + 1} to DOM`);
    
    // Remove animation class after animation completes
    setTimeout(() => {
      insightCard.classList.remove('new');
    }, 400);
  });
  
  // Verify all 3 insights are displayed
  const displayedCards = insightsListEl.querySelectorAll('.coaching-insight-card');
  console.log(`✅ Total insights displayed: ${displayedCards.length} (should be 3)`);
  
  if (displayedCards.length !== 3) {
    console.error(`❌ ERROR: Expected 3 insights but only ${displayedCards.length} are displayed!`);
  }
  
  // Update status
  const depth = coaching.conversation_depth || 'analyzing';
  updateCoachingStatus('ready', `Analyzing conversation depth... ${depth}`);
  
  // Hide empty state since we have insights
  emptyStateEl.style.display = 'none';
}

// ============================================
// Recording Functions (Page 1: Transcript)
// ============================================

// Update UI state
const updateUI = () => {
  if (!startBtn || !stopBtn || !statusText) return;
  
  startBtn.disabled = isRecording;
  stopBtn.disabled = !isRecording;
  
  if (isRecording) {
    statusText.textContent = 'Recording...';
    statusText.className = 'recording';
    // Update coaching status when recording starts
    updateCoachingStatus('listening', 'Listening to conversation...');
  } else {
    statusText.textContent = 'Ready';
    statusText.className = 'ready';
    // Update coaching status when recording stops
    updateCoachingStatus('waiting', 'Waiting for recording to start...');
  }
};

// Validate transcript area
if (!transcriptArea) {
  console.error('Error: Transcript area not found in DOM');
}

// Start recording button handler
if (startBtn) {
  startBtn.addEventListener('click', async () => {
    try {
      // ============================================
      // START ALL FUNCTIONALITIES
      // ============================================
      
      // 1. Start the Recall SDK recording (for transcription)
      const result = await window.recallSdk.toggleRecording(true);
      
      if (result.success) {
        // Set session as active
        sessionActive = true;
        isRecording = true;
        
        // 2. Enable transcript functionality
        transcriptEnabled = true;
        if (transcriptArea) {
          transcriptArea.value = ''; // Clear previous transcript
          transcriptArea.disabled = false; // Ensure it's enabled
        }
        console.log('✓ Transcript functionality enabled');
        
        // 3. Enable coaching functionality
        coachingEnabled = true;
        clearCoachingInsights();
        updateCoachingStatus('listening', 'Listening to conversation...');
        console.log('✓ Coaching functionality enabled');
        
        // 4. Enable tone alerts
        toneAlertsEnabled = true;
        console.log('✓ Tone alerts enabled');
        
        // 5. Start audio recording to capture ALL participants (local + remote)
        const audioResult = await startAudioRecording();
        if (audioResult.success) {
          if (audioResult.hasAllParticipants) {
            console.log('✅ PERFECT: Recording ALL participants (local + remote)');
          } else if (audioResult.hasLocal && audioResult.hasRemote) {
            console.log('✅ Recording both local and remote participants');
          } else if (audioResult.hasLocal) {
            console.log('⚠️ PARTIAL: Only recording LOCAL user (remote participants may not be captured)');
          } else if (audioResult.hasRemote) {
            console.log('⚠️ PARTIAL: Only recording REMOTE participants (local user may not be captured)');
          }
          console.log('   Audio sources:', audioResult.sources?.join(' + ') || 'audio');
        } else {
          console.warn('⚠ Audio recording could not start:', audioResult.error);
          console.warn('   Transcription will continue, but audio recording failed');
          // Continue with transcription even if audio fails
        }
        
        // 6. Update UI state
        updateUI();
        
        // 7. Log session start
        console.log('========================================');
        console.log('🎬 SESSION STARTED');
        console.log('========================================');
        console.log('✓ Transcription: ENABLED');
        console.log('✓ Coaching: ENABLED');
        console.log('✓ Tone Alerts: ENABLED');
        console.log('✓ Audio Recording: ' + (audioResult.success ? 'ENABLED' : 'FAILED'));
        console.log('========================================');
        
      } else {
        console.error('Recording failed:', result.error);
        alert('Error: ' + (result.error || 'Failed to start recording'));
        // Reset state on failure
        sessionActive = false;
        isRecording = false;
        transcriptEnabled = false;
        coachingEnabled = false;
        toneAlertsEnabled = false;
      }
    } catch (error) {
      console.error('Exception starting recording:', error);
      alert('Exception: ' + error.message);
      // Reset state on exception
      sessionActive = false;
      isRecording = false;
      transcriptEnabled = false;
      coachingEnabled = false;
      toneAlertsEnabled = false;
    }
  });
}

// Stop recording button handler
if (stopBtn) {
  stopBtn.addEventListener('click', async () => {
    // Show saving message immediately
    if (statusText) {
      statusText.textContent = 'Stopping recording & saving audio...';
      statusText.className = 'ready';
    }
    
    // ============================================
    // STOP ALL FUNCTIONALITIES
    // ============================================
    
    try {
      // 1. Stop the Recall SDK recording (for transcription)
      const result = await window.recallSdk.toggleRecording(false);
      
      if (result.success) {
        // 2. Disable transcript functionality
        transcriptEnabled = false;
        console.log('✓ Transcript functionality disabled');
        
        // 3. Disable coaching functionality
        coachingEnabled = false;
        updateCoachingStatus('waiting', 'Waiting for recording to start...');
        console.log('✓ Coaching functionality disabled');
        
        // 4. Disable tone alerts
        toneAlertsEnabled = false;
        // Hide any active tone alerts
        hideToneAlert();
        console.log('✓ Tone alerts disabled');
        
        // 5. Stop and save audio recording to local storage
        const audioResult = await stopAudioRecording();
        if (audioResult.success) {
          console.log('✓ Audio recording stopped');
          
          // Ensure audio is saved to local storage
          // The MediaRecorder.onstop handler will call saveAudioToLocalStorage automatically
          // But we'll also check and save manually as a safeguard
          setTimeout(async () => {
            if (audioChunks.length > 0) {
              console.log('Saving audio to local storage (safeguard)...');
              await saveAudioToLocalStorage();
            } else {
              console.log('No audio chunks to save');
            }
          }, 1000);
          
          // Status will be updated by saveAudioToLocalStorage
        } else {
          console.warn('⚠ Audio recording stop error:', audioResult.error);
          // Try to save any collected audio chunks even if stop failed
          if (audioChunks.length > 0) {
            console.log('Attempting to save audio despite stop error...');
            await saveAudioToLocalStorage();
          }
          if (statusText) {
            statusText.textContent = 'Meeting saved (audio save attempted)';
            statusText.className = 'ready';
          }
        }
        
        // 6. Update session state
        sessionActive = false;
        isRecording = false;
        
        // 7. Update UI state
        updateUI();
        
        // 8. Log session stop
        console.log('========================================');
        console.log('🛑 SESSION STOPPED');
        console.log('========================================');
        console.log('✓ Transcription: DISABLED');
        console.log('✓ Coaching: DISABLED');
        console.log('✓ Tone Alerts: DISABLED');
        console.log('✓ Audio Recording: STOPPED & SAVED');
        console.log('========================================');
        
      } else {
        alert('Error: ' + (result.error || 'Failed to stop recording'));
        // Still try to stop audio even if SDK stop fails
        await stopAudioRecording();
      }
    } catch (error) {
      console.error('Exception stopping recording:', error);
      alert('Exception: ' + error.message);
      // Ensure audio is stopped even on error
      await stopAudioRecording();
      // Reset all states
      sessionActive = false;
      isRecording = false;
      transcriptEnabled = false;
      coachingEnabled = false;
      toneAlertsEnabled = false;
      updateUI();
    }
  });
}

// Initialize UI
updateUI();

// ============================================
// Tone Alert Popup Functions
// ============================================

// Show tone alert popup - INSTANT display for negative word detection
function showToneAlert(alertData) {
  if (!toneAlertPopup || !toneAlertMessage || !toneAlertSeverity) {
    console.error('Tone alert elements not found');
    return;
  }

  const { issueType, severity, message, detectedWord } = alertData;

  // Update message - show detected word if available
  if (detectedWord) {
    toneAlertMessage.textContent = message || 'Please adjust your communication style.';
  } else {
    toneAlertMessage.textContent = message || 'Please adjust your communication style.';
  }

  // Update severity badge
  if (toneAlertSeverity) {
    toneAlertSeverity.textContent = severity || 'Medium';
    toneAlertSeverity.className = `tone-alert-severity ${(severity || 'medium').toLowerCase()}`;
  }

  // Show popup and backdrop IMMEDIATELY
  toneAlertBackdrop.classList.add('show');
  toneAlertPopup.classList.add('show');

  // Auto-close after 5 seconds (reduced for faster workflow)
  if (alertAutoCloseTimer) {
    clearTimeout(alertAutoCloseTimer);
  }
  alertAutoCloseTimer = setTimeout(() => {
    hideToneAlert();
  }, 5000);
}

// Hide tone alert popup
function hideToneAlert() {
  if (toneAlertPopup && toneAlertBackdrop) {
    toneAlertPopup.classList.remove('show');
    toneAlertBackdrop.classList.remove('show');
  }
  if (alertAutoCloseTimer) {
    clearTimeout(alertAutoCloseTimer);
    alertAutoCloseTimer = null;
  }
}

// Close button handler
if (toneAlertClose) {
  toneAlertClose.addEventListener('click', () => {
    hideToneAlert();
  });
}

// Backdrop click handler
if (toneAlertBackdrop) {
  toneAlertBackdrop.addEventListener('click', () => {
    hideToneAlert();
  });
}

// ============================================
// SDK Event Handlers
// ============================================

// Wait for recallSdk to be available
const initSDK = () => {
  if (typeof window.recallSdk === 'undefined') {
    setTimeout(initSDK, 100);
    return;
  }

  // Listen for meeting detection
  window.recallSdk.onMeetingDetected((detected) => {
    if (detected && statusText) {
      statusText.textContent = 'Meeting detected - Ready to record';
      statusText.className = 'ready';
      if (startBtn) startBtn.disabled = false;
    }
  });

  // Listen for transcript updates (Page 1) - INSTANT real-time updates
  window.recallSdk.onContentUpdate((sentence) => {
    // Process transcripts immediately - no session checks that could delay
    // The session check is handled at the SDK level, so we can process immediately here
    
    if (!transcriptArea) {
      console.error('Error: Transcript area not found');
      return;
    }
    
    const textToAdd = String(sentence || '');
    
    if (!textToAdd) {
      return;
    }
    
    // Update transcript INSTANTLY in real-time (no delays, no debouncing)
    // This ensures Page 1 gets immediate updates
    transcriptArea.value += textToAdd;
    
    // Visual feedback (non-blocking)
    requestAnimationFrame(() => {
      transcriptArea.style.backgroundColor = 'rgba(29, 209, 161, 0.1)';
      setTimeout(() => {
        transcriptArea.style.backgroundColor = 'rgba(0, 0, 0, 0.3)';
      }, 100);
    });
    
    // Auto-scroll to bottom (non-blocking)
    requestAnimationFrame(() => {
      transcriptArea.scrollTop = transcriptArea.scrollHeight;
    });
  });

  // Listen for coaching updates (Page 2) - Works independently and in real-time
  window.recallSdk.onCoachingUpdate((coaching) => {
    console.log('📥 Coaching update received in renderer:', {
      hasCoaching: !!coaching,
      insightsCount: coaching?.coaching_insights?.length || 0,
      currentTopic: coaching?.current_topic,
      hasError: !!coaching?.error,
      sessionActive,
      coachingEnabled
    });
    
    if (!coaching) {
      console.error('❌ Received null/undefined coaching object');
      return;
    }
    
    // ALWAYS display coaching if we have valid insights, regardless of session state
    // This ensures coaching is shown even if there are timing issues with state flags
    const hasInsights = coaching.coaching_insights && Array.isArray(coaching.coaching_insights) && coaching.coaching_insights.length > 0;
    const hasError = coaching.error || (coaching.current_topic && coaching.current_topic.toLowerCase() === 'error');
    
    if (hasInsights || hasError) {
      console.log('✅ Displaying coaching insights (hasInsights:', hasInsights, ', hasError:', hasError, ')');
      // Update coaching instantly in real-time (works regardless of which page is visible)
      displayCoachingInsights(coaching);
    } else {
      // Even if no insights, still try to display (might be a status update)
      console.log('⚠️ Coaching received but no insights or error - displaying anyway');
      displayCoachingInsights(coaching);
    }
  });

  // Listen for coaching status updates
  window.recallSdk.onCoachingStatus((status) => {
    console.log('Coaching status:', status);
    
    switch (status) {
      case 'generating':
        updateCoachingStatus('generating', 'Generating coaching insights...');
        break;
      case 'ready':
        // Status will be updated by displayCoachingInsights
        break;
      case 'error':
        updateCoachingStatus('error', 'Error generating coaching');
        break;
      default:
        if (isRecording) {
          updateCoachingStatus('listening', 'Listening to conversation...');
        } else {
          updateCoachingStatus('waiting', 'Waiting for recording to start...');
        }
    }
  });

  // Listen for meeting saved notification
  window.recallSdk.onMeetingSaved((result) => {
    console.log('Meeting saved:', result);
    if (result.success) {
      if (statusText) {
        statusText.textContent = `Meeting saved! (ID: ${result.id})`;
        statusText.className = 'ready';
        // Reset after 3 seconds
        setTimeout(() => {
          if (statusText) {
            statusText.textContent = 'Ready';
          }
        }, 3000);
      }
    } else {
      if (statusText) {
        statusText.textContent = `Save error: ${result.error || 'Unknown error'}`;
        statusText.className = 'ready';
      }
    }
  });

  // Listen for tone alerts (real-time negative tone detection)
  window.recallSdk.onToneAlert((alertData) => {
    // Only show tone alerts if session is active and tone alerts are enabled
    if (!sessionActive || !toneAlertsEnabled) {
      return;
    }
    
    console.log('Tone alert received:', alertData);
    showToneAlert(alertData);
  });

  // Listen for intent updates (real-time intent detection)
  window.recallSdk.onIntentUpdate((intentData) => {
    // Only update intent if session is active
    if (!sessionActive) {
      return;
    }
    
    console.log('Intent update received:', intentData);
    
    if (detectedIntentEl && intentData.intent) {
      detectedIntentEl.textContent = intentData.intent;
      detectedIntentEl.classList.add('detecting');
      
      // Remove detecting class after animation
      setTimeout(() => {
        detectedIntentEl.classList.remove('detecting');
      }, 1500);
    }
    
    if (intentDescriptionEl && intentData.description) {
      intentDescriptionEl.textContent = intentData.description;
    }
  });

  // Listen for latest utterance tone analysis (real-time tone coaching)
  window.recallSdk.onLatestUtteranceTone((toneData) => {
    // Only process if session is active
    if (!sessionActive) {
      return;
    }
    
    console.log('Latest utterance tone analysis received:', toneData);
    
    // Display tone analysis in console (can be extended to show in UI)
    if (toneData.tone && toneData.suggestion) {
      console.log(`📊 Tone: ${toneData.tone} | Suggestion: ${toneData.suggestion}`);
      // You can add UI display here if needed, e.g., show in a notification or sidebar
    }
  });
};

// Start initialization
initSDK();
