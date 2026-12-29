import React, { useEffect, useState } from 'react';
import { Bell, CalendarPlus, Trash2, X } from 'lucide-react';
import {
  formatReminderFromDue,
  fromLocalDateTimeInput,
  SCHEMA_LIMITS,
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  toLocalDateTimeInput,
  type TaskCategory,
  type TaskDraft,
  type TaskItem,
  type TaskPriority,
} from '../lib/schema';
import { downloadTasksICS } from '../lib/dataService';

interface Props {
  isOpen: boolean;
  initialDate: string;
  editingTask: TaskItem | null;
  defaultReminderMinutes: number;
  onClose: () => void;
  onSave: (draft: TaskDraft, taskId?: string) => Promise<void>;
  onDelete?: (taskId: string) => Promise<void>;
}

const DURATION_PRESETS = [15, 30, 45, 60, 90, 120];
const REMINDER_PRESETS = [
  { label: 'No reminder', value: 'none' },
  { label: 'At due time', value: '0' },
  { label: '15 min before', value: '15' },
  { label: '30 min before', value: '30' },
  { label: '1 hour before', value: '60' },
  { label: 'Custom date & time', value: 'custom' },
];

export const TaskModal: React.FC<Props> = ({
  isOpen,
  initialDate,
  editingTask,
  defaultReminderMinutes,
  onClose,
  onSave,
  onDelete,
}) => {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState(initialDate);
  const [dueTime, setDueTime] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [category, setCategory] = useState<TaskCategory>('Work');
  const [estimatedMinutes, setEstimatedMinutes] = useState(30);
  const [scheduledStart, setScheduledStart] = useState('');
  const [scheduledEnd, setScheduledEnd] = useState('');
  const [reminderMode, setReminderMode] = useState<string>('none');
  const [customReminderLocal, setCustomReminderLocal] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingTask) {
      setTitle(editingTask.title);
      setNotes(editingTask.notes);
      setDueDate(editingTask.dueDate);
      setDueTime(editingTask.dueTime);
      setPriority(editingTask.priority);
      setCategory(editingTask.category);
      setEstimatedMinutes(editingTask.estimatedMinutes);
      setScheduledStart(editingTask.scheduledStart);
      setScheduledEnd(editingTask.scheduledEnd);
      if (editingTask.reminderAt) {
        setReminderMode('custom');
        setCustomReminderLocal(toLocalDateTimeInput(editingTask.reminderAt));
      } else {
        setReminderMode('none');
        setCustomReminderLocal('');
      }
    } else {
      setTitle('');
      setNotes('');
      setDueDate(initialDate);
      setDueTime('');
      setPriority('medium');
      setCategory('Work');
      setEstimatedMinutes(30);
      setScheduledStart('');
      setScheduledEnd('');
      setReminderMode(String(defaultReminderMinutes));
      setCustomReminderLocal('');
    }
  }, [isOpen, editingTask, initialDate, defaultReminderMinutes]);

  if (!isOpen) return null;

  const computeReminderAt = (): string => {
    if (reminderMode === 'none') return '';
    if (reminderMode === 'custom') {
      return fromLocalDateTimeInput(customReminderLocal);
    }
    const offset = Number(reminderMode);
    if (!Number.isFinite(offset)) return '';
    if (!dueTime) {
      // Fallback: if no due time is picked, remind at 09:00 on dueDate
      return formatReminderFromDue(dueDate, '09:00', 0);
    }
    return formatReminderFromDue(dueDate, dueTime, offset);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!title.trim()) {
      setError('Please enter a task title.');
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          title: title.trim(),
          notes,
          dueDate,
          dueTime,
          reminderAt: computeReminderAt(),
          priority,
          category,
          estimatedMinutes,
          scheduledStart,
          scheduledEnd,
        },
        editingTask?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save task.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingTask || !onDelete) return;
    setDeleting(true);
    try {
      await onDelete(editingTask.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete task.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-modal-title"
        className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />

        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="task-modal-title" className="text-base font-semibold text-slate-900">
            {editingTask ? 'Edit Task' : 'New Task'}
          </h2>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div>
              <label htmlFor="task-title" className="block text-xs font-medium text-slate-600 mb-1.5">
                Task
              </label>
              <input
                id="task-title"
                type="text"
                autoFocus
                maxLength={SCHEMA_LIMITS.taskTitleMax}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Submit quarterly project report"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="task-date" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Due date
                </label>
                <input
                  id="task-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>
              <div>
                <label htmlFor="task-time" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Deadline time (optional)
                </label>
                <input
                  id="task-time"
                  type="time"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="task-reminder" className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1.5">
                  <Bell className="h-3.5 w-3.5 text-slate-500" />
                  <span>Reminder alert</span>
                </label>
                <select
                  id="task-reminder"
                  value={reminderMode}
                  onChange={(e) => setReminderMode(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                >
                  {REMINDER_PRESETS.map((preset) => (
                    <option key={preset.value} value={preset.value}>
                      {preset.label}
                    </option>
                  ))}
                </select>
                {reminderMode !== 'none' && reminderMode !== 'custom' && !dueTime && (
                  <p className="mt-1 text-xs text-slate-500">Alerts at 09:00 on the due date.</p>
                )}
              </div>
              <div>
                <label htmlFor="task-duration" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Estimated duration
                </label>
                <select
                  id="task-duration"
                  value={estimatedMinutes}
                  onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                >
                  {DURATION_PRESETS.map((mins) => (
                    <option key={mins} value={mins}>
                      {mins >= 60 ? `${mins / 60} hr${mins > 60 ? 's' : ''}` : `${mins} min`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {reminderMode === 'custom' && (
              <div>
                <label htmlFor="task-custom-reminder" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Custom reminder date &amp; time
                </label>
                <input
                  id="task-custom-reminder"
                  type="datetime-local"
                  value={customReminderLocal}
                  onChange={(e) => setCustomReminderLocal(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-medium text-slate-600 mb-1.5">Priority</span>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                  {TASK_PRIORITIES.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className={`min-h-[36px] rounded-md px-2 text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                        priority === p
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="task-category" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Category
                </label>
                <select
                  id="task-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TaskCategory)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                >
                  {TASK_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4">
              <div>
                <label htmlFor="task-block-start" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Time block start
                </label>
                <input
                  id="task-block-start"
                  type="time"
                  value={scheduledStart}
                  onChange={(e) => setScheduledStart(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>
              <div>
                <label htmlFor="task-block-end" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Time block end
                </label>
                <input
                  id="task-block-end"
                  type="time"
                  value={scheduledEnd}
                  onChange={(e) => setScheduledEnd(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>
            </div>

            <div>
              <label htmlFor="task-notes" className="block text-xs font-medium text-slate-600 mb-1.5">
                Notes
              </label>
              <textarea
                id="task-notes"
                rows={3}
                maxLength={SCHEMA_LIMITS.taskNotesMax}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Details, links, or checklist reminders..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 resize-none"
              />
            </div>

            {error && <p className="text-sm text-red-700">{error}</p>}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
            <div className="flex items-center gap-2">
              {editingTask && onDelete && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={deleting}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                  <span className="hidden sm:inline">{deleting ? 'Removing...' : 'Delete'}</span>
                </button>
              )}
              {editingTask && (
                <button
                  type="button"
                  onClick={() => downloadTasksICS([editingTask], `${editingTask.title.slice(0, 24).replace(/\s+/g, '-') || 'task'}.ics`)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
                  title="Download calendar reminder for phone alarm"
                >
                  <CalendarPlus className="h-4 w-4" />
                  <span className="hidden sm:inline">Add to Phone Calendar</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {saving ? 'Saving...' : editingTask ? 'Save Changes' : 'Add Task'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
