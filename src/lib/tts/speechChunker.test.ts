import { describe, expect, it } from 'vitest';
import {
  buildSpokenBuffer,
  chunkChapterParagraphs,
  computeBasePauseMs,
  mapSpokenRangeToVerbatim,
  scalePauseMs,
} from './speechChunker';

describe('speechChunker', () => {
  it('preserves exact verbatim paragraph slices', () => {
    const paragraph =
      'القراءةُ الهادئة ليست سباقاً مع الصفحات، بل هي حوارٌ صامتٌ. حين نخفّف الإيقاع تصبح الكلمات أوضح!';
    const chunks = chunkChapterParagraphs(0, [paragraph], {
      pauseProfile: 'natural',
      stripTatweelForTts: true,
      stripDiacriticsForTts: false,
    });

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const ch of chunks) {
      expect(paragraph.slice(ch.charStart, ch.charEnd)).toBe(ch.text);
    }
    expect(chunks[chunks.length - 1].isParagraphEnd).toBe(true);
    expect(chunks[chunks.length - 1].pauseAfterMs).toBe(850);
  });

  it('scales pauses calm > natural > brisk', () => {
    expect(computeBasePauseMs('كلمة،', false)).toBe(200);
    expect(computeBasePauseMs('فكرة؛', false)).toBe(320);
    expect(computeBasePauseMs('جملة.', false)).toBe(520);
    expect(computeBasePauseMs('نهاية فقرة.', true)).toBe(850);

    const calm = scalePauseMs(520, 'calm');
    const natural = scalePauseMs(520, 'natural');
    const brisk = scalePauseMs(520, 'brisk');
    expect(calm).toBe(650);
    expect(natural).toBe(520);
    expect(brisk).toBe(338);
    expect(calm).toBeGreaterThan(natural);
    expect(natural).toBeGreaterThan(brisk);
  });

  it('strips tatweel and diacritics without losing verbatim index mapping', () => {
    const verbatim = 'الـكِتـابُ جمـيلٌ';
    const res = buildSpokenBuffer(verbatim, {
      stripTatweelForTts: true,
      stripDiacriticsForTts: true,
    });

    expect(res.spokenText).toBe('الكتاب جميل');
    expect(res.spokenToVerbatim.length).toBe(res.spokenText.length);

    const chunks = chunkChapterParagraphs(0, [verbatim], {
      pauseProfile: 'natural',
      stripTatweelForTts: true,
      stripDiacriticsForTts: true,
    });
    const mapped = mapSpokenRangeToVerbatim(chunks[0], 7, 11);
    expect(chunks[0].text.slice(mapped.start, mapped.end).startsWith('ج')).toBe(
      true,
    );
  });
});
