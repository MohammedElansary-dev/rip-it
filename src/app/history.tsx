import { FormatSwitcher } from '@/components/FormatSwitcher';
import { clearHistory, getDb, getTranscriptions, Transcription } from '@/db/db';
import { AppSettings, getSettings } from '@/utils/settings';
import { ExportFormat, formatAsSrt, formatAsTimed, formatSourceDisplay, parseStoredWords, saveExportFile } from '@/utils/subtitles';
import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
    Alert,
    FlatList,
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

export default function HistoryScreen() {
  const [transcriptions, setTranscriptions] = useState<Transcription[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItem, setSelectedItem] = useState<Transcription | null>(null);
  const [detailFormat, setDetailFormat] = useState<ExportFormat>('plain');
  const [prefix, setPrefix] = useState('');
  const [suffix, setSuffix] = useState('');

  const loadHistory = async () => {
    try {
      const data = await getTranscriptions();
      setTranscriptions(data);
    } catch (error) {
      console.error('Failed to load transcription history:', error);
    }
  };

  useFocusEffect(useCallback(() => {
    loadHistory();
    getSettings().then((s: AppSettings) => {
      setPrefix(s.prefix ?? '');
      setSuffix(s.suffix ?? '');
    });
  }, []));

  const handleClearAll = () => {
    if (transcriptions.length === 0) {
      Alert.alert('Nothing to delete', 'Your history is already empty.');
      return;
    }
    Alert.alert(
      'Delete All Transcripts',
      `This will permanently delete all ${transcriptions.length} stored transcript${transcriptions.length === 1 ? '' : 's'}. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All',
          style: 'destructive',
          onPress: async () => {
            try {
              await clearHistory();
              setSelectedItem(null);
              await loadHistory();
            } catch { Alert.alert('Error', 'Failed to clear history.'); }
          },
        },
      ]
    );
  };

  const handleDeleteItem = (id: number) => {
    Alert.alert(
      'Delete Transcription',
      'Are you sure you want to delete this transcription?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const db = getDb();
              await db.runAsync('DELETE FROM transcriptions WHERE id = ?', [id]);
              if (selectedItem?.id === id) setSelectedItem(null);
              await loadHistory();
            } catch { Alert.alert('Error', 'Failed to delete item.'); }
          },
        },
      ]
    );
  };

  const handleCopyText = async (text: string) => {
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', 'Transcription text copied to clipboard.');
  };

  const handleCopyUrl = async (url: string) => {
    await Clipboard.setStringAsync(url);
    Alert.alert('Copied', 'Source URL copied to clipboard.');
  };

  const handleShareText = async (text: string) => {
    try { await Share.share({ message: text }); } catch (e) { console.error(e); }
  };

  const handleSaveModalFile = async (content: string, format: ExportFormat, url?: string) => {
    const extLabel = format === 'srt' ? '.srt' : '.txt';
    try {
      const result = await saveExportFile(content, format, url);
      if (result === 'saved') {
        Alert.alert('Saved', `Saved as ${extLabel} file.`);
      }
    } catch (e: any) {
      Alert.alert('Save Failed', e?.message || `Could not save ${extLabel} file.`);
    }
  };

  const getSourceInfo = (url: string) => {
    const lower = url.toLowerCase();
    if (lower.startsWith('local://')) {
      const isVideo = /\.(mp4|mkv|mov|webm|avi|3gp|m4v)$/.test(lower);
      return {
        icon: (isVideo ? 'movie' : 'audiotrack') as 'movie' | 'audiotrack',
        label: 'Local File',
      };
    }
    if (lower.includes('youtube.com') || lower.includes('youtu.be'))
      return { icon: 'smart-display' as const, label: 'YouTube' };
    if (lower.includes('instagram.com'))
      return { icon: 'camera-alt' as const, label: 'Instagram' };
    if (lower.includes('tiktok.com') || lower.includes('vt.tiktok.com'))
      return { icon: 'music-video' as const, label: 'TikTok' };
    if (lower.includes('twitter.com') || lower.includes('x.com'))
      return { icon: 'tag' as const, label: 'X / Twitter' };
    // Fallback: extract domain name from URL
    // https://www.hello.com → hello
    // https://hello.com → hello
    try {
      const match = url.match(/^https?:\/\/(?:www\.)?([^./]+)/);
      const domain = match?.[1] ?? 'Web';
      return { icon: 'link' as const, label: domain.charAt(0).toUpperCase() + domain.slice(1) };
    } catch {
      return { icon: 'link' as const, label: 'Web' };
    }
  };

  // Strip prefix from preview text — prefix is always prepended as the first line
  const getPreviewText = (text: string) => {
    if (!prefix || !prefix.trim()) return text;
    const lines = text.split('\n');
    // The prefix is stored as "prefix\n\n..." so skip the first non-empty line if it matches
    if (lines[0].trim() === prefix.trim()) {
      // Remove prefix line + blank separator line
      return lines.slice(lines[1] === '' ? 2 : 1).join('\n').trimStart();
    }
    return text;
  };

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    const now = new Date();
    if (date.toDateString() === now.toDateString())
      return `Today, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString())
      return `Yesterday, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const filteredData = transcriptions.filter(item => {
    const q = searchQuery.toLowerCase();
    return (
      item.text.toLowerCase().includes(q) ||
      item.url.toLowerCase().includes(q) ||
      (item.model_used && item.model_used.toLowerCase().includes(q))
    );
  });

  const renderItem = ({ item }: { item: Transcription }) => {
    const source = getSourceInfo(item.url);
    const preview = getPreviewText(item.text);
    return (
      <Pressable onPress={() => { setDetailFormat('plain'); setSelectedItem(item); }} style={styles.historyCard}>
        {/* Header: icon + source + model | date + delete */}
        <View style={styles.cardHeader}>
          <View style={styles.cardSourceRow}>
            <View style={styles.sourceIconBox}>
              <MaterialIcons name={source.icon} size={14} color={C.secondary} />
            </View>
            <Text style={styles.sourceLabel}>{source.label}</Text>
            <Text style={styles.modelInline}>· {item.model_used}</Text>
          </View>
          <View style={styles.cardHeaderRight}>
            <Text style={styles.timeLabel}>{formatDate(item.timestamp)}</Text>
            <Pressable onPress={() => handleDeleteItem(item.id)} hitSlop={8} style={{ marginLeft: 8 }}>
              <MaterialIcons name="delete-outline" size={15} color={C.muted} />
            </Pressable>
          </View>
        </View>

        {/* Preview text — copy icon floats top-right inside the text area */}
        <View style={styles.previewContainer}>
          <Text style={styles.cardPreview} numberOfLines={3}>{preview}</Text>
          <Pressable
            onPress={() => handleCopyText(item.text)}
            hitSlop={8}
            style={styles.floatingCopy}
          >
            <MaterialIcons name="content-copy" size={13} color={C.muted} />
          </Pressable>
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <View style={styles.topBarLeft}>
          <Image source={require('../../assets/images/android-icon-app.png')} style={styles.logoImg} />
          <Text style={styles.appName}>Rip IT</Text>
        </View>
        <Pressable onPress={handleClearAll} hitSlop={12} style={styles.topBarTrash}>
          <MaterialIcons name="delete-outline" size={22} color={C.muted} />
        </Pressable>
      </View>

      {/* Header + Search */}
      <View style={styles.headerSection}>
        <Text style={styles.pageTitle}>History</Text>
        <View style={styles.searchRow}>
          <MaterialIcons name="search" size={18} color={C.muted} style={{ marginRight: 8 }} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search transcriptions..."
            placeholderTextColor={C.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery ? (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <MaterialIcons name="close" size={16} color={C.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* List */}
      <FlatList
        data={filteredData}
        keyExtractor={item => item.id.toString()}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <MaterialIcons name="history" size={48} color={C.outline} />
            <Text style={styles.emptyTitle}>No transcripts yet</Text>
            <Text style={styles.emptyDesc}>
              {searchQuery
                ? 'No results match your search query.'
                : 'Transcribe links from the share sheet or paste them on the Transcribe tab.'}
            </Text>
          </View>
        }
      />

      {/* Detail Modal */}
      {selectedItem && (() => {
        const selectedWords = parseStoredWords(selectedItem.words_json);
        const hasTimestamps = selectedWords.length > 0;
        const activeModalText =
          detailFormat === 'srt' && hasTimestamps
            ? formatAsSrt(selectedWords)
            : detailFormat === 'timed' && hasTimestamps
              ? formatAsTimed(selectedWords, selectedItem.url, prefix, suffix)
              : selectedItem.text;

        return (
        <Modal
          visible
          animationType="slide"
          transparent
          onRequestClose={() => setSelectedItem(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              {/* Modal Header */}
              <View style={styles.modalHeader}>
                <View style={styles.modalHeaderLeft}>
                  <MaterialIcons
                    name={getSourceInfo(selectedItem.url).icon}
                    size={18} color={C.accentLime}
                  />
                  <Text style={styles.modalTitle}>Transcription Detail</Text>
                </View>
                <Pressable onPress={() => setSelectedItem(null)} hitSlop={12}>
                  <MaterialIcons name="close" size={22} color={C.primary} />
                </Pressable>
              </View>

              {/* Modal Body */}
              <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                <Text style={styles.modalMetaLabel}>
                  {selectedItem.url.startsWith('local://') ? 'SOURCE FILE' : 'SOURCE URL'}
                </Text>
                <View style={styles.modalUrlRow}>
                  <Text style={[styles.modalUrl, { flex: 1 }]}>
                    {formatSourceDisplay(selectedItem.url)}
                  </Text>
                  <Pressable onPress={() => handleCopyUrl(formatSourceDisplay(selectedItem.url))} hitSlop={8} style={{ marginLeft: 8 }}>
                    <MaterialIcons name="content-copy" size={15} color={C.accentLime} />
                  </Pressable>
                </View>

                <Text style={styles.modalMetaLabel}>PROCESSED</Text>
                <Text style={styles.modalMeta}>
                  {formatDate(selectedItem.timestamp)} · Model: {selectedItem.model_used}
                </Text>

                {hasTimestamps && (
                  <View style={{ marginTop: 14 }}>
                    <FormatSwitcher value={detailFormat} onChange={setDetailFormat} />
                  </View>
                )}

                <Text style={styles.modalMetaLabel}>TRANSCRIPT</Text>
                <Text
                  style={[
                    styles.modalText,
                    detailFormat === 'srt' && hasTimestamps && styles.modalTextMono,
                  ]}
                  selectable
                >
                  {activeModalText}
                </Text>
              </ScrollView>

              {/* Modal Footer */}
              <View style={styles.modalFooter}>
                <Pressable
                  onPress={() => handleCopyText(activeModalText)}
                  style={[styles.modalBtn, styles.modalBtnLime]}
                >
                  <MaterialIcons name="content-copy" size={16} color={C.accentLimeOnBg} />
                  <Text style={[styles.modalBtnText, { color: C.accentLimeOnBg }]}>Copy</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleShareText(activeModalText)}
                  style={[styles.modalBtn, styles.modalBtnOutline]}
                >
                  <MaterialIcons name="share" size={16} color={C.primary} />
                  <Text style={styles.modalBtnText}>Share</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    handleSaveModalFile(
                      activeModalText,
                      hasTimestamps ? detailFormat : 'plain',
                      selectedItem.url
                    )
                  }
                  style={[styles.modalBtn, styles.modalBtnOutline]}
                >
                  <MaterialIcons name="save-alt" size={16} color={C.accentLime} />
                  <Text style={[styles.modalBtnText, { color: C.accentLime }]}>
                    {hasTimestamps && detailFormat === 'srt' ? 'Save .srt' : 'Save .txt'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
        );
      })()}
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
  topBarTrash: { padding: 4 },

  headerSection: { padding: 16, paddingBottom: 10, gap: 12 },
  pageTitle: { fontSize: 28, fontWeight: '700', color: C.primary, letterSpacing: -0.5 },
  searchRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline,
    paddingHorizontal: 12, paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 14, color: C.onSurface, padding: 0 },

  listContent: { paddingHorizontal: 16, paddingBottom: 30, gap: 8 },

  historyCard: {
    backgroundColor: C.surfaceContainer, borderWidth: 1, borderColor: C.outline,
    padding: 12, gap: 8,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardSourceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, marginRight: 8 },
  sourceIconBox: {
    backgroundColor: C.surfaceContainerHigh, borderWidth: 1, borderColor: C.outline,
    padding: 3,
  },
  sourceLabel: { fontSize: 11, fontWeight: '600', color: C.secondary, letterSpacing: 0.3 },
  modelInline: { fontSize: 10, color: C.accentLime, fontWeight: '600', letterSpacing: 0.3 },
  cardHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  timeLabel: { fontSize: 10, color: C.muted },

  previewContainer: { position: 'relative' },
  cardPreview: { fontSize: 13, color: C.onSurface, lineHeight: 19, paddingRight: 22 },
  floatingCopy: {
    position: 'absolute', top: 0, right: 0,
    padding: 2,
  },

  emptyContainer: { alignItems: 'center', paddingVertical: 60, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: C.primary, marginTop: 12 },
  emptyDesc: { fontSize: 13, color: C.secondary, textAlign: 'center', lineHeight: 18, marginTop: 6 },

  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  modalContent: {
    backgroundColor: C.surfaceContainer, borderTopWidth: 1, borderTopColor: C.outline,
    height: '82%', paddingTop: 4,
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: C.outline,
  },
  modalHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  modalTitle: { fontSize: 15, fontWeight: '700', color: C.primary },
  modalBody: { flex: 1, paddingHorizontal: 16, paddingTop: 12 },
  modalMetaLabel: {
    fontSize: 9, fontWeight: '700', color: C.secondary,
    letterSpacing: 1.2, marginTop: 14, marginBottom: 4,
  },
  modalUrl: { fontSize: 12, color: C.accentLime, lineHeight: 17 },
  modalUrlRow: { flexDirection: 'row', alignItems: 'center' },
  modalMeta: { fontSize: 12, color: C.secondary },
  modalText: { fontSize: 14, color: C.onSurface, lineHeight: 22, marginBottom: 30 },
  modalTextMono: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 12,
    lineHeight: 19,
  },
  modalFooter: {
    flexDirection: 'row', padding: 16, gap: 10,
    borderTopWidth: 1, borderTopColor: C.outline,
  },
  modalBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingVertical: 12, gap: 6,
  },
  modalBtnLime: { backgroundColor: C.accentLime },
  modalBtnOutline: { borderWidth: 1, borderColor: C.outline },
  modalBtnText: { fontSize: 13, fontWeight: '700', color: C.primary },
});
