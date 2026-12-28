import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderOpen,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  NeuralCatalogEntry,
  NeuralVoicePack,
} from '../types/rawi';
import {
  deleteNeuralPack,
  downloadNeuralPackWithProgress,
  fetchNeuralCatalog,
  importLocalNeuralPackFiles,
  type NeuralRuntimeInfo,
} from '../lib/tts/neuralPackManager';
import { formatBytes } from '../lib/text/direction';

interface NeuralPackPanelProps {
  settings: AppSettings;
  packs: NeuralVoicePack[];
  runtime: NeuralRuntimeInfo | null;
  onPacksChanged: () => Promise<void>;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const NeuralPackPanel: React.FC<NeuralPackPanelProps> = ({
  settings,
  packs,
  runtime,
  onPacksChanged,
  onUpdateSettings,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [catalogEntries, setCatalogEntries] = useState<NeuralCatalogEntry[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{
    loaded: number;
    total: number;
  }>({ loaded: 0, total: 0 });
  const abortRef = useRef<AbortController | null>(null);

  const totalPackBytes = packs.reduce((acc, p) => acc + (p.sizeBytes || 0), 0);
  const activePack = packs.find((p) => p.id === settings.activeNeuralPackId) || null;

  const handleImportLocal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const pack = await importLocalNeuralPackFiles(files);
      await onPacksChanged();
      if (!settings.activeNeuralPackId) {
        await onUpdateSettings({ activeNeuralPackId: pack.id });
      }
      onNotify(`تم استيراد الحزمة "${pack.name}" بنجاح.`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذّر استيراد حزمة الصوت.',
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleRefreshCatalog = async () => {
    const url = settings.neuralCatalogUrl.trim();
    if (!url) {
      setCatalogEntries([]);
      setCatalogError('أضف رابط كتالوج JSON أولاً لتصفّح الحزم المتاحة.');
      return;
    }
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const entries = await fetchNeuralCatalog(url);
      setCatalogEntries(entries);
      if (entries.length === 0) {
        setCatalogError('لم يتم العثور على حزم صالحة داخل هذا الكتالوج.');
      }
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'تعذّر تحديث الكتالوج.',
      );
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleDownloadPack = async (entry: NeuralCatalogEntry) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloadingId(entry.id);
    setDownloadProgress({ loaded: 0, total: entry.sizeBytes || 0 });
    try {
      const pack = await downloadNeuralPackWithProgress(
        entry,
        (loaded, total) => setDownloadProgress({ loaded, total }),
        controller.signal,
      );
      await onPacksChanged();
      await onUpdateSettings({ activeNeuralPackId: pack.id });
      onNotify(`تم تثبيت الحزمة "${pack.name}" وتفعيلها.`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onNotify('تم إلغاء التنزيل.');
      } else {
        onNotify(
          err instanceof Error ? err.message : 'تعذّر تنزيل الحزمة.',
        );
      }
    } finally {
      setDownloadingId(null);
      abortRef.current = null;
    }
  };

  const handleDeletePack = async (packId: string) => {
    await deleteNeuralPack(packId);
    if (settings.activeNeuralPackId === packId) {
      await onUpdateSettings({ activeNeuralPackId: '' });
    }
    await onPacksChanged();
    onNotify('تم حذف الحزمة المحلية.');
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Device compatibility & runtime summary */}
      <section
        className="flex flex-col gap-3 rounded-3xl p-5"
        style={{
          backgroundColor: 'var(--rawi-surface)',
          border: '1px solid var(--rawi-border)',
        }}
      >
        <div className="flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: 'var(--rawi-accent-tint)',
              color: 'var(--rawi-primary)',
            }}
          >
            <Cpu size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold">حالة التشغيل العصبي على الجهاز</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
              {runtime?.available
                ? 'محرّك ONNX / Piper الأصلي جاهز للتشغيل أوفلاين.'
                : runtime?.reason ||
                  'حزمة Sherpa-ONNX الأصلية غير مضمّنة في هذه النسخة — يتم التحويل التلقائي لصوت الجهاز.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div
            className="rounded-2xl p-2.5"
            style={{ backgroundColor: 'var(--rawi-surface-2)' }}
          >
            <p style={{ color: 'var(--rawi-text-soft)' }}>المعمارية</p>
            <p dir="ltr" translate="no" className="font-mono-ltr mt-0.5 font-bold">
              {runtime?.abi || '—'}
            </p>
          </div>
          <div
            className="rounded-2xl p-2.5"
            style={{ backgroundColor: 'var(--rawi-surface-2)' }}
          >
            <p style={{ color: 'var(--rawi-text-soft)' }}>الذاكرة (RAM)</p>
            <p dir="ltr" translate="no" className="font-mono-ltr mt-0.5 font-bold">
              {runtime?.ramMb ? `${runtime.ramMb} MB` : '—'}
            </p>
          </div>
          <div
            className="rounded-2xl p-2.5"
            style={{ backgroundColor: 'var(--rawi-surface-2)' }}
          >
            <p style={{ color: 'var(--rawi-text-soft)' }}>المساحة المستخدمة</p>
            <p dir="ltr" translate="no" className="font-mono-ltr mt-0.5 font-bold">
              {formatBytes(totalPackBytes)}
            </p>
          </div>
        </div>

        {activePack && (
          <p className="text-xs" style={{ color: 'var(--rawi-primary)' }}>
            الحزمة النشطة حالياً: <span className="font-bold">{activePack.name}</span>
          </p>
        )}
      </section>

      {/* Path 1: Import Local Voice Pack */}
      <section
        className="flex flex-col gap-3 rounded-3xl p-5"
        style={{ backgroundColor: 'var(--rawi-surface)' }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".onnx,.json,.txt,.zip,.bz2"
          className="hidden"
          onChange={handleImportLocal}
        />
        <h3 className="text-sm font-bold">1. استيراد حزمة محلية</h3>
        <p className="text-xs leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
          اختر حزمة{' '}
          <span dir="ltr" translate="no" className="font-mono-ltr">
            .zip / .tar.bz2
          </span>{' '}
          أو ملف{' '}
          <span dir="ltr" translate="no" className="font-mono-ltr">
            .onnx
          </span>{' '}
          مع ملف{' '}
          <span dir="ltr" translate="no" className="font-mono-ltr">
            tokens.txt
          </span>{' '}
          أو ملف الإعداد{' '}
          <span dir="ltr" translate="no" className="font-mono-ltr">
            .json
          </span>
          . يتم التحقّق من البصمة{' '}
          <span dir="ltr" translate="no" className="font-mono-ltr">
            SHA-256
          </span>{' '}
          تلقائياً قبل التسجيل.
        </p>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex min-h-[46px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
          style={{
            backgroundColor: 'var(--rawi-primary)',
            color: 'var(--rawi-on-primary)',
          }}
        >
          <FolderOpen size={17} />
          <span>استيراد حزمة محلية</span>
        </button>
      </section>

      {/* Installed Packs List */}
      {packs.length > 0 && (
        <section
          className="flex flex-col gap-2.5 rounded-3xl p-5"
          style={{ backgroundColor: 'var(--rawi-surface)' }}
        >
          <h3 className="text-sm font-bold">الحزم المثبّتة ({packs.length})</h3>
          {packs.map((pack) => {
            const isActive = settings.activeNeuralPackId === pack.id;
            return (
              <div
                key={pack.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5"
                style={{
                  backgroundColor: isActive
                    ? 'var(--rawi-accent-tint)'
                    : 'var(--rawi-surface-2)',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {isActive && (
                      <CheckCircle2
                        size={15}
                        style={{ color: 'var(--rawi-primary)' }}
                      />
                    )}
                    <p className="truncate text-sm font-bold">{pack.name}</p>
                  </div>
                  <p
                    dir="ltr"
                    translate="no"
                    className="font-mono-ltr mt-0.5 text-[11px]"
                    style={{ color: 'var(--rawi-text-muted)' }}
                  >
                    {pack.format} · {pack.lang} · {formatBytes(pack.sizeBytes)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSettings({ activeNeuralPackId: pack.id })
                      }
                      className="rounded-xl px-3 py-1.5 text-xs font-bold"
                      style={{
                        backgroundColor: 'var(--rawi-primary)',
                        color: 'var(--rawi-on-primary)',
                      }}
                    >
                      تفعيل
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDeletePack(pack.id)}
                    aria-label={`حذف الحزمة ${pack.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: 'var(--rawi-danger-bg)',
                      color: 'var(--rawi-danger)',
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Path 2: Remote Manifest Catalog */}
      <section
        className="flex flex-col gap-3 rounded-3xl p-5"
        style={{ backgroundColor: 'var(--rawi-surface)' }}
      >
        <h3 className="text-sm font-bold">2. كتالوج الحزم عن بُعد (اختياري)</h3>
        <div className="flex items-center gap-2">
          <input
            type="url"
            dir="ltr"
            translate="no"
            placeholder="https://example.com/rawi-voices.json"
            value={settings.neuralCatalogUrl}
            onChange={(e) =>
              void onUpdateSettings({ neuralCatalogUrl: e.target.value })
            }
            className="font-mono-ltr h-11 flex-1 rounded-xl px-3 text-xs outline-none"
            style={{
              backgroundColor: 'var(--rawi-surface-2)',
              color: 'var(--rawi-text)',
            }}
          />
          <button
            type="button"
            onClick={() => void handleRefreshCatalog()}
            disabled={catalogLoading}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold disabled:opacity-60"
            style={{
              backgroundColor: 'var(--rawi-accent-tint)',
              color: 'var(--rawi-primary)',
            }}
          >
            <RefreshCw size={14} className={catalogLoading ? 'animate-spin' : ''} />
            <span>تحديث الكتالوج</span>
          </button>
        </div>

        {!settings.neuralCatalogUrl.trim() && catalogEntries.length === 0 && (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
            لا يوجد رابط كتالوج مضبوط بعد. لا يضمّن راوي أي روابط تنزيل غير موثّقة أو
            نماذج ضخمة داخل ملف APK. يمكنك إدخال رابط ملف{' '}
            <span dir="ltr" translate="no" className="font-mono-ltr">
              JSON
            </span>{' '}
            خاص بك أو استيراد حزمة محلية من الأعلى.
          </p>
        )}

        {catalogError && (
          <p
            className="rounded-2xl px-3.5 py-2.5 text-xs"
            style={{
              backgroundColor: 'var(--rawi-warning-bg)',
              color: 'var(--rawi-warning)',
            }}
          >
            {catalogError}
          </p>
        )}

        {catalogEntries.map((entry) => {
          const isDownloading = downloadingId === entry.id;
          const pct =
            downloadProgress.total > 0
              ? Math.min(
                  100,
                  Math.round((downloadProgress.loaded / downloadProgress.total) * 100),
                )
              : 0;
          return (
            <div
              key={entry.id}
              className="flex flex-col gap-2 rounded-2xl p-3.5"
              style={{ backgroundColor: 'var(--rawi-surface-2)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{entry.name}</p>
                  <p
                    dir="ltr"
                    translate="no"
                    className="font-mono-ltr text-[11px]"
                    style={{ color: 'var(--rawi-text-muted)' }}
                  >
                    {entry.format} · {entry.lang} · {formatBytes(entry.sizeBytes)}
                  </p>
                </div>
                {isDownloading ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    aria-label="إلغاء التنزيل"
                    className="flex h-9 w-9 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: 'var(--rawi-danger-bg)',
                      color: 'var(--rawi-danger)',
                    }}
                  >
                    <X size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleDownloadPack(entry)}
                    className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold"
                    style={{
                      backgroundColor: 'var(--rawi-primary)',
                      color: 'var(--rawi-on-primary)',
                    }}
                  >
                    <Download size={14} />
                    <span>تنزيل</span>
                  </button>
                )}
              </div>
              {isDownloading && (
                <div className="flex items-center gap-2">
                  <div
                    className="h-2 flex-1 overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--rawi-surface)' }}
                  >
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: 'var(--rawi-primary)',
                      }}
                    />
                  </div>
                  <span
                    dir="ltr"
                    translate="no"
                    className="font-mono-ltr text-[11px] font-bold"
                  >
                    {pct}%
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Diacritics Note & Toggle */}
      <section
        className="flex items-center justify-between gap-3 rounded-3xl p-5"
        style={{ backgroundColor: 'var(--rawi-surface)' }}
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">إزالة التشكيل للحزم العصبية</p>
          <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
            بعض نماذج ONNX/Piper العربية تخطئ في نطق الحركات؛ فعّل هذا الخيار فقط
            إذا لاحظت تعثّراً في النطق مع حزمة معيّنة.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            void onUpdateSettings({
              neuralStripDiacritics: !settings.neuralStripDiacritics,
            })
          }
          className="shrink-0 rounded-full px-3.5 py-2 text-xs font-bold"
          style={{
            backgroundColor: settings.neuralStripDiacritics
              ? 'var(--rawi-accent-tint)'
              : 'var(--rawi-surface-2)',
            color: settings.neuralStripDiacritics
              ? 'var(--rawi-primary)'
              : 'var(--rawi-text-soft)',
          }}
        >
          {settings.neuralStripDiacritics ? 'مفعّل' : 'متوقف'}
        </button>
      </section>
    </div>
  );
};
