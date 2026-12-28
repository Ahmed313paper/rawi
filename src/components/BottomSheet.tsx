import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`rawi-sheet-in relative z-10 flex max-h-[88dvh] w-full ${maxWidthClass} flex-col rounded-t-3xl sm:rounded-3xl pb-safe shadow-xl`}
        style={{
          backgroundColor: 'var(--rawi-surface)',
          color: 'var(--rawi-text)',
          borderTop: '1px solid var(--rawi-border)',
        }}
      >
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <div
            className="h-1 w-10 rounded-full"
            style={{ backgroundColor: 'var(--rawi-border-strong)' }}
          />
        </div>

        <div
          className="flex shrink-0 items-center justify-between px-5 py-3.5"
          style={{ borderBottom: '1px solid var(--rawi-border)' }}
        >
          <h2 className="text-base font-bold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[var(--rawi-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rawi-primary)]"
          >
            <X size={20} />
          </button>
        </div>

        <div className="rawi-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {children}
        </div>
      </div>
    </div>
  );
};
