import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Moon,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { TimetableImportModal } from './TimetableImportModal';
import {
  computeDurationMinutes,
  computeMergedMinutes,
  formatMinutesAsHours,
  SCHEMA_LIMITS,
  TIMETABLE_CATEGORIES,
  WEEKDAY_LABELS,
  type TaskItem,
  type TimetableBlock,
  type TimetableBlockDraft,
  type TimetableCategory,
  type TimetableSettings,
} from '../lib/schema';

interface Props {
  blocks: TimetableBlock[];
  sleepSettings: TimetableSettings | null;
  todayPendingTasks: TaskItem[];
  onSaveSleep: (sleepStart: string, sleepEnd: string, existsAlready: boolean) => Promise<void>;
  onCreateBlock: (draft: TimetableBlockDraft) => Promise<string>;
  onUpdateBlock: (blockId: string, draft: TimetableBlockDraft) => Promise<void>;
  onDeleteBlock: (blockId: string) => Promise<void>;
  onImportBlocks: (drafts: TimetableBlockDraft[], replaceIds: string[]) => Promise<number>;
}

const DISPLAY_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Mon..Sun

const CATEGORY_COLOR: Record<TimetableCategory, string> = {
  Class: 'bg-[#1E3A5F]',
  Work: 'bg-slate-700',
  Study: 'bg-indigo-600',
  Chore: 'bg-teal-700',
  Health: 'bg-emerald-600',
  Meal: 'bg-amber-600',
  Commute: 'bg-slate-500',
  Personal: 'bg-sky-600',
};

const QUICK_PRESETS: Array<{
  title: string;
  category: TimetableCategory;
  startTime: string;
  endTime: string;
  days: number[];
}> = [
  { title: 'College Class', category: 'Class', startTime: '09:00', endTime: '11:00', days: [1, 2, 3, 4, 5] },
  { title: 'Household Chores', category: 'Chore', startTime: '18:00', endTime: '19:00', days: [0, 1, 2, 3, 4, 5, 6] },
  { title: 'Meals & Break', category: 'Meal', startTime: '13:00', endTime: '14:00', days: [0, 1, 2, 3, 4, 5, 6] },
  { title: 'Workout / Walk', category: 'Health', startTime: '07:30', endTime: '08:15', days: [1, 2, 3, 4, 5, 6] },
  { title: 'Commute', category: 'Commute', startTime: '08:15', endTime: '08:50', days: [1, 2, 3, 4, 5] },
  { title: 'Self Study', category: 'Study', startTime: '19:30', endTime: '21:00', days: [1, 2, 3, 4, 5] },
];

function formatDaysSummary(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 7) return 'Every day';
  if (sorted.length === 5 && sorted.join(',') === '1,2,3,4,5') return 'Mon–Fri';
  if (sorted.length === 2 && sorted.join(',') === '0,6') return 'Weekends';
  return sorted.map((d) => WEEKDAY_LABELS[d]).join(', ');
}

function findOverlaps(dayBlocks: TimetableBlock[]): string[] {
  const warnings: string[] = [];
  const sorted = [...dayBlocks].sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (a.endTime > a.startTime && b.endTime > b.startTime && a.endTime > b.startTime) {
      warnings.push(`${a.title} overlaps with ${b.title}`);
    }
  }
  return warnings;
}

export const TimetableView: React.FC<Props> = ({
  blocks,
  sleepSettings,
  todayPendingTasks,
  onSaveSleep,
  onCreateBlock,
  onUpdateBlock,
  onDeleteBlock,
  onImportBlocks,
}) => {
  const todayWeekday = new Date().getDay();
  const [selectedDay, setSelectedDay] = useState<number | 'all'>(todayWeekday);

  const [sleepStart, setSleepStart] = useState(sleepSettings?.sleepStart || '23:00');
  const [sleepEnd, setSleepEnd] = useState(sleepSettings?.sleepEnd || '07:00');
  const [savingSleep, setSavingSleep] = useState(false);
  const [sleepSavedNote, setSleepSavedNote] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<TimetableBlock | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TimetableCategory>('Class');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:30');
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [savingBlock, setSavingBlock] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (sleepSettings) {
      setSleepStart(sleepSettings.sleepStart);
      setSleepEnd(sleepSettings.sleepEnd);
    }
  }, [sleepSettings]);

  const sleepMinutes = useMemo(() => {
    const mins = computeDurationMinutes(sleepStart, sleepEnd);
    return Math.max(60, Math.min(960, mins || 480));
  }, [sleepStart, sleepEnd]);

  const activeDayNumber = selectedDay === 'all' ? todayWeekday : selectedDay;

  const activeDayBlocks = useMemo(
    () =>
      blocks
        .filter((b) => b.days.includes(activeDayNumber))
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [blocks, activeDayNumber]
  );

  const displayedBlocks = useMemo(() => {
    if (selectedDay === 'all') {
      return [...blocks].sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return activeDayBlocks;
  }, [blocks, selectedDay, activeDayBlocks]);

  const timeBudget = useMemo(() => {
    const totalDay = 1440;
    const awakeMinutes = Math.max(0, totalDay - sleepMinutes);
    const rawRoutineMinutes = activeDayBlocks.reduce(
      (sum, b) => sum + (b.durationMinutes || computeDurationMinutes(b.startTime, b.endTime)),
      0
    );
    const uniqueRoutineMinutes = computeMergedMinutes(
      activeDayBlocks.map((b) => ({ startTime: b.startTime, endTime: b.endTime }))
    );
    const overlaps = findOverlaps(activeDayBlocks);
    const remainingMinutes = awakeMinutes - uniqueRoutineMinutes;
    const todayTaskMinutes =
      activeDayNumber === todayWeekday
        ? todayPendingTasks.reduce((sum, t) => sum + t.estimatedMinutes, 0)
        : 0;
    const afterTasksMinutes = remainingMinutes - todayTaskMinutes;

    const byCategory = new Map<TimetableCategory, number>();
    for (const block of activeDayBlocks) {
      const mins = block.durationMinutes || computeDurationMinutes(block.startTime, block.endTime);
      byCategory.set(block.category, (byCategory.get(block.category) || 0) + mins);
    }

    return {
      totalDay,
      awakeMinutes,
      rawRoutineMinutes,
      uniqueRoutineMinutes,
      remainingMinutes,
      todayTaskMinutes,
      afterTasksMinutes,
      overlaps,
      byCategory: Array.from(byCategory.entries()).sort((a, b) => b[1] - a[1]),
    };
  }, [sleepMinutes, activeDayBlocks, todayPendingTasks, activeDayNumber, todayWeekday]);

  const previewDuration = computeDurationMinutes(startTime, endTime);

  const handleSaveSleep = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSleep(true);
    setSleepSavedNote('');
    try {
      await onSaveSleep(sleepStart, sleepEnd, Boolean(sleepSettings));
      setSleepSavedNote('Saved');
      window.setTimeout(() => setSleepSavedNote(''), 2500);
    } finally {
      setSavingSleep(false);
    }
  };

  const openNewBlock = (preset?: (typeof QUICK_PRESETS)[number]) => {
    setEditingBlock(null);
    setTitle(preset?.title || '');
    setCategory(preset?.category || 'Class');
    setStartTime(preset?.startTime || '09:00');
    setEndTime(preset?.endTime || '10:30');
    setDays(
      preset?.days ||
        (selectedDay === 'all' ? [1, 2, 3, 4, 5] : [selectedDay])
    );
    setNotes('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditBlock = (block: TimetableBlock) => {
    setEditingBlock(block);
    setTitle(block.title);
    setCategory(block.category);
    setStartTime(block.startTime);
    setEndTime(block.endTime);
    setDays(block.days.length ? block.days : [1, 2, 3, 4, 5]);
    setNotes(block.notes);
    setFormError('');
    setModalOpen(true);
  };

  const toggleDay = (d: number) => {
    setDays((prev) =>
      prev.includes(d) ? (prev.length > 1 ? prev.filter((x) => x !== d) : prev) : [...prev, d]
    );
  };

  const handleSaveBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Enter an activity or class name.');
      return;
    }
    if (previewDuration < 5) {
      setFormError('End time must be at least 5 minutes after start time.');
      return;
    }
    setSavingBlock(true);
    setFormError('');
    try {
      const draft: TimetableBlockDraft = {
        title: title.trim(),
        category,
        startTime,
        endTime,
        days,
        notes,
      };
      if (editingBlock) {
        await onUpdateBlock(editingBlock.id, draft);
      } else {
        await onCreateBlock(draft);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save timetable slot.');
    } finally {
      setSavingBlock(false);
    }
  };

  const sleepDirty =
    !sleepSettings ||
    sleepSettings.sleepStart !== sleepStart ||
    sleepSettings.sleepEnd !== sleepEnd;

  return (
    <div className="space-y-6">
      {/* Sleep Time Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <form
          onSubmit={handleSaveSleep}
          className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Moon className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Daily Sleep Schedule
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {sleepSettings
                  ? 'Sleep hours are automatically deducted from your 24-hour daily budget.'
                  : 'Set your bedtime and wake time so remaining free hours are accurate.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="tt-sleep-start" className="block text-[11px] font-medium text-slate-600 mb-1">
                Bedtime
              </label>
              <input
                id="tt-sleep-start"
                type="time"
                value={sleepStart}
                onChange={(e) => setSleepStart(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="tt-sleep-end" className="block text-[11px] font-medium text-slate-600 mb-1">
                Wake up
              </label>
              <input
                id="tt-sleep-end"
                type="time"
                value={sleepEnd}
                onChange={(e) => setSleepEnd(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
              />
            </div>
            <div className="min-h-[40px] flex items-center px-2 text-sm font-semibold text-slate-800 tabular-nums">
              {formatMinutesAsHours(sleepMinutes)} sleep
            </div>
            <button
              type="submit"
              disabled={savingSleep || (!sleepDirty && Boolean(sleepSettings))}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              {sleepSavedNote ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Saved</span>
                </>
              ) : savingSleep ? (
                <span>Saving...</span>
              ) : (
                <span>Save Sleep Time</span>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Auto-calculated 24-Hour Time Budget */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Time Budget · {WEEKDAY_LABELS[activeDayNumber]}
              {activeDayNumber === todayWeekday ? ' (Today)' : ''}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Automatically deducts sleep and scheduled classes/chores from 24 hours.
            </p>
          </div>
          {timeBudget.todayTaskMinutes > 0 && activeDayNumber === todayWeekday && (
            <span className="text-xs text-slate-600 tabular-nums">
              After {formatMinutesAsHours(timeBudget.todayTaskMinutes)} pending tasks:{' '}
              <strong
                className={`font-semibold ${
                  timeBudget.afterTasksMinutes < 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {timeBudget.afterTasksMinutes < 0
                  ? `${formatMinutesAsHours(Math.abs(timeBudget.afterTasksMinutes))} overbooked`
                  : `${formatMinutesAsHours(timeBudget.afterTasksMinutes)} free`}
              </strong>
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 border-t border-b border-slate-100 py-4 tabular-nums">
          <div>
            <div className="text-2xl font-semibold text-slate-900">24h</div>
            <div className="text-xs text-slate-500">Total day</div>
          </div>
          <div>
            <div className="text-2xl font-semibold text-slate-700">
              −{formatMinutesAsHours(sleepMinutes)}
            </div>
            <div className="text-xs text-slate-500">
              Sleep ({sleepStart}–{sleepEnd})
            </div>
          </div>
          <div>
            <div className="text-2xl font-semibold text-[#1E3A5F]">
              −{formatMinutesAsHours(timeBudget.uniqueRoutineMinutes)}
            </div>
            <div className="text-xs text-slate-500">
              {activeDayBlocks.length} {activeDayBlocks.length === 1 ? 'block' : 'blocks'} scheduled
            </div>
          </div>
          <div>
            <div
              className={`text-2xl font-semibold ${
                timeBudget.remainingMinutes < 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {timeBudget.remainingMinutes < 0
                ? `−${formatMinutesAsHours(Math.abs(timeBudget.remainingMinutes))}`
                : formatMinutesAsHours(timeBudget.remainingMinutes)}
            </div>
            <div className="text-xs text-slate-500">
              {timeBudget.remainingMinutes < 0 ? 'Over 24h limit' : 'Remaining free time'}
            </div>
          </div>
        </div>

        {/* Clean 24h Stacked Allocation Bar */}
        <div className="space-y-2.5">
          <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-slate-400 transition-all"
              style={{ width: `${Math.min(100, (sleepMinutes / 1440) * 100)}%` }}
              title={`Sleep: ${formatMinutesAsHours(sleepMinutes)}`}
            />
            {timeBudget.byCategory.map(([cat, mins]) => (
              <div
                key={cat}
                className={`h-full transition-all ${CATEGORY_COLOR[cat]}`}
                style={{ width: `${Math.min(100, (mins / 1440) * 100)}%` }}
                title={`${cat}: ${formatMinutesAsHours(mins)}`}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" />
              Sleep {formatMinutesAsHours(sleepMinutes)}
            </span>
            {timeBudget.byCategory.map(([cat, mins]) => (
              <span key={cat} className="inline-flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-sm ${CATEGORY_COLOR[cat]}`} />
                {cat} {formatMinutesAsHours(mins)}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-200 border border-slate-300" />
              Free {formatMinutesAsHours(Math.max(0, timeBudget.remainingMinutes))}
            </span>
          </div>
        </div>

        {timeBudget.overlaps.length > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Overlap detected: {timeBudget.overlaps[0]}. Remaining time uses non-overlapping hours.
            </span>
          </div>
        )}
      </section>

      {/* Weekday Tabs + Add Slot */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {DISPLAY_DAY_ORDER.map((dayIdx) => {
              const active = selectedDay === dayIdx;
              const isToday = dayIdx === todayWeekday;
              return (
                <button
                  key={dayIdx}
                  type="button"
                  onClick={() => setSelectedDay(dayIdx)}
                  className={`min-h-[32px] rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {WEEKDAY_LABELS[dayIdx]}
                  {isToday ? ' •' : ''}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedDay('all')}
              className={`min-h-[32px] rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                selectedDay === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-[#1E3A5F]" />
              <span>Upload Timetable</span>
            </button>
            <button
              type="button"
              onClick={() => openNewBlock()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Slot</span>
            </button>
          </div>
        </div>

        {/* Quick-add presets */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-2.5">
          <span className="text-[11px] font-medium text-slate-500">Quick add:</span>
          {QUICK_PRESETS.map((preset) => (
            <button
              key={preset.title}
              type="button"
              onClick={() => openNewBlock(preset)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-[#1E3A5F] hover:text-[#1E3A5F] transition-colors cursor-pointer whitespace-nowrap"
            >
              + {preset.title}
            </button>
          ))}
        </div>

        {displayedBlocks.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Clock className="mx-auto h-7 w-7 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-800">
              No timetable blocks for {selectedDay === 'all' ? 'the week' : WEEKDAY_LABELS[selectedDay]} yet.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Add your classes, chores, meals, or commute and Daybook will calculate total hours and remaining free time automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {displayedBlocks.map((block) => {
              const duration =
                block.durationMinutes || computeDurationMinutes(block.startTime, block.endTime);
              const isConfirming = confirmDeleteId === block.id;
              return (
                <div
                  key={block.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-slate-50/80 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => openEditBlock(block)}
                    className="flex min-w-0 flex-1 items-start gap-4 text-left cursor-pointer"
                  >
                    <div className="w-28 shrink-0 font-mono text-xs text-slate-700 tabular-nums pt-0.5">
                      {block.startTime} – {block.endTime}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${CATEGORY_COLOR[block.category]}`} />
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {block.title}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        {block.category} · {formatMinutesAsHours(duration)} · {formatDaysSummary(block.days)}
                      </p>
                      {block.notes && (
                        <p className="mt-1 text-xs text-slate-500 line-clamp-1">{block.notes}</p>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isConfirming ? (
                      <button
                        type="button"
                        aria-label={`Delete ${block.title}`}
                        onClick={() => setConfirmDeleteId(block.id)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void onDeleteBlock(block.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add / Edit Timetable Slot Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="flex max-h-[92vh] w-full max-w-md flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingBlock ? 'Edit Timetable Slot' : 'Add Timetable Slot'}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setModalOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBlock} className="flex flex-1 flex-col overflow-hidden">
              <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                <div>
                  <label htmlFor="tt-title" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Activity / Class name
                  </label>
                  <input
                    id="tt-title"
                    type="text"
                    autoFocus
                    maxLength={SCHEMA_LIMITS.timetableTitleMax}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Data Structures Lecture, Morning Chores"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="tt-cat" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Category
                  </label>
                  <select
                    id="tt-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TimetableCategory)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  >
                    {TIMETABLE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="tt-start" className="block text-xs font-medium text-slate-600 mb-1.5">
                      Start time
                    </label>
                    <input
                      id="tt-start"
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tt-end" className="block text-xs font-medium text-slate-600 mb-1.5">
                      End time
                    </label>
                    <input
                      id="tt-end"
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                    />
                  </div>
                </div>

                <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 tabular-nums">
                  Auto-calculated duration:{' '}
                  <strong className="font-semibold text-[#1E3A5F]">
                    {previewDuration > 0 ? formatMinutesAsHours(previewDuration) : 'Invalid range'}
                  </strong>
                </p>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-600">Repeats on</span>
                    <div className="flex items-center gap-2 text-[11px] font-medium text-[#1E3A5F]">
                      <button
                        type="button"
                        onClick={() => setDays([1, 2, 3, 4, 5])}
                        className="hover:underline cursor-pointer"
                      >
                        Weekdays
                      </button>
                      <span className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={() => setDays([0, 1, 2, 3, 4, 5, 6])}
                        className="hover:underline cursor-pointer"
                      >
                        Every day
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {DISPLAY_DAY_ORDER.map((dayIdx) => {
                      const active = days.includes(dayIdx);
                      return (
                        <button
                          key={dayIdx}
                          type="button"
                          onClick={() => toggleDay(dayIdx)}
                          className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1E3A5F] text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                          }`}
                        >
                          {WEEKDAY_LABELS[dayIdx].slice(0, 2)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label htmlFor="tt-notes" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Notes (optional)
                  </label>
                  <input
                    id="tt-notes"
                    type="text"
                    maxLength={SCHEMA_LIMITS.timetableNotesMax}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Room number, reminder, or checklist..."
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                {formError && <p className="text-sm text-red-700">{formError}</p>}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBlock}
                  className="min-h-[42px] rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer"
                >
                  {savingBlock ? 'Saving...' : editingBlock ? 'Save Slot' : 'Add Slot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <TimetableImportModal
        isOpen={importModalOpen}
        existingBlocks={blocks}
        sleepStart={sleepStart}
        sleepEnd={sleepEnd}
        onImport={onImportBlocks}
        onClose={() => setImportModalOpen(false)}
      />
    </div>
  );
};
