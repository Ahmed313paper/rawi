/**
 * RAWI TTS Adapter Abstraction
 *
 * All UI and playback orchestration communicates exclusively through `TtsAdapter`.
 *
 * Capacitor 8 Android Swap Point (`com.mirva.rawi`):
 * -------------------------------------------------
 * When packaging with Capacitor 8, create `CapacitorRawiTtsAdapter implements TtsAdapter`
 * backed by a native `RawiTtsPlugin` wrapping `android.speech.tts.TextToSpeech`
 * (`UtteranceProgressListener.onRangeStart(utteranceId, start, end, frame)`).
 * Replace `createDefaultTtsAdapter()` below to return `CapacitorRawiTtsAdapter`
 * when running inside Capacitor native shell — zero UI component changes required.
 */

import { cleanVoiceDisplayName, isArabicChunk, MISSING_ARABIC_VOICE_NOTICE } from '../text/direction';

export interface TtsVoiceInfo {
  id: string;
  name: string;
  displayName: string;
  lang: string;
  localService: boolean | null;
  isDefault: boolean;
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
  // Future Capacitor 8 hook:
  // if ((window as any).Capacitor?.isNativePlatform?.()) return new CapacitorRawiTtsAdapter();
  return new WebSpeechTtsAdapter();
}
