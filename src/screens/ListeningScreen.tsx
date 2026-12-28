import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Loader2,
  Mic,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Wind,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  AudioCue,
  Book,
  Chapter,
  PauseProfile,
  PlaybackSnapshot,
  ReadingProgress,
  SleepTimerMode,
  SpeechChunk,
} from '../types/rawi';
import {
  detectParagraphDir,
  formatRate,
  formatTimeSec,
  MISSING_ARABIC_VOICE_NOTICE,
} from '../lib/text/direction';
import { chunkChapterParagraphs } from '../lib/tts/speechChunker';
import { groupVoicesByLanguage, type TtsVoiceInfo } from '../lib/tts/ttsAdapter';
import { RawiLogo } from '../components/RawiLogo';
import { BottomSheet } from '../components/BottomSheet';

interface ListeningScreenProps {
  book: Book | null;
  chapters: Chapter[];
  settings: AppSettings;
  snapshot: PlaybackSnapshot;
  voices: TtsVoiceInfo[];
  voicesLoaded: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onJumpChunk: (chapterIndex: number, chunkIndex: number) => void;
  onSeekAudio: (sec: number) => void;
  onSkipAudio: (deltaSec: number) => void;
  onSetRate: (rate: number) => void;
  onSetSleepTimer: (mode: SleepTimerMode) => void;
  onPreviewVoice: (sampleText: string) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  savedProgress?: ReadingProgress | null;
  onResumeSaved?: (progress: ReadingProgress) => void;
  onBack: () => void;
}

const SPEED_PRESETS = [0.6, 0.75, 0.9, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_OPTIONS: Array<{ value: SleepTimerMode; label: string }> = [
  { value: null, label: 'إيقاف' },
  { value: 10, label: '10 د' },
  { value: 15, label: '15 د' },
  { value: 30, label: '30 د' },
  { value: 45, label: '45 د' },
  { value: 60, label: '60 د' },
  { value: 'chapter', label: 'نهاية الفصل' },
];

const SAMPLE_ARABIC =
  'مرحباً بك في راوي. القراءة الهادئة تمنح الكلمات مساحةً للتنفس، وتُعين الذهن على الفهم.';
const SAMPLE_ENGLISH =
  'Welcome to Rawi. Calm reading gives words room to breathe and settle in memory.';

export const ListeningScreen: React.FC<ListeningScreenProps> = ({
  book,
  chapters,
  settings,
  snapshot,
  voices,
  voicesLoaded,
  onTogglePlay,
  onPrev,
  onNext,
  onPrevChapter,
  onNextChapter,
  onJumpChunk,
  onSeekAudio,
  onSkipAudio,
  onSetRate,
  onSetSleepTimer,
  onPreviewVoice,
  onUpdateSettings,
  savedProgress,
  onResumeSaved,
  onBack,
}) => {
  const [speedSheet, setSpeedSheet] = useState(false);
  const [voiceSheet, setVoiceSheet] = useState(false);
  const [sleepSheet, setSleepSheet] = useState(false);
  const [pauseSheet, setPauseSheet] = useState(false);
  const [otherLangsExpanded, setOtherLangsExpanded] = useState(false);
  const [dismissedVoiceNotice, setDismissedVoiceNotice] = useState(false);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const isLoading = snapshot.status === 'loading';
  const isPlaying = snapshot.status === 'playing' || isLoading;
  const isAudioMode = book?.kind === 'audio';
  const currentChapter = chapters[snapshot.chapterIndex] || chapters[0] || null;

  const groupedVoices = useMemo(() => groupVoicesByLanguage(voices), [voices]);
  const hasArabicVoice = groupedVoices.arabic.length > 0;
  const showMissingArabicNotice =
    !isAudioMode &&
    voicesLoaded &&
    !hasArabicVoice &&
    book?.language !== 'en' &&
    !dismissedVoiceNotice;

  const chunks: SpeechChunk[] = useMemo(() => {
    if (!currentChapter || isAudioMode) return [];
    return chunkChapterParagraphs(currentChapter.index, currentChapter.paragraphs, {
      pauseProfile: settings.pauseProfile,
      stripTatweelForTts: settings.stripTatweelForTts,
      stripDiacriticsForTts: settings.stripDiacriticsForTts,
    });
  }, [
    currentChapter,
    isAudioMode,
    settings.pauseProfile,
    settings.stripTatweelForTts,
    settings.stripDiacriticsForTts,
  ]);

  const cues: AudioCue[] = useMemo(() => {
    if (!isAudioMode) return [];
    return chapters[0]?.cues || [];
  }, [isAudioMode, chapters]);

  useEffect(() => {
    if (activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [snapshot.chunkIndex, snapshot.cueIndex]);

  if (!book) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="text-base font-bold">لا يوجد كتاب قيد الاستماع</p>
        <p className="mt-1 text-sm" style={{ color: 'var(--rawi-text-muted)' }}>
          اختر كتاباً أو ملفاً صوتياً من المكتبة لبدء جلسة استماع هادئة.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-5 min-h-[44px] rounded-2xl px-6 text-sm font-semibold"
          style={{
            backgroundColor: 'var(--rawi-primary)',
            color: 'var(--rawi-on-primary)',
          }}
        >
          العودة إلى المكتبة
        </button>
      </div>
    );
  }

  const sleepLabel = (() => {
    if (snapshot.sleepTimerMode === 'chapter') return 'نهاية الفصل';
    if (typeof snapshot.sleepTimerMode === 'number' && snapshot.sleepTimerEndsAt) {
      const secsLeft = Math.max(0, Math.ceil((snapshot.sleepTimerEndsAt - Date.now()) / 1000));
      return formatTimeSec(secsLeft);
    }
    return 'المؤقّت';
  })();

  const pauseLabel: Record<PauseProfile, string> = {
    calm: 'هادئ',
    natural: 'طبيعي',
    brisk: 'سريع',
  };

  const renderHighlightedChunk = (chunk: SpeechChunk, isActive: boolean) => {
    if (
      isActive &&
      snapshot.wordRange &&
      isPlaying &&
      snapshot.wordRange.end > snapshot.wordRange.start
    ) {
      const s = Math.max(0, Math.min(snapshot.wordRange.start, chunk.text.length));
      const e = Math.max(s, Math.min(snapshot.wordRange.end, chunk.text.length));
      return (
        <>
          {chunk.text.slice(0, s)}
          <span
            className="rounded px-1"
            style={{ backgroundColor: 'var(--rawi-word-tint)' }}
          >
            {chunk.text.slice(s, e)}
          </span>
          {chunk.text.slice(e)}
        </>
      );
    }
    return chunk.text;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* One Compact Top Strip: Playing mini-badge + title/chapter RIGHT, back arrow LEFT */}
      <header
        className="shrink-0 pt-safe"
        style={{ borderBottom: '1px solid var(--rawi-border)' }}
      >
        <div className="mx-auto flex h-[54px] max-w-3xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <RawiLogo
              size={30}
              variant={isPlaying ? 'playing' : 'static'}
              className="shrink-0"
            />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-bold leading-tight">{book.title}</h1>
              <p
                className="mt-0.5 truncate text-[11px] tabular-nums"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                {isAudioMode
                  ? book.author
                  : `الفصل ${snapshot.chapterIndex + 1} من ${chapters.length}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBack}
            aria-label="رجوع"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--rawi-surface-2)]"
            style={{ color: 'var(--rawi-text-muted)' }}
          >
            <ArrowLeft size={20} />
          </button>
        </div>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col px-4 pt-3 pb-4 pb-safe">
        {/* Honest Dismissible Missing Arabic Voice Notice */}
        {showMissingArabicNotice && (
          <div
            role="status"
            className="mb-2 flex shrink-0 items-start gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--rawi-warning-bg)',
              color: 'var(--rawi-warning)',
            }}
          >
            <p className="flex-1">{MISSING_ARABIC_VOICE_NOTICE}</p>
            <button
              type="button"
              onClick={() => setDismissedVoiceNotice(true)}
              aria-label="إخفاء التنبيه"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-black/10"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Loading / Generating chip (never a frozen plain || icon!) */}
        {isLoading && (
          <div
            role="status"
            className="mb-2 flex shrink-0 items-center justify-center gap-2 rounded-2xl px-3.5 py-2 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--rawi-accent-tint)',
              color: 'var(--rawi-primary)',
            }}
          >
            <Loader2 size={14} className="animate-spin" />
            <span>جارٍ توليد الصوت…</span>
          </div>
        )}

        {/* Playback error feedback (never silently skipped!) */}
        {snapshot.errorMessage && (
          <div
            role="alert"
            className="mb-2 shrink-0 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--rawi-danger-bg)',
              color: 'var(--rawi-danger)',
            }}
          >
            {snapshot.errorMessage}
          </div>
        )}

        {/* Quiet Resume Word Pill */}
        {!isPlaying &&
          !isAudioMode &&
          savedProgress &&
          savedProgress.currentWordText &&
          onResumeSaved &&
          chunks.length > 0 && (
            <div
              className="mb-2 flex shrink-0 items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs"
              style={{
                backgroundColor: 'var(--rawi-accent-tint)',
                color: 'var(--rawi-text)',
              }}
            >
              <span className="min-w-0 flex-1 truncate">
                متابعة من كلمة: «{savedProgress.currentWordText}» · جملة{' '}
                {(savedProgress.sentenceIndex ?? savedProgress.chunkIndex) + 1}/
                {chunks.length}
              </span>
              <button
                type="button"
                onClick={() => onResumeSaved(savedProgress)}
                className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold"
                style={{
                  backgroundColor: 'var(--rawi-primary)',
                  color: 'var(--rawi-on-primary)',
                }}
              >
                استئناف
              </button>
            </div>
          )}

        {/* Borderless, Airy Teleprompter */}
        <div className="rawi-scroll my-2 min-h-0 flex-1 overflow-y-auto px-1 py-6">
          {isAudioMode ? (
            cues.length > 0 ? (
              <div className="flex flex-col gap-3">
                {cues.map((cue, idx) => {
                  const isActive = idx === snapshot.cueIndex;
                  const dir = detectParagraphDir(cue.text, book.dir);
                  return (
                    <button
                      key={`${cue.startMs}_${idx}`}
                      ref={isActive ? activeLineRef : undefined}
                      type="button"
                      dir={dir}
                      onClick={() => onSeekAudio(cue.startMs / 1000)}
                      className={`w-full rounded-2xl px-4 py-2.5 text-start transition-opacity ${
                        dir === 'rtl' ? 'font-reader-naskh' : ''
                      }`}
                      style={{
                        backgroundColor: isActive
                          ? 'var(--rawi-sentence-tint)'
                          : 'transparent',
                        color: 'var(--rawi-text)',
                        opacity: isActive ? 1 : 0.4,
                        fontSize: isActive ? '1.3rem' : '1.08rem',
                        fontWeight: isActive ? 600 : 400,
                        lineHeight: 1.8,
                      }}
                    >
                      {cue.text}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <p className="text-sm font-semibold">ملف صوتي جاهز للتشغيل</p>
                <p className="mt-1 text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                  لم يُرفَق نص متزامن لهذا التسجيل الصوتي.
                </p>
              </div>
            )
          ) : (
            <div className="flex flex-col gap-3.5">
              {chunks.map((chunk) => {
                const isActive = chunk.index === snapshot.chunkIndex;
                const dir = detectParagraphDir(chunk.text, book.dir);
                return (
                  <button
                    key={chunk.index}
                    ref={isActive ? activeLineRef : undefined}
                    type="button"
                    dir={dir}
                    onClick={() => onJumpChunk(snapshot.chapterIndex, chunk.index)}
                    className={`w-full rounded-2xl px-4 py-2.5 text-start transition-all ${
                      dir === 'rtl' ? 'font-reader-naskh' : ''
                    }`}
                    style={{
                      backgroundColor: isActive
                        ? 'var(--rawi-sentence-tint)'
                        : 'transparent',
                      color: 'var(--rawi-text)',
                      opacity: isActive ? 1 : 0.4,
                      fontSize: isActive ? '1.32rem' : '1.08rem',
                      fontWeight: isActive ? 600 : 400,
                      lineHeight: 1.85,
                    }}
                  >
                    {renderHighlightedChunk(chunk, isActive)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Hairline Scrubber + Counter */}
        <div className="shrink-0 pt-2">
          {isAudioMode ? (
            <div className="flex flex-col gap-1.5">
              <input
                type="range"
                min={0}
                max={Math.max(1, snapshot.audioDurationSec || 1)}
                step={1}
                value={Math.min(snapshot.audioTimeSec, snapshot.audioDurationSec || 1)}
                onChange={(e) => onSeekAudio(Number(e.target.value))}
                aria-label="تقديم أو تأخير الصوت"
                dir="ltr"
                className="rawi-range"
              />
              <div
                className="flex items-center justify-between text-[11px] tabular-nums"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <span dir="ltr">{formatTimeSec(snapshot.audioTimeSec)}</span>
                <span dir="ltr">{formatTimeSec(snapshot.audioDurationSec)}</span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <input
                type="range"
                min={0}
                max={Math.max(0, chunks.length - 1)}
                step={1}
                value={Math.min(snapshot.chunkIndex, Math.max(0, chunks.length - 1))}
                onChange={(e) =>
                  onJumpChunk(snapshot.chapterIndex, Number(e.target.value))
                }
                aria-label="التنقل بين الجمل"
                className="rawi-range"
              />
              <p
                className="text-center text-[11px] font-medium tabular-nums"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                الجملة {chunks.length > 0 ? snapshot.chunkIndex + 1 : 0}/{chunks.length}
                <span className="mx-1.5" aria-hidden="true">·</span>
                الفصل {snapshot.chapterIndex + 1}/{chapters.length}
              </p>
            </div>
          )}

          {/* Balanced Symmetric Transport Row */}
          <div className="mt-4 flex items-center justify-center gap-3 sm:gap-5">
            {isAudioMode ? (
              <button
                type="button"
                onClick={() => onSkipAudio(-15)}
                aria-label="تأخير 15 ثانية"
                className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)]"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <RotateCw size={19} />
              </button>
            ) : (
              <button
                type="button"
                disabled={snapshot.chapterIndex <= 0}
                onClick={onPrevChapter}
                aria-label="الفصل السابق"
                className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)] disabled:opacity-30"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <SkipForward size={19} />
              </button>
            )}

            <button
              type="button"
              onClick={onPrev}
              aria-label="الجملة السابقة"
              className="flex h-12 w-12 items-center justify-center rounded-full transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            >
              <ChevronRight size={22} />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={
                isLoading ? 'جارٍ توليد الصوت — اضغط للإلغاء' : isPlaying ? 'إيقاف مؤقت' : 'تشغيل'
              }
              className="flex h-16 w-16 items-center justify-center rounded-full shadow-md transition-transform active:scale-95"
              style={{
                backgroundColor: 'var(--rawi-primary)',
                color: 'var(--rawi-on-primary)',
              }}
            >
              {isLoading ? (
                <Loader2 size={26} className="animate-spin" />
              ) : isPlaying ? (
                <Pause size={26} />
              ) : (
                <Play size={26} className="translate-x-[1px]" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="الجملة التالية"
              className="flex h-12 w-12 items-center justify-center rounded-full transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            >
              <ChevronLeft size={22} />
            </button>

            {isAudioMode ? (
              <button
                type="button"
                onClick={() => onSkipAudio(15)}
                aria-label="تقديم 15 ثانية"
                className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)]"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <RotateCcw size={19} />
              </button>
            ) : (
              <button
                type="button"
                disabled={snapshot.chapterIndex >= chapters.length - 1}
                onClick={onNextChapter}
                aria-label="الفصل التالي"
                className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)] disabled:opacity-30"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <SkipBack size={19} />
              </button>
            )}
          </div>

          {/* Single Slim Row of 4 Tonal Borderless Utility Pills */}
          <div className="mt-4 grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => setSpeedSheet(true)}
              className="flex h-11 items-center justify-center gap-1.5 rounded-2xl px-2 text-xs font-semibold tabular-nums"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            >
              <Gauge size={14} />
              <span dir="ltr" translate="no">
                {formatRate(snapshot.rate)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setVoiceSheet(true)}
              className="flex h-11 items-center justify-center gap-1.5 rounded-2xl px-2 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            >
              <Mic size={14} />
              <span>الصوت</span>
            </button>

            <button
              type="button"
              onClick={() => setSleepSheet(true)}
              className="flex h-11 items-center justify-center gap-1.5 rounded-2xl px-2 text-xs font-semibold tabular-nums"
              style={{
                backgroundColor: snapshot.sleepTimerMode
                  ? 'var(--rawi-accent-tint)'
                  : 'var(--rawi-surface-2)',
                color: snapshot.sleepTimerMode
                  ? 'var(--rawi-primary)'
                  : 'var(--rawi-text)',
              }}
            >
              <Moon size={14} />
              <span className="truncate">{sleepLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setPauseSheet(true)}
              className="flex h-11 items-center justify-center gap-1.5 rounded-2xl px-2 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            >
              <Wind size={14} />
              <span>{pauseLabel[settings.pauseProfile]}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Speed Sheet: Strict LTR Slider & Symmetric 2x4 Grid */}
      <BottomSheet
        open={speedSheet}
        onClose={() => setSpeedSheet(false)}
        title="سرعة القراءة"
      >
        <div className="flex flex-col gap-5">
          <div className="text-center">
            <span
              className="text-3xl font-bold tabular-nums"
              dir="ltr"
              translate="no"
            >
              {formatRate(snapshot.rate)}
            </span>
          </div>

          <div dir="ltr">
            <input
              type="range"
              min={0.6}
              max={2.0}
              step={0.05}
              value={snapshot.rate}
              aria-label="شريط سرعة القراءة"
              onChange={(e) => {
                const v = Number(e.target.value);
                onSetRate(v);
                void onUpdateSettings({ ttsRate: v });
              }}
              className="rawi-range"
            />
            <div
              className="mt-1.5 flex justify-between text-[11px] tabular-nums"
              style={{ color: 'var(--rawi-text-soft)' }}
            >
              <span>0.6x</span>
              <span>2x</span>
            </div>
          </div>

          <div dir="ltr" className="grid grid-cols-4 gap-2">
            {SPEED_PRESETS.map((preset) => {
              const active = Math.abs(snapshot.rate - preset) < 0.03;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    onSetRate(preset);
                    void onUpdateSettings({ ttsRate: preset });
                  }}
                  className="min-h-[44px] rounded-xl text-sm font-semibold tabular-nums"
                  translate="no"
                  style={{
                    backgroundColor: active
                      ? 'var(--rawi-primary)'
                      : 'var(--rawi-surface-2)',
                    color: active ? 'var(--rawi-on-primary)' : 'var(--rawi-text)',
                  }}
                >
                  {formatRate(preset)}
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>

      {/* Clean Engine-Aware Voice Picker Sheet */}
      <BottomSheet
        open={voiceSheet}
        onClose={() => setVoiceSheet(false)}
        title="اختيار الصوت"
      >
        <div className="flex flex-col gap-4">
          {/* 4-tab Engine Switcher at top of sheet */}
          <div
            className="grid grid-cols-2 gap-1.5 rounded-2xl p-1.5 sm:grid-cols-4"
            style={{ backgroundColor: 'var(--rawi-surface-2)' }}
          >
            {(
              [
                { id: 'silma_tts', label: 'SILMA' },
                { id: 'cloud_byok', label: 'سحابي' },
                { id: 'neural_local', label: 'عصبي محلي' },
                { id: 'system', label: 'الجهاز' },
              ] as const
            ).map((tab) => {
              const active = settings.audioEngine === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => void onUpdateSettings({ audioEngine: tab.id })}
                  className="min-h-[38px] rounded-xl text-xs font-bold"
                  style={{
                    backgroundColor: active ? 'var(--rawi-primary)' : 'transparent',
                    color: active ? 'var(--rawi-on-primary)' : 'var(--rawi-text-muted)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Cloud Gemini Voices ONLY when cloud_byok active */}
          {settings.audioEngine === 'silma_tts' ? (
            <div className="flex flex-col gap-3">
              <p
                className="rounded-2xl px-4 py-3 text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--rawi-surface-2)',
                  color: 'var(--rawi-text-muted)',
                }}
              >
                يستخدم SILMA TTS v1 الصوت العربي المرجعي كصوت عربي افتراضي موحّد للمساحة العامة. يمكنك تعديل الرابط أو حجم المقطع من الإعدادات ← إعدادات متقدّمة.
              </p>
              <button
                type="button"
                onClick={() => setVoiceSheet(false)}
                className="min-h-[42px] rounded-2xl text-xs font-bold"
                style={{ backgroundColor: 'var(--rawi-primary)', color: 'var(--rawi-on-primary)' }}
              >
                حسناً
              </button>
            </div>
          ) : settings.audioEngine === 'cloud_byok' ? (
            <div className="flex flex-col gap-3">
              {/* Quick Model Toggle (Flash / Flash-Lite) */}
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'gemini-3.8-flash-tts', label: 'Flash (جودة)' },
                  { id: 'gemini-3.8-flash-lite-tts', label: 'Flash-Lite (توفير)' },
                ].map((m) => {
                  const active = settings.cloudConfig.modelId === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        void onUpdateSettings({
                          cloudConfig: { ...settings.cloudConfig, modelId: m.id },
                        })
                      }
                      className="min-h-[40px] rounded-xl text-xs font-bold"
                      style={{
                        backgroundColor: active
                          ? 'var(--rawi-accent-tint)'
                          : 'var(--rawi-surface-2)',
                        color: active ? 'var(--rawi-primary)' : 'var(--rawi-text-muted)',
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              <div
                className="flex flex-col divide-y rounded-2xl px-2"
                style={{ backgroundColor: 'var(--rawi-surface-2)' }}
              >
                {[
                  'Aoede',
                  'Kore',
                  'Charon',
                  'Fenrir',
                  'Orus',
                  'Sulafat',
                  'Achernar',
                  'Puck',
                  'Leda',
                  'Zephyr',
                ].map((voiceName) => {
                  const active = settings.cloudConfig.voiceId === voiceName;
                  return (
                    <button
                      key={voiceName}
                      type="button"
                      dir="ltr"
                      onClick={() => {
                        void onUpdateSettings({
                          cloudConfig: { ...settings.cloudConfig, voiceId: voiceName },
                        });
                        setVoiceSheet(false);
                      }}
                      className="font-mono-ltr flex min-h-[46px] w-full items-center justify-between px-3 text-left text-sm font-semibold"
                      style={{
                        borderColor: 'var(--rawi-border)',
                        color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
                      }}
                    >
                      <span>{voiceName}</span>
                      {active && <span className="text-xs">✓</span>}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onPreviewVoice(SAMPLE_ARABIC)}
                className="flex min-h-[42px] items-center justify-center gap-2 rounded-2xl text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--rawi-accent-tint)',
                  color: 'var(--rawi-primary)',
                }}
              >
                <Play size={14} />
                <span>تجربة الصوت السحابي</span>
              </button>
            </div>
          ) : settings.audioEngine === 'neural_local' ? (
            <p
              className="rounded-2xl px-4 py-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text-muted)',
              }}
            >
              إدارة وتفعيل حزم الأصوات العصبية المحلّية متاحة من الإعدادات ← البيانات والأصوات المحلّية.
            </p>
          ) : (
            <>
              {/* Smart Auto */}
              <button
                type="button"
                onClick={() => {
                  void onUpdateSettings({ ttsVoiceName: '' });
                  setVoiceSheet(false);
                }}
                className="flex min-h-[54px] w-full items-center justify-between rounded-2xl px-4 text-right"
                style={{
                  backgroundColor: !settings.ttsVoiceName
                    ? 'var(--rawi-accent-tint)'
                    : 'var(--rawi-surface-2)',
                  color: !settings.ttsVoiceName
                    ? 'var(--rawi-primary)'
                    : 'var(--rawi-text)',
                }}
              >
                <div>
              <p className="text-sm font-bold">تلقائي (ذكي حسب اللغة)</p>
              <p className="text-xs opacity-80">
                يوجه النص العربي لصوت عربي والإنجليزي لصوت إنجليزي
              </p>
            </div>
          </button>

          {/* Compact Sample Button */}
          <button
            type="button"
            onClick={() =>
              onPreviewVoice(hasArabicVoice ? SAMPLE_ARABIC : SAMPLE_ENGLISH)
            }
            className="flex min-h-[42px] items-center justify-center gap-2 rounded-2xl text-xs font-semibold"
            style={{
              backgroundColor: 'var(--rawi-surface-2)',
              color: 'var(--rawi-text)',
            }}
          >
            <Play size={14} />
            <span>
              {hasArabicVoice ? 'تجربة الصوت العربي' : 'تجربة الصوت (إنجليزي)'}
            </span>
          </button>

          {/* Arabic Voices */}
          <div>
            <h3
              className="mb-2 text-xs font-semibold"
              style={{ color: 'var(--rawi-text-soft)' }}
            >
              الأصوات العربية ({groupedVoices.arabic.length})
            </h3>
            {groupedVoices.arabic.length === 0 ? (
              <p
                className="rounded-2xl px-3.5 py-3 text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--rawi-warning-bg)',
                  color: 'var(--rawi-warning)',
                }}
              >
                {MISSING_ARABIC_VOICE_NOTICE}
              </p>
            ) : (
              <div className="flex flex-col divide-y rounded-2xl px-2" style={{ backgroundColor: 'var(--rawi-surface-2)' }}>
                {groupedVoices.arabic.map((v) => {
                  const active = settings.ttsVoiceName === v.name;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        void onUpdateSettings({ ttsVoiceName: v.name });
                        setVoiceSheet(false);
                      }}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 px-2 py-2 text-right"
                      style={{
                        borderColor: 'var(--rawi-border)',
                        color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
                      }}
                    >
                      <span className="truncate text-sm font-semibold">
                        {v.displayName}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {v.localService !== null && (
                          <span
                            className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: v.localService
                                ? 'var(--rawi-accent-tint)'
                                : 'var(--rawi-warning-bg)',
                              color: v.localService
                                ? 'var(--rawi-primary)'
                                : 'var(--rawi-warning)',
                            }}
                          >
                            {v.localService ? 'محلي' : 'شبكة'}
                          </span>
                        )}
                        <span
                          className="font-mono-ltr text-[11px]"
                          style={{ color: 'var(--rawi-text-soft)' }}
                          translate="no"
                        >
                          {v.lang}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* English Voices */}
          {groupedVoices.english.length > 0 && (
            <div>
              <h3
                className="mb-2 text-xs font-semibold"
                style={{ color: 'var(--rawi-text-soft)' }}
              >
                الأصوات الإنجليزية ({groupedVoices.english.length})
              </h3>
              <div className="flex flex-col divide-y rounded-2xl px-2" style={{ backgroundColor: 'var(--rawi-surface-2)' }}>
                {groupedVoices.english.slice(0, 14).map((v) => {
                  const active = settings.ttsVoiceName === v.name;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        void onUpdateSettings({ ttsVoiceName: v.name });
                        setVoiceSheet(false);
                      }}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 px-2 py-2 text-right"
                      style={{
                        borderColor: 'var(--rawi-border)',
                        color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
                      }}
                    >
                      <span className="truncate text-sm font-semibold">
                        {v.displayName}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {v.localService !== null && (
                          <span
                            className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: v.localService
                                ? 'var(--rawi-accent-tint)'
                                : 'var(--rawi-warning-bg)',
                              color: v.localService
                                ? 'var(--rawi-primary)'
                                : 'var(--rawi-warning)',
                            }}
                          >
                            {v.localService ? 'محلي' : 'شبكة'}
                          </span>
                        )}
                        <span
                          className="font-mono-ltr text-[11px]"
                          style={{ color: 'var(--rawi-text-soft)' }}
                          translate="no"
                        >
                          {v.lang}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Other Languages Accordion (collapsed by default) */}
          {groupedVoices.other.length > 0 && (
            <div>
              <button
                type="button"
                aria-expanded={otherLangsExpanded}
                onClick={() => setOtherLangsExpanded((v) => !v)}
                className="flex min-h-[44px] w-full items-center justify-between rounded-2xl px-3.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--rawi-surface-2)',
                  color: 'var(--rawi-text-muted)',
                }}
              >
                <span className="tabular-nums">
                  لغات أخرى ({groupedVoices.other.length})
                </span>
                <ChevronDown
                  size={16}
                  className={`transition-transform ${
                    otherLangsExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {otherLangsExpanded && (
                <div className="mt-2 flex flex-col divide-y rounded-2xl px-2" style={{ backgroundColor: 'var(--rawi-surface-2)' }}>
                  {groupedVoices.other.map((v) => {
                    const active = settings.ttsVoiceName === v.name;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          void onUpdateSettings({ ttsVoiceName: v.name });
                          setVoiceSheet(false);
                        }}
                        className="flex min-h-[46px] w-full items-center justify-between gap-3 px-2 py-2 text-right"
                        style={{
                          borderColor: 'var(--rawi-border)',
                          color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
                        }}
                      >
                        <span className="truncate text-sm font-medium">
                          {v.displayName}
                        </span>
                        <span
                          className="font-mono-ltr shrink-0 text-[11px]"
                          style={{ color: 'var(--rawi-text-soft)' }}
                          translate="no"
                        >
                          {v.lang}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
            </>
          )}
        </div>
      </BottomSheet>

      {/* Sleep Timer Sheet */}
      <BottomSheet
        open={sleepSheet}
        onClose={() => setSleepSheet(false)}
        title="مؤقّت النوم"
      >
        <div className="grid grid-cols-2 gap-2.5">
          {SLEEP_OPTIONS.map((opt) => {
            const active = snapshot.sleepTimerMode === opt.value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => {
                  onSetSleepTimer(opt.value);
                  setSleepSheet(false);
                }}
                className="min-h-[46px] rounded-2xl text-sm font-semibold tabular-nums"
                style={{
                  backgroundColor: active
                    ? 'var(--rawi-primary)'
                    : 'var(--rawi-surface-2)',
                  color: active ? 'var(--rawi-on-primary)' : 'var(--rawi-text)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* Breathing Pause Profile Sheet */}
      <BottomSheet
        open={pauseSheet}
        onClose={() => setPauseSheet(false)}
        title="فواصل التنفّس"
      >
        <div className="flex flex-col gap-2">
          {(
            [
              {
                id: 'calm',
                title: 'هادئ',
                desc: 'وقفات أطول بين الجمل والفقرات للتأمل والاستيعاب.',
              },
              {
                id: 'natural',
                title: 'طبيعي',
                desc: 'إيقاع متوازن يحاكي القراءة الصوتية الهادئة.',
              },
              {
                id: 'brisk',
                title: 'سريع',
                desc: 'فواصل أقصر لمتابعة أسرع للنصوص الطويلة.',
              },
            ] as const
          ).map((item) => {
            const active = settings.pauseProfile === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  void onUpdateSettings({ pauseProfile: item.id });
                  setPauseSheet(false);
                }}
                className="rounded-2xl px-4 py-3.5 text-right"
                style={{
                  backgroundColor: active
                    ? 'var(--rawi-accent-tint)'
                    : 'var(--rawi-surface-2)',
                  color: 'var(--rawi-text)',
                }}
              >
                <p
                  className="text-sm font-bold"
                  style={{ color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)' }}
                >
                  {item.title}
                </p>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </div>
  );
};
