import { registerWebModule, NativeModule } from 'expo';

// Web stub — all methods are no-ops. The real implementation is handled by
// src/services/transcriber.ts which provides a full mock for web dev mode.
class ExpoMediaTranscriberModule extends NativeModule<{}> {
  async pickLocalMedia(): Promise<{ uri: string; name: string; size: number } | null> {
    return null;
  }
  startLocalTranscription(_uri: string, _displayName: string): void {}
  startTranscription(_url: string): void {}
  stopTranscription(): void {}
  updateTranscriptionProgress(_progress: number): void {}
  showFinishedNotification(_resultText: string): void {}
  async updateYtDlp(): Promise<string> {
    return 'DONE';
  }
  async autoUpdateYtDlpIfDue(): Promise<string> {
    return 'NOT_DUE';
  }
  async sendTextToApp(_packageName: string, _text: string): Promise<string> {
    return 'not_installed';
  }
  async cactusInitBundled(): Promise<boolean> {
    return true;
  }
  async cactusInitFromFile(_filePath: string): Promise<boolean> {
    return true;
  }
  async importCustomCactModel(): Promise<null> {
    return null;
  }
  async deleteCustomModelFile(_filePath: string): Promise<boolean> {
    return true;
  }
  async cactusTranscribeWav(_wavPath: string, _language?: string | null): Promise<string> {
    return '';
  }
  async cactusTranscribeWavDetailed(_wavPath: string, _language?: string | null): Promise<string> {
    return '{"text":"","words":[]}';
  }
  async cactusRelease(): Promise<void> {}
  async splitWavToChunks(wavPath: string, _chunkSeconds: number): Promise<string[]> {
    return [wavPath];
  }
}

export default registerWebModule(ExpoMediaTranscriberModule, 'ExpoMediaTranscriberModule');
