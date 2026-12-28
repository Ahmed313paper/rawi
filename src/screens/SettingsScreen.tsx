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
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppSettings,
  AudioEngineId,
  HighlightMode,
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
import { STYLE_PRESETS } from '../lib/tts/cloudTextPrep';
import { getUsageSummary } from '../lib/tts/usageTracker';
import {
  formatBytes,
  formatRate,
  MISSING_ARABIC_VOICE_NOTICE,
} from '../lib/text/direction';
import { triggerTextDownload } from '../lib/export/bookmarksExport';
import { MirvaLeafMark, RawiLogo } from '../components/RawiLogo';
import { CloudByokPanel } from '../components/CloudByokPanel';
import { NeuralPackPanel } from '../components/NeuralPackPanel';
import { SilmaAdvancedPanel } from '../components/SilmaAdvancedPanel';

interface SettingsScreenProps {
  settings: AppSettings;
  subPage: SettingsSubPage;
  voices: TtsVoiceInfo[];
  onSetSubPage: (page: SettingsSubPage) => void;
  onCloseSettings?: () => void;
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

const GEMINI_VOICE_DROPDOWN = [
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
  const todayUsage = getUsageSummary('today');

  const headerTitle =
    subPage === 'appearance'
      ? 'المظهر والقراءة'
      : subPage === 'voice'
      ? 'الصوت والراوي'
      : subPage === 'advanced'
      ? 'إعدادات متقدّمة (API والأداء)'
      : subPage === 'neural'
      ? 'الأصوات العصبية المحلّية'
      : subPage === 'data'
      ? 'البيانات والأصوات المحلّية'
      : subPage === 'about'
      ? 'عن التطبيق والخصوصية'
      : 'الإعدادات';

  const handleBack = () => {
    if (subPage === 'neural') {
      onSetSubPage('data');
    } else if (subPage) {
      onSetSubPage(null);
    } else if (onCloseSettings) {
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
    onNotify('تم تصدير النسخة الاحتياطية (بدون مفاتيح API).');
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
    badge?: string;
  }> = [
    {
      id: 'appearance',
      title: 'المظهر والقراءة',
      subtitle: 'النظام، داكن، OLED، الخطوط، والتزامن',
      Icon: Palette,
    },
    {
      id: 'voice',
      title: 'الصوت والراوي',
      subtitle: 'المحرّك النشط، الصوت، الأسلوب، والسرعة',
      Icon: Mic,
    },
    {
      id: 'advanced',
      title: 'إعدادات متقدّمة (API والأداء)',
      subtitle: 'مفاتيح السحابة، 429، النطق، وعداد التوكن',
      Icon: SlidersHorizontal,
      badge:
        todayUsage.totalRequests > 0
          ? `اليوم: ${todayUsage.totalRequests} طلباً`
          : undefined,
    },
    {
      id: 'data',
      title: 'البيانات والأصوات المحلّية',
      subtitle: 'حزم أوفلاين، المساحة، والنسخ الاحتياطي',
      Icon: Database,
      badge: getNeuralStatusLabel(neuralStatus),
    },
    {
      id: 'about',
      title: 'عن التطبيق والخصوصية',
      subtitle: 'راوي MIRVA • v2.1.0 / ميرفا',
      Icon: Info,
    },
  ];

  const activeEngine = settings.audioEngine;
  const syncOffset = settings.syncOffsetSec ?? 0;
  const highlightMode: HighlightMode = settings.highlightMode || 'word';

  return (
    <div
      className="flex h-full min-h-0 w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--rawi-bg)', color: 'var(--rawi-text)' }}
    >
      {/* Header */}
      <header
        className="shrink-0 pt-safe"
        style={{
          backgroundColor: 'var(--rawi-surface)',
          borderBottom: '1px solid var(--rawi-border)',
        }}
      >
        <div className="mx-auto flex h-[54px] max-w-3xl items-center justify-between px-4">
          <h1 className="truncate text-base font-bold">{headerTitle}</h1>
          {subPage !== null && (
            <button
              type="button"
              onClick={handleBack}
              aria-label="رجوع"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--rawi-surface-2)]"
            >
              <ArrowLeft size={20} />
            </button>
          )}
        </div>
      </header>

      <main className="rawi-scroll min-h-0 flex-1 overflow-y-auto overflow-x-clip">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-5 pb-12">
          {/* Root Settings: Arrab-inspired solid branded RAWI teal Hero Card + 5 clean rows */}
          {subPage === null && (
            <div className="flex flex-col gap-4">
              <div
                className="flex items-center gap-4 rounded-2xl p-5 shadow-sm"
                style={{
                  background: 'linear-gradient(135deg, #1D7D7E 0%, #13585A 100%)',
                  color: '#FFFFFF',
                }}
              >
                <button
                  type="button"
                  onClick={onReplaySplash}
                  aria-label="تشغيل مقدّمة راوي"
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl transition-transform active:scale-95"
                  style={{ backgroundColor: 'rgba(255,255,255,0.16)' }}
                >
                  <RawiLogo size={42} variant="static" withBackdrop={false} />
                </button>
                <div className="min-w-0 flex-1 text-right">
                  <h2 className="text-lg font-bold tracking-tight text-white">
                    راوي / RAWI
                  </h2>
                  <p
                    dir="ltr"
                    translate="no"
                    className="font-mono-ltr mt-1 text-xs font-medium"
                    style={{ color: 'rgba(255,255,255,0.88)' }}
                  >
                    v2.1.0 · com.mirva.rawi
                  </p>
                </div>
              </div>

              <div
                className="divide-y rounded-3xl px-2"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                }}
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
                              backgroundColor: 'var(--rawi-surface-2)',
                              color: 'var(--rawi-text-muted)',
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

              {/* Calm MIRVA Footer Card */}
              <div
                className="flex flex-col items-center gap-2 rounded-2xl p-4 text-center text-xs"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                  color: 'var(--rawi-text-muted)',
                }}
              >
                <p className="max-w-md leading-relaxed">
                  راوي أداة قراءة واستماع عربية محلية ضمن منظومة ميرفا (MIRVA). كتبك
                  وعلاماتك ومفاتيحك تبقى داخل جهازك.
                </p>
                <div className="flex items-center gap-2 font-semibold">
                  <MirvaLeafMark size={16} />
                  <span dir="ltr" translate="no" className="font-mono-ltr">
                    MIRVA / ميرفا · v2.1.0
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Row 1: Appearance, Reading & Highlight Calibration */}
          {subPage === 'appearance' && (
            <div className="flex flex-col gap-6">
              <section>
                <h2 className="mb-2.5 text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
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
                          backgroundColor: active ? 'var(--rawi-primary)' : 'var(--rawi-surface)',
                          color: active ? 'var(--rawi-on-primary)' : 'var(--rawi-text)',
                        }}
                      >
                        <span translate={opt.id === 'oled' ? 'no' : undefined}>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <h2 className="mb-2.5 text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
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
                          backgroundColor: active ? 'var(--rawi-accent-tint)' : 'var(--rawi-surface)',
                          color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <h2 className="mb-2.5 text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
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
                          backgroundColor: active ? 'var(--rawi-accent-tint)' : 'var(--rawi-surface)',
                          color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Highlight Mode & Sync Calibration */}
              <section
                className="flex flex-col gap-4 rounded-3xl p-5"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                <div>
                  <h2 className="mb-2 text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
                    نمط التظليل أثناء الاستماع
                  </h2>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'word', label: 'تظليل الكلمة' },
                        { id: 'sentence', label: 'تظليل الجملة' },
                      ] as Array<{ id: HighlightMode; label: string }>
                    ).map((opt) => {
                      const active = highlightMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void onUpdateSettings({ highlightMode: opt.id })}
                          className="min-h-[44px] rounded-2xl text-sm font-semibold"
                          style={{
                            backgroundColor: active ? 'var(--rawi-accent-tint)' : 'var(--rawi-surface-2)',
                            color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div dir="ltr">
                  <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                    <span className="font-mono-ltr tabular-nums" translate="no">
                      {syncOffset >= 0 ? `+${syncOffset.toFixed(2)}s` : `${syncOffset.toFixed(2)}s`}
                    </span>
                    <span dir="rtl" style={{ color: 'var(--rawi-text-muted)' }}>
                      معايرة تزامن الكلمات (السحابة)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.5}
                    max={0.5}
                    step={0.05}
                    value={syncOffset}
                    onChange={(e) =>
                      void onUpdateSettings({ syncOffsetSec: Number(e.target.value) })
                    }
                    className="rawi-range"
                  />
                </div>
              </section>
            </div>
          )}

          {/* Row 2: Voice & Narrator (Everyday Essentials ONLY — shows active engine only!) */}
          {subPage === 'voice' && (
            <div className="flex flex-col gap-5">
              {/* Clean 4-option segmented engine selector */}
              <div
                className="grid grid-cols-2 gap-1.5 rounded-2xl p-1.5 sm:grid-cols-4"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                {(
                  [
                    { id: 'silma_tts', label: 'SILMA (مجاني)' },
                    { id: 'cloud_byok', label: 'سحابي (Gemini)' },
                    { id: 'neural_local', label: 'عصبي محلي' },
                    { id: 'system', label: 'الجهاز (احتياطي)' },
                  ] as Array<{ id: AudioEngineId; label: string }>
                ).map((opt) => {
                  const active = activeEngine === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void onUpdateSettings({ audioEngine: opt.id })}
                      className="min-h-[42px] rounded-xl px-2 text-xs font-bold transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--rawi-primary)' : 'transparent',
                        color: active ? 'var(--rawi-on-primary)' : 'var(--rawi-text-muted)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Active Engine Controls ONLY */}
              {activeEngine === 'silma_tts' && (
                <section
                  className="flex flex-col gap-4 rounded-3xl p-5"
                  style={{ backgroundColor: 'var(--rawi-surface)' }}
                >
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
                    يُرسل النص إلى مساحة Hugging Face العامة · يُفضَّل عدم استخدامه للفصول الخاصة غير المنشورة.
                  </p>

                  <div dir="ltr">
                    <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                      <span className="tabular-nums" translate="no">{formatRate(settings.ttsRate)}</span>
                      <span style={{ color: 'var(--rawi-text-muted)' }}>السرعة</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.0}
                      step={0.05}
                      value={settings.ttsRate}
                      onChange={(e) => void onUpdateSettings({ ttsRate: Number(e.target.value) })}
                      className="rawi-range"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => onSetSubPage('advanced')}
                    className="flex min-h-[42px] items-center justify-center gap-2 rounded-2xl text-xs font-semibold"
                    style={{ backgroundColor: 'var(--rawi-surface-2)', color: 'var(--rawi-primary)' }}
                  >
                    <SlidersHorizontal size={14} />
                    <span>إعدادات SILMA، رابط مخصّص، ورمز HF</span>
                  </button>
                </section>
              )}
              {activeEngine === 'system' && (
                <section
                  className="flex flex-col gap-4 rounded-3xl p-5"
                  style={{ backgroundColor: 'var(--rawi-surface)' }}
                >
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label htmlFor="rawi-settings-voice" className="text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
                        صوت الجهاز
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
                        <span>تحديث</span>
                      </button>
                    </div>
                    <select
                      id="rawi-settings-voice"
                      value={settings.ttsVoiceName}
                      onChange={(e) => void onUpdateSettings({ ttsVoiceName: e.target.value })}
                      className="h-11 w-full rounded-xl px-3 text-sm outline-none"
                      style={{ backgroundColor: 'var(--rawi-surface-2)', color: 'var(--rawi-text)' }}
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
                    </select>
                    {grouped.arabic.length === 0 && (
                      <p
                        className="mt-2.5 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
                        style={{ backgroundColor: 'var(--rawi-warning-bg)', color: 'var(--rawi-warning)' }}
                      >
                        {MISSING_ARABIC_VOICE_NOTICE}
                      </p>
                    )}
                  </div>

                  <div dir="ltr">
                    <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                      <span className="tabular-nums" translate="no">{formatRate(settings.ttsRate)}</span>
                      <span style={{ color: 'var(--rawi-text-muted)' }}>السرعة</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.0}
                      step={0.05}
                      value={settings.ttsRate}
                      onChange={(e) => void onUpdateSettings({ ttsRate: Number(e.target.value) })}
                      className="rawi-range"
                    />
                  </div>

                  <div dir="ltr">
                    <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                      <span className="tabular-nums" translate="no">{settings.ttsPitch.toFixed(2)}</span>
                      <span style={{ color: 'var(--rawi-text-muted)' }}>النبرة</span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.3}
                      step={0.05}
                      value={settings.ttsPitch}
                      onChange={(e) => void onUpdateSettings({ ttsPitch: Number(e.target.value) })}
                      className="rawi-range"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => onPreviewVoice(SAMPLE_ARABIC)}
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                    style={{ backgroundColor: 'var(--rawi-primary)', color: 'var(--rawi-on-primary)' }}
                  >
                    <Play size={16} />
                    <span>تجربة الصوت</span>
                  </button>

                  {supportsNativeTtsSettings && (
                    <button
                      type="button"
                      onClick={onOpenNativeTtsSettings}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl text-xs font-semibold"
                      style={{ backgroundColor: 'var(--rawi-surface-2)', color: 'var(--rawi-primary)' }}
                    >
                      <Mic size={15} />
                      <span>فتح إعدادات أصوات الجهاز</span>
                    </button>
                  )}
                </section>
              )}

              {activeEngine === 'cloud_byok' && (
                <section
                  className="flex flex-col gap-4 rounded-3xl p-5"
                  style={{ backgroundColor: 'var(--rawi-surface)' }}
                >
                  <div>
                    <label htmlFor="rawi-quick-cloud-voice" className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
                      الصوت السحابي
                    </label>
                    <select
                      id="rawi-quick-cloud-voice"
                      dir="ltr"
                      value={settings.cloudConfig.voiceId}
                      onChange={(e) =>
                        void onUpdateSettings({
                          cloudConfig: { ...settings.cloudConfig, voiceId: e.target.value },
                        })
                      }
                      className="font-mono-ltr h-11 w-full rounded-xl px-3 text-xs outline-none"
                      style={{ backgroundColor: 'var(--rawi-surface-2)', color: 'var(--rawi-text)' }}
                    >
                      {GEMINI_VOICE_DROPDOWN.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="rawi-quick-style-preset" className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--rawi-text-soft)' }}>
                      قالب الأسلوب
                    </label>
                    <select
                      id="rawi-quick-style-preset"
                      value={
                        STYLE_PRESETS.find((p) => p.prompt === (settings.cloudConfig.style || '').trim())?.id ||
                        'custom'
                      }
                      onChange={(e) => {
                        const found = STYLE_PRESETS.find((p) => p.id === e.target.value);
                        if (found) {
                          void onUpdateSettings({
                            cloudConfig: { ...settings.cloudConfig, style: found.prompt },
                          });
                        }
                      }}
                      className="h-11 w-full rounded-xl px-3 text-sm outline-none"
                      style={{ backgroundColor: 'var(--rawi-surface-2)', color: 'var(--rawi-text)' }}
                    >
                      {STYLE_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                      <option value="custom">مخصّص (من الإعدادات المتقدّمة)</option>
                    </select>
                  </div>

                  <div dir="ltr">
                    <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                      <span className="tabular-nums" translate="no">{formatRate(settings.ttsRate)}</span>
                      <span style={{ color: 'var(--rawi-text-muted)' }}>السرعة</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.0}
                      step={0.05}
                      value={settings.ttsRate}
                      onChange={(e) => void onUpdateSettings({ ttsRate: Number(e.target.value) })}
                      className="rawi-range"
                    />
                    <p dir="rtl" className="mt-1.5 text-[11px]" style={{ color: 'var(--rawi-text-soft)' }}>
                      يفضّل إبقاء السرعة بين 0.94 و1.00 والتحكّم بالبطء من قالب الأسلوب لحفظ صفاء الصوت.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSetSubPage('advanced')}
                    className="flex min-h-[42px] items-center justify-center gap-2 rounded-2xl text-xs font-semibold"
                    style={{ backgroundColor: 'var(--rawi-surface-2)', color: 'var(--rawi-primary)' }}
                  >
                    <SlidersHorizontal size={14} />
                    <span>مفتاح API، النماذج، وعداد التوكن</span>
                  </button>
                </section>
              )}

              {activeEngine === 'neural_local' && (
                <section
                  className="flex flex-col gap-3 rounded-3xl p-5"
                  style={{ backgroundColor: 'var(--rawi-surface)' }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-xl"
                      style={{ backgroundColor: 'var(--rawi-accent-tint)', color: 'var(--rawi-primary)' }}
                    >
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <p className="text-sm font-bold">
                        الحالة: {getNeuralStatusLabel(neuralStatus)}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                        {neuralPacks.length} حزمة مثبّتة محلياً
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSetSubPage('neural')}
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                    style={{ backgroundColor: 'var(--rawi-primary)', color: 'var(--rawi-on-primary)' }}
                  >
                    <span>إدارة حزم الأصوات المحلّية</span>
                  </button>
                </section>
              )}

              {/* Shared Breathing Pause Profile */}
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
                        onClick={() => void onUpdateSettings({ pauseProfile: opt.id })}
                        className="min-h-[44px] rounded-2xl text-sm font-semibold"
                        style={{
                          backgroundColor: active ? 'var(--rawi-accent-tint)' : 'var(--rawi-surface-2)',
                          color: active ? 'var(--rawi-primary)' : 'var(--rawi-text)',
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

          {/* Row 3: Advanced Settings (SILMA + Gemini API, 429 fallback, chunk size, text prep, token counter) */}
          {subPage === 'advanced' && (
            <div className="flex flex-col gap-5">
              <SilmaAdvancedPanel
                settings={settings}
                sampleText={SAMPLE_ARABIC}
                onUpdateSettings={onUpdateSettings}
                onNotify={onNotify}
              />
              <CloudByokPanel
                settings={settings}
                sampleText={SAMPLE_ARABIC}
                onUpdateSettings={onUpdateSettings}
                onNotify={onNotify}
              />
            </div>
          )}

          {/* Offline Neural Voice Pack Manager */}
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

          {/* Row 4: Data & Offline Voices */}
          {subPage === 'data' && (
            <div className="flex flex-col gap-4">
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleImportBackup}
              />

              <button
                type="button"
                onClick={() => onSetSubPage('neural')}
                className="flex min-h-[64px] w-full items-center gap-3.5 rounded-3xl px-4 py-3 text-right"
                style={{
                  backgroundColor: 'var(--rawi-surface)',
                  border: '1px solid var(--rawi-border)',
                }}
              >
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: 'var(--rawi-accent-tint)', color: 'var(--rawi-primary)' }}
                >
                  <Sparkles size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">الأصوات العصبية المحلّية</p>
                  <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
                    {getNeuralStatusLabel(neuralStatus)} · {neuralPacks.length} حزمة
                  </p>
                </div>
                <ChevronLeft size={18} style={{ color: 'var(--rawi-text-soft)' }} />
              </button>

              <section
                className="flex flex-col divide-y rounded-3xl px-5"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                <div className="flex items-center justify-between py-3.5 text-sm">
                  <span style={{ color: 'var(--rawi-text-muted)' }}>عدد الكتب</span>
                  <span className="font-bold tabular-nums">{storageInfo?.bookCount ?? '—'}</span>
                </div>
                <div className="flex items-center justify-between py-3.5 text-sm" style={{ borderColor: 'var(--rawi-border)' }}>
                  <span style={{ color: 'var(--rawi-text-muted)' }}>المساحة المستخدمة</span>
                  <span className="font-mono-ltr font-semibold">
                    {storageInfo ? formatBytes(storageInfo.usageBytes) : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-3.5 text-sm" style={{ borderColor: 'var(--rawi-border)' }}>
                  <span style={{ color: 'var(--rawi-text-muted)' }}>ذاكرة الصوت السحابي</span>
                  <span className="font-mono-ltr font-semibold">
                    {storageInfo ? formatBytes(storageInfo.cloudCacheBytes) : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-3.5 text-sm" style={{ borderColor: 'var(--rawi-border)' }}>
                  <span style={{ color: 'var(--rawi-text-muted)' }}>حزم الأصوات العصبية</span>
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
                  style={{ backgroundColor: 'var(--rawi-primary)', color: 'var(--rawi-on-primary)' }}
                >
                  <Download size={17} />
                  <span>تصدير نسخة (JSON)</span>
                </button>
                <button
                  type="button"
                  onClick={() => jsonInputRef.current?.click()}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
                  style={{ backgroundColor: 'var(--rawi-surface)', color: 'var(--rawi-text)' }}
                >
                  <Upload size={17} />
                  <span>استيراد نسخة (JSON)</span>
                </button>
              </div>

              <section className="rounded-3xl p-4" style={{ backgroundColor: 'var(--rawi-surface)' }}>
                {confirmClear ? (
                  <div className="flex flex-col gap-3">
                    <p className="text-sm font-semibold" style={{ color: 'var(--rawi-danger)' }}>
                      سيتم حذف جميع الكتب والعلامات والتقدّم من هذا الجهاز. هل أنت متأكد؟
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
                    style={{ backgroundColor: 'var(--rawi-danger-bg)', color: 'var(--rawi-danger)' }}
                  >
                    <Trash2 size={16} />
                    <span>مسح جميع البيانات المحلية</span>
                  </button>
                )}
              </section>
            </div>
          )}

          {/* Row 5: About & Privacy */}
          {subPage === 'about' && (
            <div
              className="flex flex-col items-center gap-4 rounded-3xl p-7 text-center"
              style={{ backgroundColor: 'var(--rawi-surface)' }}
            >
              <button
                type="button"
                onClick={onReplaySplash}
                aria-label="معاينة الأنيميشن"
                className="flex flex-col items-center gap-2 rounded-3xl p-2 transition-transform active:scale-95"
              >
                <RawiLogo size={72} variant="static" />
                <span className="text-[11px] font-semibold" style={{ color: 'var(--rawi-primary)' }}>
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
                <span className="font-mono-ltr" translate="no">v2.1.0</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-ltr" translate="no" style={{ color: 'var(--rawi-text-muted)' }}>
                  {supportsNativeTtsSettings ? 'android-capacitor' : 'web-core'}
                </span>
              </div>

              <p className="max-w-md text-sm leading-relaxed" style={{ color: 'var(--rawi-text-muted)' }}>
                تطبيق محلي بالكامل صُمّم لخصوصية القارئ: كتبك، وملفاتك الصوتية،
                واقتباساتك، ومفاتيح API الخاصة بك تبقى داخل جهازك وحده.
              </p>

              <div className="mt-2 flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--rawi-text-muted)' }}>
                <MirvaLeafMark size={17} />
                <span>راوي</span>
                <span dir="ltr" translate="no" className="font-mono-ltr">
                  MIRVA • v2.1.0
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
