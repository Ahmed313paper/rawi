/**
 * Cloud BYOK TTS Client for RAWI v2.0.0
 *
 * Supports:
 * - `openai`: OpenAI-compatible `/v1/audio/speech`
 * - `elevenlabs`: ElevenLabs `/v1/text-to-speech/{voice_id}`
 * - `custom`: Custom endpoint accepting JSON `{ text, model, voice, speed }`
 *
 * Strictly privacy-first:
 * - Only invoked when the user explicitly selects `cloud_byok` AND sets an API key.
 * - Caches synthesized clips locally in Dexie `cloudAudioCache` keyed by SHA-256 hash
 *   of `preset|baseUrl|modelId|voiceId|rate|text` to avoid re-billing on replay.
 */

import type { CloudTtsConfig } from '../../types/rawi';
import { db } from '../db/database';
import type { EngineErrorReason } from './audioEngine';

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

export async function buildCloudCacheKey(
  config: CloudTtsConfig,
  rate: number,
  text: string,
): Promise<string> {
  const normalized = [
    config.preset,
    config.baseUrl.trim().replace(/\/+$/, ''),
    config.modelId.trim(),
    config.voiceId.trim(),
    rate.toFixed(2),
    text.trim(),
  ].join('|');

  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const data = new TextEncoder().encode(normalized);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    const bytes = Array.from(new Uint8Array(hashBuf));
    return `cc_${bytes.map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  }

  // Deterministic non-crypto fallback for unusual test environments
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
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  const clampedSpeed = Math.max(0.25, Math.min(4.0, rate));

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
          'xi-api-key': apiKey,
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
          Authorization: `Bearer ${apiKey}`,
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
        Authorization: `Bearer ${apiKey}`,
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

export async function synthesizeCloudAudio(params: {
  config: CloudTtsConfig;
  apiKey: string;
  text: string;
  rate: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; fromCache: boolean; cacheKey: string }> {
  const { config, apiKey, text, rate, timeoutMs = 15000, signal } = params;

  if (!apiKey.trim()) {
    throw new CloudTtsError(
      'unauthorized',
      'يرجى إدخال وحفظ مفتاح API أولاً لاستخدام الراوي السحابي.',
    );
  }

  const cacheKey = await buildCloudCacheKey(config, rate, text);
  const cached = await db.cloudAudioCache.get(cacheKey);
  if (cached?.blob && cached.blob.size > 0) {
    return { blob: cached.blob, fromCache: true, cacheKey };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new CloudTtsError(
      'network',
      'لا يوجد اتصال بالإنترنت حالياً. تحقّق من الشبكة أو استخدم صوت الجهاز.',
    );
  }

  const { url, init } = buildCloudRequest(config, apiKey.trim(), text, rate);
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new CloudTtsError(
      'unknown',
      'عنوان الخادم (Base URL) غير صالح. يجب أن يبدأ بـ https://.',
    );
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new CloudTtsError(
          'unauthorized',
          `مفتاح API غير صالح أو غير مصرّح له (${res.status}).`,
          res.status,
        );
      }
      if (res.status === 429) {
        throw new CloudTtsError(
          'quota',
          'تم تجاوز حد الطلبات أو الرصيد المتاح لدى المزوّد (429).',
          res.status,
        );
      }
      throw new CloudTtsError(
        'unknown',
        `تعذّر توليد الصوت من المزوّد السحابي (HTTP ${res.status}).`,
        res.status,
      );
    }

    const blob = await res.blob();
    if (!blob || blob.size === 0) {
      throw new CloudTtsError('unknown', 'أعاد المزوّد السحابي ملفاً صوتياً فارغاً.');
    }

    // Store in local cache to prevent re-billing on replay
    void db.cloudAudioCache.put({
      key: cacheKey,
      blob,
      mimeType: blob.type || 'audio/mpeg',
      sizeBytes: blob.size,
      createdAt: Date.now(),
    });

    return { blob, fromCache: false, cacheKey };
  } catch (err) {
    if (err instanceof CloudTtsError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new CloudTtsError(
        'timeout',
        'انتهت مهلة الاتصال بالمزوّد السحابي. حاول مجدداً.',
      );
    }
    throw new CloudTtsError(
      'network',
      'تعذّر الاتصال بالمزوّد السحابي. تحقّق من الإنترنت وعنوان الخادم.',
    );
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
