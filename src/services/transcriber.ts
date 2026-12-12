import { Platform } from 'react-native';

// ---------------------------------------------------------------------------
// On native (Android), this re-exports the real native module directly.
// On web, all functions are no-ops or return mocked data so the UI can be
// developed and iterated in a browser without a device.
// ---------------------------------------------------------------------------

import ExpoMediaTranscriber, {
  ImportedCustomModel,
  PickedLocalMedia,
} from '../../modules/expo-media-transcriber/src/ExpoMediaTranscriberModule';
export type { ImportedCustomModel, PickedLocalMedia };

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
  // Also attach sample word timestamps so PLAIN / SRT / TIMED modes can be previewed on web.
  webEmitter.emit('onDownloadComplete', {
    audioFilePath: null,
    subtitleText:
      '[Web mock] This is a simulated transcript. Paste any URL and press Transcribe to see the full UI flow. On a real Android device, Whistle runs locally and produces the actual transcript.',
    mockWords: [
      { word: '[Web', start: 0.1, end: 0.45 },
      { word: 'mock]', start: 0.46, end: 0.85 },
      { word: 'This', start: 0.9, end: 1.15 },
      { word: 'is', start: 1.16, end: 1.32 },
      { word: 'a', start: 1.33, end: 1.45 },
      { word: 'simulated', start: 1.46, end: 2.1 },
      { word: 'transcript.', start: 2.12, end: 2.95 },
      { word: 'On', start: 3.8, end: 4.0 },
      { word: 'a', start: 4.02, end: 4.12 },
      { word: 'real', start: 4.15, end: 4.48 },
      { word: 'Android', start: 4.5, end: 5.05 },
      { word: 'device,', start: 5.06, end: 5.5 },
      { word: 'Whistle', start: 5.55, end: 6.0 },
      { word: 'runs', start: 6.02, end: 6.35 },
      { word: 'locally.', start: 6.38, end: 7.05 },
    ],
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
        pickLocalMedia: async (): Promise<PickedLocalMedia | null> => ({
          uri: 'mock://sample_video.mp4',
          name: 'sample_video.mp4',
          size: 4_200_000,
        }),
        startLocalTranscription: (_uri: string, displayName: string) =>
          mockStartTranscription(`local://${displayName}`),
        startTranscription: mockStartTranscription,
        stopTranscription: mockStopTranscription,
        updateTranscriptionProgress: (_progress: number) => {},
        showFinishedNotification: (_text: string) => {},
        updateYtDlp: async (): Promise<string> => 'DONE',
        autoUpdateYtDlpIfDue: async (): Promise<string> => 'NOT_DUE',
        cactusInitBundled: async (): Promise<boolean> => true,
        cactusInitFromFile: async (_filePath: string): Promise<boolean> => true,
        importCustomCactModel: async (): Promise<ImportedCustomModel | null> => ({
          id: `custom_${Date.now()}`,
          name: 'whistle-hinglish',
          fileName: 'whistle-hinglish.cact',
          filePath: 'mock://whistle-hinglish.cact',
          sizeBytes: 30_720_000,
        }),
        deleteCustomModelFile: async (_filePath: string): Promise<boolean> => true,
        cactusTranscribeWav: async (_wavPath: string, _language?: string | null): Promise<string> => '',
        cactusTranscribeWavDetailed: async (_wavPath: string, _language?: string | null): Promise<string> =>
          '{"text":"","words":[]}',
        cactusRelease: async (): Promise<void> => {},
        splitWavToChunks: async (wavPath: string, _chunkSeconds: number): Promise<string[]> => [wavPath],
        addListener: webEmitter.addListener.bind(webEmitter),
      }
    : {
        pickLocalMedia: () => ExpoMediaTranscriber.pickLocalMedia(),
        startLocalTranscription: (uri: string, displayName: string) =>
          ExpoMediaTranscriber.startLocalTranscription(uri, displayName),
        startTranscription: (url: string) => ExpoMediaTranscriber.startTranscription(url),
        stopTranscription: () => ExpoMediaTranscriber.stopTranscription(),
        updateTranscriptionProgress: (progress: number) =>
          ExpoMediaTranscriber.updateTranscriptionProgress(progress),
        showFinishedNotification: (text: string) =>
          ExpoMediaTranscriber.showFinishedNotification(text),
        updateYtDlp: () => ExpoMediaTranscriber.updateYtDlp(),
        autoUpdateYtDlpIfDue: () => ExpoMediaTranscriber.autoUpdateYtDlpIfDue(),
        cactusInitBundled: () => ExpoMediaTranscriber.cactusInitBundled(),
        cactusInitFromFile: (filePath: string) => ExpoMediaTranscriber.cactusInitFromFile(filePath),
        importCustomCactModel: () => ExpoMediaTranscriber.importCustomCactModel(),
        deleteCustomModelFile: (filePath: string) =>
          ExpoMediaTranscriber.deleteCustomModelFile(filePath),
        cactusTranscribeWav: (wavPath: string, language?: string | null) =>
          ExpoMediaTranscriber.cactusTranscribeWav(wavPath, language ?? null),
        cactusTranscribeWavDetailed: (wavPath: string, language?: string | null) =>
          ExpoMediaTranscriber.cactusTranscribeWavDetailed(wavPath, language ?? null),
        cactusRelease: () => ExpoMediaTranscriber.cactusRelease(),
        splitWavToChunks: (wavPath: string, chunkSeconds: number) =>
          ExpoMediaTranscriber.splitWavToChunks(wavPath, chunkSeconds),
        addListener: (event: string, callback: EventCallback) =>
          (ExpoMediaTranscriber as any).addListener(event, callback),
      };
