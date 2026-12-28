import React from 'react';

export type RawiLogoVariant = 'static' | 'intro' | 'playing';

interface RawiLogoProps {
  size?: number;
  className?: string;
  /** 'static' (default), 'intro' (1.5s choreographed splash), or 'playing' (subtle equalizer pulse) */
  variant?: RawiLogoVariant;
  /** Show rounded #7BC9C9 square backdrop */
  withBackdrop?: boolean;
}

const BARS = [
  { x: 36, y: 34, h: 12, delay: '460ms', playDur: '0.95s', playDelay: '0.28s' },
  { x: 43, y: 25, h: 23, delay: '410ms', playDur: '1.15s', playDelay: '0.16s' },
  { x: 50, y: 29, h: 22, delay: '365ms', playDur: '0.88s', playDelay: '0.08s' },
  { x: 57.75, y: 18, h: 36, delay: '320ms', playDur: '1.05s', playDelay: '0s' },
  { x: 65.5, y: 31, h: 20, delay: '365ms', playDur: '0.92s', playDelay: '0.1s' },
  { x: 72.5, y: 25, h: 23, delay: '410ms', playDur: '1.2s', playDelay: '0.2s' },
  { x: 79.5, y: 34, h: 12, delay: '460ms', playDur: '0.9s', playDelay: '0.32s' },
];

const PIXELS = [
  { x: 33.5, y: 72.5, s: 6.2, delay: '520ms' },
  { x: 44, y: 74.8, s: 4.4, delay: '570ms' },
  { x: 20.5, y: 79, s: 7.2, delay: '615ms' },
  { x: 32.5, y: 83, s: 5.8, delay: '660ms' },
  { x: 42.2, y: 92.8, s: 5.4, delay: '710ms' },
  { x: 30.5, y: 94.5, s: 4.3, delay: '755ms' },
  { x: 22.8, y: 99, s: 3.5, delay: '800ms' },
];

/**
 * RAWI (راوي) brand mark:
 * crisp white open book + 7 vertical equalizer bars rising from center spine
 * + disintegrating square pixels drifting off the lower-left corner on #7BC9C9.
 */
export const RawiLogo: React.FC<RawiLogoProps> = ({
  size = 32,
  className = '',
  variant = 'static',
  withBackdrop = true,
}) => {
  const isIntro = variant === 'intro';
  const isPlaying = variant === 'playing';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {withBackdrop && <rect width="120" height="120" rx="26" fill="#7BC9C9" />}

      {/* 7 vertical equalizer bars rising symmetrically from the spine center */}
      <g fill="#FFFFFF">
        {BARS.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={bar.y}
            width="4.5"
            height={bar.h}
            rx="0.6"
            className={
              isIntro
                ? 'rawi-anim-bar'
                : isPlaying
                ? 'rawi-playing-bar'
                : undefined
            }
            style={
              isIntro
                ? ({ '--bar-delay': bar.delay } as React.CSSProperties)
                : isPlaying
                ? ({
                    '--play-dur': bar.playDur,
                    '--play-delay': bar.playDelay,
                  } as React.CSSProperties)
                : undefined
            }
          />
        ))}
      </g>

      {/* Open book group */}
      <g className={isIntro ? 'rawi-anim-book' : undefined}>
        {/* Outer left & right book cover edge bars */}
        <rect x="23" y="50" width="3.8" height="25" fill="#FFFFFF" />
        <rect x="93.2" y="50" width="3.8" height="41" fill="#FFFFFF" />

        {/* Right open page frame & 5 text lines */}
        <path
          d="M61.8 55.5C68.5 50.8 78.6 47.4 89.8 46.8V87.2C79.4 87.8 69.8 90.8 61.8 95.8V55.5ZM66.6 58.6V87.2C73.2 84.1 79.9 82.4 85 81.9V52.9C78.4 53.7 72 55.7 66.6 58.6Z"
          fill="#FFFFFF"
        />
        <g stroke="#FFFFFF" strokeWidth="2.9" strokeLinecap="butt">
          <path d="M68.2 61.2C73.2 58.8 78.8 57.1 84.2 56.6" />
          <path d="M68.2 66.8C73.2 64.4 78.8 62.7 84.2 62.2" />
          <path d="M68.2 72.4C73.2 70 78.8 68.3 84.2 67.8" />
          <path d="M68.2 78C73.2 75.6 78.8 73.9 84.2 73.4" />
          <path d="M68.2 83.6C71.6 81.9 75.4 80.7 79 80.1" />
        </g>

        {/* Bottom spine curve connecting left & right covers */}
        <path
          d="M49.5 92.2L55.5 96.4L58 99.8H62L64.5 96.4C72.4 91.5 82.4 88.8 93.2 88.2V91.8C83.1 92.6 73.8 95.2 66.2 99.8L63.8 102.5H56.2L53.8 99.8L49.5 96.8V92.2Z"
          fill="#FFFFFF"
        />

        {/* Left open page (dissolving at lower-left) */}
        <path
          d="M58.2 55.5C51.5 50.8 41.4 47.4 30.2 46.8V70.5H35.2V53C41.8 53.8 48.2 55.8 53.6 58.7V87.2C50.6 85.7 47.4 84.6 44.2 83.7V90C49 91.4 53.8 93.3 58.2 95.8V55.5Z"
          fill="#FFFFFF"
        />
        <g stroke="#FFFFFF" strokeWidth="2.9" strokeLinecap="butt">
          <path d="M51.8 61.2C46.8 58.8 41.2 57.1 35.8 56.6" />
          <path d="M51.8 66.8C46.8 64.4 41.2 62.7 35.8 62.2" />
          <path d="M51.8 72.4C47.5 70.3 42.8 68.7 38.2 68.1" />
        </g>
      </g>

      {/* Disintegrating square pixels on lower-left edge */}
      <g fill="#FFFFFF">
        {PIXELS.map((px, idx) => (
          <rect
            key={idx}
            x={px.x}
            y={px.y}
            width={px.s}
            height={px.s}
            className={isIntro ? 'rawi-anim-pixel' : undefined}
            style={
              isIntro
                ? ({ '--px-delay': px.delay } as React.CSSProperties)
                : undefined
            }
          />
        ))}
      </g>
    </svg>
  );
};

interface MirvaLeafMarkProps {
  size?: number;
  className?: string;
  monochrome?: boolean;
}

/** Minimal MIRVA leaf mark with subtle mosaic edge */
export const MirvaLeafMark: React.FC<MirvaLeafMarkProps> = ({
  size = 18,
  className = '',
  monochrome = false,
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M17 44C15 28 28 15 49 11C41 20 27 32 17 44Z" fill="currentColor" />
      <path
        d="M21 47C32 34 45 22 52 13C49 27 40 43 24 46.5L21 47Z"
        fill={monochrome ? 'currentColor' : '#7BC9C9'}
        fillOpacity={monochrome ? 0.45 : 1}
      />
      <rect
        x="43"
        y="29"
        width="4.5"
        height="4.5"
        fill={monochrome ? '#7BC9C9' : 'var(--rawi-bg)'}
      />
      <rect
        x="46"
        y="34"
        width="4"
        height="4"
        fill={monochrome ? 'currentColor' : '#7BC9C9'}
      />
      <rect
        x="51"
        y="30"
        width="3"
        height="3"
        fill={monochrome ? 'currentColor' : '#7BC9C9'}
      />
      <path
        d="M14 50L22 41"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
};
