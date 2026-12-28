import type { PauseProfile, SpeechChunk } from '../../types/rawi';

export interface ChunkerOptions {
  pauseProfile: PauseProfile;
  stripTatweelForTts: boolean;
  stripDiacriticsForTts: boolean;
}

const PAUSE_SCALE: Record<PauseProfile, number> = {
  calm: 1.25,
  natural: 1.0,
  brisk: 0.65,
};

const ARABIC_TATWEEL = '\u0640';
const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/;
const ORNAMENTAL_BULLET_RE = /[•◦▪▸►◆◇❖✦✧★☆●○■□※§¶]/;

/**
 * Builds a normalized spoken buffer while keeping an exact character-index map
 * back to the verbatim display slice so word highlighting never drifts.
 */
export function buildSpokenBuffer(
  verbatim: string,
  options: Pick<ChunkerOptions, 'stripTatweelForTts' | 'stripDiacriticsForTts'>,
): { spokenText: string; spokenToVerbatim: number[] } {
  let spokenText = '';
  const spokenToVerbatim: number[] = [];
  let prevWasSpace = true;

  for (let i = 0; i < verbatim.length; i += 1) {
    const ch = verbatim[i];

    if (options.stripTatweelForTts && ch === ARABIC_TATWEEL) {
      continue;
    }

    if (options.stripDiacriticsForTts && ARABIC_DIACRITICS_RE.test(ch)) {
      continue;
    }

    if (ORNAMENTAL_BULLET_RE.test(ch)) {
      if (!prevWasSpace && spokenText.length > 0) {
        spokenText += ' ';
        spokenToVerbatim.push(i);
        prevWasSpace = true;
      }
      continue;
    }

    if (/\s/.test(ch)) {
      if (!prevWasSpace && spokenText.length > 0) {
        spokenText += ' ';
        spokenToVerbatim.push(i);
        prevWasSpace = true;
      }
      continue;
    }

    spokenText += ch;
    spokenToVerbatim.push(i);
    prevWasSpace = false;
  }

  // Trim trailing space while preserving parallel index array
  while (spokenText.endsWith(' ')) {
    spokenText = spokenText.slice(0, -1);
    spokenToVerbatim.pop();
  }

  return { spokenText, spokenToVerbatim };
}

export function mapSpokenRangeToVerbatim(
  chunk: SpeechChunk,
  spokenStart: number,
  spokenEnd: number,
): { start: number; end: number } {
  if (!chunk.spokenToVerbatim.length || !chunk.text.length) {
    return { start: 0, end: chunk.text.length };
  }
  const safeStartIdx = Math.max(
    0,
    Math.min(spokenStart, chunk.spokenToVerbatim.length - 1),
  );
  const start = chunk.spokenToVerbatim[safeStartIdx];

  let end: number;
  if (spokenEnd <= spokenStart) {
    // Find end of current word in verbatim text
    let cursor = start;
    while (cursor < chunk.text.length && !/\s|[،؛.,؟?!:…—)]/.test(chunk.text[cursor])) {
      cursor += 1;
    }
    end = Math.max(start + 1, cursor);
  } else {
    const safeEndIdx = Math.max(
      safeStartIdx,
      Math.min(spokenEnd - 1, chunk.spokenToVerbatim.length - 1),
    );
    end = Math.min(chunk.text.length, chunk.spokenToVerbatim[safeEndIdx] + 1);
  }

  return { start, end: Math.max(start + 1, end) };
}

export function computeBasePauseMs(
  verbatim: string,
  isParagraphEnd: boolean,
): number {
  if (isParagraphEnd) {
    return 850;
  }
  const trimmed = verbatim.trimEnd();
  if (!trimmed) return 320;
  const lastChar = trimmed[trimmed.length - 1];
  const lastTwo = trimmed.slice(-2);

  if (lastChar === '،' || lastChar === ',') {
    return 200;
  }
  if (lastChar === '؛' || lastChar === ';' || lastChar === ':' || lastChar === '—' || lastChar === '–') {
    return 320;
  }
  if (
    lastChar === '.' ||
    lastChar === '؟' ||
    lastChar === '?' ||
    lastChar === '!' ||
    lastChar === '…' ||
    lastTwo === '."' ||
    lastTwo === '؟»' ||
    lastTwo === '.»' ||
    lastTwo === '!»'
  ) {
    return 520;
  }
  return 280;
}

export function scalePauseMs(baseMs: number, profile: PauseProfile): number {
  return Math.round(baseMs * PAUSE_SCALE[profile]);
}

const STRONG_END_RE = /[.؟?!…]/;
const CLAUSE_END_RE = /[،,؛;:—–]/;
const CLOSING_PUNCT_RE = /["'”’»)\]]/;

/**
 * Splits a single paragraph into natural spoken chunks while preserving exact
 * verbatim character offsets back to the paragraph string.
 */
function splitParagraphIntoSlices(
  paragraph: string,
  maxClauseChars = 145,
): Array<{ start: number; end: number }> {
  const slices: Array<{ start: number; end: number }> = [];
  const len = paragraph.length;
  let segStart = 0;

  while (segStart < len && /\s/.test(paragraph[segStart])) {
    segStart += 1;
  }
  if (segStart >= len) return slices;

  const pushSegment = (rawStart: number, rawEnd: number) => {
    let s = rawStart;
    let e = rawEnd;
    while (s < e && /\s/.test(paragraph[s])) s += 1;
    while (e > s && /\s/.test(paragraph[e - 1])) e -= 1;
    if (e > s) {
      slices.push({ start: s, end: e });
    }
  };

  for (let i = segStart; i < len; i += 1) {
    const ch = paragraph[i];
    const currentLen = i - segStart + 1;

    // Strong sentence boundary
    if (STRONG_END_RE.test(ch)) {
      // Avoid breaking decimals like 1.5 or 1.0
      if (ch === '.' && i > 0 && i + 1 < len && /\d/.test(paragraph[i - 1]) && /\d/.test(paragraph[i + 1])) {
        continue;
      }
      // Consume consecutive ellipsis dots or closing quotes/brackets
      let endIdx = i + 1;
      while (endIdx < len && (paragraph[endIdx] === '.' || CLOSING_PUNCT_RE.test(paragraph[endIdx]))) {
        endIdx += 1;
      }
      if (endIdx - segStart >= 12 || endIdx >= len) {
        pushSegment(segStart, endIdx);
        i = endIdx - 1;
        segStart = endIdx;
        while (segStart < len && /\s/.test(paragraph[segStart])) {
          segStart += 1;
          i = segStart - 1;
        }
      }
      continue;
    }

    // Natural clause boundary when chunk is reasonably long
    if (CLAUSE_END_RE.test(ch) && currentLen >= 38) {
      let endIdx = i + 1;
      while (endIdx < len && CLOSING_PUNCT_RE.test(paragraph[endIdx])) {
        endIdx += 1;
      }
      pushSegment(segStart, endIdx);
      i = endIdx - 1;
      segStart = endIdx;
      while (segStart < len && /\s/.test(paragraph[segStart])) {
        segStart += 1;
        i = segStart - 1;
      }
      continue;
    }

    // Fallback hard split on whitespace if a clause exceeds maxClauseChars
    if (currentLen >= maxClauseChars && /\s/.test(ch)) {
      pushSegment(segStart, i);
      segStart = i + 1;
      while (segStart < len && /\s/.test(paragraph[segStart])) {
        segStart += 1;
        i = segStart - 1;
      }
    }
  }

  if (segStart < len) {
    pushSegment(segStart, len);
  }

  return slices;
}

export function chunkChapterParagraphs(
  chapterIndex: number,
  paragraphs: string[],
  options: ChunkerOptions,
): SpeechChunk[] {
  const chunks: SpeechChunk[] = [];
  let runningIndex = 0;

  paragraphs.forEach((paragraph, paragraphIndex) => {
    const slices = splitParagraphIntoSlices(paragraph);
    slices.forEach((slice, sliceIdx) => {
      const verbatim = paragraph.slice(slice.start, slice.end);
      const { spokenText, spokenToVerbatim } = buildSpokenBuffer(verbatim, options);
      if (!spokenText) return;

      const isParagraphEnd = sliceIdx === slices.length - 1;
      const basePause = computeBasePauseMs(verbatim, isParagraphEnd);
      const pauseAfterMs = scalePauseMs(basePause, options.pauseProfile);

      chunks.push({
        index: runningIndex,
        chapterIndex,
        paragraphIndex,
        charStart: slice.start,
        charEnd: slice.end,
        text: verbatim,
        spokenText,
        spokenToVerbatim,
        pauseAfterMs,
        isParagraphEnd,
      });
      runningIndex += 1;
    });
  });

  return chunks;
}

/**
 * Estimates natural duration (ms) for a spoken chunk when a TTS voice
 * does not emit `onboundary` word events.
 */
export function estimateChunkDurationMs(spokenText: string, rate: number): number {
  const wordCount = Math.max(1, spokenText.trim().split(/\s+/).length);
  const safeRate = Math.max(0.5, Math.min(2.2, rate || 1));
  const baseMsPerWord = 410;
  return Math.round((wordCount * baseMsPerWord) / safeRate);
}
