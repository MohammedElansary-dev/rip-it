import { transcriberService } from '@/services/transcriber';
import { writeLog } from '@/utils/logger';
import { getModelById } from '@/utils/models';
import { Platform } from 'react-native';

let activeModelId: string | null = null;
let activeLanguage: string | null = null;
let cactusInitialized = false;

/**
 * Resets the currently loaded local STT engine.
 */
export async function releaseEngine(): Promise<void> {
  if (Platform.OS === 'web') {
    activeModelId = null;
    activeLanguage = null;
    return;
  }

  if (cactusInitialized) {
    try {
      await transcriberService.cactusRelease();
    } catch (e: any) {
      await writeLog(`Error resetting Cactus engine: ${e.message}`, 'WARN');
    }
    cactusInitialized = false;
  }

  activeModelId = null;
  activeLanguage = null;
}

/**
 * Initializes (or reuses) the local Cactus Whistle runtime for [modelId] and [language].
 */
export async function initEngine(modelId: string, language: string): Promise<void> {
  if (Platform.OS === 'web') {
    activeModelId = modelId;
    activeLanguage = language;
    return;
  }

  const model = getModelById(modelId);
  if (!model) {
    throw new Error(`Unknown model "${modelId}".`);
  }

  const normalizedLang = language || 'auto';

  if (model.engine === 'cactus') {
    if (!cactusInitialized || activeModelId !== modelId) {
      await writeLog(`Initializing Cactus Whistle engine (${modelId})...`, 'INFO');
      await transcriberService.cactusInitBundled();
      cactusInitialized = true;
    }
    activeModelId = modelId;
    activeLanguage = normalizedLang;
    return;
  }

  throw new Error(`Unsupported engine "${model.engine}"`);
}

/**
 * Transcribes a single <=25s 16 kHz mono PCM WAV chunk using Cactus Whistle.
 */
export async function transcribeChunk(wavPath: string): Promise<string> {
  if (Platform.OS === 'web') return '';
  if (!activeModelId) {
    throw new Error('STT engine is not initialized.');
  }

  const model = getModelById(activeModelId);
  if (!model) {
    throw new Error(`Unknown active model "${activeModelId}".`);
  }

  const cleanPath = wavPath.replace(/^file:\/\//, '');

  if (model.engine === 'cactus') {
    const text = await transcriberService.cactusTranscribeWav(
      cleanPath,
      activeLanguage && activeLanguage !== 'auto' ? activeLanguage : null
    );
    return text.trim();
  }

  throw new Error(`Unsupported engine "${model.engine}"`);
}
