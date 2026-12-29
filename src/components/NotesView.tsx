import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookMarked,
  Check,
  Edit3,
  FileText,
  ListChecks,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  countWords,
  NOTEBOOK_ACCENTS,
  SCHEMA_LIMITS,
  type Notebook,
  type NotebookAccent,
  type NotePage,
  type SyllabusItem,
  type SyllabusItemDraft,
} from '../lib/schema';
import { SubjectSyllabusPanel } from './SubjectSyllabusPanel';
import { NoteExplainPanel } from './NoteExplainPanel';

interface Props {
  notebooks: Notebook[];
  notes: NotePage[];
  syllabusItems: SyllabusItem[];
  onCreateNotebook: (data: {
    title: string;
    subject: string;
    description: string;
    accentColor: NotebookAccent;
  }) => Promise<string>;
  onUpdateNotebook: (
    id: string,
    data: { title: string; subject: string; description: string; accentColor: NotebookAccent }
  ) => Promise<void>;
  onDeleteNotebook: (notebookId: string, noteIds: string[], syllabusItemIds: string[]) => Promise<void>;
  onCreateNote: (notebookId: string, initial?: { title?: string; content?: string; tags?: string[] }) => Promise<string>;
  onUpdateNote: (
    noteId: string,
    updates: Partial<Pick<NotePage, 'notebookId' | 'title' | 'content' | 'tags' | 'isPinned'>>
  ) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
  onToggleSyllabusItem: (item: SyllabusItem) => Promise<void>;
  onAddSyllabusItem: (notebookId: string, draft: SyllabusItemDraft, sortOrder: number) => Promise<void>;
  onDeleteSyllabusItem: (itemId: string) => Promise<void>;
  onSaveSyllabusBreakdown: (
    notebookId: string,
    items: SyllabusItemDraft[],
    replaceIds: string[],
    startOrder: number
  ) => Promise<number>;
}

const ACCENT_SWATCH: Record<NotebookAccent, string> = {
  navy: 'bg-[#1E3A5F]',
  slate: 'bg-slate-600',
  sage: 'bg-emerald-700',
  amber: 'bg-amber-700',
  plum: 'bg-indigo-800',
  teal: 'bg-teal-700',
};

const ACCENT_LABEL: Record<NotebookAccent, string> = {
  navy: 'Navy',
  slate: 'Slate',
  sage: 'Sage',
  amber: 'Amber',
  plum: 'Indigo',
  teal: 'Teal',
};

export const NotesView: React.FC<Props> = ({
  notebooks,
  notes,
  syllabusItems,
  onCreateNotebook,
  onUpdateNotebook,
  onDeleteNotebook,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onToggleSyllabusItem,
  onAddSyllabusItem,
  onDeleteSyllabusItem,
  onSaveSyllabusBreakdown,
}) => {
  const [selectedNotebookId, setSelectedNotebookId] = useState<string>('all');
  const [subjectView, setSubjectView] = useState<'pages' | 'syllabus'>('pages');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileStep, setMobileStep] = useState<'list' | 'editor'>('list');

  // AI Explain panel state
  const [explainOpen, setExplainOpen] = useState(false);
  const [explainTopic, setExplainTopic] = useState<SyllabusItem | null>(null);

  // Notebook modal state
  const [nbModalOpen, setNbModalOpen] = useState(false);
  const [editingNb, setEditingNb] = useState<Notebook | null>(null);
  const [nbTitle, setNbTitle] = useState('');
  const [nbSubject, setNbSubject] = useState('');
  const [nbDesc, setNbDesc] = useState('');
  const [nbAccent, setNbAccent] = useState<NotebookAccent>('navy');
  const [nbSaving, setNbSaving] = useState(false);
  const [nbError, setNbError] = useState('');

  // Active note draft state
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftTagsText, setDraftTagsText] = useState('');
  const [draftNotebookId, setDraftNotebookId] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
  const [confirmDeleteNote, setConfirmDeleteNote] = useState(false);

  const loadedNoteRef = useRef<string | null>(null);
  const lastSavedRef = useRef<string>('');

  const notebookMap = useMemo(
    () => new Map(notebooks.map((nb) => [nb.id, nb])),
    [notebooks]
  );

  const noteCountByNotebook = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      map.set(n.notebookId, (map.get(n.notebookId) || 0) + 1);
    }
    return map;
  }, [notes]);

  const syllabusStatsByNotebook = useMemo(() => {
    const map = new Map<string, { total: number; completed: number }>();
    for (const item of syllabusItems) {
      const prev = map.get(item.notebookId) || { total: 0, completed: 0 };
      map.set(item.notebookId, {
        total: prev.total + 1,
        completed: prev.completed + (item.completed ? 1 : 0),
      });
    }
    return map;
  }, [syllabusItems]);

  const activeNotebookSyllabus = useMemo(
    () =>
      selectedNotebookId === 'all'
        ? []
        : syllabusItems.filter((item) => item.notebookId === selectedNotebookId),
    [syllabusItems, selectedNotebookId]
  );

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes.filter((note) => {
      if (selectedNotebookId !== 'all' && note.notebookId !== selectedNotebookId) return false;
      if (!q) return true;
      return (
        note.title.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q) ||
        note.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [notes, selectedNotebookId, searchQuery]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) || null,
    [notes, selectedNoteId]
  );

  // Sync loaded draft when active note changes
  useEffect(() => {
    if (!activeNote) {
      loadedNoteRef.current = null;
      setDraftTitle('');
      setDraftContent('');
      setDraftTagsText('');
      setDraftNotebookId('');
      setSaveState('idle');
      setConfirmDeleteNote(false);
      return;
    }

    if (loadedNoteRef.current !== activeNote.id) {
      loadedNoteRef.current = activeNote.id;
      const tagsJoined = activeNote.tags.join(', ');
      setDraftTitle(activeNote.title);
      setDraftContent(activeNote.content);
      setDraftTagsText(tagsJoined);
      setDraftNotebookId(activeNote.notebookId);
      lastSavedRef.current = `${activeNote.notebookId}||${activeNote.title}||${activeNote.content}||${tagsJoined}`;
      setSaveState('saved');
      setConfirmDeleteNote(false);
    }
  }, [activeNote]);

  const parseTags = (raw: string): string[] =>
    raw
      .split(',')
      .map((s) => s.trim().slice(0, SCHEMA_LIMITS.noteTagMaxLen))
      .filter(Boolean)
      .slice(0, SCHEMA_LIMITS.noteTagsMax);

  const currentSnapshot = `${draftNotebookId}||${draftTitle}||${draftContent}||${draftTagsText}`;
  const isDirty = Boolean(activeNote) && currentSnapshot !== lastSavedRef.current;

  const persistActiveNote = async () => {
    if (!activeNote) return;
    setSaveState('saving');
    try {
      await onUpdateNote(activeNote.id, {
        notebookId: draftNotebookId || activeNote.notebookId,
        title: draftTitle,
        content: draftContent,
        tags: parseTags(draftTagsText),
      });
      lastSavedRef.current = `${draftNotebookId || activeNote.notebookId}||${draftTitle}||${draftContent}||${draftTagsText}`;
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  };

  // Debounced auto-save (>= 1.8s)
  useEffect(() => {
    if (!activeNote || !isDirty) return;
    setSaveState('dirty');
    const timer = window.setTimeout(() => {
      void persistActiveNote();
    }, 1800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftTitle, draftContent, draftTagsText, draftNotebookId, isDirty, activeNote?.id]);

  const openNewNotebookModal = () => {
    setEditingNb(null);
    setNbTitle('');
    setNbSubject('');
    setNbDesc('');
    setNbAccent('navy');
    setNbError('');
    setNbModalOpen(true);
  };

  const openEditNotebookModal = (nb: Notebook) => {
    setEditingNb(nb);
    setNbTitle(nb.title);
    setNbSubject(nb.subject);
    setNbDesc(nb.description);
    setNbAccent(nb.accentColor);
    setNbError('');
    setNbModalOpen(true);
  };

  const handleSaveNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nbTitle.trim()) {
      setNbError('Enter a notebook name.');
      return;
    }
    setNbSaving(true);
    setNbError('');
    try {
      if (editingNb) {
        await onUpdateNotebook(editingNb.id, {
          title: nbTitle.trim(),
          subject: nbSubject.trim(),
          description: nbDesc.trim(),
          accentColor: nbAccent,
        });
      } else {
        const newId = await onCreateNotebook({
          title: nbTitle.trim(),
          subject: nbSubject.trim(),
          description: nbDesc.trim(),
          accentColor: nbAccent,
        });
        setSelectedNotebookId(newId);
      }
      setNbModalOpen(false);
    } catch (err) {
      setNbError(err instanceof Error ? err.message : 'Unable to save notebook.');
    } finally {
      setNbSaving(false);
    }
  };

  const handleDeleteNotebook = async (nb: Notebook) => {
    const childIds = notes.filter((n) => n.notebookId === nb.id).map((n) => n.id);
    const childSyllabusIds = syllabusItems
      .filter((s) => s.notebookId === nb.id)
      .map((s) => s.id);
    await onDeleteNotebook(nb.id, childIds, childSyllabusIds);
    if (selectedNotebookId === nb.id) setSelectedNotebookId('all');
    if (activeNote && activeNote.notebookId === nb.id) setSelectedNoteId(null);
    setNbModalOpen(false);
  };

  const handleCreateNote = async () => {
    let targetNbId = selectedNotebookId === 'all' ? notebooks[0]?.id || '' : selectedNotebookId;
    if (!targetNbId) {
      openNewNotebookModal();
      return;
    }
    const newId = await onCreateNote(targetNbId);
    setSelectedNoteId(newId);
    setMobileStep('editor');
  };

  const handleDeleteNote = async () => {
    if (!activeNote) return;
    await onDeleteNote(activeNote.id);
    setSelectedNoteId(null);
    setConfirmDeleteNote(false);
    setMobileStep('list');
  };

  const selectedNotebook =
    selectedNotebookId !== 'all' ? notebookMap.get(selectedNotebookId) || null : null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Column 1: Subject Notebooks Shelf */}
        <aside
          className={`lg:col-span-3 space-y-4 ${
            mobileStep === 'editor' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Notebooks</h2>
            <button
              type="button"
              onClick={openNewNotebookModal}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Subject</span>
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                setSelectedNotebookId('all');
                setSubjectView('pages');
              }}
              className={`flex w-full items-center justify-between px-4 py-3 text-left text-sm transition-colors cursor-pointer ${
                selectedNotebookId === 'all'
                  ? 'bg-slate-100 font-semibold text-slate-900'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <FileText className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="truncate">All Pages</span>
              </span>
              <span className="text-xs text-slate-500 tabular-nums">{notes.length}</span>
            </button>

            {notebooks.map((nb) => {
              const active = selectedNotebookId === nb.id;
              const count = noteCountByNotebook.get(nb.id) || 0;
              const syl = syllabusStatsByNotebook.get(nb.id);
              const sylPct = syl && syl.total > 0 ? Math.round((syl.completed / syl.total) * 100) : 0;
              return (
                <div
                  key={nb.id}
                  className={`px-4 py-3 transition-colors ${
                    active ? 'bg-slate-100' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedNotebookId(nb.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                    >
                      <span
                        className={`h-2.5 w-2.5 rounded-sm shrink-0 ${ACCENT_SWATCH[nb.accentColor] || 'bg-slate-600'}`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate text-sm ${
                            active ? 'font-semibold text-slate-900' : 'font-medium text-slate-800'
                          }`}
                        >
                          {nb.title}
                        </p>
                        {nb.subject && (
                          <p className="truncate text-[11px] text-slate-500">{nb.subject}</p>
                        )}
                      </div>
                    </button>
                    <span className="text-xs text-slate-500 tabular-nums">{count}</span>
                    <button
                      type="button"
                      aria-label={`Edit ${nb.title}`}
                      onClick={() => openEditNotebookModal(nb)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer shrink-0"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {syl && syl.total > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedNotebookId(nb.id);
                        setSubjectView('syllabus');
                      }}
                      className="mt-2 flex w-full items-center gap-2 pl-5 text-left cursor-pointer"
                    >
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200/80">
                        <div
                          className="h-full rounded-full bg-[#1E3A5F]"
                          style={{ width: `${sylPct}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-medium text-slate-500 tabular-nums whitespace-nowrap">
                        {syl.completed}/{syl.total} syllabus
                      </span>
                    </button>
                  )}
                </div>
              );
            })}

            {notebooks.length === 0 && (
              <div className="px-4 py-6 text-center">
                <p className="text-xs leading-relaxed text-slate-500">
                  Create a subject notebook (e.g., Data Structures, Design, Finance) to keep notes organized.
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* Column 2 & 3: Subject Pages or Syllabus Checklist */}
        <div className="lg:col-span-9 space-y-4">
          {selectedNotebook && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-slate-900">
                  {selectedNotebook.title}
                </h2>
                {selectedNotebook.subject && (
                  <p className="truncate text-xs text-slate-500">{selectedNotebook.subject}</p>
                )}
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setSubjectView('pages')}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    subjectView === 'pages'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Pages ({filteredNotes.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubjectView('syllabus')}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    subjectView === 'syllabus'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  <span>
                    Syllabus
                    {activeNotebookSyllabus.length > 0
                      ? ` (${activeNotebookSyllabus.filter((i) => i.completed).length}/${activeNotebookSyllabus.length})`
                      : ''}
                  </span>
                </button>
              </div>
            </div>
          )}

          {selectedNotebook && subjectView === 'syllabus' ? (
            <SubjectSyllabusPanel
              notebook={selectedNotebook}
              items={activeNotebookSyllabus}
              onToggleItem={onToggleSyllabusItem}
              onAddItem={(draft, sortOrder) =>
                onAddSyllabusItem(selectedNotebook.id, draft, sortOrder)
              }
              onDeleteItem={onDeleteSyllabusItem}
              onSaveBreakdown={(items, replaceIds, startOrder) =>
                onSaveSyllabusBreakdown(selectedNotebook.id, items, replaceIds, startOrder)
              }
              onExplainTopic={(topic) => {
                setExplainTopic(topic);
                setExplainOpen(true);
              }}
            />
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-9">
                <section
                  className={`lg:col-span-3 space-y-4 ${
                    mobileStep === 'editor' ? 'hidden lg:block' : 'block'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="truncate text-sm font-semibold text-slate-900">Pages</h3>
                    <button
                      type="button"
                      onClick={() => void handleCreateNote()}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#1E3A5F] px-3 py-1 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>New Page</span>
                    </button>
                  </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes or tags..."
              className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {filteredNotes.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <BookMarked className="mx-auto h-6 w-6 text-slate-300" />
                <p className="mt-2.5 text-sm font-medium text-slate-700">
                  {notebooks.length === 0 ? 'Start with a subject notebook' : 'No pages yet'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {notebooks.length === 0
                    ? 'Click Subject to create your first notebook.'
                    : 'Click New Page to jot down lectures, summaries, or ideas.'}
                </p>
              </div>
            ) : (
              filteredNotes.map((note) => {
                const nb = notebookMap.get(note.notebookId);
                const active = note.id === selectedNoteId;
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => {
                      setSelectedNoteId(note.id);
                      setMobileStep('editor');
                    }}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      active ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-900">
                        {note.title || 'Untitled page'}
                      </span>
                      {note.isPinned && <Pin className="h-3.5 w-3.5 shrink-0 text-[#1E3A5F]" />}
                    </div>
                    {note.content && (
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">
                        {note.content}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                      {nb && <span>{nb.title}</span>}
                      {note.tags.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{note.tags.join(', ')}</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Column 3: Note Editor */}
        <section
          className={`lg:col-span-6 ${
            mobileStep === 'list' ? 'hidden lg:block' : 'block'
          }`}
        >
          {!activeNote ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
              <FileText className="h-8 w-8 text-slate-300" />
              <h3 className="mt-3 text-base font-semibold text-slate-900">
                Select or create a notebook page
              </h3>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                Organize lecture summaries, formulas, research snippets, and reference notes separately by subject.
              </p>
              <button
                type="button"
                onClick={() => void handleCreateNote()}
                className="mt-5 inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-2 text-sm font-medium text-white hover:bg-[#162D4A] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>{notebooks.length === 0 ? 'Create First Subject' : 'Create New Page'}</span>
              </button>
            </div>
          ) : (
            <div className="flex min-h-[520px] flex-col rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-6">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    aria-label="Back to pages"
                    onClick={() => setMobileStep('list')}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <select
                    aria-label="Move page to notebook"
                    value={draftNotebookId}
                    onChange={(e) => setDraftNotebookId(e.target.value)}
                    className="min-h-[36px] rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-[#1E3A5F] focus:outline-none"
                  >
                    {notebooks.map((nb) => (
                      <option key={nb.id} value={nb.id}>
                        {nb.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setExplainTopic(null);
                      setExplainOpen(true);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-[#1E3A5F] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Explain</span>
                  </button>

                  <button
                    type="button"
                    aria-label={activeNote.isPinned ? 'Unpin page' : 'Pin page'}
                    onClick={() => void onUpdateNote(activeNote.id, { isPinned: !activeNote.isPinned })}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                      activeNote.isPinned
                        ? 'bg-slate-100 text-[#1E3A5F]'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{activeNote.isPinned ? 'Pinned' : 'Pin'}</span>
                  </button>

                  {!confirmDeleteNote ? (
                    <button
                      type="button"
                      aria-label="Delete page"
                      onClick={() => setConfirmDeleteNote(true)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteNote(false)}
                        className="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteNote()}
                        className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-1 flex-col px-5 py-5 sm:px-7 sm:py-6 space-y-4">
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.noteTitleMax}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Page title..."
                  className="w-full text-xl sm:text-2xl font-semibold text-slate-900 placeholder:text-slate-300 bg-transparent focus:outline-none"
                />

                <input
                  type="text"
                  value={draftTagsText}
                  onChange={(e) => setDraftTagsText(e.target.value)}
                  placeholder="Tags separated by commas (e.g., exam, week 2, formulas)"
                  className="w-full border-b border-slate-100 pb-2.5 text-xs text-slate-600 placeholder:text-slate-400 bg-transparent focus:border-[#1E3A5F] focus:outline-none"
                />

                <textarea
                  rows={14}
                  maxLength={SCHEMA_LIMITS.noteContentMax}
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder="Write structured study notes, key takeaways, code snippets, or lecture highlights..."
                  className="flex-1 w-full text-[15px] leading-[1.75] text-slate-800 placeholder:text-slate-300 bg-transparent focus:outline-none resize-none min-h-[280px]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-3 sm:px-7">
                <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <span>{countWords(draftContent)} words</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {saveState === 'saving'
                      ? 'Saving...'
                      : saveState === 'dirty'
                        ? 'Unsaved changes'
                        : saveState === 'saved'
                          ? 'Saved'
                          : saveState === 'error'
                            ? 'Save failed'
                            : 'Ready'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={saveState === 'saving'}
                  onClick={() => void persistActiveNote()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{saveState === 'saving' ? 'Saving...' : 'Save Page'}</span>
                </button>
              </div>
            </div>
          )}
        </section>
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Notebook Modal */}
      {nbModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingNb ? 'Edit Notebook' : 'New Subject Notebook'}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setNbModalOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNotebook} className="space-y-4 px-6 py-5">
              <div>
                <label htmlFor="nb-title" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Notebook title
                </label>
                <input
                  id="nb-title"
                  type="text"
                  autoFocus
                  maxLength={SCHEMA_LIMITS.notebookTitleMax}
                  value={nbTitle}
                  onChange={(e) => setNbTitle(e.target.value)}
                  placeholder="e.g., Operating Systems"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="nb-subject" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Subject label (optional)
                </label>
                <input
                  id="nb-subject"
                  type="text"
                  maxLength={SCHEMA_LIMITS.notebookSubjectMax}
                  value={nbSubject}
                  onChange={(e) => setNbSubject(e.target.value)}
                  placeholder="e.g., Computer Science · Semester 4"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="nb-desc" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Short description (optional)
                </label>
                <input
                  id="nb-desc"
                  type="text"
                  maxLength={SCHEMA_LIMITS.notebookDescriptionMax}
                  value={nbDesc}
                  onChange={(e) => setNbDesc(e.target.value)}
                  placeholder="Lecture summaries, labs, and exam revision"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-600 mb-2">Spine color</span>
                <div className="flex flex-wrap gap-2">
                  {NOTEBOOK_ACCENTS.map((accent) => (
                    <button
                      key={accent}
                      type="button"
                      onClick={() => setNbAccent(accent)}
                      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                        nbAccent === accent
                          ? 'border-[#1E3A5F] bg-slate-100 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className={`h-2.5 w-2.5 rounded-sm ${ACCENT_SWATCH[accent]}`} />
                      <span>{ACCENT_LABEL[accent]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {nbError && <p className="text-sm text-red-700">{nbError}</p>}

              <div className="flex items-center justify-between gap-2 pt-2">
                <div>
                  {editingNb && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteNotebook(editingNb)}
                      className="min-h-[40px] rounded-lg px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      Delete Notebook
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setNbModalOpen(false)}
                    className="min-h-[40px] rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={nbSaving}
                    className="min-h-[40px] rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer"
                  >
                    {nbSaving ? 'Saving...' : editingNb ? 'Save' : 'Create'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AI Study Explanation Slide-over */}
      <NoteExplainPanel
        isOpen={explainOpen}
        subject={
          explainTopic
            ? selectedNotebook?.title || ''
            : notebookMap.get(draftNotebookId || activeNote?.notebookId || '')?.title ||
              selectedNotebook?.title ||
              ''
        }
        noteTitle={explainTopic ? '' : draftTitle}
        noteContent={
          explainTopic
            ? explainTopic.details || ''
            : draftContent
        }
        initialTopic={explainTopic ? explainTopic.title : ''}
        actionLabel={explainTopic ? 'Save as Note Page' : 'Insert into Note'}
        onInsert={async (formatted) => {
          if (explainTopic && selectedNotebook) {
            const newId = await onCreateNote(selectedNotebook.id, {
              title: explainTopic.title.slice(0, SCHEMA_LIMITS.noteTitleMax),
              content: formatted.slice(0, SCHEMA_LIMITS.noteContentMax),
              tags: explainTopic.unitLabel ? [explainTopic.unitLabel.slice(0, SCHEMA_LIMITS.noteTagMaxLen)] : [],
            });
            setSelectedNoteId(newId);
            setSubjectView('pages');
            setMobileStep('editor');
            setExplainOpen(false);
            return;
          }
          if (activeNote) {
            const merged = draftContent.trim()
              ? `${draftContent.trimEnd()}\n\n${formatted}`
              : formatted;
            const clipped = merged.slice(0, SCHEMA_LIMITS.noteContentMax);
            setDraftContent(clipped);
            await onUpdateNote(activeNote.id, {
              notebookId: draftNotebookId || activeNote.notebookId,
              title: draftTitle,
              content: clipped,
              tags: parseTags(draftTagsText),
            });
            lastSavedRef.current = `${draftNotebookId || activeNote.notebookId}||${draftTitle}||${clipped}||${draftTagsText}`;
            setSaveState('saved');
            setExplainOpen(false);
          }
        }}
        onClose={() => {
          setExplainOpen(false);
          setExplainTopic(null);
        }}
      />
    </div>
  );
};
