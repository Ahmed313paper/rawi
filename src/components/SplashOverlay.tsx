import React, { useEffect, useState } from 'react';
import { MirvaLeafMark, RawiLogo } from './RawiLogo';

interface SplashOverlayProps {
  onDone: () => void;
}

export const SplashOverlay: React.FC<SplashOverlayProps> = ({ onDone }) => {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const exitAt = reduced ? 900 : 1220;
    const doneAt = reduced ? 1050 : 1520;

    const t1 = window.setTimeout(() => setExiting(true), exitAt);
    const t2 = window.setTimeout(() => onDone(), doneAt);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [onDone]);

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-between px-6 select-none ${
        exiting ? 'rawi-splash-exit pointer-events-none' : ''
      }`}
      style={{
        backgroundColor: '#7BC9C9',
        color: '#0B1B1B',
        paddingTop: 'max(3rem, var(--rawi-safe-top))',
        paddingBottom: 'max(2.75rem, var(--rawi-safe-bottom))',
      }}
      aria-label="جارٍ فتح راوي"
    >
      <div className="h-6" />

      <div className="rawi-splash-card flex flex-col items-center text-center">
        <div
          className="rounded-[28px] p-2 shadow-sm"
          style={{ backgroundColor: 'rgba(11, 27, 27, 0.08)' }}
        >
          <RawiLogo size={88} variant="badge" />
        </div>

        <h1
          className="mt-6 text-4xl font-bold leading-relaxed tracking-tight"
          style={{ color: '#0B1B1B' }}
        >
          راوي
        </h1>
        <p
          className="mt-1.5 text-base font-semibold tracking-[0.22em]"
          dir="ltr"
          translate="no"
          style={{ color: '#0B1B1B' }}
        >
          RAWI
        </p>
        <p
          className="mt-3 text-xs font-medium tabular-nums"
          style={{ color: 'rgba(11, 27, 27, 0.78)' }}
        >
          الإصدار 1.0
        </p>
      </div>

      <div
        className="flex items-center gap-2 text-xs font-semibold"
        style={{ color: '#0B1B1B' }}
      >
        <MirvaLeafMark size={18} />
        <span dir="ltr" translate="no" className="tracking-[0.14em]">
          MIRVA
        </span>
        <span aria-hidden="true">·</span>
        <span>ميرفا</span>
      </div>
    </div>
  );
};
