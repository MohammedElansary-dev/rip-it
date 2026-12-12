import { clearHistory } from '@/db/db';
import { transcriberService } from '@/services/transcriber';
import { clearLogs, readLogs, writeLog } from '@/utils/logger';
import {
  CustomModelEntry,
  getAllModels,
  modelDescription,
  modelMetaTag,
  modelShortName,
} from '@/utils/models';
import { AppSettings, getSettings, saveSettings } from '@/utils/settings';
import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ExpoMediaTranscriber from '../../modules/expo-media-transcriber/src/ExpoMediaTranscriberModule';

// ─── Preset Prompts ──────────────────────────────────────────────────────────
interface PresetPrompt {
  id: string;
  title: string;
  summary: string;
  text: string;
}

const PRESET_PROMPTS: PresetPrompt[] = [
  {
    id: 'summarize',
    title: 'Summarize',
    summary: 'Get the key points in plain language.',
    text: 'Summarize the main points concisely, this text was extracted using STT ai so if there is a misspelling try to figure it out. If the content is short, one or two sentences is enough:',
  },
  {
    id: 'key_takeaways',
    title: 'Key Takeaways',
    summary: 'What is most useful or worth remembering.',
    text: 'What are the most useful or memorable points from this (this text was extracted using STT ai so if there is a misspelling try to figure it out)? Be direct and skip anything obvious:',
  },
  {
    id: 'explain_simple',
    title: 'Explain Simply',
    summary: 'Break it down in plain language.',
    text: 'Explain what is being said in plain, simple language (this text was extracted using STT ai so if there is a misspelling try to figure it out). Assume the reader knows nothing about the topic:',
  },
  {
    id: 'translate_en',
    title: 'Translate to English',
    summary: 'Translate into English.',
    text: 'Translate this into English (this text was extracted using STT ai so if there is a misspelling try to figure it out):',
  },
  {
    id: 'spot_claims',
    title: 'Spot the Claims',
    summary: 'List factual claims made — so you can verify them yourself.',
    text: 'List the specific factual claims made in this(this text was extracted using STT ai so if there is a misspelling try to figure it out). Do not verify them — just extract them clearly so the user can research each one:',
  },
  {
    id: 'is_legit',
    title: 'Is This Legit?',
    summary: 'Flag bias, missing context, or weak logic.',
    text: 'Is there anything misleading, one-sided, or lacking important context in this(this text was extracted using STT ai so if there is a misspelling try to figure it out)? Point out specific issues. If nothing stands out, say so:',
  },
  {
    id: 'questions',
    title: 'Questions to Dig Deeper',
    summary: 'Generate follow-up questions to explore the topic further.',
    text: 'Generate a few questions someone should ask to better understand or verify what was said here (this text was extracted using STT ai so if there is a misspelling try to figure it out):',
  },
  {
    id: 'action_items',
    title: 'Action Items',
    summary: 'Pull out any steps or tasks mentioned.',
    text: 'List any specific steps, tasks, or actions mentioned (this text was extracted using STT ai so if there is a misspelling try to figure it out). If there are none, say so:',
  },
];

// ─── Acid Lime Utility Design Tokens ────────────────────────────────────────
const C = {
  background: '#0A0A0A',
  surface: '#111111',
  surfaceContainer: '#1A1A1A',
  surfaceContainerHigh: '#2A2A2A',
  outline: '#2A2A2A',
  primary: '#FFFFFF',
  secondary: '#C6C6C7',
  muted: '#646464',
  accentLime: '#CDFF00',
  accentLimeOnBg: '#0A0A0A',
  error: '#FF4D4D',
  errorDim: '#FF4D4D22',
  onSurface: '#E5E2E1',
};

export default function SettingsScreen() {
  const [settings, setSettings] = useState<AppSettings>({
    prefix: '',
    suffix: '',
    lastUsedModel: 'whistle',
    whistleLanguage: 'auto',
    quickSendApp: null,
    customModels: [],
  });
  const [updatingScrapers, setUpdatingScrapers] = useState<boolean>(false);
  const [importingModel, setImportingModel] = useState<boolean>(false);
  const [scraperStatus, setScraperStatus] = useState<string>('');
  const [infoModalVisible, setInfoModalVisible] = useState<boolean>(false);
  const [logsModalVisible, setLogsModalVisible] = useState<boolean>(false);
  const [logsText, setLogsText] = useState<string>('');
  const [promptsModalVisible, setPromptsModalVisible] = useState<boolean>(false);
  const [viewingPrompt, setViewingPrompt] = useState<PresetPrompt | null>(null);

  useEffect(() => {
    loadAppSettings();
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAppSettings();
    }, [])
  );

  const loadAppSettings = async () => {
    const s = await getSettings();
    setSettings(s);
  };

  const handleSaveSetting = async (key: keyof AppSettings, value: any) => {
    const updated = { ...settings, [key]: value };
    setSettings(updated);
    await saveSettings(updated);
  };

  const handleSelectModel = async (modelId: string) => {
    await handleSaveSetting('lastUsedModel', modelId);
  };

  const handleImportCustomModel = async () => {
    if (importingModel) return;
    try {
      setImportingModel(true);
      await writeLog('User opened custom .cact model picker...', 'INFO');
      const imported = await transcriberService.importCustomCactModel();
      if (!imported) return;

      const latest = await getSettings();
      const updated: AppSettings = {
        ...latest,
        customModels: [...latest.customModels, imported],
        lastUsedModel: imported.id,
      };
      setSettings(updated);
      await saveSettings(updated);
      await writeLog(`Imported and selected custom model: ${imported.name} (${imported.fileName})`, 'INFO');
      Alert.alert(
        'Model Imported',
        `"${imported.name}" is now selected.\n\nTip: If this model is fine-tuned under a specific language tag (like English for Hinglish), pick that language on the Transcribe tab.`
      );
    } catch (error: any) {
      await writeLog(`Custom model import failed: ${error?.message}`, 'ERROR');
      Alert.alert('Import Failed', error?.message || 'Could not load the selected .cact file.');
    } finally {
      setImportingModel(false);
    }
  };

  const handleDeleteCustomModel = (entry: CustomModelEntry) => {
    Alert.alert(
      'Remove Custom Model',
      `Delete "${entry.name}" (${entry.fileName}) from app storage?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await transcriberService.deleteCustomModelFile(entry.filePath);
              const latest = await getSettings();
              const remaining = latest.customModels.filter((m) => m.id !== entry.id);
              const nextModel = latest.lastUsedModel === entry.id ? 'whistle' : latest.lastUsedModel;
              const updated: AppSettings = {
                ...latest,
                customModels: remaining,
                lastUsedModel: nextModel,
              };
              setSettings(updated);
              await saveSettings(updated);
              await writeLog(`Removed custom model: ${entry.name}`, 'INFO');
            } catch (error: any) {
              Alert.alert('Delete Failed', error?.message || 'Failed to delete custom model.');
            }
          },
        },
      ]
    );
  };

  const handleClearHistory = () => {
    Alert.alert('Clear History', 'Delete all transcription history? This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear All', style: 'destructive',
        onPress: async () => {
          await writeLog('User cleared transcription history', 'INFO');
          await clearHistory();
          Alert.alert('Cleared', 'All stored transcriptions have been deleted.');
        },
      },
    ]);
  };

  const handleUpdateScrapers = async () => {
    try {
      await writeLog('User requested media engine update...', 'INFO');
      setUpdatingScrapers(true);
      setScraperStatus('Checking...');
      const result = await ExpoMediaTranscriber.updateYtDlp();
      setScraperStatus(result || 'Updated');
      await writeLog(`Media engine update complete: ${result || 'Updated'}`, 'INFO');
      Alert.alert('Update Complete', 'Media engine updated successfully.');
    } catch (error: any) {
      await writeLog(`Media engine update failed: ${error.message}`, 'ERROR');
      Alert.alert('Update Failed', error.message || 'Failed to update media engine.');
      setScraperStatus('Failed');
    } finally {
      setUpdatingScrapers(false);
    }
  };

  const handleOpenLogs = async () => {
    const logs = await readLogs();
    setLogsText(logs);
    setLogsModalVisible(true);
  };

  const handleRefreshLogs = async () => {
    const logs = await readLogs();
    setLogsText(logs);
  };

  const handleClearLogs = () => {
    Alert.alert('Clear Logs', 'Are you sure you want to clear system logs?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: async () => { await clearLogs(); await handleRefreshLogs(); } },
    ]);
  };

  const handleCopyLogs = async () => {
    await Clipboard.setStringAsync(logsText);
    Alert.alert('Copied', 'System logs copied to clipboard.');
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <View style={styles.topBarLeft}>
          <Image source={require('../../assets/images/android-icon-app.png')} style={styles.logoImg} />
          <Text style={styles.appName}>Rip IT</Text>
        </View>
        <Pressable onPress={() => setInfoModalVisible(true)} hitSlop={12} style={styles.topBarInfoBtn}>
          <Text style={styles.topBarInfoText}>!</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Page Title */}
        <View style={styles.pageTitleSection}>
          <Text style={styles.pageTitle}>System Settings</Text>
          <Text style={styles.pageSubtitle}>Manage neural engines and output parameters.</Text>
        </View>

        {/* ── Neural Engine (AI Model) ───────────────────────────────── */}
        <View style={styles.sectionHeader}>
          <MaterialIcons name="model-training" size={16} color={C.accentLime} />
          <Text style={styles.sectionLabel}>AI MODEL</Text>
        </View>

        {/* Check for updates row */}
        <Pressable onPress={handleUpdateScrapers} disabled={updatingScrapers} style={styles.updateRow}>
          <View style={styles.updateRowLeft}>
            <Text style={styles.updateRowTitle}>Check for updates</Text>
            {scraperStatus ? <Text style={styles.updateRowSub}>{scraperStatus}</Text> : null}
          </View>
          {updatingScrapers
            ? <ActivityIndicator size="small" color={C.accentLime} />
            : <MaterialIcons name="sync" size={20} color={C.accentLime} />
          }
        </Pressable>

        {/* Model Cards */}
        <View style={styles.modelGrid}>
          {getAllModels(settings.customModels).map(model => {
            const isSelected = settings.lastUsedModel === model.id;
            const customEntry = model.bundled
              ? undefined
              : settings.customModels.find(c => c.id === model.id);

            return (
              <Pressable
                key={model.id}
                onPress={() => handleSelectModel(model.id)}
                style={[
                  styles.modelCard,
                  styles.modelCardInstalled,
                  isSelected && styles.modelCardHighlighted,
                ]}
              >
                <View style={styles.modelCardHeader}>
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <Text style={[styles.modelCardName, isSelected && styles.modelCardNameHighlighted]}>
                      {modelShortName(model.id, settings.customModels)}{' '}
                      <Text style={styles.modelCardMeta}>
                        ({model.size} · {modelMetaTag(model.id, settings.customModels)})
                      </Text>
                    </Text>
                    <Text style={styles.modelCardDesc}>
                      {modelDescription(model.id, settings.customModels)}
                    </Text>
                  </View>
                  <MaterialIcons
                    name={isSelected ? 'check-circle' : 'radio-button-unchecked'}
                    size={20}
                    color={isSelected ? C.accentLime : C.muted}
                  />
                </View>

                <View style={styles.modelCardFooter}>
                  <View style={styles.installedBadge}>
                    <Text style={styles.installedBadgeText}>
                      {model.bundled ? 'BUILT-IN' : 'CUSTOM'}
                    </Text>
                  </View>
                  {customEntry && (
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        handleDeleteCustomModel(customEntry);
                      }}
                      style={styles.deleteModelBtn}
                    >
                      <Text style={styles.deleteModelBtnText}>DELETE</Text>
                    </Pressable>
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>

        {/* Import Custom .cact Model */}
        <Pressable
          onPress={handleImportCustomModel}
          disabled={importingModel}
          style={styles.promptsBtn}
        >
          <View style={styles.promptsBtnLeft}>
            <MaterialIcons name="upload-file" size={16} color={C.accentLime} />
            <View style={{ flex: 1 }}>
              <Text style={styles.promptsBtnTitle}>
                {importingModel ? 'Validating & Importing Model…' : 'Import Custom .cact Model'}
              </Text>
              <Text style={styles.promptsBtnSub}>
                Load a fine-tuned Cactus .cact file from storage
              </Text>
            </View>
          </View>
          {importingModel
            ? <ActivityIndicator size="small" color={C.accentLime} />
            : <MaterialIcons name="chevron-right" size={18} color={C.muted} />
          }
        </Pressable>

        {/* ── Output Formatting ──────────────────────────────────────── */}
        <View style={styles.sectionHeader}>
          <MaterialIcons name="format-align-left" size={16} color={C.accentLime} />
          <Text style={styles.sectionLabel}>OUTPUT FORMATTING</Text>
        </View>

        <View style={styles.formCard}>
          <View style={styles.formRow}>
            <Text style={styles.fieldLabel}>PREFIX TEXT</Text>
            <TextInput
              style={styles.textInput}
              value={settings.prefix}
              onChangeText={val => handleSaveSetting('prefix', val)}
              placeholder="  e.g. Explain this and don't overcomplicate it"
              placeholderTextColor={C.muted}
            />
          </View>
          <View style={styles.formDivider} />
          <View style={styles.formRow}>
            <Text style={styles.fieldLabel}>SUFFIX TEXT</Text>
            <TextInput
              style={styles.textInput}
              value={settings.suffix}
              onChangeText={val => handleSaveSetting('suffix', val)}
              placeholder="  e.g. is this information real"
              placeholderTextColor={C.muted}
            />
          </View>
        </View>

        {/* Custom Prompts shortcut */}
        <Pressable onPress={() => setPromptsModalVisible(true)} style={styles.promptsBtn}>
          <View style={styles.promptsBtnLeft}>
            <MaterialIcons name="auto-awesome" size={15} color={C.accentLime} />
            <View>
              <Text style={styles.promptsBtnTitle}>Custom Prompts</Text>
              <Text style={styles.promptsBtnSub}>Pick a ready-made prefix from a list</Text>
            </View>
          </View>
          <MaterialIcons name="chevron-right" size={20} color={C.secondary} />
        </Pressable>

        {/* ── Storage & Maintenance ─────────────────────────────────── */}
        <View style={styles.sectionHeader}>
          <MaterialIcons name="storage" size={16} color={C.accentLime} />
          <Text style={styles.sectionLabel}>STORAGE & MAINTENANCE</Text>
        </View>

        {/* System Logs */}
        <Pressable onPress={handleOpenLogs} style={styles.maintenanceRow}>
          <View style={styles.maintenanceInfo}>
            <Text style={styles.maintenanceTitle}>System Logs</Text>
            <Text style={styles.maintenanceSub}>View processing logs for download and transcription.</Text>
          </View>
          <View style={styles.maintenanceActionBtn}>
            <Text style={styles.maintenanceActionText}>VIEW</Text>
          </View>
        </Pressable>

        {/* Clear History */}
        <Pressable onPress={handleClearHistory} style={styles.dangerBtn}>
          <MaterialIcons name="warning" size={16} color={C.error} />
          <Text style={styles.dangerBtnText}>Clear Transcription History</Text>
        </Pressable>

      </ScrollView>

      {/* Prompts Modal */}
      <Modal
        visible={promptsModalVisible}
        transparent={false}
        animationType="slide"
        onRequestClose={() => setPromptsModalVisible(false)}
      >
        <SafeAreaView style={styles.logsContainer}>
          <View style={styles.logsHeader}>
            <Text style={styles.logsTitle}>Custom Prompts</Text>
            <Pressable onPress={() => setPromptsModalVisible(false)} hitSlop={12}>
              <MaterialIcons name="close" size={22} color={C.primary} />
            </Pressable>
          </View>

          {/* Explanation */}
          <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 }}>
            <Text style={{ fontSize: 12, color: C.secondary, lineHeight: 17 }}>
              Select a prompt to use as your prefix — it gets prepended to every transcript so your AI app knows what to do with it. Tap <Text style={{ color: C.accentLime }}>Add</Text> to apply, <Text style={{ color: C.secondary }}>View</Text> to read the full text.
            </Text>
          </View>

          <ScrollView style={styles.logsScroll} contentContainerStyle={{ padding: 12, gap: 8 }}>
            {PRESET_PROMPTS.map(prompt => {
              const isActive = settings.prefix === prompt.text;
              return (
                <View key={prompt.id} style={[styles.promptCard, isActive && styles.promptCardActive]}>
                  <View style={styles.promptCardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.promptCardTitle, isActive && { color: C.accentLime }]}>
                        {prompt.title}
                      </Text>
                      <Text style={styles.promptCardSummary}>{prompt.summary}</Text>
                    </View>
                  </View>
                  <View style={styles.promptCardActions}>
                    <Pressable
                      onPress={() => setViewingPrompt(prompt)}
                      style={styles.promptViewBtn}
                    >
                      <Text style={styles.promptViewBtnText}>VIEW</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        if (isActive) {
                          handleSaveSetting('prefix', '');
                        } else {
                          handleSaveSetting('prefix', prompt.text);
                        }
                      }}
                      style={[styles.promptAddBtn, isActive && styles.promptAddBtnActive]}
                    >
                      <Text style={[styles.promptAddBtnText, isActive && { color: C.error }]}>
                        {isActive ? 'REMOVE' : 'ADD'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <Pressable onPress={() => setPromptsModalVisible(false)} style={styles.logsCloseBtn}>
            <Text style={styles.logsCloseBtnText}>Done</Text>
          </Pressable>
        </SafeAreaView>
      </Modal>

      {/* View Prompt Detail Modal */}
      <Modal
        visible={viewingPrompt !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setViewingPrompt(null)}
      >
        <Pressable style={styles.promptDetailOverlay} onPress={() => setViewingPrompt(null)}>
          <View style={styles.promptDetailBox}>
            <View style={styles.promptDetailHeader}>
              <Text style={styles.promptDetailTitle}>{viewingPrompt?.title}</Text>
              <Pressable onPress={() => setViewingPrompt(null)} hitSlop={12}>
                <MaterialIcons name="close" size={18} color={C.secondary} />
              </Pressable>
            </View>
            <Text style={styles.promptDetailLabel}>FULL PROMPT TEXT</Text>
            <ScrollView style={{ maxHeight: 280 }}>
              <Text style={styles.promptDetailText} selectable>{viewingPrompt?.text}</Text>
            </ScrollView>
            <Pressable
              onPress={() => {
                if (viewingPrompt) {
                  handleSaveSetting('prefix', settings.prefix === viewingPrompt.text ? '' : viewingPrompt.text);
                  setViewingPrompt(null);
                }
              }}
              style={[styles.logsCloseBtn, { marginHorizontal: 0, marginBottom: 0, marginTop: 12 }]}
            >
              <Text style={styles.logsCloseBtnText}>
                {viewingPrompt && settings.prefix === viewingPrompt.text ? 'Remove Prompt' : 'Use This Prompt'}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Logs Modal */}
      <Modal
        visible={logsModalVisible}
        transparent={false}
        animationType="slide"
        onRequestClose={() => setLogsModalVisible(false)}
      >
        <SafeAreaView style={styles.logsContainer}>
          <View style={styles.logsHeader}>
            <Text style={styles.logsTitle}>System Logs</Text>
            <View style={styles.logsActions}>
              <Pressable onPress={handleRefreshLogs} hitSlop={8} style={styles.logsActionBtn}>
                <MaterialIcons name="refresh" size={22} color={C.accentLime} />
              </Pressable>
              <Pressable onPress={handleCopyLogs} hitSlop={8} style={styles.logsActionBtn}>
                <MaterialIcons name="content-copy" size={22} color={C.accentLime} />
              </Pressable>
              <Pressable onPress={handleClearLogs} hitSlop={8} style={styles.logsActionBtn}>
                <MaterialIcons name="delete-outline" size={22} color={C.error} />
              </Pressable>
            </View>
          </View>
          <ScrollView style={styles.logsScroll} contentContainerStyle={{ padding: 12 }}>
            <Text style={styles.logsText} selectable>{logsText || '(no logs)'}</Text>
          </ScrollView>
          <Pressable onPress={() => setLogsModalVisible(false)} style={styles.logsCloseBtn}>
            <Text style={styles.logsCloseBtnText}>Close Log Viewer</Text>
          </Pressable>
        </SafeAreaView>
      </Modal>

      {/* Info Modal */}
      <Modal
        visible={infoModalVisible}
        transparent={false}
        animationType="slide"
        onRequestClose={() => setInfoModalVisible(false)}
      >
        <SafeAreaView style={styles.logsContainer}>
          <View style={styles.logsHeader}>
            <Text style={styles.logsTitle}>About</Text>
          </View>
          <ScrollView style={styles.logsScroll} contentContainerStyle={{ padding: 20, gap: 24 }}>

            {/* App identity */}
            <View style={styles.infoSection}>
              <Text style={styles.infoAppName}>Rip IT</Text>
              <Text style={styles.infoVersion}>Version 2.2.0 · Open Source (GPLv3)</Text>
              <Text style={styles.infoTagline}>Offline speech-to-text. No cloud, no ads, no tracking.</Text>
            </View>

            {/* How it works */}
            <View style={styles.infoSection}>
              <Text style={styles.infoSectionLabel}>HOW IT WORKS</Text>
              <Text style={styles.infoBody}>
                Paste or share any audio or video link. Rip IT extracts the audio and runs Whistle speech recognition entirely on your phone to produce a transcript. Nothing ever leaves your device.
              </Text>
            </View>

            {/* Content & storage */}
            <View style={styles.infoSection}>
              <Text style={styles.infoSectionLabel}>YOUR CONTENT</Text>
              <Text style={styles.infoBody}>
                Rip IT does not save, store, or retain any media content you submit. Audio is extracted temporarily on your device into a private cache folder solely to run speech recognition, then deleted immediately once transcription finishes — or on any error or cancellation. The media file is never accessible outside the app and is never written to your gallery or shared storage.
              </Text>
            </View>

            {/* Privacy */}
            <View style={styles.infoSection}>
              <Text style={styles.infoSectionLabel}>PRIVACY</Text>
              <Text style={styles.infoBody}>
                All processing happens on-device. There are no accounts, no analytics, no telemetry, and no network activity during transcription. No data is sent to any server — ever. The only thing stored on your phone is the transcript text you choose to keep in your local history, which you can delete at any time from the History screen or Settings.
              </Text>
            </View>

            {/* Permissions */}
            <View style={styles.infoSection}>
              <Text style={styles.infoSectionLabel}>PERMISSIONS</Text>
              <Text style={styles.infoBody}>
                {'· Internet — required only to fetch audio from the URL you provide.\n· Notifications — used to alert you when a transcription finishes in the background.\n· Foreground Service — keeps transcription running when the app is in the background so you can use other apps while it processes.'}
              </Text>
            </View>

            {/* Models */}
            <View style={styles.infoSection}>
              <Text style={styles.infoSectionLabel}>AI MODEL</Text>
              <Text style={styles.infoBody}>
                Whistle (17 MB) by Cactus Compute is built into the app for instant offline transcription across 7 languages (English, German, French, Spanish, Italian, Dutch, and Polish) with automatic language detection.
              </Text>
            </View>

            {/* Attribution */}
            <View style={styles.infoSection}>
              <Text style={styles.infoSectionLabel}>BUILT WITH</Text>
              <View style={styles.infoAttributionList}>
                <Text style={styles.infoAttributionItem}>· Whistle & Cactus Runtime — Cactus Compute (Apache 2.0)</Text>
                <Text style={styles.infoAttributionItem}>· youtubedl-android / yt-dlp / FFmpeg / aria2c — audio extraction (GPLv3)</Text>
                <Text style={styles.infoAttributionItem}>· Expo / React Native (MIT)</Text>
              </View>
            </View>

            {/* Source code */}
            <View style={styles.infoSection}>
              <Text style={styles.infoSectionLabel}>OPEN SOURCE (GPLv3)</Text>
              <Text style={styles.infoBody}>Source code, releases, and issue tracker:</Text>
              <Pressable onPress={() => Linking.openURL('https://github.com/MohammedElansary-dev/rip-it').catch(() => {})}>
                <Text selectable style={[styles.infoBody, { color: C.accentLime }]}>
                  https://github.com/MohammedElansary-dev/rip-it
                </Text>
              </Pressable>
            </View>

          </ScrollView>
          <Pressable onPress={() => setInfoModalVisible(false)} style={styles.logsCloseBtn}>
            <Text style={styles.logsCloseBtnText}>Close</Text>
          </Pressable>
        </SafeAreaView>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.background },

  topBar: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.outline,
  },
  topBarLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  appName: { fontSize: 18, fontWeight: '700', color: C.primary, letterSpacing: -0.3 },
  logoImg: { width: 24, height: 24, resizeMode: 'contain' },
  topBarInfoBtn: {
    width: 28, height: 28, borderRadius: 14,
    borderWidth: 1, borderColor: C.outline,
    alignItems: 'center', justifyContent: 'center',
  },
  topBarInfoText: { fontSize: 14, fontWeight: '700', color: C.secondary },

  scrollContent: { padding: 16, paddingBottom: 40, gap: 12 },

  pageTitleSection: { marginBottom: 4 },
  pageTitle: { fontSize: 28, fontWeight: '700', color: C.primary, letterSpacing: -0.5 },
  pageSubtitle: { fontSize: 13, color: C.secondary, marginTop: 4 },

  // Section headers
  sectionHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginTop: 8, marginBottom: 4,
  },
  sectionLabel: {
    fontSize: 10, fontWeight: '700', color: C.secondary, letterSpacing: 1.5,
  },

  // Update / scraper row
  updateRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  updateRowLeft: { gap: 2 },
  updateRowTitle: { fontSize: 13, fontWeight: '600', color: C.primary },
  updateRowSub: { fontSize: 10, color: C.accentLime },

  // Model Grid
  modelGrid: { gap: 8 },
  modelCard: {
    backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline,
    padding: 12, gap: 8,
  },
  modelCardInstalled: { borderColor: '#CDFF0033' },
  modelCardHighlighted: { borderColor: '#CDFF0055', borderWidth: 1.5 },
  modelCardHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  modelCardName: { fontSize: 14, fontWeight: '600', color: C.primary },
  modelCardNameHighlighted: { fontWeight: '800', color: C.accentLime },
  modelCardMeta: { fontSize: 10, color: C.secondary },
  modelCardDesc: { fontSize: 11, color: C.muted, marginTop: 4, lineHeight: 15 },
  modelCardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  installedBadge: {
    borderWidth: 1, borderColor: '#CDFF0033',
    paddingHorizontal: 6, paddingVertical: 2,
  },
  installedBadgeText: { fontSize: 8, fontWeight: '700', color: C.accentLime, letterSpacing: 1 },
  deleteModelBtn: {
    borderWidth: 1, borderColor: C.error,
    paddingHorizontal: 8, paddingVertical: 2,
  },
  deleteModelBtnText: { fontSize: 8, fontWeight: '700', color: C.error, letterSpacing: 1 },

  // Custom Prompts button
  promptsBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  promptsBtnLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  promptsBtnTitle: { fontSize: 13, fontWeight: '600', color: C.primary },
  promptsBtnSub: { fontSize: 10, color: C.secondary, marginTop: 1 },

  // Prompt cards inside the prompts modal
  promptCard: {
    backgroundColor: C.surfaceContainerHigh, borderWidth: 1, borderColor: C.outline,
    padding: 12, gap: 10,
  },
  promptCardActive: { borderColor: '#CDFF0077' },
  promptCardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  promptCardCheck: { marginTop: 1 },
  promptCardCheckEmpty: {
    width: 16, height: 16, borderRadius: 8,
    borderWidth: 1, borderColor: C.outline,
  },
  promptCardTitle: { fontSize: 13, fontWeight: '700', color: C.primary },
  promptCardSummary: { fontSize: 11, color: C.secondary, marginTop: 2, lineHeight: 16 },
  promptCardActions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
  promptViewBtn: {
    borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 14, paddingVertical: 6,
    alignItems: 'center', justifyContent: 'center',
  },
  promptViewBtnText: { fontSize: 11, fontWeight: '700', color: C.secondary, letterSpacing: 0.5 },
  promptAddBtn: {
    borderWidth: 1, borderColor: C.accentLime,
    paddingHorizontal: 14, paddingVertical: 6,
    alignItems: 'center', justifyContent: 'center',
  },
  promptAddBtnActive: { borderColor: C.error },
  promptAddBtnText: { fontSize: 11, fontWeight: '700', color: C.accentLime, letterSpacing: 0.5 },

  // Prompt detail overlay modal
  promptDetailOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center', alignItems: 'center', padding: 20,
  },
  promptDetailBox: {
    width: '100%', backgroundColor: C.surfaceContainer,
    borderWidth: 1, borderColor: C.outline, padding: 16,
  },
  promptDetailHeader: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: 12,
  },
  promptDetailTitle: { fontSize: 15, fontWeight: '700', color: C.primary },
  promptDetailLabel: {
    fontSize: 9, fontWeight: '700', color: C.secondary,
    letterSpacing: 1.2, marginBottom: 6,
  },
  promptDetailText: { fontSize: 13, color: C.onSurface, lineHeight: 20 },

  // Output Formatting
  formCard: {
    backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline,
    padding: 14, gap: 12,
  },
  formRow: { gap: 4 },
  formDivider: { height: 1, backgroundColor: C.outline },
  fieldLabel: {
    fontSize: 9, fontWeight: '700', color: C.secondary,
    letterSpacing: 1.2, textTransform: 'uppercase',
  },
  textInput: {
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 10, paddingVertical: 8,
    fontSize: 13, color: C.onSurface,
  },

  // Maintenance
  maintenanceRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  maintenanceInfo: { flex: 1, marginRight: 12, gap: 2 },
  maintenanceTitle: { fontSize: 13, fontWeight: '600', color: C.primary },
  maintenanceSub: { fontSize: 11, color: C.secondary },
  maintenanceActionBtn: {
    borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 12, paddingVertical: 6,
  },
  maintenanceActionText: { fontSize: 10, fontWeight: '700', color: C.secondary, letterSpacing: 0.8 },

  // Danger
  dangerBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: C.error,
    paddingVertical: 14, gap: 8, marginTop: 4,
  },
  dangerBtnText: { fontSize: 13, fontWeight: '700', color: C.error },

  // Logs Modal
  logsContainer: { flex: 1, backgroundColor: C.background },
  logsHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: C.outline,
    backgroundColor: C.surface,
  },
  logsTitle: { fontSize: 18, fontWeight: '700', color: C.primary },
  logsActions: { flexDirection: 'row', gap: 8 },
  logsActionBtn: { padding: 4 },
  logsScroll: {
    flex: 1,
    backgroundColor: C.surfaceContainer,
    margin: 12,
    borderWidth: 1,
    borderColor: C.outline,
  },
  logsText: {
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: 11, color: C.secondary, lineHeight: 16,
  },
  logsCloseBtn: {
    backgroundColor: C.accentLime,
    marginHorizontal: 16, marginBottom: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  logsCloseBtnText: { fontSize: 14, fontWeight: '700', color: C.accentLimeOnBg },

  // Info modal
  infoSection: { gap: 8 },
  infoAppName: { fontSize: 26, fontWeight: '700', color: C.primary, letterSpacing: -0.5 },
  infoVersion: { fontSize: 11, fontWeight: '600', color: C.accentLime, letterSpacing: 1 },
  infoTagline: { fontSize: 13, color: C.secondary, lineHeight: 18, marginTop: 2 },
  infoSectionLabel: {
    fontSize: 9, fontWeight: '700', color: C.secondary,
    letterSpacing: 1.5, textTransform: 'uppercase',
  },
  infoBody: { fontSize: 13, color: C.onSurface, lineHeight: 20 },
  infoAttributionList: { gap: 5 },
  infoAttributionItem: { fontSize: 13, color: C.secondary, lineHeight: 20 },
});
