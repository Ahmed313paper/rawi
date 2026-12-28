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

export interface TtsVoiceInfo {
  id: string;
  name: string;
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
}

export interface TtsAdapterEvents {
  onStart?: () => void;
  onRange?: (charStart: number, charEnd: number) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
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
    if (a.localService !== b.localService) {
      return a.localService ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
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
    // Web browsers cannot open OS-level TTS engine settings; Android plugin will return true.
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

    // Some browsers populate voices asynchronously after the first getVoices() call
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

  private selectVoice(voiceName?: string, preferredLang?: string): SpeechSynthesisVoice | null {
    if (!this.isSupported()) return null;
    const raw = window.speechSynthesis.getVoices() || [];
    if (raw.length === 0) return null;

    if (voiceName) {
      const exact = raw.find((v) => v.name === voiceName || v.voiceURI === voiceName);
      if (exact) return exact;
    }

    const langPrefix = (preferredLang || 'ar').toLowerCase().slice(0, 2);
    const matching = raw.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
    if (matching.length > 0) {
      const localMatch = matching.find((v) => v.localService);
      return localMatch || matching[0];
    }

    const arFallback = raw.find((v) => v.lang.toLowerCase().startsWith('ar'));
    if (arFallback) return arFallback;

    return raw.find((v) => v.default) || raw[0];
  }

  speak(req: TtsSpeakRequest): void {
    if (!this.isSupported()) {
      this.events.onError?.('هذا المتصفح لا يدعم محرّك القراءة الصوتية المدمج.');
      return;
    }

    this.runToken += 1;
    const token = this.runToken;

    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore cancel errors
    }

    const utterance = new SpeechSynthesisUtterance(req.text);
    const chosenVoice = this.selectVoice(req.voiceName, req.lang);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang || req.lang || 'ar';
    } else {
      utterance.lang = req.lang || 'ar';
    }

    utterance.rate = Math.max(0.6, Math.min(2.0, req.rate || 1.0));
    utterance.pitch = Math.max(0.75, Math.min(1.3, req.pitch || 1.0));

    let ended = false;

    utterance.onstart = () => {
      if (token !== this.runToken) return;
      this.events.onStart?.();
    };

    utterance.onboundary = (event: SpeechSynthesisEvent) => {
      if (token !== this.runToken) return;
      if (typeof event.charIndex === 'number') {
        const len =
          typeof event.charLength === 'number' && event.charLength > 0
            ? event.charLength
            : 0;
        this.events.onRange?.(event.charIndex, event.charIndex + len);
      }
    };

    utterance.onend = () => {
      if (token !== this.runToken || ended) return;
      ended = true;
      this.currentUtterance = null;
      this.events.onEnd?.();
    };

    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      if (token !== this.runToken || ended) return;
      ended = true;
      this.currentUtterance = null;
      // Ignore intentional cancellations
      if (event.error === 'canceled' || event.error === 'interrupted') {
        return;
      }
      this.events.onError?.('تعذّر تشغيل الصوت عبر المتصفح الحالي. تم التبديل للعرض المتزامن الهادئ.');
    };

    this.currentUtterance = utterance;

    // Slight defer avoids Chromium dropping utterances right after cancel()
    window.setTimeout(() => {
      if (token !== this.runToken) return;
      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        this.events.onError?.('تعذّر بدء النطق عبر المتصفح.');
      }
    }, 24);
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
