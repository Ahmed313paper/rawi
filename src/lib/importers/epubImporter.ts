import JSZip from 'jszip';
import { buildBookFromChapters, type ImportedBookBundle } from './txtImporter';

function resolveRelativePath(baseFilePath: string, href: string): string {
  const cleanHref = decodeURIComponent(href.split('#')[0]).trim();
  if (!cleanHref) return '';
  if (cleanHref.startsWith('/')) return cleanHref.slice(1);
  const baseParts = baseFilePath.split('/').slice(0, -1);
  for (const part of cleanHref.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      baseParts.pop();
    } else {
      baseParts.push(part);
    }
  }
  return baseParts.join('/');
}

function sanitizeAndExtractParagraphs(htmlString: string): {
  heading: string | null;
  paragraphs: string[];
} {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlString, 'text/html');

  // Remove executable, styling, and non-reading elements completely
  const forbidden = doc.querySelectorAll(
    'script, style, noscript, iframe, object, embed, form, svg, canvas, video, audio',
  );
  forbidden.forEach((node) => node.remove());

  // Strip event attributes just in case
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith('on')) {
        el.removeAttribute(attr.name);
      }
    }
  });

  const headingEl = doc.querySelector('h1, h2');
  const heading = headingEl?.textContent?.replace(/\s+/g, ' ').trim() || null;

  const blockEls = Array.from(
    doc.body.querySelectorAll('h1, h2, h3, h4, p, li, blockquote'),
  );

  const paragraphs: string[] = [];
  const seen = new Set<string>();

  for (const el of blockEls) {
    // Avoid duplicating nested p inside blockquote
    if (el.tagName === 'BLOCKQUOTE' && el.querySelector('p')) {
      continue;
    }
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (text === heading && paragraphs.length === 0) continue;
    if (seen.has(text) && text.length < 30) continue;
    seen.add(text);
    paragraphs.push(text);
  }

  if (paragraphs.length === 0) {
    const fallbackText = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
    if (fallbackText) {
      paragraphs.push(fallbackText);
    }
  }

  return { heading, paragraphs };
}

export async function importEpubFile(file: File): Promise<ImportedBookBundle> {
  try {
    const buffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buffer);

    const containerFile = zip.file('META-INF/container.xml');
    if (!containerFile) {
      throw new Error('ملف EPUB غير صالح: تعذر العثور على بنية الكتاب.');
    }

    const containerXml = await containerFile.async('string');
    const parser = new DOMParser();
    const containerDoc = parser.parseFromString(containerXml, 'application/xml');
    const rootfileEl = containerDoc.querySelector('rootfile');
    const opfPath = rootfileEl?.getAttribute('full-path');
    if (!opfPath) {
      throw new Error('ملف EPUB غير مكتمل: مسار الفهرس مفقود.');
    }

    const opfFile = zip.file(opfPath);
    if (!opfFile) {
      throw new Error('تعذر قراءة ملف بيانات الكتاب داخل حزمة EPUB.');
    }

    const opfXml = await opfFile.async('string');
    const opfDoc = parser.parseFromString(opfXml, 'application/xml');

    const titleEl =
      opfDoc.querySelector('metadata > dc\\:title, metadata title') ||
      opfDoc.getElementsByTagName('dc:title')[0];
    const creatorEl =
      opfDoc.querySelector('metadata > dc\\:creator, metadata creator') ||
      opfDoc.getElementsByTagName('dc:creator')[0];

    const fallbackTitle = file.name.replace(/\.epub$/i, '').trim() || 'كتاب إلكتروني';
    const bookTitle = titleEl?.textContent?.trim() || fallbackTitle;
    const bookAuthor = creatorEl?.textContent?.trim() || 'غير محدد';

    // Manifest map: id -> { href, mediaType, properties }
    const manifest = new Map<
      string,
      { href: string; mediaType: string; properties: string }
    >();
    opfDoc.querySelectorAll('manifest > item').forEach((item) => {
      const id = item.getAttribute('id');
      const href = item.getAttribute('href');
      if (!id || !href) return;
      manifest.set(id, {
        href,
        mediaType: item.getAttribute('media-type') || '',
        properties: item.getAttribute('properties') || '',
      });
    });

    // Optional TOC label lookup from EPUB3 nav or NCX
    const tocLabels = new Map<string, string>();
    const navItem = Array.from(manifest.values()).find((i) =>
      i.properties.split(/\s+/).includes('nav'),
    );
    if (navItem) {
      const navPath = resolveRelativePath(opfPath, navItem.href);
      const navZipFile = zip.file(navPath);
      if (navZipFile) {
        const navHtml = await navZipFile.async('string');
        const navDoc = parser.parseFromString(navHtml, 'text/html');
        navDoc.querySelectorAll('nav a[href]').forEach((a) => {
          const href = a.getAttribute('href') || '';
          const full = resolveRelativePath(navPath, href);
          const label = (a.textContent || '').replace(/\s+/g, ' ').trim();
          if (full && label && !tocLabels.has(full)) {
            tocLabels.set(full, label);
          }
        });
      }
    }

    const spineRefs = Array.from(opfDoc.querySelectorAll('spine > itemref'))
      .map((ref) => ref.getAttribute('idref'))
      .filter((id): id is string => Boolean(id));

    const rawChapters: Array<{ title: string; paragraphs: string[] }> = [];

    for (const idref of spineRefs) {
      const item = manifest.get(idref);
      if (!item) continue;
      if (
        !item.mediaType.includes('html') &&
        !/\.(xhtml|html|htm)$/i.test(item.href)
      ) {
        continue;
      }
      const fullPath = resolveRelativePath(opfPath, item.href);
      const entry = zip.file(fullPath);
      if (!entry) continue;

      const xhtml = await entry.async('string');
      const { heading, paragraphs } = sanitizeAndExtractParagraphs(xhtml);
      if (paragraphs.length === 0) continue;

      const tocTitle = tocLabels.get(fullPath);
      rawChapters.push({
        title: tocTitle || heading || `الفصل ${rawChapters.length + 1}`,
        paragraphs,
      });
    }

    if (rawChapters.length === 0) {
      throw new Error('لم يتم العثور على نص قابل للقراءة داخل هذا الكتاب.');
    }

    return buildBookFromChapters({
      title: bookTitle,
      author: bookAuthor,
      kind: 'epub',
      rawChapters,
    });
  } catch (err) {
    if (err instanceof Error && /[\u0600-\u06FF]/.test(err.message)) {
      throw err;
    }
    throw new Error('تعذر فتح ملف EPUB. تأكد من سلامة الملف وأنه غير محمي بكلمة مرور.');
  }
}
