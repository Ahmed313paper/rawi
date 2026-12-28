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
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { CloudByokPanel } from '../components/CloudByokPanel';
import { NeuralPackPanel } from '../components/NeuralPackPanel';
import { getUsageSummary } from '../lib/tts/usageTracker';
import type {
  AppSettings,
  AudioEngineId,
  NeuralPackStatus,
  NeuralVoicePack,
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
  computeNeuralPackStatus,
  getNeuralRuntimeInfo,
  getNeuralStatusLabel,
  listInstalledNeuralPacks,
  type NeuralRuntimeInfo,
} from '../lib/tts/neuralPackManager';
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
  onRefreshVoices: () => Promise<void>;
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
  onRefreshVoices,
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
    cloudCacheBytes: number;
    neuralPacksBytes: number;
    bookCount: number;
  } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  // Neural packs & runtime state
  const [neuralPacks, setNeuralPacks] = useState<NeuralVoicePack[]>([]);
  const [neuralRuntime, setNeuralRuntime] = useState<NeuralRuntimeInfo | null>(null);

  const neuralStatus: NeuralPackStatus = computeNeuralPackStatus(
    neuralPacks,
    settings.activeNeuralPackId,
    Boolean(neuralRuntime?.available),
  );

  useEffect(() => {
    void Promise.all([listInstalledNeuralPacks(), getNeuralRuntimeInfo()]).then(
      ([packs, runtime]) => {
        setNeuralPacks(packs);
        setNeuralRuntime(runtime);
      },
    );
  }, [subPage]);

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
      ? 'الأصوات العصبية المحلّية'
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

  const todayUsage = getUsageSummary('today');

  const menuRows: Array<{
    id: Exclude<SettingsSubPage, null>;
    title: string;
    subtitle: string;
    Icon: React.FC<{ size?: number }>;
    badge?: string;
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
      subtitle: 'مصدر الصوت، السرعة، النبرة، والوقفات',
      Icon: Mic,
      badge:
        todayUsage.totalRequests > 0
          ? `اليوم: ${todayUsage.totalRequests} طلباً · ${todayUsage.anyEstimated ? '~' : ''}${todayUsage.totalTokens}`
          : undefined,
    },
    {
      id: 'neural',
      title: 'الأصوات العصبية المحلّية',
      subtitle: 'تحميل وإدارة حزم الأصوات أوفلاين',
      Icon: Sparkles,
      badge: getNeuralStatusLabel(neuralStatus),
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
      subtitle: 'راوي MIRVA • v2.0.0 / ميرفا',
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
          {/* Root Menu with RAWI Hero Card */}
          {subPage === null && (
            <div className="flex flex-col gap-4">
              {/* Calm RAWI Hero Card */}
              <div
                className="flex items-center gap-3.5 rounded-2xl p-4"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                }}
              >
                <button
                  type="button"
                  onClick={onReplaySplash}
                  aria-label="تشغيل مقدّمة راوي"
                  className="shrink-0 rounded-2xl transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rawi-primary)]"
                >
                  <RawiLogo size={52} variant="static" />
                </button>

                <button
                  type="button"
                  onClick={() => onSetSubPage('about')}
                  className="flex min-w-0 flex-1 items-center gap-2 text-right"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-bold leading-tight">راوي</p>
                    <p
                      className="mt-0.5 truncate text-xs"
                      style={{ color: 'var(--rawi-text-muted)' }}
                    >
                      قارئك الصوتي المحلي · أوفلاين وأونلاين اختياري
                    </p>
                    <div
                      dir="ltr"
                      translate="no"
                      className="mt-2 flex flex-wrap items-center gap-1.5"
                    >
                      <span
                        className="font-mono-ltr rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: '#7BC9C9',
                          color: '#0B1B1B',
                        }}
                      >
                        RAWI v2.0.0
                      </span>
                      <span
                        className="font-mono-ltr rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: 'var(--rawi-surface-2)',
                          color: 'var(--rawi-text-muted)',
                        }}
                      >
                        MIRVA · ميرفا
                      </span>
                    </div>
                  </div>
                  <ChevronLeft
                    size={18}
                    className="shrink-0"
                    style={{ color: 'var(--rawi-text-soft)' }}
                  />
                </button>
              </div>

              <div
                className="divide-y rounded-3xl px-2"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                {menuRows.map(({ id, title, subtitle, Icon, badge }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSetSubPage(id)}
                    className="flex min-h-[66px] w-full items-center gap-3.5 rounded-2xl px-2.5 py-3 text-right transition-colors hover:bg-[var(--rawi-surface-2)]"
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
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold">{title}</p>
                        {badge && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor:
                                neuralStatus === 'ready'
                                  ? 'var(--rawi-accent-tint)'
                                  : 'var(--rawi-surface-2)',
                              color:
                                neuralStatus === 'ready'
                                  ? 'var(--rawi-primary)'
                                  : 'var(--rawi-text-muted)',
                            }}
                          >
                            {badge}
                          </span>
                        )}
                      </div>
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
              {/* Unified 3-Engine Selector */}
              <section
                className="flex flex-col gap-2.5 rounded-3xl p-5"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                <h2 className="text-sm font-bold">مصدر الصوت</h2>
                <div className="flex flex-col gap-2">
                  {(
                    [
                      {
                        id: 'system' as AudioEngineId,
                        title: 'صوت الجهاز (محلي · افتراضي)',
                        subtitle: 'يعمل مباشرة بدون إنترنت · تظليل دقيق للكلمات',
                      },
                      {
                        id: 'neural_local' as AudioEngineId,
                        title: 'صوت عصبي محلي (أوفلاين)',
                        subtitle:
                          neuralStatus === 'ready'
                            ? 'الحزمة جاهزة للتشغيل دون إنترنت'
                            : 'جودة أنعم بعد تحميل الحزمة — اضغط لإدارة الحزم',
                      },
                      {
                        id: 'cloud_byok' as AudioEngineId,
                        title: 'راوٍ سحابي (أونلاين · BYOK)',
                        subtitle: 'يحتاج إنترنت ومفتاح API خاص بك',
                      },
                    ]
                  ).map((opt) => {
                    const active = settings.audioEngine === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          void onUpdateSettings({ audioEngine: opt.id });
                          if (opt.id === 'neural_local' && neuralPacks.length === 0) {
                            onSetSubPage('neural');
                          }
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-right transition-colors"
                        style={{
                          backgroundColor: active
                            ? 'var(--rawi-accent-tint)'
                            : 'var(--rawi-surface-2)',
                          border: active
                            ? '1px solid var(--rawi-primary)'
                            : '1px solid transparent',
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <p
                            className="text-sm font-bold"
                            style={{
                              color: active
                                ? 'var(--rawi-primary)'
                                : 'var(--rawi-text)',
                            }}
                          >
                            {opt.title}
                          </p>
                          <p
                            className="mt-0.5 text-xs"
                            style={{ color: 'var(--rawi-text-muted)' }}
                          >
                            {opt.subtitle}
                          </p>
                        </div>
                        {opt.id === 'neural_local' && (
                          <span
                            className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: 'var(--rawi-surface)',
                              color: 'var(--rawi-text-muted)',
                            }}
                          >
                            {getNeuralStatusLabel(neuralStatus)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Fallback Chain toggle */}
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateSettings({
                      enableEngineFallback: !settings.enableEngineFallback,
                    })
                  }
                  className="mt-1 flex min-h-[46px] items-center justify-between gap-3 border-t pt-3 text-right"
                  style={{ borderColor: 'var(--rawi-border)' }}
                >
                  <div>
                    <p className="text-xs font-bold">التحويل التلقائي عند التعذّر</p>
                    <p className="text-[11px]" style={{ color: 'var(--rawi-text-muted)' }}>
                      ينتقل مؤقتاً لصوت الجهاز عند انقطاع الشبكة أو نفاد الحصة
                    </p>
                  </div>
                  <span
                    className="text-xs font-bold"
                    style={{
                      color: settings.enableEngineFallback
                        ? 'var(--rawi-primary)'
                        : 'var(--rawi-text-soft)',
                    }}
                  >
                    {settings.enableEngineFallback ? 'مفعّل' : 'متوقف'}
                  </span>
                </button>
              </section>

              {/* Engine 3: Cloud BYOK Collapsible Panel */}
              {settings.audioEngine === 'cloud_byok' && (
                <CloudByokPanel
                  settings={settings}
                  sampleText={SAMPLE_ARABIC}
                  onUpdateSettings={onUpdateSettings}
                  onNotify={onNotify}
                />
              )}

              <section
                className="flex flex-col gap-4 rounded-3xl p-5"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <label
                      htmlFor="rawi-settings-voice"
                      className="block text-xs font-semibold"
                      style={{ color: 'var(--rawi-text-soft)' }}
                    >
                      صوت الجهاز المستخدم
                    </label>
                    <button
                      type="button"
                      onClick={() => void onRefreshVoices()}
                      className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                      style={{
                        backgroundColor: 'var(--rawi-surface-2)',
                        color: 'var(--rawi-primary)',
                      }}
                    >
                      <RefreshCw size={12} />
                      <span>تحديث قائمة الأصوات</span>
                    </button>
                  </div>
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
                  {settings.audioEngine === 'cloud_byok' && (
                    <p
                      dir="rtl"
                      className="mt-1.5 text-[11px] leading-relaxed"
                      style={{ color: 'var(--rawi-text-soft)' }}
                    >
                      يفضّل إبقاء السرعة بين 0.94 و1.00 والتحكّم بالبطء من قالب الأسلوب
                      لحفظ صفاء الصوت.
                    </p>
                  )}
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
                  <span>فتح إعدادات أصوات الجهاز</span>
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

          {/* Neural Voice Pack Manager */}
          {subPage === 'neural' && (
            <NeuralPackPanel
              settings={settings}
              packs={neuralPacks}
              runtime={neuralRuntime}
              onPacksChanged={async () => {
                const updated = await listInstalledNeuralPacks();
                setNeuralPacks(updated);
              }}
              onUpdateSettings={onUpdateSettings}
              onNotify={onNotify}
            />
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
                    ملفات الصوت المستوردة
                  </span>
                  <span className="font-mono-ltr font-semibold">
                    {storageInfo ? formatBytes(storageInfo.audioBytes) : '—'}
                  </span>
                </div>
                <div
                  className="flex items-center justify-between py-3.5 text-sm"
                  style={{ borderColor: 'var(--rawi-border)' }}
                >
                  <span style={{ color: 'var(--rawi-text-muted)' }}>
                    ذاكرة الصوت السحابي المؤقتة
                  </span>
                  <span className="font-mono-ltr font-semibold">
                    {storageInfo ? formatBytes(storageInfo.cloudCacheBytes) : '—'}
                  </span>
                </div>
                <div
                  className="flex items-center justify-between py-3.5 text-sm"
                  style={{ borderColor: 'var(--rawi-border)' }}
                >
                  <span style={{ color: 'var(--rawi-text-muted)' }}>
                    حزم الأصوات العصبية
                  </span>
                  <span className="font-mono-ltr font-semibold">
                    {storageInfo ? formatBytes(storageInfo.neuralPacksBytes) : '—'}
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
                  v2.0.0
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
                <span>راوي</span>
                <span dir="ltr" translate="no" className="font-mono-ltr">
                  MIRVA • v2.0.0
                </span>
                <span aria-hidden="true">/</span>
                <span>ميرفا</span>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
