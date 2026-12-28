import type {
  AppSettings,
  AudioCue,
  AudioEngineId,
  Book,
  Chapter,
  PlaybackSnapshot,
  SleepTimerMode,
  SpeechChunk,
} from '../../types/rawi';
import { db, saveProgress } from '../db/database';
import { isArabicChunk } from '../text/direction';
import {
  buildCloudChunkGroupByWords,
  estimateWordHighlightRange,
  getFallbackToastMessage,
  getGeminiModelShortLabel,
  processBreathMarkers,
  resolveFallbackOrder,
  type EngineErrorReason,
} from './audioEngine';
import { getCloudChunkWordTarget } from './cloudTextPrep';
import {
  analyzeWavEnvelope,
  buildAlignedWordTimings,
  findAlignedWordAtTime,
  type AlignedWordTiming,
} from './wavAligner';
import {
  dismissMediaNotification,
  updateMediaNotification,
} from '../media/mediaService';
import { CloudTtsError, setLastCloudError, synthesizeCloudAudio } from './cloudTtsClient';
import {
  getSilmaChunkWordTarget,
  setLastSilmaError,
  SilmaTtsError,
  synthesizeSilmaAudio,
} from './silmaTtsClient';
import { getCloudApiKey, hasCloudApiKey } from './secretStore';
import {
  chunkChapterParagraphs,
  mapSpokenRangeToVerbatim,
} from './speechChunker';
import {
  createDefaultTtsAdapter,
  type TtsAdapter,
  type TtsVoiceInfo,
} from './ttsAdapter';

type SnapshotListener = (snap: PlaybackSnapshot) => void;

function detailFromEnded(dur: number, mime: string): string {
  return `توقف تشغيل المقطع مبكراً (المدة ${dur.toFixed(1)}s · ${mime || 'audio'}). تحقّق من آخر خطأ في الإعدادات المتقدّمة.`;
}

const INITIAL_SNAPSHOT: PlaybackSnapshot = {
  status: 'idle',
  bookId: null,
  mode: 'tts',
  activeEngine: 'system',
  fallbackNotice: null,
  chapterIndex: 0,
  chunkIndex: 0,
  wordRange: null,
  cueIndex: -1,
  audioTimeSec: 0,
  audioDurationSec: 0,
  rate: 1.0,
  pitch: 1.0,
  sleepTimerMode: null,
  sleepTimerEndsAt: null,
  errorMessage: null,
  supportsWordBoundary: false,
};

export class PlaybackController {
  private adapter: TtsAdapter;
  private listeners = new Set<SnapshotListener>();
  private snapshot: PlaybackSnapshot = { ...INITIAL_SNAPSHOT };

  private book: Book | null = null;
  private chapters: Chapter[] = [];
  private chunksByChapter = new Map<number, SpeechChunk[]>();
  private settings: AppSettings | null = null;

  private pauseTimeoutId: number | null = null;
  private sleepIntervalId: number | null = null;
  /** Monotonic token guarding against stale onEnd/onError after rate change or seek */
  private utteranceGen = 0;

  private audioEl: HTMLAudioElement | null = null;
  private audioObjectUrl: string | null = null;
  private cloudAudioEl: HTMLAudioElement | null = null;
  private cloudAudioObjectUrl: string | null = null;
  private cloudAbortController: AbortController | null = null;
  /** Monotonic session ID preventing ANY overlap or stale async callback across engines */
  private playbackSessionId = 0;
  private activeCloudGroupEndIndex: number | null = null;
  private modelCooldownUntil = new Map<string, number>();
  private lastPlayTriggerAt = 0;
  private lastSavedAudioSec = -1;
  private lastWordPersistAt = 0;
  private currentWordText = '';
  private currentWordIndexInSentence = 0;
  private currentCloudAudioOffsetSec = 0;
  private pendingSeekOffsetSec: number | null = null;
  private cloudAlignTimings: AlignedWordTiming[] = [];
  private cloudSyncTimerId: number | null = null;
  private fallbackListener: ((msg: string) => void) | null = null;
  private lifecycleBound = false;

  private stopCloudSyncTimer(): void {
    if (this.cloudSyncTimerId !== null) {
      window.clearInterval(this.cloudSyncTimerId);
      this.cloudSyncTimerId = null;
    }
  }

  private syncMediaNotification(isPlaying: boolean): void {
    if (!this.book) {
      void dismissMediaNotification();
      return;
    }
    const ch = this.chapters[this.snapshot.chapterIndex];
    void updateMediaNotification(
      this.book.title,
      ch?.title || this.book.author || 'راوي',
      isPlaying,
    );
  }

  private bindLifecycleFlush(): void {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;
    const flush = () => {
      if (this.book && this.snapshot.status === 'playing') {
        this.persistProgress();
      }
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  private isModelOnCooldown(modelId: string): boolean {
    const until = this.modelCooldownUntil.get(modelId) || 0;
    return Date.now() < until;
  }

  private markModelCooldown(modelId: string, durationMs: number): void {
    this.modelCooldownUntil.set(modelId, Date.now() + durationMs);
  }

  private getGeminiCandidateModels(primaryModel: string): string[] {
    const candidates = [primaryModel];
    if (this.settings?.cloudConfig.autoModelFallbackOn429 !== false) {
      // Only cycle between verified active Gemini TTS models (never unavailable preview IDs)
      if (!candidates.includes('gemini-3.8-flash-lite-tts')) {
        candidates.push('gemini-3.8-flash-lite-tts');
      }
    }
    return candidates;
  }

  /**
   * Single barrier invoked before every new chunk starts and before every fallback switch.
   * Aborts active cloud fetches, detaches HTML5 <audio> listeners, revokes ObjectURLs,
   * and calls native Android / Web Speech TTS stop().
   */
  private stopAllEngines(): void {
    this.clearTimers();
    this.stopCloudSyncTimer();
    this.disposeCloudAudio();
    this.adapter.stop();
  }

  setFallbackListener(listener: ((msg: string) => void) | null): void {
    this.fallbackListener = listener;
  }

  private emitFallbackNotice(msg: string): void {
    this.update({ fallbackNotice: msg });
    this.fallbackListener?.(msg);
  }

  constructor(adapter?: TtsAdapter) {
    this.adapter = adapter || createDefaultTtsAdapter();
    this.bindLifecycleFlush();
    this.adapter.setEvents({
      onStart: (token) => {
        if (token !== undefined && token !== this.utteranceGen) return;
        if (this.snapshot.status === 'loading') {
          this.update({ status: 'playing', errorMessage: null });
        }
      },
      onRange: (start, end, token) => {
        if (token !== undefined && token !== this.utteranceGen) return;
        const chunk = this.getCurrentChunk();
        if (!chunk) return;
        const verbatimRange = mapSpokenRangeToVerbatim(chunk, start, end);
        this.currentWordText = chunk.text
          .slice(verbatimRange.start, verbatimRange.end)
          .trim();
        this.currentWordIndexInSentence = chunk.text
          .slice(0, verbatimRange.start)
          .trim()
          ? chunk.text.slice(0, verbatimRange.start).trim().split(/\s+/).length
          : 0;
        this.update({
          wordRange: verbatimRange,
          supportsWordBoundary: true,
        });
        const now = Date.now();
        if (now - this.lastWordPersistAt >= 500) {
          this.lastWordPersistAt = now;
          this.persistProgress();
        }
      },
      onEnd: (token) => {
        if (token !== undefined && token !== this.utteranceGen) return;
        if (this.snapshot.status !== 'playing') return;
        this.scheduleNextChunkAfterPause();
      },
      onError: (message, token) => {
        if (token !== undefined && token !== this.utteranceGen) return;
        // Stop cleanly and surface honest error — never silently skip muted sentences!
        this.clearTimers();
        this.update({
          status: 'error',
          wordRange: null,
          errorMessage: message,
        });
      },
    });
  }

  getAdapter(): TtsAdapter {
    return this.adapter;
  }

  async getVoices(): Promise<TtsVoiceInfo[]> {
    return this.adapter.getVoices();
  }

  getSnapshot(): PlaybackSnapshot {
    return this.snapshot;
  }

  getCurrentBook(): Book | null {
    return this.book;
  }

  getCurrentChapters(): Chapter[] {
    return this.chapters;
  }

  getChunksForChapter(chapterIndex: number): SpeechChunk[] {
    if (this.chunksByChapter.has(chapterIndex)) {
      return this.chunksByChapter.get(chapterIndex) || [];
    }
    const chapter = this.chapters[chapterIndex];
    if (!chapter || !this.settings) return [];
    const built = chunkChapterParagraphs(chapterIndex, chapter.paragraphs, {
      pauseProfile: this.settings.pauseProfile,
      stripTatweelForTts: this.settings.stripTatweelForTts,
      stripDiacriticsForTts: this.settings.stripDiacriticsForTts,
    });
    this.chunksByChapter.set(chapterIndex, built);
    return built;
  }

  getCurrentChunk(): SpeechChunk | null {
    const chunks = this.getChunksForChapter(this.snapshot.chapterIndex);
    return chunks[this.snapshot.chunkIndex] || null;
  }

  getCurrentCues(): AudioCue[] {
    const ch = this.chapters[0];
    return ch?.cues || [];
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn(this.snapshot));
  }

  private update(patch: Partial<PlaybackSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.emit();
  }

  applySettings(settings: AppSettings): void {
    const chunkOptsChanged =
      !this.settings ||
      this.settings.pauseProfile !== settings.pauseProfile ||
      this.settings.stripTatweelForTts !== settings.stripTatweelForTts ||
      this.settings.stripDiacriticsForTts !== settings.stripDiacriticsForTts;

    this.settings = settings;
    if (chunkOptsChanged) {
      this.chunksByChapter.clear();
    }

    if (this.audioEl) {
      this.audioEl.playbackRate = Math.max(0.6, Math.min(2.0, settings.ttsRate));
    }
    if (this.cloudAudioEl) {
      this.cloudAudioEl.playbackRate = Math.max(0.6, Math.min(2.0, settings.ttsRate));
    }

    this.update({
      activeEngine: settings.audioEngine,
      rate: settings.ttsRate,
      pitch: settings.ttsPitch,
    });
  }

  async loadBook(
    book: Book,
    chapters: Chapter[],
    settings: AppSettings,
    initial?: { chapterIndex?: number; chunkIndex?: number; audioTimeSec?: number },
  ): Promise<void> {
    const isSameBook = this.book?.id === book.id;
    this.settings = settings;
    this.book = book;
    this.chapters = chapters;

    if (!isSameBook) {
      this.stop();
      this.disposeAudio();
      this.chunksByChapter.clear();
    }

    const mode: 'tts' | 'audio' = book.kind === 'audio' ? 'audio' : 'tts';
    const chapterIndex = Math.max(
      0,
      Math.min(
        initial?.chapterIndex ?? (isSameBook ? this.snapshot.chapterIndex : 0),
        Math.max(0, chapters.length - 1),
      ),
    );
    const chunks = mode === 'tts' ? this.getChunksForChapter(chapterIndex) : [];
    const chunkIndex = Math.max(
      0,
      Math.min(
        initial?.chunkIndex ?? (isSameBook ? this.snapshot.chunkIndex : 0),
        Math.max(0, chunks.length - 1),
      ),
    );

    const audioTimeSec = initial?.audioTimeSec ?? (isSameBook ? this.snapshot.audioTimeSec : 0);
    let audioDurationSec = book.audioDurationSec || 0;

    if (mode === 'audio' && !this.audioEl) {
      const record = await db.audioBlobs.get(book.id);
      if (record?.blob) {
        this.attachAudioBlob(record.blob, audioTimeSec);
        if (record.durationSec) audioDurationSec = record.durationSec;
      } else {
        this.update({
          bookId: book.id,
          mode,
          status: 'error',
          errorMessage: 'ملف الصوت المحلي غير موجود في ذاكرة المتصفح.',
        });
        return;
      }
    }

    const cues = mode === 'audio' ? this.getCurrentCues() : [];
    const cueIndex = mode === 'audio' ? this.findCueIndex(cues, audioTimeSec * 1000) : -1;

    this.update({
      bookId: book.id,
      mode,
      chapterIndex,
      chunkIndex,
      cueIndex,
      audioTimeSec,
      audioDurationSec,
      wordRange: null,
      rate: settings.ttsRate,
      pitch: settings.ttsPitch,
      errorMessage: null,
      status: isSameBook ? this.snapshot.status : 'idle',
    });
  }

  private attachAudioBlob(blob: Blob, startSec: number): void {
    this.disposeAudio();
    const url = URL.createObjectURL(blob);
    this.audioObjectUrl = url;
    const audio = new Audio(url);
    audio.preload = 'metadata';
    audio.playbackRate = Math.max(0.6, Math.min(2.0, this.snapshot.rate));

    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        if (startSec > 0 && startSec < audio.duration) {
          audio.currentTime = startSec;
        }
        this.update({ audioDurationSec: audio.duration });
        if (this.book && !this.book.audioDurationSec) {
          void db.books.update(this.book.id, { audioDurationSec: audio.duration });
        }
      }
    });

    audio.addEventListener('timeupdate', () => {
      const t = audio.currentTime || 0;
      const cues = this.getCurrentCues();
      const cueIndex = cues.length > 0 ? this.findCueIndex(cues, t * 1000) : -1;
      this.update({
        audioTimeSec: t,
        audioDurationSec: Number.isFinite(audio.duration) ? audio.duration : this.snapshot.audioDurationSec,
        cueIndex,
      });
      if (Math.abs(t - this.lastSavedAudioSec) >= 3) {
        this.lastSavedAudioSec = t;
        this.persistProgress();
      }
    });

    audio.addEventListener('ended', () => {
      this.update({ status: 'paused', audioTimeSec: audio.duration || this.snapshot.audioTimeSec });
      this.persistProgress(100);
    });

    audio.addEventListener('error', () => {
      this.update({
        status: 'error',
        errorMessage: 'تعذّر تشغيل هذا الملف الصوتي في المتصفح الحالي.',
      });
    });

    this.audioEl = audio;
  }

  private findCueIndex(cues: AudioCue[], timeMs: number): number {
    if (cues.length === 0) return -1;
    for (let i = 0; i < cues.length; i += 1) {
      if (timeMs >= cues[i].startMs && timeMs <= cues[i].endMs) {
        return i;
      }
      if (timeMs < cues[i].startMs) {
        return Math.max(0, i - 1);
      }
    }
    return cues.length - 1;
  }

  play(): void {
    if (!this.book) return;
    this.clearTimers();

    if (this.snapshot.mode === 'audio') {
      if (!this.audioEl) {
        this.update({ status: 'error', errorMessage: 'الملف الصوتي غير جاهز للتشغيل.' });
        return;
      }
      this.audioEl.playbackRate = this.snapshot.rate;
      void this.audioEl
        .play()
        .then(() => {
          this.update({ status: 'playing', errorMessage: null });
          this.ensureSleepTicker();
        })
        .catch(() => {
          this.update({
            status: 'error',
            errorMessage: 'اضغط تشغيل مرة أخرى للسماح بالصوت في المتصفح.',
          });
        });
      return;
    }

    const chunk = this.getCurrentChunk();
    if (!chunk) {
      this.update({ status: 'idle', wordRange: null });
      return;
    }

    const now = Date.now();
    // Prevent duplicate rapid clicks / double initialization from Reader "استمع من هنا"
    if (now - this.lastPlayTriggerAt < 120 && this.snapshot.status === 'playing') {
      return;
    }
    this.lastPlayTriggerAt = now;

    this.update({ status: 'playing', wordRange: null, errorMessage: null });
    this.ensureSleepTicker();
    this.speakCurrentChunk(chunk);
  }

  private speakCurrentChunk(chunk: SpeechChunk): void {
    if (!this.book || !this.settings) return;
    this.playbackSessionId += 1;
    this.utteranceGen += 1;
    const sessionId = this.playbackSessionId;
    const token = this.utteranceGen;
    this.activeCloudGroupEndIndex = null;

    // Single-channel barrier before starting any engine
    this.stopAllEngines();

    const preparedText = processBreathMarkers(
      chunk.spokenText,
      this.settings.pauseProfile,
    );
    const preferredLang: 'ar' | 'en' = isArabicChunk(preparedText) ? 'ar' : 'en';
    const preferredEngine: AudioEngineId = this.settings.audioEngine || 'silma_tts';
    const isGemini = this.settings.cloudConfig.preset === 'gemini';
    const primaryModel = this.settings.cloudConfig.modelId || 'gemini-3.8-flash-tts';

    // Choose first non-cooldown model in the Gemini fallback chain
    const modelCandidates = isGemini
      ? this.getGeminiCandidateModels(primaryModel).filter((m) => !this.isModelOnCooldown(m))
      : [primaryModel];
    const allCloudOnCooldown =
      preferredEngine === 'cloud_byok' && isGemini && modelCandidates.length === 0;
    const allowGeminiFallback =
      preferredEngine === 'silma_tts' &&
      Boolean(this.settings.silmaConfig?.allowCloudFallback) &&
      hasCloudApiKey();

    const order = this.settings.enableEngineFallback
      ? resolveFallbackOrder(preferredEngine, {
          silma_tts: true,
          system: true,
          neural_local: false,
          cloud_byok:
            preferredEngine === 'cloud_byok'
              ? hasCloudApiKey() && !allCloudOnCooldown
              : allowGeminiFallback,
        })
      : [preferredEngine];

    const chosenEngine = order[0] || 'system';

    if (chosenEngine !== preferredEngine) {
      const reason: EngineErrorReason = allCloudOnCooldown
        ? 'quota'
        : preferredEngine === 'cloud_byok'
        ? 'unauthorized'
        : 'neural_unavailable';
      const msg = getFallbackToastMessage(
        preferredEngine,
        chosenEngine,
        reason,
        allCloudOnCooldown ? 429 : undefined,
      );
      this.emitFallbackNotice(msg);
    }

    this.update({ activeEngine: chosenEngine });

    if (chosenEngine === 'silma_tts') {
      const allChunks = this.getChunksForChapter(this.snapshot.chapterIndex);
      const targetWords = getSilmaChunkWordTarget(
        this.settings.silmaConfig?.chunkSizeMode,
      );
      const group = buildCloudChunkGroupByWords(
        allChunks,
        this.snapshot.chunkIndex,
        targetWords,
      );
      this.activeCloudGroupEndIndex = group.endIndex;
      const groupText = processBreathMarkers(
        group.combinedText || chunk.spokenText,
        this.settings.pauseProfile,
      );
      const startSeek = this.pendingSeekOffsetSec;
      this.pendingSeekOffsetSec = null;
      void this.speakWithSilma(
        chunk,
        groupText,
        group.startIndex,
        group.endIndex,
        token,
        sessionId,
        startSeek,
      );
      return;
    }

    if (chosenEngine === 'cloud_byok') {
      const allChunks = this.getChunksForChapter(this.snapshot.chapterIndex);
      const targetWords = getCloudChunkWordTarget(
        this.settings.cloudConfig.chunkSizeMode,
      );
      const group = buildCloudChunkGroupByWords(
        allChunks,
        this.snapshot.chunkIndex,
        targetWords,
      );
      this.activeCloudGroupEndIndex = group.endIndex;
      const groupText = processBreathMarkers(
        group.combinedText || chunk.spokenText,
        this.settings.pauseProfile,
      );
      const startSeek = this.pendingSeekOffsetSec;
      this.pendingSeekOffsetSec = null;
      void this.speakWithCloud(
        chunk,
        groupText,
        group.startIndex,
        group.endIndex,
        token,
        sessionId,
        modelCandidates,
        startSeek,
      );
      return;
    }

    if (chosenEngine === 'neural_local') {
      this.update({
        status: 'error',
        wordRange: null,
        errorMessage:
          'الحزمة العصبية المحلّية غير جاهزة للتشغيل على هذا الجهاز حالياً.',
      });
      return;
    }

    this.adapter.speak({
      text: preparedText,
      lang: preferredLang,
      voiceName: this.settings.ttsVoiceName || undefined,
      rate: this.snapshot.rate,
      pitch: this.snapshot.pitch,
      token,
    });
  }

  private prefetchNextSilmaGroup(afterChunkIndex: number): void {
    if (!this.settings || this.settings.audioEngine !== 'silma_tts') return;
    const allChunks = this.getChunksForChapter(this.snapshot.chapterIndex);
    const nextStart = afterChunkIndex + 1;
    if (nextStart >= allChunks.length) return;
    const targetWords = getSilmaChunkWordTarget(
      this.settings.silmaConfig?.chunkSizeMode,
    );
    const nextGroup = buildCloudChunkGroupByWords(allChunks, nextStart, targetWords);
    if (!nextGroup.combinedText) return;
    const prepared = processBreathMarkers(
      nextGroup.combinedText,
      this.settings.pauseProfile,
    );
    void synthesizeSilmaAudio({
      silmaConfig: this.settings.silmaConfig,
      cloudPrepConfig: this.settings.cloudConfig,
      text: prepared,
    }).catch(() => {
      // Prefetch errors are silent
    });
  }

  private async speakWithSilma(
    firstChunk: SpeechChunk,
    preparedText: string,
    groupStartIdx: number,
    groupEndIdx: number,
    token: number,
    sessionId: number,
    initialSeekSec: number | null = null,
  ): Promise<void> {
    if (!this.settings) return;
    const controller = new AbortController();
    this.cloudAbortController = controller;
    this.update({ status: 'loading', errorMessage: null });

    let handled = false;
    const isStale = () =>
      handled || token !== this.utteranceGen || sessionId !== this.playbackSessionId;

    const triggerFallback = (reason: EngineErrorReason, status?: number, fallbackMsg?: string) => {
      if (isStale()) return;
      handled = true;

      if (this.settings?.enableEngineFallback) {
        const allowCloud =
          Boolean(this.settings.silmaConfig?.allowCloudFallback) && hasCloudApiKey();
        this.playbackSessionId += 1;
        this.utteranceGen += 1;
        const nextSession = this.playbackSessionId;
        const nextToken = this.utteranceGen;
        this.activeCloudGroupEndIndex = null;
        this.stopAllEngines();

        const targetEngine: AudioEngineId = allowCloud ? 'cloud_byok' : 'system';
        this.emitFallbackNotice(
          getFallbackToastMessage('silma_tts', targetEngine, reason, status),
        );
        this.update({
          activeEngine: targetEngine,
          status: 'playing',
          errorMessage: null,
        });

        if (allowCloud) {
          void this.speakWithCloud(
            firstChunk,
            preparedText,
            groupStartIdx,
            groupEndIdx,
            nextToken,
            nextSession,
            this.getGeminiCandidateModels(this.settings.cloudConfig.modelId),
            initialSeekSec,
          );
          return;
        }

        const singleText = processBreathMarkers(
          firstChunk.spokenText,
          this.settings.pauseProfile,
        );
        this.adapter.speak({
          text: singleText,
          lang: isArabicChunk(singleText) ? 'ar' : 'en',
          voiceName: this.settings.ttsVoiceName || undefined,
          rate: this.snapshot.rate,
          pitch: this.snapshot.pitch,
          token: nextToken,
        });
      } else {
        this.stopAllEngines();
        this.update({
          status: 'error',
          wordRange: null,
          errorMessage: fallbackMsg || 'تعذّر تشغيل SILMA TTS.',
        });
      }
    };

    try {
      const synthResult = await synthesizeSilmaAudio({
        silmaConfig: this.settings.silmaConfig,
        cloudPrepConfig: this.settings.cloudConfig,
        text: preparedText,
        signal: controller.signal,
      });
      if (isStale()) return;

      const url = URL.createObjectURL(synthResult.blob);
      this.cloudAudioObjectUrl = url;
      const audio = new Audio(url);
      this.cloudAudioEl = audio;
      audio.playbackRate = Math.max(0.6, Math.min(2.0, this.snapshot.rate));

      const groupCount = Math.max(1, groupEndIdx - groupStartIdx + 1);
      const groupChunks = this.getChunksForChapter(this.snapshot.chapterIndex);

      // Local WAV envelope alignment (falls back gracefully for MP3/OGG)
      this.cloudAlignTimings = [];
      try {
        const buf = await synthResult.blob.arrayBuffer();
        const env = analyzeWavEnvelope(buf);
        if (env) {
          const sentList = [];
          for (let s = groupStartIdx; s <= groupEndIdx; s += 1) {
            const c = groupChunks[s];
            if (c) sentList.push({ sentenceIndex: s, text: c.text });
          }
          this.cloudAlignTimings = buildAlignedWordTimings(sentList, env);
        }
      } catch {
        this.cloudAlignTimings = [];
      }
      if (isStale()) return;

      if (initialSeekSec !== null && initialSeekSec > 0.3) {
        audio.addEventListener(
          'loadedmetadata',
          () => {
            if (isStale()) return;
            audio.currentTime = Math.max(
              0,
              Math.min(initialSeekSec - 0.3, (audio.duration || initialSeekSec) - 0.1),
            );
          },
          { once: true },
        );
      }

      let prefetchTriggered = false;
      const updateHighlightTick = () => {
        if (isStale()) return;
        const curTime = audio.currentTime || 0;
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        this.currentCloudAudioOffsetSec = curTime;
        const syncOffset = this.settings?.syncOffsetSec ?? 0;

        if (!prefetchTriggered && (curTime >= 10 || (dur > 0 && dur - curTime < 25))) {
          prefetchTriggered = true;
          this.prefetchNextSilmaGroup(groupEndIdx);
        }

        if (this.cloudAlignTimings.length > 0) {
          const aligned = findAlignedWordAtTime(this.cloudAlignTimings, curTime, syncOffset);
          if (aligned) {
            this.currentWordText = aligned.word;
            this.currentWordIndexInSentence = aligned.wordIndex;
            this.update({
              chunkIndex: aligned.sentenceIndex,
              wordRange:
                this.settings?.highlightMode === 'sentence'
                  ? null
                  : { start: aligned.charStart, end: aligned.charEnd },
              supportsWordBoundary: true,
            });
            const now = Date.now();
            if (now - this.lastWordPersistAt >= 500) {
              this.lastWordPersistAt = now;
              this.persistProgress();
            }
            return;
          }
        }

        if (dur > 0) {
          const progress = Math.max(0, Math.min(1, curTime / dur));
          const subIdx = Math.min(groupCount - 1, Math.floor(progress * groupCount));
          const displayChunkIdx = groupStartIdx + subIdx;
          const activeChunk = groupChunks[displayChunkIdx] || firstChunk;
          const localProgress = Math.max(0, Math.min(1, progress * groupCount - subIdx));
          const est = estimateWordHighlightRange(activeChunk.text, localProgress);
          if (est) {
            this.currentWordText = activeChunk.text.slice(est.start, est.end).trim();
          }
          this.update({
            chunkIndex: displayChunkIdx,
            wordRange: this.settings?.highlightMode === 'sentence' ? null : est,
            supportsWordBoundary: false,
          });
        }
      };

      audio.ontimeupdate = updateHighlightTick;
      this.stopCloudSyncTimer();
      this.cloudSyncTimerId = window.setInterval(updateHighlightTick, 75);

      audio.onended = () => {
        if (isStale()) return;
        handled = true;
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        const endedEarly = dur > 1.5 && audio.currentTime < 0.4;
        if (endedEarly) {
          const detail = `SILMA: توقف مبكر غير متوقع (${audio.currentTime.toFixed(2)}s / ${dur.toFixed(2)}s, ${synthResult.blob.type || 'audio'})`;
          setLastSilmaError(detail);
          this.emitFallbackNotice(`تعذّر تشغيل مقطع SILMA (${audio.currentTime.toFixed(1)}s)`);
        }
        this.currentCloudAudioOffsetSec = 0;
        this.stopCloudSyncTimer();
        this.disposeCloudAudio();
        if (this.snapshot.status === 'playing' && !endedEarly) {
          this.scheduleNextChunkAfterPause();
        } else if (endedEarly) {
          this.update({ status: 'paused', errorMessage: detailFromEnded(dur, synthResult.blob.type) });
        }
      };

      audio.onerror = () => {
        if (isStale()) return;
        const code = audio.error?.code ?? 'unknown';
        const diag = `SILMA audio error code=${code} mime=${synthResult.blob.type || 'unknown'} size=${synthResult.blob.size}`;
        setLastSilmaError(diag);
        this.stopCloudSyncTimer();
        triggerFallback('unknown', undefined, `تعذّر تشغيل مقطع الصوت (SILMA · رمز ${code}).`);
      };

      await audio.play();
      if (isStale()) {
        this.stopCloudSyncTimer();
        this.disposeCloudAudio();
        return;
      }
      this.update({ status: 'playing', errorMessage: null });
      this.syncMediaNotification(true);
    } catch (err) {
      if (isStale()) return;
      const reason: EngineErrorReason =
        err instanceof SilmaTtsError ? err.reason : 'unknown';
      const status = err instanceof SilmaTtsError ? err.status : undefined;
      const msg = err instanceof Error ? err.message : 'تعذّر تشغيل SILMA TTS.';
      setLastSilmaError(`SILMA: ${msg}`);
      triggerFallback(reason, status, msg);
    }
  }

  private prefetchNextCloudGroup(afterChunkIndex: number): void {
    if (!this.settings || this.settings.audioEngine !== 'cloud_byok') return;
    const activeModel = this.settings.cloudConfig.modelId;
    if (this.isModelOnCooldown(activeModel)) return;
    const apiKey = getCloudApiKey();
    if (!apiKey) return;

    const allChunks = this.getChunksForChapter(this.snapshot.chapterIndex);
    const nextStart = afterChunkIndex + 1;
    if (nextStart >= allChunks.length) return;

    const targetWords = getCloudChunkWordTarget(
      this.settings.cloudConfig.chunkSizeMode,
    );
    const nextGroup = buildCloudChunkGroupByWords(allChunks, nextStart, targetWords);
    if (!nextGroup.combinedText) return;

    const prepared = processBreathMarkers(
      nextGroup.combinedText,
      this.settings.pauseProfile,
    );
    void synthesizeCloudAudio({
      config: this.settings.cloudConfig,
      apiKey,
      text: prepared,
      rate: this.snapshot.rate,
    }).catch(() => {
      // Prefetch errors are silent; real playback will handle diagnostics/fallback
    });
  }

  private async speakWithCloud(
    firstChunk: SpeechChunk,
    preparedText: string,
    groupStartIdx: number,
    groupEndIdx: number,
    token: number,
    sessionId: number,
    modelCandidates: string[],
    initialSeekSec: number | null = null,
  ): Promise<void> {
    if (!this.settings) return;
    const apiKey = getCloudApiKey();
    const controller = new AbortController();
    this.cloudAbortController = controller;
    this.update({ status: 'loading', errorMessage: null });

    let handled = false;
    const isStale = () =>
      handled || token !== this.utteranceGen || sessionId !== this.playbackSessionId;

    const triggerSystemFallback = (
      reason: EngineErrorReason,
      status?: number,
      fallbackMsg?: string,
    ) => {
      if (isStale()) return;
      handled = true;

      if (this.settings?.enableEngineFallback) {
        this.playbackSessionId += 1;
        this.utteranceGen += 1;
        const nextToken = this.utteranceGen;
        this.activeCloudGroupEndIndex = null;
        this.stopAllEngines();

        this.emitFallbackNotice(
          getFallbackToastMessage('cloud_byok', 'system', reason, status),
        );
        this.update({
          activeEngine: 'system',
          status: 'playing',
          errorMessage: null,
        });
        const singleText = processBreathMarkers(
          firstChunk.spokenText,
          this.settings.pauseProfile,
        );
        this.adapter.speak({
          text: singleText,
          lang: isArabicChunk(singleText) ? 'ar' : 'en',
          voiceName: this.settings.ttsVoiceName || undefined,
          rate: this.snapshot.rate,
          pitch: this.snapshot.pitch,
          token: nextToken,
        });
      } else {
        this.stopAllEngines();
        this.update({
          status: 'error',
          wordRange: null,
          errorMessage: fallbackMsg || 'تعذّر تشغيل الراوي السحابي.',
        });
      }
    };

    const modelsToTry = modelCandidates.length > 0
      ? modelCandidates
      : [this.settings.cloudConfig.modelId];

    let synthResult: { blob: Blob; fromCache: boolean; cacheKey: string } | null = null;
    let lastReason: EngineErrorReason = 'unknown';
    let lastStatus: number | undefined;
    let lastMsg = 'تعذّر تشغيل الراوي السحابي.';

    for (let i = 0; i < modelsToTry.length; i += 1) {
      if (isStale()) return;
      const candidateModel = modelsToTry[i];
      const nextModel = modelsToTry[i + 1];

      try {
        synthResult = await synthesizeCloudAudio({
          config: { ...this.settings.cloudConfig, modelId: candidateModel },
          apiKey,
          text: preparedText,
          rate: this.snapshot.rate,
          signal: controller.signal,
        });
        if (i > 0) {
          this.emitFallbackNotice(
            `تم التبديل مؤقتاً إلى ${getGeminiModelShortLabel(candidateModel)}.`,
          );
        }
        break;
      } catch (err) {
        if (isStale()) return;
        const reason: EngineErrorReason =
          err instanceof CloudTtsError ? err.reason : 'unknown';
        const status = err instanceof CloudTtsError ? err.status : undefined;
        const msg = err instanceof Error ? err.message : lastMsg;
        lastReason = reason;
        lastStatus = status;
        lastMsg = msg;

        const is429 = reason === 'quota' || status === 429;
        const is404 = status === 404;
        const isDailyQuota = /per day|daily|quota exceeded for metric/i.test(msg);

        if (is404) {
          this.markModelCooldown(candidateModel, 3_600_000);
          setLastCloudError(`النموذج غير متاح (404): ${candidateModel}`);
          if (nextModel) {
            this.emitFallbackNotice(
              `النموذج ${getGeminiModelShortLabel(candidateModel)} غير متاح (404) · تحويل مؤقت إلى ${getGeminiModelShortLabel(nextModel)}.`,
            );
            continue;
          }
        } else if (is429) {
          this.markModelCooldown(candidateModel, isDailyQuota ? 3_600_000 : 30_000);
          if (nextModel) {
            this.emitFallbackNotice(
              `تجاوز حد الطلبات على ${getGeminiModelShortLabel(candidateModel)} · تحويل مؤقت إلى ${getGeminiModelShortLabel(nextModel)}.`,
            );
            continue;
          }
        }
        break;
      }
    }

    if (!synthResult) {
      triggerSystemFallback(lastReason, lastStatus, lastMsg);
      return;
    }

    if (isStale()) return;

    try {
      const url = URL.createObjectURL(synthResult.blob);
      this.cloudAudioObjectUrl = url;
      const audio = new Audio(url);
      this.cloudAudioEl = audio;
      audio.playbackRate = Math.max(0.6, Math.min(2.0, this.snapshot.rate));

      const groupCount = Math.max(1, groupEndIdx - groupStartIdx + 1);
      const groupChunks = this.getChunksForChapter(this.snapshot.chapterIndex);

      // Local WAV RMS envelope & silence-aligned phonetic word timing (zero extra API cost)
      this.cloudAlignTimings = [];
      try {
        const wavBuf = await synthResult.blob.arrayBuffer();
        const envelope = analyzeWavEnvelope(wavBuf);
        if (envelope) {
          const sentList = [];
          for (let s = groupStartIdx; s <= groupEndIdx; s += 1) {
            const c = groupChunks[s];
            if (c) sentList.push({ sentenceIndex: s, text: c.text });
          }
          this.cloudAlignTimings = buildAlignedWordTimings(sentList, envelope);
        }
      } catch {
        this.cloudAlignTimings = [];
      }
      if (isStale()) return;

      if (initialSeekSec !== null && initialSeekSec > 0.3) {
        audio.addEventListener(
          'loadedmetadata',
          () => {
            if (isStale()) return;
            const target = Math.max(0, Math.min(initialSeekSec - 0.3, (audio.duration || initialSeekSec) - 0.1));
            audio.currentTime = target;
          },
          { once: true },
        );
      }

      let prefetchTriggered = false;

      const updateHighlightTick = () => {
        if (isStale()) return;
        const curTime = audio.currentTime || 0;
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        this.currentCloudAudioOffsetSec = curTime;
        const syncOffset = this.settings?.syncOffsetSec ?? 0;

        // Delay lookahead prefetch until >= 10s played or < 25s remain (avoids 429 bursts)
        if (
          !prefetchTriggered &&
          (curTime >= 10 || (dur > 0 && dur - curTime < 25))
        ) {
          prefetchTriggered = true;
          this.prefetchNextCloudGroup(groupEndIdx);
        }

        if (this.cloudAlignTimings.length > 0) {
          const aligned = findAlignedWordAtTime(
            this.cloudAlignTimings,
            audio.currentTime || 0,
            syncOffset,
          );
          if (aligned) {
            this.currentWordText = aligned.word;
            this.currentWordIndexInSentence = aligned.wordIndex;
            const wordRange =
              this.settings?.highlightMode === 'sentence'
                ? null
                : { start: aligned.charStart, end: aligned.charEnd };
            this.update({
              chunkIndex: aligned.sentenceIndex,
              wordRange,
              supportsWordBoundary: true,
            });
            const now = Date.now();
            if (now - this.lastWordPersistAt >= 500) {
              this.lastWordPersistAt = now;
              this.persistProgress();
            }
            return;
          }
        }

        const durCheck = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (durCheck > 0) {
          const progress = Math.max(0, Math.min(1, audio.currentTime / durCheck));
          const subIdx = Math.min(groupCount - 1, Math.floor(progress * groupCount));
          const displayChunkIdx = groupStartIdx + subIdx;
          const activeChunk = groupChunks[displayChunkIdx] || firstChunk;
          const localProgress = Math.max(
            0,
            Math.min(1, progress * groupCount - subIdx),
          );
          const est = estimateWordHighlightRange(activeChunk.text, localProgress);
          if (est) {
            this.currentWordText = activeChunk.text.slice(est.start, est.end).trim();
            this.currentWordIndexInSentence = activeChunk.text
              .slice(0, est.start)
              .trim()
              ? activeChunk.text.slice(0, est.start).trim().split(/\s+/).length
              : 0;
          }
          if (displayChunkIdx !== this.snapshot.chunkIndex || est) {
            this.update({
              chunkIndex: displayChunkIdx,
              wordRange: this.settings?.highlightMode === 'sentence' ? null : est,
              supportsWordBoundary: false,
            });
          }
          const now = Date.now();
          if (now - this.lastWordPersistAt >= 500) {
            this.lastWordPersistAt = now;
            this.persistProgress();
          }
        }
      };

      audio.ontimeupdate = updateHighlightTick;
      this.stopCloudSyncTimer();
      this.cloudSyncTimerId = window.setInterval(updateHighlightTick, 75);

      audio.onended = () => {
        if (isStale()) return;
        handled = true;
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        const endedEarly = dur > 1.5 && audio.currentTime < 0.4;
        if (endedEarly) {
          const detail = `Cloud: توقف مبكر غير متوقع (${audio.currentTime.toFixed(2)}s / ${dur.toFixed(2)}s, ${synthResult.blob.type || 'audio'})`;
          setLastCloudError(detail);
          this.emitFallbackNotice(`تعذّر تشغيل مقطع الصوت (${audio.currentTime.toFixed(1)}s)`);
        }
        this.currentCloudAudioOffsetSec = 0;
        this.stopCloudSyncTimer();
        this.disposeCloudAudio();
        if (this.snapshot.status === 'playing' && !endedEarly) {
          this.scheduleNextChunkAfterPause();
        } else if (endedEarly) {
          this.update({ status: 'paused', errorMessage: detailFromEnded(dur, synthResult.blob.type) });
        }
      };

      audio.onerror = () => {
        if (isStale()) return;
        const code = audio.error?.code ?? 'unknown';
        const diag = `Cloud audio error code=${code} mime=${synthResult.blob.type || 'unknown'} size=${synthResult.blob.size}`;
        setLastCloudError(diag);
        this.stopCloudSyncTimer();
        triggerSystemFallback('unknown', undefined, `تعذّر تشغيل مقطع الصوت (رمز ${code}).`);
      };

      await audio.play();
      if (isStale()) {
        this.stopCloudSyncTimer();
        this.disposeCloudAudio();
        return;
      }
      this.update({ status: 'playing', errorMessage: null });
      this.syncMediaNotification(true);
    } catch (err) {
      if (isStale()) return;
      const msg = err instanceof Error ? err.message : 'تعذّر تشغيل المقطع الصوتي السحابي.';
      setLastCloudError(`Cloud play(): ${msg}`);
      triggerSystemFallback('unknown', undefined, msg);
    }
  }

  private scheduleNextChunkAfterPause(): void {
    const chunk = this.getCurrentChunk();
    const chunks = this.getChunksForChapter(this.snapshot.chapterIndex);
    const nextIdx =
      this.activeCloudGroupEndIndex !== null
        ? this.activeCloudGroupEndIndex + 1
        : this.snapshot.chunkIndex + 1;
    const expectedGen = this.utteranceGen;
    const expectedSession = this.playbackSessionId;

    const advance = () => {
      if (
        this.snapshot.status !== 'playing' ||
        expectedGen !== this.utteranceGen ||
        expectedSession !== this.playbackSessionId
      ) {
        return;
      }

      if (nextIdx < chunks.length) {
        this.update({ chunkIndex: nextIdx, wordRange: null });
        this.persistProgress();
        this.speakCurrentChunk(chunks[nextIdx]);
      } else if (this.snapshot.chapterIndex + 1 < this.chapters.length) {
        if (this.snapshot.sleepTimerMode === 'chapter') {
          this.update({
            status: 'paused',
            wordRange: null,
            sleepTimerMode: null,
            sleepTimerEndsAt: null,
          });
          this.persistProgress();
          return;
        }
        const nextChapter = this.snapshot.chapterIndex + 1;
        const nextChunks = this.getChunksForChapter(nextChapter);
        if (nextChunks.length > 0) {
          this.update({ chapterIndex: nextChapter, chunkIndex: 0, wordRange: null });
          this.persistProgress();
          this.speakCurrentChunk(nextChunks[0]);
        } else {
          this.pause();
        }
      } else {
        // Reached the true end of the final chapter & final chunk
        this.update({ status: 'paused', wordRange: null });
        this.persistProgress(100);
      }
    };

    const baseDelay = chunk ? chunk.pauseAfterMs : 350;
    const rateScaledDelay = Math.max(
      120,
      Math.round(baseDelay / Math.max(0.75, Math.min(1.6, this.snapshot.rate))),
    );

    this.pauseTimeoutId = window.setTimeout(advance, rateScaledDelay);
  }

  pause(): void {
    this.playbackSessionId += 1;
    this.utteranceGen += 1;
    this.activeCloudGroupEndIndex = null;
    this.stopCloudSyncTimer();
    this.stopAllEngines();
    if (this.snapshot.mode === 'audio') {
      this.audioEl?.pause();
    }
    this.update({ status: 'paused' });
    this.syncMediaNotification(false);
    this.persistProgress();
  }

  togglePlay(): void {
    if (this.snapshot.status === 'playing' || this.snapshot.status === 'loading') {
      this.pause();
    } else {
      this.play();
    }
  }

  stop(): void {
    this.playbackSessionId += 1;
    this.utteranceGen += 1;
    this.activeCloudGroupEndIndex = null;
    this.stopCloudSyncTimer();
    this.stopAllEngines();
    if (this.audioEl) {
      this.audioEl.pause();
    }
    this.update({ status: 'idle', wordRange: null });
    void dismissMediaNotification();
  }

  dismissSession(): void {
    this.persistProgress();
    this.stop();
  }

  jumpToChunk(chapterIndex: number, chunkIndex: number, autoPlay = false): void {
    const safeCh = Math.max(0, Math.min(chapterIndex, Math.max(0, this.chapters.length - 1)));
    const chunks = this.getChunksForChapter(safeCh);
    const safeIdx = Math.max(0, Math.min(chunkIndex, Math.max(0, chunks.length - 1)));
    const wasPlaying = this.snapshot.status === 'playing';

    this.utteranceGen += 1;
    this.clearTimers();
    this.adapter.stop();
    this.update({
      chapterIndex: safeCh,
      chunkIndex: safeIdx,
      wordRange: null,
      errorMessage: null,
    });
    this.persistProgress();

    if (autoPlay || wasPlaying) {
      this.play();
    }
  }

  nextChunk(): void {
    const chunks = this.getChunksForChapter(this.snapshot.chapterIndex);
    if (this.snapshot.chunkIndex + 1 < chunks.length) {
      this.jumpToChunk(this.snapshot.chapterIndex, this.snapshot.chunkIndex + 1);
    } else if (this.snapshot.chapterIndex + 1 < this.chapters.length) {
      this.jumpToChunk(this.snapshot.chapterIndex + 1, 0);
    }
  }

  prevChunk(): void {
    if (this.snapshot.chunkIndex > 0) {
      this.jumpToChunk(this.snapshot.chapterIndex, this.snapshot.chunkIndex - 1);
    } else if (this.snapshot.chapterIndex > 0) {
      const prevCh = this.snapshot.chapterIndex - 1;
      const prevChunks = this.getChunksForChapter(prevCh);
      this.jumpToChunk(prevCh, Math.max(0, prevChunks.length - 1));
    }
  }

  nextChapter(): void {
    if (this.snapshot.chapterIndex + 1 < this.chapters.length) {
      this.jumpToChunk(this.snapshot.chapterIndex + 1, 0);
    }
  }

  prevChapter(): void {
    if (this.snapshot.chapterIndex > 0) {
      this.jumpToChunk(this.snapshot.chapterIndex - 1, 0);
    }
  }

  seekAudio(seconds: number): void {
    if (!this.audioEl) return;
    const duration = Number.isFinite(this.audioEl.duration)
      ? this.audioEl.duration
      : this.snapshot.audioDurationSec;
    const clamped = Math.max(0, Math.min(seconds, duration || seconds));
    this.audioEl.currentTime = clamped;
    const cues = this.getCurrentCues();
    const cueIndex = cues.length > 0 ? this.findCueIndex(cues, clamped * 1000) : -1;
    this.update({ audioTimeSec: clamped, cueIndex });
    this.persistProgress();
  }

  skipAudioBy(deltaSec: number): void {
    this.seekAudio(this.snapshot.audioTimeSec + deltaSec);
  }

  setRate(rate: number): void {
    const safe = Math.max(0.6, Math.min(2.0, Math.round(rate * 100) / 100));
    if (this.settings) this.settings = { ...this.settings, ttsRate: safe };
    if (this.audioEl) this.audioEl.playbackRate = safe;
    const wasPlaying = this.snapshot.status === 'playing' && this.snapshot.mode === 'tts';
    this.utteranceGen += 1;
    this.clearTimers();
    this.adapter.stop();
    this.update({ rate: safe, wordRange: null });
    if (wasPlaying) {
      const chunk = this.getCurrentChunk();
      if (chunk) {
        this.speakCurrentChunk(chunk);
      }
    }
  }

  setPitch(pitch: number): void {
    const safe = Math.max(0.75, Math.min(1.3, Math.round(pitch * 100) / 100));
    if (this.settings) this.settings = { ...this.settings, ttsPitch: safe };
    this.update({ pitch: safe });
  }

  setSleepTimer(mode: SleepTimerMode): void {
    if (this.sleepIntervalId !== null) {
      window.clearInterval(this.sleepIntervalId);
      this.sleepIntervalId = null;
    }
    if (mode === null) {
      this.update({ sleepTimerMode: null, sleepTimerEndsAt: null });
      return;
    }
    if (mode === 'chapter') {
      this.update({ sleepTimerMode: 'chapter', sleepTimerEndsAt: null });
      return;
    }
    const endsAt = Date.now() + mode * 60 * 1000;
    this.update({ sleepTimerMode: mode, sleepTimerEndsAt: endsAt });
    this.ensureSleepTicker();
  }

  private ensureSleepTicker(): void {
    if (this.sleepIntervalId !== null) return;
    if (typeof this.snapshot.sleepTimerMode !== 'number' || !this.snapshot.sleepTimerEndsAt) {
      return;
    }
    this.sleepIntervalId = window.setInterval(() => {
      const endsAt = this.snapshot.sleepTimerEndsAt;
      if (!endsAt) return;
      if (Date.now() >= endsAt) {
        if (this.sleepIntervalId !== null) {
          window.clearInterval(this.sleepIntervalId);
          this.sleepIntervalId = null;
        }
        this.update({ sleepTimerMode: null, sleepTimerEndsAt: null });
        this.pause();
      } else {
        this.emit();
      }
    }, 1000);
  }

  /**
   * Computes honest completion percentage: never hits 100% until final chapter
   * AND final chunk/end are actually reached.
   */
  computePercentComplete(): number {
    if (!this.book) return 0;
    if (this.snapshot.mode === 'audio') {
      const dur = this.snapshot.audioDurationSec;
      if (!dur || dur <= 0) return 0;
      return Math.min(99, Math.round((this.snapshot.audioTimeSec / dur) * 100));
    }
    const totalCh = Math.max(1, this.chapters.length);
    const chunks = this.getChunksForChapter(this.snapshot.chapterIndex);
    const totalChunks = Math.max(1, chunks.length);
    const isFinalChapter = this.snapshot.chapterIndex >= totalCh - 1;
    const isFinalChunk = this.snapshot.chunkIndex >= totalChunks - 1;
    if (isFinalChapter && isFinalChunk) {
      return 99;
    }
    const chFrac = this.snapshot.chunkIndex / totalChunks;
    const raw = ((this.snapshot.chapterIndex + chFrac) / totalCh) * 100;
    return Math.max(0, Math.min(99, Math.round(raw)));
  }

  resumeFromSaved(progress: {
    chapterIndex: number;
    chunkIndex: number;
    audioOffsetSec?: number;
  }): void {
    this.pendingSeekOffsetSec =
      typeof progress.audioOffsetSec === 'number' && progress.audioOffsetSec > 0
        ? progress.audioOffsetSec
        : null;
    this.jumpToChunk(progress.chapterIndex, progress.chunkIndex, true);
  }

  persistProgress(overridePercent?: number): void {
    if (!this.book) return;
    const chunk = this.getCurrentChunk();
    const globalWordIndex = this.snapshot.chunkIndex * 16 + this.currentWordIndexInSentence;
    void saveProgress({
      bookId: this.book.id,
      chapterIndex: this.snapshot.chapterIndex,
      chunkIndex: this.snapshot.chunkIndex,
      sentenceIndex: this.snapshot.chunkIndex,
      wordIndexInSentence: this.currentWordIndexInSentence,
      globalWordIndex,
      currentWordText: this.currentWordText || undefined,
      charOffset: chunk?.charStart || 0,
      audioTimeSec: this.snapshot.audioTimeSec,
      audioOffsetSec:
        this.snapshot.activeEngine === 'cloud_byok'
          ? this.currentCloudAudioOffsetSec
          : undefined,
      engineId: this.snapshot.activeEngine,
      percentComplete: overridePercent ?? this.computePercentComplete(),
      updatedAt: Date.now(),
    });
  }

  private clearTimers(): void {
    if (this.pauseTimeoutId !== null) {
      window.clearTimeout(this.pauseTimeoutId);
      this.pauseTimeoutId = null;
    }
  }

  private disposeAudio(): void {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.audioObjectUrl) {
      URL.revokeObjectURL(this.audioObjectUrl);
      this.audioObjectUrl = null;
    }
  }

  previewVoice(sampleText: string, voiceName: string, rate: number, pitch: number): void {
    this.pause();
    this.utteranceGen += 1;
    const token = this.utteranceGen;
    const lang: 'ar' | 'en' = isArabicChunk(sampleText) ? 'ar' : 'en';
    this.adapter.speak({
      text: sampleText,
      lang,
      voiceName: voiceName || undefined,
      rate,
      pitch,
      token,
    });
  }

  private disposeCloudAudio(): void {
    this.stopCloudSyncTimer();
    if (this.cloudAbortController) {
      this.cloudAbortController.abort();
      this.cloudAbortController = null;
    }
    if (this.cloudAudioEl) {
      // Remove ALL handlers BEFORE pausing/clearing src so WebView never emits stale onended/onerror
      this.cloudAudioEl.ontimeupdate = null;
      this.cloudAudioEl.onended = null;
      this.cloudAudioEl.onerror = null;
      this.cloudAudioEl.onstalled = null;
      this.cloudAudioEl.onabort = null;
      try {
        this.cloudAudioEl.pause();
        this.cloudAudioEl.removeAttribute('src');
      } catch {
        // ignore
      }
      this.cloudAudioEl = null;
    }
    if (this.cloudAudioObjectUrl) {
      URL.revokeObjectURL(this.cloudAudioObjectUrl);
      this.cloudAudioObjectUrl = null;
    }
  }

  dispose(): void {
    this.clearTimers();
    if (this.sleepIntervalId !== null) {
      window.clearInterval(this.sleepIntervalId);
      this.sleepIntervalId = null;
    }
    this.disposeAudio();
    this.disposeCloudAudio();
    this.adapter.dispose();
  }
}

export const playbackController = new PlaybackController();
