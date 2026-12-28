import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  Database,
  Download,
  Info,
  Mic,
  Palette,
  Play,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppSettings,
  PauseProfile,
  ReaderFontFamily,
  ReaderPaperMode,
  SettingsSubPage,
  ThemeMode,
} from '../types/rawi';
import type { TtsVoiceInfo } from '../lib/tts/ttsAdapter';
import {
  clearAllRawiData,
  estimateStorageUsage,
  exportLibraryJson,
  importLibraryJson,
} from '../lib/db/database';
import { formatBytes } from '../lib/text/direction';
import { triggerTextDownload } from '../lib/export/bookmarksExport';
import { MirvaLeafMark, RawiLogo } from '../components/RawiLogo';

interface SettingsScreenProps {
  settings: AppSettings;
  subPage: SettingsSubPage;
  voices: TtsVoiceInfo[];
  onSetSubPage: (page: SettingsSubPage) => void;
  onCloseSettings: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onPreviewVoice: (sampleText: string) => void;
  onDataChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const SAMPLE_ARABIC =
  'مرحباً بك في راوي. القراءة الهادئة تمنح الكلمات مساحةً للتنفس، وتُعين الذهن على الفهم والإصغاء.';

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  settings,
  subPage,
  voices,
  onSetSubPage,
  onCloseSettings,
  onUpdateSettings,
  onPreviewVoice,
  onDataChanged,
  onNotify,
}) => {
  const [storageInfo, setStorageInfo] = useState<{
    usageBytes: number;
    quotaBytes: number;
    audioBytes: number;
    bookCount: number;
  } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (subPage === 'data') {
      void estimateStorageUsage().then(setStorageInfo);
    }
  }, [subPage]);

  const headerTitle =
    subPage === 'appearance'
      ? 'المظهر والقراءة'
      : subPage === 'voice'
      ? 'الصوت وفواصل التنفس'
      : subPage === 'neural'
      ? 'الأصوات العصبية المتقدّمة'
      : subPage === 'data'
      ? 'البيانات والنسخ الاحتياطي'
      : subPage === 'about'
      ? 'عن التطبيق والخصوصية'
      : 'الإعدادات';

  const handleBack = () => {
    if (subPage) {
      onSetSubPage(null);
    } else {
      onCloseSettings();
    }
  };

  const handleExportBackup = async () => {
    const json = await exportLibraryJson();
    triggerTextDownload(
      `rawi-backup-${new Date().toISOString().slice(0, 10)}.json`,
      json,
      'application/json;charset=utf-8',
    );
    onNotify('تم تصدير النسخة الاحتياطية.');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importLibraryJson(text);
      await onDataChanged();
      const info = await estimateStorageUsage();
      setStorageInfo(info);
      onNotify(
        `تم استيراد ${res.booksAdded} كتاب و${res.bookmarksAdded} علامة.`,
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'ملف النسخة الاحتياطية غير صالح.',
      );
    }
  };

  const handleConfirmClear = async () => {
    await clearAllRawiData();
    setConfirmClear(false);
    await onDataChanged();
    const info = await estimateStorageUsage();
    setStorageInfo(info);
    onNotify('تم مسح جميع البيانات المحلية.');
  };

  const menuRows: Array<{
    id: Exclude<SettingsSubPage, null>;
    title: string;
    subtitle: string;
    Icon: React.FC<{ size?: number }>;
  }> = [
    {
      id: 'appearance',
      title: 'المظهر والقراءة',
      subtitle: 'النظام، فاتح، داكن، OLED، ولون الورق والخط',
      Icon: Palette,
    },
    {
      id: 'voice',
      title: 'الصوت وفواصل التنفس',
      subtitle: 'اختيار الصوت، السرعة، النبرة، والوقفات الطبيعية',
      Icon: Mic,
    },
    {
      id: 'neural',
      title: 'الأصوات العصبية المتقدّمة (قريباً)',
      subtitle: 'خارطة الطريق للأصوات المحلية في الإصدار القادم',
      Icon: Sparkles,
    },
    {
      id: 'data',
      title: 'البيانات والنسخ الاحتياطي',
      subtitle: 'استهلاك المساحة المحلية، تصدير واستيراد JSON',
      Icon: Database,
    },
    {
      id: 'about',
      title: 'عن التطبيق والخصوصية',
      subtitle: 'بيان الخصوصية المحلي، MIRVA / ميرفا، الإصدار 1.0.0',
      Icon: Info,
    },
  ];

  return (
    <div
      className="flex h-[100dvh] w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--rawi-bg)', color: 'var(--rawi-text)' }}
    >
      {/* Focused Settings Header: Title flush RIGHT, Back arrow flush LEFT (in RTL) */}
      <header
        className="shrink-0 pt-safe"
        style={{
          backgroundColor: 'var(--rawi-surface)',
          borderBottom: '1px solid var(--rawi-border)',
        }}
      >
        <div className="mx-auto flex h-[56px] max-w-3xl items-center justify-between px-4">
          <h1 className="truncate text-lg font-bold">{headerTitle}</h1>
          <button
            type="button"
            onClick={handleBack}
            aria-label={subPage ? 'رجوع إلى الإعدادات' : 'رجوع إلى التطبيق'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--rawi-surface-2)]"
          >
            <ArrowLeft size={21} />
          </button>
        </div>
      </header>

      <main className="rawi-scroll min-h-0 flex-1 overflow-y-auto overflow-x-clip">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pt-5 pb-12">
          {/* Root Settings List */}
          {subPage === null && (
            <div
              className="overflow-hidden rounded-3xl"
              style={{
                backgroundColor: 'var(--rawi-surface)',
                border: '1px solid var(--rawi-border)',
              }}
            >
              {menuRows.map(({ id, title, subtitle, Icon }, idx) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSetSubPage(id)}
                  className="flex min-h-[68px] w-full items-center gap-4 px-4 py-3.5 text-right transition-colors hover:bg-[var(--rawi-surface-2)]"
                  style={{
                    borderTop: idx > 0 ? '1px solid var(--rawi-border)' : 'none',
                  }}
                >
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: 'var(--rawi-accent-tint)',
                      color: 'var(--rawi-primary)',
                    }}
                  >
                    <Icon size={19} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">{title}</p>
                    <p
                      className="mt-0.5 truncate text-xs"
                      style={{ color: 'var(--rawi-text-muted)' }}
                    >
                      {subtitle}
                    </p>
                  </div>
                  <ChevronLeft
                    size={18}
                    style={{ color: 'var(--rawi-text-soft)' }}
                  />
                </button>
              ))}
            </div>
          )}

          {/* Appearance & Reading Sub-page */}
          {subPage === 'appearance' && (
            <div className="flex flex-col gap-6">
              <section>
                <h2 className="mb-2.5 text-sm font-bold">مظهر التطبيق</h2>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {(
                    [
                      { id: 'system', label: 'تلقائي (النظام)' },
                      { id: 'light', label: 'فاتح' },
                      { id: 'dark', label: 'داكن' },
                      { id: 'oled', label: 'OLED' },
                    ] as Array<{ id: ThemeMode; label: string }>
                  ).map((opt) => {
                    const active = settings.theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void onUpdateSettings({ theme: opt.id })}
                        className="min-h-[48px] rounded-2xl px-3 text-sm font-semibold"
                        style={{
                          backgroundColor: active
                            ? 'var(--rawi-primary)'
                            : 'var(--rawi-surface)',
                          color: active
                            ? 'var(--rawi-on-primary)'
                            : 'var(--rawi-text)',
                          border: active ? 'none' : '1px solid var(--rawi-border)',
                        }}
                      >
                        <span translate={opt.id === 'oled' ? 'no' : undefined}>
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <h2 className="mb-2.5 text-sm font-bold">لون ورق القارئ الافتراضي</h2>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                  {(
                    [
                      { id: 'auto', label: 'مطابق للنظام' },
                      { id: 'paper', label: 'ورقي دافئ' },
                      { id: 'light', label: 'أبيض' },
                      { id: 'dark', label: 'داكن' },
                      { id: 'oled', label: 'OLED' },
                    ] as Array<{ id: ReaderPaperMode; label: string }>
                  ).map((opt) => {
                    const active = settings.readerPaper === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void onUpdateSettings({ readerPaper: opt.id })}
                        className="min-h-[44px] rounded-2xl px-2 text-xs font-semibold"
                        style={{
                          backgroundColor: active
                            ? 'var(--rawi-accent-tint)'
                            : 'var(--rawi-surface)',
                          color: active
                            ? 'var(--rawi-primary)'
                            : 'var(--rawi-text)',
                          border: active
                            ? '1.5px solid var(--rawi-primary)'
                            : '1px solid var(--rawi-border)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <h2 className="mb-2.5 text-sm font-bold">خط القراءة الافتراضي</h2>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      { id: 'naskh', label: 'Noto Naskh Arabic' },
                      { id: 'amiri', label: 'Amiri' },
                      { id: 'cairo', label: 'Cairo' },
                      { id: 'system', label: 'خط النظام' },
                    ] as Array<{ id: ReaderFontFamily; label: string }>
                  ).map((opt) => {
                    const active = settings.fontFamily === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void onUpdateSettings({ fontFamily: opt.id })}
                        className="min-h-[46px] rounded-2xl px-3 text-sm font-semibold"
                        style={{
                          backgroundColor: active
                            ? 'var(--rawi-accent-tint)'
                            : 'var(--rawi-surface)',
                          color: active
                            ? 'var(--rawi-primary)'
                            : 'var(--rawi-text)',
                          border: active
                            ? '1.5px solid var(--rawi-primary)'
                            : '1px solid var(--rawi-border)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* Voice & Breathing Pauses Sub-page */}
          {subPage === 'voice' && (
            <div className="flex flex-col gap-5">
              <section
                className="flex flex-col gap-3 rounded-3xl p-4"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                }}
              >
                <label
                  htmlFor="rawi-settings-voice"
                  className="text-sm font-bold"
                >
                  الصوت المستخدم
                </label>
                {voices.length === 0 ? (
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
                    لا توجد أصوات معلنة من المتصفح حالياً. عند توفر أصوات عربية أو
                    إنجليزية ستظهر هنا مع بيان ما إذا كانت محلية أم تتطلب اتصالاً.
                  </p>
                ) : (
                  <select
                    id="rawi-settings-voice"
                    value={settings.ttsVoiceName}
                    onChange={(e) =>
                      void onUpdateSettings({ ttsVoiceName: e.target.value })
                    }
                    className="h-11 w-full rounded-xl px-3 text-sm outline-none"
                    style={{
                      backgroundColor: 'var(--rawi-surface-2)',
                      color: 'var(--rawi-text)',
                    }}
                  >
                    <option value="">تلقائي (يفضّل العربية المحلية)</option>
                    {voices.map((v) => (
                      <option key={v.id} value={v.name}>
                        {v.name} ({v.lang}) —{' '}
                        {v.localService === true
                          ? 'محلي'
                          : v.localService === false
                          ? 'شبكي'
                          : 'غير محدّد'}
                      </option>
                    ))}
                  </select>
                )}

                <div className="mt-1">
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                    <span style={{ color: 'var(--rawi-text-muted)' }}>السرعة</span>
                    <span className="tabular-nums" dir="ltr">
                      {settings.ttsRate.toFixed(2).replace(/\.00$/, '')}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={2.0}
                    step={0.05}
                    value={settings.ttsRate}
                    onChange={(e) =>
                      void onUpdateSettings({ ttsRate: Number(e.target.value) })
                    }
                    className="rawi-range"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                    <span style={{ color: 'var(--rawi-text-muted)' }}>النبرة (Pitch)</span>
                    <span className="tabular-nums" dir="ltr">
                      {settings.ttsPitch.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.3}
                    step={0.05}
                    value={settings.ttsPitch}
                    onChange={(e) =>
                      void onUpdateSettings({ ttsPitch: Number(e.target.value) })
                    }
                    className="rawi-range"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => onPreviewVoice(SAMPLE_ARABIC)}
                  className="mt-1 flex min-h-[44px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                  style={{
                    backgroundColor: 'var(--rawi-primary)',
                    color: 'var(--rawi-on-primary)',
                  }}
                >
                  <Play size={16} />
                  <span>تجربة الصوت</span>
                </button>
              </section>

              <section
                className="flex flex-col gap-3 rounded-3xl p-4"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                }}
              >
                <h2 className="text-sm font-bold">فواصل التنفس</h2>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'calm', label: 'هادئ' },
                      { id: 'natural', label: 'طبيعي' },
                      { id: 'brisk', label: 'سريع' },
                    ] as Array<{ id: PauseProfile; label: string }>
                  ).map((opt) => {
                    const active = settings.pauseProfile === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          void onUpdateSettings({ pauseProfile: opt.id })
                        }
                        className="min-h-[44px] rounded-2xl text-sm font-semibold"
                        style={{
                          backgroundColor: active
                            ? 'var(--rawi-accent-tint)'
                            : 'var(--rawi-surface-2)',
                          color: active
                            ? 'var(--rawi-primary)'
                            : 'var(--rawi-text)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section
                className="flex flex-col divide-y rounded-3xl"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateSettings({
                      stripTatweelForTts: !settings.stripTatweelForTts,
                    })
                  }
                  className="flex min-h-[58px] items-center justify-between gap-3 px-4 py-3 text-right"
                >
                  <div>
                    <p className="text-sm font-bold">تجاهل التطويل للنطق</p>
                    <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                      يبقى النص المعروض كما هو دون تغيير
                    </p>
                  </div>
                  <span
                    className="text-xs font-bold"
                    style={{
                      color: settings.stripTatweelForTts
                        ? 'var(--rawi-primary)'
                        : 'var(--rawi-text-soft)',
                    }}
                  >
                    {settings.stripTatweelForTts ? 'مفعّل' : 'متوقف'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void onUpdateSettings({
                      stripDiacriticsForTts: !settings.stripDiacriticsForTts,
                    })
                  }
                  className="flex min-h-[58px] items-center justify-between gap-3 px-4 py-3 text-right"
                  style={{ borderColor: 'var(--rawi-border)' }}
                >
                  <div>
                    <p className="text-sm font-bold">
                      تخفيف التشكيل عند تعثّر المحرّك
                    </p>
                    <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                      يحذف الحركات من مسار النطق فقط مع بقاء التشكيل على الشاشة
                    </p>
                  </div>
                  <span
                    className="text-xs font-bold"
                    style={{
                      color: settings.stripDiacriticsForTts
                        ? 'var(--rawi-primary)'
                        : 'var(--rawi-text-soft)',
                    }}
                  >
                    {settings.stripDiacriticsForTts ? 'مفعّل' : 'متوقف'}
                  </span>
                </button>
              </section>

              <p
                className="rounded-2xl px-4 py-3 text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--rawi-surface-2)',
                  color: 'var(--rawi-text-muted)',
                }}
              >
                فتح إعدادات النطق في النظام سيكون متاحاً مباشرةً في نسخة أندرويد
                القادمة (<span dir="ltr" translate="no" className="font-mono-ltr">com.mirva.rawi</span>).
              </p>
            </div>
          )}

          {/* Neural Voices Roadmap (honest, zero fake downloads) */}
          {subPage === 'neural' && (
            <div
              className="flex flex-col gap-3 rounded-3xl p-5"
              style={{
                backgroundColor: 'var(--rawi-surface)',
                border: '1px solid var(--rawi-border)',
              }}
            >
              <div className="flex items-center gap-3">
                <div
                  className="flex h-11 w-11 items-center justify-center rounded-2xl"
                  style={{
                    backgroundColor: 'var(--rawi-accent-tint)',
                    color: 'var(--rawi-primary)',
                  }}
                >
                  <Sparkles size={20} />
                </div>
                <div>
                  <h2 className="text-base font-bold">قريباً في الإصدار 2.0</h2>
                  <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                    حِزم أصوات عصبية محلية تعمل دون اتصال
                  </p>
                </div>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
                نخطط في إصدار مستقل لاحق (`v2.0`) لدعم حِزم أصوات عربية عصبية
                اختيارية مضغوطة تعمل بالكامل على الجهاز (مثل{' '}
                <span dir="ltr" translate="no" className="font-mono-ltr">
                  Piper / ONNX
                </span>
                )، دون أي رفع لنصوصك أو اعتماد على خوادم خارجية. لا توجد ملفات
                للتنزيل في الإصدار الحالي `v1.0.0`.
              </p>
            </div>
          )}

          {/* Data & Backup Sub-page */}
          {subPage === 'data' && (
            <div className="flex flex-col gap-4">
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleImportBackup}
              />

              <section
                className="flex flex-col gap-2 rounded-3xl p-5"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                }}
              >
                <h2 className="text-sm font-bold">التخزين المحلي</h2>
                <p className="text-sm tabular-nums" style={{ color: 'var(--rawi-text-muted)' }}>
                  عدد الكتب: <strong style={{ color: 'var(--rawi-text)' }}>{storageInfo?.bookCount ?? '—'}</strong>
                </p>
                <p className="text-sm" style={{ color: 'var(--rawi-text-muted)' }}>
                  المساحة المستخدمة:{' '}
                  <span className="font-mono-ltr font-semibold" style={{ color: 'var(--rawi-text)' }}>
                    {storageInfo ? formatBytes(storageInfo.usageBytes) : '—'}
                  </span>
                </p>
                <p className="text-sm" style={{ color: 'var(--rawi-text-muted)' }}>
                  ملفات الصوت المحفوظة:{' '}
                  <span className="font-mono-ltr font-semibold" style={{ color: 'var(--rawi-text)' }}>
                    {storageInfo ? formatBytes(storageInfo.audioBytes) : '—'}
                  </span>
                </p>
              </section>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                  style={{
                    backgroundColor: 'var(--rawi-primary)',
                    color: 'var(--rawi-on-primary)',
                  }}
                >
                  <Download size={17} />
                  <span>تصدير نسخة احتياطية (JSON)</span>
                </button>

                <button
                  type="button"
                  onClick={() => jsonInputRef.current?.click()}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                  style={{
                    backgroundColor: 'var(--rawi-surface)',
                    border: '1px solid var(--rawi-border)',
                    color: 'var(--rawi-text)',
                  }}
                >
                  <Upload size={17} />
                  <span>استيراد نسخة (JSON)</span>
                </button>
              </div>

              <section
                className="rounded-3xl p-4"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                }}
              >
                {confirmClear ? (
                  <div className="flex flex-col gap-3">
                    <p className="text-sm font-semibold" style={{ color: 'var(--rawi-danger)' }}>
                      سيتم حذف جميع الكتب والعلامات والتقدّم من هذا المتصفح. هل أنت متأكد؟
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="min-h-[42px] flex-1 rounded-2xl text-sm font-semibold"
                        style={{ backgroundColor: 'var(--rawi-surface-2)' }}
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmClear}
                        className="min-h-[42px] flex-1 rounded-2xl text-sm font-semibold text-white"
                        style={{ backgroundColor: '#b91c1c' }}
                      >
                        نعم، امسح الكل
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                    style={{
                      backgroundColor: 'var(--rawi-danger-bg)',
                      color: 'var(--rawi-danger)',
                    }}
                  >
                    <Trash2 size={16} />
                    <span>مسح جميع البيانات المحلية</span>
                  </button>
                )}
              </section>
            </div>
          )}

          {/* About & Privacy Sub-page */}
          {subPage === 'about' && (
            <div
              className="flex flex-col items-center gap-4 rounded-3xl p-6 text-center"
              style={{
                backgroundColor: 'var(--rawi-surface)',
                border: '1px solid var(--rawi-border)',
              }}
            >
              <RawiLogo size={64} variant="badge" />
              <div>
                <h2 className="text-2xl font-bold">راوي</h2>
                <p
                  className="text-sm font-semibold tracking-[0.18em]"
                  dir="ltr"
                  translate="no"
                  style={{ color: 'var(--rawi-text-muted)' }}
                >
                  RAWI
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs font-semibold">
                <span className="font-mono-ltr" translate="no">
                  v1.0.0
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className="font-mono-ltr"
                  translate="no"
                  style={{ color: 'var(--rawi-text-muted)' }}
                >
                  web-core
                </span>
              </div>

              <p
                className="max-w-md text-sm leading-relaxed"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                تطبيق محلي بالكامل صُمّم لخصوصية القارئ: كتبك، وملفاتك الصوتية،
                واقتباساتك تبقى محفوظة داخل جهازك وحده ولا تغادره إلى أي خادم
                خارجي. لا يحتاج إلى حساب أو مفتاح واجهة برمجة.
              </p>

              <div
                className="mt-2 flex items-center gap-2 text-xs font-semibold"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <MirvaLeafMark size={18} />
                <span dir="ltr" translate="no" className="tracking-[0.14em]">
                  MIRVA
                </span>
                <span aria-hidden="true">·</span>
                <span>ميرفا</span>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
