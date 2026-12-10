import { Platform } from 'react-native';

// ---------------------------------------------------------------------------
// On native (Android), this re-exports the real native module directly.
// On web, all functions are no-ops or return mocked data so the UI can be
// developed and iterated in a browser without a device.
// ---------------------------------------------------------------------------

import ExpoMediaTranscriber from '../../modules/expo-media-transcriber/src/ExpoMediaTranscriberModule';

// ------------------------------------------------------------------
// Mock event emitter for web — simulates the native module lifecycle
// ------------------------------------------------------------------

type EventCallback = (data?: any) => void;

class WebMockEmitter {
  private listeners: Record<string, EventCallback[]> = {};

  addListener(event: string, callback: EventCallback) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(callback);
    return {
      remove: () => {
        this.listeners[event] = this.listeners[event].filter((cb) => cb !== callback);
      },
    };
  }

  emit(event: string, data?: any) {
    (this.listeners[event] || []).forEach((cb) => cb(data));
  }
}

const webEmitter = new WebMockEmitter();

// ------------------------------------------------------------------
// Mock transcription pipeline — simulates the full flow with delays
// ------------------------------------------------------------------

let mockCancelToken = false;

async function mockStartTranscription(url: string): Promise<void> {
  mockCancelToken = false;

  // Simulate download progress
  for (let i = 0; i <= 100; i += 20) {
    if (mockCancelToken) {
      webEmitter.emit('onCancelled');
      return;
    }
    webEmitter.emit('onDownloadProgress', { progress: i, eta: `${Math.round((100 - i) / 20)}s` });
    await new Promise((r) => setTimeout(r, 300));
  }

  if (mockCancelToken) {
    webEmitter.emit('onCancelled');
    return;
  }

  // On web there is no local STT runtime — return a mock subtitle result so the
  // hook takes the fast "subtitleText" branch and never tries to init an engine.
  webEmitter.emit('onDownloadComplete', {
    audioFilePath: null,
    subtitleText:
      '[Web mock] This is a simulated transcript. Paste any URL and press Transcribe to see the full UI flow. On a real Android device, Whistle runs locally and produces the actual transcript.',
  });
}

function mockStopTranscription() {
  mockCancelToken = true;
}

// ------------------------------------------------------------------
// Exported service — the single import point for all screens/hooks
// ------------------------------------------------------------------

export const transcriberService =
  Platform.OS === 'web'
    ? {
        startTranscription: mockStartTranscription,
        stopTranscription: mockStopTranscription,
        updateTranscriptionProgress: (_progress: number) => {},
        showFinishedNotification: (_text: string) => {},
        updateYtDlp: async (): Promise<string> => 'DONE',
        autoUpdateYtDlpIfDue: async (): Promise<string> => 'NOT_DUE',
        cactusInitBundled: async (): Promise<boolean> => true,
        cactusTranscribeWav: async (_wavPath: string, _language?: string | null): Promise<string> => '',
        cactusRelease: async (): Promise<void> => {},
        splitWavToChunks: async (wavPath: string, _chunkSeconds: number): Promise<string[]> => [wavPath],
        addListener: webEmitter.addListener.bind(webEmitter),
      }
    : {
        startTranscription: (url: string) => ExpoMediaTranscriber.startTranscription(url),
        stopTranscription: () => ExpoMediaTranscriber.stopTranscription(),
        updateTranscriptionProgress: (progress: number) =>
          ExpoMediaTranscriber.updateTranscriptionProgress(progress),
        showFinishedNotification: (text: string) =>
          ExpoMediaTranscriber.showFinishedNotification(text),
        updateYtDlp: () => ExpoMediaTranscriber.updateYtDlp(),
        autoUpdateYtDlpIfDue: () => ExpoMediaTranscriber.autoUpdateYtDlpIfDue(),
        cactusInitBundled: () => ExpoMediaTranscriber.cactusInitBundled(),
        cactusTranscribeWav: (wavPath: string, language?: string | null) =>
          ExpoMediaTranscriber.cactusTranscribeWav(wavPath, language ?? null),
        cactusRelease: () => ExpoMediaTranscriber.cactusRelease(),
        splitWavToChunks: (wavPath: string, chunkSeconds: number) =>
          ExpoMediaTranscriber.splitWavToChunks(wavPath, chunkSeconds),
        addListener: (event: string, callback: EventCallback) =>
          (ExpoMediaTranscriber as any).addListener(event, callback),
      };
