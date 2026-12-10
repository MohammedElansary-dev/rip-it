import * as FileSystem from 'expo-file-system/legacy';
import { getModelById } from './models';

export interface AppSettings {
  prefix: string;
  suffix: string;
  lastUsedModel: string;
  whistleLanguage: string;
  quickSendApp: { packageName: string; label: string } | null;
}

const SETTINGS_FILE = `${FileSystem.documentDirectory}settings.json`;

const DEFAULT_SETTINGS: AppSettings = {
  prefix: '',
  suffix: '',
  lastUsedModel: 'whistle',
  whistleLanguage: 'auto',
  quickSendApp: null,
};

export async function getSettings(): Promise<AppSettings> {
  try {
    const fileInfo = await FileSystem.getInfoAsync(SETTINGS_FILE);
    if (!fileInfo.exists) {
      return DEFAULT_SETTINGS;
    }
    const content = await FileSystem.readAsStringAsync(SETTINGS_FILE);
    const merged: AppSettings = { ...DEFAULT_SETTINGS, ...JSON.parse(content) };
    // Migrate legacy model IDs cleanly to Whistle
    if (!getModelById(merged.lastUsedModel)) {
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
