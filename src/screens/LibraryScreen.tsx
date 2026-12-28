import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ClipboardPaste,
  FileAudio,
  FileText,
  Headphones,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Book, Chapter, ReadingProgress } from '../types/rawi';
import { formatBytes, formatChapterCount, formatTimeSec } from '../lib/text/direction';
import { importTxtFile, importPastedText, buildBookFromChapters } from '../lib/importers/txtImporter';
import { importEpubFile } from '../lib/importers/epubImporter';
import { importPdfFile } from '../lib/importers/pdfImporter';
import { parseSubtitleFile } from '../lib/importers/subtitleParser';
import {
  deleteBookCascade,
  saveImportedBook,
  updateBookMetadata,
} from '../lib/db/database';
import { BottomSheet } from '../components/BottomSheet';

interface LibraryScreenProps {
  books: Book[];
  progressMap: Map<string, ReadingProgress>;
  chaptersByBookId: Map<string, Chapter[]>;
  onOpenReader: (book: Book) => void;
  onOpenListening: (book: Book) => void;
  onLibraryChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
  addSheetOpen: boolean;
  onSetAddSheetOpen: (open: boolean) => void;
}

type FilterMode = 'all' | 'books' | 'audio' | 'completed';

const AUDIO_WARN_BYTES = 150 * 1024 * 1024; // 150 MB

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  books,
  progressMap,
  chaptersByBookId,
  onOpenReader,
  onOpenListening,
  onLibraryChanged,
  onNotify,
  addSheetOpen,
  onSetAddSheetOpen,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [menuBookId, setMenuBookId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAuthor, setEditAuthor] = useState('');

  // Import sheets
  const [pasteSheetOpen, setPasteSheetOpen] = useState(false);
  const [audioSheetOpen, setAudioSheetOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Paste state
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteAuthor, setPasteAuthor] = useState('');
  const [pasteContent, setPasteContent] = useState('');

  // Audio import state
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [subtitleFile, setSubtitleFile] = useState<File | null>(null);
  const [audioTitle, setAudioTitle] = useState('');
  const [audioAuthor, setAudioAuthor] = useState('');
  const [audioWarning, setAudioWarning] = useState<string | null>(null);

  const bookInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const subtitleInputRef = useRef<HTMLInputElement>(null);

  const sortedBooks = useMemo(() => {
    return [...books].sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0));
  }, [books]);

  const lastOpenedBook = sortedBooks[0] || null;
  const lastProgress = lastOpenedBook ? progressMap.get(lastOpenedBook.id) : undefined;
  const lastChapterTitle = useMemo(() => {
    if (!lastOpenedBook) return '';
    const chList = chaptersByBookId.get(lastOpenedBook.id) || [];
    const idx = lastProgress?.chapterIndex ?? 0;
    return chList[idx]?.title || (lastOpenedBook.kind === 'audio' ? 'كتاب صوتي محلي' : 'الفصل الأول');
  }, [lastOpenedBook, lastProgress, chaptersByBookId]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortedBooks.filter((b) => {
      const pct = progressMap.get(b.id)?.percentComplete ?? 0;
      if (filter === 'books' && b.kind === 'audio') return false;
      if (filter === 'audio' && b.kind !== 'audio') return false;
      if (filter === 'completed' && pct < 98) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
      );
    });
  }, [sortedBooks, query, filter, progressMap]);

  const kindLabel = (kind: Book['kind']): string => {
    if (kind === 'epub') return 'EPUB';
    if (kind === 'pdf') return 'PDF';
    if (kind === 'audio') return 'صوتي';
    return 'نصي';
  };

  const handleBookFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    setImportError(null);

    try {
      const lower = file.name.toLowerCase();
      let bundle;
      if (lower.endsWith('.epub')) {
        bundle = await importEpubFile(file);
      } else if (lower.endsWith('.pdf')) {
        bundle = await importPdfFile(file);
      } else if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown')) {
        bundle = await importTxtFile(file);
      } else {
        throw new Error('صيغة الملف غير مدعومة. اختر TXT أو MD أو EPUB أو PDF.');
      }

      await saveImportedBook(bundle.book, bundle.chapters);
      await onLibraryChanged();
      onSetAddSheetOpen(false);
      onNotify(`تمت إضافة «${bundle.book.title}» إلى المكتبة.`);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'تعذّر استيراد هذا الملف.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleSavePastedText = async () => {
    setImportError(null);
    if (!pasteContent.trim()) {
      setImportError('الرجاء لصق نص غير فارغ قبل الحفظ.');
      return;
    }
    setImporting(true);
    try {
      const bundle = importPastedText({
        title: pasteTitle.trim() || 'نص مضاف',
        author: pasteAuthor.trim() || 'نص ملصوق',
        text: pasteContent,
      });
      await saveImportedBook(bundle.book, bundle.chapters);
      await onLibraryChanged();
      setPasteTitle('');
      setPasteAuthor('');
      setPasteContent('');
      setPasteSheetOpen(false);
      onSetAddSheetOpen(false);
      onNotify(`تم حفظ «${bundle.book.title}».`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'تعذّر حفظ النص.');
    } finally {
      setImporting(false);
    }
  };

  const handleAudioFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAudioFile(file);
    setImportError(null);
    if (!audioTitle.trim()) {
      setAudioTitle(file.name.replace(/\.(mp3|m4a|wav|ogg|aac|webm)$/i, ''));
    }
    if (file.size > AUDIO_WARN_BYTES) {
      setAudioWarning(
        `حجم الملف كبير (${formatBytes(file.size)}). قد تستهلك الملفات فوق 150 MB مساحة كبيرة من ذاكرة المتصفح.`,
      );
    } else {
      setAudioWarning(null);
    }
  };

  const handleSubtitlePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSubtitleFile(file);
  };

  const handleSaveAudioBook = async () => {
    if (!audioFile) {
      setImportError('اختر ملفاً صوتياً أولاً (MP3 / M4A / WAV / OGG).');
      return;
    }
    setImporting(true);
    setImportError(null);
    try {
      let cues = undefined;
      if (subtitleFile) {
        const subText = await subtitleFile.text();
        cues = parseSubtitleFile(subtitleFile.name, subText);
      }

      const paragraphs = cues && cues.length > 0 ? cues.map((c) => c.text) : ['استمع إلى الكتاب الصوتي المحلي مباشرةً من شاشة الاستماع.'];
      const bundle = buildBookFromChapters({
        title: audioTitle.trim() || audioFile.name,
        author: audioAuthor.trim() || 'ملف صوتي محلي',
        kind: 'audio',
        rawChapters: [
          {
            title: audioTitle.trim() || 'التسجيل الكامل',
            paragraphs,
          },
        ],
      });

      bundle.book.audioMime = audioFile.type || 'audio/mpeg';
      bundle.book.audioFileName = audioFile.name;
      bundle.book.hasTranscript = Boolean(cues && cues.length > 0);
      if (cues && cues.length > 0) {
        bundle.chapters[0].cues = cues;
      }

      await saveImportedBook(bundle.book, bundle.chapters, {
        bookId: bundle.book.id,
        blob: audioFile,
        mimeType: bundle.book.audioMime,
        fileName: audioFile.name,
      });

      await onLibraryChanged();
      setAudioFile(null);
      setSubtitleFile(null);
      setAudioTitle('');
      setAudioAuthor('');
      setAudioWarning(null);
      setAudioSheetOpen(false);
      onSetAddSheetOpen(false);
      onNotify(`تمت إضافة الكتاب الصوتي «${bundle.book.title}».`);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'تعذّر حفظ الملف الصوتي.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleOpenEdit = (book: Book) => {
    setMenuBookId(null);
    setEditingBook(book);
    setEditTitle(book.title);
    setEditAuthor(book.author);
  };

  const handleSaveEdit = async () => {
    if (!editingBook || !editTitle.trim()) return;
    await updateBookMetadata(editingBook.id, {
      title: editTitle,
      author: editAuthor,
    });
    setEditingBook(null);
    await onLibraryChanged();
    onNotify('تم تحديث بيانات الكتاب.');
  };

  const handleConfirmDelete = async (bookId: string) => {
    await deleteBookCascade(bookId);
    setConfirmDeleteId(null);
    setMenuBookId(null);
    await onLibraryChanged();
    onNotify('تم حذف الكتاب من الجهاز.');
  };

  return (
    <div className="rawi-scroll min-h-0 flex-1 overflow-y-auto overflow-x-clip">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-5 pb-8">
        {/* Hidden file inputs */}
        <input
          ref={bookInputRef}
          type="file"
          accept=".txt,.md,.markdown,.epub,.pdf"
          className="hidden"
          onChange={handleBookFileSelected}
        />
        <input
          ref={audioInputRef}
          type="file"
          accept="audio/*,.mp3,.m4a,.wav,.ogg"
          className="hidden"
          onChange={handleAudioFilePick}
        />
        <input
          ref={subtitleInputRef}
          type="file"
          accept=".srt,.vtt,.lrc"
          className="hidden"
          onChange={handleSubtitlePick}
        />

        {/* Calm Continue Reading Card */}
        {lastOpenedBook && (
          <section
            aria-label="متابعة القراءة"
            className="rounded-3xl p-5"
            style={{
              backgroundColor: 'var(--rawi-surface)',
              border: '1px solid var(--rawi-border)',
            }}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-4">
                <div
                  className="flex h-16 w-12 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                  style={{ backgroundColor: lastOpenedBook.coverTint }}
                  aria-hidden="true"
                >
                  {lastOpenedBook.kind === 'audio' ? (
                    <Headphones size={22} />
                  ) : (
                    <BookOpen size={22} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className="text-xs font-medium"
                    style={{ color: 'var(--rawi-text-soft)' }}
                  >
                    متابعة القراءة
                  </p>
                  <h1 className="mt-0.5 truncate text-lg font-bold leading-snug">
                    {lastOpenedBook.title}
                  </h1>
                  <p
                    className="mt-0.5 truncate text-sm"
                    style={{ color: 'var(--rawi-text-muted)' }}
                  >
                    {lastOpenedBook.author}
                    <span className="mx-1.5" aria-hidden="true"> · </span>
                    {lastChapterTitle}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                {lastOpenedBook.kind !== 'audio' && (
                  <button
                    type="button"
                    onClick={() => onOpenReader(lastOpenedBook)}
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold transition-colors sm:flex-none"
                    style={{
                      backgroundColor: 'var(--rawi-surface-2)',
                      color: 'var(--rawi-text)',
                    }}
                  >
                    <BookOpen size={17} />
                    <span>اقرأ</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenListening(lastOpenedBook)}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold transition-colors sm:flex-none"
                  style={{
                    backgroundColor: 'var(--rawi-accent-tint)',
                    color: 'var(--rawi-primary)',
                  }}
                >
                  <Headphones size={17} />
                  <span>استمع</span>
                </button>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-3">
              <div
                className="h-1.5 flex-1 overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--rawi-surface-2)' }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.max(0, Math.min(100, lastProgress?.percentComplete ?? 0))}%`,
                    backgroundColor: 'var(--rawi-primary)',
                  }}
                />
              </div>
              <span
                className="text-xs font-medium tabular-nums"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                {lastProgress?.percentComplete ?? 0}%
              </span>
            </div>
          </section>
        )}

        {/* Search + Filter + Add CTA Row */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search
                size={18}
                className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2"
                style={{ color: 'var(--rawi-text-soft)' }}
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ابحث في مكتبتك..."
                aria-label="ابحث في المكتبة"
                className="h-11 w-full rounded-2xl pr-10 pl-4 text-sm outline-none transition-colors focus:ring-2 focus:ring-[var(--rawi-brand)]"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                  color: 'var(--rawi-text)',
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setImportError(null);
                onSetAddSheetOpen(true);
              }}
              className="flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold transition-opacity hover:opacity-92"
              style={{
                backgroundColor: 'var(--rawi-primary)',
                color: 'var(--rawi-on-primary)',
              }}
            >
              <Plus size={18} />
              <span>إضافة كتاب</span>
            </button>
          </div>

          {/* Interactive filter segmented tabs */}
          <div
            className="flex items-center gap-1 self-start rounded-xl p-1"
            style={{ backgroundColor: 'var(--rawi-surface-2)' }}
            role="tablist"
            aria-label="تصفية المكتبة"
          >
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'books', label: 'كتب' },
                { id: 'audio', label: 'صوتيات' },
                { id: 'completed', label: 'مكتمل' },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className="min-h-[34px] whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--rawi-surface)' : 'transparent',
                    color: active ? 'var(--rawi-text)' : 'var(--rawi-text-muted)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Books List / Desktop 2-Column Airy Grid */}
        <section aria-label="قائمة الكتب">
          {filteredBooks.length === 0 ? (
            <div className="py-14 text-center">
              <p className="text-base font-semibold" style={{ color: 'var(--rawi-text)' }}>
                {books.length === 0 ? 'مكتبتك فارغة حالياً' : 'لا توجد نتائج مطابقة'}
              </p>
              <p className="mt-1 text-sm" style={{ color: 'var(--rawi-text-muted)' }}>
                {books.length === 0
                  ? 'أضف ملف نص أو كتاب EPUB أو PDF أو الصق نصاً مباشراً للبدء.'
                  : 'جرّب تعديل كلمة البحث أو اختيار تبويب آخر.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {filteredBooks.map((book) => {
                const prog = progressMap.get(book.id);
                const pct = prog?.percentComplete ?? 0;
                const isMenuOpen = menuBookId === book.id;
                const isConfirmingDel = confirmDeleteId === book.id;

                return (
                  <div
                    key={book.id}
                    className="relative flex min-h-[76px] flex-col justify-center rounded-2xl transition-colors"
                    style={{
                      backgroundColor: 'var(--rawi-surface)',
                      borderBottom: '1px solid var(--rawi-border)',
                    }}
                  >
                    <div className="flex items-center gap-3.5 px-3.5 py-3">
                      <button
                        type="button"
                        onClick={() =>
                          book.kind === 'audio'
                            ? onOpenListening(book)
                            : onOpenReader(book)
                        }
                        className="flex min-w-0 flex-1 items-center gap-3.5 text-right focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rawi-primary)] rounded-xl"
                      >
                        <div
                          className="flex h-12 w-9 shrink-0 items-center justify-center rounded-lg text-white"
                          style={{ backgroundColor: book.coverTint }}
                          aria-hidden="true"
                        >
                          {book.kind === 'audio' ? (
                            <FileAudio size={18} />
                          ) : (
                            <FileText size={18} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate text-sm font-bold leading-snug">
                            {book.title}
                          </h2>
                          <p
                            className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs"
                            style={{ color: 'var(--rawi-text-muted)' }}
                          >
                            <span className="truncate max-w-[140px]">{book.author}</span>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr" translate="no">
                              {kindLabel(book.kind)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {book.kind === 'audio' && book.audioDurationSec
                                ? formatTimeSec(book.audioDurationSec)
                                : formatChapterCount(book.chapterCount)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{pct}%</span>
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setMenuBookId(isMenuOpen ? null : book.id)
                        }
                        aria-label={`خيارات الكتاب: ${book.title}`}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--rawi-surface-2)]"
                        style={{ color: 'var(--rawi-text-muted)' }}
                      >
                        <MoreVertical size={18} />
                      </button>
                    </div>

                    {isMenuOpen && (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                        style={{
                          borderTop: '1px solid var(--rawi-border)',
                          backgroundColor: 'var(--rawi-surface-2)',
                          borderBottomLeftRadius: '1rem',
                          borderBottomRightRadius: '1rem',
                        }}
                      >
                        {isConfirmingDel ? (
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="text-xs font-semibold" style={{ color: 'var(--rawi-danger)' }}>
                              حذف الكتاب نهائياً من الجهاز؟
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[34px] rounded-xl px-3 text-xs font-semibold"
                                style={{
                                  backgroundColor: 'var(--rawi-surface)',
                                  color: 'var(--rawi-text)',
                                }}
                              >
                                إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => handleConfirmDelete(book.id)}
                                className="min-h-[34px] rounded-xl px-3 text-xs font-semibold text-white"
                                style={{ backgroundColor: '#b91c1c' }}
                              >
                                تأكيد الحذف
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(book)}
                                className="flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                                style={{
                                  backgroundColor: 'var(--rawi-surface)',
                                  color: 'var(--rawi-text)',
                                }}
                              >
                                <Pencil size={14} />
                                <span>تعديل العنوان</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuBookId(null);
                                  onOpenListening(book);
                                }}
                                className="flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                                style={{
                                  backgroundColor: 'var(--rawi-surface)',
                                  color: 'var(--rawi-text)',
                                }}
                              >
                                <Headphones size={14} />
                                <span>استماع</span>
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(book.id)}
                              className="flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                              style={{
                                backgroundColor: 'var(--rawi-danger-bg)',
                                color: 'var(--rawi-danger)',
                              }}
                            >
                              <Trash2 size={14} />
                              <span>حذف</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Add Book Bottom Sheet */}
      <BottomSheet
        open={addSheetOpen && !pasteSheetOpen && !audioSheetOpen}
        onClose={() => onSetAddSheetOpen(false)}
        title="إضافة إلى مكتبتك"
      >
        <div className="flex flex-col gap-3">
          {importError && (
            <div
              className="rounded-2xl px-4 py-3 text-sm"
              style={{
                backgroundColor: 'var(--rawi-danger-bg)',
                color: 'var(--rawi-danger)',
              }}
            >
              {importError}
            </div>
          )}

          <button
            type="button"
            disabled={importing}
            onClick={() => {
              setImportError(null);
              bookInputRef.current?.click();
            }}
            className="flex min-h-[68px] w-full items-center gap-4 rounded-2xl px-4 py-3 text-right transition-colors hover:bg-[var(--rawi-surface-2)]"
            style={{ border: '1px solid var(--rawi-border)' }}
          >
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--rawi-accent-tint)',
                color: 'var(--rawi-primary)',
              }}
            >
              <Upload size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">
                {importing ? 'جارٍ قراءة الملف محلياً...' : 'استيراد كتاب'}
              </p>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                <span dir="ltr" translate="no" className="font-mono-ltr">
                  TXT · MD · EPUB · PDF
                </span>
                {' — معالجة محلية بالكامل'}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={importing}
            onClick={() => {
              setImportError(null);
              setPasteSheetOpen(true);
            }}
            className="flex min-h-[68px] w-full items-center gap-4 rounded-2xl px-4 py-3 text-right transition-colors hover:bg-[var(--rawi-surface-2)]"
            style={{ border: '1px solid var(--rawi-border)' }}
          >
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--rawi-accent-tint)',
                color: 'var(--rawi-primary)',
              }}
            >
              <ClipboardPaste size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">لصق نص مباشر</p>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                الصق مقالاً أو فصلاً أو مسودة ليُقسّم تلقائياً إلى فقرات
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={importing}
            onClick={() => {
              setImportError(null);
              setAudioSheetOpen(true);
            }}
            className="flex min-h-[68px] w-full items-center gap-4 rounded-2xl px-4 py-3 text-right transition-colors hover:bg-[var(--rawi-surface-2)]"
            style={{ border: '1px solid var(--rawi-border)' }}
          >
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--rawi-accent-tint)',
                color: 'var(--rawi-primary)',
              }}
            >
              <FileAudio size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">كتاب صوتي مع نص متزامن</p>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                <span dir="ltr" translate="no" className="font-mono-ltr">
                  MP3 · M4A · WAV · OGG
                </span>
                {' + ملف اختياري '}
                <span dir="ltr" translate="no" className="font-mono-ltr">
                  SRT / VTT / LRC
                </span>
              </p>
            </div>
          </button>
        </div>
      </BottomSheet>

      {/* Direct Paste Text Sheet */}
      <BottomSheet
        open={pasteSheetOpen}
        onClose={() => {
          setPasteSheetOpen(false);
          setImportError(null);
        }}
        title="لصق نص مباشر"
      >
        <div className="flex flex-col gap-3.5">
          {importError && (
            <div
              className="rounded-2xl px-4 py-2.5 text-sm"
              style={{
                backgroundColor: 'var(--rawi-danger-bg)',
                color: 'var(--rawi-danger)',
              }}
            >
              {importError}
            </div>
          )}

          <div>
            <label htmlFor="rawi-paste-title" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
              عنوان الكتاب أو المقال
            </label>
            <input
              id="rawi-paste-title"
              type="text"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder="مثال: تأملات في القراءة الهادئة"
              className="h-11 w-full rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            />
          </div>

          <div>
            <label htmlFor="rawi-paste-author" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
              الكاتب (اختياري)
            </label>
            <input
              id="rawi-paste-author"
              type="text"
              value={pasteAuthor}
              onChange={(e) => setPasteAuthor(e.target.value)}
              placeholder="اسم الكاتب أو المصدر"
              className="h-11 w-full rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            />
          </div>

          <div>
            <label htmlFor="rawi-paste-body" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
              النص
            </label>
            <textarea
              id="rawi-paste-body"
              rows={7}
              value={pasteContent}
              onChange={(e) => setPasteContent(e.target.value)}
              placeholder="الصق النص هنا (يتم تقسيم الفصول تلقائياً عند العناوين مثل: الفصل الأول أو ***)."
              className="w-full rounded-xl p-3.5 text-sm leading-relaxed outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            />
          </div>

          <button
            type="button"
            disabled={importing}
            onClick={handleSavePastedText}
            className="min-h-[46px] w-full rounded-2xl text-sm font-semibold transition-opacity hover:opacity-92 disabled:opacity-60"
            style={{
              backgroundColor: 'var(--rawi-primary)',
              color: 'var(--rawi-on-primary)',
            }}
          >
            {importing ? 'جارٍ الحفظ...' : 'حفظ في المكتبة'}
          </button>
        </div>
      </BottomSheet>

      {/* Audio Book Import Sheet */}
      <BottomSheet
        open={audioSheetOpen}
        onClose={() => {
          setAudioSheetOpen(false);
          setImportError(null);
        }}
        title="إضافة كتاب صوتي محلي"
      >
        <div className="flex flex-col gap-3.5">
          {importError && (
            <div
              className="rounded-2xl px-4 py-2.5 text-sm"
              style={{
                backgroundColor: 'var(--rawi-danger-bg)',
                color: 'var(--rawi-danger)',
              }}
            >
              {importError}
            </div>
          )}

          {audioWarning && (
            <div
              className="rounded-2xl px-4 py-2.5 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--rawi-warning-bg)',
                color: 'var(--rawi-warning)',
              }}
            >
              {audioWarning}
            </div>
          )}

          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            className="flex min-h-[56px] items-center justify-between rounded-2xl px-4 py-3 text-right"
            style={{
              backgroundColor: 'var(--rawi-surface-2)',
              color: 'var(--rawi-text)',
            }}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                {audioFile ? audioFile.name : 'اختر ملف الصوت'}
              </p>
              <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                {audioFile ? formatBytes(audioFile.size) : 'MP3 / M4A / WAV / OGG'}
              </p>
            </div>
            <FileAudio size={20} style={{ color: 'var(--rawi-primary)' }} />
          </button>

          <button
            type="button"
            onClick={() => subtitleInputRef.current?.click()}
            className="flex min-h-[52px] items-center justify-between rounded-2xl px-4 py-3 text-right"
            style={{
              backgroundColor: 'var(--rawi-surface-2)',
              color: 'var(--rawi-text)',
            }}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                {subtitleFile ? subtitleFile.name : 'ملف نص متزامن (اختياري)'}
              </p>
              <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                <span dir="ltr" translate="no" className="font-mono-ltr">
                  SRT · VTT · LRC
                </span>
              </p>
            </div>
            <FileText size={19} style={{ color: 'var(--rawi-text-muted)' }} />
          </button>

          <div>
            <label htmlFor="rawi-audio-title" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
              عنوان الكتاب الصوتي
            </label>
            <input
              id="rawi-audio-title"
              type="text"
              value={audioTitle}
              onChange={(e) => setAudioTitle(e.target.value)}
              placeholder="اسم الكتاب الصوتي"
              className="h-11 w-full rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            />
          </div>

          <div>
            <label htmlFor="rawi-audio-author" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
              الكاتب أو القارئ (اختياري)
            </label>
            <input
              id="rawi-audio-author"
              type="text"
              value={audioAuthor}
              onChange={(e) => setAudioAuthor(e.target.value)}
              placeholder="اسم الكاتب أو المؤدي"
              className="h-11 w-full rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            />
          </div>

          <button
            type="button"
            disabled={importing}
            onClick={handleSaveAudioBook}
            className="min-h-[46px] w-full rounded-2xl text-sm font-semibold transition-opacity hover:opacity-92 disabled:opacity-60"
            style={{
              backgroundColor: 'var(--rawi-primary)',
              color: 'var(--rawi-on-primary)',
            }}
          >
            {importing ? 'جارٍ الحفظ محلياً...' : 'حفظ الكتاب الصوتي'}
          </button>
        </div>
      </BottomSheet>

      {/* Edit Book Metadata Sheet */}
      <BottomSheet
        open={Boolean(editingBook)}
        onClose={() => setEditingBook(null)}
        title="تعديل بيانات الكتاب"
      >
        <div className="flex flex-col gap-3.5">
          <div>
            <label htmlFor="rawi-edit-title" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
              العنوان
            </label>
            <input
              id="rawi-edit-title"
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="h-11 w-full rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            />
          </div>
          <div>
            <label htmlFor="rawi-edit-author" className="mb-1 block text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
              الكاتب
            </label>
            <input
              id="rawi-edit-author"
              type="text"
              value={editAuthor}
              onChange={(e) => setEditAuthor(e.target.value)}
              className="h-11 w-full rounded-xl px-3.5 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            />
          </div>
          <button
            type="button"
            onClick={handleSaveEdit}
            className="min-h-[46px] w-full rounded-2xl text-sm font-semibold"
            style={{
              backgroundColor: 'var(--rawi-primary)',
              color: 'var(--rawi-on-primary)',
            }}
          >
            حفظ التعديل
          </button>
        </div>
      </BottomSheet>
    </div>
  );
};
