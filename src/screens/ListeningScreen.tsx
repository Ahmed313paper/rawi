import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Gauge,
  Mic,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Wind,
} from 'lucide-react';
import type {
  AppSettings,
  AudioCue,
  Book,
  Chapter,
  PauseProfile,
  PlaybackSnapshot,
  SleepTimerMode,
  SpeechChunk,
} from '../types/rawi';
import { detectParagraphDir, formatTimeSec } from '../lib/text/direction';
import { chunkChapterParagraphs } from '../lib/tts/speechChunker';
import type { TtsVoiceInfo } from '../lib/tts/ttsAdapter';
import { RawiLogo } from '../components/RawiLogo';
import { BottomSheet } from '../components/BottomSheet';

interface ListeningScreenProps {
  book: Book | null;
  chapters: Chapter[];
  settings: AppSettings;
  snapshot: PlaybackSnapshot;
  voices: TtsVoiceInfo[];
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onJumpChunk: (chapterIndex: number, chunkIndex: number) => void;
  onSeekAudio: (sec: number) => void;
  onSkipAudio: (deltaSec: number) => void;
  onSetRate: (rate: number) => void;
  onSetSleepTimer: (mode: SleepTimerMode) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onBackToLibrary: () => void;
}

const SPEED_PRESETS = [0.75, 0.9, 1.0, 1.15, 1.35, 1.6, 2.0];
const SLEEP_OPTIONS: Array<{ value: SleepTimerMode; label: string }> = [
  { value: null, label: 'إيقاف المؤقت' },
  { value: 10, label: '10 دقائق' },
  { value: 15, label: '15 دقيقة' },
  { value: 30, label: '30 دقيقة' },
  { value: 45, label: '45 دقيقة' },
  { value: 60, label: '60 دقيقة' },
  { value: 'chapter', label: 'نهاية الفصل' },
];

export const ListeningScreen: React.FC<ListeningScreenProps> = ({
  book,
  chapters,
  settings,
  snapshot,
  voices,
  onTogglePlay,
  onPrev,
  onNext,
  onJumpChunk,
  onSeekAudio,
  onSkipAudio,
  onSetRate,
  onSetSleepTimer,
  onUpdateSettings,
  onBackToLibrary,
}) => {
  const [speedSheet, setSpeedSheet] = useState(false);
  const [voiceSheet, setVoiceSheet] = useState(false);
  const [sleepSheet, setSleepSheet] = useState(false);
  const [pauseSheet, setPauseSheet] = useState(false);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const isPlaying = snapshot.status === 'playing' || snapshot.status === 'loading';
  const isAudioMode = book?.kind === 'audio';
  const currentChapter = chapters[snapshot.chapterIndex] || chapters[0] || null;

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
      activeLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [snapshot.chunkIndex, snapshot.cueIndex]);

  if (!book) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="text-base font-bold">لا يوجد كتاب قيد الاستماع</p>
        <p className="mt-1 text-sm" style={{ color: 'var(--rawi-text-muted)' }}>
          اختر كتاباً أو ملفاً صوتياً من المكتبة لبدء جلسة استماع هادئة.
        </p>
        <button
          type="button"
          onClick={onBackToLibrary}
          className="mt-5 min-h-[44px] rounded-2xl px-6 text-sm font-semibold"
          style={{
            backgroundColor: 'var(--rawi-primary)',
            color: 'var(--rawi-on-primary)',
          }}
        >
          تصفّح المكتبة
        </button>
      </div>
    );
  }

  const sleepRemainingLabel = (() => {
    if (snapshot.sleepTimerMode === 'chapter') return 'نهاية الفصل';
    if (typeof snapshot.sleepTimerMode === 'number' && snapshot.sleepTimerEndsAt) {
      const secsLeft = Math.max(0, Math.ceil((snapshot.sleepTimerEndsAt - Date.now()) / 1000));
      return formatTimeSec(secsLeft);
    }
    return 'مؤقت النوم';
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
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col px-4 pt-4 pb-4">
        {/* Compact Visual Stage */}
        <div className="flex shrink-0 flex-col items-center text-center">
          <div
            className={`flex items-center gap-4 ${isPlaying ? 'rawi-eq-playing' : ''}`}
          >
            {/* Left subtle equalizer */}
            <div className="flex h-7 items-end gap-1" aria-hidden="true">
              {[0.9, 1.2, 0.8].map((dur, idx) => (
                <span
                  key={idx}
                  className="rawi-eq-bar h-full w-1 rounded-full"
                  style={{
                    backgroundColor: 'var(--rawi-brand)',
                    ['--eq-dur' as string]: `${dur}s`,
                    ['--eq-delay' as string]: `${idx * 0.18}s`,
                  }}
                />
              ))}
            </div>

            <RawiLogo size={46} variant="badge" />

            {/* Right subtle equalizer */}
            <div className="flex h-7 items-end gap-1" aria-hidden="true">
              {[1.0, 1.25, 0.85].map((dur, idx) => (
                <span
                  key={idx}
                  className="rawi-eq-bar h-full w-1 rounded-full"
                  style={{
                    backgroundColor: 'var(--rawi-brand)',
                    ['--eq-dur' as string]: `${dur}s`,
                    ['--eq-delay' as string]: `${(idx + 1) * 0.16}s`,
                  }}
                />
              ))}
            </div>
          </div>

          <h1 className="mt-3 max-w-md truncate text-base font-bold">{book.title}</h1>
          <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
            {currentChapter?.title || book.author}
          </p>

          {snapshot.errorMessage && (
            <p
              className="mt-2 rounded-xl px-3 py-1.5 text-xs"
              style={{
                backgroundColor: 'var(--rawi-warning-bg)',
                color: 'var(--rawi-warning)',
              }}
            >
              {snapshot.errorMessage}
            </p>
          )}
        </div>

        {/* Teleprompter Area */}
        <div
          className="rawi-scroll my-4 min-h-0 flex-1 overflow-y-auto rounded-3xl px-4 py-6"
          style={{
            backgroundColor: 'var(--rawi-surface)',
            border: '1px solid var(--rawi-border)',
          }}
        >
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
                      className={`w-full rounded-2xl px-4 py-2.5 text-start transition-colors ${
                        dir === 'rtl' ? 'font-reader-naskh' : ''
                      }`}
                      style={{
                        backgroundColor: isActive
                          ? 'var(--rawi-sentence-tint)'
                          : 'transparent',
                        color: isActive ? 'var(--rawi-text)' : 'var(--rawi-text-muted)',
                        fontSize: isActive ? '1.25rem' : '1.05rem',
                        fontWeight: isActive ? 600 : 400,
                        lineHeight: 1.75,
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
                  لم يتم إرفاق ملف نص متزامن (SRT / VTT / LRC) لهذا الكتاب الصوتي.
                </p>
              </div>
            )
          ) : (
            <div className="flex flex-col gap-3">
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
                      color: isActive ? 'var(--rawi-text)' : 'var(--rawi-text-muted)',
                      fontSize: isActive ? '1.3rem' : '1.05rem',
                      fontWeight: isActive ? 600 : 400,
                      lineHeight: 1.8,
                      opacity: isActive ? 1 : 0.78,
                    }}
                  >
                    {renderHighlightedChunk(chunk, isActive)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Scrubber + Counter */}
        <div className="shrink-0">
          {isAudioMode ? (
            <div className="flex flex-col gap-1">
              <input
                type="range"
                min={0}
                max={Math.max(1, snapshot.audioDurationSec || 1)}
                step={1}
                value={Math.min(snapshot.audioTimeSec, snapshot.audioDurationSec || 1)}
                onChange={(e) => onSeekAudio(Number(e.target.value))}
                aria-label="تقديم أو تأخير الصوت"
                className="rawi-range"
              />
              <div
                className="flex items-center justify-between text-xs tabular-nums"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <span dir="ltr">{formatTimeSec(snapshot.audioTimeSec)}</span>
                <span dir="ltr">{formatTimeSec(snapshot.audioDurationSec)}</span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1">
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
              <div
                className="flex items-center justify-between text-xs tabular-nums"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <span>
                  الجملة {chunks.length > 0 ? snapshot.chunkIndex + 1 : 0} من {chunks.length}
                </span>
                <span>
                  الفصل {snapshot.chapterIndex + 1} من {chapters.length}
                </span>
              </div>
            </div>
          )}

          {/* Transport Row */}
          <div className="mt-3 flex items-center justify-center gap-3 sm:gap-5">
            {isAudioMode && (
              <button
                type="button"
                onClick={() => onSkipAudio(-15)}
                aria-label="تأخير 15 ثانية"
                className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)]"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <RotateCw size={20} />
              </button>
            )}

            <button
              type="button"
              onClick={onPrev}
              aria-label="السابق"
              className="flex h-12 w-12 items-center justify-center rounded-full transition-colors hover:bg-[var(--rawi-surface-2)]"
              style={{
                backgroundColor: 'var(--rawi-surface)',
                border: '1px solid var(--rawi-border)',
              }}
            >
              <ChevronRight size={22} />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
              className="flex h-16 w-16 items-center justify-center rounded-full shadow-md transition-transform active:scale-95"
              style={{
                backgroundColor: 'var(--rawi-primary)',
                color: 'var(--rawi-on-primary)',
              }}
            >
              {isPlaying ? (
                <Pause size={26} />
              ) : (
                <Play size={26} className="translate-x-[1px]" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="التالي"
              className="flex h-12 w-12 items-center justify-center rounded-full transition-colors hover:bg-[var(--rawi-surface-2)]"
              style={{
                backgroundColor: 'var(--rawi-surface)',
                border: '1px solid var(--rawi-border)',
              }}
            >
              <ChevronLeft size={22} />
            </button>

            {isAudioMode && (
              <button
                type="button"
                onClick={() => onSkipAudio(15)}
                aria-label="تقديم 15 ثانية"
                className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)]"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <RotateCcw size={20} />
              </button>
            )}
          </div>

          {/* Utility Action Buttons */}
          <div className="mt-4 grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => setSpeedSheet(true)}
              className="flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            >
              <Gauge size={16} />
              <span className="tabular-nums" dir="ltr">
                {snapshot.rate.toFixed(2).replace(/\.00$/, '')}x
              </span>
            </button>

            <button
              type="button"
              onClick={() => setVoiceSheet(true)}
              className="flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            >
              <Mic size={16} />
              <span>الصوت</span>
            </button>

            <button
              type="button"
              onClick={() => setSleepSheet(true)}
              className="flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold"
              style={{
                backgroundColor: snapshot.sleepTimerMode
                  ? 'var(--rawi-accent-tint)'
                  : 'var(--rawi-surface-2)',
                color: snapshot.sleepTimerMode
                  ? 'var(--rawi-primary)'
                  : 'var(--rawi-text)',
              }}
            >
              <Moon size={16} />
              <span className="truncate max-w-full tabular-nums">
                {sleepRemainingLabel}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPauseSheet(true)}
              className="flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            >
              <Wind size={16} />
              <span>{pauseLabel[settings.pauseProfile]}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Speed Sheet */}
      <BottomSheet
        open={speedSheet}
        onClose={() => setSpeedSheet(false)}
        title="سرعة القراءة"
      >
        <div className="flex flex-col gap-5">
          <div className="text-center">
            <span className="text-3xl font-bold tabular-nums" dir="ltr">
              {snapshot.rate.toFixed(2).replace(/\.00$/, '')}x
            </span>
          </div>
          <input
            type="range"
            min={0.6}
            max={2.0}
            step={0.05}
            value={snapshot.rate}
            onChange={(e) => {
              const v = Number(e.target.value);
              onSetRate(v);
              void onUpdateSettings({ ttsRate: v });
            }}
            className="rawi-range"
          />
          <div className="grid grid-cols-4 gap-2">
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
                  className="min-h-[42px] rounded-xl text-sm font-semibold tabular-nums"
                  dir="ltr"
                  style={{
                    backgroundColor: active
                      ? 'var(--rawi-primary)'
                      : 'var(--rawi-surface-2)',
                    color: active ? 'var(--rawi-on-primary)' : 'var(--rawi-text)',
                  }}
                >
                  {preset}x
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>

      {/* Voice Sheet */}
      <BottomSheet
        open={voiceSheet}
        onClose={() => setVoiceSheet(false)}
        title="اختيار الصوت"
      >
        {voices.length === 0 ? (
          <p className="py-4 text-sm leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
            لم يعرض المتصفح قائمة أصوات محلية بعد. يمكنك المتابعة بالوضع المتزامن الهادئ،
            وستتوفّر أصوات النظام الأصلية بالكامل داخل نسخة أندرويد.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                void onUpdateSettings({ ttsVoiceName: '' });
                setVoiceSheet(false);
              }}
              className="flex min-h-[50px] items-center justify-between rounded-2xl px-4 text-right text-sm font-semibold"
              style={{
                backgroundColor: !settings.ttsVoiceName
                  ? 'var(--rawi-accent-tint)'
                  : 'var(--rawi-surface-2)',
              }}
            >
              <span>تلقائي (يفضّل العربية المحلية)</span>
            </button>
            {voices.slice(0, 30).map((v) => {
              const active = settings.ttsVoiceName === v.name;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    void onUpdateSettings({ ttsVoiceName: v.name });
                    setVoiceSheet(false);
                  }}
                  className="flex min-h-[52px] items-center justify-between rounded-2xl px-4 py-2 text-right"
                  style={{
                    backgroundColor: active
                      ? 'var(--rawi-accent-tint)'
                      : 'var(--rawi-surface-2)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{v.name}</p>
                    <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                      <span dir="ltr" translate="no">
                        {v.lang}
                      </span>
                      {' · '}
                      {v.localService === true
                        ? 'محلي'
                        : v.localService === false
                        ? 'يتطلب اتصالاً'
                        : 'غير محدّد'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </BottomSheet>

      {/* Sleep Timer Sheet */}
      <BottomSheet
        open={sleepSheet}
        onClose={() => setSleepSheet(false)}
        title="مؤقت النوم"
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
                className="min-h-[46px] rounded-2xl text-sm font-semibold"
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

      {/* Pause Profile Sheet */}
      <BottomSheet
        open={pauseSheet}
        onClose={() => setPauseSheet(false)}
        title="فواصل التنفس"
      >
        <div className="flex flex-col gap-2.5">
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
                  border: active
                    ? '1px solid var(--rawi-primary)'
                    : '1px solid transparent',
                }}
              >
                <p className="text-sm font-bold">{item.title}</p>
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
