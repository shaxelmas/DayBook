import React, { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  PlayCircle,
  Plus,
  Sparkles,
  Trash2,
  Youtube,
} from 'lucide-react';
import { classifyMaterialUrl, extractUrlsFromText } from '../lib/mediaLinks';
import {
  formatMinutesAsHours,
  type AIMaterialsExtractResponse,
  type CourseItem,
  type CourseMaterial,
  type CourseMaterialDraft,
  type CourseMaterialKind,
} from '../lib/schema';

interface Props {
  course: CourseItem;
  materials: CourseMaterial[];
  todayStr: string;
  studyDaysPerWeek: number;
  dailyMinutesBudget: number;
  onAddMaterial: (draft: CourseMaterialDraft) => Promise<void>;
  onToggleMaterial: (material: CourseMaterial) => Promise<void>;
  onDeleteMaterial: (materialId: string) => Promise<void>;
  onWatchYouTube: (url: string) => void;
  onDistributeIntoCourse: (result: AIMaterialsExtractResponse) => Promise<void>;
}

const KIND_META: Record<CourseMaterialKind, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  youtube: { label: 'YouTube', icon: Youtube },
  web: { label: 'Web', icon: Globe },
  pdf: { label: 'PDF', icon: FileText },
  doc: { label: 'Docs', icon: FileText },
};

export const CourseMaterialsPanel: React.FC<Props> = ({
  course,
  materials,
  todayStr,
  studyDaysPerWeek,
  dailyMinutesBudget,
  onAddMaterial,
  onToggleMaterial,
  onDeleteMaterial,
  onWatchYouTube,
  onDistributeIntoCourse,
}) => {
  const [singleUrl, setSingleUrl] = useState('');
  const [singleTitle, setSingleTitle] = useState('');
  const [singleMins, setSingleMins] = useState('30');
  const [addingSingle, setAddingSingle] = useState(false);

  const [bulkLinks, setBulkLinks] = useState('');
  const [distributing, setDistributing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    const classified = classifyMaterialUrl(singleUrl);
    if (!classified) {
      setError('Enter a valid http:// or https:// link.');
      return;
    }
    setError('');
    setNotice('');
    setAddingSingle(true);
    try {
      await onAddMaterial({
        title: singleTitle.trim() || classified.suggestedTitle,
        url: classified.url,
        kind: classified.kind,
        estimatedMinutes: Math.max(5, Math.min(480, Number(singleMins) || 30)),
      });
      setSingleUrl('');
      setSingleTitle('');
      setSingleMins('30');
      setNotice('Material link added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add link.');
    } finally {
      setAddingSingle(false);
    }
  };

  const handleDistribute = async (urlsToDistribute: string[]) => {
    if (urlsToDistribute.length === 0) {
      setError('Paste one or more YouTube, article, documentation, or PDF URLs first.');
      return;
    }
    setError('');
    setNotice('');
    setDistributing(true);
    try {
      const res = await fetch('/api/ai/materials-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urls: urlsToDistribute.slice(0, 12),
          titleHint: course.title,
          existingSyllabus: course.rawSyllabus.slice(0, 3500),
          availableMinsPerDay: Math.max(15, Math.min(480, dailyMinutesBudget || 60)),
          studyDaysPerWeek: Math.max(1, Math.min(7, studyDaysPerWeek || 5)),
          startDate: todayStr,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not distribute links into daily targets.');
      await onDistributeIntoCourse(data as AIMaterialsExtractResponse);
      setBulkLinks('');
      setNotice((data as AIMaterialsExtractResponse).extractionNote || 'Links distributed into daily targets.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to distribute links.');
    } finally {
      setDistributing(false);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = extractUrlsFromText(bulkLinks, 12);
    await handleDistribute(extracted);
  };

  const pendingUrls = Array.from(
    new Set(
      [
        ...(course.sourceUrl ? [course.sourceUrl] : []),
        ...materials.filter((m) => m.status !== 'completed').map((m) => m.url),
      ].filter(Boolean)
    )
  ).slice(0, 12);

  const completedCount = materials.filter((m) => m.status === 'completed').length;

  return (
    <div className="space-y-4">
      {/* Multi-Link AI Distributor */}
      <form
        onSubmit={handleBulkSubmit}
        className="rounded-xl border border-[#1E3A5F]/20 bg-white p-5 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Sparkles className="h-4 w-4 text-[#1E3A5F]" />
              <span>Distribute YouTube &amp; Web Study Links</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Paste articles, documentation, PDFs, blogs, or YouTube links (one per line). AI estimates reading/watch time and splits them into daily targets.
            </p>
          </div>
          {pendingUrls.length > 0 && (
            <button
              type="button"
              disabled={distributing}
              onClick={() => void handleDistribute(pendingUrls)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#1E3A5F]" />
              <span>Re-plan Saved Links ({pendingUrls.length})</span>
            </button>
          )}
        </div>

        <textarea
          rows={3}
          value={bulkLinks}
          onChange={(e) => setBulkLinks(e.target.value)}
          placeholder={'https://developer.mozilla.org/en-US/docs/...\nhttps://www.youtube.com/watch?v=...\nhttps://example.com/study-guide.pdf'}
          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none resize-y"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500 tabular-nums">
            Targets pace: ~{formatMinutesAsHours(Math.max(15, dailyMinutesBudget))}/day · {studyDaysPerWeek}d/wk
          </span>
          <button
            type="submit"
            disabled={distributing || !bulkLinks.trim()}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-55 cursor-pointer whitespace-nowrap"
          >
            {distributing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Breaking down links...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Add &amp; Split into Daily Targets</span>
              </>
            )}
          </button>
        </div>

        {error && <p className="text-xs text-red-700">{error}</p>}
        {notice && <p className="text-xs text-emerald-700">{notice}</p>}
      </form>

      {/* Quick Add Single Link */}
      <form
        onSubmit={handleAddSingle}
        className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4"
      >
        <div className="flex-1 min-w-[200px]">
          <label htmlFor="mat-url" className="block text-[11px] font-medium text-slate-600 mb-1">
            Add single material URL
          </label>
          <input
            id="mat-url"
            type="url"
            value={singleUrl}
            onChange={(e) => setSingleUrl(e.target.value)}
            placeholder="https://..."
            className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
          />
        </div>
        <div className="w-full sm:w-44">
          <label htmlFor="mat-title" className="block text-[11px] font-medium text-slate-600 mb-1">
            Label (optional)
          </label>
          <input
            id="mat-title"
            type="text"
            value={singleTitle}
            onChange={(e) => setSingleTitle(e.target.value)}
            placeholder="Article or video title"
            className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
          />
        </div>
        <div className="w-24">
          <label htmlFor="mat-mins" className="block text-[11px] font-medium text-slate-600 mb-1">
            Minutes
          </label>
          <input
            id="mat-mins"
            type="number"
            min={5}
            max={480}
            value={singleMins}
            onChange={(e) => setSingleMins(e.target.value)}
            className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={addingSingle || !singleUrl.trim()}
          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Save Link</span>
        </button>
      </form>

      {/* Saved Links Checklist */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h4 className="text-xs font-semibold text-slate-900">
            Saved Study Resources ({materials.length})
          </h4>
          {materials.length > 0 && (
            <span className="text-[11px] text-slate-500 tabular-nums">
              {completedCount}/{materials.length} done
            </span>
          )}
        </div>

        {materials.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            No extra web or YouTube links attached yet. Paste links above to track and split them into daily study targets.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {materials.map((mat) => {
              const done = mat.status === 'completed';
              const meta = KIND_META[mat.kind] || KIND_META.web;
              const Icon = meta.icon;
              return (
                <div key={mat.id} className="flex items-start gap-3 px-5 py-3.5">
                  <button
                    type="button"
                    aria-label={done ? 'Mark incomplete' : 'Mark complete'}
                    onClick={() => void onToggleMaterial(mat)}
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-[#1E3A5F] cursor-pointer"
                  >
                    {done ? (
                      <CheckCircle2 className="h-4 w-4 text-[#1E3A5F]" />
                    ) : (
                      <Circle className="h-4 w-4" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          mat.kind === 'youtube' ? 'text-red-600' : 'text-slate-500'
                        }`}
                      />
                      <span
                        className={`text-sm font-medium ${
                          done ? 'text-slate-400 line-through' : 'text-slate-900'
                        }`}
                      >
                        {mat.title}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        · {meta.label} · {mat.estimatedMinutes}m
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">{mat.url}</p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {mat.kind === 'youtube' && (
                      <button
                        type="button"
                        onClick={() => onWatchYouTube(mat.url)}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-[#1E3A5F]/10 px-2.5 text-[11px] font-medium text-[#1E3A5F] hover:bg-[#1E3A5F]/15 cursor-pointer whitespace-nowrap"
                      >
                        <PlayCircle className="h-3 w-3" />
                        <span>Watch</span>
                      </button>
                    )}
                    <a
                      href={mat.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${mat.title}`}
                      className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <button
                      type="button"
                      aria-label={`Delete ${mat.title}`}
                      onClick={() => void onDeleteMaterial(mat.id)}
                      className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
