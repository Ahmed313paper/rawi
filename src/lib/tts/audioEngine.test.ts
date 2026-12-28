import { describe, expect, it } from 'vitest';
import {
  buildCloudChunkGroup,
  estimateWordHighlightRange,
  getFallbackToastMessage,
  processBreathMarkers,
  resolveFallbackOrder,
} from './audioEngine';
import { maskApiKey } from './secretStore';
import { buildCloudRequest, formatCloudError, wrapPcmInWav } from './cloudTtsClient';

describe('Unified 3-engine audio architecture', () => {
  it('normalizes breath markers according to pause profile', () => {
    const sample = 'مرحباً [[pause]] كيف حالك... بخير';
    expect(processBreathMarkers(sample, 'calm')).toContain('…');
    expect(processBreathMarkers(sample, 'natural')).toContain('،');
    expect(processBreathMarkers(sample, 'brisk')).not.toContain('[[pause]]');
  });

  it('resolves fallback chain honestly based on readiness', () => {
    expect(
      resolveFallbackOrder('cloud_byok', {
        system: true,
        neural_local: true,
        cloud_byok: false,
      }),
    ).toEqual(['neural_local', 'system']);

    expect(
      resolveFallbackOrder('cloud_byok', {
        system: true,
        neural_local: false,
        cloud_byok: true,
      }),
    ).toEqual(['cloud_byok', 'system']);

    expect(
      resolveFallbackOrder('neural_local', {
        system: true,
        neural_local: false,
        cloud_byok: true,
      }),
    ).toEqual(['system']);

    expect(
      getFallbackToastMessage('cloud_byok', 'system', 'unauthorized'),
    ).toContain('401');
  });

  it('estimates word-boundary highlight ranges within text bounds', () => {
    const text = 'القراءة الهادئة تمنح الكلمات مساحة';
    const start = estimateWordHighlightRange(text, 0.05);
    const end = estimateWordHighlightRange(text, 0.99);
    expect(start).not.toBeNull();
    expect(end).not.toBeNull();
    expect(text.slice(start!.start, start!.end)).toBe('القراءة');
    expect(text.slice(end!.start, end!.end)).toBe('مساحة');
  });

  it('masks API keys safely and builds valid OpenAI / ElevenLabs requests', () => {
    expect(maskApiKey('sk-1234567890abcdef')).toBe('sk-1••••cdef');
    expect(maskApiKey('short')).toBe('••••••••');

    const openaiReq = buildCloudRequest(
      {
        preset: 'openai',
        baseUrl: 'https://api.openai.com',
        modelId: 'tts-1',
        voiceId: 'alloy',
      },
      'sk-test',
      'مرحباً',
      1.0,
    );
    expect(openaiReq.url).toBe('https://api.openai.com/v1/audio/speech');

    const elReq = buildCloudRequest(
      {
        preset: 'elevenlabs',
        baseUrl: 'https://api.elevenlabs.io',
        modelId: 'eleven_multilingual_v2',
        voiceId: 'voice123',
      },
      'el-test',
      'مرحباً',
      1.0,
    );
    expect(elReq.url).toBe('https://api.elevenlabs.io/v1/text-to-speech/voice123');
  });

  it('builds native Gemini TTS request with x-goog-api-key only and wraps raw PCM in WAV', () => {
    const req = buildCloudRequest(
      {
        preset: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com',
        modelId: 'gemini-3.8-flash-tts',
        voiceId: 'Kore',
        style: 'calm audiobook narration',
      },
      'AQ.test-key\n',
      'مرحباً بك في راوي',
      1.2,
    );
    expect(req.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent',
    );
    expect(req.url).not.toContain('?key=');
    const headers = req.init.headers as Record<string, string>;
    expect(headers['x-goog-api-key']).toBe('AQ.test-key');
    expect(headers['Authorization']).toBeUndefined();

    const body = JSON.parse(req.init.body as string);
    expect(body.contents[0].parts[0].speech_metadata.style).toBe(
      'calm audiobook narration',
    );
    expect(body.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe(
      'Kore',
    );
    expect(body.generationConfig.temperature).toBeUndefined();

    const err = formatCloudError(
      401,
      JSON.stringify({
        error: {
          code: 401,
          status: 'UNAUTHENTICATED',
          message: 'Unsupported token type',
          details: [{ reason: 'ACCESS_TOKEN_TYPE_UNSUPPORTED' }],
        },
      }),
      'gemini',
    );
    expect(err.message).toContain('ACCESS_TOKEN_TYPE_UNSUPPORTED');
    expect(err.message).toContain('Generative Language API');

    const pcm = new Uint8Array([0, 1, 2, 3]);
    const wav = wrapPcmInWav(pcm, 24000, 1, 16);
    expect(wav.length).toBe(48);
    expect(String.fromCharCode(wav[0], wav[1], wav[2], wav[3])).toBe('RIFF');
    expect(String.fromCharCode(wav[8], wav[9], wav[10], wav[11])).toBe('WAVE');
  });

  it('groups adjacent sentences into ~250-450 char cloud chunks and surfaces error codes', () => {
    const chunks = [
      { index: 0, text: 'a'.repeat(120), spokenText: 'a'.repeat(120), isParagraphEnd: false },
      { index: 1, text: 'b'.repeat(120), spokenText: 'b'.repeat(120), isParagraphEnd: false },
      { index: 2, text: 'c'.repeat(120), spokenText: 'c'.repeat(120), isParagraphEnd: true },
      { index: 3, text: 'd'.repeat(120), spokenText: 'd'.repeat(120), isParagraphEnd: true },
    ];
    const group = buildCloudChunkGroup(chunks, 0, {
      minChars: 250,
      maxChars: 450,
      maxSentences: 4,
    });
    expect(group.startIndex).toBe(0);
    expect(group.endIndex).toBe(2);
    expect(group.count).toBe(3);

    expect(getFallbackToastMessage('cloud_byok', 'system', 'quota', 429)).toContain(
      '429 - حد الطلبات',
    );
    expect(getFallbackToastMessage('cloud_byok', 'system', 'timeout')).toContain(
      'انتهت المهلة',
    );
    expect(getFallbackToastMessage('cloud_byok', 'system', 'unknown', 503)).toContain(
      'HTTP 503',
    );
  });
});
