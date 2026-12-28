import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, Play, Sparkles, Trash2 } from 'lucide-react';
import type { AppSettings, SilmaChunkSizeMode, SilmaMode } from '../types/rawi';
import {
  clearLastSilmaError,
  getLastSilmaError,
  synthesizeSilmaAudio,
} from '../lib/tts/silmaTtsClient';
import {
  clearHfToken,
  getHfToken,
  maskApiKey,
  setHfToken,
} from '../lib/tts/secretStore';

interface SilmaAdvancedPanelProps {
  settings: AppSettings;
  sampleText: string;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SilmaAdvancedPanel: React.FC<SilmaAdvancedPanelProps> = ({
  settings,
  sampleText,
  onUpdateSettings,
  onNotify,
}) => {
  const cfg = settings.silmaConfig;
  const [savedToken, setSavedToken] = useState<string>(() => getHfToken());
  const [draftToken, setDraftToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [lastError, setLastError] = useState(() => getLastSilmaError());

  const handleSaveToken = () => {
    const clean = draftToken.replace(/[\r\n]/g, '').trim();
    if (!clean) return;
    setHfToken(clean);
    setSavedToken(clean);
    setDraftToken('');
    onNotify('تم حفظ رمز Hugging Face محلياً (مستبعد من النسخ الاحتياطي).');
  };

  const handleDeleteToken = () => {
    clearHfToken();
    setSavedToken('');
    setDraftToken('');
    onNotify('تم حذف رمز Hugging Face.');
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const { blob, fromCache } = await synthesizeSilmaAudio({
        silmaConfig: cfg,
        cloudPrepConfig: settings.cloudConfig,
        text: sampleText,
      });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = Math.max(0.6, Math.min(2.0, settings.ttsRate));
      audio.addEventListener('ended', () => URL.revokeObjectURL(url), { once: true });
      audio.addEventListener('error', () => URL.revokeObjectURL(url), { once: true });
      await audio.play();
      setTestResult({
        ok: true,
        message: fromCache
          ? 'نجحت التجربة من الذاكرة المؤقتة المحلية.'
          : 'نجحت التجربة وتم تشغيل صوت SILMA بنجاح.',
      });
      setLastError('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذّر الاتصال بخادم SILMA.';
      setTestResult({ ok: false, message: msg });
      setLastError(getLastSilmaError() || msg);
    } finally {
      setTesting(false);
    }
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
          <h3 className="text-sm font-bold">إعدادات SILMA TTS v1 (مجاني · أونلاين)</h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
            المحرّك الأساسي المجاني عبر مساحة Hugging Face (نقطة النهاية: /do_inference)
          </p>
        </div>
        <Sparkles size={18} style={{ color: 'var(--rawi-primary)' }} />
      </div>

      {/* Mode A / B */}
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            { id: 'hf_space', label: 'Hugging Face Space' },
            { id: 'custom_url', label: 'رابط مخصّص (Colab)' },
          ] as Array<{ id: SilmaMode; label: string }>
        ).map((m) => {
          const active = cfg.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() =>
                void onUpdateSettings({
                  silmaConfig: { ...cfg, mode: m.id },
                })
              }
              className="min-h-[40px] rounded-xl text-xs font-bold"
              style={{
                backgroundColor: active ? 'var(--rawi-primary)' : 'var(--rawi-surface-2)',
                color: active ? 'var(--rawi-on-primary)' : 'var(--rawi-text-muted)',
              }}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      {/* Base URL & API Name */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
            عنوان الخادم (Base URL)
          </label>
          <input
            type="url"
            dir="ltr"
            translate="no"
            value={cfg.baseUrl}
            onChange={(e) =>
              void onUpdateSettings({
                silmaConfig: { ...cfg, baseUrl: e.target.value },
              })
            }
            className="font-mono-ltr h-10 w-full rounded-xl px-3 text-xs outline-none"
            style={{ backgroundColor: 'var(--rawi-surface-2)', color: 'var(--rawi-text)' }}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
            نقطة النهاية (apiName)
          </label>
          <input
            type="text"
            dir="ltr"
            translate="no"
            value={cfg.apiName}
            onChange={(e) =>
              void onUpdateSettings({
                silmaConfig: { ...cfg, apiName: e.target.value },
              })
            }
            className="font-mono-ltr h-10 w-full rounded-xl px-3 text-xs outline-none"
            style={{ backgroundColor: 'var(--rawi-surface-2)', color: 'var(--rawi-text)' }}
          />
        </div>
      </div>

      {/* Chunk Size */}
      <div>
        <p className="mb-1.5 text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
          حجم مقطع SILMA
        </p>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'short', label: 'قصير (~60 كلمة)' },
              { id: 'balanced', label: 'متوازن (~120 كلمة)' },
              { id: 'long', label: 'طويل (~200 كلمة)' },
            ] as Array<{ id: SilmaChunkSizeMode; label: string }>
          ).map((opt) => {
            const active = cfg.chunkSizeMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  void onUpdateSettings({
                    silmaConfig: { ...cfg, chunkSizeMode: opt.id },
                  })
                }
                className="rounded-xl px-2 py-2 text-[11px] font-semibold"
                style={{
                  backgroundColor: active ? 'var(--rawi-accent-tint)' : 'var(--rawi-surface-2)',
                  color: active ? 'var(--rawi-primary)' : 'var(--rawi-text-muted)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Optional Gemini Fallback Toggle (OFF by default!) */}
      <button
        type="button"
        onClick={() =>
          void onUpdateSettings({
            silmaConfig: { ...cfg, allowCloudFallback: !cfg.allowCloudFallback },
          })
        }
        className="flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-right"
        style={{ backgroundColor: 'var(--rawi-surface-2)' }}
      >
        <div>
          <p className="text-xs font-bold">السماح بالتحويل إلى Gemini عند تعذّر SILMA</p>
          <p className="text-[11px]" style={{ color: 'var(--rawi-text-muted)' }}>
            معطّل افتراضياً لحماية رصيد Gemini (التحويل الافتراضي مجاني لصوت الجهاز)
          </p>
        </div>
        <span
          className="shrink-0 text-xs font-bold"
          style={{
            color: cfg.allowCloudFallback ? 'var(--rawi-primary)' : 'var(--rawi-text-soft)',
          }}
        >
          {cfg.allowCloudFallback ? 'مفعّل' : 'متوقف'}
        </span>
      </button>

      {/* Optional local-only Hugging Face Token */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
            رمز Hugging Face (اختياري · محلي فقط)
          </label>
          {savedToken && (
            <span
              dir="ltr"
              translate="no"
              className="font-mono-ltr rounded-full px-2 py-0.5 text-[10px] font-semibold"
              style={{ backgroundColor: 'var(--rawi-accent-tint)', color: 'var(--rawi-primary)' }}
            >
              {maskApiKey(savedToken)}
            </span>
          )}
        </div>
        <div className="relative w-full" dir="ltr">
          <input
            type={showToken ? 'text' : 'password'}
            dir="ltr"
            translate="no"
            autoComplete="off"
            placeholder="hf_..."
            value={draftToken}
            onChange={(e) => setDraftToken(e.target.value)}
            className="font-mono-ltr h-10 w-full rounded-xl pr-10 pl-3 text-xs outline-none"
            style={{ backgroundColor: 'var(--rawi-surface-2)', color: 'var(--rawi-text)' }}
          />
          <button
            type="button"
            onClick={() => setShowToken((s) => !s)}
            aria-label={showToken ? 'إخفاء الرمز' : 'إظهار الرمز'}
            className="absolute top-1/2 right-1 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg"
            style={{ color: 'var(--rawi-text-muted)' }}
          >
            {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSaveToken}
            className="min-h-[38px] flex-1 rounded-xl text-xs font-bold"
            style={{ backgroundColor: 'var(--rawi-primary)', color: 'var(--rawi-on-primary)' }}
          >
            حفظ الرمز
          </button>
          {savedToken && (
            <button
              type="button"
              onClick={handleDeleteToken}
              aria-label="حذف رمز Hugging Face"
              className="flex min-h-[38px] min-w-[40px] items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--rawi-danger-bg)', color: 'var(--rawi-danger)' }}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Test SILMA */}
      <button
        type="button"
        onClick={() => void handleTest()}
        disabled={testing}
        className="flex min-h-[42px] items-center justify-center gap-2 rounded-2xl text-xs font-bold disabled:opacity-60"
        style={{ backgroundColor: 'var(--rawi-accent-tint)', color: 'var(--rawi-primary)' }}
      >
        {testing ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
        <span>{testing ? 'جارٍ التجربة...' : 'تجربة SILMA TTS'}</span>
      </button>

      {testResult && (
        <p
          className="rounded-2xl px-3 py-2 text-xs"
          style={{
            backgroundColor: testResult.ok ? 'var(--rawi-accent-tint)' : 'var(--rawi-danger-bg)',
            color: testResult.ok ? 'var(--rawi-primary)' : 'var(--rawi-danger)',
          }}
        >
          {testResult.message}
        </p>
      )}

      {lastError && (
        <div
          className="flex items-start justify-between gap-2 rounded-2xl px-3 py-2 text-xs"
          style={{ backgroundColor: 'var(--rawi-warning-bg)', color: 'var(--rawi-warning)' }}
        >
          <p className="min-w-0 flex-1">
            <span className="font-bold">آخر خطأ (SILMA): </span>
            {lastError}
          </p>
          <button
            type="button"
            onClick={() => {
              clearLastSilmaError();
              setLastError('');
            }}
            className="shrink-0 text-[11px] font-bold underline"
          >
            مسح
          </button>
        </div>
      )}
    </section>
  );
};
