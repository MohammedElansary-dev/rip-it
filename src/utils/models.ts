import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

export type SttEngineType = 'cactus';

export interface LanguageOption {
  code: string;
  name: string;
}

export interface CustomModelEntry {
  id: string;
  name: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
}

export interface SttModel {
  id: string;
  engine: SttEngineType;
  name: string;
  shortName: string;
  size: string;
  description: string;
  metaTag: string;
  bundled: boolean;
  requiresLanguage: boolean;
  supportedLanguages: LanguageOption[];
  fileName?: string;
  filePath?: string;
}

export const WHISTLE_LANGUAGES: LanguageOption[] = [
  { code: 'auto', name: 'Auto-detect (7 languages)' },
  { code: 'en', name: 'English' },
  { code: 'de', name: 'German' },
  { code: 'fr', name: 'French' },
  { code: 'es', name: 'Spanish' },
  { code: 'it', name: 'Italian' },
  { code: 'nl', name: 'Dutch' },
  { code: 'pl', name: 'Polish' },
];

export const STT_MODELS: SttModel[] = [
  {
    id: 'whistle',
    engine: 'cactus',
    name: 'Whistle (Fast · Built-in)',
    shortName: 'Whistle (Fast)',
    size: '17 MB',
    description:
      'Ultra-fast 17 MB model built right into the app. Auto-detects English, German, French, Spanish, Italian, Dutch, and Polish with zero extra download.',
    metaTag: 'Built-in · 7 EU languages',
    bundled: true,
    requiresLanguage: false,
    supportedLanguages: WHISTLE_LANGUAGES,
  },
];

// ─── Display & lookup helpers ─────────────────────────────────────────────────

export function formatBytesMb(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Custom';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function customEntryToSttModel(entry: CustomModelEntry): SttModel {
  return {
    id: entry.id,
    engine: 'cactus',
    name: `${entry.name} (Custom)`,
    shortName: entry.name,
    size: formatBytesMb(entry.sizeBytes),
    description: `Imported Cactus model (${entry.fileName}). Choose English (en) in Language for Hinglish / fine-tuned English models unless the model card states otherwise.`,
    metaTag: 'Custom .cact',
    bundled: false,
    requiresLanguage: false,
    supportedLanguages: WHISTLE_LANGUAGES,
    fileName: entry.fileName,
    filePath: entry.filePath,
  };
}

export function getAllModels(customModels: CustomModelEntry[] = []): SttModel[] {
  return [...STT_MODELS, ...customModels.map(customEntryToSttModel)];
}

export function getModelById(id: string): SttModel | undefined {
  return STT_MODELS.find((m) => m.id === id);
}

export function findModelById(
  id: string,
  customModels: CustomModelEntry[] = []
): SttModel | undefined {
  return getAllModels(customModels).find((m) => m.id === id);
}

export async function isModelDownloaded(
  modelId: string,
  customModels: CustomModelEntry[] = []
): Promise<boolean> {
  const model = findModelById(modelId, customModels);
  if (!model) return false;
  if (model.bundled) return true;
  if (Platform.OS === 'web') return true;
  if (!model.filePath) return false;
  try {
    const uri = model.filePath.startsWith('file://') ? model.filePath : `file://${model.filePath}`;
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists;
  } catch {
    return false;
  }
}

export function modelShortName(id: string, customModels: CustomModelEntry[] = []): string {
  return findModelById(id, customModels)?.shortName ?? id;
}

export function modelDescription(id: string, customModels: CustomModelEntry[] = []): string {
  return findModelById(id, customModels)?.description ?? '';
}

export function modelMetaTag(id: string, customModels: CustomModelEntry[] = []): string {
  return findModelById(id, customModels)?.metaTag ?? '';
}

export function languageDisplayName(
  modelId: string,
  code: string,
  customModels: CustomModelEntry[] = []
): string {
  const model = findModelById(modelId, customModels);
  const found = model?.supportedLanguages.find((l) => l.code === code);
  if (found) return found.name;
  return code === 'auto' ? 'Auto-detect' : code.toUpperCase();
}
