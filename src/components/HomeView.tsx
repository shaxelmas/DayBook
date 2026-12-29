import React, { useMemo, useState } from 'react';
import { differenceInCalendarDays, format } from 'date-fns';
import {
  ArrowRight,
  Bell,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  GraduationCap,
  ListTodo,
  Sparkles,
  Target,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import {
  computeMergedMinutes,
  EXPENSE_REMINDER_KIND_LABELS,
  formatMinutesAsHours,
  formatReminderDisplay,
  type CourseItem,
  type CourseModule,
  type ExpenseReminder,
  type ModuleStatus,
  type TaskItem,
  type TimetableBlock,
  type TimetableSettings,
} from '../lib/schema';

interface Props {
  displayName: string;
  todayStr: string;
  tasks: TaskItem[];
  courses: CourseItem[];
  courseModules: CourseModule[];
  timetableBlocks: TimetableBlock[];
  sleepSettings: TimetableSettings | null;
  expenseReminders: ExpenseReminder[];
  onToggleTask: (task: TaskItem) => Promise<void>;
  onEditTask: (task: TaskItem) => void;
  onQuickAddTask: (title: string) => Promise<void>;
  onToggleModuleStatus: (moduleId: string, nextStatus: ModuleStatus) => Promise<void>;
  onAddTargetToTasks: (courseTitle: string, mod: CourseModule) => Promise<void>;
  onCompleteExpenseReminder: (reminder: ExpenseReminder) => Promise<void>;
  onOpenAIPlanner: () => void;
  onNavigate: (tab: 'daily' | 'timetable' | 'courses' | 'expenses') => void;
}

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

export const HomeView: React.FC<Props> = ({
  displayName,
  todayStr,
  tasks,
  courses,
  courseModules,
  timetableBlocks,
  sleepSettings,
  expenseReminders,
  onToggleTask,
  onEditTask,
  onQuickAddTask,
  onToggleModuleStatus,
  onAddTargetToTasks,
  onCompleteExpenseReminder,
  onOpenAIPlanner,
  onNavigate,
}) => {
  const [quickTitle, setQuickTitle] = useState('');
  const [quickAdding, setQuickAdding] = useState(false);

  const todayObj = useMemo(() => new Date(`${todayStr}T12:00:00`), [todayStr]);
  const todayLabel = format(todayObj, 'EEEE, MMMM d, yyyy');

  // --- Today's & Overdue Tasks ---
  const overdueTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'pending' && t.dueDate < todayStr)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [tasks, todayStr]
  );

  const todayTasks = useMemo(() => {
    const priorityRank = { high: 0, medium: 1, low: 2 };
    return tasks
      .filter((t) => t.dueDate === todayStr)
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        if (a.aiRank > 0 && b.aiRank > 0 && a.aiRank !== b.aiRank) return a.aiRank - b.aiRank;
        if (a.scheduledStart && b.scheduledStart) {
          return a.scheduledStart.localeCompare(b.scheduledStart);
        }
        if (a.scheduledStart) return -1;
        if (b.scheduledStart) return 1;
        return priorityRank[a.priority] - priorityRank[b.priority];
      });
  }, [tasks, todayStr]);

  const todayPendingTasks = todayTasks.filter((t) => t.status === 'pending');
  const todayCompletedCount = todayTasks.filter((t) => t.status === 'completed').length;

  const taskReminders = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'pending' && Boolean(t.reminderAt) && t.dueDate >= todayStr)
        .sort((a, b) => a.reminderAt.localeCompare(b.reminderAt))
        .slice(0, 6),
    [tasks, todayStr]
  );

  // --- Courses & Daily Study Targets Remaining ---
  const courseSummaries = useMemo(() => {
    return courses.map((course) => {
      const mods = courseModules.filter((m) => m.courseId === course.id);
      const dayMods = mods
        .filter((m) => m.periodType === 'day')
        .sort((a, b) => a.periodIndex - b.periodIndex);
      const weekMods = mods
        .filter((m) => m.periodType === 'week')
        .sort((a, b) => a.periodIndex - b.periodIndex);
      const monthMods = mods
        .filter((m) => m.periodType === 'month')
        .sort((a, b) => a.periodIndex - b.periodIndex);

      const nextDaily = dayMods.find((m) => m.status !== 'completed') || null;
      const nextWeekly = weekMods.find((m) => m.status !== 'completed') || null;
      const nextMonthly = monthMods.find((m) => m.status !== 'completed') || null;

      const pct =
        course.totalLessons > 0
          ? Math.min(100, Math.round((course.completedLessons / course.totalLessons) * 100))
          : weekMods.length > 0
            ? Math.round((weekMods.filter((m) => m.status === 'completed').length / weekMods.length) * 100)
            : 0;

      const remainingLessons = Math.max(0, course.totalLessons - course.completedLessons);
      const remainingHours = Math.max(
        0,
        Math.round(course.totalHours * Math.max(0, 1 - pct / 100) * 10) / 10
      );
      const daysLeft = Math.max(
        1,
        differenceInCalendarDays(
          new Date(`${course.targetCompletionDate}T12:00:00`),
          todayObj
        )
      );
      const computedDailyMins =
        remainingHours > 0
          ? Math.max(10, Math.round((remainingHours * 60) / Math.max(1, Math.round((daysLeft / 7) * 5))))
          : 0;

      const todayTargetMins = nextDaily ? nextDaily.estimatedMinutes : computedDailyMins;

      return {
        course,
        pct,
        remainingLessons,
        remainingHours,
        daysLeft,
        todayTargetMins,
        nextDaily,
        nextWeekly,
        nextMonthly,
        isComplete: pct >= 100 || (course.totalLessons > 0 && remainingLessons === 0),
        pendingDailyCount: dayMods.filter((m) => m.status !== 'completed').length,
      };
    });
  }, [courses, courseModules, todayObj]);

  const activeCourseSummaries = useMemo(
    () => courseSummaries.filter((c) => !c.isComplete),
    [courseSummaries]
  );

  const studyTotals = useMemo(() => {
    const totalRemainingHours =
      Math.round(activeCourseSummaries.reduce((s, c) => s + c.remainingHours, 0) * 10) / 10;
    const totalRemainingLessons = activeCourseSummaries.reduce(
      (s, c) => s + c.remainingLessons,
      0
    );
    const todayMinutesLeft = activeCourseSummaries.reduce(
      (s, c) => s + c.todayTargetMins,
      0
    );
    return { totalRemainingHours, totalRemainingLessons, todayMinutesLeft };
  }, [activeCourseSummaries]);

  // --- Bill & Recharge Reminders (strictly NO expense totals, budgets, or balances) ---
  const activeExpenseReminders = useMemo(
    () =>
      expenseReminders
        .filter((r) => r.status === 'active')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [expenseReminders]
  );

  // --- Today's Timetable Remaining Free Hours ---
  const timetableSummary = useMemo(() => {
    const weekday = todayObj.getDay();
    const todayBlocks = timetableBlocks.filter((b) => b.days.includes(weekday));
    const routineMinutes = computeMergedMinutes(
      todayBlocks.map((b) => ({ startTime: b.startTime, endTime: b.endTime }))
    );
    const sleepMinutes = sleepSettings?.sleepMinutes ?? 480;
    const freeMinutes = Math.max(0, 1440 - sleepMinutes - routineMinutes);
    return {
      slotsCount: todayBlocks.length,
      sleepMinutes,
      routineMinutes,
      freeMinutes,
    };
  }, [timetableBlocks, sleepSettings, todayObj]);

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed || quickAdding) return;
    setQuickAdding(true);
    try {
      await onQuickAddTask(trimmed);
      setQuickTitle('');
    } finally {
      setQuickAdding(false);
    }
  };

  const totalAlertsCount = activeExpenseReminders.length + taskReminders.length;

  return (
    <div className="space-y-6">
      {/* Calm Greeting Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {getGreeting()}, {displayName.split(' ')[0] || 'there'}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 tabular-nums">{todayLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onOpenAIPlanner}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4 text-[#1E3A5F]" />
            <span>Plan My Day</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Metric Cards (no expenses / budgets / spending totals) */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('courses')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left hover:border-slate-300 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500">Daily Study Left</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {studyTotals.todayMinutesLeft > 0
              ? formatMinutesAsHours(studyTotals.todayMinutesLeft)
              : '0m'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {activeCourseSummaries.length}{' '}
            {activeCourseSummaries.length === 1 ? 'active course' : 'active courses'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('courses')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left hover:border-slate-300 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500">Courses Remaining</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {activeCourseSummaries.length > 0
              ? `${studyTotals.totalRemainingHours}h`
              : 'Done'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {studyTotals.totalRemainingLessons}{' '}
            {studyTotals.totalRemainingLessons === 1 ? 'lesson' : 'lessons'} left
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('daily')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left hover:border-slate-300 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500">Today&apos;s To-Do</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {todayPendingTasks.length + overdueTasks.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {todayCompletedCount} done today
            {overdueTasks.length > 0 ? ` · ${overdueTasks.length} overdue` : ''}
          </p>
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Active Alerts</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {totalAlertsCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {activeExpenseReminders.length} bill/recharge · {taskReminders.length} task
          </p>
        </div>
      </div>

      {/* Main Two-Column Overview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Today's To-Do List + Study Daily Targets & Courses Remaining */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-6">
          {/* Today's To-Do List */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ListTodo className="h-4 w-4 text-[#1E3A5F]" />
                <span>Today&apos;s To-Do List</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('daily')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
              >
                <span>Open Daily</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <form
              onSubmit={handleQuickSubmit}
              className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/50 px-5 py-3"
            >
              <input
                type="text"
                maxLength={160}
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Quickly add a task for today..."
                className="flex-1 min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!quickTitle.trim() || quickAdding}
                className="min-h-[38px] rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                Add
              </button>
            </form>

            {overdueTasks.length === 0 && todayTasks.length === 0 ? (
              <div className="px-5 py-9 text-center">
                <p className="text-sm font-medium text-slate-800">Your list is clear for today.</p>
                <p className="mt-1 text-xs text-slate-500">
                  Add a task above or pull a daily study target from your courses below.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {[...overdueTasks, ...todayTasks].slice(0, 8).map((task) => {
                  const done = task.status === 'completed';
                  const isOverdue = !done && task.dueDate < todayStr;
                  const remLabel = formatReminderDisplay(task.reminderAt);
                  return (
                    <div
                      key={task.id}
                      className="flex items-start gap-3 px-5 py-3 hover:bg-slate-50/70 transition-colors"
                    >
                      <button
                        type="button"
                        aria-label={done ? `Reopen ${task.title}` : `Complete ${task.title}`}
                        onClick={() => void onToggleTask(task)}
                        className="mt-0.5 text-slate-400 hover:text-[#1E3A5F] cursor-pointer shrink-0"
                      >
                        {done ? (
                          <CheckCircle2 className="h-5 w-5 text-[#1E3A5F]" />
                        ) : (
                          <Circle className="h-5 w-5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onEditTask(task)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span
                            className={`text-sm font-medium ${
                              done ? 'text-slate-400 line-through' : 'text-slate-900'
                            }`}
                          >
                            {task.title}
                          </span>
                          {task.scheduledStart && task.scheduledEnd && (
                            <span className="font-mono text-xs text-[#1E3A5F] tabular-nums shrink-0">
                              {task.scheduledStart}–{task.scheduledEnd}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                          {isOverdue && (
                            <span className="font-medium text-red-700">
                              Overdue · {format(new Date(`${task.dueDate}T12:00:00`), 'MMM d')}
                            </span>
                          )}
                          <span>{task.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{task.estimatedMinutes}m</span>
                          {remLabel && !done && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-slate-600 tabular-nums">
                                <Bell className="h-3 w-3" />
                                {remLabel}
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                    </div>
                  );
                })}
                {overdueTasks.length + todayTasks.length > 8 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('daily')}
                    className="w-full py-2.5 text-center text-xs font-medium text-[#1E3A5F] hover:bg-slate-50 cursor-pointer"
                  >
                    View all {overdueTasks.length + todayTasks.length} tasks in Daily →
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Study Daily Remaining & Courses Remaining */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <GraduationCap className="h-4 w-4 text-[#1E3A5F]" />
                <span>Courses &amp; Daily Study Targets</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('courses')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
              >
                <span>Open Courses</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {activeCourseSummaries.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <GraduationCap className="mx-auto h-6 w-6 text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-800">
                  {courses.length === 0 ? 'No courses added yet.' : 'All courses completed!'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Paste a YouTube playlist link or syllabus in Courses to auto-unlock daily targets.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeCourseSummaries.map((item) => (
                  <div key={item.course.id} className="px-5 py-4 space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate('courses')}
                        className="text-sm font-semibold text-slate-900 hover:text-[#1E3A5F] text-left cursor-pointer"
                      >
                        {item.course.title}
                      </button>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {item.pct}% · {item.remainingHours}h left · Due{' '}
                        {format(new Date(`${item.course.targetCompletionDate}T12:00:00`), 'MMM d')}
                      </span>
                    </div>

                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full bg-[#1E3A5F] transition-all"
                        style={{ width: `${Math.max(2, item.pct)}%` }}
                      />
                    </div>

                    {item.nextDaily ? (
                      <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            aria-label={`Complete daily target: ${item.nextDaily.title}`}
                            onClick={() =>
                              void onToggleModuleStatus(item.nextDaily!.id, 'completed')
                            }
                            className="mt-0.5 text-slate-400 hover:text-[#1E3A5F] cursor-pointer shrink-0"
                          >
                            <Circle className="h-4 w-4" />
                          </button>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900">
                              <span className="text-[#1E3A5F] mr-1.5">
                                {item.nextDaily.periodLabel}:
                              </span>
                              {item.nextDaily.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                              {item.nextDaily.dailyEffort ||
                                `${item.nextDaily.estimatedMinutes} min · ${item.nextDaily.lessonsCount} lessons`}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void onAddTargetToTasks(item.course.title, item.nextDaily!)
                          }
                          title="Add today's study target to your to-do list"
                          className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          <CalendarPlus className="h-3 w-3" />
                          <span>Add</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Target className="h-3.5 w-3.5 text-[#1E3A5F]" />
                          Daily pace: ~{formatMinutesAsHours(item.todayTargetMins)}/day ·{' '}
                          {item.remainingLessons} lessons remaining
                        </span>
                      </div>
                    )}

                    {(item.nextWeekly || item.nextMonthly) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                        {item.nextWeekly && (
                          <span>
                            Week target: <strong className="font-medium text-slate-700">{item.nextWeekly.title}</strong>
                          </span>
                        )}
                        {item.nextMonthly && (
                          <span>
                            Month target: <strong className="font-medium text-slate-700">{item.nextMonthly.title}</strong>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Rail: Recharge/Bill Reminders + Task Reminders + Day Time Budget */}
        <aside className="lg:col-span-5 xl:col-span-4 space-y-6">
          {/* Bill, Recharge & Renewal Alerts (ONLY reminders set in Expenses — NO amounts/spending) */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Bell className="h-4 w-4 text-[#1E3A5F]" />
                <span>Recharge &amp; Bill Alerts</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('expenses')}
                className="text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>

            {activeExpenseReminders.length === 0 ? (
              <div className="px-5 py-7 text-center">
                <p className="text-xs leading-relaxed text-slate-500">
                  No recharge, bill, or renewal alerts set yet. Add reminders inside Expenses to track due dates here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeExpenseReminders.slice(0, 6).map((rem) => {
                  const isOverdue = rem.dueDate < todayStr;
                  const isToday = rem.dueDate === todayStr;
                  return (
                    <div
                      key={rem.id}
                      className="flex items-start justify-between gap-3 px-5 py-3"
                    >
                      <button
                        type="button"
                        aria-label={`Mark ${rem.title} paid or done`}
                        onClick={() => void onCompleteExpenseReminder(rem)}
                        className="mt-0.5 text-slate-400 hover:text-[#1E3A5F] cursor-pointer shrink-0"
                      >
                        <Circle className="h-4 w-4" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 leading-snug">
                          {rem.title}
                        </p>
                        <p
                          className={`mt-0.5 text-xs tabular-nums ${
                            isOverdue
                              ? 'font-medium text-red-700'
                              : isToday
                                ? 'font-medium text-[#1E3A5F]'
                                : 'text-slate-500'
                          }`}
                        >
                          {EXPENSE_REMINDER_KIND_LABELS[rem.kind]} ·{' '}
                          {isOverdue
                            ? 'Overdue · '
                            : isToday
                              ? 'Due today · '
                              : ''}
                          {format(new Date(`${rem.dueDate}T12:00:00`), 'MMM d')}
                          {rem.reminderTime ? ` · ${rem.reminderTime}` : ''}
                          {rem.repeatMonthly ? ' · Monthly' : ''}
                        </p>
                        {rem.notes && (
                          <p className="mt-0.5 text-[11px] text-slate-500 truncate">{rem.notes}</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Upcoming Task Reminders */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Target className="h-4 w-4 text-[#1E3A5F]" />
                <span>Upcoming Reminders</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('daily')}
                className="text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
              >
                All tasks
              </button>
            </div>

            {taskReminders.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs text-slate-500">
                No upcoming task reminders scheduled.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {taskReminders.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onEditTask(task)}
                    className="flex w-full items-start justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{task.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        {task.dueDate === todayStr
                          ? 'Today'
                          : format(new Date(`${task.dueDate}T12:00:00`), 'MMM d')}{' '}
                        · {task.category}
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[#1E3A5F] tabular-nums shrink-0">
                      {formatReminderDisplay(task.reminderAt)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Today's Time Budget Snapshot */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Clock className="h-4 w-4 text-[#1E3A5F]" />
                <span>Today&apos;s Free Time</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('timetable')}
                className="text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
              >
                Timetable
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center tabular-nums">
              <div className="rounded-lg bg-slate-50 px-2 py-2.5">
                <div className="text-sm font-semibold text-slate-900">
                  {formatMinutesAsHours(timetableSummary.sleepMinutes)}
                </div>
                <div className="text-[11px] text-slate-500">Sleep</div>
              </div>
              <div className="rounded-lg bg-slate-50 px-2 py-2.5">
                <div className="text-sm font-semibold text-slate-900">
                  {formatMinutesAsHours(timetableSummary.routineMinutes)}
                </div>
                <div className="text-[11px] text-slate-500">Routine</div>
              </div>
              <div className="rounded-lg bg-[#1E3A5F]/10 px-2 py-2.5">
                <div className="text-sm font-semibold text-[#1E3A5F]">
                  {formatMinutesAsHours(timetableSummary.freeMinutes)}
                </div>
                <div className="text-[11px] text-[#1E3A5F]">Free</div>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              {timetableSummary.slotsCount === 0
                ? 'Add classes or chores in Timetable to auto-deduct them from your awake hours.'
                : `${timetableSummary.slotsCount} recurring ${timetableSummary.slotsCount === 1 ? 'slot' : 'slots'} scheduled today.`}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
};
