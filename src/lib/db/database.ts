import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_CLOUD_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_SILMA_CONFIG,
  type AppSettings,
  type AudioBlobRecord,
  type Book,
  type Bookmark,
  type Chapter,
  type CloudAudioCacheRecord,
  type LibraryExportPayload,
  type NeuralVoicePack,
  type ReadingProgress,
} from '../../types/rawi';

export class RawiDatabase extends Dexie {
  books!: Table<Book, string>;
  chapters!: Table<Chapter, string>;
  audioBlobs!: Table<AudioBlobRecord, string>;
  bookmarks!: Table<Bookmark, string>;
  progress!: Table<ReadingProgress, string>;
  settings!: Table<AppSettings, string>;
  cloudAudioCache!: Table<CloudAudioCacheRecord, string>;
  neuralVoicePacks!: Table<NeuralVoicePack, string>;

  constructor() {
    super('rawi_db');
    this.version(1).stores({
      books: 'id, kind, language, createdAt, lastOpenedAt',
      chapters: 'id, bookId, index, [bookId+index]',
      audioBlobs: 'bookId',
      bookmarks: 'id, bookId, chapterIndex, createdAt, color',
      progress: 'bookId, updatedAt',
      settings: 'id',
    });
    this.version(2).stores({
      books: 'id, kind, language, createdAt, lastOpenedAt',
      chapters: 'id, bookId, index, [bookId+index]',
      audioBlobs: 'bookId',
      bookmarks: 'id, bookId, chapterIndex, createdAt, color',
      progress: 'bookId, updatedAt',
      settings: 'id',
      cloudAudioCache: 'key, createdAt',
      neuralVoicePacks: 'id, lang, format, installedAt',
    });
  }
}

export const db = new RawiDatabase();

export async function loadSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('default');
  if (existing) {
    return {
      ...DEFAULT_SETTINGS,
      ...existing,
      cloudConfig: {
        ...DEFAULT_CLOUD_CONFIG,
        ...(existing.cloudConfig || {}),
      },
      silmaConfig: {
        ...DEFAULT_SILMA_CONFIG,
        ...(existing.silmaConfig || {}),
      },
      id: 'default',
    };
  }
  await db.settings.put(DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    cloudConfig: { ...DEFAULT_CLOUD_CONFIG },
    silmaConfig: { ...DEFAULT_SILMA_CONFIG },
  };
}

export async function saveSettings(next: Partial<AppSettings>): Promise<AppSettings> {
  const current = await loadSettings();
  const merged: AppSettings = {
    ...current,
    ...next,
    cloudConfig: {
      ...DEFAULT_CLOUD_CONFIG,
      ...current.cloudConfig,
      ...(next.cloudConfig || {}),
    },
    silmaConfig: {
      ...DEFAULT_SILMA_CONFIG,
      ...current.silmaConfig,
      ...(next.silmaConfig || {}),
    },
    id: 'default',
  };
  await db.settings.put(merged);
  try {
    localStorage.setItem('rawi_theme_hint', merged.theme);
  } catch {
    // ignore storage errors
  }
  return merged;
}

export async function saveImportedBook(
  book: Book,
  chapters: Chapter[],
  audioBlob?: AudioBlobRecord,
): Promise<void> {
  await db.transaction(
    'rw',
    [db.books, db.chapters, db.audioBlobs, db.progress],
    async () => {
      await db.books.put(book);
      await db.chapters.bulkPut(chapters);
      if (audioBlob) {
        await db.audioBlobs.put(audioBlob);
      }
      await db.progress.put({
        bookId: book.id,
        chapterIndex: 0,
        chunkIndex: 0,
        charOffset: 0,
        audioTimeSec: 0,
        percentComplete: 0,
        updatedAt: Date.now(),
      });
    },
  );
}

export async function deleteBookCascade(bookId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.books, db.chapters, db.audioBlobs, db.bookmarks, db.progress],
    async () => {
      await db.books.delete(bookId);
      await db.chapters.where('bookId').equals(bookId).delete();
      await db.audioBlobs.delete(bookId);
      await db.bookmarks.where('bookId').equals(bookId).delete();
      await db.progress.delete(bookId);
    },
  );
}

export async function updateBookMetadata(
  bookId: string,
  patch: Pick<Book, 'title' | 'author'>,
): Promise<void> {
  await db.books.update(bookId, {
    title: patch.title.trim(),
    author: patch.author.trim() || 'غير محدد',
  });
}

export async function touchBookOpened(bookId: string): Promise<void> {
  await db.books.update(bookId, { lastOpenedAt: Date.now() });
}

export async function getBookChapters(bookId: string): Promise<Chapter[]> {
  const rows = await db.chapters.where('bookId').equals(bookId).toArray();
  return rows.sort((a, b) => a.index - b.index);
}

export async function saveProgress(progress: ReadingProgress): Promise<void> {
  await db.progress.put({ ...progress, updatedAt: Date.now() });
}

export async function exportLibraryJson(): Promise<string> {
  const [books, chapters, bookmarks, progress, settings] = await Promise.all([
    db.books.toArray(),
    db.chapters.toArray(),
    db.bookmarks.toArray(),
    db.progress.toArray(),
    loadSettings(),
  ]);

  // Explicitly strip any unexpected secret/apiKey fields from exported settings
  const sanitizedSettings = { ...settings } as Record<string, unknown>;
  delete sanitizedSettings.apiKey;
  delete sanitizedSettings.cloudApiKey;
  if (sanitizedSettings.cloudConfig && typeof sanitizedSettings.cloudConfig === 'object') {
    const cleanCloud = { ...(sanitizedSettings.cloudConfig as Record<string, unknown>) };
    delete cleanCloud.apiKey;
    sanitizedSettings.cloudConfig = cleanCloud;
  }

  const payload: LibraryExportPayload = {
    app: 'RAWI',
    version: '2.0.0',
    exportedAt: Date.now(),
    books,
    chapters,
    bookmarks,
    progress,
    settings: sanitizedSettings as unknown as AppSettings,
  };

  return JSON.stringify(payload, null, 2);
}

export async function importLibraryJson(rawJson: string): Promise<{
  booksAdded: number;
  bookmarksAdded: number;
}> {
  const parsed = JSON.parse(rawJson) as Partial<LibraryExportPayload>;
  if (parsed.app !== 'RAWI' || !Array.isArray(parsed.books)) {
    throw new Error('ملف النسخة الاحتياطية غير صالح أو لا يخص تطبيق راوي.');
  }

  const books = parsed.books;
  const chapters = Array.isArray(parsed.chapters) ? parsed.chapters : [];
  const bookmarks = Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [];
  const progress = Array.isArray(parsed.progress) ? parsed.progress : [];

  await db.transaction(
    'rw',
    [db.books, db.chapters, db.bookmarks, db.progress, db.settings],
    async () => {
      if (books.length > 0) await db.books.bulkPut(books);
      if (chapters.length > 0) await db.chapters.bulkPut(chapters);
      if (bookmarks.length > 0) await db.bookmarks.bulkPut(bookmarks);
      if (progress.length > 0) await db.progress.bulkPut(progress);
      if (parsed.settings && typeof parsed.settings === 'object') {
        await db.settings.put({ ...DEFAULT_SETTINGS, ...parsed.settings, id: 'default' });
      }
    },
  );

  return {
    booksAdded: books.length,
    bookmarksAdded: bookmarks.length,
  };
}

export async function clearAllRawiData(): Promise<void> {
  await db.transaction(
    'rw',
    [db.books, db.chapters, db.audioBlobs, db.bookmarks, db.progress],
    async () => {
      await db.books.clear();
      await db.chapters.clear();
      await db.audioBlobs.clear();
      await db.bookmarks.clear();
      await db.progress.clear();
    },
  );
}

export async function getCloudCacheStats(): Promise<{
  bytes: number;
  count: number;
}> {
  const rows = await db.cloudAudioCache.toArray();
  const bytes = rows.reduce((acc, r) => acc + (r.sizeBytes || r.blob?.size || 0), 0);
  return { bytes, count: rows.length };
}

export async function clearCloudAudioCache(): Promise<void> {
  await db.cloudAudioCache.clear();
}

export async function estimateStorageUsage(): Promise<{
  usageBytes: number;
  quotaBytes: number;
  audioBytes: number;
  cloudCacheBytes: number;
  neuralPacksBytes: number;
  bookCount: number;
}> {
  const [bookCount, audioRows, cloudRows, packRows] = await Promise.all([
    db.books.count(),
    db.audioBlobs.toArray(),
    db.cloudAudioCache.toArray(),
    db.neuralVoicePacks.toArray(),
  ]);
  const audioBytes = audioRows.reduce((acc, row) => acc + (row.blob?.size || 0), 0);
  const cloudCacheBytes = cloudRows.reduce((acc, row) => acc + (row.sizeBytes || row.blob?.size || 0), 0);
  const neuralPacksBytes = packRows.reduce((acc, row) => acc + (row.sizeBytes || 0), 0);

  let usageBytes = audioBytes + cloudCacheBytes + neuralPacksBytes;
  let quotaBytes = 0;

  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') usageBytes = est.usage;
      if (typeof est.quota === 'number') quotaBytes = est.quota;
    } catch {
      // ignore
    }
  }

  return { usageBytes, quotaBytes, audioBytes, cloudCacheBytes, neuralPacksBytes, bookCount };
}
