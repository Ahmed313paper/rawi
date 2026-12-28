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
  buildCloudChunkGroup,
  estimateWordHighlightRange,
  getFallbackToastMessage,
  processBreathMarkers,
  resolveFallbackOrder,
  type EngineErrorReason,
} from './audioEngine';
import { CloudTtsError, synthesizeCloudAudio } from './cloudTtsClient';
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
  private cloudCooldownUntil = 0;
  private lastPlayTriggerAt = 0;
  private lastSavedAudioSec = -1;
  private fallbackListener: ((msg: string) => void) | null = null;

  /**
   * Single barrier invoked before every new chunk starts and before every fallback switch.
   * Aborts active cloud fetches, detaches HTML5 <audio> listeners, revokes ObjectURLs,
   * and calls native Android / Web Speech TTS stop().
   */
  private stopAllEngines(): void {
    this.clearTimers();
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
        this.update({
          wordRange: verbatimRange,
          supportsWordBoundary: true,
        });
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
    const preferredEngine: AudioEngineId = this.settings.audioEngine || 'system';
    const inCloudCooldown =
      preferredEngine === 'cloud_byok' && Date.now() < this.cloudCooldownUntil;

    const order = this.settings.enableEngineFallback
      ? resolveFallbackOrder(preferredEngine, {
          system: true,
          neural_local: false,
          cloud_byok: hasCloudApiKey() && !inCloudCooldown,
        })
      : [preferredEngine];

    const chosenEngine = order[0] || 'system';

    if (chosenEngine !== preferredEngine) {
      const reason: EngineErrorReason = inCloudCooldown
        ? 'quota'
        : preferredEngine === 'cloud_byok'
        ? 'unauthorized'
        : 'neural_unavailable';
      const msg = getFallbackToastMessage(
        preferredEngine,
        chosenEngine,
        reason,
        inCloudCooldown ? 429 : undefined,
      );
      this.emitFallbackNotice(msg);
    }

    this.update({ activeEngine: chosenEngine });

    if (chosenEngine === 'cloud_byok') {
      const allChunks = this.getChunksForChapter(this.snapshot.chapterIndex);
      const group = buildCloudChunkGroup(allChunks, this.snapshot.chunkIndex, {
        minChars: 250,
        maxChars: 450,
        maxSentences: 4,
      });
      this.activeCloudGroupEndIndex = group.endIndex;
      const groupText = processBreathMarkers(
        group.combinedText || chunk.spokenText,
        this.settings.pauseProfile,
      );
      void this.speakWithCloud(chunk, groupText, group.startIndex, group.endIndex, token, sessionId);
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

  private prefetchNextCloudGroup(afterChunkIndex: number): void {
    if (!this.settings || this.settings.audioEngine !== 'cloud_byok') return;
    if (Date.now() < this.cloudCooldownUntil) return;
    const apiKey = getCloudApiKey();
    if (!apiKey) return;

    const allChunks = this.getChunksForChapter(this.snapshot.chapterIndex);
    const nextStart = afterChunkIndex + 1;
    if (nextStart >= allChunks.length) return;

    const nextGroup = buildCloudChunkGroup(allChunks, nextStart, {
      minChars: 250,
      maxChars: 450,
      maxSentences: 4,
    });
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
      timeoutMs: 30000,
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
  ): Promise<void> {
    if (!this.settings) return;
    const apiKey = getCloudApiKey();
    const controller = new AbortController();
    this.cloudAbortController = controller;
    this.update({ status: 'loading', errorMessage: null });

    let handled = false;
    const isStale = () =>
      handled || token !== this.utteranceGen || sessionId !== this.playbackSessionId;

    const triggerFallback = (reason: EngineErrorReason, status?: number, fallbackMsg?: string) => {
      if (isStale()) return;
      handled = true;

      if (reason === 'quota' || status === 429) {
        // 25s cooldown before retrying cloud after rate limit
        this.cloudCooldownUntil = Date.now() + 25_000;
      }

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
        // Speak only the single current chunk on System TTS so next chunk retries cloud cleanly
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

    try {
      const { blob } = await synthesizeCloudAudio({
        config: this.settings.cloudConfig,
        apiKey,
        text: preparedText,
        rate: this.snapshot.rate,
        timeoutMs: 30000,
        signal: controller.signal,
      });

      if (isStale()) return;

      const url = URL.createObjectURL(blob);
      this.cloudAudioObjectUrl = url;
      const audio = new Audio(url);
      this.cloudAudioEl = audio;
      audio.playbackRate = Math.max(0.6, Math.min(2.0, this.snapshot.rate));

      const groupCount = Math.max(1, groupEndIdx - groupStartIdx + 1);

      audio.ontimeupdate = () => {
        if (isStale()) return;
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (dur > 0) {
          const progress = Math.max(0, Math.min(1, audio.currentTime / dur));
          const subIdx = Math.min(groupCount - 1, Math.floor(progress * groupCount));
          const displayChunkIdx = groupStartIdx + subIdx;
          if (displayChunkIdx !== this.snapshot.chunkIndex) {
            this.update({ chunkIndex: displayChunkIdx, wordRange: null });
          } else if (groupCount === 1) {
            const est = estimateWordHighlightRange(firstChunk.text, progress);
            this.update({ wordRange: est, supportsWordBoundary: false });
          }
        }
      };

      audio.onended = () => {
        if (isStale()) return;
        handled = true;
        this.disposeCloudAudio();
        if (this.snapshot.status === 'playing') {
          this.scheduleNextChunkAfterPause();
        }
      };

      audio.onerror = () => {
        if (isStale()) return;
        triggerFallback('unknown', undefined, 'تعذّر تشغيل المقطع الصوتي السحابي.');
      };

      await audio.play();
      if (isStale()) {
        this.disposeCloudAudio();
        return;
      }
      this.update({ status: 'playing', errorMessage: null });
      // Prefetch the next paragraph chunk in the background into local cache
      this.prefetchNextCloudGroup(groupEndIdx);
    } catch (err) {
      if (isStale()) return;
      const reason: EngineErrorReason =
        err instanceof CloudTtsError ? err.reason : 'unknown';
      const status = err instanceof CloudTtsError ? err.status : undefined;
      const msg =
        err instanceof Error ? err.message : 'تعذّر تشغيل الراوي السحابي.';
      triggerFallback(reason, status, msg);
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
    this.stopAllEngines();
    if (this.snapshot.mode === 'audio') {
      this.audioEl?.pause();
    }
    this.update({ status: 'paused' });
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
    this.stopAllEngines();
    if (this.audioEl) {
      this.audioEl.pause();
    }
    this.update({ status: 'idle', wordRange: null });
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

  persistProgress(overridePercent?: number): void {
    if (!this.book) return;
    const chunk = this.getCurrentChunk();
    void saveProgress({
      bookId: this.book.id,
      chapterIndex: this.snapshot.chapterIndex,
      chunkIndex: this.snapshot.chunkIndex,
      charOffset: chunk?.charStart || 0,
      audioTimeSec: this.snapshot.audioTimeSec,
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
    if (this.cloudAbortController) {
      this.cloudAbortController.abort();
      this.cloudAbortController = null;
    }
    if (this.cloudAudioEl) {
      // Remove handlers BEFORE clearing src so abort/pause never fires spurious onerror fallback
      this.cloudAudioEl.ontimeupdate = null;
      this.cloudAudioEl.onended = null;
      this.cloudAudioEl.onerror = null;
      this.cloudAudioEl.pause();
      this.cloudAudioEl.removeAttribute('src');
      this.cloudAudioEl.load();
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
