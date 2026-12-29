import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  ChevronDown,
  ChevronUp,
  Columns2,
  ExternalLink,
  GripVertical,
  Maximize2,
  Minimize2,
  PlayCircle,
  Youtube,
} from 'lucide-react';
import { parseYouTubeEmbedUrl } from '../lib/mediaLinks';
import type {
  CourseItem,
  CourseMaterial,
  CourseMaterialDraft,
  Notebook,
  NotebookAccent,
  NotePage,
} from '../lib/schema';
import { CourseNotesPanel } from './CourseNotesPanel';

interface Props {
  course: CourseItem;
  materials: CourseMaterial[];
  notebooks: Notebook[];
  notes: NotePage[];
  linkedNotebookId: string | null;
  selectedVideoUrl: string;
  onSelectVideoUrl: (url: string) => void;
  onQuickAddVideo: (draft: CourseMaterialDraft) => Promise<void>;
  onLinkNotebook: (courseId: string, notebookId: string) => Promise<void>;
  onUnlinkNotebook: (courseId: string) => Promise<void>;
  onCreateNotebookForCourse: (
    courseId: string,
    data: { title: string; subject: string; description: string; accentColor: NotebookAccent }
  ) => Promise<string>;
  onCreateNote: (
    notebookId: string,
    initial?: { title?: string; content?: string; tags?: string[] }
  ) => Promise<string>;
  onUpdateNote: (
    noteId: string,
    updates: Partial<Pick<NotePage, 'notebookId' | 'title' | 'content' | 'tags' | 'isPinned'>>
  ) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
}

const YOUTUBE_ORIGIN_RE = /^https:\/\/(www\.)?youtube(-nocookie)?\.com$/;
const PLAYER_ID = 'daybook-course-watch-player';
const SPLIT_STORAGE_KEY = 'daybook_watch_split_pct';
const MIN_SPLIT_PCT = 38;
const MAX_SPLIT_PCT = 74;
const DEFAULT_SPLIT_PCT = 60;
const MACBOOK_SPLIT_MIN_WIDTH = 768; // Supports both fullscreen MacBook & macOS Split View tiled windows

function buildMacCompatibleYouTubeEmbedUrl(rawEmbedUrl: string): string {
  try {
    const parsed = new URL(rawEmbedUrl);
    // Standard youtube.com/embed handles IFrame postMessage API reliably on macOS Safari ITP,
    // where youtube-nocookie.com can silently suppress state-change events.
    if (parsed.hostname.includes('youtube-nocookie.com')) {
      parsed.hostname = 'www.youtube.com';
    }
    parsed.searchParams.set('enablejsapi', '1');
    parsed.searchParams.set('playsinline', '1');
    parsed.searchParams.set('rel', '0');
    parsed.searchParams.set('modestbranding', '1');
    if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
      parsed.searchParams.set('origin', window.location.origin);
    }
    return parsed.toString();
  } catch {
    return rawEmbedUrl;
  }
}

export const CourseWatchStudio: React.FC<Props> = ({
  course,
  materials,
  notebooks,
  notes,
  linkedNotebookId,
  selectedVideoUrl,
  onSelectVideoUrl,
  onQuickAddVideo,
  onLinkNotebook,
  onUnlinkNotebook,
  onCreateNotebookForCourse,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [layoutMode, setLayoutMode] = useState<'split' | 'wide'>('split');
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [mobileNotesOpen, setMobileNotesOpen] = useState(false);
  const [quickUrl, setQuickUrl] = useState('');
  const [quickError, setQuickError] = useState('');
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [splitPct, setSplitPct] = useState<number>(() => {
    if (typeof window === 'undefined') return DEFAULT_SPLIT_PCT;
    try {
      const saved = Number(window.localStorage.getItem(SPLIT_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= MIN_SPLIT_PCT && saved <= MAX_SPLIT_PCT) {
        return saved;
      }
    } catch {
      // Ignore storage access errors in private browsing
    }
    return DEFAULT_SPLIT_PCT;
  });

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const isPlayingRef = useRef(false);
  const userDismissedWhilePlayingRef = useRef(false);
  const hasReceivedPlayerEventRef = useRef(false);
  const handshakeIntervalRef = useRef<number | null>(null);

  const youtubeSources = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ id: string; title: string; url: string }> = [];

    if (course.sourceUrl && parseYouTubeEmbedUrl(course.sourceUrl)) {
      seen.add(course.sourceUrl);
      list.push({
        id: '__course_main__',
        title: `${course.title} (Main)`,
        url: course.sourceUrl,
      });
    }

    for (const mat of materials) {
      if (mat.kind === 'youtube' && parseYouTubeEmbedUrl(mat.url) && !seen.has(mat.url)) {
        seen.add(mat.url);
        list.push({
          id: mat.id,
          title: mat.title,
          url: mat.url,
        });
      }
    }
    return list;
  }, [course.sourceUrl, course.title, materials]);

  const activeSource = useMemo(() => {
    if (selectedVideoUrl && parseYouTubeEmbedUrl(selectedVideoUrl)) {
      const match = youtubeSources.find((s) => s.url === selectedVideoUrl);
      return match || { id: '__custom__', title: course.title, url: selectedVideoUrl };
    }
    return youtubeSources[0] || null;
  }, [selectedVideoUrl, youtubeSources, course.title]);

  const embedInfo = useMemo(
    () => (activeSource ? parseYouTubeEmbedUrl(activeSource.url) : null),
    [activeSource]
  );

  // Never tie this URL/key to focusExpanded so the iframe keeps playing seamlessly without reloading.
  const playerEmbedUrl = useMemo(
    () => (embedInfo ? buildMacCompatibleYouTubeEmbedUrl(embedInfo.embedUrl) : null),
    [embedInfo]
  );

  const linkedNotebook = useMemo(
    () => (linkedNotebookId ? notebooks.find((n) => n.id === linkedNotebookId) || null : null),
    [notebooks, linkedNotebookId]
  );

  const linkedNotesCount = useMemo(
    () => (linkedNotebook ? notes.filter((n) => n.notebookId === linkedNotebook.id).length : 0),
    [notes, linkedNotebook]
  );

  const clearHandshakePolling = useCallback(() => {
    if (handshakeIntervalRef.current !== null) {
      window.clearInterval(handshakeIntervalRef.current);
      handshakeIntervalRef.current = null;
    }
  }, []);

  const sendYouTubeHandshake = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const payloads = [
      { event: 'listening', id: PLAYER_ID, channel: 'widget' },
      { event: 'command', func: 'addEventListener', args: ['onStateChange'], id: PLAYER_ID },
    ];
    for (const msg of payloads) {
      try {
        win.postMessage(JSON.stringify(msg), '*');
      } catch {
        // Ignore cross-origin errors while iframe initializes
      }
    }
  }, []);

  const startHandshakePolling = useCallback(() => {
    clearHandshakePolling();
    let attempts = 0;
    sendYouTubeHandshake();
    handshakeIntervalRef.current = window.setInterval(() => {
      attempts += 1;
      if (hasReceivedPlayerEventRef.current || attempts >= 20) {
        clearHandshakePolling();
        return;
      }
      sendYouTubeHandshake();
    }, 450);
  }, [clearHandshakePolling, sendYouTubeHandshake]);

  const exitFocusMode = useCallback(() => {
    setFocusExpanded(false);
    if (isPlayingRef.current) {
      userDismissedWhilePlayingRef.current = true;
    }
  }, []);

  const enterFocusMode = useCallback(() => {
    setLayoutMode('split');
    setFocusExpanded(true);
    userDismissedWhilePlayingRef.current = false;
  }, []);

  // Reset handshake state whenever the selected video changes
  useEffect(() => {
    isPlayingRef.current = false;
    userDismissedWhilePlayingRef.current = false;
    hasReceivedPlayerEventRef.current = false;
    clearHandshakePolling();
  }, [playerEmbedUrl, clearHandshakePolling]);

  // Listen for YouTube player events reliably across Safari/Chrome/Arc/Firefox on macOS
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!YOUTUBE_ORIGIN_RE.test(event.origin)) return;

      let payload: unknown = event.data;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!payload || typeof payload !== 'object') return;

      const msg = payload as {
        event?: string;
        id?: string;
        info?: number | { playerState?: number };
      };

      // If an id is present, make sure it matches our player
      if (msg.id && msg.id !== PLAYER_ID) return;

      if (
        msg.event === 'onReady' ||
        msg.event === 'onStateChange' ||
        msg.event === 'infoDelivery' ||
        msg.event === 'initialDelivery'
      ) {
        hasReceivedPlayerEventRef.current = true;
        clearHandshakePolling();
      }

      let playerState: number | null = null;
      if (msg.event === 'onStateChange' && typeof msg.info === 'number') {
        playerState = msg.info;
      } else if (
        (msg.event === 'infoDelivery' || msg.event === 'initialDelivery') &&
        msg.info &&
        typeof msg.info === 'object' &&
        typeof msg.info.playerState === 'number'
      ) {
        playerState = msg.info.playerState;
      }

      if (playerState === null) return;

      if (playerState === 1) {
        isPlayingRef.current = true;
        if (window.innerWidth >= MACBOOK_SPLIT_MIN_WIDTH && !userDismissedWhilePlayingRef.current) {
          setLayoutMode('split');
          setFocusExpanded(true);
        }
      } else if (playerState === 2 || playerState === 0) {
        // Never auto-collapse on pause/end so typing notes is never interrupted
        isPlayingRef.current = false;
        userDismissedWhilePlayingRef.current = false;
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [clearHandshakePolling]);

  // Esc key exits Focus Split mode on MacBook
  useEffect(() => {
    if (!focusExpanded) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        exitFocusMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [focusExpanded, exitFocusMode]);

  // Lock background scroll cleanly while Focus Split covers the viewport on MacBook/tablet
  useEffect(() => {
    if (!focusExpanded || typeof document === 'undefined') return;
    const syncOverflow = () => {
      document.body.style.overflow = window.innerWidth >= MACBOOK_SPLIT_MIN_WIDTH ? 'hidden' : '';
    };
    syncOverflow();
    window.addEventListener('resize', syncOverflow);
    return () => {
      window.removeEventListener('resize', syncOverflow);
      document.body.style.overflow = '';
    };
  }, [focusExpanded]);

  // Smooth MacBook trackpad / mouse drag resizing between video and notes panes
  useEffect(() => {
    if (!isDraggingSplit) return;

    const updateSplitFromClientX = (clientX: number) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(MAX_SPLIT_PCT, Math.max(MIN_SPLIT_PCT, rawPct));
      setSplitPct(Math.round(clamped * 10) / 10);
    };

    const handlePointerMove = (e: PointerEvent) => {
      e.preventDefault();
      updateSplitFromClientX(e.clientX);
    };

    const handlePointerUp = () => {
      setIsDraggingSplit(false);
    };

    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDraggingSplit]);

  // Persist preferred split ratio on macOS/desktop
  useEffect(() => {
    try {
      window.localStorage.setItem(SPLIT_STORAGE_KEY, String(splitPct));
    } catch {
      // Ignore storage quota / private mode issues
    }
  }, [splitPct]);

  useEffect(() => clearHandshakePolling, [clearHandshakePolling]);

  const handleLoadQuickUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseYouTubeEmbedUrl(quickUrl.trim());
    if (!parsed) {
      setQuickError('Paste a valid YouTube video or playlist URL.');
      return;
    }
    setQuickError('');
    onSelectVideoUrl(quickUrl.trim());
    const alreadySaved = youtubeSources.some((s) => s.url === quickUrl.trim());
    if (!alreadySaved) {
      await onQuickAddVideo({
        title:
          parsed.kind === 'playlist'
            ? `${course.title} Playlist`
            : `${course.title} Session`,
        url: quickUrl.trim().slice(0, 500),
        kind: 'youtube',
        estimatedMinutes: 30,
      });
    }
    setQuickUrl('');
  };

  const handleDividerKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplitPct((prev) => Math.max(MIN_SPLIT_PCT, prev - 3));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplitPct((prev) => Math.min(MAX_SPLIT_PCT, prev + 3));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSplitPct(DEFAULT_SPLIT_PCT);
    }
  };

  const notesDropdownLabel = linkedNotebook
    ? `Notes · ${linkedNotebook.title}`
    : 'Notes · Connect Notebook';

  const isSplitActive = layoutMode === 'split' || focusExpanded;

  return (
    <div
      className={
        focusExpanded
          ? 'space-y-3 md:space-y-0 md:fixed md:inset-0 md:z-50 md:flex md:h-[100dvh] md:flex-col md:gap-3 md:bg-[#F8F9FB] md:p-4 md:overflow-hidden'
          : 'space-y-4'
      }
    >
      {/* Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <Youtube className="h-4 w-4 shrink-0 text-red-600" />
          {youtubeSources.length > 1 ? (
            <select
              aria-label="Choose YouTube session"
              value={activeSource?.url || ''}
              onChange={(e) => onSelectVideoUrl(e.target.value)}
              className="min-w-0 max-w-full sm:max-w-sm min-h-[34px] rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
            >
              {youtubeSources.map((src) => (
                <option key={src.id} value={src.url}>
                  {src.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="truncate text-xs font-semibold text-slate-800">
              {activeSource ? activeSource.title : 'Watch & Take Notes'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!focusExpanded && (
            <div className="hidden md:flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setLayoutMode('split')}
                className={`inline-flex min-h-[28px] items-center gap-1 rounded-md px-2.5 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  layoutMode === 'split'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Columns2 className="h-3 w-3" />
                <span>Side by side</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('wide')}
                className={`inline-flex min-h-[28px] items-center gap-1 rounded-md px-2.5 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  layoutMode === 'wide'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Maximize2 className="h-3 w-3" />
                <span>Wide video</span>
              </button>
            </div>
          )}

          {/* Quick split preset toggle when side-by-side is active on MacBook/desktop */}
          {isSplitActive && (
            <div className="hidden xl:flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
              {[
                { label: '50 / 50', pct: 50 },
                { label: '60 / 40', pct: 60 },
                { label: '70 / 30', pct: 70 },
              ].map((preset) => {
                const active = Math.abs(splitPct - preset.pct) < 2.5;
                return (
                  <button
                    key={preset.pct}
                    type="button"
                    onClick={() => setSplitPct(preset.pct)}
                    className={`min-h-[26px] rounded-md px-2 text-[11px] font-medium tabular-nums cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          )}

          {focusExpanded ? (
            <button
              type="button"
              onClick={exitFocusMode}
              className="hidden md:inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer whitespace-nowrap"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Exit Focus</span>
              <span className="text-[10px] text-white/75">(Esc)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={enterFocusMode}
              title="Expand video and notes full-screen side by side"
              className="hidden md:inline-flex min-h-[30px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-[#1E3A5F] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Split Focus</span>
            </button>
          )}

          {embedInfo && (
            <a
              href={embedInfo.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <span>YouTube</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      {/* Main Split View: Resizable Video Left + Connected Notes Right (same iframe stays mounted) */}
      <div
        ref={splitContainerRef}
        className={
          isSplitActive
            ? `flex flex-col gap-3 md:flex-row md:items-stretch md:gap-0 ${
                focusExpanded ? 'md:flex-1 md:min-h-0' : ''
              }`
            : 'flex flex-col gap-4'
        }
      >
        {/* Video Pane */}
        <div
          style={
            isSplitActive
              ? ({ '--watch-split': `${splitPct}%` } as React.CSSProperties)
              : undefined
          }
          className={
            isSplitActive
              ? `min-w-0 space-y-3 md:space-y-0 md:w-[var(--watch-split)] md:shrink-0 md:pr-2 ${
                  focusExpanded ? 'md:flex md:flex-col md:justify-center md:min-h-0' : ''
                }`
              : 'min-w-0 space-y-3'
          }
        >
          {embedInfo && playerEmbedUrl ? (
            <div
              className="mx-auto w-full"
              style={
                focusExpanded
                  ? { maxWidth: 'min(100%, calc((100dvh - 108px) * 16 / 9))' }
                  : undefined
              }
            >
              {/* Padding-top 16:9 wrapper avoids Safari WebKit flex + aspect-ratio collapse/clip bugs */}
              <div className="relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-950 pt-[56.25%] shadow-sm">
                <iframe
                  ref={iframeRef}
                  key={playerEmbedUrl}
                  id={PLAYER_ID}
                  src={playerEmbedUrl}
                  onLoad={startHandshakePolling}
                  title={activeSource?.title || 'YouTube course session'}
                  className={`absolute inset-0 h-full w-full border-0 ${
                    isDraggingSplit ? 'pointer-events-none' : ''
                  }`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              </div>
            </div>
          ) : (
            <div className="relative w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 pt-[56.25%]">
              <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                <PlayCircle className="h-9 w-9 text-slate-300" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  Paste a YouTube session link to watch here
                </h3>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Play lectures, playlists, or tutorials right inside your course while writing notes side by side.
                </p>
              </div>
            </div>
          )}

          {/* Quick paste another YouTube session link (hidden during full Focus mode) */}
          <form
            onSubmit={handleLoadQuickUrl}
            className={`flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 ${
              focusExpanded ? 'md:hidden' : isSplitActive ? 'md:mt-3' : ''
            }`}
          >
            <input
              type="url"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              placeholder="Load another YouTube video or playlist link..."
              className="flex-1 min-w-[180px] min-h-[34px] bg-transparent px-1 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!quickUrl.trim()}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#1E3A5F] px-3 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              <span>Load Video</span>
            </button>
          </form>
          {quickError && (
            <p className={`text-xs text-red-700 ${focusExpanded ? 'md:hidden' : ''}`}>
              {quickError}
            </p>
          )}
        </div>

        {/* Draggable Split Handle (MacBook trackpad / mouse friendly) */}
        {isSplitActive && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize video and notes split"
            aria-valuemin={MIN_SPLIT_PCT}
            aria-valuemax={MAX_SPLIT_PCT}
            aria-valuenow={Math.round(splitPct)}
            title="Drag to resize video and notes (double-click to reset)"
            onPointerDown={(e) => {
              e.preventDefault();
              setIsDraggingSplit(true);
            }}
            onDoubleClick={() => setSplitPct(DEFAULT_SPLIT_PCT)}
            onKeyDown={handleDividerKeyDown}
            className={`hidden md:flex w-3 shrink-0 cursor-col-resize items-center justify-center rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F]/40 ${
              isDraggingSplit ? 'bg-[#1E3A5F]/15' : 'hover:bg-slate-200/70'
            }`}
          >
            <GripVertical
              className={`h-4 w-4 ${
                isDraggingSplit ? 'text-[#1E3A5F]' : 'text-slate-300'
              }`}
            />
          </div>
        )}

        {/* Notes Pane: collapsible dropdown on phone (<768px), always side by side on MacBook/desktop (>=768px) */}
        <div
          className={
            isSplitActive
              ? `min-w-0 space-y-2 md:space-y-0 md:flex-1 md:pl-2 md:flex md:flex-col ${
                  focusExpanded ? 'md:min-h-0 md:h-full' : ''
                }`
              : 'min-w-0 space-y-2 md:space-y-0'
          }
        >
          <button
            type="button"
            aria-expanded={mobileNotesOpen}
            onClick={() => setMobileNotesOpen((prev) => !prev)}
            className="flex md:hidden w-full min-h-[46px] items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-left transition-colors hover:bg-slate-50 cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <BookMarked className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
              <span className="truncate text-xs font-semibold text-slate-900">
                {notesDropdownLabel}
              </span>
              {linkedNotebook && (
                <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">
                  ({linkedNotesCount} {linkedNotesCount === 1 ? 'page' : 'pages'})
                </span>
              )}
            </div>
            <span className="inline-flex items-center gap-1 shrink-0 text-[11px] font-medium text-[#1E3A5F]">
              <span>{mobileNotesOpen ? 'Hide' : 'Open'}</span>
              {mobileNotesOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </button>

          <div
            className={`${
              mobileNotesOpen ? 'block' : 'hidden'
            } md:flex md:flex-col md:min-h-0 ${focusExpanded ? 'md:flex-1 md:h-full' : 'md:h-full'}`}
          >
            <CourseNotesPanel
              courseId={course.id}
              courseTitle={course.title}
              notebooks={notebooks}
              notes={notes}
              linkedNotebookId={linkedNotebookId}
              activeSessionLabel={activeSource?.title || ''}
              compact={isSplitActive}
              fillHeight={focusExpanded || isSplitActive}
              onLinkNotebook={onLinkNotebook}
              onUnlinkNotebook={onUnlinkNotebook}
              onCreateNotebookForCourse={onCreateNotebookForCourse}
              onCreateNote={onCreateNote}
              onUpdateNote={onUpdateNote}
              onDeleteNote={onDeleteNote}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
