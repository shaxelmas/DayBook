import React, { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Check, Clock, Loader2, Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import type { AIPlanResponse, TaskItem, TimetableBlock } from '../lib/schema';

interface Props {
  isOpen: boolean;
  selectedDate: string;
  tasksForPlanning: TaskItem[];
  allPendingTasks: TaskItem[];
  workStart: string;
  workEnd: string;
  sleepStart?: string;
  sleepEnd?: string;
  timetableBlocks?: TimetableBlock[];
  plan: AIPlanResponse | null;
  onPlanGenerated: (plan: AIPlanResponse | null) => void;
  onApplyPlan: (plan: AIPlanResponse, sourceTasks: TaskItem[]) => Promise<number>;
  onAddNewTask: () => void;
  onClose: () => void;
}

export const AIPlannerPanel: React.FC<Props> = ({
  isOpen,
  selectedDate,
  tasksForPlanning,
  allPendingTasks,
  workStart,
  workEnd,
  sleepStart,
  sleepEnd,
  timetableBlocks,
  plan,
  onPlanGenerated,
  onApplyPlan,
  onAddNewTask,
  onClose,
}) => {
  const [focusNote, setFocusNote] = useState('');
  const [includeUpcoming, setIncludeUpcoming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [appliedMsg, setAppliedMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setError('');
      setAppliedMsg('');
      setIncludeUpcoming(false);
    }
  }, [isOpen, selectedDate]);

  const dayPendingTasks = useMemo(
    () => tasksForPlanning.filter((t) => t.status === 'pending'),
    [tasksForPlanning]
  );

  const upcomingOtherCount = useMemo(() => {
    const dayIds = new Set(dayPendingTasks.map((t) => t.id));
    return allPendingTasks.filter((t) => t.status === 'pending' && !dayIds.has(t.id)).length;
  }, [allPendingTasks, dayPendingTasks]);

  const effectiveTasks = useMemo(() => {
    if (includeUpcoming) {
      return allPendingTasks.filter((t) => t.status === 'pending');
    }
    return dayPendingTasks;
  }, [includeUpcoming, allPendingTasks, dayPendingTasks]);

  if (!isOpen) return null;

  const taskMap = new Map(allPendingTasks.map((t) => [t.id, t]));
  const parsedDate = new Date(`${selectedDate}T12:00:00`);
  const displayDate = Number.isNaN(parsedDate.getTime())
    ? selectedDate
    : format(parsedDate, 'EEEE, MMM d');

  const handleGenerate = async () => {
    if (effectiveTasks.length === 0) {
      if (upcomingOtherCount > 0) {
        setError(
          `No pending tasks on ${displayDate}. Tap "Include upcoming tasks" below to build a schedule from them.`
        );
      } else {
        setError('Add at least one pending task first so the planner has items to prioritize.');
      }
      return;
    }

    setError('');
    setAppliedMsg('');
    setLoading(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch('/api/ai/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          selectedDate,
          workStart,
          workEnd,
          sleepStart,
          sleepEnd,
          timetableBlocks: (timetableBlocks || []).map((b) => ({
            title: b.title,
            category: b.category,
            startTime: b.startTime,
            endTime: b.endTime,
          })),
          focusNote,
          tasks: effectiveTasks.map((t) => ({
            id: t.id,
            title: t.title,
            notes: t.notes,
            dueDate: t.dueDate,
            dueTime: t.dueTime,
            priority: t.priority,
            category: t.category,
            estimatedMinutes: t.estimatedMinutes,
            status: t.status,
          })),
        }),
      });

      const rawText = await response.text();
      let data: unknown = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!response.ok) {
        const msg =
          data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
            ? (data as { error: string }).error
            : 'Could not generate a schedule right now. Please try again.';
        throw new Error(msg);
      }

      if (!data || typeof data !== 'object') {
        throw new Error('The planner returned an unexpected response. Please try again.');
      }

      const safePlan: AIPlanResponse = {
        summary:
          typeof (data as { summary?: unknown }).summary === 'string'
            ? (data as { summary: string }).summary
            : 'Here is a balanced schedule for your tasks.',
        prioritizedTasks: Array.isArray((data as { prioritizedTasks?: unknown }).prioritizedTasks)
          ? (data as AIPlanResponse).prioritizedTasks
          : [],
        scheduleBlocks: Array.isArray((data as { scheduleBlocks?: unknown }).scheduleBlocks)
          ? (data as AIPlanResponse).scheduleBlocks
          : [],
        suggestions: Array.isArray((data as { suggestions?: unknown }).suggestions)
          ? (data as AIPlanResponse).suggestions
          : [],
      };
      onPlanGenerated(safePlan);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Planning took too long and timed out. Please try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to reach the planner.');
      }
    } finally {
      window.clearTimeout(timer);
      setLoading(false);
    }
  };

  const handleApply = async () => {
    if (!plan) return;
    setApplying(true);
    setError('');
    try {
      const count = await onApplyPlan(plan, allPendingTasks);
      if (count === 0) {
        setError('No matching pending tasks were updated. Try regenerating the plan.');
      } else {
        setAppliedMsg(`Applied priorities and time blocks to ${count} task${count === 1 ? '' : 's'}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply schedule.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-planner-title"
        className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="ai-planner-title" className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Sparkles className="h-4 w-4 text-[#1E3A5F]" />
              <span>AI Day Planner</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {displayDate} · {workStart} – {workEnd} · {effectiveTasks.length} pending
            </p>
          </div>
          <button
            type="button"
            aria-label="Close AI Planner"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <div>
            <label htmlFor="focus-note" className="block text-xs font-medium text-slate-600 mb-1.5">
              Energy or scheduling preference (optional)
            </label>
            <input
              id="focus-note"
              type="text"
              maxLength={400}
              value={focusNote}
              onChange={(e) => setFocusNote(e.target.value)}
              placeholder="e.g., Most focused before noon, keep 1–2 PM open for lunch"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
            />

            {upcomingOtherCount > 0 && (
              <label className="mt-2.5 flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeUpcoming}
                  onChange={(e) => setIncludeUpcoming(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]/20"
                />
                <span>
                  Include upcoming pending tasks from other dates ({upcomingOtherCount} more)
                </span>
              </label>
            )}

            {effectiveTasks.length === 0 ? (
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <p className="text-sm font-medium text-slate-800">
                  No pending tasks scheduled for {displayDate}.
                </p>
                <p className="text-xs leading-relaxed text-slate-600">
                  {upcomingOtherCount > 0
                    ? 'You can pull in your upcoming tasks or add a new task for today.'
                    : 'Add at least one task first so the planner can prioritize and build your schedule.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {upcomingOtherCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setIncludeUpcoming(true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Include upcoming ({upcomingOtherCount})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onAddNewTask();
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Task</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={loading}
                className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-55 transition-colors cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Structuring your day...</span>
                  </>
                ) : plan ? (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    <span>Regenerate Plan</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Prioritize &amp; Build Schedule</span>
                  </>
                )}
              </button>
            )}

            <p className="mt-2 text-xs text-slate-500">
              Only your pending tasks are shared for planning. Your personal diary stays private.
            </p>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          {appliedMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <Check className="h-4 w-4 shrink-0" />
              <span>{appliedMsg}</span>
            </div>
          )}

          {!plan && !loading && (
            <div className="border-t border-slate-200 pt-6">
              <h3 className="text-sm font-semibold text-slate-900">What this prepares</h3>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-600">
                <li>Ranks today&apos;s and overdue tasks by deadline urgency and impact.</li>
                <li>Maps realistic time blocks inside your {workStart}–{workEnd} window.</li>
                <li>Adds short breaks and practical suggestions to avoid rushing deadlines.</li>
              </ul>
            </div>
          )}

          {plan && (
            <div className="space-y-6 border-t border-slate-200 pt-5">
              <div>
                <h3 className="text-xs font-medium text-slate-500">Overview</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-800">{plan.summary}</p>
              </div>

              <div>
                <h3 className="text-xs font-medium text-slate-500 mb-3">Priority order</h3>
                <ol className="divide-y divide-slate-100 border-t border-b border-slate-200">
                  {(plan.prioritizedTasks || []).map((item) => {
                    const task = taskMap.get(item.taskId);
                    return (
                      <li key={item.taskId} className="flex items-start gap-3 py-3">
                        <span className="mt-0.5 text-xs font-mono font-medium text-slate-500 tabular-nums w-5 shrink-0">
                          {String(item.rank).padStart(2, '0')}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-sm font-medium text-slate-900">
                              {task ? task.title : item.taskId}
                            </span>
                            <span
                              className={`text-xs capitalize ${
                                item.suggestedPriority === 'high'
                                  ? 'text-red-700 font-medium'
                                  : item.suggestedPriority === 'medium'
                                    ? 'text-amber-700'
                                    : 'text-slate-500'
                              }`}
                            >
                              {item.suggestedPriority}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{item.reason}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>

              <div>
                <h3 className="text-xs font-medium text-slate-500 mb-3">Suggested schedule</h3>
                <div className="divide-y divide-slate-100 border-t border-b border-slate-200">
                  {(plan.scheduleBlocks || []).map((block, idx) => (
                    <div key={`${block.startTime}-${idx}`} className="flex items-start gap-3 py-3">
                      <div className="w-24 shrink-0 text-xs font-mono tabular-nums text-slate-600 pt-0.5">
                        {block.startTime}–{block.endTime}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span
                            className={`text-sm ${
                              block.type === 'focus' ? 'font-medium text-slate-900' : 'text-slate-600'
                            }`}
                          >
                            {block.title}
                          </span>
                          {block.type !== 'focus' && (
                            <span className="text-xs text-slate-500 capitalize">{block.type}</span>
                          )}
                        </div>
                        {block.note && (
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{block.note}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {(plan.suggestions || []).length > 0 && (
                <div>
                  <h3 className="text-xs font-medium text-slate-500 mb-2">Scheduling advice</h3>
                  <ul className="space-y-2 text-sm leading-relaxed text-slate-700">
                    {(plan.suggestions || []).map((tip, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <Clock className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {plan && (
          <div className="border-t border-slate-200 bg-slate-50 px-6 py-4 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={applying}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Check className="h-4 w-4" />
              <span>{applying ? 'Applying...' : 'Apply Schedule'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
