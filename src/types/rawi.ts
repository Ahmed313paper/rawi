export type BookKind = 'text' | 'epub' | 'pdf' | 'audio';
export type BookLanguage = 'ar' | 'en' | 'mixed';
export type TextDir = 'rtl' | 'ltr';

export type ThemeMode = 'system' | 'light' | 'dark' | 'oled';
export type ReaderPaperMode = 'auto' | 'paper' | 'light' | 'dark' | 'oled';
export type ReaderFontFamily = 'naskh' | 'amiri' | 'cairo' | 'system';
export type PauseProfile = 'calm' | 'natural' | 'brisk';
export type BookmarkColor = 'teal' | 'amber' | 'rose' | 'slate';

export type AudioEngineId = 'silma_tts' | 'cloud_byok' | 'neural_local' | 'system';
export type SilmaMode = 'hf_space' | 'custom_url';
export type SilmaChunkSizeMode = 'short' | 'balanced' | 'long';

export interface SilmaTtsConfig {
  mode: SilmaMode;
  baseUrl: string;
  apiName: string;
  chunkSizeMode: SilmaChunkSizeMode;
  /** Strictly OFF by default so unexpected Gemini API quota is never consumed without consent */
  allowCloudFallback: boolean;
}

export const DEFAULT_SILMA_CONFIG: SilmaTtsConfig = {
  mode: 'hf_space',
  baseUrl: 'https://silma-ai-silma-tts-v1-demo.hf.space',
  apiName: '/do_inference',
  chunkSizeMode: 'balanced',
  allowCloudFallback: false,
};
export type CloudProviderPreset = 'gemini' | 'openai' | 'elevenlabs' | 'custom';
export type CloudDiacriticsMode = 'keep' | 'strip';
export type CloudChunkSizeMode = 'short' | 'balanced' | 'economy';
export type NeuralPackStatus = 'not_installed' | 'ready' | 'needs_setup';

export interface PronunciationRule {
  id: string;
  source: string;
  target: string;
}

export interface CloudTtsConfig {
  preset: CloudProviderPreset;
  baseUrl: string;
  modelId: string;
  voiceId: string;
  style?: string;
  diacriticsMode?: CloudDiacriticsMode;
  normalizePunctuation?: boolean;
  pronunciationMap?: PronunciationRule[];
  autoModelFallbackOn429?: boolean;
  chunkSizeMode?: CloudChunkSizeMode;
}

export const DEFAULT_CLOUD_CONFIG: CloudTtsConfig = {
  preset: 'openai',
  baseUrl: 'https://api.openai.com',
  modelId: 'tts-1',
  voiceId: 'alloy',
  style: '',
  diacriticsMode: 'keep',
  normalizePunctuation: true,
  pronunciationMap: [],
  autoModelFallbackOn429: true,
  chunkSizeMode: 'balanced',
};

export interface NeuralVoicePack {
  id: string;
  name: string;
  lang: string;
  format: 'piper_onnx' | 'sherpa_onnx';
  sizeBytes: number;
  sha256?: string;
  source: 'local_import' | 'catalog';
  localPath?: string;
  installedAt: number;
  hasTokensOrConfig: boolean;
}

export interface NeuralCatalogEntry {
  id: string;
  name: string;
  lang: string;
  format: 'piper_onnx' | 'sherpa_onnx';
  sizeBytes: number;
  downloadUrl: string;
  sha256?: string;
  description?: string;
}

export interface CloudAudioCacheRecord {
  key: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
}

export type TabId = 'library' | 'reader' | 'listening' | 'bookmarks' | 'settings';
export type HighlightMode = 'word' | 'sentence';

export type SettingsSubPage =
  | null
  | 'appearance'
  | 'voice'
  | 'advanced'
  | 'neural'
  | 'data'
  | 'about';

export interface AudioCue {
  startMs: number;
  endMs: number;
  text: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  kind: BookKind;
  language: BookLanguage;
  dir: TextDir;
  coverTint: string;
  chapterCount: number;
  wordCount: number;
  totalChars: number;
  createdAt: number;
  lastOpenedAt: number;
  audioMime?: string;
  audioFileName?: string;
  audioDurationSec?: number;
  hasTranscript?: boolean;
}

export interface Chapter {
  id: string;
  bookId: string;
  index: number;
  title: string;
  paragraphs: string[];
  cues?: AudioCue[];
}

export interface AudioBlobRecord {
  bookId: string;
  blob: Blob;
  mimeType: string;
  fileName: string;
  durationSec?: number;
}

export interface Bookmark {
  id: string;
  bookId: string;
  chapterIndex: number;
  chunkIndex: number;
  charStart: number;
  charEnd: number;
  excerpt: string;
  color: BookmarkColor;
  note: string;
  createdAt: number;
}

export interface ReadingProgress {
  bookId: string;
  chapterIndex: number;
  chunkIndex: number;
  charOffset: number;
  audioTimeSec: number;
  percentComplete: number;
  updatedAt: number;
  /** Exact word persistence fields (v2.0+) */
  sentenceIndex?: number;
  wordIndexInSentence?: number;
  globalWordIndex?: number;
  currentWordText?: string;
  audioOffsetSec?: number;
  engineId?: AudioEngineId;
}

export interface AppSettings {
  id: string;
  theme: ThemeMode;
  readerPaper: ReaderPaperMode;
  fontFamily: ReaderFontFamily;
  fontSize: number;
  lineHeight: number;
  marginX: number;
  ttsVoiceName: string;
  ttsRate: number;
  ttsPitch: number;
  pauseProfile: PauseProfile;
  stripTatweelForTts: boolean;
  stripDiacriticsForTts: boolean;
  autoScrollReader: boolean;
  /** Unified 3-engine audio architecture */
  audioEngine: AudioEngineId;
  enableEngineFallback: boolean;
  cloudConfig: CloudTtsConfig;
  activeNeuralPackId: string;
  neuralCatalogUrl: string;
  neuralStripDiacritics: boolean;
  /** v2.1.0 reading highlight & calibration */
  highlightMode: HighlightMode;
  syncOffsetSec: number;
  /** v2.2.0 SILMA TTS v1 free primary engine */
  silmaConfig: SilmaTtsConfig;
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  theme: 'system',
  readerPaper: 'auto',
  fontFamily: 'naskh',
  fontSize: 20,
  lineHeight: 1.9,
  marginX: 20,
  ttsVoiceName: '',
  ttsRate: 1.0,
  ttsPitch: 1.0,
  pauseProfile: 'natural',
  stripTatweelForTts: true,
  stripDiacriticsForTts: false,
  autoScrollReader: true,
  audioEngine: 'silma_tts',
  enableEngineFallback: true,
  cloudConfig: { ...DEFAULT_CLOUD_CONFIG },
  activeNeuralPackId: '',
  neuralCatalogUrl: '',
  neuralStripDiacritics: false,
  highlightMode: 'word',
  syncOffsetSec: 0,
  silmaConfig: { ...DEFAULT_SILMA_CONFIG },
};

export interface SpeechChunk {
  index: number;
  chapterIndex: number;
  paragraphIndex: number;
  /** Inclusive start offset in the verbatim paragraph string */
  charStart: number;
  /** Exclusive end offset in the verbatim paragraph string */
  charEnd: number;
  /** Verbatim text as rendered on screen */
  text: string;
  /** Normalized spoken text sent to TTS engine */
  spokenText: string;
  /**
   * Maps each character index in spokenText back to the corresponding
   * character offset relative to the start of verbatim `text`.
   */
  spokenToVerbatim: number[];
  /** Natural breathing pause after this chunk (milliseconds, pre-rate scaling or already scaled by profile) */
  pauseAfterMs: number;
  isParagraphEnd: boolean;
}

export type SleepTimerMode = null | 10 | 15 | 30 | 45 | 60 | 'chapter';

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'loading' | 'error';

export interface PlaybackSnapshot {
  status: PlaybackStatus;
  bookId: string | null;
  mode: 'tts' | 'audio';
  activeEngine: AudioEngineId;
  fallbackNotice: string | null;
  chapterIndex: number;
  chunkIndex: number;
  /** Word range inside the current chunk's verbatim text */
  wordRange: { start: number; end: number } | null;
  /** Active cue index when in audio mode with transcript cues */
  cueIndex: number;
  audioTimeSec: number;
  audioDurationSec: number;
  rate: number;
  pitch: number;
  sleepTimerMode: SleepTimerMode;
  sleepTimerEndsAt: number | null;
  errorMessage: string | null;
  supportsWordBoundary: boolean;
}

export interface LibraryExportPayload {
  app: 'RAWI';
  version: '1.0.0' | '1.1.0' | '2.0.0';
  exportedAt: number;
  books: Book[];
  chapters: Chapter[];
  bookmarks: Bookmark[];
  progress: ReadingProgress[];
  settings: AppSettings;
}
