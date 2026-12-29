import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, format, subDays } from 'date-fns';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MessageCircle,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import {
  countWords,
  DIARY_MOODS,
  SCHEMA_LIMITS,
  type DiaryEntry,
  type DiaryMessage,
  type DiaryMood,
} from '../lib/schema';
import {
  addDiaryMessage,
  clearDiaryMessages,
  subscribeDiaryMessages,
} from '../lib/dataService';

interface Props {
  uid: string;
  entries: DiaryEntry[];
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  onSave: (
    entryDate: string,
    title: string,
    content: string,
    mood: DiaryMood,
    existsAlready: boolean
  ) => Promise<void>;
  onDelete: (entryDate: string) => Promise<void>;
}

const DIARY_HEADER_IMAGE = '/src/assets/images/diary_quiet_paper_1798447070903.jpg';

const STARTER_PROMPTS = [
  'Help me sort out my thoughts',
  'Reflect gently on what I wrote',
  'I need grounded advice on a tough choice',
  'I feel overwhelmed — walk me through it',
];

export const DiaryView: React.FC<Props> = ({
  uid,
  entries,
  selectedDate,
  onSelectDate,
  onSave,
  onDelete,
}) => {
  const existingEntry = useMemo(
    () => entries.find((e) => e.entryDate === selectedDate) || null,
    [entries, selectedDate]
  );

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [mood, setMood] = useState<DiaryMood>('Calm');
  const [searchQuery, setSearchQuery] = useState('');
  const [moodFilter, setMoodFilter] = useState<'All' | DiaryMood>('All');
  const [saveState, setSaveState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const [panelMode, setPanelMode] = useState<'write' | 'talk'>('write');
  const [messages, setMessages] = useState<DiaryMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');
  const [includeEntryContext, setIncludeEntryContext] = useState(true);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [addedInsightId, setAddedInsightId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const loadedDateRef = useRef<string>('');
  const lastSavedSnapshotRef = useRef<string>('');

  useEffect(() => {
    if (!uid || !selectedDate) {
      setMessages([]);
      return;
    }
    setConfirmClearChat(false);
    setChatError('');
    const unsub = subscribeDiaryMessages(
      uid,
      selectedDate,
      (items) => setMessages(items),
      (err) => setChatError(err.message)
    );
    return unsub;
  }, [uid, selectedDate]);

  useEffect(() => {
    if (panelMode === 'talk') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, chatLoading, panelMode]);

  // Load selected date entry into local draft
  useEffect(() => {
    const sig = `${selectedDate}|${existingEntry ? `${existingEntry.title}|${existingEntry.content}|${existingEntry.mood}` : 'NEW'}`;
    if (loadedDateRef.current !== selectedDate) {
      loadedDateRef.current = selectedDate;
      setTitle(existingEntry?.title || '');
      setContent(existingEntry?.content || '');
      setMood(existingEntry?.mood || 'Calm');
      lastSavedSnapshotRef.current = existingEntry
        ? `${existingEntry.title}||${existingEntry.content}||${existingEntry.mood}`
        : '||Calm';
      setSaveState(existingEntry ? 'saved' : 'idle');
      setSaveError('');
      setConfirmDelete(false);
    } else if (saveState !== 'dirty' && saveState !== 'saving' && existingEntry) {
      // Sync remote update when no local unsaved changes exist
      const remoteSnap = `${existingEntry.title}||${existingEntry.content}||${existingEntry.mood}`;
      if (remoteSnap !== lastSavedSnapshotRef.current && sig) {
        setTitle(existingEntry.title);
        setContent(existingEntry.content);
        setMood(existingEntry.mood);
        lastSavedSnapshotRef.current = remoteSnap;
      }
    }
  }, [selectedDate, existingEntry, saveState]);

  const currentSnapshot = `${title}||${content}||${mood}`;
  const isDirty = currentSnapshot !== lastSavedSnapshotRef.current && Boolean(title.trim() || content.trim() || existingEntry);

  const performSave = async (
    targetDate: string,
    draftTitle: string,
    draftContent: string,
    draftMood: DiaryMood,
    exists: boolean
  ) => {
    if (!draftTitle.trim() && !draftContent.trim() && !exists) return;
    setSaveState('saving');
    setSaveError('');
    try {
      await onSave(targetDate, draftTitle, draftContent, draftMood, exists);
      lastSavedSnapshotRef.current = `${draftTitle}||${draftContent}||${draftMood}`;
      setSaveState('saved');
    } catch (err) {
      setSaveState('error');
      setSaveError(err instanceof Error ? err.message : 'Unable to save entry.');
    }
  };

  // Debounced auto-save (>= 1.8s) to protect Firestore write quota
  useEffect(() => {
    if (!isDirty) return;
    setSaveState('dirty');
    const timer = window.setTimeout(() => {
      void performSave(selectedDate, title, content, mood, Boolean(existingEntry));
    }, 1800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, content, mood, selectedDate, isDirty]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (moodFilter !== 'All' && entry.mood !== moodFilter) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.content.toLowerCase().includes(q) ||
        entry.entryDate.includes(q)
      );
    });
  }, [entries, searchQuery, moodFilter]);

  const dateObj = new Date(`${selectedDate}T12:00:00`);
  const words = countWords(content);

  const handleDelete = async () => {
    if (!existingEntry) return;
    if (messages.length > 0) {
      await clearDiaryMessages(uid, selectedDate, messages.map((m) => m.id));
    }
    await onDelete(selectedDate);
    setTitle('');
    setContent('');
    setMood('Calm');
    lastSavedSnapshotRef.current = '||Calm';
    setConfirmDelete(false);
    setSaveState('idle');
  };

  const handleSendChat = async (presetText?: string) => {
    const outgoing = (presetText ?? chatInput).trim();
    if (!outgoing || chatLoading) return;
    setChatError('');
    setChatInput('');
    setChatLoading(true);
    try {
      await addDiaryMessage(uid, selectedDate, 'user', outgoing);
      const historyPayload = [
        ...messages.slice(-18).map((m) => ({ role: m.role, text: m.text })),
        { role: 'user' as const, text: outgoing },
      ];
      const res = await fetch('/api/ai/diary-companion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryDate: selectedDate,
          mood,
          entryTitle: title,
          entryContent: content,
          includeEntryContext,
          messages: historyPayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not reach reflection companion.');
      const reply = typeof data?.reply === 'string' ? data.reply.trim() : '';
      if (!reply) throw new Error('Received an empty response. Please try again.');
      await addDiaryMessage(uid, selectedDate, 'assistant', reply);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleClearChat = async () => {
    if (messages.length === 0) return;
    await clearDiaryMessages(uid, selectedDate, messages.map((m) => m.id));
    setConfirmClearChat(false);
  };

  const handleAppendInsight = async (msg: DiaryMessage) => {
    const addition = `\n\n— Reflection note:\n${msg.text.trim()}`;
    const nextContent = (content + addition).slice(0, SCHEMA_LIMITS.diaryContentMax);
    setContent(nextContent);
    await performSave(selectedDate, title, nextContent, mood, Boolean(existingEntry));
    setAddedInsightId(msg.id);
    window.setTimeout(() => setAddedInsightId((prev) => (prev === msg.id ? null : prev)), 2500);
  };

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
      {/* Left rail: Entry archive */}
      <aside className="lg:col-span-4 xl:col-span-3 space-y-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Journal Archive</h2>
          <span className="text-xs text-slate-500 tabular-nums">
            {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search reflections..."
            className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="diary-mood-filter" className="sr-only">
            Filter entries by mood
          </label>
          <select
            id="diary-mood-filter"
            value={moodFilter}
            onChange={(e) => setMoodFilter(e.target.value as 'All' | DiaryMood)}
            className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
          >
            <option value="All">All moods</option>
            {DIARY_MOODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="divide-y divide-slate-200/80 border-t border-b border-slate-200 max-h-[360px] lg:max-h-[540px] overflow-y-auto">
          {filteredEntries.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-slate-500">
                {entries.length === 0
                  ? 'Your personal diary is empty. Begin writing today on the right.'
                  : 'No entries match your filter.'}
              </p>
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const active = entry.entryDate === selectedDate;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectDate(entry.entryDate)}
                  className={`w-full px-3 py-3.5 text-left transition-colors cursor-pointer ${
                    active ? 'bg-slate-200/60' : 'hover:bg-slate-100/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="tabular-nums font-medium">
                      {format(new Date(`${entry.entryDate}T12:00:00`), 'MMM d, yyyy')}
                    </span>
                    <span>{entry.mood}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-slate-900 truncate">
                    {entry.title || 'Untitled reflection'}
                  </p>
                  {entry.content && (
                    <p className="mt-0.5 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {entry.content}
                    </p>
                  )}
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main writing canvas */}
      <section className="lg:col-span-8 xl:col-span-9">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="relative h-28 sm:h-36 w-full overflow-hidden bg-slate-200">
            {!imgFailed ? (
              <img
                src={DIARY_HEADER_IMAGE}
                alt="Soft morning light across blank cotton diary pages"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover object-center"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-r from-slate-100 via-slate-200 to-slate-100" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-900/65 via-slate-900/20 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-3 px-5 py-4 sm:px-8">
              <div>
                <p className="text-xs font-medium text-slate-200">Personal Diary · Private</p>
                <h1 className="mt-0.5 font-diary text-2xl sm:text-3xl font-semibold text-white">
                  {format(dateObj, 'EEEE, MMMM d')}
                </h1>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-white/90 p-1 backdrop-blur-sm">
                <button
                  type="button"
                  aria-label="Previous day"
                  onClick={() => onSelectDate(format(subDays(dateObj, 1), 'yyyy-MM-dd'))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-700 hover:bg-slate-200/80 cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <input
                  type="date"
                  aria-label="Jump to diary date"
                  value={selectedDate}
                  onChange={(e) => e.target.value && onSelectDate(e.target.value)}
                  className="h-8 bg-transparent px-1.5 text-xs font-medium tabular-nums text-slate-900 focus:outline-none cursor-pointer"
                />
                <button
                  type="button"
                  aria-label="Next day"
                  onClick={() => onSelectDate(format(addDays(dateObj, 1), 'yyyy-MM-dd'))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-700 hover:bg-slate-200/80 cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="px-5 py-6 sm:px-8 sm:py-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setPanelMode('write')}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    panelMode === 'write'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Journal Entry
                </button>
                <button
                  type="button"
                  onClick={() => setPanelMode('talk')}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    panelMode === 'talk'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MessageCircle className="h-3.5 w-3.5 text-[#1E3A5F]" />
                  <span>Talk It Through</span>
                  {messages.length > 0 && (
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      ({messages.length})
                    </span>
                  )}
                </button>
              </div>

              {panelMode === 'write' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {DIARY_MOODS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setMood(option)}
                      className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        mood === option
                          ? 'bg-[#1E3A5F] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
                      }`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              )}

              {panelMode === 'talk' && messages.length > 0 && (
                <div className="flex items-center gap-2">
                  {!confirmClearChat ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearChat(true)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Clear chat</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setConfirmClearChat(false)}
                        className="text-xs font-medium text-slate-600 px-2 py-1 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleClearChat()}
                        className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                      >
                        Confirm
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {panelMode === 'write' ? (
              <>
            <div>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.diaryTitleMax}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Give today a quiet headline..."
                className="w-full font-diary text-xl sm:text-2xl font-semibold text-slate-900 placeholder:text-slate-300 bg-transparent focus:outline-none"
              />
            </div>

            <div>
              <textarea
                rows={12}
                maxLength={SCHEMA_LIMITS.diaryContentMax}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write about how your day went, what mattered, what weighed on your mind, or what you want to remember..."
                className="w-full font-diary text-[17px] leading-[1.8] text-slate-800 placeholder:text-slate-300 bg-transparent focus:outline-none resize-y min-h-[280px]"
              />
            </div>

            {saveError && <p className="text-sm text-red-700">{saveError}</p>}

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
              <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
                <span>{words} {words === 1 ? 'word' : 'words'}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {saveState === 'saving'
                    ? 'Saving...'
                    : saveState === 'dirty'
                      ? 'Unsaved changes'
                      : saveState === 'saved'
                        ? 'Saved privately'
                        : saveState === 'error'
                          ? 'Save failed'
                          : 'Ready to write'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {existingEntry && !confirmDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                )}
                {confirmDelete && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete()}
                      className="min-h-[40px] rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                    >
                      Confirm Delete
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void performSave(selectedDate, title, content, mood, Boolean(existingEntry))}
                  disabled={saveState === 'saving' || (!title.trim() && !content.trim())}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Check className="h-4 w-4" />
                  <span>{saveState === 'saving' ? 'Saving...' : 'Save Entry'}</span>
                </button>
              </div>
            </div>
              </>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeEntryContext}
                      onChange={(e) => setIncludeEntryContext(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-[#1E3A5F]"
                    />
                    <span>Share today&apos;s diary entry &amp; mood ({mood}) as context</span>
                  </label>
                  <span>Not stored on AI servers</span>
                </div>

                <div className="min-h-[300px] max-h-[440px] overflow-y-auto rounded-xl border border-slate-200 bg-[#F8F9FB] p-4 space-y-4">
                  {messages.length === 0 && !chatLoading ? (
                    <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center px-4">
                      <p className="font-diary text-lg font-semibold text-slate-800">
                        A quiet place to talk things through
                      </p>
                      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
                        Whenever something is weighing on you, share it here. You&apos;ll get calm,
                        thoughtful reflection and practical guidance right alongside your diary.
                      </p>
                      <div className="mt-5 flex flex-wrap justify-center gap-2 max-w-lg">
                        {STARTER_PROMPTS.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => void handleSendChat(prompt)}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F] transition-colors cursor-pointer"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      {messages.map((msg) => {
                        const isUser = msg.role === 'user';
                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                          >
                            <div
                              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                                isUser
                                  ? 'bg-[#1E3A5F] text-white'
                                  : 'border border-slate-200 bg-white text-slate-800 font-diary text-[15px]'
                              }`}
                            >
                              {msg.text}
                            </div>
                            {!isUser && (
                              <button
                                type="button"
                                onClick={() => void handleAppendInsight(msg)}
                                className="mt-1 inline-flex items-center gap-1 px-1 text-[11px] font-medium text-slate-500 hover:text-[#1E3A5F] cursor-pointer"
                              >
                                {addedInsightId === msg.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-600" />
                                    <span className="text-emerald-700">Saved to diary entry</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3 w-3" />
                                    <span>Add insight to journal</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                      {chatLoading && (
                        <div className="flex items-start">
                          <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E3A5F]" />
                            <span>Listening and thinking...</span>
                          </div>
                        </div>
                      )}
                      <div ref={chatEndRef} />
                    </>
                  )}
                </div>

                {chatError && (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    {chatError}
                  </p>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendChat();
                  }}
                  className="flex items-end gap-2"
                >
                  <textarea
                    rows={2}
                    maxLength={SCHEMA_LIMITS.diaryMessageMax}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendChat();
                      }
                    }}
                    placeholder="Tell me what's on your mind..."
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 resize-none"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || chatLoading}
                    aria-label="Send message"
                    className="inline-flex h-[46px] items-center gap-1.5 rounded-xl bg-[#1E3A5F] px-4 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-45 cursor-pointer shrink-0"
                  >
                    <Send className="h-4 w-4" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </form>

                <p className="text-[11px] leading-relaxed text-slate-400">
                  Your companion offers thoughtful reflection and practical perspective, not licensed medical or crisis therapy. If you ever feel in immediate danger, please reach out to someone you trust or call/text a local crisis helpline (e.g., 988 in the US/Canada).
                </p>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
