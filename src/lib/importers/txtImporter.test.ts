import { describe, expect, it } from 'vitest';
import { importPastedText, splitRawTextIntoChapters } from './txtImporter';
import { detectParagraphDir, detectTextLanguage } from '../text/direction';

describe('txtImporter', () => {
  it('splitRawTextIntoChapters splits Arabic headings and markdown dividers', () => {
    const sample = `الفصل الأول: البداية
هذه فقرة أولى في الفصل الأول.

***

الفصل الثاني: المتابعة
فقرة في الفصل الثاني.`;

    const chapters = splitRawTextIntoChapters(sample);
    expect(chapters.length).toBe(2);
    expect(chapters[0].title).toBe('الفصل الأول: البداية');
    expect(chapters[1].title).toBe('الفصل الثاني: المتابعة');
  });

  it('detectTextLanguage and detectParagraphDir handle Arabic, English, and mixed', () => {
    expect(detectTextLanguage('مرحباً بكم في تطبيق راوي')).toEqual({
      language: 'ar',
      dir: 'rtl',
    });
    expect(detectTextLanguage('Welcome to the calm reading experience')).toEqual({
      language: 'en',
      dir: 'ltr',
    });
    expect(detectParagraphDir('Deep reading matters')).toBe('ltr');
    expect(detectParagraphDir('القراءة الهادئة')).toBe('rtl');
  });

  it('importPastedText builds valid book bundle and rejects empty input', () => {
    expect(() => importPastedText({ title: 'اختبار', text: '   ' })).toThrow();
    const bundle = importPastedText({
      title: 'كتاب تجريبي',
      author: 'أحمد',
      text: 'نص جميل عن القراءة الهادئة والتركيز.\n\nفقرة ثانية قصيرة.',
    });
    expect(bundle.book.title).toBe('كتاب تجريبي');
    expect(bundle.book.chapterCount).toBe(1);
    expect(bundle.chapters[0].paragraphs.length).toBe(2);
  });
});
