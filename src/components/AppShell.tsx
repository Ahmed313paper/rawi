import React, { useEffect, useState } from 'react';
import { BookOpen, Home, Settings } from 'lucide-react';
import type { TabId } from '../types/rawi';
import { RawiLogo } from './RawiLogo';

/**
 * Clean root header (redundant top-left gear removed — Settings is now Tab 3).
 */
export const RootHeader: React.FC = () => {
  return (
    <header
      className="shrink-0 pt-safe"
      style={{
        backgroundColor: 'var(--rawi-surface)',
        borderBottom: '1px solid var(--rawi-border)',
      }}
    >
      <div className="mx-auto flex h-[54px] max-w-5xl items-center justify-between px-4">
        <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
          <RawiLogo size={32} variant="static" />
          <span
            className="text-lg font-bold tracking-tight"
            style={{ color: 'var(--rawi-text)' }}
          >
            راوي
          </span>
        </div>
        <span
          dir="ltr"
          translate="no"
          className="font-mono-ltr text-[11px] font-semibold"
          style={{ color: 'var(--rawi-text-soft)' }}
        >
          v2.1.0
        </span>
      </div>
    </header>
  );
};

interface BottomNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
}

const NAV_ITEMS: Array<{
  id: 'library' | 'reader' | 'settings';
  label: string;
  Icon: React.FC<{ size?: number; strokeWidth?: number }>;
}> = [
  { id: 'library', label: 'الرئيسية', Icon: Home },
  { id: 'reader', label: 'القارئ', Icon: BookOpen },
  { id: 'settings', label: 'الإعدادات', Icon: Settings },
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
      const shrunk = vv.height < baseHeight * 0.72 && baseHeight - vv.height > 140;
      setKeyboardOpen(shrunk);
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  if (keyboardOpen) return null;

  const resolvedTab =
    activeTab === 'listening' ? 'reader' : activeTab === 'bookmarks' ? 'reader' : activeTab;

  return (
    <nav
      aria-label="التنقل الرئيسي"
      className="shrink-0 pb-safe"
      style={{
        backgroundColor: 'var(--rawi-surface)',
        borderTop: '1px solid var(--rawi-border)',
      }}
    >
      <div className="mx-auto grid h-[60px] max-w-5xl grid-cols-3 items-center px-2">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive = resolvedTab === id;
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
