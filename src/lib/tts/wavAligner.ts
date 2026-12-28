/**
 * Local WAV RMS Envelope & Arabic Phonetic Word Alignment (Zero Extra API Cost)
 *
 * Inspects 16-bit LE PCM samples in ~20ms RMS energy frames:
 * - Detects leading silence (`speechStartSec`) and trailing silence (`speechEndSec`).
 * - Detects internal pauses (>= 190ms) and anchors them monotonically to
 *   sentence/clause boundaries inside the chunk so highlight timing never drifts.
 * - Distributes each active sentence window across its words using Arabic phonetic
 *   weighting (base letters + shadda + long vowels + punctuation pauses).
 */

export interface AlignedWordTiming {
  sentenceIndex: number;
  wordIndex: number;
  charStart: number;
  charEnd: number;
  word: string;
  startSec: number;
  endSec: number;
}

export interface WavEnvelopeInfo {
  durationSec: number;
  speechStartSec: number;
  speechEndSec: number;
  pauses: Array<{ startSec: number; endSec: number; durationSec: number }>;
}

/**
 * Computes Arabic phonetic duration weight for a word.
 */
export function arabicPhoneticWeight(word: string): number {
  const clean = word.trim();
  if (!clean) return 0.5;
  let weight = 0;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const code = ch.charCodeAt(0);
    // Skip zero-width / diacritics except shadda (which lengthens consonant)
    if (ch === '\u0651') {
      weight += 0.9; // shadda
      continue;
    }
    if (code >= 0x064b && code <= 0x065f) {
      weight += 0.15;
      continue;
    }
    // Long Arabic vowels
    if (ch === 'ا' || ch === 'آ' || ch === 'أ' || ch === 'إ' || ch === 'و' || ch === 'ي' || ch === 'ى') {
      weight += 1.35;
      continue;
    }
    // Punctuation pause weight
    if (/[،,؛;]/.test(ch)) {
      weight += 1.8;
      continue;
    }
    if (/[.!?؟…]/.test(ch)) {
      weight += 2.6;
      continue;
    }
    weight += 1.0;
  }

  return Math.max(0.8, weight);
}

/**
 * Parses a standard 16-bit LE PCM RIFF/WAV buffer and extracts silence boundaries.
 */
export function analyzeWavEnvelope(wavBuffer: ArrayBuffer): WavEnvelopeInfo | null {
  if (!wavBuffer || wavBuffer.byteLength < 44) return null;
  const view = new DataView(wavBuffer);

  // Check RIFF/WAVE magic
  const magic =
    String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  const wave =
    String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (magic !== 'RIFF' || wave !== 'WAVE') return null;

  let offset = 12;
  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= wavBuffer.byteLength) {
    const id = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
    const size = view.getUint32(offset + 4, true);
    if (id === 'fmt ' && size >= 16 && offset + 24 <= wavBuffer.byteLength) {
      channels = view.getUint16(offset + 10, true) || 1;
      sampleRate = view.getUint32(offset + 12, true) || 24000;
      bitsPerSample = view.getUint16(offset + 22, true) || 16;
    } else if (id === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(size, wavBuffer.byteLength - dataOffset);
      break;
    }
    offset += 8 + size + (size % 2);
  }

  if (dataOffset < 0 || dataSize <= 0 || bitsPerSample !== 16) return null;

  const bytesPerSample = 2 * channels;
  const totalSamples = Math.floor(dataSize / bytesPerSample);
  const durationSec = totalSamples / sampleRate;
  if (totalSamples === 0 || durationSec <= 0) return null;

  // 20ms RMS frames
  const frameSamples = Math.max(1, Math.floor(sampleRate * 0.02));
  const frameCount = Math.ceil(totalSamples / frameSamples);
  const rmsValues = new Float32Array(frameCount);
  let maxRms = 0;

  for (let f = 0; f < frameCount; f += 1) {
    const startSample = f * frameSamples;
    const endSample = Math.min(totalSamples, startSample + frameSamples);
    let sumSq = 0;
    const step = Math.max(1, Math.floor((endSample - startSample) / 160));
    let count = 0;
    for (let s = startSample; s < endSample; s += step) {
      const sample = view.getInt16(dataOffset + s * bytesPerSample, true) / 32768;
      sumSq += sample * sample;
      count += 1;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    rmsValues[f] = rms;
    if (rms > maxRms) maxRms = rms;
  }

  const threshold = Math.max(0.008, maxRms * 0.055);
  let firstActive = 0;
  let lastActive = frameCount - 1;

  for (let f = 0; f < frameCount; f += 1) {
    if (rmsValues[f] >= threshold) {
      firstActive = f;
      break;
    }
  }
  for (let f = frameCount - 1; f >= 0; f -= 1) {
    if (rmsValues[f] >= threshold) {
      lastActive = f;
      break;
    }
  }

  const speechStartSec = (firstActive * frameSamples) / sampleRate;
  const speechEndSec = Math.min(durationSec, ((lastActive + 1) * frameSamples) / sampleRate);

  // Detect internal silence pauses >= 190ms (10 frames)
  const pauses: Array<{ startSec: number; endSec: number; durationSec: number }> = [];
  let silenceStart = -1;
  for (let f = firstActive; f <= lastActive; f += 1) {
    if (rmsValues[f] < threshold) {
      if (silenceStart < 0) silenceStart = f;
    } else if (silenceStart >= 0) {
      const silenceFrames = f - silenceStart;
      if (silenceFrames >= 10) {
        const sSec = (silenceStart * frameSamples) / sampleRate;
        const eSec = (f * frameSamples) / sampleRate;
        pauses.push({ startSec: sSec, endSec: eSec, durationSec: eSec - sSec });
      }
      silenceStart = -1;
    }
  }

  return { durationSec, speechStartSec, speechEndSec, pauses };
}

/**
 * Generates monotonically anchored per-word timings across one or more grouped sentences.
 */
export function buildAlignedWordTimings(
  sentences: Array<{ sentenceIndex: number; text: string }>,
  envelope: WavEnvelopeInfo,
): AlignedWordTiming[] {
  if (sentences.length === 0) return [];
  const speechStart = envelope.speechStartSec;
  const speechEnd = Math.max(speechStart + 0.1, envelope.speechEndSec);
  const totalSpeechSpan = speechEnd - speechStart;

  // Weight each sentence by sum of phonetic weights of its words
  const sentWeights = sentences.map((s) => {
    const words = s.text.trim().split(/\s+/).filter(Boolean);
    return words.reduce((acc, w) => acc + arabicPhoneticWeight(w), 0) || 1;
  });
  const totalWeight = sentWeights.reduce((a, b) => a + b, 0) || 1;

  // Compute expected sentence split times and snap to detected silence pauses when close
  const boundaries: number[] = [speechStart];
  let cumWeight = 0;
  let lastPauseIdx = -1;

  for (let i = 0; i < sentences.length - 1; i += 1) {
    cumWeight += sentWeights[i];
    const expected = speechStart + (cumWeight / totalWeight) * totalSpeechSpan;
    const prevBound = boundaries[boundaries.length - 1];

    // Look for an unused silence pause within ±0.85s of expected boundary
    let matchedPauseMid: number | null = null;
    let bestDist = 0.85;
    for (let p = lastPauseIdx + 1; p < envelope.pauses.length; p += 1) {
      const mid = (envelope.pauses[p].startSec + envelope.pauses[p].endSec) / 2;
      if (mid <= prevBound + 0.15 || mid >= speechEnd - 0.15) continue;
      const dist = Math.abs(mid - expected);
      if (dist < bestDist) {
        bestDist = dist;
        matchedPauseMid = mid;
        lastPauseIdx = p;
      }
    }

    boundaries.push(
      matchedPauseMid !== null
        ? matchedPauseMid
        : Math.max(prevBound + 0.1, Math.min(speechEnd - 0.1, expected)),
    );
  }
  boundaries.push(speechEnd);

  // Distribute each sentence window across its words using Arabic phonetic weighting
  const out: AlignedWordTiming[] = [];
  for (let sIdx = 0; sIdx < sentences.length; sIdx += 1) {
    const sent = sentences[sIdx];
    const winStart = boundaries[sIdx];
    const winEnd = Math.max(winStart + 0.05, boundaries[sIdx + 1]);
    const winDur = winEnd - winStart;

    const regex = /\S+/g;
    const matches: Array<{ word: string; start: number; end: number; weight: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = regex.exec(sent.text)) !== null) {
      matches.push({
        word: m[0],
        start: m.index,
        end: m.index + m[0].length,
        weight: arabicPhoneticWeight(m[0]),
      });
    }
    const wSum = matches.reduce((a, x) => a + x.weight, 0) || 1;
    let cursor = winStart;
    for (let wIdx = 0; wIdx < matches.length; wIdx += 1) {
      const item = matches[wIdx];
      const dur = (item.weight / wSum) * winDur;
      out.push({
        sentenceIndex: sent.sentenceIndex,
        wordIndex: wIdx,
        charStart: item.start,
        charEnd: item.end,
        word: item.word,
        startSec: cursor,
        endSec: cursor + dur,
      });
      cursor += dur;
    }
  }

  return out;
}

/**
 * Binary-searches the active word timing for `currentTimeSec` (adjusted by `syncOffsetSec`).
 */
export function findAlignedWordAtTime(
  timings: AlignedWordTiming[],
  currentTimeSec: number,
  syncOffsetSec = 0,
): AlignedWordTiming | null {
  if (timings.length === 0) return null;
  const t = currentTimeSec + syncOffsetSec;
  if (t <= timings[0].startSec) return timings[0];
  if (t >= timings[timings.length - 1].endSec) return timings[timings.length - 1];

  let lo = 0;
  let hi = timings.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = timings[mid];
    if (t < item.startSec) hi = mid - 1;
    else if (t >= item.endSec) lo = mid + 1;
    else return item;
  }
  return timings[Math.max(0, Math.min(timings.length - 1, lo))];
}
