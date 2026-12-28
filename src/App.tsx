import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type Book,
  type Bookmark,
  type BookmarkColor,
  type Chapter,
  type PlaybackSnapshot,
  type ReadingProgress,
  type SettingsSubPage,
  type SleepTimerMode,
  type TabId,
} from './types/rawi';
import {
  db,
  loadSettings,
  saveSettings,
  touchBookOpened,
} from './lib/db/database';
import { seedDemoBookIfEmpty } from './lib/db/seed';
import { createId } from './lib/text/direction';
import { playbackController } from './lib/tts/playbackController';
import type { TtsVoiceInfo } from './lib/tts/ttsAdapter';
import { addMediaActionListener } from './lib/media/mediaService';
import { SplashOverlay } from './components/SplashOverlay';
import { BottomNav, RootHeader } from './components/AppShell';
import { MiniPlayerBar } from './components/MiniPlayerBar';
import { LibraryScreen } from './screens/LibraryScreen';
import { ReaderScreen } from './screens/ReaderScreen';
import { ListeningScreen } from './screens/ListeningScreen';
import { BookmarksScreen } from './screens/BookmarksScreen';
import { SettingsScreen } from './screens/SettingsScreen';

declare global {
  interface Window {
    __MIRVA_BACK__?: () => boolean;
  }
}

export default function App() {
  const skipSplash =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [splashKey, setSplashKey] = useState(0);
  const [showSplash, setShowSplash] = useState(!skipSplash);
  const [ready, setReady] = useState(false);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [books, setBooks] = useState<Book[]>([]);
  const [chaptersByBookId, setChaptersByBookId] = useState<Map<string, Chapter[]>>(
    () => new Map(),
  );
  const [progressMap, setProgressMap] = useState<Map<string, ReadingProgress>>(
    () => new Map(),
  );
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [voices, setVoices] = useState<TtsVoiceInfo[]>([]);
  const [voicesLoaded, setVoicesLoaded] = useState(false);

  const [activeTab, setActiveTab] = useState<TabId>('library');
  const [prevTabBeforeListening, setPrevTabBeforeListening] =
    useState<TabId>('library');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage>(null);
  const [prevTabBeforeSettings, setPrevTabBeforeSettings] =
    useState<TabId>('library');

  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [aaOpen, setAaOpen] = useState(false);
  const [miniPlayerDismissed, setMiniPlayerDismissed] = useState(false);

  const [currentBookId, setCurrentBookId] = useState<string | null>(null);
  const [readerChapterIdx, setReaderChapterIdx] = useState(0);

  const [snapshot, setSnapshot] = useState<PlaybackSnapshot>(() =>
    playbackController.getSnapshot(),
  );

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  const replaySplash = useCallback(() => {
    setSplashKey((k) => k + 1);
    setShowSplash(true);
  }, []);

  // Theme class syncing
  useEffect(() => {
    const apply = () => {
      const root = document.documentElement;
      const prefersDark =
        window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
      root.classList.remove('dark', 'oled', 'light');
      if (settings.theme === 'oled') {
        root.classList.add('dark', 'oled');
      } else if (
        settings.theme === 'dark' ||
        (settings.theme === 'system' && prefersDark)
      ) {
        root.classList.add('dark');
      } else {
        root.classList.add('light');
      }
    };
    apply();

    if (settings.theme !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => apply();
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings.theme]);

  const reloadDatabaseState = useCallback(async () => {
    const [allBooks, allChapters, allProgress, allBookmarks] = await Promise.all([
      db.books.toArray(),
      db.chapters.toArray(),
      db.progress.toArray(),
      db.bookmarks.toArray(),
    ]);

    const chMap = new Map<string, Chapter[]>();
    for (const ch of allChapters) {
      const list = chMap.get(ch.bookId) || [];
      list.push(ch);
      chMap.set(ch.bookId, list);
    }
    chMap.forEach((list) => list.sort((a, b) => a.index - b.index));

    const prMap = new Map<string, ReadingProgress>();
    for (const pr of allProgress) {
      prMap.set(pr.bookId, pr);
    }

    const sortedBooks = [...allBooks].sort(
      (a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0),
    );

    setBooks(sortedBooks);
    setChaptersByBookId(chMap);
    setProgressMap(prMap);
    setBookmarks(allBookmarks);

    setCurrentBookId((prev) => {
      if (prev && sortedBooks.some((b) => b.id === prev)) return prev;
      return sortedBooks[0]?.id || null;
    });
  }, []);

  useEffect(() => {
    let active = true;
    playbackController.setFallbackListener((msg) => {
      if (active) notify(msg);
    });
    const unsub = playbackController.subscribe((snap) => {
      if (!active) return;
      setSnapshot(snap);
      if (snap.status === 'playing' || snap.status === 'loading') {
        setMiniPlayerDismissed(false);
      }
    });

    // Bridge native lock-screen / notification / Bluetooth headset controls
    let mediaHandle: { remove: () => Promise<void> } | null = null;
    void addMediaActionListener((action) => {
      if (!active) return;
      if (action === 'play') playbackController.play();
      else if (action === 'pause') playbackController.pause();
      else if (action === 'next') playbackController.nextChunk();
      else if (action === 'prev') playbackController.prevChunk();
      else if (action === 'stop') {
        playbackController.dismissSession();
        setMiniPlayerDismissed(true);
      }
    }).then((h) => {
      mediaHandle = h;
    });

    const boot = async () => {
      const loadedSettings = await loadSettings();
      await seedDemoBookIfEmpty();
      if (!active) return;
      setSettings(loadedSettings);
      playbackController.applySettings(loadedSettings);
      await reloadDatabaseState();
      const loadedVoices = await playbackController.getVoices();
      if (!active) return;
      setVoices(loadedVoices);
      setVoicesLoaded(true);
      setReady(true);
    };
    void boot();

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const onVoices = () => {
        void playbackController.getVoices().then((v) => {
          if (active) {
            setVoices(v);
            setVoicesLoaded(true);
          }
        });
      };
      window.speechSynthesis.addEventListener('voiceschanged', onVoices);
      return () => {
        active = false;
        unsub();
        if (mediaHandle) void mediaHandle.remove();
        window.speechSynthesis.removeEventListener('voiceschanged', onVoices);
      };
    }

    return () => {
      active = false;
      unsub();
      if (mediaHandle) void mediaHandle.remove();
    };
  }, [reloadDatabaseState]);

  useEffect(() => {
    if (!snapshot.bookId) return;
    if (snapshot.status === 'paused' || snapshot.status === 'idle') {
      void db.progress.get(snapshot.bookId).then((row) => {
        if (!row) return;
        setProgressMap((prev) => {
          const next = new Map(prev);
          next.set(row.bookId, row);
          return next;
        });
      });
    }
  }, [snapshot.bookId, snapshot.status, snapshot.chapterIndex]);

  const currentBook = useMemo(
    () => books.find((b) => b.id === currentBookId) || books[0] || null,
    [books, currentBookId],
  );

  const currentChapters = useMemo(
    () => (currentBook ? chaptersByBookId.get(currentBook.id) || [] : []),
    [currentBook, chaptersByBookId],
  );

  const activePlaybackBook = useMemo(
    () =>
      snapshot.bookId
        ? books.find((b) => b.id === snapshot.bookId) || null
        : null,
    [books, snapshot.bookId],
  );

  const activePlaybackChapter = useMemo(() => {
    if (!activePlaybackBook) return undefined;
    const chList = chaptersByBookId.get(activePlaybackBook.id) || [];
    return chList[snapshot.chapterIndex] || chList[0];
  }, [activePlaybackBook, chaptersByBookId, snapshot.chapterIndex]);

  const handleUpdateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const merged = await saveSettings(patch);
    setSettings(merged);
    playbackController.applySettings(merged);
  }, []);

  const handleOpenReader = useCallback(
    async (book: Book, targetChapter?: number) => {
      setCurrentBookId(book.id);
      const savedProg = progressMap.get(book.id);
      const chIdx = targetChapter ?? savedProg?.chapterIndex ?? 0;
      setReaderChapterIdx(chIdx);
      setActiveTab('reader');
      await touchBookOpened(book.id);
      await reloadDatabaseState();
    },
    [progressMap, reloadDatabaseState],
  );

  const handleOpenListening = useCallback(
    async (
      book: Book,
      initial?: { chapterIndex?: number; chunkIndex?: number; autoPlay?: boolean },
    ) => {
      setCurrentBookId(book.id);
      if (activeTab !== 'listening') setPrevTabBeforeListening(activeTab);
      const chList = chaptersByBookId.get(book.id) || [];
      const savedProg = progressMap.get(book.id);
      await playbackController.loadBook(book, chList, settings, {
        chapterIndex: initial?.chapterIndex ?? savedProg?.chapterIndex ?? 0,
        chunkIndex: initial?.chunkIndex ?? savedProg?.chunkIndex ?? 0,
        audioTimeSec: savedProg?.audioTimeSec ?? 0,
      });
      setActiveTab('listening');
      await touchBookOpened(book.id);
      if (initial?.autoPlay) {
        playbackController.play();
      }
      await reloadDatabaseState();
    },
    [activeTab, chaptersByBookId, progressMap, settings, reloadDatabaseState],
  );

  const handleListenFromChunk = useCallback(
    async (chapterIndex: number, chunkIndex: number) => {
      if (!currentBook) return;
      await handleOpenListening(currentBook, {
        chapterIndex,
        chunkIndex,
        autoPlay: true,
      });
    },
    [currentBook, handleOpenListening],
  );

  const handleAddBookmark = useCallback(
    async (params: {
      chapterIndex: number;
      chunkIndex: number;
      charStart: number;
      charEnd: number;
      excerpt: string;
      color: BookmarkColor;
      note: string;
    }) => {
      if (!currentBook) return;
      const bm: Bookmark = {
        id: createId('bm'),
        bookId: currentBook.id,
        chapterIndex: params.chapterIndex,
        chunkIndex: params.chunkIndex,
        charStart: params.charStart,
        charEnd: params.charEnd,
        excerpt: params.excerpt,
        color: params.color,
        note: params.note,
        createdAt: Date.now(),
      };
      await db.bookmarks.put(bm);
      setBookmarks((prev) => [bm, ...prev]);
    },
    [currentBook],
  );

  const handleUpdateBookmarkNote = useCallback(async (id: string, note: string) => {
    await db.bookmarks.update(id, { note });
    setBookmarks((prev) =>
      prev.map((bm) => (bm.id === id ? { ...bm, note } : bm)),
    );
  }, []);

  const handleDeleteBookmark = useCallback(async (id: string) => {
    await db.bookmarks.delete(id);
    setBookmarks((prev) => prev.filter((bm) => bm.id !== id));
  }, []);

  const handleSelectTab = useCallback(
    (tab: TabId) => {
      if (tab === 'settings') {
        setPrevTabBeforeSettings(activeTab === 'settings' ? 'library' : activeTab);
        setSettingsSubPage(null);
        setSettingsOpen(true);
        return;
      }
      setSettingsOpen(false);
      setSettingsSubPage(null);
      if (tab === 'listening' && activeTab !== 'listening') {
        setPrevTabBeforeListening(activeTab);
        if (currentBook && snapshot.bookId !== currentBook.id) {
          const chList = chaptersByBookId.get(currentBook.id) || [];
          const prog = progressMap.get(currentBook.id);
          void playbackController.loadBook(currentBook, chList, settings, {
            chapterIndex: prog?.chapterIndex ?? 0,
            chunkIndex: prog?.chunkIndex ?? 0,
            audioTimeSec: prog?.audioTimeSec ?? 0,
          });
        }
      }
      setActiveTab(tab);
    },
    [activeTab, currentBook, snapshot.bookId, chaptersByBookId, progressMap, settings],
  );

  // Android Predictive Back hook
  useEffect(() => {
    window.__MIRVA_BACK__ = (): boolean => {
      if (tocOpen) {
        setTocOpen(false);
        return true;
      }
      if (aaOpen) {
        setAaOpen(false);
        return true;
      }
      if (addSheetOpen) {
        setAddSheetOpen(false);
        return true;
      }
      if (settingsOpen) {
        if (settingsSubPage) {
          setSettingsSubPage(null);
        } else {
          setSettingsOpen(false);
          setActiveTab(prevTabBeforeSettings);
        }
        return true;
      }
      if (activeTab === 'listening') {
        setActiveTab(
          prevTabBeforeListening === 'listening' ? 'library' : prevTabBeforeListening,
        );
        return true;
      }
      if (activeTab === 'reader' || activeTab === 'bookmarks') {
        setActiveTab('library');
        return true;
      }
      return false;
    };
    return () => {
      delete window.__MIRVA_BACK__;
    };
  }, [
    tocOpen,
    aaOpen,
    addSheetOpen,
    settingsOpen,
    settingsSubPage,
    prevTabBeforeSettings,
    activeTab,
    prevTabBeforeListening,
  ]);

  // Android hardware / Predictive Back via @capacitor/app -> window.__MIRVA_BACK__()
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('backButton', () => {
      const handled = window.__MIRVA_BACK__?.() ?? false;
      if (!handled) {
        void CapApp.minimizeApp();
      }
    }).then((h) => {
      if (disposed) {
        void h.remove();
      } else {
        handle = h;
      }
    });
    return () => {
      disposed = true;
      if (handle) {
        void handle.remove();
      }
    };
  }, []);

  // Focused screens hide root header & bottom nav for calm immersion (no double headers!)
  const isFocusedMode = activeTab === 'reader' || activeTab === 'listening';

  // Hide mini-player inside Reader if pointing to the exact same book & chapter being read
  const isSameAsReaderChapter =
    activeTab === 'reader' &&
    snapshot.bookId === currentBook?.id &&
    snapshot.chapterIndex === readerChapterIdx;

  const showMiniPlayer =
    !miniPlayerDismissed &&
    activeTab !== 'listening' &&
    activeTab !== 'reader' &&
    Boolean(activePlaybackBook) &&
    (snapshot.status === 'playing' ||
      snapshot.status === 'paused' ||
      snapshot.status === 'loading');

  return (
    <div
      className="relative flex h-[100dvh] w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--rawi-bg)', color: 'var(--rawi-text)' }}
    >
      {showSplash && (
        <SplashOverlay key={splashKey} onDone={() => setShowSplash(false)} />
      )}

      {settingsOpen ? (
        <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-hidden">
            <SettingsScreen
              settings={settings}
              subPage={settingsSubPage}
              voices={voices}
              onSetSubPage={setSettingsSubPage}
              onCloseSettings={() => {
                setSettingsOpen(false);
                setSettingsSubPage(null);
                setActiveTab(prevTabBeforeSettings);
              }}
              onUpdateSettings={handleUpdateSettings}
              onPreviewVoice={(sample) =>
                playbackController.previewVoice(
                  sample,
                  settings.ttsVoiceName,
                  settings.ttsRate,
                  settings.ttsPitch,
                )
              }
              onRefreshVoices={async () => {
                const refreshed = await playbackController.getVoices();
                setVoices(refreshed);
                setVoicesLoaded(true);
                notify(`تم تحديث قائمة الأصوات (${refreshed.length}).`);
              }}
              onReplaySplash={replaySplash}
              onOpenNativeTtsSettings={() => {
                const adapter = playbackController.getAdapter();
                if (adapter.supportsNativeSettings() && adapter.openNativeSettings) {
                  void adapter.openNativeSettings().catch(() => {
                    notify('تعذّر فتح إعدادات النطق في النظام.');
                  });
                } else {
                  notify('إعدادات محرّك النطق متاحة مباشرةً داخل تطبيق أندرويد.');
                }
              }}
              supportsNativeTtsSettings={playbackController
                .getAdapter()
                .supportsNativeSettings()}
              onDataChanged={reloadDatabaseState}
              onNotify={notify}
            />
          </div>
          {settingsSubPage === null && (
            <BottomNav activeTab="settings" onSelectTab={handleSelectTab} />
          )}
        </div>
      ) : (
        <>
          {!isFocusedMode && <RootHeader />}

          <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {!ready ? (
              <div
                className="flex flex-1 items-center justify-center text-sm"
                style={{ color: 'var(--rawi-text-muted)' }}
              >
                جارٍ تجهيز المكتبة المحلية...
              </div>
            ) : activeTab === 'library' ? (
              <LibraryScreen
                books={books}
                progressMap={progressMap}
                onOpenReader={(b) => void handleOpenReader(b)}
                onOpenListening={(b) => void handleOpenListening(b)}
                onLibraryChanged={reloadDatabaseState}
                onNotify={notify}
                addSheetOpen={addSheetOpen}
                onSetAddSheetOpen={setAddSheetOpen}
              />
            ) : activeTab === 'reader' ? (
              <ReaderScreen
                book={currentBook}
                chapters={currentChapters}
                chapterIndex={readerChapterIdx}
                settings={settings}
                snapshot={snapshot}
                onSelectChapter={(idx) => setReaderChapterIdx(idx)}
                onUpdateSettings={handleUpdateSettings}
                onListenFromChunk={(chIdx, chunkIdx) =>
                  void handleListenFromChunk(chIdx, chunkIdx)
                }
                savedProgress={currentBook ? progressMap.get(currentBook.id) || null : null}
                onResumeSaved={(prog) => {
                  if (!currentBook) return;
                  void handleOpenListening(currentBook, {
                    chapterIndex: prog.chapterIndex,
                    chunkIndex: prog.chunkIndex,
                    autoPlay: false,
                  }).then(() => playbackController.resumeFromSaved(prog));
                }}
                onTogglePlay={() => playbackController.togglePlay()}
                onAddBookmark={handleAddBookmark}
                onBackToLibrary={() => setActiveTab('library')}
                onNotify={notify}
                tocOpen={tocOpen}
                onSetTocOpen={setTocOpen}
                aaOpen={aaOpen}
                onSetAaOpen={setAaOpen}
              />
            ) : activeTab === 'listening' ? (
              <ListeningScreen
                book={activePlaybackBook || currentBook}
                chapters={
                  activePlaybackBook
                    ? chaptersByBookId.get(activePlaybackBook.id) || []
                    : currentChapters
                }
                settings={settings}
                snapshot={snapshot}
                voices={voices}
                voicesLoaded={voicesLoaded}
                onTogglePlay={() => playbackController.togglePlay()}
                onPrev={() => playbackController.prevChunk()}
                onNext={() => playbackController.nextChunk()}
                onPrevChapter={() => playbackController.prevChapter()}
                onNextChapter={() => playbackController.nextChapter()}
                onJumpChunk={(chIdx, chunkIdx) =>
                  playbackController.jumpToChunk(chIdx, chunkIdx, true)
                }
                onSeekAudio={(sec) => playbackController.seekAudio(sec)}
                onSkipAudio={(delta) => playbackController.skipAudioBy(delta)}
                onSetRate={(rate) => playbackController.setRate(rate)}
                onSetSleepTimer={(mode: SleepTimerMode) =>
                  playbackController.setSleepTimer(mode)
                }
                onPreviewVoice={(sample) =>
                  playbackController.previewVoice(
                    sample,
                    settings.ttsVoiceName,
                    settings.ttsRate,
                    settings.ttsPitch,
                  )
                }
                onUpdateSettings={handleUpdateSettings}
                savedProgress={
                  (activePlaybackBook || currentBook)
                    ? progressMap.get((activePlaybackBook || currentBook)!.id) || null
                    : null
                }
                onResumeSaved={(prog) => playbackController.resumeFromSaved(prog)}
                onBack={() =>
                  setActiveTab(
                    prevTabBeforeListening === 'listening'
                      ? 'library'
                      : prevTabBeforeListening,
                  )
                }
              />
            ) : (
              <BookmarksScreen
                bookmarks={bookmarks}
                books={books}
                chaptersByBookId={chaptersByBookId}
                onJumpToReader={(bm) => {
                  const target = books.find((b) => b.id === bm.bookId);
                  if (target) void handleOpenReader(target, bm.chapterIndex);
                }}
                onJumpToListening={(bm) => {
                  const target = books.find((b) => b.id === bm.bookId);
                  if (target) {
                    void handleOpenListening(target, {
                      chapterIndex: bm.chapterIndex,
                      chunkIndex: bm.chunkIndex,
                      autoPlay: false,
                    });
                  }
                }}
                onOpenReaderDefault={() => {
                  if (currentBook) void handleOpenReader(currentBook);
                  else setActiveTab('library');
                }}
                onUpdateNote={handleUpdateBookmarkNote}
                onDeleteBookmark={handleDeleteBookmark}
                onNotify={notify}
              />
            )}
          </main>

          {showMiniPlayer && activePlaybackBook && (
            <MiniPlayerBar
              book={activePlaybackBook}
              chapter={activePlaybackChapter}
              snapshot={snapshot}
              onTogglePlay={() => playbackController.togglePlay()}
              onDismiss={() => {
                playbackController.dismissSession();
                setMiniPlayerDismissed(true);
              }}
              onOpenListening={() => {
                setPrevTabBeforeListening(activeTab);
                setActiveTab('listening');
              }}
            />
          )}

          {!isFocusedMode && (
            <BottomNav activeTab={activeTab} onSelectTab={handleSelectTab} />
          )}
        </>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4"
        >
          <div
            className="rawi-sheet-in rounded-full px-4 py-2 text-xs font-semibold shadow-md"
            style={{
              backgroundColor: 'var(--rawi-text)',
              color: 'var(--rawi-bg)',
            }}
          >
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}
