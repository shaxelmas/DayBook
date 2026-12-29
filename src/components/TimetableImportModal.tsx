import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileText,
  Loader2,
  Moon,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  computeDurationMinutes,
  formatMinutesAsHours,
  SCHEMA_LIMITS,
  TIMETABLE_CATEGORIES,
  WEEKDAY_LABELS,
  type TimetableBlock,
  type TimetableBlockDraft,
  type TimetableCategory,
} from '../lib/schema';

interface Props {
  isOpen: boolean;
  existingBlocks: TimetableBlock[];
  sleepStart: string;
  sleepEnd: string;
  onImport: (drafts: TimetableBlockDraft[], replaceIds: string[]) => Promise<number>;
  onClose: () => void;
}

interface ReviewSlot extends TimetableBlockDraft {
  tempId: string;
  selected: boolean;
  replaceExistingIds: string[];
}

const DISPLAY_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

function intervalsOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  const as = timeToMinutes(aStart);
  const ae = timeToMinutes(aEnd);
  const bs = timeToMinutes(bStart);
  const be = timeToMinutes(bEnd);
  if (ae <= as || be <= bs) return false;
  return as < be && bs < ae;
}

function overlapsSleep(
  startTime: string,
  endTime: string,
  sleepStart: string,
  sleepEnd: string
): boolean {
  const ss = timeToMinutes(sleepStart);
  const se = timeToMinutes(sleepEnd);
  if (ss === se) return false;
  if (ss < se) {
    return intervalsOverlap(startTime, endTime, sleepStart, sleepEnd);
  }
  // Overnight sleep window e.g. 23:00–07:00
  return (
    intervalsOverlap(startTime, endTime, sleepStart, '24:00') ||
    intervalsOverlap(startTime, endTime, '00:00', sleepEnd)
  );
}

function formatSharedDays(daysA: number[], daysB: number[]): string {
  const shared = daysA.filter((d) => daysB.includes(d)).sort((a, b) => a - b);
  if (shared.length === 5 && shared.join(',') === '1,2,3,4,5') return 'Mon–Fri';
  if (shared.length === 7) return 'Every day';
  return shared.map((d) => WEEKDAY_LABELS[d]).join(', ');
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function inferMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.ics')) return 'text/calendar';
  return 'text/plain';
}

export const TimetableImportModal: React.FC<Props> = ({
  isOpen,
  existingBlocks,
  sleepStart,
  sleepEnd,
  onImport,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'upload' | 'review'>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState('');
  const [slots, setSlots] = useState<ReviewSlot[]>([]);

  const conflictMap = useMemo(() => {
    const map = new Map<
      string,
      {
        existing: Array<{ block: TimetableBlock; sharedDays: string }>;
        internal: Array<{ slot: ReviewSlot; sharedDays: string }>;
        sleep: boolean;
      }
    >();

    for (const slot of slots) {
      const existingHits: Array<{ block: TimetableBlock; sharedDays: string }> = [];
      for (const block of existingBlocks) {
        const sharedDays = formatSharedDays(slot.days, block.days);
        if (sharedDays && intervalsOverlap(slot.startTime, slot.endTime, block.startTime, block.endTime)) {
          existingHits.push({ block, sharedDays });
        }
      }

      const internalHits: Array<{ slot: ReviewSlot; sharedDays: string }> = [];
      if (slot.selected) {
        for (const other of slots) {
          if (other.tempId === slot.tempId || !other.selected) continue;
          const sharedDays = formatSharedDays(slot.days, other.days);
          if (
            sharedDays &&
            intervalsOverlap(slot.startTime, slot.endTime, other.startTime, other.endTime)
          ) {
            internalHits.push({ slot: other, sharedDays });
          }
        }
      }

      const sleepHit = overlapsSleep(slot.startTime, slot.endTime, sleepStart, sleepEnd);
      map.set(slot.tempId, { existing: existingHits, internal: internalHits, sleep: sleepHit });
    }
    return map;
  }, [slots, existingBlocks, sleepStart, sleepEnd]);

  const reviewStats = useMemo(() => {
    let selectedCount = 0;
    let conflictCount = 0;
    let unresolvedConflictCount = 0;
    const replaceSet = new Set<string>();

    for (const slot of slots) {
      const info = conflictMap.get(slot.tempId);
      const hasExisting = Boolean(info && info.existing.length > 0);
      const hasInternal = Boolean(info && info.internal.length > 0);
      const hasSleep = Boolean(info && info.sleep);
      if (hasExisting || hasInternal || hasSleep) conflictCount += 1;

      if (slot.selected) {
        selectedCount += 1;
        for (const id of slot.replaceExistingIds) replaceSet.add(id);
        const remainingExisting = (info?.existing || []).filter(
          (e) => !slot.replaceExistingIds.includes(e.block.id)
        );
        if (remainingExisting.length > 0 || hasInternal || hasSleep) {
          unresolvedConflictCount += 1;
        }
      }
    }

    return {
      selectedCount,
      conflictCount,
      unresolvedConflictCount,
      replaceCount: replaceSet.size,
      replaceIds: Array.from(replaceSet),
    };
  }, [slots, conflictMap]);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setStep('upload');
    setSelectedFile(null);
    setRawText('');
    setError('');
    setSummary('');
    setSlots([]);
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setError('');
    if (file && file.size > 6 * 1024 * 1024) {
      setError('Please select a file smaller than 6 MB.');
      return;
    }
    setSelectedFile(file);
  };

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile && !rawText.trim()) {
      setError('Upload a timetable file or paste your schedule text first.');
      return;
    }
    setError('');
    setExtracting(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 50000);
    try {
      let fileData = '';
      let mimeType = '';
      let fileName = '';
      if (selectedFile) {
        fileData = await readFileAsBase64(selectedFile);
        mimeType = inferMimeType(selectedFile);
        fileName = selectedFile.name;
      }

      const response = await fetch('/api/ai/timetable-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          fileName,
          mimeType,
          fileData,
          rawText: rawText.trim(),
        }),
      });

      const bodyText = await response.text();
      let data: { summary?: string; slots?: TimetableBlockDraft[]; error?: string } | null = null;
      try {
        data = bodyText ? JSON.parse(bodyText) : null;
      } catch {
        data = null;
      }

      if (!response.ok) {
        throw new Error(data?.error || 'Could not extract timetable slots. Please try again.');
      }

      const extracted = Array.isArray(data?.slots) ? data!.slots! : [];
      if (extracted.length === 0) {
        throw new Error('No class or activity slots were found. Try a clearer image or pasted text.');
      }

      const reviewItems: ReviewSlot[] = extracted.map((slot, idx) => ({
        ...slot,
        tempId: `imp_${idx}_${Date.now().toString(36)}`,
        selected: true,
        replaceExistingIds: [],
      }));

      setSummary(data?.summary || `Found ${reviewItems.length} timetable slots.`);
      setSlots(reviewItems);
      setStep('review');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Reading the timetable took too long. Try a smaller image or paste the text.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to read timetable right now.');
      }
    } finally {
      window.clearTimeout(timer);
      setExtracting(false);
    }
  };

  const updateSlot = (tempId: string, patch: Partial<ReviewSlot>) => {
    setSlots((prev) => prev.map((s) => (s.tempId === tempId ? { ...s, ...patch } : s)));
  };

  const toggleSlotDay = (tempId: string, dayIdx: number) => {
    setSlots((prev) =>
      prev.map((s) => {
        if (s.tempId !== tempId) return s;
        const nextDays = s.days.includes(dayIdx)
          ? s.days.length > 1
            ? s.days.filter((d) => d !== dayIdx)
            : s.days
          : [...s.days, dayIdx].sort((a, b) => a - b);
        return { ...s, days: nextDays };
      })
    );
  };

  const handleSkipConflicts = () => {
    setSlots((prev) =>
      prev.map((s) => {
        const info = conflictMap.get(s.tempId);
        const hasExisting = Boolean(info && info.existing.length > 0);
        const hasSleep = Boolean(info && info.sleep);
        return hasExisting || hasSleep ? { ...s, selected: false, replaceExistingIds: [] } : s;
      })
    );
  };

  const handleReplaceConflicts = () => {
    setSlots((prev) =>
      prev.map((s) => {
        const info = conflictMap.get(s.tempId);
        const existingIds = (info?.existing || []).map((e) => e.block.id);
        return {
          ...s,
          selected: true,
          replaceExistingIds: existingIds,
        };
      })
    );
  };

  const handleKeepAll = () => {
    setSlots((prev) => prev.map((s) => ({ ...s, selected: true })));
  };

  const handleConfirmImport = async () => {
    const chosen = slots.filter(
      (s) => s.selected && s.title.trim() && computeDurationMinutes(s.startTime, s.endTime) >= 5 && s.endTime > s.startTime
    );
    if (chosen.length === 0) {
      setError('Select at least one valid slot (with end time after start time) to import.');
      return;
    }

    setError('');
    setImporting(true);
    try {
      const drafts: TimetableBlockDraft[] = chosen.map((s) => ({
        title: s.title.trim(),
        category: s.category,
        startTime: s.startTime,
        endTime: s.endTime,
        days: s.days,
        notes: s.notes,
      }));
      await onImport(drafts, reviewStats.replaceIds);
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import timetable slots.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tt-import-title"
        className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="tt-import-title" className="text-base font-semibold text-slate-900">
              {step === 'upload' ? 'Upload School or College Timetable' : 'Review & Resolve Conflicts'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {step === 'upload'
                ? 'Upload a photo, screenshot, PDF, CSV, or paste text — Daybook extracts classes and checks conflicts automatically.'
                : 'Adjust times, skip overlapping classes, or replace conflicting slots before integrating.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={resetAndClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {step === 'upload' ? (
          <form onSubmit={handleExtract} className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {/* File Dropzone */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-2">
                  Timetable file (optional if pasting text)
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.csv,.txt,.ics,image/*,application/pdf,text/plain,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                {selectedFile ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-[#1E3A5F]/30 bg-slate-50 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <FileText className="h-5 w-5 shrink-0 text-[#1E3A5F]" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {selectedFile.name}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {selectedFile.size < 1024 * 1024
                            ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB`
                            : `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB`}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-8 text-center hover:border-[#1E3A5F] hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Upload className="h-6 w-6 text-[#1E3A5F]" />
                    <span className="mt-2 text-sm font-medium text-slate-900">
                      Choose timetable image, PDF, CSV, or ICS
                    </span>
                    <span className="mt-1 text-xs text-slate-500">
                      PNG, JPG, WebP, PDF, CSV, TXT, or ICS (up to 6 MB)
                    </span>
                  </button>
                )}
              </div>

              {/* Paste Text Option */}
              <div>
                <label htmlFor="tt-import-text" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Or paste your timetable text
                </label>
                <textarea
                  id="tt-import-text"
                  rows={5}
                  maxLength={16000}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={'Example:\nMon/Wed/Fri 09:00-10:00 Calculus I (Room 204)\nTue/Thu 11:00-12:30 Physics Lab (Lab B)\nMon-Fri 13:00-13:45 Lunch Break'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>

              {existingBlocks.length > 0 && (
                <p className="text-xs leading-relaxed text-slate-500">
                  Daybook will compare every imported class against your{' '}
                  <strong className="font-medium text-slate-700">
                    {existingBlocks.length} existing timetable{' '}
                    {existingBlocks.length === 1 ? 'slot' : 'slots'}
                  </strong>{' '}
                  and your sleep hours ({sleepStart}–{sleepEnd}) so you can resolve conflicts before
                  saving.
                </p>
              )}

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {error}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={resetAndClose}
                className="min-h-[42px] rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={extracting || (!selectedFile && !rawText.trim())}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-55 cursor-pointer whitespace-nowrap"
              >
                {extracting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Reading timetable...</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    <span>Extract &amp; Check Conflicts</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            {/* Review Summary & Bulk Actions */}
            <div className="border-b border-slate-200 bg-slate-50/70 px-6 py-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-700">{summary}</p>
                <span className="text-xs font-medium text-slate-600 tabular-nums">
                  {reviewStats.selectedCount} of {slots.length} selected
                </span>
              </div>

              {reviewStats.conflictCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {reviewStats.conflictCount}{' '}
                      {reviewStats.conflictCount === 1 ? 'slot overlaps' : 'slots overlap'} with
                      existing schedule or sleep hours.
                    </span>
                  </span>
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    <button
                      type="button"
                      onClick={handleSkipConflicts}
                      className="hover:underline cursor-pointer"
                    >
                      Skip conflicts
                    </button>
                    <span className="text-amber-300">·</span>
                    <button
                      type="button"
                      onClick={handleReplaceConflicts}
                      className="hover:underline cursor-pointer"
                    >
                      Replace existing
                    </button>
                    <span className="text-amber-300">·</span>
                    <button
                      type="button"
                      onClick={handleKeepAll}
                      className="hover:underline cursor-pointer"
                    >
                      Keep all
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Editable Extracted Slots */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
              {slots.map((slot) => {
                const info = conflictMap.get(slot.tempId);
                const existingHits = info?.existing || [];
                const internalHits = info?.internal || [];
                const sleepHit = Boolean(info?.sleep);
                const unresolvedExisting = existingHits.filter(
                  (h) => !slot.replaceExistingIds.includes(h.block.id)
                );
                const duration = computeDurationMinutes(slot.startTime, slot.endTime);
                const invalidRange = slot.endTime <= slot.startTime || duration < 5;

                return (
                  <div
                    key={slot.tempId}
                    className={`rounded-xl border p-4 transition-colors ${
                      !slot.selected
                        ? 'border-slate-200 bg-slate-50 opacity-60'
                        : invalidRange || unresolvedExisting.length > 0 || internalHits.length > 0
                          ? 'border-amber-300 bg-amber-50/30'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={slot.selected}
                        onChange={(e) => updateSlot(slot.tempId, { selected: e.target.checked })}
                        aria-label={`Include ${slot.title}`}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-[#1E3A5F] accent-[#1E3A5F] cursor-pointer"
                      />
                      <div className="min-w-0 flex-1 space-y-3">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                          <input
                            type="text"
                            maxLength={SCHEMA_LIMITS.timetableTitleMax}
                            value={slot.title}
                            onChange={(e) => updateSlot(slot.tempId, { title: e.target.value })}
                            className="sm:col-span-8 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-medium text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                          />
                          <select
                            value={slot.category}
                            onChange={(e) =>
                              updateSlot(slot.tempId, {
                                category: e.target.value as TimetableCategory,
                              })
                            }
                            className="sm:col-span-4 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-[#1E3A5F] focus:outline-none"
                          >
                            {TIMETABLE_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="time"
                            value={slot.startTime}
                            onChange={(e) => updateSlot(slot.tempId, { startTime: e.target.value })}
                            className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums text-slate-900"
                          />
                          <span className="text-xs text-slate-400">–</span>
                          <input
                            type="time"
                            value={slot.endTime}
                            onChange={(e) => updateSlot(slot.tempId, { endTime: e.target.value })}
                            className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums text-slate-900"
                          />
                          <span className="text-xs text-slate-500 tabular-nums">
                            {invalidRange ? 'Invalid range' : formatMinutesAsHours(duration)}
                          </span>

                          <div className="flex flex-wrap items-center gap-1 ml-auto">
                            {DISPLAY_DAY_ORDER.map((dayIdx) => {
                              const active = slot.days.includes(dayIdx);
                              return (
                                <button
                                  key={dayIdx}
                                  type="button"
                                  onClick={() => toggleSlotDay(slot.tempId, dayIdx)}
                                  className={`h-7 w-7 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                                    active
                                      ? 'bg-[#1E3A5F] text-white'
                                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                  }`}
                                >
                                  {WEEKDAY_LABELS[dayIdx].slice(0, 1)}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {slot.notes && (
                          <p className="text-xs text-slate-500">{slot.notes}</p>
                        )}

                        {/* Conflict Callouts */}
                        {slot.selected && existingHits.length > 0 && (
                          <div className="space-y-1.5">
                            {existingHits.map(({ block, sharedDays }) => {
                              const willReplace = slot.replaceExistingIds.includes(block.id);
                              return (
                                <div
                                  key={block.id}
                                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs ${
                                    willReplace
                                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                      : 'bg-amber-100/80 text-amber-900 border border-amber-200'
                                  }`}
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    {willReplace ? (
                                      <Check className="h-3.5 w-3.5 shrink-0" />
                                    ) : (
                                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                    )}
                                    <span>
                                      {willReplace ? 'Will replace' : 'Conflicts with'}{' '}
                                      <strong>{block.title}</strong> ({block.startTime}–
                                      {block.endTime}, {sharedDays})
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextReplace = willReplace
                                        ? slot.replaceExistingIds.filter((id) => id !== block.id)
                                        : [...slot.replaceExistingIds, block.id];
                                      updateSlot(slot.tempId, { replaceExistingIds: nextReplace });
                                    }}
                                    className="font-medium underline cursor-pointer whitespace-nowrap"
                                  >
                                    {willReplace ? 'Undo replace' : 'Replace existing'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {slot.selected && internalHits.length > 0 && (
                          <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-100/70 px-2.5 py-1.5 text-xs text-amber-900">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              Overlaps imported slot <strong>{internalHits[0].slot.title}</strong> (
                              {internalHits[0].sharedDays}). Edit time or uncheck one.
                            </span>
                          </div>
                        )}

                        {slot.selected && sleepHit && (
                          <div className="flex items-start gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs text-slate-700">
                            <Moon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              Overlaps your sleep hours ({sleepStart}–{sleepEnd}).
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {error}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep('upload');
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Re-upload</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="min-h-[42px] rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmImport()}
                  disabled={importing || reviewStats.selectedCount === 0}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-55 cursor-pointer whitespace-nowrap"
                >
                  {importing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Integrating...</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4" />
                      <span>
                        Import {reviewStats.selectedCount}{' '}
                        {reviewStats.selectedCount === 1 ? 'Slot' : 'Slots'}
                        {reviewStats.replaceCount > 0
                          ? ` (Replace ${reviewStats.replaceCount})`
                          : ''}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
