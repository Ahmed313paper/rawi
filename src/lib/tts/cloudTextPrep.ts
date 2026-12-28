/**
 * Style Presets, Non-Destructive Text Prep & Dynamic Cloud Chunk Sizing
 *
 * Strictly modifies ONLY the outbound API payload sent to Cloud TTS;
 * never mutates displayed book text or highlight character offsets.
 */

import type {
  CloudChunkSizeMode,
  CloudDiacriticsMode,
  PronunciationRule,
} from '../../types/rawi';

export interface StylePreset {
  id: string;
  label: string;
  prompt: string;
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'dark_fantasy',
    label: 'سرد مظلم (الافتراضي)',
    prompt:
      'Deep, calm dark fantasy audiobook narrator. Slow, deliberate pace, subtle gravity, warm low resonance, clear Modern Standard Arabic.',
  },
  {
    id: 'suspense',
    label: 'غموض وتوتّر',
    prompt:
      'Hushed, suspenseful storytelling. Measured slow pacing, tense quiet pauses, mysterious intimate tone, restrained emotion.',
  },
  {
    id: 'tragedy',
    label: 'مأساة ومونولوج',
    prompt:
      'Melancholic, reflective audiobook narration. Soft sorrowful tone, gentle breath pauses, deeply expressive yet understated.',
  },
  {
    id: 'climax',
    label: 'تصاعد وصراع',
    prompt:
      'Dramatic, intense narrative delivery. Controlled urgency, firm articulation, weighty pauses before climactic lines.',
  },
  {
    id: 'late_night',
    label: 'قراءة ليلية هادئة',
    prompt:
      'Calm, soothing late-night literary narrator. Smooth flowing rhythm, steady gentle volume, zero harshness.',
  },
];

export interface TextPrepOptions {
  diacriticsMode?: CloudDiacriticsMode;
  normalizePunctuation?: boolean;
  pronunciationMap?: PronunciationRule[];
}

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670]/g;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Non-destructive preparation for outbound Cloud TTS text.
 */
export function prepareTextForCloudTts(
  text: string,
  options?: TextPrepOptions,
): string {
  let out = text;

  // 1. Optional diacritics removal (default: keep!)
  if (options?.diacriticsMode === 'strip') {
    out = out.replace(ARABIC_DIACRITICS_REGEX, '');
  }

  // 2. Custom pronunciation dictionary (Arabic-safe boundaries)
  const rules = options?.pronunciationMap || [];
  for (const rule of rules) {
    const src = (rule.source || '').trim();
    const tgt = (rule.target || '').trim();
    if (!src || !tgt) continue;
    const escaped = escapeRegex(src);
    const re = new RegExp(`(^|[\\s،.؛:!؟«»"'()\\-])${escaped}(?=$|[\\s،.؛:!؟«»"'()\\-])`, 'g');
    out = out.replace(re, `$1${tgt}`);
  }

  // 3. Punctuation normalization (ON by default)
  if (options?.normalizePunctuation !== false) {
    out = out
      .replace(/\.{4,}/g, '...')
      .replace(/!{2,}/g, '!')
      .replace(/؟{2,}/g, '؟')
      .replace(/\?{2,}/g, '?')
      .replace(/\s+/g, ' ')
      .trim();
  } else {
    out = out.trim();
  }

  return out;
}

export function getCloudChunkWordTarget(mode?: CloudChunkSizeMode): number {
  switch (mode) {
    case 'short':
      return 80;
    case 'economy':
      return 350;
    default:
      return 200;
  }
}

export function countWords(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  return clean.split(/\s+/).length;
}

/**
 * Dynamic fetch timeout scaled to chunk word count so larger economy chunks
 * never abort prematurely mid-synthesis.
 */
export function computeDynamicCloudTimeoutMs(wordCount: number): number {
  return Math.max(30000, Math.min(90000, 25000 + Math.max(0, wordCount) * 120));
}

export const GEMINI_MODEL_OPTIONS: Array<{ id: string; label: string; badge?: string }> = [
  { id: 'gemini-3.8-flash-tts', label: 'gemini-3.8-flash-tts', badge: 'جودة' },
  { id: 'gemini-3.8-flash-lite-tts', label: 'gemini-3.8-flash-lite-tts', badge: 'توفير ~33%' },
  { id: 'gemini-3.1-flash-tts-preview', label: 'gemini-3.1-flash-tts-preview', badge: 'معاينة' },
  { id: 'gemini-2.5-flash-tts', label: 'gemini-2.5-flash-tts', badge: 'قديم' },
];
