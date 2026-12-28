import { describe, expect, it } from 'vitest';
import {
  analyzeWavEnvelope,
  arabicPhoneticWeight,
  buildAlignedWordTimings,
  findAlignedWordAtTime,
} from './wavAligner';
import { wrapPcmInWav } from './cloudTtsClient';
import { isAllowedReadingFile } from '../media/deviceFiles';

describe('WAV silence-aligned word sync & device file filter', () => {
  it('excludes Office formats and allows only reading formats', () => {
    expect(isAllowedReadingFile('novel.pdf')).toBe(true);
    expect(isAllowedReadingFile('story.epub')).toBe(true);
    expect(isAllowedReadingFile('chapter.txt')).toBe(true);
    expect(isAllowedReadingFile('notes.md')).toBe(true);
    expect(isAllowedReadingFile('essay.rtf')).toBe(true);
    expect(isAllowedReadingFile('book.html')).toBe(true);

    expect(isAllowedReadingFile('report.doc')).toBe(false);
    expect(isAllowedReadingFile('report.docx')).toBe(false);
    expect(isAllowedReadingFile('sheet.xls')).toBe(false);
    expect(isAllowedReadingFile('sheet.xlsx')).toBe(false);
    expect(isAllowedReadingFile('data.csv')).toBe(false);
    expect(isAllowedReadingFile('slides.ppt')).toBe(false);
    expect(isAllowedReadingFile('slides.pptx')).toBe(false);
  });

  it('weights Arabic long vowels and shadda higher than plain consonants', () => {
    expect(arabicPhoneticWeight('كِتَابٌ')).toBeGreaterThan(arabicPhoneticWeight('كتب'));
    expect(arabicPhoneticWeight('شَدَّة')).toBeGreaterThan(arabicPhoneticWeight('شدة'));
  });

  it('detects leading silence and builds monotonically anchored word timings', () => {
    const sampleRate = 24000;
    const totalSamples = sampleRate * 2; // 2 seconds
    const pcm = new Int16Array(totalSamples);
    // 0.3s leading silence, 0.6s speech, 0.3s internal pause, 0.6s speech, 0.2s trailing silence
    for (let i = Math.floor(0.3 * sampleRate); i < Math.floor(0.9 * sampleRate); i += 1) {
      pcm[i] = Math.round(Math.sin(i * 0.1) * 18000);
    }
    for (let i = Math.floor(1.2 * sampleRate); i < Math.floor(1.8 * sampleRate); i += 1) {
      pcm[i] = Math.round(Math.sin(i * 0.1) * 18000);
    }
    const wavBytes = wrapPcmInWav(new Uint8Array(pcm.buffer), sampleRate, 1, 16);
    const env = analyzeWavEnvelope(wavBytes.buffer);
    expect(env).not.toBeNull();
    expect(env!.speechStartSec).toBeGreaterThan(0.2);
    expect(env!.speechEndSec).toBeLessThan(1.9);
    expect(env!.pauses.length).toBeGreaterThanOrEqual(1);

    const timings = buildAlignedWordTimings(
      [
        { sentenceIndex: 0, text: 'مرحباً بك في راوي' },
        { sentenceIndex: 1, text: 'قراءة هادئة وممتعة' },
      ],
      env!,
    );
    expect(timings.length).toBe(7);
    const firstWord = findAlignedWordAtTime(timings, 0.35, 0);
    const lastWord = findAlignedWordAtTime(timings, 1.75, 0);
    expect(firstWord?.sentenceIndex).toBe(0);
    expect(lastWord?.sentenceIndex).toBe(1);
  });
});
