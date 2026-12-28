import React, { useMemo, useState } from 'react';
import {
  Bookmark as BookmarkIcon,
  BookOpen,
  Copy,
  Download,
  Headphones,
  Pencil,
  Search,
  Trash2,
} from 'lucide-react';
import type { Book, Bookmark, BookmarkColor, Chapter } from '../types/rawi';
import { detectParagraphDir } from '../lib/text/direction';
import {
  buildBookmarksMarkdown,
  buildBookmarksPlainText,
  triggerTextDownload,
} from '../lib/export/bookmarksExport';
import { BottomSheet } from '../components/BottomSheet';

interface BookmarksScreenProps {
  bookmarks: Bookmark[];
  books: Book[];
  chaptersByBookId: Map<string, Chapter[]>;
  onJumpToReader: (bm: Bookmark) => void;
  onJumpToListening: (bm: Bookmark) => void;
  onOpenReaderDefault: () => void;
  onUpdateNote: (id: string, note: string) => Promise<void>;
  onDeleteBookmark: (id: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

const COLOR_SWATCH: Record<BookmarkColor, string> = {
  teal: '#7BC9C9',
  amber: '#D97706',
  rose: '#BE123C',
  slate: '#64748B',
};

export const BookmarksScreen: React.FC<BookmarksScreenProps> = ({
  bookmarks,
  books,
  chaptersByBookId,
  onJumpToReader,
  onJumpToListening,
  onOpenReaderDefault,
  onUpdateNote,
  onDeleteBookmark,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [colorFilter, setColorFilter] = useState<'all' | BookmarkColor>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);

  const booksById = useMemo(() => {
    const map = new Map<string, Book>();
    books.forEach((b) => map.set(b.id, b));
    return map;
  }, [books]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...bookmarks]
      .sort((a, b) => b.createdAt - a.createdAt)
      .filter((bm) => {
        if (colorFilter !== 'all' && bm.color !== colorFilter) return false;
        if (!q) return true;
        const bookTitle = booksById.get(bm.bookId)?.title || '';
        return (
          bm.excerpt.toLowerCase().includes(q) ||
          bm.note.toLowerCase().includes(q) ||
          bookTitle.toLowerCase().includes(q)
        );
      });
  }, [bookmarks, colorFilter, query, booksById]);

  const handleSaveNote = async (id: string) => {
    await onUpdateNote(id, draftNote);
    setEditingId(null);
    setDraftNote('');
    onNotify('تم حفظ الملاحظة.');
  };

  const handleCopy = async (bm: Bookmark) => {
    try {
      const content = bm.note.trim() ? `${bm.excerpt}\n— ${bm.note}` : bm.excerpt;
      await navigator.clipboard.writeText(content);
      onNotify('تم نسخ الاقتباس.');
    } catch {
      onNotify('تعذّر النسخ.');
    }
  };

  const handleExport = (format: 'md' | 'txt') => {
    const target = filtered.length > 0 ? filtered : bookmarks;
    if (format === 'md') {
      const md = buildBookmarksMarkdown(target, booksById, chaptersByBookId);
      triggerTextDownload('rawi-bookmarks.md', md, 'text/markdown;charset=utf-8');
    } else {
      const txt = buildBookmarksPlainText(target, booksById, chaptersByBookId);
      triggerTextDownload('rawi-bookmarks.txt', txt, 'text/plain;charset=utf-8');
    }
    setExportSheetOpen(false);
    onNotify('تم تصدير العلامات.');
  };

  // Calm Empty State: hide giant export button, search bar, and color chips
  if (bookmarks.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center">
        <div
          className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"
          style={{
            backgroundColor: 'var(--rawi-accent-tint)',
            color: 'var(--rawi-primary)',
          }}
          aria-hidden="true"
        >
          <BookmarkIcon size={24} />
        </div>
        <h1 className="text-base font-bold">لا توجد علامات محفوظة بعد</h1>
        <p
          className="mt-1.5 max-w-xs text-sm leading-relaxed"
          style={{ color: 'var(--rawi-text-muted)' }}
        >
          انقر على أي جملة أثناء القراءة لحفظها كاقتباس مع ملاحظتك.
        </p>
        <button
          type="button"
          onClick={onOpenReaderDefault}
          className="mt-5 min-h-[44px] rounded-2xl px-6 text-sm font-semibold"
          style={{
            backgroundColor: 'var(--rawi-accent-tint)',
            color: 'var(--rawi-primary)',
          }}
        >
          افتح القارئ
        </button>
      </div>
    );
  }

  return (
    <div className="rawi-scroll min-h-0 flex-1 overflow-y-auto overflow-x-clip">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 pt-5 pb-10">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold">العلامات</h1>
            <p className="text-xs tabular-nums" style={{ color: 'var(--rawi-text-muted)' }}>
              {bookmarks.length} محفوظة محلياً
            </p>
          </div>

          <button
            type="button"
            onClick={() => setExportSheetOpen(true)}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-2xl px-4 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--rawi-accent-tint)',
              color: 'var(--rawi-primary)',
            }}
          >
            <Download size={15} />
            <span>تصدير</span>
          </button>
        </div>

        {/* Slim Search + Color Filter Dots */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2"
              style={{ color: 'var(--rawi-text-soft)' }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث في الاقتباسات..."
              aria-label="ابحث في العلامات"
              className="h-10 w-full rounded-2xl pr-9 pl-3 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
              style={{
                backgroundColor: 'var(--rawi-surface)',
                color: 'var(--rawi-text)',
              }}
            />
          </div>

          <div
            className="flex items-center gap-1 rounded-full p-1"
            style={{ backgroundColor: 'var(--rawi-surface-2)' }}
            role="group"
            aria-label="تصفية حسب اللون"
          >
            <button
              type="button"
              onClick={() => setColorFilter('all')}
              className="h-7 rounded-full px-2.5 text-[11px] font-semibold"
              style={{
                backgroundColor:
                  colorFilter === 'all' ? 'var(--rawi-surface)' : 'transparent',
                color:
                  colorFilter === 'all'
                    ? 'var(--rawi-text)'
                    : 'var(--rawi-text-muted)',
              }}
            >
              الكل
            </button>
            {(['teal', 'amber', 'rose', 'slate'] as const).map((color) => {
              const active = colorFilter === color;
              return (
                <button
                  key={color}
                  type="button"
                  onClick={() => setColorFilter(active ? 'all' : color)}
                  aria-label={`تصفية بلون ${color}`}
                  className="flex h-7 w-7 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: active ? 'var(--rawi-surface)' : 'transparent',
                  }}
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: COLOR_SWATCH[color] }}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Airy Hairline-Separated Quote List */}
        {filtered.length === 0 ? (
          <p className="py-12 text-center text-sm" style={{ color: 'var(--rawi-text-muted)' }}>
            لا توجد نتائج مطابقة.
          </p>
        ) : (
          <div
            className="divide-y rounded-3xl px-4"
            style={{ backgroundColor: 'var(--rawi-surface)' }}
          >
            {filtered.map((bm) => {
              const book = booksById.get(bm.bookId);
              const chList = chaptersByBookId.get(bm.bookId) || [];
              const chapterLabel =
                chList[bm.chapterIndex]?.title || `الفصل ${bm.chapterIndex + 1}`;
              const dir = detectParagraphDir(bm.excerpt, book?.dir || 'rtl');
              const isEditing = editingId === bm.id;
              const isConfirmDel = confirmDeleteId === bm.id;

              return (
                <article
                  key={bm.id}
                  className="flex flex-col gap-2.5 py-4"
                  style={{ borderColor: 'var(--rawi-border)' }}
                >
                  <div
                    className="flex items-center gap-2 text-xs"
                    style={{ color: 'var(--rawi-text-muted)' }}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: COLOR_SWATCH[bm.color] }}
                      aria-hidden="true"
                    />
                    <span
                      className="truncate font-semibold"
                      style={{ color: 'var(--rawi-text)' }}
                    >
                      {book?.title || 'كتاب محذوف'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{chapterLabel}</span>
                  </div>

                  <blockquote
                    dir={dir}
                    className={`leading-relaxed ${
                      dir === 'rtl' ? 'font-reader-naskh text-[1.08rem]' : 'text-sm'
                    }`}
                  >
                    {bm.excerpt}
                  </blockquote>

                  {isEditing ? (
                    <div className="flex flex-col gap-2">
                      <textarea
                        rows={2}
                        value={draftNote}
                        onChange={(e) => setDraftNote(e.target.value)}
                        aria-label="تعديل ملاحظة الاقتباس"
                        className="w-full rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
                        style={{
                          backgroundColor: 'var(--rawi-surface-2)',
                          color: 'var(--rawi-text)',
                        }}
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[34px] rounded-xl px-3 text-xs font-semibold"
                          style={{ backgroundColor: 'var(--rawi-surface-2)' }}
                        >
                          إلغاء
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveNote(bm.id)}
                          className="min-h-[34px] rounded-xl px-3.5 text-xs font-semibold"
                          style={{
                            backgroundColor: 'var(--rawi-primary)',
                            color: 'var(--rawi-on-primary)',
                          }}
                        >
                          حفظ
                        </button>
                      </div>
                    </div>
                  ) : bm.note.trim() ? (
                    <p
                      className="text-xs leading-relaxed"
                      style={{ color: 'var(--rawi-text-muted)' }}
                    >
                      {bm.note}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {isConfirmDel ? (
                      <div className="flex w-full items-center justify-between gap-2">
                        <span
                          className="text-xs font-semibold"
                          style={{ color: 'var(--rawi-danger)' }}
                        >
                          حذف هذه العلامة؟
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[32px] rounded-xl px-3 text-xs font-semibold"
                            style={{ backgroundColor: 'var(--rawi-surface-2)' }}
                          >
                            إلغاء
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              void onDeleteBookmark(bm.id);
                              onNotify('تم حذف العلامة.');
                            }}
                            className="min-h-[32px] rounded-xl px-3 text-xs font-semibold text-white"
                            style={{ backgroundColor: '#b91c1c' }}
                          >
                            حذف
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={!book}
                            onClick={() => onJumpToReader(bm)}
                            className="flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold hover:bg-[var(--rawi-surface-2)] disabled:opacity-40"
                            style={{ color: 'var(--rawi-text-muted)' }}
                          >
                            <BookOpen size={13} />
                            <span>القارئ</span>
                          </button>
                          <button
                            type="button"
                            disabled={!book}
                            onClick={() => onJumpToListening(bm)}
                            className="flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold hover:bg-[var(--rawi-surface-2)] disabled:opacity-40"
                            style={{ color: 'var(--rawi-text-muted)' }}
                          >
                            <Headphones size={13} />
                            <span>استماع</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(bm.id);
                              setDraftNote(bm.note);
                            }}
                            aria-label="تعديل الملاحظة"
                            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)]"
                            style={{ color: 'var(--rawi-text-muted)' }}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(bm)}
                            aria-label="نسخ الاقتباس"
                            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)]"
                            style={{ color: 'var(--rawi-text-muted)' }}
                          >
                            <Copy size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(bm.id)}
                            aria-label="حذف العلامة"
                            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--rawi-danger-bg)]"
                            style={{ color: 'var(--rawi-danger)' }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <BottomSheet
        open={exportSheetOpen}
        onClose={() => setExportSheetOpen(false)}
        title="تصدير العلامات"
      >
        <div className="flex flex-col divide-y" style={{ borderColor: 'var(--rawi-border)' }}>
          <button
            type="button"
            onClick={() => handleExport('md')}
            className="flex min-h-[56px] w-full items-center justify-between px-2 text-right hover:bg-[var(--rawi-surface-2)] rounded-xl"
          >
            <div>
              <p className="text-sm font-bold">ملف Markdown</p>
              <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                منسّق بالعناوين والاقتباسات
              </p>
            </div>
            <span className="font-mono-ltr text-xs font-semibold">.md</span>
          </button>

          <button
            type="button"
            onClick={() => handleExport('txt')}
            className="flex min-h-[56px] w-full items-center justify-between px-2 text-right hover:bg-[var(--rawi-surface-2)] rounded-xl"
            style={{ borderColor: 'var(--rawi-border)' }}
          >
            <div>
              <p className="text-sm font-bold">ملف نصي بسيط</p>
              <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                متوافق مع كل المحرّرات
              </p>
            </div>
            <span className="font-mono-ltr text-xs font-semibold">.txt</span>
          </button>
        </div>
      </BottomSheet>
    </div>
  );
};
