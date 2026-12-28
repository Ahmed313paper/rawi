import type { BookLanguage, ReadingProgress, TextDir } from '../../types/rawi';

const ARABIC_CHAR_RE =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const LATIN_CHAR_RE = /[A-Za-z]/g;

export const MISSING_ARABIC_VOICE_NOTICE =
  'لم يعثر المتصفّح على صوت عربي مثبّت، لذلك قد لا يُنطَق النص العربي أو يظهر بصوت غير واضح. ثبّت حزمة اللغة العربية في إعدادات الصوت بجهازك، أو جرّب داخل تطبيق أندرويد.';

export function detectTextLanguage(text: string): {
  language: BookLanguage;
  dir: TextDir;
} {
  const sample = text.slice(0, 8000);
  const arabicCount = (sample.match(ARABIC_CHAR_RE) || []).length;
  const latinCount = (sample.match(LATIN_CHAR_RE) || []).length;
  const total = arabicCount + latinCount;

  if (total === 0) {
    return { language: 'ar', dir: 'rtl' };
  }
  const arabicRatio = arabicCount / total;
  if (arabicRatio >= 0.72) {
    return { language: 'ar', dir: 'rtl' };
  }
  if (arabicRatio <= 0.22) {
    return { language: 'en', dir: 'ltr' };
  }
  return {
    language: 'mixed',
    dir: arabicCount >= latinCount ? 'rtl' : 'ltr',
  };
}

export function detectParagraphDir(paragraph: string, fallback: TextDir = 'rtl'): TextDir {
  const trimmed = paragraph.trim();
  if (!trimmed) return fallback;
  const arabicCount = (trimmed.match(ARABIC_CHAR_RE) || []).length;
  const latinCount = (trimmed.match(LATIN_CHAR_RE) || []).length;
  if (arabicCount === 0 && latinCount === 0) return fallback;
  return arabicCount >= latinCount ? 'rtl' : 'ltr';
}

/** Determines whether a speech chunk is predominantly Arabic script. */
export function isArabicChunk(text: string): boolean {
  const arabicCount = (text.match(ARABIC_CHAR_RE) || []).length;
  if (arabicCount === 0) return false;
  const latinCount = (text.match(LATIN_CHAR_RE) || []).length;
  return arabicCount >= latinCount;
}

/**
 * Single authoritative completion rule: a book is complete ONLY when
 * percentComplete reaches 100 (final chapter & final chunk/end finished).
 */
export function isBookComplete(progress?: Pick<ReadingProgress, 'percentComplete'> | null): boolean {
  if (!progress) return false;
  return progress.percentComplete >= 100;
}

/**
 * Formats playback rate cleanly without trailing zeros:
 * 0.6x, 0.75x, 0.9x, 1x, 1.25x, 1.5x, 1.75x, 2x
 */
export function formatRate(rate: number): string {
  const clamped = Math.max(0.6, Math.min(2.0, Number.isFinite(rate) ? rate : 1));
  const rounded = Math.round(clamped * 100) / 100;
  return `${Number(rounded.toFixed(2))}x`;
}

/**
 * Strips raw script suffixes (e.g. #Guru, #Cyrl, #Latn, #Hans) and noisy
 * engine prefixes so voice lists stay calm and readable.
 */
export function cleanVoiceDisplayName(rawName: string): string {
  return rawName
    .replace(/#[A-Za-z0-9_-]+/g, '')
    .replace(/\s*\(\s*\)\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function formatTimeSec(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatChapterCount(count: number): string {
  const n = Math.max(0, Math.floor(count));
  if (n === 1) return 'فصل واحد';
  if (n === 2) return 'فصلان';
  if (n >= 3 && n <= 10) return `${n} فصول`;
  return `${n} فصلاً`;
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export const COVER_TINTS = [
  '#115E59',
  '#1E4E5F',
  '#2E5A4C',
  '#4B4453',
  '#6B4E3D',
  '#2F4858',
];

export function pickCoverTint(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return COVER_TINTS[Math.abs(hash) % COVER_TINTS.length];
}
