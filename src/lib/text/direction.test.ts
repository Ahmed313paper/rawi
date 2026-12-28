import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanVoiceDisplayName,
  formatChapterCount,
  formatRate,
  isArabicChunk,
  isBookComplete,
} from './direction';

test('formatRate trims trailing zeros consistently', () => {
  assert.equal(formatRate(0.6), '0.6x');
  assert.equal(formatRate(0.75), '0.75x');
  assert.equal(formatRate(0.9), '0.9x');
  assert.equal(formatRate(1.0), '1x');
  assert.equal(formatRate(1.25), '1.25x');
  assert.equal(formatRate(1.5), '1.5x');
  assert.equal(formatRate(1.75), '1.75x');
  assert.equal(formatRate(2.0), '2x');
});

test('isBookComplete requires strictly 100% completion', () => {
  assert.equal(isBookComplete(null), false);
  assert.equal(isBookComplete({ percentComplete: 0 }), false);
  assert.equal(isBookComplete({ percentComplete: 75 }), false);
  assert.equal(isBookComplete({ percentComplete: 99 }), false);
  assert.equal(isBookComplete({ percentComplete: 100 }), true);
});

test('cleanVoiceDisplayName strips raw script suffixes cleanly', () => {
  assert.equal(
    cleanVoiceDisplayName('Punjabi India#Guru (Female)'),
    'Punjabi India (Female)',
  );
  assert.equal(
    cleanVoiceDisplayName('Russian#Cyrl voice'),
    'Russian voice',
  );
  assert.equal(
    cleanVoiceDisplayName('Chinese#Hans'),
    'Chinese',
  );
});

test('isArabicChunk routes Arabic vs English scripts accurately', () => {
  assert.equal(isArabicChunk('القراءة الهادئة'), true);
  assert.equal(isArabicChunk('Deep reading matters'), false);
  assert.equal(isArabicChunk('تطبيق Rawi للقراءة'), true);
});

test('formatChapterCount follows Arabic dual/plural grammar', () => {
  assert.equal(formatChapterCount(1), 'فصل واحد');
  assert.equal(formatChapterCount(2), 'فصلان');
  assert.equal(formatChapterCount(5), '5 فصول');
  assert.equal(formatChapterCount(12), '12 فصلاً');
});
