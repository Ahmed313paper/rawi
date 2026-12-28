import type { AudioCue } from '../../types/rawi';

function parseTimestampMs(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const match = cleaned.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const msStr = (match[4] || '0').padEnd(3, '0').slice(0, 3);
  const ms = Number(msStr);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + ms;
}

function stripTags(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/\r/g, '')
    .trim();
}

export function parseSrtOrVtt(content: string): AudioCue[] {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: AudioCue[] = [];

  for (const rawBlock of blocks) {
    const lines = rawBlock
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    if (lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;

    const timingLine = lines[timingIdx];
    const [startRaw, endAndSettings] = timingLine.split('-->');
    if (!startRaw || !endAndSettings) continue;

    const endRaw = endAndSettings.trim().split(/\s+/)[0];
    const startMs = parseTimestampMs(startRaw);
    const endMs = parseTimestampMs(endRaw);
    if (startMs === null || endMs === null) continue;

    const text = stripTags(lines.slice(timingIdx + 1).join(' '));
    if (!text) continue;

    cues.push({
      startMs,
      endMs: Math.max(endMs, startMs + 300),
      text,
    });
  }

  return cues.sort((a, b) => a.startMs - b.startMs);
}

export function parseLrc(content: string): AudioCue[] {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const rawEntries: { startMs: number; text: string }[] = [];

  const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const matches = [...trimmed.matchAll(tagRegex)];
    if (matches.length === 0) continue;

    const text = stripTags(trimmed.replace(tagRegex, ''));
    if (!text) continue;

    for (const m of matches) {
      const minutes = Number(m[1]);
      const seconds = Number(m[2]);
      const fraction = m[3] || '0';
      const ms = Number(fraction.padEnd(3, '0').slice(0, 3));
      const startMs = (minutes * 60 + seconds) * 1000 + ms;
      rawEntries.push({ startMs, text });
    }
  }

  rawEntries.sort((a, b) => a.startMs - b.startMs);

  return rawEntries.map((entry, idx) => {
    const next = rawEntries[idx + 1];
    const endMs = next ? Math.max(entry.startMs + 400, next.startMs) : entry.startMs + 4500;
    return {
      startMs: entry.startMs,
      endMs,
      text: entry.text,
    };
  });
}

export function parseSubtitleFile(fileName: string, content: string): AudioCue[] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.lrc')) {
    return parseLrc(content);
  }
  if (lower.endsWith('.srt') || lower.endsWith('.vtt')) {
    return parseSrtOrVtt(content);
  }
  // Heuristic fallback
  if (content.includes('-->')) {
    return parseSrtOrVtt(content);
  }
  return parseLrc(content);
}
