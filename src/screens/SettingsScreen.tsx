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
import { groupVoicesByLanguage, type TtsVoiceInfo } from '../lib/tts/ttsAdapter';
import {
  clearAllRawiData,
  estimateStorageUsage,
  exportLibraryJson,
  importLibraryJson,
} from '../lib/db/database';
import {
  formatBytes,
  formatRate,
  MISSING_ARABIC_VOICE_NOTICE,
} from '../lib/text/direction';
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
  onOpenNativeTtsSettings: () => void;
  supportsNativeTtsSettings: boolean;
  onReplaySplash: () => void;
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
  onOpenNativeTtsSettings,
  supportsNativeTtsSettings,
  onReplaySplash,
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

  const grouped = groupVoicesByLanguage(voices);

  const headerTitle =
    subPage === 'appearance'
      ? 'المظهر والقراءة'
      : subPage === 'voice'
      ? 'الصوت وفواصل التنفّس'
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
      onNotify(`تم استيراد ${res.booksAdded} كتاب و${res.bookmarksAdded} علامة.`);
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
      subtitle: 'النظام، فاتح، داكن، OLED، والخطوط',
      Icon: Palette,
    },
    {
      id: 'voice',
      title: 'الصوت وفواصل التنفّس',
      subtitle: 'اختيار الصوت، السرعة، النبرة، والوقفات',
      Icon: Mic,
    },
    {
      id: 'neural',
      title: 'الأصوات العصبية المتقدّمة (قريباً)',
      subtitle: 'خارطة الطريق للأصوات المحلية',
      Icon: Sparkles,
    },
    {
      id: 'data',
      title: 'البيانات والنسخ الاحتياطي',
      subtitle: 'المساحة المحلية، تصدير واستيراد JSON',
      Icon: Database,
    },
    {
      id: 'about',
      title: 'عن التطبيق والخصوصية',
      subtitle: 'راوي v1.1.0 · MIRVA / ميرفا',
      Icon: Info,
    },
  ];

  return (
    <div
      className="flex h-[100dvh] w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--rawi-bg)', color: 'var(--rawi-text)' }}
    >
      {/* Title flush RIGHT, back arrow flush LEFT */}
      <header
        className="shrink-0 pt-safe"
        style={{
          backgroundColor: 'var(--rawi-surface)',
          borderBottom: '1px solid var(--rawi-border)',
        }}
      >
        <div className="mx-auto flex h-[54px] max-w-3xl items-center justify-between px-4">
          <h1 className="truncate text-base font-bold">{headerTitle}</h1>
          <button
            type="button"
            onClick={handleBack}
            aria-label={subPage ? 'رجوع إلى الإعدادات' : 'رجوع إلى التطبيق'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--rawi-surface-2)]"
          >
            <ArrowLeft size={20} />
          </button>
        </div>
      </header>

      <main className="rawi-scroll min-h-0 flex-1 overflow-y-auto overflow-x-clip">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-5 pb-12">
          {/* Root Menu */}
          {subPage === null && (
            <div
              className="divide-y rounded-3xl px-2"
              style={{ backgroundColor: 'var(--rawi-surface)' }}
            >
              {menuRows.map(({ id, title, subtitle, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSetSubPage(id)}
                  className="flex min-h-[66px] w-full items-center gap-3.5 px-2.5 py-3 text-right transition-colors hover:bg-[var(--rawi-surface-2)] rounded-2xl"
                  style={{ borderColor: 'var(--rawi-border)' }}
                >
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: 'var(--rawi-accent-tint)',
                      color: 'var(--rawi-primary)',
                    }}
                  >
                    <Icon size={18} />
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
                  <ChevronLeft size={18} style={{ color: 'var(--rawi-text-soft)' }} />
                </button>
              ))}
            </div>
          )}

          {/* Appearance & Reading */}
          {subPage === 'appearance' && (
            <div className="flex flex-col gap-6">
              <section>
                <h2
                  className="mb-2.5 text-xs font-semibold"
                  style={{ color: 'var(--rawi-text-soft)' }}
                >
                  مظهر التطبيق
                </h2>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      { id: 'system', label: 'النظام' },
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
                        className="min-h-[46px] rounded-2xl px-3 text-sm font-semibold"
                        style={{
                          backgroundColor: active
                            ? 'var(--rawi-primary)'
                            : 'var(--rawi-surface)',
                          color: active
                            ? 'var(--rawi-on-primary)'
                            : 'var(--rawi-text)',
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
                <h2
                  className="mb-2.5 text-xs font-semibold"
                  style={{ color: 'var(--rawi-text-soft)' }}
                >
                  لون ورق القارئ
                </h2>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {(
                    [
                      { id: 'auto', label: 'تلقائي' },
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
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <h2
                  className="mb-2.5 text-xs font-semibold"
                  style={{ color: 'var(--rawi-text-soft)' }}
                >
                  خط القراءة الافتراضي
                </h2>
                <div className="grid grid-cols-2 gap-2">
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

          {/* Voice & Breathing Pauses */}
          {subPage === 'voice' && (
            <div className="flex flex-col gap-5">
              <section
                className="flex flex-col gap-4 rounded-3xl p-5"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                <div>
                  <label
                    htmlFor="rawi-settings-voice"
                    className="mb-2 block text-xs font-semibold"
                    style={{ color: 'var(--rawi-text-soft)' }}
                  >
                    الصوت المستخدم
                  </label>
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
                    <option value="">تلقائي (ذكي حسب اللغة)</option>
                    {grouped.arabic.length > 0 && (
                      <optgroup label="الأصوات العربية">
                        {grouped.arabic.map((v) => (
                          <option key={v.id} value={v.name}>
                            {v.displayName} ({v.lang})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {grouped.english.length > 0 && (
                      <optgroup label="الأصوات الإنجليزية">
                        {grouped.english.map((v) => (
                          <option key={v.id} value={v.name}>
                            {v.displayName} ({v.lang})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {grouped.other.length > 0 && (
                      <optgroup label={`لغات أخرى (${grouped.other.length})`}>
                        {grouped.other.map((v) => (
                          <option key={v.id} value={v.name}>
                            {v.displayName} ({v.lang})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  {grouped.arabic.length === 0 && (
                    <p
                      className="mt-2.5 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
                      style={{
                        backgroundColor: 'var(--rawi-warning-bg)',
                        color: 'var(--rawi-warning)',
                      }}
                    >
                      {MISSING_ARABIC_VOICE_NOTICE}
                    </p>
                  )}
                </div>

                <div dir="ltr">
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                    <span className="tabular-nums" translate="no">
                      {formatRate(settings.ttsRate)}
                    </span>
                    <span style={{ color: 'var(--rawi-text-muted)' }}>السرعة</span>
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

                <div dir="ltr">
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                    <span className="tabular-nums" translate="no">
                      {settings.ttsPitch.toFixed(2)}
                    </span>
                    <span style={{ color: 'var(--rawi-text-muted)' }}>
                      النبرة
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
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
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
                className="flex flex-col gap-3 rounded-3xl p-5"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                <h2 className="text-sm font-bold">فواصل التنفّس</h2>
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
                className="flex flex-col divide-y rounded-3xl px-2"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateSettings({
                      stripTatweelForTts: !settings.stripTatweelForTts,
                    })
                  }
                  className="flex min-h-[58px] items-center justify-between gap-3 px-3 py-3 text-right"
                >
                  <div>
                    <p className="text-sm font-bold">تجاهل التطويل للنطق</p>
                    <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                      يبقى النص المعروض كما هو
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
                  className="flex min-h-[58px] items-center justify-between gap-3 px-3 py-3 text-right"
                  style={{ borderColor: 'var(--rawi-border)' }}
                >
                  <div>
                    <p className="text-sm font-bold">
                      تخفيف التشكيل عند تعثّر المحرّك
                    </p>
                    <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                      يحذف الحركات من مسار النطق فقط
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

              {supportsNativeTtsSettings ? (
                <button
                  type="button"
                  onClick={onOpenNativeTtsSettings}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                  style={{
                    backgroundColor: 'var(--rawi-surface)',
                    color: 'var(--rawi-primary)',
                  }}
                >
                  <Mic size={16} />
                  <span>إعدادات أصوات النظام (تنزيل أصوات عربية دون إنترنت)</span>
                </button>
              ) : (
                <p
                  className="px-2 text-xs leading-relaxed"
                  style={{ color: 'var(--rawi-text-soft)' }}
                >
                  فتح إعدادات النطق في النظام متاح مباشرةً في نسخة Android (
                  <span dir="ltr" translate="no" className="font-mono-ltr">
                    com.mirva.rawi
                  </span>
                  ).
                </p>
              )}
            </div>
          )}

          {/* Neural Voices Roadmap */}
          {subPage === 'neural' && (
            <div
              className="flex flex-col gap-3 rounded-3xl p-5"
              style={{ backgroundColor: 'var(--rawi-surface)' }}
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
                    حِزم أصوات عصبية محلية دون اتصال
                  </p>
                </div>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
                نخطط في إصدار مستقل لاحق (
                <span dir="ltr" translate="no" className="font-mono-ltr">
                  v2.0
                </span>
                ) لدعم حِزم أصوات عربية عصبية اختيارية مضغوطة تعمل بالكامل على
                الجهاز (مثل{' '}
                <span dir="ltr" translate="no" className="font-mono-ltr">
                  Piper / ONNX
                </span>
                )، دون أي رفع لنصوصك أو اعتماد على خوادم خارجية. لا توجد ملفات
                للتنزيل في الإصدار الحالي.
              </p>
            </div>
          )}

          {/* Data & Backup */}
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
                className="flex flex-col divide-y rounded-3xl px-5"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                <div className="flex items-center justify-between py-3.5 text-sm">
                  <span style={{ color: 'var(--rawi-text-muted)' }}>عدد الكتب</span>
                  <span className="font-bold tabular-nums">
                    {storageInfo?.bookCount ?? '—'}
                  </span>
                </div>
                <div
                  className="flex items-center justify-between py-3.5 text-sm"
                  style={{ borderColor: 'var(--rawi-border)' }}
                >
                  <span style={{ color: 'var(--rawi-text-muted)' }}>
                    المساحة المستخدمة
                  </span>
                  <span className="font-mono-ltr font-semibold">
                    {storageInfo ? formatBytes(storageInfo.usageBytes) : '—'}
                  </span>
                </div>
                <div
                  className="flex items-center justify-between py-3.5 text-sm"
                  style={{ borderColor: 'var(--rawi-border)' }}
                >
                  <span style={{ color: 'var(--rawi-text-muted)' }}>
                    ملفات الصوت
                  </span>
                  <span className="font-mono-ltr font-semibold">
                    {storageInfo ? formatBytes(storageInfo.audioBytes) : '—'}
                  </span>
                </div>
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
                  <span>تصدير نسخة (JSON)</span>
                </button>

                <button
                  type="button"
                  onClick={() => jsonInputRef.current?.click()}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                  style={{
                    backgroundColor: 'var(--rawi-surface)',
                    color: 'var(--rawi-text)',
                  }}
                >
                  <Upload size={17} />
                  <span>استيراد نسخة (JSON)</span>
                </button>
              </div>

              <section
                className="rounded-3xl p-4"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                {confirmClear ? (
                  <div className="flex flex-col gap-3">
                    <p
                      className="text-sm font-semibold"
                      style={{ color: 'var(--rawi-danger)' }}
                    >
                      سيتم حذف جميع الكتب والعلامات والتقدّم من هذا المتصفح. هل أنت
                      متأكد؟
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

          {/* About & Privacy with Tappable Logo Animation Replay */}
          {subPage === 'about' && (
            <div
              className="flex flex-col items-center gap-4 rounded-3xl p-7 text-center"
              style={{ backgroundColor: 'var(--rawi-surface)' }}
            >
              <button
                type="button"
                onClick={onReplaySplash}
                aria-label="معاينة الأنيميشن"
                className="group flex flex-col items-center gap-2 rounded-3xl p-2 transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--rawi-primary)]"
              >
                <RawiLogo size={72} variant="static" />
                <span
                  className="text-[11px] font-semibold"
                  style={{ color: 'var(--rawi-primary)' }}
                >
                  معاينة الأنيميشن
                </span>
              </button>

              <div>
                <h2 className="text-2xl font-bold">راوي</h2>
                <p
                  className="mt-0.5 text-xs font-semibold tracking-[0.2em]"
                  dir="ltr"
                  translate="no"
                  style={{ color: 'var(--rawi-text-muted)' }}
                >
                  RAWI
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs font-semibold">
                <span className="font-mono-ltr" translate="no">
                  v1.1.0
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className="font-mono-ltr"
                  translate="no"
                  style={{ color: 'var(--rawi-text-muted)' }}
                >
                  {supportsNativeTtsSettings ? 'android-capacitor' : 'web-core'}
                </span>
              </div>

              <p
                className="max-w-md text-sm leading-relaxed"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                تطبيق محلي بالكامل صُمّم لخصوصية القارئ: كتبك، وملفاتك الصوتية،
                واقتباساتك تبقى داخل جهازك وحده ولا تغادره إلى أي خادم خارجي.
              </p>

              <div
                className="mt-2 flex items-center gap-2 text-xs font-semibold"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                <MirvaLeafMark size={17} />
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
