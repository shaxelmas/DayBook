import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  Check,
  Link2,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  Unlink,
} from 'lucide-react';
import {
  countWords,
  SCHEMA_LIMITS,
  type Notebook,
  type NotebookAccent,
  type NotePage,
} from '../lib/schema';
import { NoteExplainPanel } from './NoteExplainPanel';

interface Props {
  courseId: string;
  courseTitle: string;
  notebooks: Notebook[];
  notes: NotePage[];
  linkedNotebookId: string | null;
  activeSessionLabel?: string;
  compact?: boolean;
  fillHeight?: boolean;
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

export const CourseNotesPanel: React.FC<Props> = ({
  courseId,
  courseTitle,
  notebooks,
  notes,
  linkedNotebookId,
  activeSessionLabel = '',
  compact = false,
  fillHeight = false,
  onLinkNotebook,
  onUnlinkNotebook,
  onCreateNotebookForCourse,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [pickingNotebookId, setPickingNotebookId] = useState('');
  const [creatingNb, setCreatingNb] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftTagsText, setDraftTagsText] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [explainOpen, setExplainOpen] = useState(false);

  const loadedNoteRef = useRef<string | null>(null);
  const lastSavedRef = useRef<string>('');

  const linkedNotebook = useMemo(
    () => (linkedNotebookId ? notebooks.find((n) => n.id === linkedNotebookId) || null : null),
    [notebooks, linkedNotebookId]
  );

  const linkedNotes = useMemo(
    () =>
      linkedNotebook
        ? notes.filter((n) => n.notebookId === linkedNotebook.id)
        : [],
    [notes, linkedNotebook]
  );

  const activeNote = useMemo(
    () => linkedNotes.find((n) => n.id === selectedNoteId) || null,
    [linkedNotes, selectedNoteId]
  );

  // Auto-select the most recent note when opening a linked notebook
  useEffect(() => {
    if (!linkedNotebook) {
      setSelectedNoteId(null);
      return;
    }
    if (!selectedNoteId || !linkedNotes.some((n) => n.id === selectedNoteId)) {
      setSelectedNoteId(linkedNotes[0]?.id || null);
    }
  }, [linkedNotebook, linkedNotes, selectedNoteId]);

  useEffect(() => {
    if (!activeNote) {
      loadedNoteRef.current = null;
      setDraftTitle('');
      setDraftContent('');
      setDraftTagsText('');
      setSaveState('idle');
      setConfirmDelete(false);
      return;
    }
    if (loadedNoteRef.current !== activeNote.id) {
      loadedNoteRef.current = activeNote.id;
      const tagsJoined = activeNote.tags.join(', ');
      setDraftTitle(activeNote.title);
      setDraftContent(activeNote.content);
      setDraftTagsText(tagsJoined);
      lastSavedRef.current = `${activeNote.title}||${activeNote.content}||${tagsJoined}`;
      setSaveState('saved');
      setConfirmDelete(false);
    }
  }, [activeNote]);

  const parseTags = (raw: string): string[] =>
    raw
      .split(',')
      .map((s) => s.trim().slice(0, SCHEMA_LIMITS.noteTagMaxLen))
      .filter(Boolean)
      .slice(0, SCHEMA_LIMITS.noteTagsMax);

  const currentSnapshot = `${draftTitle}||${draftContent}||${draftTagsText}`;
  const isDirty = Boolean(activeNote) && currentSnapshot !== lastSavedRef.current;

  const persistActiveNote = async () => {
    if (!activeNote) return;
    setSaveState('saving');
    try {
      await onUpdateNote(activeNote.id, {
        title: draftTitle,
        content: draftContent,
        tags: parseTags(draftTagsText),
      });
      lastSavedRef.current = `${draftTitle}||${draftContent}||${draftTagsText}`;
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  };

  useEffect(() => {
    if (!activeNote || !isDirty) return;
    setSaveState('dirty');
    const timer = window.setTimeout(() => {
      void persistActiveNote();
    }, 1800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftTitle, draftContent, draftTagsText, isDirty, activeNote?.id]);

  const handleQuickCreateNotebook = async () => {
    setCreatingNb(true);
    try {
      await onCreateNotebookForCourse(courseId, {
        title: courseTitle.slice(0, SCHEMA_LIMITS.notebookTitleMax) || 'Course Notes',
        subject: 'Course Notebook',
        description: `Notes linked to ${courseTitle}`.slice(0, SCHEMA_LIMITS.notebookDescriptionMax),
        accentColor: 'navy',
      });
    } finally {
      setCreatingNb(false);
    }
  };

  const handleNewPage = async () => {
    if (!linkedNotebook) return;
    const newId = await onCreateNote(linkedNotebook.id, {
      title: activeSessionLabel
        ? activeSessionLabel.slice(0, SCHEMA_LIMITS.noteTitleMax)
        : '',
      content: '',
      tags: ['course'],
    });
    setSelectedNoteId(newId);
  };

  if (!linkedNotebook) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#1E3A5F]">
            <BookMarked className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Connect Notes to This Course</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Keep lecture notes synced between this course and your separate Notes tab so everything stays in one place.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={creatingNb}
          onClick={() => void handleQuickCreateNotebook()}
          className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{creatingNb ? 'Creating notebook...' : `Create "${courseTitle.slice(0, 28)}" Notebook`}</span>
        </button>

        {notebooks.length > 0 && (
          <div className="border-t border-slate-100 pt-3 space-y-2">
            <label htmlFor={`link-nb-${courseId}`} className="block text-[11px] font-medium text-slate-600">
              Or connect an existing notebook
            </label>
            <div className="flex gap-2">
              <select
                id={`link-nb-${courseId}`}
                value={pickingNotebookId}
                onChange={(e) => setPickingNotebookId(e.target.value)}
                className="flex-1 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
              >
                <option value="">Choose a subject notebook...</option>
                {notebooks.map((nb) => (
                  <option key={nb.id} value={nb.id}>
                    {nb.title}
                    {nb.subject ? ` · ${nb.subject}` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!pickingNotebookId}
                onClick={() => {
                  if (!pickingNotebookId) return;
                  void onLinkNotebook(courseId, pickingNotebookId);
                  setPickingNotebookId('');
                }}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Link</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden ${
        fillHeight ? 'md:h-full md:min-h-0' : ''
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <BookMarked className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
          <span className="truncate text-xs font-semibold text-slate-900">
            {linkedNotebook.title}
          </span>
          <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
            ({linkedNotes.length} {linkedNotes.length === 1 ? 'page' : 'pages'})
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleNewPage()}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-[#1E3A5F] px-2.5 text-[11px] font-medium text-white hover:bg-[#162D4A] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3 w-3" />
            <span>New Page</span>
          </button>
          <button
            type="button"
            title="Disconnect notebook from this course (keeps all notes safely in Notes tab)"
            aria-label="Unlink notebook"
            onClick={() => void onUnlinkNotebook(courseId)}
            className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
          >
            <Unlink className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Note Selector Strip (compact) or Split Grid (full) */}
      <div
        className={
          compact
            ? `flex flex-col ${fillHeight ? 'md:flex-1 md:min-h-0' : ''}`
            : `grid grid-cols-1 md:grid-cols-12 ${fillHeight ? 'md:flex-1 md:min-h-0' : ''}`
        }
      >
        <div
          className={
            compact
              ? 'flex shrink-0 gap-1.5 overflow-x-auto border-b border-slate-100 bg-white px-3 py-2'
              : 'md:col-span-4 border-b md:border-b-0 md:border-r border-slate-100 max-h-[420px] overflow-y-auto divide-y divide-slate-100'
          }
        >
          {linkedNotes.length === 0 ? (
            <p className="px-3 py-3 text-xs text-slate-500">
              No note pages yet. Click New Page to start taking notes.
            </p>
          ) : (
            linkedNotes.map((note) => {
              const active = note.id === activeNote?.id;
              if (compact) {
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => setSelectedNoteId(note.id)}
                    className={`shrink-0 inline-flex min-h-[30px] max-w-[180px] items-center gap-1 rounded-md border px-2.5 text-xs cursor-pointer transition-colors ${
                      active
                        ? 'border-[#1E3A5F] bg-[#1E3A5F]/5 font-semibold text-[#1E3A5F]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {note.isPinned && <Pin className="h-3 w-3 shrink-0" />}
                    <span className="truncate">{note.title || 'Untitled page'}</span>
                  </button>
                );
              }
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => setSelectedNoteId(note.id)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                    active ? 'bg-slate-100' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-slate-900">
                      {note.title || 'Untitled page'}
                    </span>
                    {note.isPinned && <Pin className="h-3 w-3 shrink-0 text-[#1E3A5F]" />}
                  </div>
                  {note.content && (
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                      {note.content}
                    </p>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Editor */}
        <div
          className={
            compact
              ? `flex flex-col ${fillHeight ? 'md:flex-1 md:min-h-0' : ''}`
              : `md:col-span-8 flex flex-col ${fillHeight ? 'md:flex-1 md:min-h-0' : ''}`
          }
        >
          {!activeNote ? (
            <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center px-5 py-8 text-center">
              <p className="text-xs text-slate-500">
                Create a page to capture lecture takeaways while you study.
              </p>
              <button
                type="button"
                onClick={() => void handleNewPage()}
                className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create First Page</span>
              </button>
            </div>
          ) : (
            <div className={`flex flex-1 flex-col ${fillHeight ? 'md:min-h-0' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.noteTitleMax}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Session note title..."
                  className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-slate-900 placeholder:text-slate-300 focus:outline-none"
                />
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setExplainOpen(true)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-[#1E3A5F] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Explain</span>
                  </button>
                  <button
                    type="button"
                    aria-label={activeNote.isPinned ? 'Unpin page' : 'Pin page'}
                    onClick={() =>
                      void onUpdateNote(activeNote.id, { isPinned: !activeNote.isPinned })
                    }
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md cursor-pointer ${
                      activeNote.isPinned
                        ? 'bg-slate-100 text-[#1E3A5F]'
                        : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </button>
                  {!confirmDelete ? (
                    <button
                      type="button"
                      aria-label="Delete page"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="rounded px-1.5 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void onDeleteNote(activeNote.id);
                          setSelectedNoteId(null);
                          setConfirmDelete(false);
                        }}
                        className="rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-medium text-white hover:bg-red-700 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="px-4 pt-2 pb-1">
                <input
                  type="text"
                  value={draftTagsText}
                  onChange={(e) => setDraftTagsText(e.target.value)}
                  placeholder="Tags (comma separated)"
                  className="w-full border-b border-slate-100 pb-1.5 text-[11px] text-slate-600 placeholder:text-slate-400 bg-transparent focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <textarea
                rows={compact ? 11 : 12}
                maxLength={SCHEMA_LIMITS.noteContentMax}
                value={draftContent}
                onChange={(e) => setDraftContent(e.target.value)}
                placeholder="Write lecture notes, key timestamps (e.g. 12:40), formulas, or summaries while you watch..."
                className={`w-full flex-1 bg-transparent px-4 py-2 text-sm leading-relaxed text-slate-800 placeholder:text-slate-300 focus:outline-none ${
                  fillHeight
                    ? 'min-h-[250px] md:min-h-0 md:resize-none'
                    : compact
                      ? 'min-h-[250px] resize-y'
                      : 'min-h-[280px] resize-y'
                }`}
              />

              <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2">
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {countWords(draftContent)} words ·{' '}
                  {saveState === 'saving'
                    ? 'Saving...'
                    : saveState === 'dirty'
                      ? 'Unsaved'
                      : saveState === 'saved'
                        ? 'Saved'
                        : saveState === 'error'
                          ? 'Save failed'
                          : 'Synced with Notes'}
                </span>
                <button
                  type="button"
                  disabled={saveState === 'saving'}
                  onClick={() => void persistActiveNote()}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-[#1E3A5F] px-3 text-[11px] font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <Check className="h-3 w-3" />
                  <span>{saveState === 'saving' ? 'Saving...' : 'Save'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <NoteExplainPanel
        isOpen={explainOpen}
        subject={linkedNotebook.title}
        noteTitle={draftTitle || courseTitle}
        noteContent={draftContent}
        initialTopic={activeSessionLabel}
        actionLabel="Insert into Note"
        onInsert={async (formatted) => {
          if (!activeNote) return;
          const merged = draftContent.trim()
            ? `${draftContent.trimEnd()}\n\n${formatted}`
            : formatted;
          const clipped = merged.slice(0, SCHEMA_LIMITS.noteContentMax);
          setDraftContent(clipped);
          await onUpdateNote(activeNote.id, {
            title: draftTitle,
            content: clipped,
            tags: parseTags(draftTagsText),
          });
          lastSavedRef.current = `${draftTitle}||${clipped}||${draftTagsText}`;
          setSaveState('saved');
          setExplainOpen(false);
        }}
        onClose={() => setExplainOpen(false)}
      />
    </div>
  );
};
