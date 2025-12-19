const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('recallSdk', {
  // Recording controls
  toggleRecording: (isRecording) => 
    ipcRenderer.invoke('toggleRecording', isRecording),
  
  // Meeting detection
  onMeetingDetected: (callback) => {
    ipcRenderer.on('meeting-detected', (_event, value) => callback(value));
  },
  
  // Transcript updates (for Page 1 - Transcript)
  onContentUpdate: (callback) => {
    ipcRenderer.on('content-update', (_event, content) => {
      callback(content);
    });
  },
  
  // Coaching updates (for Page 2 - Meet Coaching)
  onCoachingUpdate: (callback) => {
    ipcRenderer.on('coaching-update', (_event, coaching) => {
      callback(coaching);
    });
  },
  
  // Coaching status updates (generating, ready, error)
  onCoachingStatus: (callback) => {
    ipcRenderer.on('coaching-status', (_event, status) => {
      callback(status);
    });
  },
  
  // Manual coaching request
  requestCoaching: () => 
    ipcRenderer.invoke('requestCoaching'),
  
  // Clear coaching state
  clearCoaching: () => 
    ipcRenderer.invoke('clearCoaching'),
  
  // Meeting saved notification
  onMeetingSaved: (callback) => {
    ipcRenderer.on('meeting-saved', (_event, result) => callback(result));
  },
  
  // Tone alert notifications (for negative tone detection)
  onToneAlert: (callback) => {
    ipcRenderer.on('tone-alert', (_event, alertData) => callback(alertData));
  },
  
  // Intent detection updates (for Page 2 - Live Meet Coaching)
  onIntentUpdate: (callback) => {
    ipcRenderer.on('intent-update', (_event, intentData) => callback(intentData));
  },
  
  // Latest utterance tone analysis updates (real-time tone coaching)
  onLatestUtteranceTone: (callback) => {
    ipcRenderer.on('latest-utterance-tone', (_event, toneData) => callback(toneData));
  },

  // ============================================
  // Audio Recording APIs
  // ============================================
  
  // Get available desktop sources for audio capture
  getDesktopSources: () => 
    ipcRenderer.invoke('get-desktop-sources'),
  
  // Save audio recording to local storage
  saveAudioRecording: (buffer, filename) => 
    ipcRenderer.invoke('save-audio-recording', { buffer, filename }),
  
  // Get list of saved recordings
  getSavedRecordings: () => 
    ipcRenderer.invoke('get-saved-recordings'),
  
  // Delete a recording
  deleteRecording: (filename) => 
    ipcRenderer.invoke('delete-recording', filename),
  
  // Open recordings folder in file explorer
  openRecordingsFolder: () => 
    ipcRenderer.invoke('open-recordings-folder'),
  
  // Audio recording saved notification
  onAudioRecordingSaved: (callback) => {
    ipcRenderer.on('audio-recording-saved', (_event, result) => callback(result));
  }
});
