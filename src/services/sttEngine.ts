import { transcriberService } from '@/services/transcriber';
import { writeLog } from '@/utils/logger';
import { findModelById, SttEngineType } from '@/utils/models';
import { getSettings } from '@/utils/settings';
import { parseCactusJson, TranscriptWord } from '@/utils/subtitles';
import { Platform } from 'react-native';

let activeModelId: string | null = null;
let activeModelEngine: SttEngineType | null = null;
let activeLanguage: string | null = null;
let cactusInitialized = false;

/**
 * Resets the currently loaded local STT engine.
 */
export async function releaseEngine(): Promise<void> {
  if (Platform.OS === 'web') {
    activeModelId = null;
    activeModelEngine = null;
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
  activeModelEngine = null;
  activeLanguage = null;
}

/**
 * Initializes (or reuses) the local Cactus runtime for built-in or custom `.cact` [modelId].
 */
export async function initEngine(modelId: string, language: string): Promise<void> {
  if (Platform.OS === 'web') {
    activeModelId = modelId;
    activeModelEngine = 'cactus';
    activeLanguage = language;
    return;
  }

  const settings = await getSettings();
  const model = findModelById(modelId, settings.customModels);
  if (!model) {
    throw new Error(`Unknown model "${modelId}".`);
  }

  const normalizedLang = language || 'auto';

  if (model.engine === 'cactus') {
    if (!cactusInitialized || activeModelId !== modelId) {
      if (model.bundled) {
        await writeLog(`Initializing bundled Cactus Whistle engine (${modelId})...`, 'INFO');
        await transcriberService.cactusInitBundled();
      } else if (model.filePath) {
        await writeLog(`Initializing custom Cactus model "${model.shortName}"...`, 'INFO');
        await transcriberService.cactusInitFromFile(model.filePath);
      } else {
        throw new Error(`Custom model "${model.shortName}" is missing a file path.`);
      }
      cactusInitialized = true;
    }
    activeModelId = modelId;
    activeModelEngine = model.engine;
    activeLanguage = normalizedLang;
    return;
  }

  throw new Error(`Unsupported engine "${model.engine}"`);
}

function resolveChunkCall(wavPath: string) {
  if (!activeModelId || !activeModelEngine) {
    throw new Error('STT engine is not initialized.');
  }
  return {
    engine: activeModelEngine,
    cleanPath: wavPath.replace(/^file:\/\//, ''),
    lang: activeLanguage && activeLanguage !== 'auto' ? activeLanguage : null,
  };
}

/**
 * Transcribes a single <=25s 16 kHz mono PCM WAV chunk using the active Cactus model.
 */
export async function transcribeChunk(wavPath: string): Promise<string> {
  if (Platform.OS === 'web') return '';
  const { engine, cleanPath, lang } = resolveChunkCall(wavPath);

  if (engine === 'cactus') {
    const text = await transcriberService.cactusTranscribeWav(cleanPath, lang);
    return text.trim();
  }

  throw new Error(`Unsupported engine "${engine}"`);
}

/**
 * Transcribes a single <=25s 16 kHz mono PCM WAV chunk and returns both text and word timestamps.
 */
export async function transcribeChunkDetailed(
  wavPath: string
): Promise<{ text: string; words: TranscriptWord[] }> {
  if (Platform.OS === 'web') return { text: '', words: [] };
  const { engine, cleanPath, lang } = resolveChunkCall(wavPath);

  if (engine === 'cactus') {
    const rawJson = await transcriberService.cactusTranscribeWavDetailed(cleanPath, lang);
    const parsed = parseCactusJson(rawJson);
    if (parsed.text || parsed.words.length > 0) {
      return parsed;
    }
    const fallbackText = await transcribeChunk(wavPath);
    return { text: fallbackText, words: [] };
  }

  throw new Error(`Unsupported engine "${engine}"`);
}
