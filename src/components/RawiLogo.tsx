import React from 'react';

interface RawiLogoProps {
  size?: number;
  className?: string;
  /** 'badge' renders the rounded #7BC9C9 square backdrop; 'bare' renders only the white mark */
  variant?: 'badge' | 'bare';
}

/**
 * RAWI (راوي) brand mark — matches production identity:
 * crisp white open book with 7 vertical equalizer bars rising from center
 * and disintegrating square pixels on the lower-left edge on #7BC9C9.
 */
export const RawiLogo: React.FC<RawiLogoProps> = ({
  size = 32,
  className = '',
  variant = 'badge',
}) => {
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
      {variant === 'badge' && (
        <rect width="120" height="120" rx="26" fill="#7BC9C9" />
      )}

      {/* 7 vertical equalizer bars rising from center of open book */}
      <g fill="#FFFFFF">
        <rect x="36" y="34" width="4.5" height="12" rx="0.6" />
        <rect x="43" y="25" width="4.5" height="23" rx="0.6" />
        <rect x="50" y="29" width="4.5" height="22" rx="0.6" />
        <rect x="57.75" y="18" width="4.5" height="36" rx="0.6" />
        <rect x="65.5" y="31" width="4.5" height="20" rx="0.6" />
        <rect x="72.5" y="25" width="4.5" height="23" rx="0.6" />
        <rect x="79.5" y="34" width="4.5" height="12" rx="0.6" />
      </g>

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

      {/* Left open page (partially dissolving at lower-left) */}
      <path
        d="M58.2 55.5C51.5 50.8 41.4 47.4 30.2 46.8V70.5H35.2V53C41.8 53.8 48.2 55.8 53.6 58.7V87.2C50.6 85.7 47.4 84.6 44.2 83.7V90C49 91.4 53.8 93.3 58.2 95.8V55.5Z"
        fill="#FFFFFF"
      />
      {/* Left page top lines */}
      <g stroke="#FFFFFF" strokeWidth="2.9" strokeLinecap="butt">
        <path d="M51.8 61.2C46.8 58.8 41.2 57.1 35.8 56.6" />
        <path d="M51.8 66.8C46.8 64.4 41.2 62.7 35.8 62.2" />
        <path d="M51.8 72.4C47.5 70.3 42.8 68.7 38.2 68.1" />
      </g>

      {/* Disintegrating square pixels on lower-left edge */}
      <g fill="#FFFFFF">
        <rect x="33.5" y="72.5" width="6.2" height="6.2" />
        <rect x="44" y="74.8" width="4.4" height="4.4" />
        <rect x="20.5" y="79" width="7.2" height="7.2" />
        <rect x="32.5" y="83" width="5.8" height="5.8" />
        <rect x="42.2" y="92.8" width="5.4" height="5.4" />
        <rect x="30.5" y="94.5" width="4.3" height="4.3" />
        <rect x="22.8" y="99" width="3.5" height="3.5" />
      </g>
    </svg>
  );
};

interface MirvaLeafMarkProps {
  size?: number;
  className?: string;
}

/** Minimal MIRVA leaf identity mark with subtle mosaic edge */
export const MirvaLeafMark: React.FC<MirvaLeafMarkProps> = ({
  size = 18,
  className = '',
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
      <path
        d="M17 44C15 28 28 15 49 11C41 20 27 32 17 44Z"
        fill="currentColor"
      />
      <path
        d="M21 47C32 34 45 22 52 13C49 27 40 43 24 46.5L21 47Z"
        fill="#7BC9C9"
      />
      <rect x="43" y="29" width="4.5" height="4.5" fill="var(--rawi-bg)" />
      <rect x="46" y="34" width="4" height="4" fill="#7BC9C9" />
      <rect x="51" y="30" width="3" height="3" fill="#7BC9C9" />
      <path
        d="M14 50L22 41"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
};
