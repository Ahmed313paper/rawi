import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Play, Plus, Trash2 } from 'lucide-react';
import type {
  AppSettings,
  CloudChunkSizeMode,
  CloudDiacriticsMode,
  CloudProviderPreset,
  PronunciationRule,
} from '../types/rawi';
import { clearCloudAudioCache, getCloudCacheStats } from '../lib/db/database';
import {
  clearLastCloudError,
  getLastCloudError,
  synthesizeCloudAudio,
} from '../lib/tts/cloudTtsClient';
import {
  GEMINI_MODEL_OPTIONS,
  STYLE_PRESETS,
} from '../lib/tts/cloudTextPrep';
import {
  clearCloudApiKey,
  getCloudApiKey,
  maskApiKey,
  setCloudApiKey,
} from '../lib/tts/secretStore';
import { formatBytes } from '../lib/text/direction';
import { CloudUsageCard } from './CloudUsageCard';

interface CloudByokPanelProps {
  settings: AppSettings;
  sampleText: string;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onNotify: (msg: string) => void;
}

const PRESET_DEFAULTS: Record<
  CloudProviderPreset,
  { baseUrl: string; modelId: string; voiceId: string; label: string }
> = {
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com',
    modelId: 'gemini-3.8-flash-tts',
    voiceId: 'Kore',
    label: 'Google Gemini TTS (Native)',
  },
  openai: {
    baseUrl: 'https://api.openai.com',
    modelId: 'tts-1',
    voiceId: 'alloy',
    label: 'OpenAI-compatible (/v1/audio/speech)',
  },
  elevenlabs: {
    baseUrl: 'https://api.elevenlabs.io',
    modelId: 'eleven_multilingual_v2',
    voiceId: 'EXAVITQu4vr4xnSDxMaL',
    label: 'ElevenLabs',
  },
  custom: {
    baseUrl: '',
    modelId: '',
    voiceId: '',
    label: 'Custom Endpoint',
  },
};

const GEMINI_VOICES = [
  'Kore',
  'Puck',
  'Charon',
  'Fenrir',
  'Aoede',
  'Achernar',
  'Sulafat',
  'Leda',
  'Zephyr',
  'Orus',
];

export const CloudByokPanel: React.FC<CloudByokPanelProps> = ({
  settings,
  sampleText,
  onUpdateSettings,
  onNotify,
}) => {
  const [savedKey, setSavedKey] = useState<string>(() => getCloudApiKey());
  const [draftKey, setDraftKey] = useState<string>('');
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testStatus, setTestStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [cacheStats, setCacheStats] = useState<{ bytes: number; count: number }>({
    bytes: 0,
    count: 0,
  });
  const [lastError, setLastError] = useState<string>(() => getLastCloudError());
  const [usageRefreshKey, setUsageRefreshKey] = useState(0);

  // Pronunciation dictionary input drafts
  const [ruleSource, setRuleSource] = useState('');
  const [ruleTarget, setRuleTarget] = useState('');

  const refreshCache = async () => {
    const stats = await getCloudCacheStats();
    setCacheStats(stats);
  };

  useEffect(() => {
    void refreshCache();
  }, []);

  const cfg = settings.cloudConfig;
  const isGemini = cfg.preset === 'gemini';
  const pronunciationMap: PronunciationRule[] = cfg.pronunciationMap || [];

  const handlePresetChange = (preset: CloudProviderPreset) => {
    const defaults = PRESET_DEFAULTS[preset];
    void onUpdateSettings({
      cloudConfig: {
        ...cfg,
        preset,
        baseUrl: defaults.baseUrl,
        modelId: defaults.modelId,
        voiceId: defaults.voiceId,
        style:
          preset === 'gemini'
            ? cfg.style || STYLE_PRESETS[0].prompt
            : '',
      },
    });
    setTestStatus(null);
  };

  const handleSaveKey = () => {
    const trimmed = draftKey.replace(/[\r\n]/g, '').trim();
    if (!trimmed) {
      onNotify('يرجى إدخال مفتاح API أولاً.');
      return;
    }
    setCloudApiKey(trimmed);
    setSavedKey(trimmed);
    setDraftKey('');
    setTestStatus(null);
    onNotify('تم حفظ مفتاح API محلياً على هذا الجهاز.');
  };

  const handleDeleteKey = () => {
    clearCloudApiKey();
    setSavedKey('');
    setDraftKey('');
    setTestStatus(null);
    onNotify('تم حذف مفتاح API من الجهاز.');
  };

  const handleAddRule = () => {
    const src = ruleSource.trim();
    const tgt = ruleTarget.trim();
    if (!src || !tgt) {
      onNotify('أدخل الكلمة الأصلية والنطق المطلوب.');
      return;
    }
    const next: PronunciationRule[] = [
      ...pronunciationMap,
      { id: `pr_${Date.now()}`, source: src, target: tgt },
    ];
    void onUpdateSettings({
      cloudConfig: { ...cfg, pronunciationMap: next },
    });
    setRuleSource('');
    setRuleTarget('');
  };

  const handleDeleteRule = (id: string) => {
    const next = pronunciationMap.filter((r) => r.id !== id);
    void onUpdateSettings({
      cloudConfig: { ...cfg, pronunciationMap: next },
    });
  };

  const handleTestVoice = async () => {
    const keyToUse = (draftKey.trim() || savedKey).replace(/[\r\n]/g, '').trim();
    if (!keyToUse) {
      setTestStatus({
        ok: false,
        message: 'يرجى إدخال وحفظ مفتاح API أولاً قبل التجربة.',
      });
      return;
    }
    setTesting(true);
    setTestStatus(null);
    try {
      const { blob, fromCache } = await synthesizeCloudAudio({
        config: cfg,
        apiKey: keyToUse,
        text: sampleText,
        rate: settings.ttsRate,
      });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = Math.max(0.6, Math.min(2.0, settings.ttsRate));
      audio.addEventListener('ended', () => URL.revokeObjectURL(url), {
        once: true,
      });
      audio.addEventListener('error', () => URL.revokeObjectURL(url), {
        once: true,
      });
      await audio.play();
      setTestStatus({
        ok: true,
        message: fromCache
          ? 'نجحت التجربة (من الذاكرة المؤقتة المحلية دون استهلاك رصيد).'
          : 'نجحت التجربة وتم تشغيل الصوت وحفظه مؤقتاً على الجهاز.',
      });
      await refreshCache();
      setLastError('');
      setUsageRefreshKey((k) => k + 1);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'تعذّر الاتصال بالراوي السحابي.';
      setTestStatus({ ok: false, message: msg });
      setLastError(getLastCloudError() || msg);
      setUsageRefreshKey((k) => k + 1);
    } finally {
      setTesting(false);
    }
  };

  const handleClearCache = async () => {
    await clearCloudAudioCache();
    await refreshCache();
    onNotify('تم مسح ذاكرة الصوت المؤقتة.');
  };

  return (
    <section
      className="flex flex-col gap-4 rounded-3xl p-5"
      style={{
        backgroundColor: 'var(--rawi-surface)',
        border: '1px solid var(--rawi-border)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">إعدادات الراوي السحابي (BYOK)</h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
            تُرسل الفقرات مباشرةً من جهازك إلى المزوّد المختار فقط أثناء تفعيل هذا المحرّك.
          </p>
        </div>
        <KeyRound size={18} style={{ color: 'var(--rawi-primary)' }} />
      </div>

      {/* Provider Preset */}
      <div>
        <label
          htmlFor="rawi-cloud-preset"
          className="mb-1.5 block text-xs font-semibold"
          style={{ color: 'var(--rawi-text-soft)' }}
        >
          مزوّد الخدمة
        </label>
        <select
          id="rawi-cloud-preset"
          value={cfg.preset}
          onChange={(e) => handlePresetChange(e.target.value as CloudProviderPreset)}
          dir="ltr"
          className="font-mono-ltr h-11 w-full rounded-xl px-3 text-xs outline-none"
          style={{
            backgroundColor: 'var(--rawi-surface-2)',
            color: 'var(--rawi-text)',
          }}
        >
          <option value="gemini">{PRESET_DEFAULTS.gemini.label}</option>
          <option value="openai">{PRESET_DEFAULTS.openai.label}</option>
          <option value="elevenlabs">{PRESET_DEFAULTS.elevenlabs.label}</option>
          <option value="custom">{PRESET_DEFAULTS.custom.label}</option>
        </select>
      </div>

      {/* Base URL */}
      <div>
        <label
          htmlFor="rawi-cloud-baseurl"
          className="mb-1.5 block text-xs font-semibold"
          style={{ color: 'var(--rawi-text-soft)' }}
        >
          عنوان الخادم (Base URL)
        </label>
        <input
          id="rawi-cloud-baseurl"
          type="url"
          dir="ltr"
          translate="no"
          placeholder={PRESET_DEFAULTS[cfg.preset].baseUrl || 'https://...'}
          value={cfg.baseUrl}
          onChange={(e) =>
            void onUpdateSettings({
              cloudConfig: { ...cfg, baseUrl: e.target.value },
            })
          }
          className="font-mono-ltr h-11 w-full rounded-xl px-3 text-xs outline-none"
          style={{
            backgroundColor: 'var(--rawi-surface-2)',
            color: 'var(--rawi-text)',
          }}
        />
      </div>

      {/* Model & Voice IDs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="rawi-cloud-model"
            className="mb-1.5 block text-xs font-semibold"
            style={{ color: 'var(--rawi-text-soft)' }}
          >
            المعرّف النموذجي (Model ID)
          </label>
          <input
            id="rawi-cloud-model"
            type="text"
            dir="ltr"
            translate="no"
            placeholder={PRESET_DEFAULTS[cfg.preset].modelId || 'model-id'}
            value={cfg.modelId}
            onChange={(e) =>
              void onUpdateSettings({
                cloudConfig: { ...cfg, modelId: e.target.value },
              })
            }
            className="font-mono-ltr h-11 w-full rounded-xl px-3 text-xs outline-none"
            style={{
              backgroundColor: 'var(--rawi-surface-2)',
              color: 'var(--rawi-text)',
            }}
          />
          {isGemini && (
            <div dir="ltr" className="mt-2 flex flex-wrap gap-1.5">
              {GEMINI_MODEL_OPTIONS.map((m) => {
                const active = cfg.modelId.trim() === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    translate="no"
                    onClick={() =>
                      void onUpdateSettings({
                        cloudConfig: { ...cfg, modelId: m.id },
                      })
                    }
                    className="font-mono-ltr rounded-full px-2.5 py-1 text-[10px] font-semibold"
                    style={{
                      backgroundColor: active
                        ? 'var(--rawi-accent-tint)'
                        : 'var(--rawi-surface-2)',
                      color: active
                        ? 'var(--rawi-primary)'
                        : 'var(--rawi-text-muted)',
                    }}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor="rawi-cloud-voice"
            className="mb-1.5 block text-xs font-semibold"
            style={{ color: 'var(--rawi-text-soft)' }}
          >
            معرّف الصوت (Voice ID)
          </label>
          <input
            id="rawi-cloud-voice"
            type="text"
            dir="ltr"
            translate="no"
            placeholder={PRESET_DEFAULTS[cfg.preset].voiceId || 'voice-id'}
            value={cfg.voiceId}
            onChange={(e) =>
              void onUpdateSettings({
                cloudConfig: { ...cfg, voiceId: e.target.value },
              })
            }
            className="font-mono-ltr h-11 w-full rounded-xl px-3 text-xs outline-none"
            style={{
              backgroundColor: 'var(--rawi-surface-2)',
              color: 'var(--rawi-text)',
            }}
          />
          {isGemini && (
            <div dir="ltr" className="mt-2 flex flex-wrap gap-1.5">
              {GEMINI_VOICES.map((v) => {
                const active = cfg.voiceId.trim() === v;
                return (
                  <button
                    key={v}
                    type="button"
                    translate="no"
                    onClick={() =>
                      void onUpdateSettings({
                        cloudConfig: { ...cfg, voiceId: v },
                      })
                    }
                    className="font-mono-ltr rounded-full px-2.5 py-1 text-[10px] font-semibold"
                    style={{
                      backgroundColor: active
                        ? 'var(--rawi-accent-tint)'
                        : 'var(--rawi-surface-2)',
                      color: active
                        ? 'var(--rawi-primary)'
                        : 'var(--rawi-text-muted)',
                    }}
                  >
                    {v}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Style Presets & Free Text (Gemini 3.8*) */}
      {isGemini && (
        <div className="flex flex-col gap-2">
          <label
            htmlFor="rawi-cloud-style"
            className="text-xs font-semibold"
            style={{ color: 'var(--rawi-text-soft)' }}
          >
            أسلوب/نبرة الإلقاء (اختياري)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {STYLE_PRESETS.map((preset) => {
              const active = (cfg.style || '').trim() === preset.prompt;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    void onUpdateSettings({
                      cloudConfig: { ...cfg, style: preset.prompt },
                    })
                  }
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{
                    backgroundColor: active
                      ? 'var(--rawi-accent-tint)'
                      : 'var(--rawi-surface-2)',
                    color: active
                      ? 'var(--rawi-primary)'
                      : 'var(--rawi-text-muted)',
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <input
            id="rawi-cloud-style"
            type="text"
            dir="ltr"
            placeholder="Deep, calm dark fantasy audiobook narrator..."
            value={cfg.style || ''}
            onChange={(e) =>
              void onUpdateSettings({
                cloudConfig: { ...cfg, style: e.target.value },
              })
            }
            className="font-mono-ltr h-11 w-full rounded-xl px-3 text-xs outline-none"
            style={{
              backgroundColor: 'var(--rawi-surface-2)',
              color: 'var(--rawi-text)',
            }}
          />
          <p className="text-[11px]" style={{ color: 'var(--rawi-text-soft)' }}>
            يُرسل مع نماذج{' '}
            <span dir="ltr" translate="no" className="font-mono-ltr">
              gemini-3.8-*
            </span>{' '}
            فقط.
          </p>
        </div>
      )}

      {/* Chunk Size & Auto 429 Model Fallback */}
      <div
        className="flex flex-col gap-3 rounded-2xl p-3.5"
        style={{ backgroundColor: 'var(--rawi-surface-2)' }}
      >
        <div>
          <p className="mb-2 text-xs font-bold">حجم المقطع السحابي</p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {(
              [
                { id: 'short', label: 'قصير (بدء سريع · ~80 كلمة)' },
                { id: 'balanced', label: 'متوازن (موصى به · ~200 كلمة)' },
                { id: 'economy', label: 'اقتصادي (توفير الرصيد · ~350 كلمة)' },
              ] as Array<{ id: CloudChunkSizeMode; label: string }>
            ).map((opt) => {
              const active = (cfg.chunkSizeMode || 'balanced') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    void onUpdateSettings({
                      cloudConfig: { ...cfg, chunkSizeMode: opt.id },
                    })
                  }
                  className="rounded-xl px-2.5 py-2 text-[11px] font-semibold"
                  style={{
                    backgroundColor: active
                      ? 'var(--rawi-primary)'
                      : 'var(--rawi-surface)',
                    color: active
                      ? 'var(--rawi-on-primary)'
                      : 'var(--rawi-text-muted)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {isGemini && (
          <button
            type="button"
            onClick={() =>
              void onUpdateSettings({
                cloudConfig: {
                  ...cfg,
                  autoModelFallbackOn429: cfg.autoModelFallbackOn429 === false,
                },
              })
            }
            className="flex items-center justify-between gap-2 border-t pt-2.5 text-right"
            style={{ borderColor: 'var(--rawi-border)' }}
          >
            <div>
              <p className="text-xs font-bold">
                التبديل التلقائي لنموذج اقتصادي عند 429
              </p>
              <p className="text-[11px]" style={{ color: 'var(--rawi-text-muted)' }}>
                ينتقل بسلاسة إلى Flash-Lite ثم 3.1-Preview ثم صوت الجهاز
              </p>
            </div>
            <span
              className="shrink-0 text-xs font-bold"
              style={{
                color:
                  cfg.autoModelFallbackOn429 !== false
                    ? 'var(--rawi-primary)'
                    : 'var(--rawi-text-soft)',
              }}
            >
              {cfg.autoModelFallbackOn429 !== false ? 'مفعّل' : 'متوقف'}
            </span>
          </button>
        )}
      </div>

      {/* Non-Destructive Text Prep: Diacritics, Punctuation, Pronunciation Dictionary */}
      <div
        className="flex flex-col gap-3 rounded-2xl p-3.5"
        style={{ backgroundColor: 'var(--rawi-surface-2)' }}
      >
        <p className="text-xs font-bold">تجهيز النص عند الإرسال (غير مُدمّر)</p>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {(
            [
              { id: 'keep', label: 'إبقاء تشكيل النص كما هو (موصى به)' },
              { id: 'strip', label: 'إزالة التشكيل عند الإرسال' },
            ] as Array<{ id: CloudDiacriticsMode; label: string }>
          ).map((opt) => {
            const active = (cfg.diacriticsMode || 'keep') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  void onUpdateSettings({
                    cloudConfig: { ...cfg, diacriticsMode: opt.id },
                  })
                }
                className="rounded-xl px-2.5 py-2 text-[11px] font-semibold"
                style={{
                  backgroundColor: active
                    ? 'var(--rawi-accent-tint)'
                    : 'var(--rawi-surface)',
                  color: active ? 'var(--rawi-primary)' : 'var(--rawi-text-muted)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() =>
            void onUpdateSettings({
              cloudConfig: {
                ...cfg,
                normalizePunctuation: cfg.normalizePunctuation === false,
              },
            })
          }
          className="flex items-center justify-between gap-2 text-right text-xs"
        >
          <span>تطبيع علامات الترقيم (…. / !!! / ؟؟؟)</span>
          <span
            className="font-bold"
            style={{
              color:
                cfg.normalizePunctuation !== false
                  ? 'var(--rawi-primary)'
                  : 'var(--rawi-text-soft)',
            }}
          >
            {cfg.normalizePunctuation !== false ? 'مفعّل' : 'متوقف'}
          </span>
        </button>

        {/* Pronunciation Map */}
        <div className="border-t pt-2.5" style={{ borderColor: 'var(--rawi-border)' }}>
          <p className="mb-2 text-[11px] font-bold">قاموس نطق الأسماء (محلي)</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              placeholder="الكلمة في الرواية"
              value={ruleSource}
              onChange={(e) => setRuleSource(e.target.value)}
              className="h-9 min-w-[110px] flex-1 rounded-xl px-2.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--rawi-surface)',
                color: 'var(--rawi-text)',
              }}
            />
            <input
              type="text"
              placeholder="النطق المُرسَل"
              value={ruleTarget}
              onChange={(e) => setRuleTarget(e.target.value)}
              className="h-9 min-w-[110px] flex-1 rounded-xl px-2.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--rawi-surface)',
                color: 'var(--rawi-text)',
              }}
            />
            <button
              type="button"
              onClick={handleAddRule}
              aria-label="إضافة قاعدة نطق"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--rawi-primary)',
                color: 'var(--rawi-on-primary)',
              }}
            >
              <Plus size={16} />
            </button>
          </div>
          {pronunciationMap.length > 0 && (
            <div className="mt-2 flex flex-col gap-1">
              {pronunciationMap.map((rule) => (
                <div
                  key={rule.id}
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
                  style={{ backgroundColor: 'var(--rawi-surface)' }}
                >
                  <span className="truncate">
                    {rule.source} → <span className="font-bold">{rule.target}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteRule(rule.id)}
                    aria-label={`حذف قاعدة ${rule.source}`}
                    style={{ color: 'var(--rawi-danger)' }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* API Key — clean stacked RTL layout */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="rawi-cloud-apikey"
            className="text-xs font-semibold"
            style={{ color: 'var(--rawi-text-soft)' }}
          >
            مفتاح API (محلي فقط · مستبعد من النسخ الاحتياطي)
          </label>
          {savedKey && (
            <span
              dir="ltr"
              translate="no"
              className="font-mono-ltr rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--rawi-accent-tint)',
                color: 'var(--rawi-primary)',
              }}
            >
              {maskApiKey(savedKey)}
            </span>
          )}
        </div>

        <div className="relative w-full" dir="ltr">
          <input
            id="rawi-cloud-apikey"
            type={showKey ? 'text' : 'password'}
            dir="ltr"
            translate="no"
            autoComplete="off"
            placeholder={
              savedKey
                ? 'Paste a new API key to replace...'
                : isGemini
                ? 'AQ... or AIza...'
                : 'sk-...'
            }
            value={draftKey}
            onChange={(e) => setDraftKey(e.target.value)}
            className="font-mono-ltr h-11 w-full rounded-xl pr-11 pl-3 text-xs outline-none"
            style={{
              backgroundColor: 'var(--rawi-surface-2)',
              color: 'var(--rawi-text)',
            }}
          />
          <button
            type="button"
            onClick={() => setShowKey((s) => !s)}
            aria-label={showKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
            className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg"
            style={{ color: 'var(--rawi-text-muted)' }}
          >
            {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSaveKey}
            className="min-h-[42px] flex-1 rounded-xl px-4 text-xs font-bold"
            style={{
              backgroundColor: 'var(--rawi-primary)',
              color: 'var(--rawi-on-primary)',
            }}
          >
            حفظ المفتاح
          </button>
          {savedKey && (
            <button
              type="button"
              onClick={handleDeleteKey}
              aria-label="حذف المفتاح"
              className="flex min-h-[42px] min-w-[44px] shrink-0 items-center justify-center rounded-xl px-3"
              style={{
                backgroundColor: 'var(--rawi-danger-bg)',
                color: 'var(--rawi-danger)',
              }}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Test Cloud Voice */}
      <button
        type="button"
        onClick={() => void handleTestVoice()}
        disabled={testing}
        className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-60"
        style={{
          backgroundColor: 'var(--rawi-accent-tint)',
          color: 'var(--rawi-primary)',
        }}
      >
        {testing ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
        <span>{testing ? 'جارٍ التجربة...' : 'تجربة الصوت السحابي'}</span>
      </button>

      {testStatus && (
        <p
          className="rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
          style={{
            backgroundColor: testStatus.ok
              ? 'var(--rawi-accent-tint)'
              : 'var(--rawi-danger-bg)',
            color: testStatus.ok ? 'var(--rawi-primary)' : 'var(--rawi-danger)',
          }}
        >
          {testStatus.message}
        </p>
      )}

      {/* Last Error Diagnostic */}
      {lastError && (
        <div
          className="flex items-start justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--rawi-warning-bg)',
            color: 'var(--rawi-warning)',
          }}
        >
          <p className="min-w-0 flex-1 leading-relaxed">
            <span className="font-bold">آخر خطأ: </span>
            {lastError}
          </p>
          <button
            type="button"
            onClick={() => {
              clearLastCloudError();
              setLastError('');
            }}
            className="shrink-0 text-[11px] font-bold underline"
          >
            مسح
          </button>
        </div>
      )}

      {/* Local Token, RPD & Estimated Cost Counter */}
      <CloudUsageCard refreshKey={usageRefreshKey} onNotify={onNotify} />

      {/* Local Cloud Audio Cache */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
        style={{ borderColor: 'var(--rawi-border)' }}
      >
        <div className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
          ذاكرة الصوت المؤقتة:{' '}
          <span dir="ltr" translate="no" className="font-mono-ltr font-semibold">
            {formatBytes(cacheStats.bytes)}
          </span>{' '}
          ({cacheStats.count} مقطع)
        </div>
        <button
          type="button"
          onClick={() => void handleClearCache()}
          className="rounded-xl px-3 py-1.5 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--rawi-surface-2)',
            color: 'var(--rawi-text)',
          }}
        >
          مسح ذاكرة الصوت المؤقتة
        </button>
      </div>
    </section>
  );
};
