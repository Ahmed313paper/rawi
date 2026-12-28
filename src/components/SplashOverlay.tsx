import React, { useEffect, useState } from 'react';
import { MirvaLeafMark, RawiLogo } from './RawiLogo';

interface SplashOverlayProps {
  onDone: () => void;
}

/**
 * Calm, crisp 1500ms choreographed launch screen on #7BC9C9.
 * Uses dark #0B1B1B / #0F2E2E ink for all text captions — never white on turquoise.
 */
export const SplashOverlay: React.FC<SplashOverlayProps> = ({ onDone }) => {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const exitAt = reduced ? 400 : 1240;
    const doneAt = reduced ? 560 : 1500;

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

      <div className="flex flex-col items-center text-center">
        <div
          className="rounded-[30px] p-2.5"
          style={{ backgroundColor: 'rgba(11, 27, 27, 0.08)' }}
        >
          <RawiLogo size={96} variant="intro" withBackdrop />
        </div>

        <div className="rawi-splash-identity mt-6 flex flex-col items-center">
          <h1
            className="text-4xl font-bold leading-relaxed tracking-tight"
            style={{ color: '#0B1B1B' }}
          >
            راوي
          </h1>
          <p
            className="mt-1 text-xs font-semibold tracking-[0.14em] tabular-nums"
            style={{ color: '#0F2E2E' }}
          >
            <span dir="ltr" translate="no">
              RAWI
            </span>
            <span className="mx-2" aria-hidden="true">
              ·
            </span>
            <span>الإصدار 1.1</span>
          </p>
        </div>
      </div>

      <div
        className="rawi-splash-identity flex items-center gap-2 text-xs font-semibold"
        style={{ color: '#0F2E2E' }}
      >
        <MirvaLeafMark size={16} monochrome />
        <span dir="ltr" translate="no" className="tracking-[0.14em]">
          MIRVA
        </span>
        <span aria-hidden="true">·</span>
        <span>ميرفا</span>
      </div>
    </div>
  );
};
