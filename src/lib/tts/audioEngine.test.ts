import { describe, expect, it } from 'vitest';
import {
  estimateWordHighlightRange,
  getFallbackToastMessage,
  processBreathMarkers,
  resolveFallbackOrder,
} from './audioEngine';
import { maskApiKey } from './secretStore';
import { buildCloudRequest } from './cloudTtsClient';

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
});
