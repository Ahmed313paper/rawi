import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Headphones,
  Library,
  Settings,
} from 'lucide-react';
import type { TabId } from '../types/rawi';
import { RawiLogo } from './RawiLogo';

interface TopHeaderProps {
  onOpenSettings: () => void;
}

/**
 * Single clean root header (52-56px beneath safe-area-inset-top):
 * RIGHT: [32x32 rounded #7BC9C9 RawiLogo] راوي
 * LEFT: single ghost Settings gear button
 */
export const RootHeader: React.FC<TopHeaderProps> = ({ onOpenSettings }) => {
  return (
    <header
      className="shrink-0 pt-safe"
      style={{
        backgroundColor: 'var(--rawi-surface)',
        borderBottom: '1px solid var(--rawi-border)',
      }}
    >
      <div className="mx-auto flex h-[54px] max-w-5xl items-center justify-between px-4">
        <div className="flex items-center gap-2.5 shrink-0 whitespace-nowrap">
          <RawiLogo size={32} variant="static" />
          <span
            className="text-lg font-bold tracking-tight"
            style={{ color: 'var(--rawi-text)' }}
          >
            راوي
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="الإعدادات"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--rawi-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rawi-primary)]"
          style={{ color: 'var(--rawi-text-muted)' }}
        >
          <Settings size={21} strokeWidth={1.85} />
        </button>
      </div>
    </header>
  );
};

interface BottomNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
}

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  Icon: React.FC<{ size?: number; strokeWidth?: number }>;
}> = [
  { id: 'library', label: 'المكتبة', Icon: Library },
  { id: 'reader', label: 'القارئ', Icon: BookOpen },
  { id: 'listening', label: 'الاستماع', Icon: Headphones },
  { id: 'bookmarks', label: 'العلامات', Icon: Bookmark },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
}) => {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const baseHeight = window.innerHeight;
    const onResize = () => {
      // Hide bottom nav gracefully when mobile soft keyboard shrinks viewport
      const shrunk = vv.height < baseHeight * 0.72 && baseHeight - vv.height > 140;
      setKeyboardOpen(shrunk);
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  if (keyboardOpen) return null;

  return (
    <nav
      aria-label="التنقل الرئيسي"
      className="shrink-0 pb-safe"
      style={{
        backgroundColor: 'var(--rawi-surface)',
        borderTop: '1px solid var(--rawi-border)',
      }}
    >
      <div className="mx-auto grid h-[60px] max-w-5xl grid-cols-4 items-center px-2">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className="flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--rawi-primary)]"
              style={{
                color: isActive ? 'var(--rawi-primary)' : 'var(--rawi-text-muted)',
              }}
            >
              <span
                className="flex h-7 w-12 items-center justify-center rounded-full transition-colors"
                style={{
                  backgroundColor: isActive ? 'var(--rawi-accent-tint)' : 'transparent',
                }}
              >
                <Icon size={20} strokeWidth={isActive ? 2.2 : 1.75} />
              </span>
              <span className="whitespace-nowrap text-[11px] font-semibold leading-tight">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
