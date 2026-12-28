import test from 'node:test';
import assert from 'node:assert/strict';
import { importPastedText, splitRawTextIntoChapters } from './txtImporter';
import { detectParagraphDir, detectTextLanguage } from '../text/direction';

test('splitRawTextIntoChapters splits Arabic headings and markdown dividers', () => {
  const sample = `الفصل الأول: البداية
هذه فقرة أولى في الفصل الأول.

***

الفصل الثاني: المتابعة
فقرة في الفصل الثاني.`;

  const chapters = splitRawTextIntoChapters(sample);
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].title, 'الفصل الأول: البداية');
  assert.equal(chapters[1].title, 'الفصل الثاني: المتابعة');
});

test('detectTextLanguage and detectParagraphDir handle Arabic, English, and mixed', () => {
  assert.deepEqual(detectTextLanguage('مرحباً بكم في تطبيق راوي'), {
    language: 'ar',
    dir: 'rtl',
  });
  assert.deepEqual(detectTextLanguage('Welcome to the calm reading experience'), {
    language: 'en',
    dir: 'ltr',
  });
  assert.equal(detectParagraphDir('Deep reading matters'), 'ltr');
  assert.equal(detectParagraphDir('القراءة الهادئة'), 'rtl');
});

test('importPastedText builds valid book bundle and rejects empty input', () => {
  assert.throws(() => importPastedText({ title: 'اختبار', text: '   ' }));
  const bundle = importPastedText({
    title: 'كتاب تجريبي',
    author: 'أحمد',
    text: 'نص جميل عن القراءة الهادئة والتركيز.\n\nفقرة ثانية قصيرة.',
  });
  assert.equal(bundle.book.title, 'كتاب تجريبي');
  assert.equal(bundle.book.chapterCount, 1);
  assert.equal(bundle.chapters[0].paragraphs.length, 2);
});
