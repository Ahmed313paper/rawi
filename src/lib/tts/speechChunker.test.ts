import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpokenBuffer,
  chunkChapterParagraphs,
  computeBasePauseMs,
  mapSpokenRangeToVerbatim,
  scalePauseMs,
} from './speechChunker';

test('speechChunker preserves exact verbatim paragraph slices', () => {
  const paragraph =
    'القراءةُ الهادئة ليست سباقاً مع الصفحات، بل هي حوارٌ صامتٌ. حين نخفّف الإيقاع تصبح الكلمات أوضح!';
  const chunks = chunkChapterParagraphs(0, [paragraph], {
    pauseProfile: 'natural',
    stripTatweelForTts: true,
    stripDiacriticsForTts: false,
  });

  assert.ok(chunks.length >= 2);
  for (const ch of chunks) {
    assert.equal(paragraph.slice(ch.charStart, ch.charEnd), ch.text);
  }
  assert.equal(chunks[chunks.length - 1].isParagraphEnd, true);
  assert.equal(chunks[chunks.length - 1].pauseAfterMs, 850);
});

test('pause scaling matches calm (1.25x), natural (1.0x), brisk (0.65x)', () => {
  assert.equal(computeBasePauseMs('كلمة،', false), 200);
  assert.equal(computeBasePauseMs('فكرة؛', false), 320);
  assert.equal(computeBasePauseMs('جملة.', false), 520);
  assert.equal(computeBasePauseMs('نهاية فقرة.', true), 850);

  assert.equal(scalePauseMs(520, 'calm'), 650);
  assert.equal(scalePauseMs(520, 'natural'), 520);
  assert.equal(scalePauseMs(520, 'brisk'), 338);
});

test('buildSpokenBuffer strips tatweel and diacritics without losing verbatim index mapping', () => {
  const verbatim = 'الـكِتـابُ جمـيلٌ';
  const res = buildSpokenBuffer(verbatim, {
    stripTatweelForTts: true,
    stripDiacriticsForTts: true,
  });

  assert.equal(res.spokenText, 'الكتاب جميل');
  assert.equal(res.spokenToVerbatim.length, res.spokenText.length);

  const chunks = chunkChapterParagraphs(0, [verbatim], {
    pauseProfile: 'natural',
    stripTatweelForTts: true,
    stripDiacriticsForTts: true,
  });
  const mapped = mapSpokenRangeToVerbatim(chunks[0], 7, 11);
  assert.ok(chunks[0].text.slice(mapped.start, mapped.end).startsWith('ج'));
});
