export type SttEngineType = 'cactus';

export interface LanguageOption {
  code: string;
  name: string;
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

export function getModelById(id: string): SttModel | undefined {
  return STT_MODELS.find((m) => m.id === id);
}

export async function isModelDownloaded(modelId: string): Promise<boolean> {
  return Boolean(getModelById(modelId)?.bundled);
}

export function modelShortName(id: string): string {
  return getModelById(id)?.shortName ?? id;
}

export function modelDescription(id: string): string {
  return getModelById(id)?.description ?? '';
}

export function modelMetaTag(id: string): string {
  return getModelById(id)?.metaTag ?? '';
}

export function languageDisplayName(modelId: string, code: string): string {
  const model = getModelById(modelId);
  const found = model?.supportedLanguages.find((l) => l.code === code);
  if (found) return found.name;
  return code === 'auto' ? 'Auto-detect' : code.toUpperCase();
}
