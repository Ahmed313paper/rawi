/**
 * Unified 3-Engine Audio Provider Abstraction for RAWI v2.0.0
 *
 * Supports:
 * - `system`: Native Android `TextToSpeech` (with `onRangeStart`) / Web Speech API
 * - `neural_local`: Offline Sherpa-ONNX / Piper voice pack manager (when installed)
 * - `cloud_byok`: Optional user-provided OpenAI-compatible / ElevenLabs / Custom TTS
 */

import type { AudioEngineId, PauseProfile } from '../../types/rawi';

export interface EngineSpeakOptions {
  lang?: 'ar' | 'en';
  voiceName?: string;
  rate: number;
  pitch: number;
  pauseProfile: PauseProfile;
  token?: number;
  onStart?: () => void;
  onRange?: (charStart: number, charEnd: number) => void;
  onEnd?: () => void;
  onError?: (reason: EngineErrorReason, message: string) => void;
}

export type EngineErrorReason =
  | 'unauthorized'
  | 'quota'
  | 'network'
  | 'timeout'
  | 'neural_unavailable'
  | 'unsupported'
  | 'unknown';

export interface AudioEngineProvider {
  readonly engineId: AudioEngineId;
  readonly supportsPitch: boolean;
  readonly supportsExactWordBoundary: boolean;
  isAvailable(): boolean;
  speak(segment: string, options: EngineSpeakOptions): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setRate(rate: number): void;
  setPitch(pitch: number): void;
  testVoice(sampleText: string, options: EngineSpeakOptions): void;
}

export interface EngineReadiness {
  silma_tts: boolean;
  system: boolean;
  neural_local: boolean;
  cloud_byok: boolean;
}

/**
 * Normalizes breathing/pause markers across all 3 engines before dispatching text.
 * Converts explicit pause tokens (`[[pause]]`, `...`, `…`) into engine-friendly spacing.
 */
export function processBreathMarkers(text: string, profile: PauseProfile): string {
  const ellipsisReplacement =
    profile === 'calm' ? ' … ' : profile === 'natural' ? '، ' : ' ';
  return text
    .replace(/\[\[pause(?::\d+)?\]\]/gi, ellipsisReplacement)
    .replace(/\.{3,}/g, '…')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns the ordered fallback chain starting from the preferred engine.
 * - `cloud_byok` -> `neural_local` (if ready) -> `system`
 * - `neural_local` -> `system`
 * - `system` -> (no fallback)
 */
export function resolveFallbackOrder(
  preferred: AudioEngineId,
  readiness: EngineReadiness,
): AudioEngineId[] {
  if (preferred === 'silma_tts') {
    const order: AudioEngineId[] = [];
    if (readiness.silma_tts) order.push('silma_tts');
    if (readiness.neural_local) order.push('neural_local');
    if (readiness.cloud_byok) order.push('cloud_byok');
    order.push('system');
    return order;
  }
  if (preferred === 'cloud_byok') {
    const order: AudioEngineId[] = [];
    if (readiness.cloud_byok) order.push('cloud_byok');
    if (readiness.neural_local) order.push('neural_local');
    order.push('system');
    return order;
  }
  if (preferred === 'neural_local') {
    const order: AudioEngineId[] = [];
    if (readiness.neural_local) order.push('neural_local');
    order.push('system');
    return order;
  }
  return ['system'];
}

export function getFallbackToastMessage(
  fromEngine: AudioEngineId,
  toEngine: AudioEngineId,
  reason: EngineErrorReason,
  status?: number,
): string {
  const targetLabel =
    toEngine === 'neural_local'
      ? 'الصوت العصبي المحلّي'
      : toEngine === 'cloud_byok'
      ? 'Gemini TTS'
      : 'صوت الجهاز';
  if (fromEngine === 'silma_tts') {
    if (reason === 'timeout') {
      return `تعذّر SILMA (انتظار/مهلة الخادم) · تحويل مؤقت إلى ${targetLabel}.`;
    }
    if (reason === 'quota' || status === 429) {
      return `تعذّر SILMA (حد الاستخدام) · تحويل مؤقت إلى ${targetLabel}.`;
    }
    if (reason === 'network') {
      return `لا يوجد اتصال · تحويل مؤقت إلى ${targetLabel}.`;
    }
    if (status) {
      return `تعذّر SILMA (HTTP ${status}) · تحويل مؤقت إلى ${targetLabel}.`;
    }
    return `تعذّر SILMA · تحويل مؤقت إلى ${targetLabel}.`;
  }
  if (fromEngine === 'cloud_byok') {
    if (reason === 'unauthorized') {
      const code = status ? `HTTP ${status}` : '401';
      return `تعذّر الراوي السحابي (${code} - مفتاح غير صالح) · تحويل مؤقت إلى ${targetLabel}.`;
    }
    if (reason === 'quota' || status === 429) {
      return `تعذّر الراوي السحابي (429 - حد الطلبات) · تحويل مؤقت إلى ${targetLabel}.`;
    }
    if (reason === 'network') {
      return `تعذّر الراوي السحابي (لا يوجد اتصال) · تحويل مؤقت إلى ${targetLabel}.`;
    }
    if (reason === 'timeout') {
      return `تعذّر الراوي السحابي (انتهت المهلة) · تحويل مؤقت إلى ${targetLabel}.`;
    }
    if (status) {
      return `تعذّر الراوي السحابي (HTTP ${status}) · تحويل مؤقت إلى ${targetLabel}.`;
    }
    return `تعذّر الراوي السحابي · تحويل مؤقت إلى ${targetLabel}.`;
  }
  if (fromEngine === 'neural_local') {
    return `الحزمة العصبية غير جاهزة · تحويل مؤقت إلى ${targetLabel}.`;
  }
  return `تحويل مؤقت إلى ${targetLabel}.`;
}

/**
 * Groups adjacent sentences into paragraph-sized chunks (~250–450 chars / 2–4 sentences)
 * for `cloud_byok` to cut API calls dramatically and avoid 429 rate limits.
 */
export function buildCloudChunkGroup(
  chunks: Array<{ index: number; text: string; spokenText: string; isParagraphEnd?: boolean }>,
  startIndex: number,
  options?: { minChars?: number; maxChars?: number; maxSentences?: number },
): {
  startIndex: number;
  endIndex: number;
  combinedText: string;
  count: number;
} {
  const minChars = options?.minChars ?? 250;
  const maxChars = options?.maxChars ?? 450;
  const maxSentences = options?.maxSentences ?? 4;

  const first = chunks[startIndex];
  if (!first) {
    return { startIndex, endIndex: startIndex, combinedText: '', count: 0 };
  }

  const parts: string[] = [first.spokenText.trim()];
  let endIndex = startIndex;
  let totalChars = parts[0].length;

  for (let i = startIndex + 1; i < chunks.length && parts.length < maxSentences; i += 1) {
    const prev = chunks[i - 1];
    const next = chunks[i];
    const nextText = next.spokenText.trim();
    if (!nextText) break;
    // Stop at paragraph boundary if we already met minChars
    if (prev.isParagraphEnd && totalChars >= minChars) break;
    if (totalChars + 1 + nextText.length > maxChars && totalChars > 0) break;

    parts.push(nextText);
    totalChars += 1 + nextText.length;
    endIndex = i;
  }

    return {
    startIndex,
    endIndex,
    combinedText: parts.join(' '),
    count: parts.length,
  };
}

/**
 * Word-based chunk grouper for `cloud_byok` (strictly splits at sentence boundaries).
 */
export function buildCloudChunkGroupByWords(
  chunks: Array<{ index: number; text: string; spokenText: string; isParagraphEnd?: boolean }>,
  startIndex: number,
  targetWords: number,
): {
  startIndex: number;
  endIndex: number;
  combinedText: string;
  count: number;
  wordCount: number;
} {
  const first = chunks[startIndex];
  if (!first) {
    return { startIndex, endIndex: startIndex, combinedText: '', count: 0, wordCount: 0 };
  }

  const countWordsIn = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
  const maxWords = Math.max(targetWords, Math.round(targetWords * 1.25));
  const parts: string[] = [first.spokenText.trim()];
  let endIndex = startIndex;
  let totalWords = countWordsIn(parts[0]);

  for (let i = startIndex + 1; i < chunks.length; i += 1) {
    const nextText = chunks[i].spokenText.trim();
    if (!nextText) break;
    const nextWords = countWordsIn(nextText);
    if (totalWords + nextWords > maxWords && totalWords >= Math.round(targetWords * 0.5)) {
      break;
    }
    if (chunks[i - 1].isParagraphEnd && totalWords >= targetWords) {
      break;
    }
    parts.push(nextText);
    totalWords += nextWords;
    endIndex = i;
    if (totalWords >= targetWords) {
      break;
    }
  }

  return {
    startIndex,
    endIndex,
    combinedText: parts.join(' '),
    count: parts.length,
    wordCount: totalWords,
  };
}

export function getGeminiModelShortLabel(modelId: string): string {
  const m = modelId.toLowerCase();
  if (m.includes('lite')) return 'Flash-Lite';
  if (m.includes('3.1')) return '3.1-Preview';
  if (m.includes('2.5')) return '2.5-Flash';
  return 'Flash';
}

/**
 * Estimates the active word span inside `text` based on playback progress [0..1]
 * when an engine does not emit exact `onRangeStart` timestamps.
 */
export function estimateWordHighlightRange(
  text: string,
  progress: number,
): { start: number; end: number } | null {
  const clean = text.trim();
  if (!clean) return null;
  const clamped = Math.max(0, Math.min(1, progress));
  const words: Array<{ start: number; end: number }> = [];
  const regex = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    words.push({ start: match.index, end: match.index + match[0].length });
  }
  if (words.length === 0) return null;
  const idx = Math.min(words.length - 1, Math.floor(clamped * words.length));
  return words[idx];
}

export function getEngineLabelAr(engineId: AudioEngineId): string {
  switch (engineId) {
    case 'silma_tts':
      return 'SILMA TTS (مجاني)';
    case 'neural_local':
      return 'صوت عصبي محلي';
    case 'cloud_byok':
      return 'راوٍ سحابي (BYOK)';
    default:
      return 'صوت الجهاز';
  }
}
