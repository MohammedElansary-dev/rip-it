import * as FileSystem from 'expo-file-system/legacy';
import { CustomModelEntry, findModelById } from './models';

export type { CustomModelEntry };

export interface AppSettings {
  prefix: string;
  suffix: string;
  lastUsedModel: string;
  whistleLanguage: string;
  quickSendApp: { packageName: string; label: string } | null;
  customModels: CustomModelEntry[];
}

const SETTINGS_FILE = `${FileSystem.documentDirectory}settings.json`;

const DEFAULT_SETTINGS: AppSettings = {
  prefix: '',
  suffix: '',
  lastUsedModel: 'whistle',
  whistleLanguage: 'auto',
  quickSendApp: null,
  customModels: [],
};

export async function getSettings(): Promise<AppSettings> {
  try {
    const fileInfo = await FileSystem.getInfoAsync(SETTINGS_FILE);
    if (!fileInfo.exists) {
      return DEFAULT_SETTINGS;
    }
    const content = await FileSystem.readAsStringAsync(SETTINGS_FILE);
    const parsed = JSON.parse(content);
    const customModels: CustomModelEntry[] = Array.isArray(parsed?.customModels)
      ? parsed.customModels.filter(
          (m: any) =>
            m &&
            typeof m.id === 'string' &&
            typeof m.name === 'string' &&
            typeof m.filePath === 'string'
        )
      : [];
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      customModels,
    };
    if (!findModelById(merged.lastUsedModel, merged.customModels)) {
      merged.lastUsedModel = DEFAULT_SETTINGS.lastUsedModel;
    }
    return merged;
  } catch (error) {
    console.error('Error reading settings:', error);
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  try {
    await FileSystem.writeAsStringAsync(SETTINGS_FILE, JSON.stringify(settings));
  } catch (error) {
    console.error('Error saving settings:', error);
  }
}
