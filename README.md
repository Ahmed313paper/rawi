# RAWI (`راوي`) — `v1.0.0`

Calm, local-first Arabic & bilingual reading + synchronized audio/TTS web application for the **MIRVA (`ميرفا`)** ecosystem.

All books, chapters, audio blobs, bookmarks, progress, and settings stay **100% local in the browser** via IndexedDB (`Dexie` database `rawi_db`). No server backend and no API keys are required.

## Connecting Native Android TTS in Capacitor 8 (`com.mirva.rawi`)

Speech synthesis is isolated behind the `TtsAdapter` interface in `src/lib/tts/ttsAdapter.ts`:

- Current web build uses `WebSpeechTtsAdapter` (`window.speechSynthesis` with `onboundary` word sync and graceful clause-level fallback).
- When packaging as a Capacitor 8 Android APK:
  1. Implement a native plugin `RawiTtsPlugin` wrapping `android.speech.tts.TextToSpeech` and forwarding `UtteranceProgressListener.onRangeStart(utteranceId, start, end, frame)` to JS.
  2. Add `CapacitorRawiTtsAdapter implements TtsAdapter` implementing `getVoices()`, `speak(req)`, `stop()`, `supportsNativeSettings() => true`, and `openNativeSettings()`.
  3. Update `createDefaultTtsAdapter()` in `src/lib/tts/ttsAdapter.ts` to return `CapacitorRawiTtsAdapter` when running inside the Capacitor native shell. No UI components need changes.

## Native Shell Hooks

- Safe-area insets: `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` are wired via `.pt-safe` / `.pb-safe`.
- Predictive Back: `window.__MIRVA_BACK__()` unwinds open sheets, Settings sub-pages, Settings, Listening, Reader, and Bookmarks, returning `false` only at the root Library screen.
