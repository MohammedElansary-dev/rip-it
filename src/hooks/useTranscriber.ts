import { addTranscription } from '@/db/db';
import { initEngine, transcribeChunkDetailed } from '@/services/sttEngine';
import { transcriberService } from '@/services/transcriber';
import { writeLog } from '@/utils/logger';
import { findModelById, isModelDownloaded } from '@/utils/models';
import { getSettings } from '@/utils/settings';
import { offsetWords, TranscriptWord } from '@/utils/subtitles';
import * as FileSystem from 'expo-file-system/legacy';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

export type TranscriberStatus =
  | 'idle'
  | 'initializing'
  | 'downloading'
  | 'transcribing'
  | 'finished'
  | 'error'
  | 'cancelled';

export interface UseTranscriberReturn {
  status: TranscriberStatus;
  isTranscribing: boolean;
  currentUrl: string;
  downloadProgress: number;
  downloadEta: string;
  transcriptionProgress: number;
  transcribedText: string;
  transcribedWords: TranscriptWord[];
  error: string;
  startTranscription: (url: string, modelId: string, language?: string) => Promise<void>;
  startLocalTranscription: (
    uri: string,
    displayName: string,
    modelId: string,
    language?: string
  ) => Promise<void>;
  stopTranscription: () => Promise<void>;
}

const CHUNK_SECONDS = 25;

export function useTranscriber(): UseTranscriberReturn {
  const [status, setStatus] = useState<TranscriberStatus>('idle');
  const [currentUrl, setCurrentUrl] = useState<string>('');
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [downloadEta, setDownloadEta] = useState<string>('');
  const [transcriptionProgress, setTranscriptionProgress] = useState<number>(0);
  const [transcribedText, setTranscribedText] = useState<string>('');
  const [transcribedWords, setTranscribedWords] = useState<TranscriptWord[]>([]);
  const [error, setError] = useState<string>('');

  const cancelledRef = useRef<boolean>(false);
  const lastModelIdRef = useRef<string>('whistle');
  const lastModelDisplayRef = useRef<string>('whistle');
  const lastLanguageRef = useRef<string>('auto');
  // Synchronous lock — flips to true before any await so rapid double-taps
  // are blocked even before React has re-rendered with the new status.
  const isStartingRef = useRef<boolean>(false);

  const isTranscribing =
    status === 'downloading' || status === 'transcribing' || status === 'initializing';

  const resetState = () => {
    setDownloadProgress(0);
    setDownloadEta('');
    setTranscriptionProgress(0);
  };

  const stopTranscription = async () => {
    try {
      await writeLog('stopTranscription requested', 'INFO');
      cancelledRef.current = true;
      transcriberService.stopTranscription();
      setStatus('cancelled');
    } catch (err: any) {
      console.error('Error stopping transcription:', err);
      await writeLog(`Error stopping transcription: ${err.message}`, 'ERROR');
    }
  };

  const beginJob = async (
    sourceIdentifier: string,
    modelId: string,
    language: string | undefined,
    launchNative: () => void
  ) => {
    if (isTranscribing || isStartingRef.current) return;
    isStartingRef.current = true;
    cancelledRef.current = false;

    setStatus('initializing');
    setCurrentUrl(sourceIdentifier);
    setTranscribedText('');
    setTranscribedWords([]);
    setError('');
    resetState();

    const currentSettings = await getSettings();
    const model = findModelById(modelId, currentSettings.customModels);
    const resolvedLang =
      language || (model?.requiresLanguage ? 'en' : 'auto');

    await writeLog(
      `Transcription requested for "${sourceIdentifier}" using model: "${model?.shortName ?? modelId}" (lang=${resolvedLang})`,
      'INFO'
    );

    try {
      if (Platform.OS !== 'web') {
        const downloaded = await isModelDownloaded(modelId, currentSettings.customModels);
        if (!downloaded) {
          throw new Error(
            `Model "${model?.shortName ?? modelId}" file is missing. Please re-import it in Settings.`
          );
        }

        await initEngine(modelId, resolvedLang);
        lastModelIdRef.current = modelId;
        lastModelDisplayRef.current = model?.bundled ? modelId : (model?.shortName ?? modelId);
        lastLanguageRef.current = resolvedLang;
      } else {
        lastModelIdRef.current = modelId;
        lastModelDisplayRef.current = model?.bundled ? modelId : (model?.shortName ?? modelId);
      }

      if (cancelledRef.current) {
        setStatus('cancelled');
        return;
      }

      setStatus('downloading');
      launchNative();
    } catch (err: any) {
      await writeLog(`startTranscription error: ${err.message}`, 'ERROR');
      setError(err.message || 'Failed to start transcription');
      setStatus('error');
    } finally {
      isStartingRef.current = false;
    }
  };

  const startTranscription = async (url: string, modelId: string, language?: string) => {
    await beginJob(url, modelId, language, () => {
      writeLog('Calling native module startTranscription...', 'INFO');
      transcriberService.startTranscription(url);
    });
  };

  const startLocalTranscription = async (
    uri: string,
    displayName: string,
    modelId: string,
    language?: string
  ) => {
    await beginJob(`local://${displayName}`, modelId, language, () => {
      writeLog(`Calling native module startLocalTranscription for "${displayName}"...`, 'INFO');
      transcriberService.startLocalTranscription(uri, displayName);
    });
  };

  useEffect(() => {
    const emitter = transcriberService;

    const progressSub = emitter.addListener('onDownloadProgress', (event: any) => {
      setDownloadProgress(Math.round(event.progress));
      setDownloadEta(event.eta || '');
    });

    const errorSub = emitter.addListener('onError', (event: any) => {
      const msg = event.error || 'An error occurred during download.';
      writeLog(`onError event from native module: "${msg}"`, 'ERROR');
      setError(msg);
      setStatus('error');
    });

    const cancelledSub = emitter.addListener('onCancelled', () => {
      writeLog('onCancelled event from native module', 'INFO');
      cancelledRef.current = true;
      setStatus('cancelled');
    });

    const completeSub = emitter.addListener('onDownloadComplete', async (event: any) => {
      const { audioFilePath, subtitleText } = event;
      await writeLog(
        `onDownloadComplete received. Subtitles: ${!!subtitleText}, Audio path: ${audioFilePath}`,
        'INFO'
      );

      let chunkPaths: string[] = [];

      try {
        if (cancelledRef.current) {
          setStatus('cancelled');
          return;
        }

        const settings = await getSettings();

        // Case A: Subtitles extracted directly (or web mock)
        if (subtitleText) {
          await writeLog('Processing extracted subtitles...', 'INFO');
          let finalResult = subtitleText.trim();
          if (settings.prefix) finalResult = `${settings.prefix}\n\n${finalResult}`;
          if (settings.suffix) finalResult = `${finalResult}\n\n${settings.suffix}`;

          const mockWords: TranscriptWord[] = Array.isArray(event.mockWords) ? event.mockWords : [];
          const wordsJson = mockWords.length > 0 ? JSON.stringify(mockWords) : null;

          setTranscribedWords(mockWords);
          setTranscribedText(finalResult);
          setStatus('finished');
          await addTranscription(currentUrl, finalResult, 'Subtitles', wordsJson);
          transcriberService.showFinishedNotification(finalResult);
          return;
        }

        // Case B: Audio downloaded -> split into <=25s WAV chunks -> run active STT engine
        if (!audioFilePath) {
          throw new Error('No audio file path or subtitle text returned.');
        }

        setStatus('transcribing');
        transcriberService.updateTranscriptionProgress(0);

        chunkPaths = await transcriberService.splitWavToChunks(audioFilePath, CHUNK_SECONDS);
        await writeLog(
          `Split audio into ${chunkPaths.length} chunk(s) (${CHUNK_SECONDS}s max) for ${lastModelIdRef.current}`,
          'INFO'
        );

        const parts: string[] = [];
        const allWords: TranscriptWord[] = [];
        for (let i = 0; i < chunkPaths.length; i++) {
          if (cancelledRef.current) {
            await writeLog('Transcription cancelled between chunks', 'INFO');
            setStatus('cancelled');
            return;
          }

          const piece = await transcribeChunkDetailed(chunkPaths[i]);
          if (piece.text) {
            parts.push(piece.text);
          }
          if (piece.words.length > 0) {
            allWords.push(...offsetWords(piece.words, i * CHUNK_SECONDS));
          }

          const progress = Math.round(((i + 1) / chunkPaths.length) * 100);
          setTranscriptionProgress(progress);
          transcriberService.updateTranscriptionProgress(progress);
        }

        if (cancelledRef.current) {
          setStatus('cancelled');
          return;
        }

        let rawText = parts.join(' ').replace(/\s+/g, ' ').trim();
        await writeLog(
          `Local STT finished. Text size: ${rawText.length} chars, timed words: ${allWords.length}`,
          'INFO'
        );
        if (settings.prefix) rawText = `${settings.prefix}\n\n${rawText}`;
        if (settings.suffix) rawText = `${rawText}\n\n${settings.suffix}`;

        const wordsJson = allWords.length > 0 ? JSON.stringify(allWords) : null;

        setTranscribedWords(allWords);
        setTranscribedText(rawText);
        setStatus('finished');

        await addTranscription(currentUrl, rawText, lastModelDisplayRef.current, wordsJson);
        transcriberService.showFinishedNotification(rawText);
      } catch (err: any) {
        await writeLog(`Transcription inference error: ${err.message}`, 'ERROR');
        setError(err.message || 'Transcription failed.');
        setStatus('error');
      } finally {
        // Delete all temporary chunk files and the original downloaded WAV
        const toDelete = new Set<string>(chunkPaths);
        if (audioFilePath) toDelete.add(audioFilePath);
        for (const p of toDelete) {
          try {
            const uri = p.startsWith('file://') ? p : `file://${p}`;
            await FileSystem.deleteAsync(uri, { idempotent: true });
          } catch (_) {}
        }
      }
    });

    return () => {
      progressSub.remove();
      errorSub.remove();
      cancelledSub.remove();
      completeSub.remove();
    };
  }, [currentUrl]);

  return {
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
  };
}
