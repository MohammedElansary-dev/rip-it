import { NativeModule, requireNativeModule } from 'expo';

export interface PickedLocalMedia {
  uri: string;
  name: string;
  size: number;
}

export interface ImportedCustomModel {
  id: string;
  name: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
}

declare class ExpoMediaTranscriberModule extends NativeModule {
  pickLocalMedia(): Promise<PickedLocalMedia | null>;
  startLocalTranscription(uri: string, displayName: string): void;
  startTranscription(url: string): void;
  stopTranscription(): void;
  updateTranscriptionProgress(progress: number): void;
  showFinishedNotification(resultText: string): void;
  updateYtDlp(): Promise<string>;
  autoUpdateYtDlpIfDue(): Promise<string>;
  sendTextToApp(packageName: string, text: string): Promise<string>;
  cactusInitBundled(): Promise<boolean>;
  cactusInitFromFile(filePath: string): Promise<boolean>;
  importCustomCactModel(): Promise<ImportedCustomModel | null>;
  deleteCustomModelFile(filePath: string): Promise<boolean>;
  cactusTranscribeWav(wavPath: string, language?: string | null): Promise<string>;
  cactusTranscribeWavDetailed(wavPath: string, language?: string | null): Promise<string>;
  cactusRelease(): Promise<void>;
  splitWavToChunks(wavPath: string, chunkSeconds: number): Promise<string[]>;
}

export default requireNativeModule<ExpoMediaTranscriberModule>('ExpoMediaTranscriber');
