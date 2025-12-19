import { app, BrowserWindow, ipcMain, desktopCapturer, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'url';
import { setupRecallSdk } from './sdk.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow;

// Directory to store recordings
const RECORDINGS_DIR = path.join(__dirname, 'recordings');

// Ensure recordings directory exists
if (!fs.existsSync(RECORDINGS_DIR)) {
  fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
}

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true
    }
  });

  mainWindow.loadFile('index.html');
  
  // Setup Recall SDK
  setupRecallSdk({ mainWindow, ipcMain });
  
  // Setup audio recording IPC handlers
  setupAudioRecordingHandlers();
  
  // Open DevTools only in development
  if (process.env.NODE_ENV === 'development') {
    mainWindow.webContents.openDevTools();
  }
};

// Setup IPC handlers for audio recording
function setupAudioRecordingHandlers() {
  // Get desktop sources for audio capture
  ipcMain.handle('get-desktop-sources', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['window', 'screen'],
        thumbnailSize: { width: 0, height: 0 }
      });
      return sources.map(source => ({
        id: source.id,
        name: source.name,
        displayId: source.display_id
      }));
    } catch (error) {
      console.error('Error getting desktop sources:', error);
      return [];
    }
  });

  // Save audio recording to local storage
  ipcMain.handle('save-audio-recording', async (_event, { buffer, filename }) => {
    try {
      const filePath = path.join(RECORDINGS_DIR, filename);
      const uint8Array = new Uint8Array(buffer);
      fs.writeFileSync(filePath, uint8Array);
      console.log('Audio recording saved to:', filePath);
      return { success: true, filePath };
    } catch (error) {
      console.error('Error saving audio recording:', error);
      return { success: false, error: error.message };
    }
  });

  // Get list of saved recordings
  ipcMain.handle('get-saved-recordings', async () => {
    try {
      const files = fs.readdirSync(RECORDINGS_DIR);
      const recordings = files
        .filter(file => file.endsWith('.webm') || file.endsWith('.mp3') || file.endsWith('.wav'))
        .map(file => {
          const filePath = path.join(RECORDINGS_DIR, file);
          const stats = fs.statSync(filePath);
          return {
            name: file,
            path: filePath,
            size: stats.size,
            createdAt: stats.birthtime
          };
        })
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return { success: true, recordings };
    } catch (error) {
      console.error('Error getting saved recordings:', error);
      return { success: false, error: error.message };
    }
  });

  // Delete a recording
  ipcMain.handle('delete-recording', async (_event, filename) => {
    try {
      const filePath = path.join(RECORDINGS_DIR, filename);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        return { success: true };
      }
      return { success: false, error: 'File not found' };
    } catch (error) {
      console.error('Error deleting recording:', error);
      return { success: false, error: error.message };
    }
  });

  // Open recordings folder in file explorer
  ipcMain.handle('open-recordings-folder', async () => {
    try {
      // Ensure the directory exists
      if (!fs.existsSync(RECORDINGS_DIR)) {
        fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
      }
      
      // Open the folder in the default file manager
      await shell.openPath(RECORDINGS_DIR);
      console.log('Opened recordings folder:', RECORDINGS_DIR);
      return { success: true, path: RECORDINGS_DIR };
    } catch (error) {
      console.error('Error opening recordings folder:', error);
      return { success: false, error: error.message };
    }
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
