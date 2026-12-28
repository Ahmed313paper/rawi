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
): string {
  const targetLabel =
    toEngine === 'neural_local' ? 'الصوت العصبي المحلّي' : 'صوت الجهاز';
  if (fromEngine === 'cloud_byok') {
    if (reason === 'unauthorized') {
      return `مفتاح API غير صالح (401) — تم التحويل مؤقتاً إلى ${targetLabel}.`;
    }
    if (reason === 'quota') {
      return `تجاوزت حد الاستخدام (429) — تم التحويل مؤقتاً إلى ${targetLabel}.`;
    }
    if (reason === 'network') {
      return `لا يوجد اتصال بالإنترنت — تم التحويل مؤقتاً إلى ${targetLabel}.`;
    }
    if (reason === 'timeout') {
      return `انتهت مهلة الخادم السحابي — تم التحويل مؤقتاً إلى ${targetLabel}.`;
    }
    return `تعذّر الراوي السحابي — تم التحويل مؤقتاً إلى ${targetLabel}.`;
  }
  if (fromEngine === 'neural_local') {
    return `الحزمة العصبية غير جاهزة — تم التحويل مؤقتاً إلى ${targetLabel}.`;
  }
  return `تم التحويل مؤقتاً إلى ${targetLabel}.`;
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
    case 'neural_local':
      return 'صوت عصبي محلي';
    case 'cloud_byok':
      return 'راوٍ سحابي (BYOK)';
    default:
      return 'صوت الجهاز';
  }
}
