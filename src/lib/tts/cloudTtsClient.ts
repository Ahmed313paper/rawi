/**
 * Cloud BYOK TTS Client for RAWI v2.0.0
 *
 * Supports:
 * - `gemini`: Google Gemini TTS (Native) `/v1beta/models/{model}:generateContent`
 * - `openai`: OpenAI-compatible `/v1/audio/speech`
 * - `elevenlabs`: ElevenLabs `/v1/text-to-speech/{voice_id}`
 * - `custom`: Custom endpoint accepting JSON `{ text, model, voice, speed }`
 *
 * Strictly privacy-first:
 * - Only invoked when the user explicitly selects `cloud_byok` AND sets an API key.
 * - Never logs raw API keys.
 * - Caches synthesized clips locally in Dexie `cloudAudioCache` keyed by SHA-256 hash.
 */

import type { CloudTtsConfig } from '../../types/rawi';
import { db } from '../db/database';
import type { EngineErrorReason } from './audioEngine';
import {
  computeDynamicCloudTimeoutMs,
  countWords,
  prepareTextForCloudTts,
} from './cloudTextPrep';
import { estimateTextTokens, recordCloudUsage } from './usageTracker';

export class CloudTtsError extends Error {
  readonly reason: EngineErrorReason;
  readonly status?: number;

  constructor(reason: EngineErrorReason, message: string, status?: number) {
    super(message);
    this.name = 'CloudTtsError';
    this.reason = reason;
    this.status = status;
  }
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Wraps raw signed 16-bit LE mono PCM bytes in a standard 44-byte RIFF/WAV header.
 */
export function wrapPcmInWav(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16,
): Uint8Array<ArrayBuffer> {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const wav = new Uint8Array(new ArrayBuffer(44 + pcmBytes.length));
  const view = new DataView(wav.buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      wav[offset + i] = str.charCodeAt(i);
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.length, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, pcmBytes.length, true);
  wav.set(pcmBytes, 44);
  return wav;
}

export async function buildCloudCacheKey(
  config: CloudTtsConfig,
  rate: number,
  preparedText: string,
): Promise<string> {
  // Gemini TTS does not accept numeric speed; speed is applied locally via playbackRate.
  // Include style + diacriticsMode + preparedText so any change fetches fresh audio!
  const ratePart = config.preset === 'gemini' ? 'local-rate' : rate.toFixed(2);
  const diacriticsMode = config.diacriticsMode || 'keep';
  const normalized = [
    config.preset,
    config.baseUrl.trim().replace(/\/+$/, ''),
    config.modelId.trim(),
    config.voiceId.trim(),
    (config.style || '').trim(),
    diacriticsMode,
    ratePart,
    preparedText.trim(),
  ].join('|');

  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const data = new TextEncoder().encode(normalized);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    const bytes = Array.from(new Uint8Array(hashBuf));
    return `cc_${bytes.map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  }

  let h = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `cc_${(h >>> 0).toString(16)}_${normalized.length}`;
}

export function buildCloudRequest(
  config: CloudTtsConfig,
  apiKey: string,
  text: string,
  rate: number,
): { url: string; init: RequestInit } {
  const cleanKey = apiKey.replace(/[\r\n]/g, '').trim();
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  const clampedSpeed = Math.max(0.25, Math.min(4.0, rate));

  if (config.preset === 'gemini') {
    const apiBase = base || 'https://generativelanguage.googleapis.com';
    const model = (config.modelId.trim() || 'gemini-3.8-flash-tts').replace(
      /^models\//,
      '',
    );
    const voiceName = config.voiceId.trim() || 'Kore';
    const style = (config.style || '').trim();
    const isGemini38 = model.startsWith('gemini-3.8-');

    const part: Record<string, unknown> = { text };
    if (style && isGemini38) {
      part.speech_metadata = { style };
    }

    const url = `${apiBase}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    return {
      url,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // Critical for AQ. keys: send ONLY x-goog-api-key (no Authorization Bearer, no ?key=)
          'x-goog-api-key': cleanKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [part] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName,
                },
              },
            },
          },
        }),
      },
    };
  }

  if (config.preset === 'elevenlabs') {
    const voiceId = encodeURIComponent(config.voiceId.trim() || 'EXAVITQu4vr4xnSDxMaL');
    const url = `${base || 'https://api.elevenlabs.io'}/v1/text-to-speech/${voiceId}`;
    return {
      url,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
          'xi-api-key': cleanKey,
        },
        body: JSON.stringify({
          text,
          model_id: config.modelId.trim() || 'eleven_multilingual_v2',
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
      },
    };
  }

  if (config.preset === 'custom') {
    const url = base;
    return {
      url,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cleanKey}`,
        },
        body: JSON.stringify({
          text,
          input: text,
          model: config.modelId.trim() || undefined,
          voice: config.voiceId.trim() || undefined,
          speed: clampedSpeed,
        }),
      },
    };
  }

  // OpenAI-compatible default
  const apiBase = base || 'https://api.openai.com';
  const url = apiBase.endsWith('/v1/audio/speech')
    ? apiBase
    : `${apiBase}/v1/audio/speech`;

  return {
    url,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cleanKey}`,
      },
      body: JSON.stringify({
        model: config.modelId.trim() || 'tts-1',
        input: text,
        voice: config.voiceId.trim() || 'alloy',
        speed: clampedSpeed,
        response_format: 'mp3',
      }),
    },
  };
}

interface GoogleErrorPayload {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: Array<{ reason?: string; message?: string }>;
  };
}

export function formatCloudError(
  status: number,
  bodyText: string,
  preset: CloudTtsConfig['preset'],
): CloudTtsError {
  let detailReason = '';
  let detailStatus = '';
  let detailMessage = '';

  if (preset === 'gemini' && bodyText) {
    try {
      const parsed = JSON.parse(bodyText) as GoogleErrorPayload;
      detailStatus = parsed.error?.status || '';
      detailMessage = parsed.error?.message || '';
      detailReason =
        parsed.error?.details?.find((d) => d.reason)?.reason || '';
    } catch {
      // ignore non-JSON bodies
    }
  }

  if (
    detailReason === 'ACCESS_TOKEN_TYPE_UNSUPPORTED' ||
    /ACCESS_TOKEN_TYPE_UNSUPPORTED/i.test(detailMessage)
  ) {
    return new CloudTtsError(
      'unauthorized',
      'رفضت Google نوع المفتاح (ACCESS_TOKEN_TYPE_UNSUPPORTED). تحقّق من تقييد المفتاح في Google Cloud Console على Generative Language API (وليس Gemini API) أو جرّب مفتاحاً جديداً من AI Studio.',
      status,
    );
  }

  if (status === 401 || status === 403) {
    const suffix = [detailStatus, detailReason, detailMessage]
      .filter(Boolean)
      .join(' · ');
    return new CloudTtsError(
      'unauthorized',
      suffix
        ? `مفتاح API غير صالح أو غير مصرّح له (${status}): ${suffix}`
        : `مفتاح API غير صالح أو غير مصرّح له (${status}).`,
      status,
    );
  }

  if (status === 429) {
    return new CloudTtsError(
      'quota',
      detailMessage
        ? `تم تجاوز حد الطلبات أو الرصيد (429): ${detailMessage}`
        : 'تم تجاوز حد الطلبات أو الرصيد المتاح لدى المزوّد (429).',
      status,
    );
  }

  const extra = [detailStatus, detailReason, detailMessage]
    .filter(Boolean)
    .join(' · ');
  return new CloudTtsError(
    'unknown',
    extra
      ? `تعذّر توليد الصوت (HTTP ${status}): ${extra}`
      : `تعذّر توليد الصوت من المزوّد السحابي (HTTP ${status}).`,
    status,
  );
}

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        inlineData?: {
          data?: string;
          mimeType?: string;
        };
      }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

const LAST_ERROR_STORAGE = 'rawi_cloud_last_error_v1';

const inFlightCloudRequests = new Map<
  string,
  Promise<{ blob: Blob; fromCache: boolean; cacheKey: string }>
>();

export function getLastCloudError(): string {
  if (typeof window === 'undefined' || !window.localStorage) return '';
  try {
    return window.localStorage.getItem(LAST_ERROR_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setLastCloudError(message: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const clean = message.trim().slice(0, 260);
    if (!clean) {
      window.localStorage.removeItem(LAST_ERROR_STORAGE);
    } else {
      window.localStorage.setItem(LAST_ERROR_STORAGE, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearLastCloudError(): void {
  setLastCloudError('');
}

export async function synthesizeCloudAudio(params: {
  config: CloudTtsConfig;
  apiKey: string;
  text: string;
  rate: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; fromCache: boolean; cacheKey: string }> {
  const { config, apiKey, text, rate, signal } = params;
  const cleanKey = apiKey.replace(/[\r\n]/g, '').trim();

  if (!cleanKey) {
    const err = new CloudTtsError(
      'unauthorized',
      'يرجى إدخال وحفظ مفتاح API أولاً لاستخدام الراوي السحابي.',
    );
    setLastCloudError(err.message);
    throw err;
  }

  // Non-destructive outbound text prep (never mutates displayed book text or offsets)
  const preparedText = prepareTextForCloudTts(text, {
    diacriticsMode: config.diacriticsMode || 'keep',
    normalizePunctuation: config.normalizePunctuation !== false,
    pronunciationMap: config.pronunciationMap || [],
  });
  const dynamicTimeoutMs =
    params.timeoutMs ?? computeDynamicCloudTimeoutMs(countWords(preparedText));
  const estInputTokens = estimateTextTokens(preparedText);

  const cacheKey = await buildCloudCacheKey(config, rate, preparedText);
  const cached = await db.cloudAudioCache.get(cacheKey);
  if (cached?.blob && cached.blob.size > 0) {
    // Estimate saved audio tokens from WAV byte size (~48,000 bytes/sec @ 24kHz 16-bit mono -> ~25 tok/sec)
    const approxSec = Math.max(1, (cached.blob.size - 44) / 48000);
    recordCloudUsage({
      modelId: config.modelId,
      cacheHit: true,
      inputTokens: estInputTokens,
      outputTokens: Math.round(approxSec * 25),
    });
    return { blob: cached.blob, fromCache: true, cacheKey };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const err = new CloudTtsError(
      'network',
      'لا يوجد اتصال بالإنترنت حالياً. تحقّق من الشبكة أو استخدم صوت الجهاز.',
    );
    setLastCloudError(err.message);
    throw err;
  }

  // Deduplicate simultaneous identical requests (e.g., lookahead prefetch + playback)
  const existingInFlight = inFlightCloudRequests.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const { url, init } = buildCloudRequest(config, cleanKey, preparedText, rate);
  if (!url || !/^https?:\/\//i.test(url)) {
    const err = new CloudTtsError(
      'unknown',
      'عنوان الخادم (Base URL) غير صالح. يجب أن يبدأ بـ https://.',
    );
    setLastCloudError(err.message);
    throw err;
  }

  const runPromise = (async (): Promise<{
    blob: Blob;
    fromCache: boolean;
    cacheKey: string;
  }> => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), dynamicTimeoutMs);
    const onExternalAbort = () => controller.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (!res.ok) {
        let bodyText = '';
        try {
          bodyText = await res.text();
        } catch {
          // ignore
        }
        const formatted = formatCloudError(res.status, bodyText, config.preset);
        if (res.status === 429) {
          recordCloudUsage({ modelId: config.modelId, hit429: true });
        }
        setLastCloudError(formatted.message);
        throw formatted;
      }

      let blob: Blob;
      let inputTokens = estInputTokens;
      let inputEstimated = true;
      let outputTokens = 0;
      let outputEstimated = true;

      if (config.preset === 'gemini') {
        const json = (await res.json()) as GeminiGenerateResponse;
        const inline = json.candidates?.[0]?.content?.parts?.find(
          (p) => p.inlineData?.data,
        )?.inlineData;
        if (!inline?.data) {
          const err = new CloudTtsError(
            'unknown',
            'لم يُعِد نموذج Gemini بيانات صوتية في الاستجابة (inlineData فارغ).',
          );
          setLastCloudError(err.message);
          throw err;
        }

        const rawBytes = base64ToBytes(inline.data);
        const mime = (inline.mimeType || 'audio/wav').toLowerCase();
        const isRawPcm =
          mime.includes('audio/l16') ||
          mime.includes('audio/pcm') ||
          mime.includes('codec=pcm');

        if (isRawPcm) {
          const rateMatch = mime.match(/rate=(\d+)/i);
          const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
          const wavBytes = wrapPcmInWav(rawBytes, sampleRate || 24000, 1, 16);
          blob = new Blob([wavBytes], { type: 'audio/wav' });
          const sec = rawBytes.length / ((sampleRate || 24000) * 2);
          outputTokens = Math.round(sec * 25);
        } else {
          blob = new Blob([rawBytes], { type: inline.mimeType || 'audio/wav' });
          const sec = Math.max(0.5, (rawBytes.length - 44) / 48000);
          outputTokens = Math.round(sec * 25);
        }

        if (typeof json.usageMetadata?.promptTokenCount === 'number') {
          inputTokens = json.usageMetadata.promptTokenCount;
          inputEstimated = false;
        }
        if (typeof json.usageMetadata?.candidatesTokenCount === 'number') {
          outputTokens = json.usageMetadata.candidatesTokenCount;
          outputEstimated = false;
        }
      } else {
        blob = await res.blob();
        outputTokens = Math.round(Math.max(1, blob.size / 16000) * 25);
      }

      if (!blob || blob.size === 0) {
        const err = new CloudTtsError(
          'unknown',
          'أعاد المزوّد السحابي ملفاً صوتياً فارغاً.',
        );
        setLastCloudError(err.message);
        throw err;
      }

      recordCloudUsage({
        modelId: config.modelId,
        inputTokens,
        outputTokens,
        inputEstimated,
        outputEstimated,
      });

      clearLastCloudError();
      void db.cloudAudioCache.put({
        key: cacheKey,
        blob,
        mimeType: blob.type || 'audio/wav',
        sizeBytes: blob.size,
        createdAt: Date.now(),
      });

      return { blob, fromCache: false, cacheKey };
    } catch (err) {
      if (err instanceof CloudTtsError) throw err;
      if (err instanceof DOMException && err.name === 'AbortError') {
        const timeoutErr = new CloudTtsError(
          'timeout',
          `انتهت مهلة الاتصال بالمزوّد السحابي (${Math.round(dynamicTimeoutMs / 1000)} ثانية).`,
        );
        setLastCloudError(timeoutErr.message);
        throw timeoutErr;
      }
      const netErr = new CloudTtsError(
        'network',
        'تعذّر الاتصال بالمزوّد السحابي. تحقّق من الإنترنت وعنوان الخادم.',
      );
      setLastCloudError(netErr.message);
      throw netErr;
    } finally {
      window.clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onExternalAbort);
      inFlightCloudRequests.delete(cacheKey);
    }
  })();

  inFlightCloudRequests.set(cacheKey, runPromise);
  return runPromise;
}
