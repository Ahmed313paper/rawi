/**
 * SILMA TTS v1 Free Online Primary Engine Adapter
 *
 * Verified live against https://silma-ai-silma-tts-v1-demo.hf.space/gradio_api/info:
 * - Endpoint: `/do_inference` (Gradio 4/5 async call + SSE stream)
 * - Parameters: [ref_audio (FileData), ref_text (string), gen_text (string)]
 * - Output: Audio component (`filepath` / `url`)
 *
 * Discovers live `parameter_default` values at runtime from `/gradio_api/info`
 * so Space restarts with rotated `/tmp/gradio/<hash>/` paths still work cleanly.
 */

import type { CloudTtsConfig, SilmaChunkSizeMode, SilmaTtsConfig } from '../../types/rawi';
import { db } from '../db/database';
import type { EngineErrorReason } from './audioEngine';
import { countWords, prepareTextForCloudTts } from './cloudTextPrep';
import { getHfToken } from './secretStore';

const LAST_SILMA_ERROR_KEY = 'rawi_silma_last_error_v1';

export class SilmaTtsError extends Error {
  readonly reason: EngineErrorReason;
  readonly status?: number;

  constructor(reason: EngineErrorReason, message: string, status?: number) {
    super(message);
    this.name = 'SilmaTtsError';
    this.reason = reason;
    this.status = status;
  }
}

export function getLastSilmaError(): string {
  if (typeof window === 'undefined' || !window.localStorage) return '';
  try {
    return window.localStorage.getItem(LAST_SILMA_ERROR_KEY) || '';
  } catch {
    return '';
  }
}

export function setLastSilmaError(msg: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const clean = msg.trim().slice(0, 260);
    if (!clean) window.localStorage.removeItem(LAST_SILMA_ERROR_KEY);
    else window.localStorage.setItem(LAST_SILMA_ERROR_KEY, clean);
  } catch {
    // ignore
  }
}

export function clearLastSilmaError(): void {
  setLastSilmaError('');
}

export function getSilmaChunkWordTarget(mode?: SilmaChunkSizeMode): number {
  switch (mode) {
    case 'short':
      return 60;
    case 'long':
      return 200;
    default:
      return 120;
  }
}

export function computeSilmaTimeoutMs(wordCount: number): number {
  return Math.max(60000, Math.min(90000, 50000 + Math.max(0, wordCount) * 150));
}

interface DiscoveredSilmaSchema {
  apiName: string;
  refAudioDefault: Record<string, unknown> | null;
  refTextDefault: string;
  fetchedAt: number;
}

const schemaCache = new Map<string, DiscoveredSilmaSchema>();
const inFlightSilma = new Map<
  string,
  Promise<{ blob: Blob; fromCache: boolean; cacheKey: string }>
>();

async function buildSilmaCacheKey(
  config: SilmaTtsConfig,
  diacriticsMode: string,
  preparedText: string,
): Promise<string> {
  const normalized = [
    'silma_tts',
    config.mode,
    config.baseUrl.trim().replace(/\/+$/, ''),
    config.apiName.trim(),
    diacriticsMode,
    preparedText.trim(),
  ].join('|');

  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const buf = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(normalized),
    );
    return `silma_${Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')}`;
  }
  let h = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `silma_${(h >>> 0).toString(16)}_${normalized.length}`;
}

export async function discoverSilmaSchema(
  baseUrl: string,
  preferredApiName = '/do_inference',
  signal?: AbortSignal,
): Promise<DiscoveredSilmaSchema> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cached = schemaCache.get(cleanBase);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
    return cached;
  }

  const hfToken = getHfToken();
  const headers: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};

  for (const infoPath of ['/gradio_api/info', '/info']) {
    try {
      const res = await fetch(`${cleanBase}${infoPath}`, { headers, signal });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        named_endpoints?: Record<
          string,
          {
            parameters?: Array<{
              parameter_name?: string;
              parameter_default?: unknown;
            }>;
          }
        >;
      };
      const named = json?.named_endpoints || {};
      const epKey = named[preferredApiName]
        ? preferredApiName
        : named['/do_inference']
        ? '/do_inference'
        : Object.keys(named).find((k) => k !== '/lambda') || preferredApiName;

      const params = named[epKey]?.parameters || [];
      const refAudioParam = params.find((p) => p.parameter_name === 'ref_audio') || params[0];
      const refTextParam = params.find((p) => p.parameter_name === 'ref_text') || params[1];

      const discovered: DiscoveredSilmaSchema = {
        apiName: epKey,
        refAudioDefault:
          refAudioParam?.parameter_default && typeof refAudioParam.parameter_default === 'object'
            ? (refAudioParam.parameter_default as Record<string, unknown>)
            : null,
        refTextDefault:
          typeof refTextParam?.parameter_default === 'string'
            ? refTextParam.parameter_default
            : '',
        fetchedAt: Date.now(),
      };
      schemaCache.set(cleanBase, discovered);
      return discovered;
    } catch {
      // try next path
    }
  }

  return {
    apiName: preferredApiName || '/do_inference',
    refAudioDefault: null,
    refTextDefault: '',
    fetchedAt: Date.now(),
  };
}

function resolveAudioUrlFromOutput(cleanBase: string, output: unknown): string | null {
  if (!output) return null;
  if (typeof output === 'string') {
    if (/^(https?:\/\/|data:)/i.test(output)) return output;
    if (output.startsWith('/')) return `${cleanBase}/gradio_api/file=${output}`;
    return `${cleanBase}/gradio_api/file=${encodeURIComponent(output)}`;
  }
  if (typeof output === 'object') {
    const obj = output as { url?: string; path?: string; audio_url?: string };
    if (obj.url && /^https?:\/\//i.test(obj.url)) return obj.url;
    if (obj.audio_url && /^https?:\/\//i.test(obj.audio_url)) return obj.audio_url;
    if (obj.path) return `${cleanBase}/gradio_api/file=${obj.path}`;
  }
  return null;
}

/**
 * Parses Gradio 4/5 SSE stream text for `complete` or `error` events.
 */
export function parseGradioSseResponse(sseText: string): {
  status: 'complete' | 'error' | 'unknown';
  data?: unknown;
  errorMessage?: string;
} {
  const lines = sseText.split(/\r?\n/);
  let currentEvent = '';
  for (const line of lines) {
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      const payload = line.slice(5).trim();
      if (currentEvent === 'error') {
        return {
          status: 'error',
          errorMessage: payload || 'خطأ من خادم SILMA / Gradio.',
        };
      }
      if (currentEvent === 'complete') {
        try {
          const parsed = JSON.parse(payload);
          return { status: 'complete', data: parsed };
        } catch {
          return { status: 'complete', data: payload };
        }
      }
    }
  }
  return { status: 'unknown' };
}

export async function synthesizeSilmaAudio(params: {
  silmaConfig: SilmaTtsConfig;
  cloudPrepConfig?: Pick<
    CloudTtsConfig,
    'diacriticsMode' | 'normalizePunctuation' | 'pronunciationMap'
  >;
  text: string;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; fromCache: boolean; cacheKey: string }> {
  const { silmaConfig, cloudPrepConfig, text, signal } = params;
  const cleanBase = silmaConfig.baseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase || !/^https?:\/\//i.test(cleanBase)) {
    const err = new SilmaTtsError('unknown', 'عنوان خادم SILMA غير صالح.');
    setLastSilmaError(err.message);
    throw err;
  }

  const diacriticsMode = cloudPrepConfig?.diacriticsMode || 'keep';
  const preparedText = prepareTextForCloudTts(text, {
    diacriticsMode,
    normalizePunctuation: cloudPrepConfig?.normalizePunctuation !== false,
    pronunciationMap: cloudPrepConfig?.pronunciationMap || [],
  });

  const cacheKey = await buildSilmaCacheKey(silmaConfig, diacriticsMode, preparedText);
  const cached = await db.cloudAudioCache.get(cacheKey);
  if (cached?.blob && cached.blob.size > 0) {
    return { blob: cached.blob, fromCache: true, cacheKey };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const err = new SilmaTtsError(
      'network',
      'لا يوجد اتصال بالإنترنت · تحويل مؤقت لصوت الجهاز.',
    );
    setLastSilmaError(err.message);
    throw err;
  }

  const existing = inFlightSilma.get(cacheKey);
  if (existing) return existing;

  const timeoutMs = computeSilmaTimeoutMs(countWords(preparedText));
  const hfToken = getHfToken();
  const authHeaders: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};

  const runPromise = (async () => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      let audioBlob: Blob | null = null;

      if (silmaConfig.mode === 'custom_url') {
        const res = await fetch(cleanBase, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({ text: preparedText, gen_text: preparedText }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new SilmaTtsError(
            res.status === 429 ? 'quota' : 'unknown',
            res.status === 429
              ? 'تعذّر SILMA (حد الاستخدام 429)'
              : `تعذّر SILMA (HTTP ${res.status})`,
            res.status,
          );
        }
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('audio/') || ct.includes('octet-stream')) {
          audioBlob = await res.blob();
        } else {
          const json = (await res.json()) as { audio_url?: string; data?: string };
          const url = resolveAudioUrlFromOutput(cleanBase, json.audio_url || json.data);
          if (url) {
            const aRes = await fetch(url, { headers: authHeaders, signal: controller.signal });
            if (aRes.ok) audioBlob = await aRes.blob();
          }
        }
      } else {
        // Mode A: Hugging Face Space (Gradio 4/5 async call + SSE stream)
        const schema = await discoverSilmaSchema(
          cleanBase,
          silmaConfig.apiName || '/do_inference',
          controller.signal,
        );
        const apiNameClean = schema.apiName.startsWith('/')
          ? schema.apiName
          : `/${schema.apiName}`;

        const dataPayload: unknown[] = schema.refAudioDefault
          ? [schema.refAudioDefault, schema.refTextDefault, preparedText]
          : [preparedText];

        const callRes = await fetch(`${cleanBase}/gradio_api/call${apiNameClean}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({ data: dataPayload }),
          signal: controller.signal,
        });

        if (!callRes.ok) {
          if (callRes.status === 429) {
            throw new SilmaTtsError('quota', 'تعذّر SILMA (حد الاستخدام)', 429);
          }
          throw new SilmaTtsError(
            'unknown',
            `تعذّر SILMA (HTTP ${callRes.status})`,
            callRes.status,
          );
        }

        const callJson = (await callRes.json()) as { event_id?: string };
        if (!callJson.event_id) {
          throw new SilmaTtsError('unknown', 'لم يُعِد خادم SILMA معرّف المهمة (event_id).');
        }

        const sseRes = await fetch(
          `${cleanBase}/gradio_api/call${apiNameClean}/${encodeURIComponent(callJson.event_id)}`,
          { headers: authHeaders, signal: controller.signal },
        );
        if (!sseRes.ok) {
          throw new SilmaTtsError(
            sseRes.status === 429 ? 'quota' : 'unknown',
            sseRes.status === 429
              ? 'تعذّر SILMA (حد الاستخدام)'
              : `تعذّر SILMA (HTTP ${sseRes.status})`,
            sseRes.status,
          );
        }

        const sseText = await sseRes.text();
        const parsed = parseGradioSseResponse(sseText);
        if (parsed.status === 'error') {
          const isQuota = /quota|rate|gpu|limit|exceed/i.test(parsed.errorMessage || '');
          throw new SilmaTtsError(
            isQuota ? 'quota' : 'unknown',
            isQuota ? 'تعذّر SILMA (حد الاستخدام)' : `تعذّر SILMA (${parsed.errorMessage || 'خطأ'})`,
          );
        }

        const firstOutput = Array.isArray(parsed.data) ? parsed.data[0] : parsed.data;
        const audioUrl = resolveAudioUrlFromOutput(cleanBase, firstOutput);
        if (!audioUrl) {
          throw new SilmaTtsError('unknown', 'لم يُعِد خادم SILMA ملفاً صوتياً صالحاً.');
        }

        const aRes = await fetch(audioUrl, { headers: authHeaders, signal: controller.signal });
        if (!aRes.ok) {
          throw new SilmaTtsError('unknown', `تعذّر تنزيل صوت SILMA (HTTP ${aRes.status}).`);
        }
        audioBlob = await aRes.blob();
      }

      if (!audioBlob || audioBlob.size === 0) {
        throw new SilmaTtsError('unknown', 'ملف صوت SILMA المستلم فارغ.');
      }

      clearLastSilmaError();
      void db.cloudAudioCache.put({
        key: cacheKey,
        blob: audioBlob,
        mimeType: audioBlob.type || 'audio/wav',
        sizeBytes: audioBlob.size,
        createdAt: Date.now(),
      });

      return { blob: audioBlob, fromCache: false, cacheKey };
    } catch (err) {
      if (err instanceof SilmaTtsError) {
        setLastSilmaError(err.message);
        throw err;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        const te = new SilmaTtsError('timeout', 'تعذّر SILMA (انتظار/مهلة الخادم)');
        setLastSilmaError(te.message);
        throw te;
      }
      const ne = new SilmaTtsError('network', 'تعذّر SILMA (لا يوجد اتصال بالخادم)');
      setLastSilmaError(ne.message);
      throw ne;
    } finally {
      window.clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onExternalAbort);
      inFlightSilma.delete(cacheKey);
    }
  })();

  inFlightSilma.set(cacheKey, runPromise);
  return runPromise;
}
