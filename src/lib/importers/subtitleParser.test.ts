import { describe, expect, it } from 'vitest';
import { parseLrc, parseSrtOrVtt, parseSubtitleFile } from './subtitleParser';

describe('subtitleParser', () => {
  it('parseSrtOrVtt parses Arabic SRT cues accurately', () => {
    const srt = `1
00:00:01,500 --> 00:00:04,200
مرحباً بكم في راوي

2
00:00:05,000 --> 00:00:08,750
<i>القراءة الهادئة</i> تبدأ هنا`;

    const cues = parseSrtOrVtt(srt);
    expect(cues.length).toBe(2);
    expect(cues[0].startMs).toBe(1500);
    expect(cues[0].endMs).toBe(4200);
    expect(cues[0].text).toBe('مرحباً بكم في راوي');
    expect(cues[1].text).toBe('القراءة الهادئة تبدأ هنا');
  });

  it('parseSrtOrVtt parses WebVTT headers cleanly', () => {
    const vtt = `WEBVTT

00:00.500 --> 00:03.000 align:center
First line`;
    const cues = parseSrtOrVtt(vtt);
    expect(cues.length).toBe(1);
    expect(cues[0].startMs).toBe(500);
    expect(cues[0].endMs).toBe(3000);
    expect(cues[0].text).toBe('First line');
  });

  it('parseLrc sorts cues and infers end times', () => {
    const lrc = `[00:10.00]السطر الثاني
[00:02.50]السطر الأول`;
    const cues = parseLrc(lrc);
    expect(cues.length).toBe(2);
    expect(cues[0].text).toBe('السطر الأول');
    expect(cues[0].startMs).toBe(2500);
    expect(cues[0].endMs).toBe(10000);
    expect(parseSubtitleFile('book.lrc', lrc).length).toBe(2);
  });
});
