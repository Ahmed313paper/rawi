import React from 'react';
import { Pause, Play } from 'lucide-react';
import type { Book, Chapter, PlaybackSnapshot } from '../types/rawi';
import { formatTimeSec } from '../lib/text/direction';

interface MiniPlayerBarProps {
  book: Book;
  chapter?: Chapter;
  snapshot: PlaybackSnapshot;
  onTogglePlay: () => void;
  onOpenListening: () => void;
}

export const MiniPlayerBar: React.FC<MiniPlayerBarProps> = ({
  book,
  chapter,
  snapshot,
  onTogglePlay,
  onOpenListening,
}) => {
  const isPlaying = snapshot.status === 'playing' || snapshot.status === 'loading';
  const subtitle =
    snapshot.mode === 'audio'
      ? `${formatTimeSec(snapshot.audioTimeSec)} / ${formatTimeSec(snapshot.audioDurationSec)}`
      : chapter?.title || book.author;

  const progressPct =
    snapshot.mode === 'audio' && snapshot.audioDurationSec > 0
      ? Math.min(100, Math.round((snapshot.audioTimeSec / snapshot.audioDurationSec) * 100))
      : undefined;

  return (
    <div
      className="relative shrink-0 px-3 pt-1.5 pb-1"
      style={{
        backgroundColor: 'var(--rawi-surface)',
        borderTop: '1px solid var(--rawi-border)',
      }}
    >
      <div className="mx-auto flex max-w-5xl items-center gap-3 rounded-2xl px-3 py-1.5 transition-colors"
        style={{ backgroundColor: 'var(--rawi-surface-2)' }}
      >
        <button
          type="button"
          onClick={onOpenListening}
          className="flex min-w-0 flex-1 items-center gap-3 text-right focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rawi-primary)] rounded-xl"
          aria-label={`فتح شاشة الاستماع: ${book.title}`}
        >
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              isPlaying ? 'rawi-eq-playing' : ''
            }`}
            style={{ backgroundColor: 'var(--rawi-accent-tint)' }}
            aria-hidden="true"
          >
            <div className="flex h-4 items-end gap-[2px]">
              <span
                className="rawi-eq-bar w-[2.5px] h-full rounded-full"
                style={{
                  backgroundColor: 'var(--rawi-primary)',
                  ['--eq-dur' as string]: '0.9s',
                  ['--eq-delay' as string]: '0s',
                }}
              />
              <span
                className="rawi-eq-bar w-[2.5px] h-full rounded-full"
                style={{
                  backgroundColor: 'var(--rawi-primary)',
                  ['--eq-dur' as string]: '1.1s',
                  ['--eq-delay' as string]: '0.2s',
                }}
              />
              <span
                className="rawi-eq-bar w-[2.5px] h-full rounded-full"
                style={{
                  backgroundColor: 'var(--rawi-primary)',
                  ['--eq-dur' as string]: '0.85s',
                  ['--eq-delay' as string]: '0.35s',
                }}
              />
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold" style={{ color: 'var(--rawi-text)' }}>
              {book.title}
            </p>
            <p
              className="truncate text-xs tabular-nums"
              style={{ color: 'var(--rawi-text-muted)' }}
            >
              {subtitle}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rawi-primary)]"
          style={{
            backgroundColor: 'var(--rawi-primary)',
            color: 'var(--rawi-on-primary)',
          }}
        >
          {isPlaying ? <Pause size={18} /> : <Play size={18} className="translate-x-[1px]" />}
        </button>
      </div>
      {typeof progressPct === 'number' && (
        <div
          className="mx-auto mt-1 h-[2px] max-w-5xl overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--rawi-border)' }}
        >
          <div
            className="h-full transition-all"
            style={{
              width: `${progressPct}%`,
              backgroundColor: 'var(--rawi-primary)',
            }}
          />
        </div>
      )}
    </div>
  );
};
