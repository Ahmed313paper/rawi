/**
 * Local Token, Request (RPD), Cache Savings & Estimated Cost Tracker
 *
 * Persisted locally in `localStorage` (`rawi_cloud_usage_v1`) broken down by:
 * - Local Date (`YYYY-MM-DD`)
 * - Month (`YYYY-MM`)
 * - All-Time
 * - Model ID
 *
 * Never stores API keys or novel text. All numbers are local estimates;
 * official billing and quotas live in Google AI Studio.
 */

export type UsageScope = 'today' | 'month' | 'all';

export interface ModelUsageBucket {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  inputEstimated: boolean;
  outputEstimated: boolean;
  cacheHits: number;
  savedInputTokens: number;
  savedOutputTokens: number;
  hits429: number;
}

interface UsageStoreData {
  byDay: Record<string, Record<string, ModelUsageBucket>>;
  byMonth: Record<string, Record<string, ModelUsageBucket>>;
  allTime: Record<string, ModelUsageBucket>;
}

const STORAGE_KEY = 'rawi_cloud_usage_v1';

function emptyBucket(): ModelUsageBucket {
  return {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    inputEstimated: false,
    outputEstimated: false,
    cacheHits: 0,
    savedInputTokens: 0,
    savedOutputTokens: 0,
    hits429: 0,
  };
}

function emptyStore(): UsageStoreData {
  return { byDay: {}, byMonth: {}, allTime: {} };
}

function getLocalDateKeys(date = new Date()): { day: string; month: string } {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return { day: `${y}-${m}-${d}`, month: `${y}-${m}` };
}

function readStore(): UsageStoreData {
  if (typeof window === 'undefined' || !window.localStorage) return emptyStore();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<UsageStoreData>;
    return {
      byDay: parsed.byDay && typeof parsed.byDay === 'object' ? parsed.byDay : {},
      byMonth: parsed.byMonth && typeof parsed.byMonth === 'object' ? parsed.byMonth : {},
      allTime: parsed.allTime && typeof parsed.allTime === 'object' ? parsed.allTime : {},
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(store: UsageStoreData): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Rough token estimate for Arabic/mixed text when `usageMetadata.promptTokenCount` is absent.
 */
export function estimateTextTokens(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  // Arabic words average ~1.8–2.2 tokens; chars/2.8 is a balanced local heuristic
  return Math.max(1, Math.round(clean.length / 2.8));
}

/**
 * Date-aware rate table (USD per 1M tokens) switching automatically on 2027-01-01.
 */
export function getModelRatesPerMillion(
  modelId: string,
  dayKey = getLocalDateKeys().day,
): { inputPerM: number; audioOutputPerM: number } {
  const is2027OrLater = dayKey >= '2027-01-01';
  const m = modelId.toLowerCase();

  if (m.includes('lite')) {
    return is2027OrLater
      ? { inputPerM: 1.0, audioOutputPerM: 12.0 }
      : { inputPerM: 0.5, audioOutputPerM: 6.0 };
  }

  // Default Gemini Flash TTS pricing
  return is2027OrLater
    ? { inputPerM: 1.0, audioOutputPerM: 18.0 }
    : { inputPerM: 0.5, audioOutputPerM: 9.0 };
}

export function estimateBucketCostUsd(
  modelId: string,
  bucket: ModelUsageBucket,
  dayKey = getLocalDateKeys().day,
): number {
  const rates = getModelRatesPerMillion(modelId, dayKey);
  return (
    (bucket.inputTokens / 1_000_000) * rates.inputPerM +
    (bucket.outputTokens / 1_000_000) * rates.audioOutputPerM
  );
}

function applyDelta(
  map: Record<string, ModelUsageBucket>,
  modelId: string,
  delta: {
    requests?: number;
    inputTokens?: number;
    outputTokens?: number;
    inputEstimated?: boolean;
    outputEstimated?: boolean;
    cacheHits?: number;
    savedInputTokens?: number;
    savedOutputTokens?: number;
    hits429?: number;
  },
): void {
  const b = map[modelId] || emptyBucket();
  b.requests += delta.requests || 0;
  b.inputTokens += delta.inputTokens || 0;
  b.outputTokens += delta.outputTokens || 0;
  if (delta.inputEstimated) b.inputEstimated = true;
  if (delta.outputEstimated) b.outputEstimated = true;
  b.cacheHits += delta.cacheHits || 0;
  b.savedInputTokens += delta.savedInputTokens || 0;
  b.savedOutputTokens += delta.savedOutputTokens || 0;
  b.hits429 += delta.hits429 || 0;
  map[modelId] = b;
}

export function recordCloudUsage(event: {
  modelId: string;
  inputTokens?: number;
  outputTokens?: number;
  inputEstimated?: boolean;
  outputEstimated?: boolean;
  cacheHit?: boolean;
  hit429?: boolean;
}): void {
  const modelKey = (event.modelId || 'unknown').trim();
  const { day, month } = getLocalDateKeys();
  const store = readStore();

  store.byDay[day] = store.byDay[day] || {};
  store.byMonth[month] = store.byMonth[month] || {};

  const delta = event.hit429
    ? { hits429: 1 }
    : event.cacheHit
    ? {
        cacheHits: 1,
        savedInputTokens: event.inputTokens || 0,
        savedOutputTokens: event.outputTokens || 0,
      }
    : {
        requests: 1,
        inputTokens: event.inputTokens || 0,
        outputTokens: event.outputTokens || 0,
        inputEstimated: event.inputEstimated,
        outputEstimated: event.outputEstimated,
      };

  applyDelta(store.byDay[day], modelKey, delta);
  applyDelta(store.byMonth[month], modelKey, delta);
  applyDelta(store.allTime, modelKey, delta);

  writeStore(store);
}

export interface UsageSummaryRow {
  modelId: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimated: boolean;
  cacheHits: number;
  savedTokens: number;
  hits429: number;
  estimatedCostUsd: number;
}

export interface UsageSummary {
  scope: UsageScope;
  rows: UsageSummaryRow[];
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  totalCacheHits: number;
  totalSavedTokens: number;
  totalHits429: number;
  totalEstimatedCostUsd: number;
  anyEstimated: boolean;
}

export function getUsageSummary(scope: UsageScope): UsageSummary {
  const { day, month } = getLocalDateKeys();
  const store = readStore();
  const rawMap =
    scope === 'today'
      ? store.byDay[day] || {}
      : scope === 'month'
      ? store.byMonth[month] || {}
      : store.allTime || {};

  const rows: UsageSummaryRow[] = Object.entries(rawMap).map(([modelId, b]) => ({
    modelId,
    requests: b.requests,
    inputTokens: b.inputTokens,
    outputTokens: b.outputTokens,
    totalTokens: b.inputTokens + b.outputTokens,
    estimated: b.inputEstimated || b.outputEstimated,
    cacheHits: b.cacheHits,
    savedTokens: b.savedInputTokens + b.savedOutputTokens,
    hits429: b.hits429,
    estimatedCostUsd: estimateBucketCostUsd(modelId, b, day),
  }));

  rows.sort((a, b) => b.totalTokens - a.totalTokens);

  return {
    scope,
    rows,
    totalRequests: rows.reduce((s, r) => s + r.requests, 0),
    totalInputTokens: rows.reduce((s, r) => s + r.inputTokens, 0),
    totalOutputTokens: rows.reduce((s, r) => s + r.outputTokens, 0),
    totalTokens: rows.reduce((s, r) => s + r.totalTokens, 0),
    totalCacheHits: rows.reduce((s, r) => s + r.cacheHits, 0),
    totalSavedTokens: rows.reduce((s, r) => s + r.savedTokens, 0),
    totalHits429: rows.reduce((s, r) => s + r.hits429, 0),
    totalEstimatedCostUsd: rows.reduce((s, r) => s + r.estimatedCostUsd, 0),
    anyEstimated: rows.some((r) => r.estimated),
  };
}

export function resetUsageStats(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
