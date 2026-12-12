import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

export interface SubtitleCue {
  index: number;
  start: number;
  end: number;
  text: string;
}

export type ExportFormat = 'plain' | 'srt' | 'timed';

const PAUSE_SPLIT_SEC = 0.75;
const MAX_CUE_SECONDS = 5.0;
const MAX_CUE_CHARS = 72;
const MIN_SENTENCE_CUE_CHARS = 20;
const MAX_LINE_CHARS = 42;

/**
 * Parses a Cactus transcription JSON payload (`{"text": "...", "words": [...]}`).
 * Falls back gracefully to plain text with an empty words array if JSON is malformed.
 */
export function parseCactusJson(rawJson: string): { text: string; words: TranscriptWord[] } {
  const trimmed = (rawJson ?? '').trim();
  if (!trimmed) {
    return { text: '', words: [] };
  }

  try {
    const parsed = JSON.parse(trimmed);
    const rawWords = Array.isArray(parsed?.words) ? parsed.words : [];
    const words: TranscriptWord[] = [];

    for (const item of rawWords) {
      if (!item || typeof item.word !== 'string') continue;
      const start = Number(item.start);
      const end = Number(item.end);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

      const cleanWord = item.word.replace(/\s+/g, ' ');
      if (!cleanWord.trim()) continue;

      const safeStart = Math.max(0, start);
      words.push({
        word: cleanWord,
        start: safeStart,
        end: Math.max(safeStart, end),
      });
    }

    const parsedText =
      typeof parsed?.text === 'string' && parsed.text.trim().length > 0
        ? parsed.text.trim()
        : joinWordTokens(words.map((w) => w.word));

    return { text: parsedText, words };
  } catch {
    return { text: trimmed, words: [] };
  }
}

/**
 * Offsets every word timestamp by [offsetSeconds] so multi-chunk audio aligns continuously.
 */
export function offsetWords(words: TranscriptWord[], offsetSeconds: number): TranscriptWord[] {
  if (!offsetSeconds) return words.map((w) => ({ ...w }));
  return words.map((w) => {
    const start = Math.max(0, Number((w.start + offsetSeconds).toFixed(3)));
    const end = Math.max(start, Number((w.end + offsetSeconds).toFixed(3)));
    return { word: w.word, start, end };
  });
}

/**
 * Safely parses stored `words_json` from SQLite; returns [] for legacy rows or bad JSON.
 */
export function parseStoredWords(wordsJson?: string | null): TranscriptWord[] {
  if (!wordsJson) return [];
  try {
    const parsed = JSON.parse(wordsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (w): w is TranscriptWord =>
        !!w &&
        typeof w.word === 'string' &&
        typeof w.start === 'number' &&
        typeof w.end === 'number' &&
        Number.isFinite(w.start) &&
        Number.isFinite(w.end)
    );
  } catch {
    return [];
  }
}

/**
 * Formats seconds as SubRip timestamp `HH:MM:SS,mmm`.
 */
export function formatSrtTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hr = Math.floor(totalMin / 60);

  return (
    `${String(hr).padStart(2, '0')}:` +
    `${String(min).padStart(2, '0')}:` +
    `${String(sec).padStart(2, '0')},` +
    `${String(ms).padStart(3, '0')}`
  );
}

/**
 * Formats seconds as compact bracket timestamp `[MM:SS]` or `[H:MM:SS]`.
 */
export function formatBracketTimestamp(seconds: number): string {
  const totalSec = Math.max(0, Math.floor(seconds));
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hr = Math.floor(totalMin / 60);

  if (hr > 0) {
    return `[${hr}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}]`;
  }
  return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}]`;
}

/**
 * Joins word/subword tokens cleanly without inserting spaces before punctuation.
 */
export function joinWordTokens(tokens: string[]): string {
  let out = '';
  for (const raw of tokens) {
    const token = raw.trim();
    if (!token) continue;
    if (!out) {
      out = token;
      continue;
    }
    const isPunctuation = /^[,.;:!?%)\]]|^'(?:s|t|re|ve|ll|d|m)\b/i.test(token);
    out += isPunctuation ? token : ` ${token}`;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Wraps a cue line onto at most 2 balanced lines for clean SRT subtitle display.
 */
export function wrapSubtitleLines(text: string, maxLineChars = MAX_LINE_CHARS): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLineChars) return clean;

  const mid = Math.floor(clean.length / 2);
  let bestIdx = -1;
  let bestDist = Infinity;

  for (let i = 0; i < clean.length; i++) {
    if (clean[i] === ' ') {
      const dist = Math.abs(i - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
  }

  if (bestIdx <= 0 || bestIdx >= clean.length - 1) return clean;
  return `${clean.slice(0, bestIdx).trim()}\n${clean.slice(bestIdx + 1).trim()}`;
}

/**
 * Groups timed words into readable subtitle cues aligned to speech pauses and punctuation.
 */
export function buildSubtitleCues(words: TranscriptWord[]): SubtitleCue[] {
  if (!words.length) return [];

  const cues: SubtitleCue[] = [];
  let bucket: TranscriptWord[] = [];

  const flushBucket = () => {
    if (!bucket.length) return;
    const text = joinWordTokens(bucket.map((w) => w.word));
    if (text) {
      const start = bucket[0].start;
      const rawEnd = bucket[bucket.length - 1].end;
      const end = rawEnd > start ? rawEnd : Number((start + 0.2).toFixed(3));
      cues.push({
        index: cues.length + 1,
        start,
        end,
        text,
      });
    }
    bucket = [];
  };

  for (const word of words) {
    if (bucket.length === 0) {
      bucket.push(word);
      continue;
    }

    const prev = bucket[bucket.length - 1];
    const cueStart = bucket[0].start;
    const currentText = joinWordTokens(bucket.map((w) => w.word));
    const projectedText = joinWordTokens([...bucket.map((w) => w.word), word.word]);

    const gap = word.start - prev.end;
    const projectedDuration = word.end - cueStart;
    const endedSentence = /[.!?]["')\]]*$/.test(currentText);

    const shouldSplit =
      gap >= PAUSE_SPLIT_SEC ||
      projectedText.length > MAX_CUE_CHARS ||
      projectedDuration > MAX_CUE_SECONDS ||
      (endedSentence && currentText.length >= MIN_SENTENCE_CUE_CHARS);

    if (shouldSplit) {
      flushBucket();
    }
    bucket.push(word);
  }

  flushBucket();
  return cues;
}

/**
 * Formats word timestamps as standard SubRip (.srt) subtitles (no prompt prefix/suffix).
 */
export function formatAsSrt(words: TranscriptWord[]): string {
  const cues = buildSubtitleCues(words);
  if (!cues.length) return '';

  return cues
    .map(
      (cue) =>
        `${cue.index}\n` +
        `${formatSrtTimestamp(cue.start)} --> ${formatSrtTimestamp(cue.end)}\n` +
        `${wrapSubtitleLines(cue.text)}`
    )
    .join('\n\n');
}

/**
 * Strips the internal `local://` prefix for user-facing display.
 */
export function formatSourceDisplay(source?: string): string {
  const trimmed = (source ?? '').trim();
  return trimmed.startsWith('local://') ? trimmed.slice('local://'.length) : trimmed;
}

/**
 * Formats word timestamps as citeable `[MM:SS]` lines paired with the source URL/file and optional prompt wrapper.
 */
export function formatAsTimed(
  words: TranscriptWord[],
  url?: string,
  prefix?: string,
  suffix?: string
): string {
  const cues = buildSubtitleCues(words);
  if (!cues.length) return '';

  const lines = cues.map((cue) => `${formatBracketTimestamp(cue.start)} ${cue.text}`).join('\n');
  const cleanSource = formatSourceDisplay(url);
  const body = cleanSource ? `Source: ${cleanSource}\n\n${lines}` : lines;

  const sections: string[] = [];
  if (prefix?.trim()) sections.push(prefix.trim());
  sections.push(body);
  if (suffix?.trim()) sections.push(suffix.trim());
  return sections.join('\n\n');
}

/**
 * Builds a clean filename for Plain (`.txt`), Timed (`_timed.txt`), or SubRip (`.srt`) exports.
 */
export function buildExportFileName(url?: string, format: ExportFormat = 'plain'): string {
  const raw = (url ?? '').trim();
  const ext = format === 'srt' ? 'srt' : 'txt';
  const suffix = format === 'timed' ? '_timed' : '';

  if (raw.startsWith('local://')) {
    const fileName = raw.slice('local://'.length);
    const stem = fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return `${stem || 'rip-it'}${suffix}.${ext}`;
  }

  const stamp = new Date().toISOString().slice(0, 10);
  try {
    const match = raw.match(/^https?:\/\/(?:www\.)?([^./]+)/i);
    const domain = match?.[1]?.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'rip-it';
    return `${domain}-${stamp}${suffix}.${ext}`;
  } catch {
    return `rip-it-${stamp}${suffix}.${ext}`;
  }
}

/**
 * Builds a clean `.srt` filename stem from a source URL, local filename, or current date.
 */
export function buildSrtFileName(url?: string): string {
  return buildExportFileName(url, 'srt');
}

/**
 * Saves `.srt` or `.txt` content via Android Storage Access Framework (or browser download on web).
 */
export async function saveExportFile(
  content: string,
  format: ExportFormat,
  url?: string
): Promise<'saved' | 'cancelled'> {
  const fileName = buildExportFileName(url, format);
  const primaryMime = format === 'srt' ? 'application/x-subrip' : 'text/plain';

  if (Platform.OS === 'web') {
    if (typeof document !== 'undefined') {
      const blob = new Blob([content], { type: `${primaryMime};charset=utf-8` });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(href);
      return 'saved';
    }
    return 'cancelled';
  }

  const perms = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!perms.granted || !perms.directoryUri) {
    return 'cancelled';
  }

  let fileUri: string;
  try {
    fileUri = await FileSystem.StorageAccessFramework.createFileAsync(
      perms.directoryUri,
      fileName,
      primaryMime
    );
  } catch {
    fileUri = await FileSystem.StorageAccessFramework.createFileAsync(
      perms.directoryUri,
      fileName,
      'application/octet-stream'
    );
  }

  await FileSystem.writeAsStringAsync(fileUri, content, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  return 'saved';
}

/**
 * Saves `.srt` subtitle content via Android Storage Access Framework (or browser download on web).
 */
export async function saveSrtFile(
  srtContent: string,
  url?: string
): Promise<'saved' | 'cancelled'> {
  return saveExportFile(srtContent, 'srt', url);
}
