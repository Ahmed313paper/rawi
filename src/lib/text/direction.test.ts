import { describe, expect, it } from 'vitest';
import {
  cleanVoiceDisplayName,
  formatChapterCount,
  formatRate,
  isArabicChunk,
  isBookComplete,
} from './direction';

describe('direction and formatting helpers', () => {
  it('formatRate trims trailing zeros consistently', () => {
    expect(formatRate(0.6)).toBe('0.6x');
    expect(formatRate(0.75)).toBe('0.75x');
    expect(formatRate(0.9)).toBe('0.9x');
    expect(formatRate(1.0)).toBe('1x');
    expect(formatRate(1.25)).toBe('1.25x');
    expect(formatRate(1.5)).toBe('1.5x');
    expect(formatRate(1.75)).toBe('1.75x');
    expect(formatRate(2.0)).toBe('2x');
  });

  it('isBookComplete requires strictly 100% completion', () => {
    expect(isBookComplete(null)).toBe(false);
    expect(isBookComplete({ percentComplete: 0 })).toBe(false);
    expect(isBookComplete({ percentComplete: 75 })).toBe(false);
    expect(isBookComplete({ percentComplete: 99 })).toBe(false);
    expect(isBookComplete({ percentComplete: 100 })).toBe(true);
  });

  it('cleanVoiceDisplayName strips raw script suffixes cleanly', () => {
    expect(cleanVoiceDisplayName('Punjabi India#Guru (Female)')).toBe(
      'Punjabi India (Female)',
    );
    expect(cleanVoiceDisplayName('Russian#Cyrl voice')).toBe('Russian voice');
    expect(cleanVoiceDisplayName('Chinese#Hans')).toBe('Chinese');
  });

  it('isArabicChunk routes Arabic vs English scripts accurately', () => {
    expect(isArabicChunk('القراءة الهادئة')).toBe(true);
    expect(isArabicChunk('Deep reading matters')).toBe(false);
    expect(isArabicChunk('تطبيق Rawi للقراءة')).toBe(true);
  });

  it('formatChapterCount follows Arabic dual/plural grammar', () => {
    expect(formatChapterCount(1)).toBe('فصل واحد');
    expect(formatChapterCount(2)).toBe('فصلان');
    expect(formatChapterCount(5)).toBe('5 فصول');
    expect(formatChapterCount(12)).toBe('12 فصلاً');
  });
});
