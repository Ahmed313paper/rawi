import type { Book, Chapter } from '../../types/rawi';
import {
  countWords,
  createId,
  detectTextLanguage,
  pickCoverTint,
} from '../text/direction';

export interface ImportedBookBundle {
  book: Book;
  chapters: Chapter[];
}

const CHAPTER_HEADING_RE =
  /^(?:#{1,3}\s+.+|(?:الفصل|الباب|القسم|الجزء|المبحث|المقدمة|الخاتمة)\s+.*|Chapter\s+\d+.*|Part\s+\d+.*)$/i;
const DIVIDER_RE = /^(?:\*{3,}|-{3,}|={3,}|_{3,})$/;

/**
 * Decodes ArrayBuffer as UTF-8, falling back to Windows-1256 (Arabic) when
 * replacement characters or invalid UTF-8 sequences suggest legacy Arabic encoding.
 */
export function decodeTextBufferWithArabicFallback(buffer: ArrayBuffer): {
  text: string;
  encoding: 'utf-8' | 'windows-1256';
} {
  const bytes = new Uint8Array(buffer);
  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
  const utf8Text = utf8Decoder.decode(bytes);

  const replacementCount = (utf8Text.match(/\uFFFD/g) || []).length;
  const suspiciousRatio = utf8Text.length > 0 ? replacementCount / utf8Text.length : 0;

  if (replacementCount >= 2 || suspiciousRatio > 0.005) {
    try {
      const winDecoder = new TextDecoder('windows-1256');
      const winText = winDecoder.decode(bytes);
      const arabicMatches = (winText.match(/[\u0600-\u06FF]/g) || []).length;
      if (arabicMatches > 0) {
        return { text: winText, encoding: 'windows-1256' };
      }
    } catch {
      // Browser does not support windows-1256 label — keep utf-8
    }
  }

  return { text: utf8Text, encoding: 'utf-8' };
}

export function splitRawTextIntoChapters(
  rawText: string,
  defaultTitle = 'النص الكامل',
): Array<{ title: string; paragraphs: string[] }> {
  const cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = cleaned.split('\n');
  const chapters: Array<{ title: string; paragraphs: string[] }> = [];
  let currentTitle = defaultTitle;
  let currentLines: string[] = [];

  const flushChapter = () => {
    const joined = currentLines.join('\n').trim();
    if (!joined) {
      currentLines = [];
      return;
    }
    const paragraphs = joined
      .split(/\n{2,}/)
      .map((block) => block.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').trim())
      .filter(Boolean);

    if (paragraphs.length > 0) {
      chapters.push({
        title: currentTitle,
        paragraphs,
      });
    }
    currentLines = [];
  };

  let chapterCounter = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (DIVIDER_RE.test(line)) {
      flushChapter();
      chapterCounter += 1;
      currentTitle = `القسم ${chapterCounter + 1}`;
      continue;
    }

    if (line.length <= 120 && CHAPTER_HEADING_RE.test(line)) {
      const hasExisting = currentLines.some((l) => l.trim().length > 0);
      if (hasExisting) {
        flushChapter();
      }
      currentTitle = line.replace(/^#{1,3}\s+/, '').trim();
      chapterCounter += 1;
      continue;
    }

    currentLines.push(rawLine);
  }

  flushChapter();

  if (chapters.length === 0) {
    const paragraphs = cleaned
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraphs.length > 0) {
      chapters.push({ title: defaultTitle, paragraphs });
    }
  }

  return chapters;
}

export function buildBookFromChapters(params: {
  title: string;
  author?: string;
  kind: Book['kind'];
  rawChapters: Array<{ title: string; paragraphs: string[] }>;
}): ImportedBookBundle {
  const safeTitle = params.title.trim() || 'كتاب بدون عنوان';
  const safeAuthor = params.author?.trim() || 'غير محدد';
  const now = Date.now();
  const bookId = createId('book');

  const allText = params.rawChapters
    .flatMap((c) => c.paragraphs)
    .join('\n');
  const { language, dir } = detectTextLanguage(allText);

  const chapters: Chapter[] = params.rawChapters.map((c, index) => ({
    id: `${bookId}_ch_${index}`,
    bookId,
    index,
    title: c.title.trim() || `الفصل ${index + 1}`,
    paragraphs: c.paragraphs,
  }));

  const book: Book = {
    id: bookId,
    title: safeTitle,
    author: safeAuthor,
    kind: params.kind,
    language,
    dir,
    coverTint: pickCoverTint(safeTitle),
    chapterCount: chapters.length,
    wordCount: countWords(allText),
    totalChars: allText.length,
    createdAt: now,
    lastOpenedAt: now,
  };

  return { book, chapters };
}

export function importPastedText(params: {
  title: string;
  author?: string;
  text: string;
}): ImportedBookBundle {
  const trimmed = params.text.trim();
  if (!trimmed) {
    throw new Error('الرجاء لصق نص غير فارغ قبل الحفظ.');
  }
  const chapters = splitRawTextIntoChapters(trimmed, params.title.trim() || 'القسم الأول');
  if (chapters.length === 0) {
    throw new Error('لم يتم العثور على فقرات مقروءة في النص.');
  }
  return buildBookFromChapters({
    title: params.title,
    author: params.author,
    kind: 'text',
    rawChapters: chapters,
  });
}

export async function importTxtFile(file: File): Promise<ImportedBookBundle> {
  const buffer = await file.arrayBuffer();
  const { text } = decodeTextBufferWithArabicFallback(buffer);
  const cleaned = text.trim();
  if (!cleaned) {
    throw new Error('الملف فارغ ولا يحتوي نصاً.');
  }
  const baseTitle = file.name.replace(/\.(txt|md|markdown)$/i, '').trim() || 'كتاب نصي';
  const rawChapters = splitRawTextIntoChapters(cleaned, 'الفصل الأول');
  if (rawChapters.length === 0) {
    throw new Error('تعذر استخراج فقرات مقروءة من هذا الملف.');
  }
  return buildBookFromChapters({
    title: baseTitle,
    author: 'ملف محلي',
    kind: 'text',
    rawChapters,
  });
}
