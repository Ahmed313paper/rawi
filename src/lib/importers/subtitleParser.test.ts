import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc, parseSrtOrVtt, parseSubtitleFile } from './subtitleParser';

test('parseSrtOrVtt parses Arabic SRT cues accurately', () => {
  const srt = `1
00:00:01,500 --> 00:00:04,200
مرحباً بكم في راوي

2
00:00:05,000 --> 00:00:08,750
<i>القراءة الهادئة</i> تبدأ هنا`;

  const cues = parseSrtOrVtt(srt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].startMs, 1500);
  assert.equal(cues[0].endMs, 4200);
  assert.equal(cues[0].text, 'مرحباً بكم في راوي');
  assert.equal(cues[1].text, 'القراءة الهادئة تبدأ هنا');
});

test('parseSrtOrVtt parses WebVTT headers cleanly', () => {
  const vtt = `WEBVTT

00:00.500 --> 00:03.000 align:center
First line`;
  const cues = parseSrtOrVtt(vtt);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].startMs, 500);
  assert.equal(cues[0].endMs, 3000);
  assert.equal(cues[0].text, 'First line');
});

test('parseLrc sorts cues and infers end times', () => {
  const lrc = `[00:10.00]السطر الثاني
[00:02.50]السطر الأول`;
  const cues = parseLrc(lrc);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'السطر الأول');
  assert.equal(cues[0].startMs, 2500);
  assert.equal(cues[0].endMs, 10000);
  assert.equal(parseSubtitleFile('book.lrc', lrc).length, 2);
});
