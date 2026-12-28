import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Copy,
  Headphones,
  List,
  Loader2,
  Pause,
  Play,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Book,
  BookmarkColor,
  Chapter,
  PlaybackSnapshot,
  ReaderFontFamily,
  ReaderPaperMode,
  ReadingProgress,
  SpeechChunk,
} from '../types/rawi';
import { detectParagraphDir } from '../lib/text/direction';
import { chunkChapterParagraphs } from '../lib/tts/speechChunker';
import { BottomSheet } from '../components/BottomSheet';

interface ReaderScreenProps {
  book: Book | null;
  chapters: Chapter[];
  chapterIndex: number;
  settings: AppSettings;
  snapshot: PlaybackSnapshot;
  onSelectChapter: (idx: number) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onListenFromChunk: (chapterIndex: number, chunkIndex: number) => void;
  savedProgress?: ReadingProgress | null;
  onResumeSaved?: (progress: ReadingProgress) => void;
  onTogglePlay?: () => void;
  onAddBookmark: (params: {
    chapterIndex: number;
    chunkIndex: number;
    charStart: number;
    charEnd: number;
    excerpt: string;
    color: BookmarkColor;
    note: string;
  }) => Promise<void>;
  onBackToLibrary: () => void;
  onNotify: (msg: string) => void;
  tocOpen: boolean;
  onSetTocOpen: (open: boolean) => void;
  aaOpen: boolean;
  onSetAaOpen: (open: boolean) => void;
}

const FONT_CLASS: Record<ReaderFontFamily, string> = {
  naskh: 'font-reader-naskh',
  amiri: 'font-reader-amiri',
  cairo: 'font-reader-cairo',
  system: 'font-reader-system',
};

const BOOKMARK_COLORS: Array<{ id: BookmarkColor; label: string; swatch: string }> = [
  { id: 'teal', label: 'فيروزي', swatch: '#7BC9C9' },
  { id: 'amber', label: 'كهرماني', swatch: '#D97706' },
  { id: 'rose', label: 'وردي', swatch: '#BE123C' },
  { id: 'slate', label: 'رمادي', swatch: '#64748B' },
];

export const ReaderScreen: React.FC<ReaderScreenProps> = ({
  book,
  chapters,
  chapterIndex,
  settings,
  snapshot,
  onSelectChapter,
  onUpdateSettings,
  onListenFromChunk,
  savedProgress,
  onResumeSaved,
  onTogglePlay,
  onAddBookmark,
  onBackToLibrary,
  onNotify,
  tocOpen,
  onSetTocOpen,
  aaOpen,
  onSetAaOpen,
}) => {
  const [selectedChunk, setSelectedChunk] = useState<SpeechChunk | null>(null);
  const [bookmarkDraftChunk, setBookmarkDraftChunk] = useState<SpeechChunk | null>(null);
  const [bmColor, setBmColor] = useState<BookmarkColor>('teal');
  const [bmNote, setBmNote] = useState('');
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const activeChunkRef = useRef<HTMLSpanElement | null>(null);
  const isPlayingThisBook =
    snapshot.bookId === book?.id &&
    (snapshot.status === 'playing' || snapshot.status === 'loading');

  const chapter = chapters[chapterIndex] || chapters[0] || null;

  const chunks = useMemo(() => {
    if (!chapter) return [];
    return chunkChapterParagraphs(chapter.index, chapter.paragraphs, {
      pauseProfile: settings.pauseProfile,
      stripTatweelForTts: settings.stripTatweelForTts,
      stripDiacriticsForTts: settings.stripDiacriticsForTts,
    });
  }, [
    chapter,
    settings.pauseProfile,
    settings.stripTatweelForTts,
    settings.stripDiacriticsForTts,
  ]);

  const chunksByParagraph = useMemo(() => {
    const map = new Map<number, SpeechChunk[]>();
    chunks.forEach((ch) => {
      const arr = map.get(ch.paragraphIndex) || [];
      arr.push(ch);
      map.set(ch.paragraphIndex, arr);
    });
    return map;
  }, [chunks]);

  const isThisBookActive = snapshot.bookId === book?.id;
  const activeChunkIdx =
    isThisBookActive && snapshot.chapterIndex === chapterIndex
      ? snapshot.chunkIndex
      : -1;

  useEffect(() => {
    if (
      settings.autoScrollReader &&
      snapshot.status === 'playing' &&
      activeChunkIdx >= 0 &&
      activeChunkRef.current
    ) {
      activeChunkRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeChunkIdx, settings.autoScrollReader, snapshot.status]);

  useEffect(() => {
    setSelectedChunk(null);
  }, [chapterIndex, book?.id]);

  const paperVars = useMemo((): React.CSSProperties => {
    const mode: ReaderPaperMode = settings.readerPaper;
    if (mode === 'paper') {
      return { backgroundColor: 'var(--rawi-paper-bg)', color: 'var(--rawi-paper-text)' };
    }
    if (mode === 'light') {
      return { backgroundColor: '#FFFFFF', color: '#0F1C1C' };
    }
    if (mode === 'dark') {
      return { backgroundColor: '#0E1515', color: '#EDF4F4' };
    }
    if (mode === 'oled') {
      return { backgroundColor: '#000000', color: '#EDF4F4' };
    }
    return { backgroundColor: 'var(--rawi-bg)', color: 'var(--rawi-text)' };
  }, [settings.readerPaper]);

  const paperMutedColor =
    settings.readerPaper === 'paper'
      ? 'var(--rawi-paper-muted)'
      : settings.readerPaper === 'light'
      ? '#506161'
      : settings.readerPaper === 'dark' || settings.readerPaper === 'oled'
      ? '#9EB3B3'
      : 'var(--rawi-text-muted)';

  if (!book || !chapter) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="text-base font-bold">اختر كتاباً للبدء بالقراءة</p>
        <p className="mt-1 text-sm" style={{ color: 'var(--rawi-text-muted)' }}>
          افتح أي كتاب من المكتبة لقراءته بتنسيق مريح ومزامنة صوتية.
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
          العودة إلى المكتبة
        </button>
      </div>
    );
  }

  const handleCopyChunk = async (chunk: SpeechChunk) => {
    try {
      await navigator.clipboard.writeText(chunk.text);
      onNotify('تم نسخ الجملة.');
    } catch {
      onNotify('تعذّر النسخ التلقائي.');
    }
    setSelectedChunk(null);
  };

  const handleSaveBookmark = async () => {
    if (!bookmarkDraftChunk) return;
    await onAddBookmark({
      chapterIndex,
      chunkIndex: bookmarkDraftChunk.index,
      charStart: bookmarkDraftChunk.charStart,
      charEnd: bookmarkDraftChunk.charEnd,
      excerpt: bookmarkDraftChunk.text,
      color: bmColor,
      note: bmNote,
    });
    setBookmarkDraftChunk(null);
    setSelectedChunk(null);
    setBmNote('');
    onNotify('تمت إضافة العلامة.');
  };

  const renderChunkText = (chunk: SpeechChunk, isActive: boolean) => {
    if (
      isActive &&
      snapshot.wordRange &&
      snapshot.status === 'playing' &&
      snapshot.wordRange.end > snapshot.wordRange.start
    ) {
      const s = Math.max(0, Math.min(snapshot.wordRange.start, chunk.text.length));
      const e = Math.max(s, Math.min(snapshot.wordRange.end, chunk.text.length));
      return (
        <>
          {chunk.text.slice(0, s)}
          <span
            className="rounded px-0.5 transition-colors"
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
    <div className="relative flex min-h-0 flex-1 flex-col" style={paperVars}>
      {/* Single Focused Reader Top Bar (no double header!): Title RIGHT, TOC + Aa + Back LEFT */}
      <header
        className="shrink-0 pt-safe"
        style={{
          borderBottom: '1px solid var(--rawi-border)',
          backgroundColor:
            settings.readerPaper === 'auto' ? 'var(--rawi-surface)' : 'transparent',
        }}
      >
        <div className="mx-auto flex h-[54px] max-w-4xl items-center justify-between gap-2 px-3">
          <div className="min-w-0 flex-1 pr-1">
            <h1 className="truncate text-sm font-bold leading-tight">{book.title}</h1>
            <p
              className="mt-0.5 truncate text-[11px] tabular-nums"
              style={{ color: paperMutedColor }}
            >
              الفصل {chapterIndex + 1} من {chapters.length}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => onSetTocOpen(true)}
              aria-label="فهرس الفصول"
              className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/5 dark:hover:bg-white/10"
            >
              <List size={19} />
            </button>
            <button
              type="button"
              onClick={() => onSetAaOpen(true)}
              aria-label="إعدادات الخط والورق"
              className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold transition-colors hover:bg-black/5 dark:hover:bg-white/10"
            >
              <span dir="ltr" translate="no">
                Aa
              </span>
            </button>
            <button
              type="button"
              onClick={onBackToLibrary}
              aria-label="رجوع إلى المكتبة"
              className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ArrowLeft size={20} />
            </button>
          </div>
        </div>
      </header>

      {/* Compact Top Resume Bar in Manual Reading Mode */}
      {!isPlayingThisBook &&
        !resumeDismissed &&
        savedProgress &&
        savedProgress.currentWordText &&
        onResumeSaved &&
        chunks.length > 0 && (
          <div
            className="mx-3 mt-2 flex shrink-0 items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-xs"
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
            <button
              type="button"
              onClick={() => setResumeDismissed(true)}
              aria-label="إخفاء شريط المتابعة"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
              style={{ color: 'var(--rawi-text-muted)' }}
            >
              <X size={14} />
            </button>
          </div>
        )}

      {/* Scrollable Reading Column */}
      <div className="rawi-scroll min-h-0 flex-1 overflow-y-auto overflow-x-clip">
        <article
          dir={book.dir}
          className={`mx-auto w-full max-w-2xl py-8 pb-28 ${FONT_CLASS[settings.fontFamily]}`}
          style={{
            paddingLeft: `${settings.marginX}px`,
            paddingRight: `${settings.marginX}px`,
            fontSize: `${settings.fontSize}px`,
            lineHeight: settings.lineHeight,
          }}
        >
          <h2 className="mb-8 text-center text-[1.2em] font-bold leading-snug">
            {chapter.title}
          </h2>

          <div className="space-y-6">
            {chapter.paragraphs.map((paragraph, pIdx) => {
              const pDir = detectParagraphDir(paragraph, book.dir);
              const pChunks = chunksByParagraph.get(pIdx) || [];

              return (
                <p
                  key={`${chapter.id}_p_${pIdx}`}
                  dir={pDir}
                  className={pDir === 'rtl' ? 'text-right' : 'text-left'}
                >
                  {pChunks.length === 0
                    ? paragraph
                    : pChunks.map((chunk, i) => {
                        const isActive = chunk.index === activeChunkIdx;
                        const isSelected = selectedChunk?.index === chunk.index;
                        return (
                          <React.Fragment key={chunk.index}>
                            <span
                              ref={isActive ? activeChunkRef : undefined}
                              role="button"
                              tabIndex={0}
                              onClick={() => setSelectedChunk(isSelected ? null : chunk)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedChunk(isSelected ? null : chunk);
                                }
                              }}
                              className="cursor-pointer rounded-md px-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#7BC9C9]"
                              style={{
                                backgroundColor: isActive
                                  ? 'var(--rawi-sentence-tint)'
                                  : isSelected
                                  ? 'var(--rawi-accent-tint)'
                                  : 'transparent',
                              }}
                            >
                              {renderChunkText(chunk, isActive)}
                            </span>
                            {i < pChunks.length - 1 ? ' ' : ''}
                          </React.Fragment>
                        );
                      })}
                </p>
              );
            })}
          </div>

          {chapters.length > 1 && (
            <div
              className="mt-12 flex items-center justify-between gap-3 pt-6 font-sans text-sm"
              style={{ borderTop: '1px solid var(--rawi-border)' }}
            >
              <button
                type="button"
                disabled={chapterIndex <= 0}
                onClick={() => onSelectChapter(chapterIndex - 1)}
                className="flex min-h-[44px] items-center gap-1.5 rounded-2xl px-4 font-semibold disabled:opacity-35"
                style={{
                  backgroundColor: 'var(--rawi-surface-2)',
                  color: 'var(--rawi-text)',
                }}
              >
                <ChevronRight size={17} />
                <span>الفصل السابق</span>
              </button>
              <button
                type="button"
                disabled={chapterIndex >= chapters.length - 1}
                onClick={() => onSelectChapter(chapterIndex + 1)}
                className="flex min-h-[44px] items-center gap-1.5 rounded-2xl px-4 font-semibold disabled:opacity-35"
                style={{
                  backgroundColor: 'var(--rawi-surface-2)',
                  color: 'var(--rawi-text)',
                }}
              >
                <span>الفصل التالي</span>
                <ChevronLeft size={17} />
              </button>
            </div>
          )}
        </article>
      </div>

      {/* Contextual Sentence Action Pill */}
      {selectedChunk && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-3 pb-safe">
          <div
            className="rawi-sheet-in pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full px-2 py-1.5 shadow-lg"
            style={{
              backgroundColor: 'var(--rawi-surface)',
              border: '1px solid var(--rawi-border-strong)',
              color: 'var(--rawi-text)',
            }}
          >
            <button
              type="button"
              onClick={() => {
                onListenFromChunk(chapterIndex, selectedChunk.index);
                setSelectedChunk(null);
              }}
              className="flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--rawi-primary)',
                color: 'var(--rawi-on-primary)',
              }}
            >
              <Headphones size={14} />
              <span>استمع من هنا</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBookmarkDraftChunk(selectedChunk);
                setBmColor('teal');
                setBmNote('');
              }}
              className="flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold hover:bg-[var(--rawi-surface-2)]"
            >
              <BookmarkPlus size={15} />
              <span>علامة</span>
            </button>

            <button
              type="button"
              onClick={() => handleCopyChunk(selectedChunk)}
              className="flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold hover:bg-[var(--rawi-surface-2)]"
            >
              <Copy size={14} />
              <span>نسخ</span>
            </button>
          </div>
        </div>
      )}

      {/* Floating compact Play / Resume Pill inside Manual Reading Mode */}
      <button
        type="button"
        onClick={() => {
          if (isPlayingThisBook && onTogglePlay) {
            onTogglePlay();
          } else if (savedProgress && onResumeSaved) {
            onResumeSaved(savedProgress);
          } else {
            onListenFromChunk(chapterIndex, 0);
          }
        }}
        aria-label={isPlayingThisBook ? 'إيقاف مؤقت' : 'استماع من آخر موضع'}
        className="fixed left-4 bottom-6 z-30 flex h-12 items-center gap-2 rounded-full px-4 text-xs font-bold shadow-lg transition-transform active:scale-95"
        style={{
          backgroundColor: 'var(--rawi-primary)',
          color: 'var(--rawi-on-primary)',
        }}
      >
        {snapshot.status === 'loading' ? (
          <>
            <Loader2 size={16} className="animate-spin" />
            <span>جارٍ توليد الصوت…</span>
          </>
        ) : isPlayingThisBook ? (
          <>
            <Pause size={16} />
            <span>إيقاف مؤقت</span>
          </>
        ) : (
          <>
            <Play size={16} className="translate-x-[1px]" />
            <span>{savedProgress?.currentWordText ? 'استئناف' : 'استمع'}</span>
          </>
        )}
      </button>

      {/* TOC Drawer */}
      <BottomSheet
        open={tocOpen}
        onClose={() => onSetTocOpen(false)}
        title="فهرس الفصول"
      >
        <div className="flex flex-col divide-y" style={{ borderColor: 'var(--rawi-border)' }}>
          {chapters.map((ch) => {
            const active = ch.index === chapterIndex;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  onSelectChapter(ch.index);
                  onSetTocOpen(false);
                }}
                className="flex min-h-[52px] w-full items-center justify-between px-2 py-3 text-right transition-colors hover:bg-[var(--rawi-surface-2)] rounded-xl"
              >
                <span
                  className="text-sm font-semibold"
                  style={{
                    color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
                  }}
                >
                  {ch.title}
                </span>
                <span
                  className="text-xs tabular-nums"
                  style={{ color: 'var(--rawi-text-soft)' }}
                >
                  {ch.index + 1} / {chapters.length}
                </span>
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* Typography & Paper Sheet */}
      <BottomSheet
        open={aaOpen}
        onClose={() => onSetAaOpen(false)}
        title="الخط ولون الورق"
      >
        <div className="flex flex-col gap-5">
          <div>
            <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
              خلفية القراءة
            </p>
            <div className="grid grid-cols-5 gap-2">
              {(
                [
                  { id: 'auto', label: 'تلقائي', bg: 'var(--rawi-bg)' },
                  { id: 'paper', label: 'ورقي', bg: '#F7F1E3' },
                  { id: 'light', label: 'فاتح', bg: '#FFFFFF' },
                  { id: 'dark', label: 'داكن', bg: '#0E1515' },
                  { id: 'oled', label: 'OLED', bg: '#000000' },
                ] as const
              ).map((opt) => {
                const active = settings.readerPaper === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void onUpdateSettings({ readerPaper: opt.id })}
                    className="flex flex-col items-center gap-1.5 rounded-xl p-2 text-xs font-semibold"
                    style={{
                      backgroundColor: active ? 'var(--rawi-accent-tint)' : 'transparent',
                      border: active
                        ? '1.5px solid var(--rawi-primary)'
                        : '1px solid var(--rawi-border)',
                    }}
                  >
                    <span
                      className="h-6 w-full rounded-md"
                      style={{
                        backgroundColor: opt.bg,
                        border: '1px solid rgba(128,128,128,0.28)',
                      }}
                    />
                    <span translate={opt.id === 'oled' ? 'no' : undefined}>
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
              نوع الخط
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'naskh', label: 'نسخ (Noto Naskh)' },
                  { id: 'amiri', label: 'أميري (Amiri)' },
                  { id: 'cairo', label: 'كايرو (Cairo)' },
                  { id: 'system', label: 'خط النظام' },
                ] as const
              ).map((opt) => {
                const active = settings.fontFamily === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void onUpdateSettings({ fontFamily: opt.id })}
                    className={`min-h-[44px] rounded-xl px-3 text-sm font-semibold ${FONT_CLASS[opt.id]}`}
                    style={{
                      backgroundColor: active
                        ? 'var(--rawi-accent-tint)'
                        : 'var(--rawi-surface-2)',
                      color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                <span style={{ color: 'var(--rawi-text-muted)' }}>حجم الخط</span>
                <span className="tabular-nums font-mono-ltr">{settings.fontSize}px</span>
              </div>
              <input
                type="range"
                min={16}
                max={32}
                step={1}
                value={settings.fontSize}
                onChange={(e) =>
                  void onUpdateSettings({ fontSize: Number(e.target.value) })
                }
                className="rawi-range"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                <span style={{ color: 'var(--rawi-text-muted)' }}>تباعد الأسطر</span>
                <span className="tabular-nums font-mono-ltr">
                  {settings.lineHeight.toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={1.4}
                max={2.4}
                step={0.1}
                value={settings.lineHeight}
                onChange={(e) =>
                  void onUpdateSettings({ lineHeight: Number(e.target.value) })
                }
                className="rawi-range"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                <span style={{ color: 'var(--rawi-text-muted)' }}>الهوامش الجانبية</span>
                <span className="tabular-nums font-mono-ltr">{settings.marginX}px</span>
              </div>
              <input
                type="range"
                min={12}
                max={48}
                step={4}
                value={settings.marginX}
                onChange={(e) =>
                  void onUpdateSettings({ marginX: Number(e.target.value) })
                }
                className="rawi-range"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              void onUpdateSettings({ autoScrollReader: !settings.autoScrollReader })
            }
            className="flex min-h-[48px] items-center justify-between rounded-2xl px-4 text-sm font-semibold"
            style={{ backgroundColor: 'var(--rawi-surface-2)' }}
          >
            <span>تمرير تلقائي مع الصوت</span>
            <span
              style={{
                color: settings.autoScrollReader
                  ? 'var(--rawi-primary)'
                  : 'var(--rawi-text-soft)',
              }}
            >
              {settings.autoScrollReader ? 'مفعّل' : 'متوقف'}
            </span>
          </button>
        </div>
      </BottomSheet>

      {/* Add Bookmark Sheet */}
      <BottomSheet
        open={Boolean(bookmarkDraftChunk)}
        onClose={() => setBookmarkDraftChunk(null)}
        title="حفظ علامة / اقتباس"
      >
        {bookmarkDraftChunk && (
          <div className="flex flex-col gap-4">
            <blockquote
              dir={detectParagraphDir(bookmarkDraftChunk.text, book.dir)}
              className="rounded-2xl p-3.5 text-sm leading-relaxed"
              style={{ backgroundColor: 'var(--rawi-surface-2)' }}
            >
              {bookmarkDraftChunk.text}
            </blockquote>

            <div>
              <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
                اللون
              </p>
              <div className="grid grid-cols-4 gap-2">
                {BOOKMARK_COLORS.map((c) => {
                  const active = bmColor === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setBmColor(c.id)}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold"
                      style={{
                        backgroundColor: active ? 'var(--rawi-accent-tint)' : 'transparent',
                        border: active
                          ? '1.5px solid var(--rawi-primary)'
                          : '1px solid var(--rawi-border)',
                      }}
                    >
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: c.swatch }}
                      />
                      <span>{c.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="rawi-bm-note"
                className="mb-1 block text-xs font-semibold"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                ملاحظة شخصية (اختياري)
              </label>
              <textarea
                id="rawi-bm-note"
                rows={3}
                value={bmNote}
                onChange={(e) => setBmNote(e.target.value)}
                placeholder="اكتب فكرة أو تعليقاً..."
                className="w-full rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
                style={{
                  backgroundColor: 'var(--rawi-surface-2)',
                  color: 'var(--rawi-text)',
                }}
              />
            </div>

            <button
              type="button"
              onClick={handleSaveBookmark}
              className="min-h-[46px] w-full rounded-2xl text-sm font-semibold"
              style={{
                backgroundColor: 'var(--rawi-primary)',
                color: 'var(--rawi-on-primary)',
              }}
            >
              حفظ العلامة
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
