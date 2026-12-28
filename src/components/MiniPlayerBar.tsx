import React from 'react';
import { Pause, Play, X } from 'lucide-react';
import type { Book, Chapter, PlaybackSnapshot } from '../types/rawi';
import { formatTimeSec } from '../lib/text/direction';
import { RawiLogo } from './RawiLogo';

interface MiniPlayerBarProps {
  book: Book;
  chapter?: Chapter;
  snapshot: PlaybackSnapshot;
  onTogglePlay: () => void;
  onDismiss: () => void;
  onOpenListening: () => void;
}

export const MiniPlayerBar: React.FC<MiniPlayerBarProps> = ({
  book,
  chapter,
  snapshot,
  onTogglePlay,
  onDismiss,
  onOpenListening,
}) => {
  const isPlaying = snapshot.status === 'playing' || snapshot.status === 'loading';
  const statusLabel = isPlaying ? 'قيد الاستماع' : 'موقوف مؤقتاً';
  const metaText =
    snapshot.mode === 'audio'
      ? `${statusLabel} · ${formatTimeSec(snapshot.audioTimeSec)}`
      : `${statusLabel} · ${chapter?.title || book.author}`;

  const progressPct =
    snapshot.mode === 'audio' && snapshot.audioDurationSec > 0
      ? Math.min(100, Math.round((snapshot.audioTimeSec / snapshot.audioDurationSec) * 100))
      : 0;

  return (
    <div
      className="relative shrink-0 overflow-hidden px-3 pt-1.5 pb-1"
      style={{
        backgroundColor: 'var(--rawi-surface)',
        borderTop: '1px solid var(--rawi-border)',
      }}
    >
      {/* 2px top progress accent */}
      <div
        className="absolute inset-x-0 top-0 h-[2px]"
        style={{ backgroundColor: 'var(--rawi-surface-2)' }}
      >
        <div
          className="h-full transition-all"
          style={{
            width: `${progressPct}%`,
            backgroundColor: 'var(--rawi-primary)',
          }}
        />
      </div>

      <div
        className="mx-auto flex max-w-4xl items-center gap-2.5 rounded-2xl px-3 py-1.5"
        style={{ backgroundColor: 'var(--rawi-surface-2)' }}
      >
        <button
          type="button"
          onClick={onOpenListening}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-right focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rawi-primary)]"
          aria-label={`فتح القارئ: ${book.title}`}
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

        <button
          type="button"
          onClick={onDismiss}
          aria-label="إغلاق شريط التشغيل"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/10"
          style={{ color: 'var(--rawi-text-muted)' }}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
};
