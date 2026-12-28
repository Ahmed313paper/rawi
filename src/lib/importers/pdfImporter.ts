import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { buildBookFromChapters, type ImportedBookBundle } from './txtImporter';

export const SCANNED_PDF_MESSAGE =
  'هذا الملف مصوّر ولا يحتوي نصاً قابلاً للاستخراج في الإصدار 1.0';

function configureWorker() {
  if (pdfjsLib.GlobalWorkerOptions.workerSrc !== pdfWorkerUrl) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
}

export async function importPdfFile(file: File): Promise<ImportedBookBundle> {
  try {
    configureWorker();
  } catch {
    throw new Error(
      'تعذر تهيئة قارئ ملفات PDF داخل هذه البيئة. جرّب صيغة TXT أو EPUB.',
    );
  }

  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
    });
    pdfDoc = await loadingTask.promise;
  } catch {
    throw new Error(
      'تعذر فتح ملف PDF في المتصفح الحالي. قد يكون الملف تالفاً أو محمياً أو أن مشغّل القراءة محجوب.',
    );
  }

  const pageTexts: string[] = [];
  let totalChars = 0;

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
    const page = await pdfDoc.getPage(pageNum);
    const content = await page.getTextContent();

    let lastY: number | null = null;
    let line = '';
    const lines: string[] = [];

    for (const item of content.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      const transformY = Array.isArray(item.transform) ? item.transform[5] : null;
      if (lastY !== null && transformY !== null && Math.abs(transformY - lastY) > 6) {
        if (line.trim()) lines.push(line.trim());
        line = '';
      }
      line += str + (item.hasEOL ? '\n' : ' ');
      if (transformY !== null) lastY = transformY;
    }
    if (line.trim()) lines.push(line.trim());

    const joined = lines
      .join('\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();

    if (joined) {
      pageTexts.push(joined);
      totalChars += joined.replace(/\s+/g, '').length;
    }
  }

  // Honest scanned-PDF guard
  const minMeaningfulChars = Math.max(20, pdfDoc.numPages * 8);
  if (pageTexts.length === 0 || totalChars < minMeaningfulChars) {
    throw new Error(SCANNED_PDF_MESSAGE);
  }

  // Group pages into manageable chapters (~10 pages per chapter for smooth TOC navigation)
  const chunkSize = 10;
  const rawChapters: Array<{ title: string; paragraphs: string[] }> = [];

  for (let i = 0; i < pageTexts.length; i += chunkSize) {
    const slice = pageTexts.slice(i, i + chunkSize);
    const startPage = i + 1;
    const endPage = Math.min(pageTexts.length, i + chunkSize);
    const paragraphs = slice
      .flatMap((pageText) =>
        pageText
          .split(/\n{2,}/)
          .map((p) => p.replace(/\n+/g, ' ').trim())
          .filter(Boolean),
      )
      .filter(Boolean);

    if (paragraphs.length > 0) {
      rawChapters.push({
        title:
          startPage === endPage
            ? `صفحة ${startPage}`
            : `الصفحات ${startPage}–${endPage}`,
        paragraphs,
      });
    }
  }

  const baseTitle = file.name.replace(/\.pdf$/i, '').trim() || 'مستند PDF';

  return buildBookFromChapters({
    title: baseTitle,
    author: 'ملف PDF محلي',
    kind: 'pdf',
    rawChapters,
  });
}
