import React from 'react';
import { Pause, Play } from 'lucide-react';
import type { Book, Chapter, PlaybackSnapshot } from '../types/rawi';
import { formatTimeSec } from '../lib/text/direction';
import { RawiLogo } from './RawiLogo';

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
  const statusLabel = isPlaying ? 'قيد الاستماع' : 'موقوف مؤقتاً';
  const metaText =
    snapshot.mode === 'audio'
      ? `${statusLabel} · ${formatTimeSec(snapshot.audioTimeSec)}`
      : `${statusLabel} · ${chapter?.title || book.author}`;

  return (
    <div
      className="relative shrink-0 px-3 pt-1.5 pb-1"
      style={{
        backgroundColor: 'var(--rawi-surface)',
        borderTop: '1px solid var(--rawi-border)',
      }}
    >
      <div
        className="mx-auto flex max-w-4xl items-center gap-3 rounded-2xl px-3 py-1.5"
        style={{ backgroundColor: 'var(--rawi-surface-2)' }}
      >
        <button
          type="button"
          onClick={onOpenListening}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-right focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rawi-primary)]"
          aria-label={`فتح شاشة الاستماع: ${book.title}`}
        >
          <RawiLogo
            size={34}
            variant={isPlaying ? 'playing' : 'static'}
            className="shrink-0"
          />

          <div className="min-w-0 flex-1">
            <p
              className="truncate text-sm font-semibold leading-tight"
              style={{ color: 'var(--rawi-text)' }}
            >
              {book.title}
            </p>
            <p
              className="mt-0.5 truncate text-[11px] tabular-nums"
              style={{ color: 'var(--rawi-text-muted)' }}
            >
              {metaText}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rawi-primary)]"
          style={{
            backgroundColor: 'var(--rawi-accent-tint)',
            color: 'var(--rawi-primary)',
          }}
        >
          {isPlaying ? (
            <Pause size={16} />
          ) : (
            <Play size={16} className="translate-x-[1px]" />
          )}
        </button>
      </div>
    </div>
  );
};
