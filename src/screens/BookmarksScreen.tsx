import React, { useMemo, useState } from 'react';
import {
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
  onUpdateNote,
  onDeleteBookmark,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [colorFilter, setColorFilter] = useState<'all' | BookmarkColor>('all');
  const [bookFilter, setBookFilter] = useState<string>('all');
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
        if (bookFilter !== 'all' && bm.bookId !== bookFilter) return false;
        if (!q) return true;
        const bookTitle = booksById.get(bm.bookId)?.title || '';
        return (
          bm.excerpt.toLowerCase().includes(q) ||
          bm.note.toLowerCase().includes(q) ||
          bookTitle.toLowerCase().includes(q)
        );
      });
  }, [bookmarks, colorFilter, bookFilter, query, booksById]);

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
    onNotify('تم تصدير العلامات بنجاح.');
  };

  return (
    <div className="rawi-scroll min-h-0 flex-1 overflow-y-auto overflow-x-clip">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pt-5 pb-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold">العلامات والاقتباسات</h1>
            <p className="text-xs tabular-nums" style={{ color: 'var(--rawi-text-muted)' }}>
              {bookmarks.length} محفوظة على هذا الجهاز
            </p>
          </div>

          <button
            type="button"
            disabled={bookmarks.length === 0}
            onClick={() => setExportSheetOpen(true)}
            className="flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold disabled:opacity-45"
            style={{
              backgroundColor: 'var(--rawi-primary)',
              color: 'var(--rawi-on-primary)',
            }}
          >
            <Download size={17} />
            <span>تصدير الكل</span>
          </button>
        </div>

        {/* Search & Filters */}
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search
              size={18}
              className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2"
              style={{ color: 'var(--rawi-text-soft)' }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث داخل الاقتباسات أو الملاحظات..."
              aria-label="ابحث في العلامات"
              className="h-11 w-full rounded-2xl pr-10 pl-4 text-sm outline-none focus:ring-2 focus:ring-[var(--rawi-brand)]"
              style={{
                backgroundColor: 'var(--rawi-surface)',
                border: '1px solid var(--rawi-border)',
                color: 'var(--rawi-text)',
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex items-center gap-1 rounded-xl p-1"
              style={{ backgroundColor: 'var(--rawi-surface-2)' }}
            >
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'teal', label: 'فيروزي' },
                  { id: 'amber', label: 'كهرماني' },
                  { id: 'rose', label: 'وردي' },
                  { id: 'slate', label: 'رمادي' },
                ] as const
              ).map((opt) => {
                const active = colorFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setColorFilter(opt.id)}
                    className="flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold"
                    style={{
                      backgroundColor: active ? 'var(--rawi-surface)' : 'transparent',
                      color: active ? 'var(--rawi-text)' : 'var(--rawi-text-muted)',
                    }}
                  >
                    {opt.id !== 'all' && (
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: COLOR_SWATCH[opt.id] }}
                      />
                    )}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {books.length > 1 && (
              <select
                value={bookFilter}
                onChange={(e) => setBookFilter(e.target.value)}
                aria-label="تصفية حسب الكتاب"
                className="h-9 rounded-xl px-3 text-xs font-semibold outline-none"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                  color: 'var(--rawi-text)',
                }}
              >
                <option value="all">جميع الكتب</option>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Quotes List */}
        {filtered.length === 0 ? (
          <div className="py-14 text-center">
            <p className="text-base font-semibold">
              {bookmarks.length === 0
                ? 'لا توجد علامات محفوظة بعد'
                : 'لا توجد نتائج مطابقة'}
            </p>
            <p className="mt-1 text-sm" style={{ color: 'var(--rawi-text-muted)' }}>
              {bookmarks.length === 0
                ? 'انقر على أي جملة داخل القارئ لحفظها كاقتباس مع ملاحظتك.'
                : 'جرّب تغيير البحث أو اللون المحدّد.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filtered.map((bm) => {
              const book = booksById.get(bm.bookId);
              const chList = chaptersByBookId.get(bm.bookId) || [];
              const chapterTitle =
                chList[bm.chapterIndex]?.title || `الفصل ${bm.chapterIndex + 1}`;
              const dir = detectParagraphDir(bm.excerpt, book?.dir || 'rtl');
              const isEditing = editingId === bm.id;
              const isConfirmDel = confirmDeleteId === bm.id;

              return (
                <article
                  key={bm.id}
                  className="flex flex-col gap-3 rounded-2xl p-4"
                  style={{
                    backgroundColor: 'var(--rawi-surface)',
                    border: '1px solid var(--rawi-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: COLOR_SWATCH[bm.color] }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-semibold" style={{ color: 'var(--rawi-text)' }}>
                        {book?.title || 'كتاب محذوف'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{chapterTitle}</span>
                    </div>
                  </div>

                  <blockquote
                    dir={dir}
                    className={`rounded-xl p-3 text-sm leading-relaxed ${
                      dir === 'rtl' ? 'font-reader-naskh text-base' : ''
                    }`}
                    style={{ backgroundColor: 'var(--rawi-surface-2)' }}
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
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
                      {bm.note}
                    </p>
                  ) : null}

                  <div
                    className="flex flex-wrap items-center justify-between gap-2 pt-2"
                    style={{ borderTop: '1px solid var(--rawi-border)' }}
                  >
                    {isConfirmDel ? (
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-xs font-semibold" style={{ color: 'var(--rawi-danger)' }}>
                          حذف هذه العلامة؟
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[34px] rounded-xl px-3 text-xs font-semibold"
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
                            className="min-h-[34px] rounded-xl px-3 text-xs font-semibold text-white"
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
                            className="flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold hover:bg-[var(--rawi-surface-2)] disabled:opacity-40"
                          >
                            <BookOpen size={14} />
                            <span>القارئ</span>
                          </button>
                          <button
                            type="button"
                            disabled={!book}
                            onClick={() => onJumpToListening(bm)}
                            className="flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold hover:bg-[var(--rawi-surface-2)] disabled:opacity-40"
                          >
                            <Headphones size={14} />
                            <span>استماع</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(bm.id);
                              setDraftNote(bm.note);
                            }}
                            aria-label="تعديل الملاحظة"
                            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)]"
                            style={{ color: 'var(--rawi-text-muted)' }}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(bm)}
                            aria-label="نسخ الاقتباس"
                            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--rawi-surface-2)]"
                            style={{ color: 'var(--rawi-text-muted)' }}
                          >
                            <Copy size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(bm.id)}
                            aria-label="حذف العلامة"
                            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--rawi-danger-bg)]"
                            style={{ color: 'var(--rawi-danger)' }}
                          >
                            <Trash2 size={15} />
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
        title="تصدير العلامات والاقتباسات"
      >
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => handleExport('md')}
            className="flex min-h-[56px] w-full items-center justify-between rounded-2xl px-4 text-right hover:bg-[var(--rawi-surface-2)]"
            style={{ border: '1px solid var(--rawi-border)' }}
          >
            <div>
              <p className="text-sm font-bold">ملف Markdown</p>
              <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                منسّق بالعناوين والاقتباسات والملاحظات
              </p>
            </div>
            <span className="font-mono-ltr text-xs font-semibold">.md</span>
          </button>

          <button
            type="button"
            onClick={() => handleExport('txt')}
            className="flex min-h-[56px] w-full items-center justify-between rounded-2xl px-4 text-right hover:bg-[var(--rawi-surface-2)]"
            style={{ border: '1px solid var(--rawi-border)' }}
          >
            <div>
              <p className="text-sm font-bold">ملف نصي بسيط</p>
              <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                متوافق مع كل المحرّرات وتطبيقات الملاحظات
              </p>
            </div>
            <span className="font-mono-ltr text-xs font-semibold">.txt</span>
          </button>
        </div>
      </BottomSheet>
    </div>
  );
};
