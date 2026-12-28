import React, { useState } from 'react';
import { BarChart3, RotateCcw } from 'lucide-react';
import {
  getUsageSummary,
  resetUsageStats,
  type UsageScope,
} from '../lib/tts/usageTracker';

interface CloudUsageCardProps {
  refreshKey?: number;
  onNotify: (msg: string) => void;
}

const RPD_REFERENCE_CAP = 100;

export const CloudUsageCard: React.FC<CloudUsageCardProps> = ({
  refreshKey = 0,
  onNotify,
}) => {
  const [scope, setScope] = useState<UsageScope>('today');
  const [confirmReset, setConfirmReset] = useState(false);
  const [localTick, setLocalTick] = useState(0);

  // Force re-read when refreshKey or localTick changes
  void refreshKey;
  void localTick;
  const summary = getUsageSummary(scope);

  const handleReset = () => {
    resetUsageStats();
    setConfirmReset(false);
    setLocalTick((t) => t + 1);
    onNotify('تم تصفير عدّاد الاستهلاك المحلي.');
  };

  return (
    <div
      className="flex flex-col gap-3 rounded-2xl p-4"
      style={{
        backgroundColor: 'var(--rawi-surface-2)',
        border: '1px solid var(--rawi-border)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 size={16} style={{ color: 'var(--rawi-primary)' }} />
          <h4 className="text-xs font-bold">عداد الاستهلاك والتوكن (محلي)</h4>
        </div>
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'today', label: 'اليوم' },
              { id: 'month', label: 'الشهر' },
              { id: 'all', label: 'الإجمالي' },
            ] as Array<{ id: UsageScope; label: string }>
          ).map((tab) => {
            const active = scope === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScope(tab.id)}
                className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                style={{
                  backgroundColor: active
                    ? 'var(--rawi-primary)'
                    : 'var(--rawi-surface)',
                  color: active
                    ? 'var(--rawi-on-primary)'
                    : 'var(--rawi-text-muted)',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Top KPI Grid */}
      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div
          className="rounded-xl p-2.5"
          style={{ backgroundColor: 'var(--rawi-surface)' }}
        >
          <p className="text-[10px]" style={{ color: 'var(--rawi-text-soft)' }}>
            الطلبات
          </p>
          <p dir="ltr" translate="no" className="font-mono-ltr mt-0.5 text-sm font-bold">
            {summary.totalRequests}
          </p>
        </div>
        <div
          className="rounded-xl p-2.5"
          style={{ backgroundColor: 'var(--rawi-surface)' }}
        >
          <p className="text-[10px]" style={{ color: 'var(--rawi-text-soft)' }}>
            إجمالي التوكن
          </p>
          <p dir="ltr" translate="no" className="font-mono-ltr mt-0.5 text-sm font-bold">
            {summary.anyEstimated ? '~' : ''}
            {summary.totalTokens.toLocaleString('en-US')}
          </p>
        </div>
        <div
          className="rounded-xl p-2.5"
          style={{ backgroundColor: 'var(--rawi-surface)' }}
        >
          <p className="text-[10px]" style={{ color: 'var(--rawi-text-soft)' }}>
            التكلفة التقديرية
          </p>
          <p dir="ltr" translate="no" className="font-mono-ltr mt-0.5 text-sm font-bold">
            ${summary.totalEstimatedCostUsd.toFixed(4)}
          </p>
        </div>
        <div
          className="rounded-xl p-2.5"
          style={{ backgroundColor: 'var(--rawi-surface)' }}
        >
          <p className="text-[10px]" style={{ color: 'var(--rawi-text-soft)' }}>
            تم توفيره (كاش)
          </p>
          <p dir="ltr" translate="no" className="font-mono-ltr mt-0.5 text-sm font-bold">
            {summary.totalCacheHits} · ~{summary.totalSavedTokens.toLocaleString('en-US')}
          </p>
        </div>
      </div>

      {/* Per-Model Breakdown with RPD bar vs 100 */}
      {summary.rows.length > 0 ? (
        <div className="flex flex-col gap-2">
          {summary.rows.map((row) => {
            const pct = Math.min(100, Math.round((row.requests / RPD_REFERENCE_CAP) * 100));
            return (
              <div
                key={row.modelId}
                className="flex flex-col gap-1.5 rounded-xl p-2.5 text-[11px]"
                style={{ backgroundColor: 'var(--rawi-surface)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span dir="ltr" translate="no" className="font-mono-ltr font-bold">
                    {row.modelId}
                  </span>
                  <span dir="ltr" translate="no" className="font-mono-ltr" style={{ color: 'var(--rawi-text-muted)' }}>
                    {row.requests}/{RPD_REFERENCE_CAP} RPD · ${row.estimatedCostUsd.toFixed(4)}
                    {row.hits429 > 0 ? ` · 429×${row.hits429}` : ''}
                  </span>
                </div>
                {scope === 'today' && (
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--rawi-surface-2)' }}
                  >
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor:
                          pct >= 90 ? '#b91c1c' : 'var(--rawi-primary)',
                      }}
                    />
                  </div>
                )}
                <p
                  dir="ltr"
                  translate="no"
                  className="font-mono-ltr text-[10px]"
                  style={{ color: 'var(--rawi-text-soft)' }}
                >
                  in: {row.estimated ? '~' : ''}
                  {row.inputTokens.toLocaleString('en-US')} · out:{' '}
                  {row.estimated ? '~' : ''}
                  {row.outputTokens.toLocaleString('en-US')}
                </p>
              </div>
            );
          })}
          {scope === 'today' && (
            <p className="text-[10px]" style={{ color: 'var(--rawi-text-soft)' }}>
              شريط الطلبات مرجع يومي تقريبي لكل نموذج (100 طلب — Tier 1).
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs" style={{ color: 'var(--rawi-text-muted)' }}>
          لا توجد طلبات مسجّلة في هذه الفترة بعد.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--rawi-border)' }}>
        <p className="text-[10px]" style={{ color: 'var(--rawi-text-soft)' }}>
          أرقام تقديرية محلية — الفوترة والحدود الفعلية تظهر داخل Google AI Studio.
        </p>
        {confirmReset ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--rawi-surface)' }}
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="rounded-lg px-2.5 py-1 text-[11px] font-bold text-white"
              style={{ backgroundColor: '#b91c1c' }}
            >
              تأكيد التصفير
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
            style={{
              backgroundColor: 'var(--rawi-surface)',
              color: 'var(--rawi-text-muted)',
            }}
          >
            <RotateCcw size={12} />
            <span>تصفير العداد</span>
          </button>
        )}
      </div>
    </div>
  );
};
