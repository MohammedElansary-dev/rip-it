import { FormatSwitcher } from '@/components/FormatSwitcher';
import { useTranscriber } from '@/hooks/useTranscriber';
import { PickedLocalMedia, transcriberService } from '@/services/transcriber';
import { writeLog } from '@/utils/logger';
import {
  CustomModelEntry,
  findModelById,
  getAllModels,
  languageDisplayName,
  modelShortName,
} from '@/utils/models';
import { getSettings, saveSettings } from '@/utils/settings';
import { ExportFormat, formatAsSrt, formatAsTimed, formatSourceDisplay, saveExportFile } from '@/utils/subtitles';
import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from 'expo-router';
import { useShareIntentContext } from 'expo-share-intent';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
    Alert,
    Image,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    Share,
    StyleSheet,
    Text,
    TextInput,
    View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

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
  onSurface: '#E5E2E1',
};

export default function TranscribeScreen() {
  const [sourceMode, setSourceMode] = useState<'url' | 'local'>('url');
  const [url, setUrl] = useState('');
  const [pickedFile, setPickedFile] = useState<PickedLocalMedia | null>(null);
  const [selectedModelId, setSelectedModelId] = useState('whistle');
  const [customModels, setCustomModels] = useState<CustomModelEntry[]>([]);
  const [modelSelectorVisible, setModelSelectorVisible] = useState(false);
  const [whistleLanguage, setWhistleLanguage] = useState('auto');
  const [languageSelectorVisible, setLanguageSelectorVisible] = useState(false);
  const [forceIdle, setForceIdle] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('plain');
  const [promptPrefix, setPromptPrefix] = useState('');
  const [promptSuffix, setPromptSuffix] = useState('');

  // ── Restore saved model, custom models, language & formatting prompts on focus ──
  useFocusEffect(
    useCallback(() => {
      getSettings().then((s) => {
        setCustomModels(s.customModels || []);
        setSelectedModelId(s.lastUsedModel || 'whistle');
        setWhistleLanguage(s.whistleLanguage || 'auto');
        setPromptPrefix(s.prefix || '');
        setPromptSuffix(s.suffix || '');
      });
    }, [])
  );

  // ── In-app toast ──────────────────────────────────────────────────────────
  const [toast, setToast] = useState<{ message: string; icon: 'check-circle' | 'content-copy' } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (message: string, icon: 'check-circle' | 'content-copy') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, icon });
    toastTimer.current = setTimeout(() => setToast(null), 2500);
  };

  const {
    status,
    isTranscribing,
    currentUrl,
    downloadProgress,
    downloadEta,
    transcriptionProgress,
    transcribedText,
    transcribedWords,
    error,
    startTranscription,
    startLocalTranscription,
    stopTranscription,
  } = useTranscriber();

  useEffect(() => {
    if (status === 'finished') {
      getSettings().then((s) => {
        setPromptPrefix(s.prefix || '');
        setPromptSuffix(s.suffix || '');
      });
    }
  }, [status]);

  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();

  // ── Persist model & language choice ───────────────────────────────────────
  const selectModel = useCallback(async (modelId: string) => {
    setSelectedModelId(modelId);
    const s = await getSettings();
    await saveSettings({ ...s, lastUsedModel: modelId });
    setModelSelectorVisible(false);
  }, []);

  const selectLanguage = useCallback(async (langCode: string) => {
    setWhistleLanguage(langCode);
    const s = await getSettings();
    await saveSettings({ ...s, lastUsedModel: selectedModelId, whistleLanguage: langCode });
    setLanguageSelectorVisible(false);
  }, [selectedModelId]);

  useEffect(() => {
    if (hasShareIntent && shareIntent) {
      const v = shareIntent.webUrl || shareIntent.text;
      if (v) {
        if (isTranscribing) {
          // A job is actively running — silently drop the intent and let the
          // user finish or cancel first. Nothing to do here.
          resetShareIntent();
          return;
        }
        setSourceMode('url');
        setUrl(v);
        setForceIdle(true); // snap back to input view so the link is ready to transcribe
        resetShareIntent();
        showToast('Link added', 'check-circle');
      }
    }
  }, [hasShareIntent, shareIntent]);

  const hasTimestamps = transcribedWords.length > 0;
  const activeOutputText =
    exportFormat === 'srt' && hasTimestamps
      ? formatAsSrt(transcribedWords)
      : exportFormat === 'timed' && hasTimestamps
        ? formatAsTimed(transcribedWords, currentUrl || url, promptPrefix, promptSuffix)
        : transcribedText;

  const handlePickLocalFile = async () => {
    try {
      const picked = await transcriberService.pickLocalMedia();
      if (picked) {
        setPickedFile(picked);
        await writeLog(`Picked local media: "${picked.name}" (${picked.size} bytes)`, 'INFO');
      }
    } catch (e: any) {
      Alert.alert('File Picker Error', e?.message || 'Could not open file picker.');
    }
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes || bytes <= 0) return '';
    if (bytes >= 1024 * 1024) return ` · ${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return ` · ${Math.max(1, Math.round(bytes / 1024))} KB`;
  };

  const handleTranscribe = async () => {
    if (sourceMode === 'local') {
      if (!pickedFile) {
        Alert.alert('No File Selected', 'Please pick a video or audio file first.');
        return;
      }
      await writeLog(`User tapped transcribe local file: "${pickedFile.name}"`, 'INFO');
      setExportFormat('plain');
      await startLocalTranscription(pickedFile.uri, pickedFile.name, selectedModelId, whistleLanguage);
      setForceIdle(false);
      return;
    }

    if (!url.trim()) { Alert.alert('Empty URL', 'Please paste a valid media link first.'); return; }
    await writeLog(`User tapped transcribe: "${url.trim()}"`, 'INFO');
    setExportFormat('plain');
    await startTranscription(url.trim(), selectedModelId, whistleLanguage);
    setForceIdle(false);
  };

  const handleCopy = async () => {
    if (activeOutputText) {
      await Clipboard.setStringAsync(activeOutputText);
      const label =
        exportFormat === 'srt'
          ? 'SRT copied to clipboard'
          : exportFormat === 'timed'
            ? 'Timestamped text copied'
            : 'Copied to clipboard';
      showToast(label, 'content-copy');
    }
  };

  const handleShare = async () => {
    if (activeOutputText) { try { await Share.share({ message: activeOutputText }); } catch (e) { console.error(e); } }
  };

  const handleSaveFile = async () => {
    if (!activeOutputText) return;
    const effectiveFormat: ExportFormat = hasTimestamps ? exportFormat : 'plain';
    const extLabel = effectiveFormat === 'srt' ? '.srt' : '.txt';
    try {
      const result = await saveExportFile(activeOutputText, effectiveFormat, currentUrl || url);
      if (result === 'saved') {
        showToast(`Saved ${extLabel} file`, 'check-circle');
      }
    } catch (e: any) {
      Alert.alert('Save Failed', e?.message || `Could not save ${extLabel} file.`);
    }
  };

  const getActiveModel = () => findModelById(selectedModelId, customModels);
  const shortName = (id: string) => modelShortName(id, customModels);
  const activeLanguageCode = whistleLanguage;

  // ── Quick Send shortcut ───────────────────────────────────────────────────
  const [quickSendApp, setQuickSendApp] = useState<{ packageName: string; label: string } | null>(null);
  const [appPickerVisible, setAppPickerVisible] = useState(false);

  // Load saved quick send app on mount
  useEffect(() => {
    getSettings().then(s => { if (s.quickSendApp) setQuickSendApp(s.quickSendApp); });
  }, []);

  const QUICK_SEND_APPS = [
    { label: 'Gemini', packageName: 'com.google.android.apps.bard' },
    { label: 'ChatGPT', packageName: 'com.openai.chatgpt' },
    { label: 'Claude', packageName: 'com.anthropic.claude' },
    { label: 'Copilot', packageName: 'com.microsoft.copilot' },
    { label: 'Perplexity', packageName: 'ai.perplexity.app.android' },
    { label: 'NotebookLM', packageName: 'com.google.android.apps.labs.notebooklm' },
  ];

  const saveQuickSendApp = async (app: { packageName: string; label: string }) => {
    setQuickSendApp(app);
    setAppPickerVisible(false);
    const s = await getSettings();
    await saveSettings({ ...s, quickSendApp: app });
  };

  const handleQuickSend = async () => {
    if (!activeOutputText) return;
    if (!quickSendApp) {
      setAppPickerVisible(true);
      return;
    }
    try {
      // Use the native module — it calls startActivity with setPackage() directly,
      // bypassing Android 11+ package visibility restrictions that block Linking intent URIs
      const ExpoMediaTranscriber = (await import('../../modules/expo-media-transcriber/src/ExpoMediaTranscriberModule')).default;
      const result = await ExpoMediaTranscriber.sendTextToApp(quickSendApp.packageName, activeOutputText);
      if (result === 'not_installed') {
        Alert.alert(
          `${quickSendApp.label} Not Available`,
          `${quickSendApp.label} doesn't appear to be installed. Choose a different app.`,
          [
            { text: 'Change App', onPress: () => setAppPickerVisible(true) },
            { text: 'Cancel', style: 'cancel' },
          ]
        );
      }
    } catch (e) {
      // Native call failed — fall back to share sheet
      await Share.share({ message: activeOutputText });
    }
  };

  const handleQuickSendLongPress = () => {
    Alert.alert(
      'Change Quick Send App',
      `Currently set to ${quickSendApp?.label ?? 'none'}. Pick a new app?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Change', onPress: () => setAppPickerVisible(true) },
      ]
    );
  };

  const isActivePhase = !forceIdle && (isTranscribing || status === 'initializing' || status === 'finished' || status === 'error' || status === 'cancelled');

  // ── ACTIVE / RESULT VIEW ──────────────────────────────────────────────────
  if (isActivePhase) {
    const progress = status === 'downloading' ? downloadProgress : transcriptionProgress;
    const isRunning = status === 'initializing' || status === 'downloading' || status === 'transcribing';
    const phaseLabel = status === 'initializing' ? 'LOADING MODEL'
      : status === 'downloading' ? 'EXTRACTING AUDIO'
      : status === 'transcribing' ? 'TRANSCRIBING'
      : status === 'finished' ? 'COMPLETE'
      : status === 'error' ? 'ERROR'
      : 'CANCELLED';

    return (
      <SafeAreaView style={s.container}>
      <View style={s.topBar}>
        <View style={s.topBarLeft}>
          <Image source={require('../../assets/images/android-icon-app.png')} style={s.logoImg} />
          <Text style={s.appName}>Rip IT</Text>
        </View>
      </View>
        <ScrollView contentContainerStyle={s.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Active Task Card */}
          <View style={[s.card, isRunning && { borderColor: '#CDFF0035' }]}>
            <View style={s.activeHeader}>
              <View style={{ flex: 1, marginRight: 12, gap: 4 }}>
                <View style={s.activeDotRow}>
                  {isRunning && <View style={s.pulseDot} />}
                  <Text style={[s.activeTag, !isRunning && { color: status === 'finished' ? C.accentLime : C.error }]}>
                    {isRunning ? 'ACTIVE TASK' : phaseLabel}
                  </Text>
                </View>
                <Text style={s.activeTitle} numberOfLines={1}>
                  {(() => {
                    const label = formatSourceDisplay(currentUrl || (sourceMode === 'local' ? pickedFile?.name : url));
                    return label.length > 44 ? label.slice(0, 44) + '…' : label;
                  })()}
                </Text>
                <Text style={s.activeSub}>
                  {status === 'initializing' ? 'Loading AI model…'
                    : status === 'downloading'
                      ? (currentUrl.startsWith('local://') ? 'Extracting audio from local file…' : 'Fetching audio stream…')
                    : status === 'transcribing' ? `${shortName(selectedModelId)} running on-device…`
                    : status === 'finished' ? 'Saved to history.'
                    : status === 'error' ? (error || 'An error occurred.')
                    : 'Transcription cancelled.'}
                </Text>
              </View>
              <View style={s.activeIconBox}>
                <MaterialIcons
                  name={status === 'finished' ? 'check-circle' : status === 'error' ? 'error' : 'mic'}
                  size={22} color={C.accentLime}
                />
              </View>
            </View>

            {/* Progress */}
            {isRunning && (
              <View style={{ gap: 6 }}>
                <View style={s.progressMeta}>
                  <Text style={s.progressLabel}>PROGRESS</Text>
                  <Text style={s.progressPercent}>{progress}%</Text>
                </View>
                <View style={s.progressBg}>
                  <View style={[s.progressFill, { width: `${progress}%` as any }]} />
                </View>
                {status === 'downloading' && downloadEta ? (
                  <Text style={s.etaText}>Est. remaining: {downloadEta}</Text>
                ) : null}
              </View>
            )}

            {/* Meta */}
            {isRunning && (
              <View style={s.metaRow}>
                <View><Text style={s.metaLabel}>MODEL</Text><Text style={s.metaValue}>{shortName(selectedModelId)}</Text></View>
                <View><Text style={s.metaLabel}>PHASE</Text><Text style={s.metaValue}>{phaseLabel}</Text></View>
              </View>
            )}

            {/* Format Switcher & Preview — shown when finished */}
            {status === 'finished' && !isRunning && (
              <View style={{ gap: 8 }}>
                {hasTimestamps && (
                  <FormatSwitcher value={exportFormat} onChange={setExportFormat} />
                )}
                <View style={s.previewBox}>
                  <ScrollView style={s.previewScroll} nestedScrollEnabled showsVerticalScrollIndicator>
                    <Text
                      selectable
                      style={[
                        s.previewText,
                        exportFormat === 'srt' && s.previewMono,
                      ]}
                    >
                      {activeOutputText}
                    </Text>
                  </ScrollView>
                </View>
              </View>
            )}

            {/* Actions */}
            <View style={s.actionRow}>
              {isRunning ? (
                <Pressable onPress={stopTranscription} style={[s.btn, s.btnOutline, { flex: 1 }]}>
                  <MaterialIcons name="stop" size={16} color={C.error} />
                  <Text style={[s.btnText, { color: C.error }]}>Cancel</Text>
                </Pressable>
              ) : (
                <>
                  {status === 'finished' && (
                    <>
                      <Pressable onPress={handleCopy} style={[s.btn, s.btnLime]}>
                        <MaterialIcons name="content-copy" size={16} color={C.accentLimeOnBg} />
                        <Text style={[s.btnText, { color: C.accentLimeOnBg }]}>Copy</Text>
                      </Pressable>
                      <Pressable onPress={handleShare} style={[s.btn, s.btnOutline]}>
                        <MaterialIcons name="share" size={16} color={C.primary} />
                        <Text style={s.btnText}>Share</Text>
                      </Pressable>
                    </>
                  )}
                  <Pressable onPress={() => { setUrl(''); setPickedFile(null); setExportFormat('plain'); setForceIdle(true); }} style={[s.btn, s.btnOutline, { flex: 1 }]}>
                    <MaterialIcons name="add" size={16} color={C.secondary} />
                    <Text style={[s.btnText, { color: C.secondary }]}>New</Text>
                  </Pressable>
                </>
              )}
            </View>

            {/* Save .srt / .txt file button — shown for all finished formats */}
            {status === 'finished' && !isRunning && !!activeOutputText && (
              <Pressable onPress={handleSaveFile} style={s.quickSendBtn}>
                <MaterialIcons name="save-alt" size={14} color={C.accentLime} />
                <Text style={s.quickSendBtnText}>
                  {hasTimestamps && exportFormat === 'srt' ? 'Save .srt File' : 'Save .txt File'}
                </Text>
              </Pressable>
            )}

            {/* Quick Send shortcut — only shown when finished */}
            {status === 'finished' && !isRunning && (
              <Pressable
                onPress={handleQuickSend}
                onLongPress={handleQuickSendLongPress}
                style={s.quickSendBtn}
              >
                <MaterialIcons name="send" size={14} color={C.accentLime} />
                <Text style={s.quickSendBtnText}>
                  {quickSendApp ? `Send to ${quickSendApp.label}` : 'Set Quick Send App'}
                </Text>
                {quickSendApp && (
                  <Text style={s.quickSendHint}>hold to change</Text>
                )}
              </Pressable>
            )}
          </View>

          <View style={s.encryptBadge}>
            <MaterialIcons name="verified-user" size={12} color={C.secondary} />
            <Text style={s.encryptText}>Local Processing — No Cloud</Text>
          </View>

        </ScrollView>
        {toast && (
          <View style={s.toast}>
            <MaterialIcons name={toast.icon} size={16} color={C.accentLime} />
            <Text style={s.toastText}>{toast.message}</Text>
          </View>
        )}

        {/* App Picker Modal */}
        <Modal visible={appPickerVisible} transparent animationType="fade" onRequestClose={() => setAppPickerVisible(false)}>
          <Pressable style={s.modalOverlay} onPress={() => setAppPickerVisible(false)}>
            <View style={s.modalBox}>
              <Text style={s.modalTitle}>SELECT QUICK SEND APP</Text>
              <Text style={[s.modalTitle, { color: C.muted, letterSpacing: 0.5, marginBottom: 8, textTransform: 'none', fontSize: 11 }]}>
                Transcript will be sent directly to this app. Long press the button to change later.
              </Text>
              {QUICK_SEND_APPS.map(app => (
                <Pressable
                  key={app.packageName}
                  onPress={() => saveQuickSendApp(app)}
                  style={[s.modalItem, quickSendApp?.packageName === app.packageName && s.modalItemSelected]}
                >
                  <Text style={[s.modalItemName, quickSendApp?.packageName === app.packageName && { color: C.accentLime }]}>
                    {app.label}
                  </Text>
                  {quickSendApp?.packageName === app.packageName && (
                    <MaterialIcons name="check" size={16} color={C.accentLime} />
                  )}
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Modal>
      </SafeAreaView>
    );
  }

  // ── IDLE / INPUT VIEW ─────────────────────────────────────────────────────
  return (
    <SafeAreaView style={s.container}>
      <View style={s.topBar}>
        <View style={s.topBarLeft}>
          <Image source={require('../../assets/images/android-icon-app.png')} style={s.logoImg} />
          <Text style={s.appName}>Rip IT</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={s.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={{ marginBottom: 8 }}>
          <Text style={s.pageTitle}>New Transcription</Text>
          <Text style={s.pageSub}>Paste a link or pick a local file to transcribe offline.</Text>
        </View>

        {/* Source Input Card (Link or Local File) */}
        <View style={s.card}>
          <View style={s.modeBar}>
            <Pressable
              onPress={() => setSourceMode('url')}
              style={[s.modeCell, sourceMode === 'url' && s.modeCellActive]}
            >
              <Text style={[s.modeLabel, sourceMode === 'url' && s.modeLabelActive]}>LINK</Text>
            </Pressable>
            <Pressable
              onPress={() => setSourceMode('local')}
              style={[s.modeCell, s.modeCellBorder, sourceMode === 'local' && s.modeCellActive]}
            >
              <Text style={[s.modeLabel, sourceMode === 'local' && s.modeLabelActive]}>LOCAL FILE</Text>
            </Pressable>
          </View>

          {sourceMode === 'url' ? (
            <>
              <Text style={s.fieldLabel}>SOURCE AUDIO URL</Text>
              <View style={s.inputRow}>
                <MaterialIcons name="link" size={16} color={C.muted} style={{ marginRight: 8 }} />
                <TextInput
                  style={s.textInput}
                  placeholder="https://..."
                  placeholderTextColor={C.muted}
                  value={url}
                  onChangeText={setUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
                {url ? (
                  <Pressable onPress={() => setUrl('')} hitSlop={8}>
                    <MaterialIcons name="close" size={16} color={C.muted} />
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={async () => { const t = await Clipboard.getStringAsync(); if (t) setUrl(t); }}
                    style={s.pasteBtn}
                  >
                    <Text style={s.pasteBtnText}>PASTE</Text>
                  </Pressable>
                )}
              </View>
            </>
          ) : (
            <>
              <Text style={s.fieldLabel}>LOCAL VIDEO OR AUDIO FILE</Text>
              <Pressable onPress={handlePickLocalFile} style={s.inputRow}>
                <MaterialIcons
                  name={pickedFile ? 'movie' : 'folder-open'}
                  size={16}
                  color={pickedFile ? C.accentLime : C.muted}
                  style={{ marginRight: 8 }}
                />
                <Text
                  numberOfLines={1}
                  style={[s.textInput, !pickedFile && { color: C.muted }]}
                >
                  {pickedFile
                    ? `${pickedFile.name}${formatFileSize(pickedFile.size)}`
                    : 'Tap to select video or audio…'}
                </Text>
                {pickedFile ? (
                  <Pressable
                    onPress={(e) => { e.stopPropagation(); setPickedFile(null); }}
                    hitSlop={8}
                    style={{ marginLeft: 8 }}
                  >
                    <MaterialIcons name="close" size={16} color={C.muted} />
                  </Pressable>
                ) : (
                  <View style={s.pasteBtn}>
                    <Text style={s.pasteBtnText}>BROWSE</Text>
                  </View>
                )}
              </Pressable>
            </>
          )}
        </View>

        {/* Model Card */}
        <View style={s.card}>
          <Text style={s.fieldLabel}>AI MODEL</Text>
          <Pressable onPress={() => setModelSelectorVisible(true)} style={s.modelTrigger}>
            <View style={s.modelTriggerLeft}>
              <MaterialIcons name="memory" size={14} color={C.accentLime} />
              <Text style={s.modelTriggerText} numberOfLines={1}>
                {getActiveModel()?.name ?? 'Whistle (Fast · Built-in)'}
              </Text>
            </View>
            <MaterialIcons name="expand-more" size={18} color={C.secondary} />
          </Pressable>

          {/* Language Selector */}
          <Text style={[s.fieldLabel, { marginTop: 2 }]}>LANGUAGE</Text>
          <Pressable onPress={() => setLanguageSelectorVisible(true)} style={s.modelTrigger}>
            <View style={s.modelTriggerLeft}>
              <MaterialIcons name="translate" size={14} color={C.accentLime} />
              <Text style={s.modelTriggerText}>
                {languageDisplayName(selectedModelId, activeLanguageCode, customModels)}
              </Text>
            </View>
            <MaterialIcons name="expand-more" size={18} color={C.secondary} />
          </Pressable>

          <View style={s.divider} />
          <View style={s.estimateRow}>
            <Text style={s.estimateLabel}>STATUS</Text>
            <Text style={[s.estimateValue, { color: C.accentLime }]}>
              {getActiveModel()?.bundled ? 'Built-in · Ready' : 'Custom .cact · Ready'}
            </Text>
          </View>
        </View>

        {/* Transcribe CTA */}
        <Pressable
          onPress={handleTranscribe}
          style={({ pressed }) => [s.transcribeBtn, pressed && { opacity: 0.85 }]}
        >
          <MaterialIcons name="play-arrow" size={20} color={C.accentLimeOnBg} />
          <Text style={s.transcribeBtnText}>Transcribe</Text>
        </Pressable>
      </ScrollView>

      {/* Model Selector Modal */}
      <Modal visible={modelSelectorVisible} transparent animationType="fade" onRequestClose={() => setModelSelectorVisible(false)}>
        <Pressable style={s.modalOverlay} onPress={() => setModelSelectorVisible(false)}>
          <View style={s.modalBox}>
            <Text style={s.modalTitle}>SELECT AI MODEL</Text>
            <ScrollView
              style={s.modalScroll}
              showsVerticalScrollIndicator={true}
              keyboardShouldPersistTaps="handled"
            >
              {getAllModels(customModels).map(model => {
                const selected = selectedModelId === model.id;
                return (
                  <Pressable
                    key={model.id}
                    onPress={() => selectModel(model.id)}
                    style={[s.modalItem, selected && s.modalItemSelected]}
                  >
                    <View style={{ flex: 1, marginRight: 10 }}>
                      <Text style={[s.modalItemName, selected && { color: C.accentLime }]}>
                        {model.name}
                      </Text>
                      <Text style={s.modalItemMeta}>{model.size} · {model.metaTag}</Text>
                    </View>
                    {selected && <MaterialIcons name="check" size={16} color={C.accentLime} />}
                  </Pressable>
                );
              })}
            </ScrollView>
            {customModels.length === 0 && (
              <Text style={s.modalHint}>
                Tip: Import custom .cact models in Settings → AI Model.
              </Text>
            )}
          </View>
        </Pressable>
      </Modal>

      {/* Language Selector Modal */}
      <Modal visible={languageSelectorVisible} transparent animationType="fade" onRequestClose={() => setLanguageSelectorVisible(false)}>
        <Pressable style={s.modalOverlay} onPress={() => setLanguageSelectorVisible(false)}>
          <View style={s.modalBox}>
            <Text style={s.modalTitle}>SELECT LANGUAGE</Text>
            <ScrollView
              style={s.modalScroll}
              showsVerticalScrollIndicator={true}
              keyboardShouldPersistTaps="handled"
            >
              {(getActiveModel()?.supportedLanguages ?? []).map(lang => {
                const selected = activeLanguageCode === lang.code;
                return (
                  <Pressable
                    key={lang.code}
                    onPress={() => selectLanguage(lang.code)}
                    style={[s.modalItem, selected && s.modalItemSelected]}
                  >
                    <View style={{ flex: 1, marginRight: 10 }}>
                      <Text style={[s.modalItemName, selected && { color: C.accentLime }]}>
                        {lang.name}
                      </Text>
                      <Text style={s.modalItemMeta}>{lang.code.toUpperCase()}</Text>
                    </View>
                    {selected && <MaterialIcons name="check" size={16} color={C.accentLime} />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
      {toast && (
        <View style={s.toast}>
          <MaterialIcons name={toast.icon} size={16} color={C.accentLime} />
          <Text style={s.toastText}>{toast.message}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.background },
  topBar: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.outline,
  },
  topBarLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  appName: { fontSize: 18, fontWeight: '700', color: C.primary, letterSpacing: -0.3 },
  logoImg: { width: 24, height: 24, resizeMode: 'contain' },

  scrollContent: { padding: 16, paddingBottom: 40, gap: 12 },
  pageTitle: { fontSize: 28, fontWeight: '700', color: C.primary, letterSpacing: -0.5 },
  pageSub: { fontSize: 13, color: C.secondary, marginTop: 4, opacity: 0.8 },

  card: { backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline, padding: 14, gap: 10 },
  fieldLabel: { fontSize: 10, fontWeight: '600', color: C.secondary, letterSpacing: 1.2, textTransform: 'uppercase' },
  modeBar: { flexDirection: 'row', backgroundColor: C.surface, borderWidth: 1, borderColor: C.outline },
  modeCell: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  modeCellBorder: { borderLeftWidth: 1, borderLeftColor: C.outline },
  modeCellActive: { backgroundColor: C.accentLime },
  modeLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 1, color: C.secondary },
  modeLabelActive: { color: C.accentLimeOnBg },

  inputRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 12, paddingVertical: 10,
  },
  textInput: { flex: 1, fontSize: 14, color: C.onSurface, padding: 0 },
  pasteBtn: { backgroundColor: C.surfaceContainerHigh, borderWidth: 1, borderColor: C.outline, paddingHorizontal: 8, paddingVertical: 3 },
  pasteBtnText: { fontSize: 9, fontWeight: '700', color: C.accentLime, letterSpacing: 0.8 },

  modelTrigger: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 12, paddingVertical: 10,
  },
  modelTriggerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  modelTriggerText: { fontSize: 14, color: C.onSurface, flex: 1 },
  divider: { height: 1, backgroundColor: C.outline },
  estimateRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  estimateLabel: { fontSize: 10, color: C.secondary, letterSpacing: 0.8 },
  estimateValue: { fontSize: 10, fontWeight: '600', letterSpacing: 0.8 },

  transcribeBtn: {
    backgroundColor: C.accentLime, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', paddingVertical: 16, gap: 8, marginTop: 4,
  },
  transcribeBtnText: { fontSize: 16, fontWeight: '700', color: C.accentLimeOnBg, letterSpacing: 0.3 },

  // Active view
  activeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  activeDotRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pulseDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.accentLime },
  activeTag: { fontSize: 9, fontWeight: '700', color: C.accentLime, letterSpacing: 1.2 },
  activeTitle: { fontSize: 14, fontWeight: '600', color: C.primary },
  activeSub: { fontSize: 12, color: C.secondary, lineHeight: 17 },
  activeIconBox: { backgroundColor: C.surfaceContainerHigh, borderWidth: 1, borderColor: C.outline, padding: 10 },

  progressMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  progressLabel: { fontSize: 9, fontWeight: '600', color: C.secondary, letterSpacing: 1 },
  progressPercent: { fontSize: 12, fontWeight: '700', color: C.accentLime },
  progressBg: { height: 2, backgroundColor: C.surfaceContainerHigh, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: C.accentLime },
  etaText: { fontSize: 10, color: C.secondary },

  metaRow: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.outline, paddingTop: 10, gap: 24 },
  metaLabel: { fontSize: 9, color: C.secondary, letterSpacing: 0.8 },
  metaValue: { fontSize: 12, fontWeight: '500', color: C.primary },

  previewBox: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.outline,
    padding: 10,
  },
  previewScroll: { maxHeight: 180 },
  previewText: { fontSize: 13, color: C.onSurface, lineHeight: 20 },
  previewMono: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 12,
    lineHeight: 18,
  },

  actionRow: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, gap: 6 },
  btnLime: { backgroundColor: C.accentLime },
  btnOutline: { borderWidth: 1, borderColor: C.outline },
  btnText: { fontSize: 12, fontWeight: '700', color: C.primary, letterSpacing: 0.5 },

  encryptBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center',
    backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 12, paddingVertical: 5,
  },
  encryptText: { fontSize: 10, color: C.secondary, letterSpacing: 0.5 },

  quickSendBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: C.accentLime + '44',
    paddingVertical: 10, gap: 8,
  },
  quickSendBtnText: { fontSize: 12, fontWeight: '700', color: C.accentLime, letterSpacing: 0.5 },
  quickSendHint: { fontSize: 9, color: C.muted, letterSpacing: 0.3 },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalBox: { width: '100%', maxHeight: '80%', backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline, padding: 16, gap: 2 },
  modalScroll: { flexGrow: 0 },
  modalTitle: { fontSize: 10, fontWeight: '700', color: C.secondary, letterSpacing: 1.5, marginBottom: 8 },
  modalItem: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    padding: 12, borderWidth: 1, borderColor: C.outline, marginBottom: 6,
  },
  modalItemSelected: { borderColor: C.accentLime },
  modalItemName: { fontSize: 13, fontWeight: '600', color: C.primary },
  modalItemMeta: { fontSize: 10, color: C.secondary, marginTop: 2 },
  modalHint: { fontSize: 11, color: C.muted, marginTop: 6 },

  // ── Toast ──
  toast: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    backgroundColor: C.surfaceContainer,
    borderWidth: 1,
    borderColor: C.outline,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  toastText: { fontSize: 13, color: C.primary, fontWeight: '500', flex: 1 },
});
