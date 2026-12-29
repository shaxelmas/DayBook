import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  FileText,
  ListChecks,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatMinutesAsHours,
  SCHEMA_LIMITS,
  type Notebook,
  type SyllabusItem,
  type SyllabusItemDraft,
} from '../lib/schema';

interface Props {
  notebook: Notebook;
  items: SyllabusItem[];
  onToggleItem: (item: SyllabusItem) => Promise<void>;
  onAddItem: (draft: SyllabusItemDraft, sortOrder: number) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onSaveBreakdown: (
    items: SyllabusItemDraft[],
    replaceIds: string[],
    startOrder: number
  ) => Promise<number>;
  onExplainTopic: (topic: SyllabusItem) => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export const SubjectSyllabusPanel: React.FC<Props> = ({
  notebook,
  items,
  onToggleItem,
  onAddItem,
  onDeleteItem,
  onSaveBreakdown,
  onExplainTopic,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showBuilder, setShowBuilder] = useState(items.length === 0);
  const [rawText, setRawText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Manual quick-add topic
  const [manualUnit, setManualUnit] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [manualMins, setManualMins] = useState('45');
  const [addingManual, setAddingManual] = useState(false);

  const [filter, setFilter] = useState<'all' | 'remaining' | 'completed'>('all');

  const stats = useMemo(() => {
    const total = items.length;
    const completed = items.filter((i) => i.completed).length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    const remainingMinutes = items
      .filter((i) => !i.completed)
      .reduce((s, i) => s + (i.estimatedMinutes || 0), 0);
    return { total, completed, remaining: total - completed, pct, remainingMinutes };
  }, [items]);

  const groupedUnits = useMemo(() => {
    const visible = items.filter((item) => {
      if (filter === 'remaining') return !item.completed;
      if (filter === 'completed') return item.completed;
      return true;
    });
    const groups = new Map<string, SyllabusItem[]>();
    for (const item of visible) {
      const key = item.unitLabel || 'General';
      const list = groups.get(key) || [];
      list.push(item);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [items, filter]);

  const handleGenerateChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    setGenerating(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 45000);
    try {
      let fileData = '';
      let mimeType = '';
      let fileName = '';
      if (selectedFile) {
        fileData = await readFileAsBase64(selectedFile);
        mimeType = selectedFile.type || 'text/plain';
        fileName = selectedFile.name;
      }

      const response = await fetch('/api/ai/syllabus-breakdown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          subjectTitle: notebook.title,
          subjectLabel: notebook.subject,
          rawText: rawText.trim(),
          fileName,
          mimeType,
          fileData,
        }),
      });

      const bodyText = await response.text();
      let data: { summary?: string; items?: SyllabusItemDraft[]; error?: string } | null = null;
      try {
        data = bodyText ? JSON.parse(bodyText) : null;
      } catch {
        data = null;
      }

      if (!response.ok) {
        throw new Error(data?.error || 'Could not break down the syllabus. Please try again.');
      }

      const newItems = Array.isArray(data?.items) ? data!.items! : [];
      if (newItems.length === 0) {
        throw new Error('No checklist topics were generated. Try pasting more detail.');
      }

      const replaceIds = replaceExisting ? items.map((i) => i.id) : [];
      const startOrder = replaceExisting
        ? 0
        : items.reduce((max, i) => Math.max(max, i.sortOrder), -1) + 1;

      const savedCount = await onSaveBreakdown(newItems, replaceIds, startOrder);
      setStatusMsg(`Added ${savedCount} checklist topic${savedCount === 1 ? '' : 's'}.`);
      setRawText('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setReplaceExisting(false);
      setShowBuilder(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Syllabus breakdown timed out. Please try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to break down syllabus.');
      }
    } finally {
      window.clearTimeout(timer);
      setGenerating(false);
    }
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || addingManual) return;
    setAddingManual(true);
    try {
      const nextOrder = items.reduce((max, i) => Math.max(max, i.sortOrder), -1) + 1;
      await onAddItem(
        {
          unitLabel: manualUnit.trim() || 'General',
          title: manualTitle.trim(),
          details: '',
          estimatedMinutes: Math.max(5, Math.min(480, Number(manualMins) || 45)),
        },
        nextOrder
      );
      setManualTitle('');
    } finally {
      setAddingManual(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Progress Summary Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {notebook.title} · Syllabus Checklist
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {stats.total > 0
                ? `${stats.completed} of ${stats.total} topics completed (${stats.pct}%) · ${formatMinutesAsHours(stats.remainingMinutes)} remaining`
                : 'Paste or upload your syllabus and let AI break it into a trackable checklist.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowBuilder((prev) => !prev)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#1E3A5F]" />
            <span>{showBuilder ? 'Hide Syllabus Builder' : items.length > 0 ? 'Add / Replace Syllabus' : 'Build with AI'}</span>
          </button>
        </div>

        {stats.total > 0 && (
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-[#1E3A5F] transition-all duration-300"
              style={{ width: `${stats.pct}%` }}
            />
          </div>
        )}

        {statusMsg && (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {statusMsg}
          </p>
        )}
      </div>

      {/* Syllabus Paste / Upload + AI Breakdown */}
      {showBuilder && (
        <form
          onSubmit={handleGenerateChecklist}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-slate-900">
                Paste or upload {notebook.title} syllabus
              </h4>
              <p className="mt-0.5 text-xs text-slate-500">
                Leave blank to generate a standard starter syllabus for this subject automatically.
              </p>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.csv,image/*,application/pdf,text/plain,text/csv"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload file</span>
              </button>
            </div>
          </div>

          {selectedFile && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-2 truncate text-slate-800">
                <FileText className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
                <span className="truncate">{selectedFile.name}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Remove
              </button>
            </div>
          )}

          <textarea
            rows={5}
            maxLength={16000}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste units, chapters, exam syllabus, or topic list here..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            {items.length > 0 ? (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-[#1E3A5F]"
                />
                <span>Replace existing checklist ({items.length} topics)</span>
              </label>
            ) : (
              <span />
            )}

            <button
              type="submit"
              disabled={generating}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-55 cursor-pointer whitespace-nowrap"
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Building checklist...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>
                    {rawText.trim() || selectedFile
                      ? 'Break into Checklist'
                      : 'Generate Starter Syllabus'}
                  </span>
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}
        </form>
      )}

      {/* Manual Quick Add + Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form onSubmit={handleAddManual} className="flex flex-1 flex-wrap items-center gap-2">
          <input
            type="text"
            maxLength={SCHEMA_LIMITS.syllabusUnitMax}
            value={manualUnit}
            onChange={(e) => setManualUnit(e.target.value)}
            placeholder="Unit (e.g. Unit 1)"
            className="w-32 min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
          />
          <input
            type="text"
            maxLength={SCHEMA_LIMITS.syllabusTitleMax}
            value={manualTitle}
            onChange={(e) => setManualTitle(e.target.value)}
            placeholder="Add syllabus topic manually..."
            className="flex-1 min-w-[160px] min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
          />
          <input
            type="number"
            min={5}
            max={480}
            value={manualMins}
            onChange={(e) => setManualMins(e.target.value)}
            aria-label="Estimated minutes"
            className="w-16 min-h-[38px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!manualTitle.trim() || addingManual}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>

        {stats.total > 0 && (
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto">
            {(['all', 'remaining', 'completed'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`min-h-[30px] rounded-md px-2.5 text-xs font-medium capitalize cursor-pointer whitespace-nowrap ${
                  filter === tab ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Checklist Grouped by Unit */}
      {groupedUnits.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center">
          <ListChecks className="mx-auto h-7 w-7 text-slate-300" />
          <p className="mt-2.5 text-sm font-medium text-slate-800">
            {stats.total === 0 ? 'No syllabus topics yet' : 'No topics match this filter'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats.total === 0
              ? 'Use the syllabus builder above or add topics manually to track your progress.'
              : 'Switch filters to view remaining or completed topics.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedUnits.map(([unitLabel, unitItems]) => {
            const doneCount = unitItems.filter((i) => i.completed).length;
            return (
              <section
                key={unitLabel}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden"
              >
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
                  <h4 className="text-xs font-semibold text-slate-800">{unitLabel}</h4>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {doneCount}/{unitItems.length} done
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {unitItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start gap-3 px-4 py-3 hover:bg-slate-50/70 transition-colors"
                    >
                      <button
                        type="button"
                        aria-label={item.completed ? 'Mark incomplete' : 'Mark complete'}
                        onClick={() => void onToggleItem(item)}
                        className="mt-0.5 shrink-0 text-slate-400 hover:text-[#1E3A5F] cursor-pointer"
                      >
                        {item.completed ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                        ) : (
                          <Circle className="h-5 w-5" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-sm font-medium ${
                            item.completed ? 'text-slate-400 line-through' : 'text-slate-900'
                          }`}
                        >
                          {item.title}
                        </p>
                        {item.details && (
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                            {item.details}
                          </p>
                        )}
                        <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                          {formatMinutesAsHours(item.estimatedMinutes)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onExplainTopic(item)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-[#1E3A5F] hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Explain</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${item.title}`}
                          onClick={() => void onDeleteItem(item.id)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
