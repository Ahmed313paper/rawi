import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Play, Trash2 } from 'lucide-react';
import type { AppSettings, CloudProviderPreset } from '../types/rawi';
import { clearCloudAudioCache, getCloudCacheStats } from '../lib/db/database';
import { synthesizeCloudAudio } from '../lib/tts/cloudTtsClient';
import {
  clearCloudApiKey,
  getCloudApiKey,
  maskApiKey,
  setCloudApiKey,
} from '../lib/tts/secretStore';
import { formatBytes } from '../lib/text/direction';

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

  const refreshCache = async () => {
    const stats = await getCloudCacheStats();
    setCacheStats(stats);
  };

  useEffect(() => {
    void refreshCache();
  }, []);

  const cfg = settings.cloudConfig;

  const handlePresetChange = (preset: CloudProviderPreset) => {
    const defaults = PRESET_DEFAULTS[preset];
    void onUpdateSettings({
      cloudConfig: {
        preset,
        baseUrl: defaults.baseUrl,
        modelId: defaults.modelId,
        voiceId: defaults.voiceId,
      },
    });
    setTestStatus(null);
  };

  const handleSaveKey = () => {
    if (!draftKey.trim()) {
      onNotify('يرجى إدخال مفتاح API أولاً.');
      return;
    }
    setCloudApiKey(draftKey.trim());
    setSavedKey(draftKey.trim());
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

  const handleTestVoice = async () => {
    const keyToUse = draftKey.trim() || savedKey;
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
    } catch (err) {
      setTestStatus({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'تعذّر الاتصال بالراوي السحابي.',
      });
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
          placeholder="https://api.openai.com"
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
            placeholder="tts-1"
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
            placeholder="alloy"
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
        </div>
      </div>

      {/* API Key (isolated secret store, never exported in JSON backup) */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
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
              className="font-mono-ltr text-[11px] font-semibold"
              style={{ color: 'var(--rawi-primary)' }}
            >
              {maskApiKey(savedKey)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              id="rawi-cloud-apikey"
              type={showKey ? 'text' : 'password'}
              dir="ltr"
              translate="no"
              autoComplete="off"
              placeholder={savedKey ? 'أدخل مفتاحاً جديداً للاستبدال' : 'sk-...'}
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              className="font-mono-ltr h-11 w-full rounded-xl pr-10 pl-3 text-xs outline-none"
              style={{
                backgroundColor: 'var(--rawi-surface-2)',
                color: 'var(--rawi-text)',
              }}
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              aria-label={showKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
              className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg"
              style={{ color: 'var(--rawi-text-muted)' }}
            >
              {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <button
            type="button"
            onClick={handleSaveKey}
            className="min-h-[44px] shrink-0 rounded-xl px-3.5 text-xs font-bold"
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
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl"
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
