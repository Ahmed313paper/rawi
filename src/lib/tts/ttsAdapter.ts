/**
 * RAWI TTS Adapter Abstraction
 *
 * All UI and playback orchestration communicates exclusively through `TtsAdapter`.
 *
 * - On Android native (`Capacitor.isNativePlatform()`): uses `CapacitorRawiTtsAdapter`
 *   backed by `RawiTtsPlugin.java` (`android.speech.tts.TextToSpeech` + `onRangeStart`
 *   on API 26+ for true live word-boundary highlighting).
 * - On web/Vercel previews: uses `WebSpeechTtsAdapter` (`window.speechSynthesis`).
 */

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { cleanVoiceDisplayName, isArabicChunk, MISSING_ARABIC_VOICE_NOTICE } from '../text/direction';

export interface TtsVoiceInfo {
  id: string;
  name: string;
  displayName: string;
  lang: string;
  localService: boolean | null;
  isDefault: boolean;
  quality?: number;
}

export interface TtsSpeakRequest {
  text: string;
  lang?: string;
  voiceName?: string;
  rate: number;
  pitch: number;
  /** Monotonic request token so canceled utterances never emit stale onEnd events */
  token?: number;
}

export interface TtsAdapterEvents {
  onStart?: (token?: number) => void;
  onRange?: (charStart: number, charEnd: number, token?: number) => void;
  onEnd?: (token?: number) => void;
  onError?: (message: string, token?: number) => void;
  onVoicesChanged?: (voices: TtsVoiceInfo[]) => void;
}

export interface TtsAdapter {
  readonly id: string;
  isSupported(): boolean;
  supportsNativeSettings(): boolean;
  getVoices(): Promise<TtsVoiceInfo[]>;
  speak(req: TtsSpeakRequest): void;
  stop(): void;
  setEvents(events: TtsAdapterEvents): void;
  openNativeSettings?(): Promise<void>;
  dispose(): void;
}

interface RawiNativeVoice {
  name: string;
  locale: string;
  isNetworkConnectionRequired: boolean;
  quality?: number;
}

interface RawiTtsPluginInterface {
  getVoices(): Promise<{ voices: RawiNativeVoice[] }>;
  speak(options: {
    utteranceId: string;
    text: string;
    rate: number;
    pitch: number;
    voiceName?: string;
    lang?: string;
  }): Promise<void>;
  stop(): Promise<void>;
  openSystemTtsSettings(): Promise<void>;
  addListener(
    eventName: 'ttsStart',
    listenerFunc: (data: { utteranceId: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'ttsRange',
    listenerFunc: (data: { utteranceId: string; start: number; end: number }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'ttsDone',
    listenerFunc: (data: { utteranceId: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'ttsError',
    listenerFunc: (data: { utteranceId: string; code: number; message?: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const RawiTts = registerPlugin<RawiTtsPluginInterface>('RawiTts');

function sortVoicesArabicFirst(voices: TtsVoiceInfo[]): TtsVoiceInfo[] {
  const rank = (v: TtsVoiceInfo): number => {
    const lang = v.lang.toLowerCase();
    if (lang.startsWith('ar')) return 0;
    if (lang.startsWith('en')) return 1;
    return 2;
  };
  return [...voices].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return a.displayName.localeCompare(b.displayName);
  });
}

export function groupVoicesByLanguage(voices: TtsVoiceInfo[]): {
  arabic: TtsVoiceInfo[];
  english: TtsVoiceInfo[];
  other: TtsVoiceInfo[];
} {
  const arabic: TtsVoiceInfo[] = [];
  const english: TtsVoiceInfo[] = [];
  const other: TtsVoiceInfo[] = [];

  for (const v of voices) {
    const lang = v.lang.toLowerCase();
    if (lang.startsWith('ar')) arabic.push(v);
    else if (lang.startsWith('en')) english.push(v);
    else other.push(v);
  }
  return { arabic, english, other };
}

/**
 * Native Capacitor Android TTS adapter backed by `RawiTtsPlugin.java`.
 * Uses `android.speech.tts.TextToSpeech` with `onRangeStart` (API 26+)
 * for live word-boundary highlighting and real offline voice metadata.
 */
export class CapacitorRawiTtsAdapter implements TtsAdapter {
  readonly id = 'capacitor-rawi-tts';
  private events: TtsAdapterEvents = {};
  private runToken = 0;
  private activeUtteranceId: string | null = null;
  private activeCallerToken: number | undefined;
  private listeners: PluginListenerHandle[] = [];
  private listenersAttached = false;

  constructor() {
    void this.ensureListeners();
  }

  private async ensureListeners(): Promise<void> {
    if (this.listenersAttached) return;
    this.listenersAttached = true;

    try {
      const hStart = await RawiTts.addListener('ttsStart', (data) => {
        if (!data || data.utteranceId !== this.activeUtteranceId) return;
        this.events.onStart?.(this.activeCallerToken);
      });
      const hRange = await RawiTts.addListener('ttsRange', (data) => {
        if (!data || data.utteranceId !== this.activeUtteranceId) return;
        if (typeof data.start === 'number' && typeof data.end === 'number' && data.end > data.start) {
          this.events.onRange?.(data.start, data.end, this.activeCallerToken);
        }
      });
      const hDone = await RawiTts.addListener('ttsDone', (data) => {
        if (!data || data.utteranceId !== this.activeUtteranceId) return;
        const callerToken = this.activeCallerToken;
        this.activeUtteranceId = null;
        this.events.onEnd?.(callerToken);
      });
      const hErr = await RawiTts.addListener('ttsError', (data) => {
        if (!data || data.utteranceId !== this.activeUtteranceId) return;
        const callerToken = this.activeCallerToken;
        this.activeUtteranceId = null;
        this.events.onError?.(
          data.message || 'تعذّر نطق هذا المقطع عبر محرّك الصوت في أندرويد.',
          callerToken,
        );
      });
      this.listeners.push(hStart, hRange, hDone, hErr);
    } catch {
      this.listenersAttached = false;
    }
  }

  isSupported(): boolean {
    return Capacitor.isNativePlatform();
  }

  supportsNativeSettings(): boolean {
    return true;
  }

  setEvents(events: TtsAdapterEvents): void {
    this.events = events;
  }

  async getVoices(): Promise<TtsVoiceInfo[]> {
    try {
      const res = await RawiTts.getVoices();
      const raw = res?.voices || [];
      const mapped: TtsVoiceInfo[] = raw.map((v) => ({
        id: v.name,
        name: v.name,
        displayName: cleanVoiceDisplayName(v.name) || v.name,
        lang: v.locale || '',
        localService: !v.isNetworkConnectionRequired,
        isDefault: false,
        quality: v.quality,
      }));
      return sortVoicesArabicFirst(mapped);
    } catch {
      return [];
    }
  }

  speak(req: TtsSpeakRequest): void {
    void this.ensureListeners();

    this.runToken += 1;
    const utteranceId = `rawi_${Date.now()}_${this.runToken}`;
    this.activeUtteranceId = utteranceId;
    this.activeCallerToken = req.token;

    const chunkIsArabic = req.lang
      ? req.lang.toLowerCase().startsWith('ar')
      : isArabicChunk(req.text);
    const targetLang = chunkIsArabic ? 'ar' : 'en';

    void RawiTts.speak({
      utteranceId,
      text: req.text,
      rate: Math.max(0.6, Math.min(2.0, req.rate || 1.0)),
      pitch: Math.max(0.75, Math.min(1.3, req.pitch || 1.0)),
      voiceName: req.voiceName || undefined,
      lang: targetLang,
    }).catch(() => {
      if (this.activeUtteranceId !== utteranceId) return;
      const callerToken = this.activeCallerToken;
      this.activeUtteranceId = null;
      this.events.onError?.(
        targetLang === 'ar'
          ? MISSING_ARABIC_VOICE_NOTICE
          : 'تعذّر بدء النطق عبر محرّك الصوت في أندرويد.',
        callerToken,
      );
    });
  }

  stop(): void {
    this.runToken += 1;
    this.activeUtteranceId = null;
    this.activeCallerToken = undefined;
    void RawiTts.stop().catch(() => {
      // ignore stop errors
    });
  }

  async openNativeSettings(): Promise<void> {
    await RawiTts.openSystemTtsSettings();
  }

  dispose(): void {
    this.stop();
    for (const h of this.listeners) {
      void h.remove();
    }
    this.listeners = [];
    this.listenersAttached = false;
  }
}

export class WebSpeechTtsAdapter implements TtsAdapter {
  readonly id = 'web-speech';
  private events: TtsAdapterEvents = {};
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private boundVoicesChanged: (() => void) | null = null;
  private runToken = 0;

  constructor() {
    if (this.isSupported() && typeof window.speechSynthesis.addEventListener === 'function') {
      this.boundVoicesChanged = () => {
        const mapped = this.readSyncVoices();
        this.events.onVoicesChanged?.(mapped);
      };
      window.speechSynthesis.addEventListener('voiceschanged', this.boundVoicesChanged);
    }
  }

  isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  supportsNativeSettings(): boolean {
    return false;
  }

  setEvents(events: TtsAdapterEvents): void {
    this.events = events;
  }

  private readSyncVoices(): TtsVoiceInfo[] {
    if (!this.isSupported()) return [];
    try {
      const raw = window.speechSynthesis.getVoices() || [];
      const mapped: TtsVoiceInfo[] = raw.map((v) => ({
        id: v.voiceURI || v.name,
        name: v.name,
        displayName: cleanVoiceDisplayName(v.name) || v.name,
        lang: v.lang || '',
        localService: typeof v.localService === 'boolean' ? v.localService : null,
        isDefault: Boolean(v.default),
      }));
      return sortVoicesArabicFirst(mapped);
    } catch {
      return [];
    }
  }

  async getVoices(): Promise<TtsVoiceInfo[]> {
    if (!this.isSupported()) return [];
    const immediate = this.readSyncVoices();
    if (immediate.length > 0) return immediate;

    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.speechSynthesis.removeEventListener('voiceschanged', onChange);
        resolve(this.readSyncVoices());
      };
      const onChange = () => finish();
      try {
        window.speechSynthesis.addEventListener('voiceschanged', onChange);
      } catch {
        resolve([]);
        return;
      }
      window.setTimeout(finish, 600);
    });
  }

  /**
   * Smart strict per-language voice routing:
   * - If user explicitly picked a voice name, use it (unless it's Arabic text and
   *   we're in smart auto mode, where Arabic strictly requires an ar-* voice).
   * - In smart auto mode, NEVER pass Arabic text silently to an English-only voice.
   */
  private selectVoiceStrict(
    voiceName: string | undefined,
    preferredLang: 'ar' | 'en',
  ): { voice: SpeechSynthesisVoice | null; missingRequestedLang: boolean } {
    if (!this.isSupported()) {
      return { voice: null, missingRequestedLang: true };
    }
    const raw = window.speechSynthesis.getVoices() || [];
    if (raw.length === 0) {
      return { voice: null, missingRequestedLang: true };
    }

    if (voiceName) {
      const exact = raw.find((v) => v.name === voiceName || v.voiceURI === voiceName);
      if (exact) {
        return { voice: exact, missingRequestedLang: false };
      }
    }

    const matching = raw.filter((v) => v.lang.toLowerCase().startsWith(preferredLang));
    if (matching.length > 0) {
      // Prefer explicit dialect or standard Arabic voice; avoid blindly trusting Android localService
      const preferred =
        preferredLang === 'ar'
          ? matching.find((v) => /ar-sa|ar-eg|ar-ae/i.test(v.lang)) || matching[0]
          : matching.find((v) => /en-us|en-gb/i.test(v.lang)) || matching[0];
      return { voice: preferred, missingRequestedLang: false };
    }

    // Strict guard: do NOT substitute an English voice for Arabic text in auto mode
    return { voice: null, missingRequestedLang: true };
  }

  speak(req: TtsSpeakRequest): void {
    if (!this.isSupported()) {
      this.events.onError?.('هذا المتصفح لا يدعم محرّك القراءة الصوتية المدمج.', req.token);
      return;
    }

    this.runToken += 1;
    const localToken = this.runToken;
    const callerToken = req.token;

    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore cancel errors
    }

    const chunkIsArabic = req.lang ? req.lang.toLowerCase().startsWith('ar') : isArabicChunk(req.text);
    const targetLang: 'ar' | 'en' = chunkIsArabic ? 'ar' : 'en';
    const { voice: chosenVoice, missingRequestedLang } = this.selectVoiceStrict(
      req.voiceName,
      targetLang,
    );

    if (missingRequestedLang && !req.voiceName) {
      if (targetLang === 'ar') {
        this.events.onError?.(MISSING_ARABIC_VOICE_NOTICE, callerToken);
      } else {
        this.events.onError?.(
          'لم يعثر المتصفّح على صوت إنجليزي مثبّت لهذا المقطع.',
          callerToken,
        );
      }
      return;
    }

    const utterance = new SpeechSynthesisUtterance(req.text);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang || (targetLang === 'ar' ? 'ar-SA' : 'en-US');
    } else {
      utterance.lang = targetLang === 'ar' ? 'ar-SA' : 'en-US';
    }

    utterance.rate = Math.max(0.6, Math.min(2.0, req.rate || 1.0));
    utterance.pitch = Math.max(0.75, Math.min(1.3, req.pitch || 1.0));

    let finished = false;

    utterance.onstart = () => {
      if (localToken !== this.runToken) return;
      this.events.onStart?.(callerToken);
    };

    utterance.onboundary = (event: SpeechSynthesisEvent) => {
      if (localToken !== this.runToken) return;
      if (typeof event.charIndex === 'number') {
        const len =
          typeof event.charLength === 'number' && event.charLength > 0
            ? event.charLength
            : 0;
        this.events.onRange?.(event.charIndex, event.charIndex + len, callerToken);
      }
    };

    utterance.onend = () => {
      if (localToken !== this.runToken || finished) return;
      finished = true;
      this.currentUtterance = null;
      this.events.onEnd?.(callerToken);
    };

    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      if (localToken !== this.runToken || finished) return;
      finished = true;
      this.currentUtterance = null;
      if (event.error === 'canceled' || event.error === 'interrupted') {
        return;
      }
      this.events.onError?.(
        'تعذّر نطق هذا المقطع عبر محرّك الصوت في المتصفح. تحقّق من تثبيت صوت اللغة في جهازك.',
        callerToken,
      );
    };

    this.currentUtterance = utterance;

    // Slight defer prevents Chromium from dropping utterances right after cancel()
    window.setTimeout(() => {
      if (localToken !== this.runToken) return;
      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        this.events.onError?.('تعذّر بدء النطق عبر المتصفح.', callerToken);
      }
    }, 32);
  }

  stop(): void {
    this.runToken += 1;
    this.currentUtterance = null;
    if (this.isSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  dispose(): void {
    this.stop();
    if (
      this.boundVoicesChanged &&
      this.isSupported() &&
      typeof window.speechSynthesis.removeEventListener === 'function'
    ) {
      window.speechSynthesis.removeEventListener('voiceschanged', this.boundVoicesChanged);
    }
    this.boundVoicesChanged = null;
  }
}

export function createDefaultTtsAdapter(): TtsAdapter {
  if (Capacitor.isNativePlatform()) {
    return new CapacitorRawiTtsAdapter();
  }
  return new WebSpeechTtsAdapter();
}
