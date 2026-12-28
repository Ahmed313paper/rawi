import type { Book, Bookmark, Chapter } from '../../types/rawi';

export function buildBookmarksMarkdown(
  bookmarks: Bookmark[],
  booksById: Map<string, Book>,
  chaptersByBookId: Map<string, Chapter[]>,
): string {
  const lines: string[] = [
    '# علامات واقتباسات راوي (RAWI)',
    '',
    `تاريخ التصدير: ${new Date().toLocaleDateString('ar-EG')}`,
    '',
  ];

  const sorted = [...bookmarks].sort((a, b) => b.createdAt - a.createdAt);

  for (const bm of sorted) {
    const book = booksById.get(bm.bookId);
    const chList = chaptersByBookId.get(bm.bookId) || [];
    const chapterTitle = chList[bm.chapterIndex]?.title || `الفصل ${bm.chapterIndex + 1}`;
    lines.push(`## ${book?.title || 'كتاب محذوف'} — ${chapterTitle}`);
    lines.push('');
    lines.push(`> ${bm.excerpt}`);
    if (bm.note.trim()) {
      lines.push('');
      lines.push(`**ملاحظة:** ${bm.note.trim()}`);
    }
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

export function buildBookmarksPlainText(
  bookmarks: Bookmark[],
  booksById: Map<string, Book>,
  chaptersByBookId: Map<string, Chapter[]>,
): string {
  const lines: string[] = ['علامات واقتباسات راوي (RAWI)', '================================', ''];
  const sorted = [...bookmarks].sort((a, b) => b.createdAt - a.createdAt);

  for (const bm of sorted) {
    const book = booksById.get(bm.bookId);
    const chList = chaptersByBookId.get(bm.bookId) || [];
    const chapterTitle = chList[bm.chapterIndex]?.title || `الفصل ${bm.chapterIndex + 1}`;
    lines.push(`${book?.title || 'كتاب محذوف'} · ${chapterTitle}`);
    lines.push(`«${bm.excerpt}»`);
    if (bm.note.trim()) {
      lines.push(`ملاحظة: ${bm.note.trim()}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
