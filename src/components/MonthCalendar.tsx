import React from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { TaskItem } from '../lib/schema';

interface Props {
  selectedDate: string; // YYYY-MM-DD
  visibleMonth: Date;
  onChangeMonth: (next: Date) => void;
  onSelectDate: (dateStr: string) => void;
  tasks: TaskItem[];
  diaryDates: Set<string>;
  variant?: 'sidebar' | 'full';
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const MonthCalendar: React.FC<Props> = ({
  selectedDate,
  visibleMonth,
  onChangeMonth,
  onSelectDate,
  tasks,
  diaryDates,
  variant = 'sidebar',
}) => {
  const today = new Date();
  const todayStr = format(today, 'yyyy-MM-dd');
  const selectedObj = new Date(`${selectedDate}T12:00:00`);

  const monthStart = startOfMonth(visibleMonth);
  const monthEnd = endOfMonth(visibleMonth);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

  // Group task stats by date
  const byDate = new Map<string, { pending: number; high: number; completed: number; items: TaskItem[] }>();
  for (const t of tasks) {
    const entry = byDate.get(t.dueDate) || { pending: 0, high: 0, completed: 0, items: [] };
    if (t.status === 'completed') {
      entry.completed += 1;
    } else {
      entry.pending += 1;
      if (t.priority === 'high') entry.high += 1;
    }
    entry.items.push(t);
    byDate.set(t.dueDate, entry);
  }

  return (
    <div className={variant === 'full' ? 'rounded-xl border border-slate-200 bg-white' : ''}>
      <div
        className={`flex items-center justify-between ${
          variant === 'full' ? 'border-b border-slate-200 px-5 py-4' : 'mb-3'
        }`}
      >
        <h2
          className={`font-semibold text-slate-900 ${
            variant === 'full' ? 'text-lg' : 'text-sm'
          }`}
        >
          {format(visibleMonth, 'MMMM yyyy')}
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onChangeMonth(new Date());
              onSelectDate(todayStr);
            }}
            className="mr-1 rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => onChangeMonth(subMonths(visibleMonth, 1))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => onChangeMonth(addMonths(visibleMonth, 1))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className={`grid grid-cols-7 ${variant === 'full' ? 'border-b border-slate-200 bg-slate-50/70' : 'mb-1'}`}>
        {WEEKDAYS.map((day) => (
          <div
            key={day}
            className={`text-center text-xs font-medium text-slate-500 ${
              variant === 'full' ? 'py-2.5' : 'py-1'
            }`}
          >
            {variant === 'sidebar' ? day.slice(0, 1) : day}
          </div>
        ))}
      </div>

      <div className={`grid grid-cols-7 ${variant === 'full' ? 'divide-x divide-y divide-slate-100' : 'gap-0.5'}`}>
        {days.map((day) => {
          const dateStr = format(day, 'yyyy-MM-dd');
          const isCurrentMonth = isSameMonth(day, visibleMonth);
          const isSelected = isSameDay(day, selectedObj);
          const isToday = dateStr === todayStr;
          const stats = byDate.get(dateStr);
          const hasDiary = diaryDates.has(dateStr);
          const isOverdue = Boolean(stats && stats.pending > 0 && dateStr < todayStr);

          if (variant === 'full') {
            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => onSelectDate(dateStr)}
                className={`group flex min-h-[104px] sm:min-h-[120px] flex-col items-start p-2 sm:p-2.5 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-slate-100/90 ring-1 ring-inset ring-[#1E3A5F]'
                    : isCurrentMonth
                      ? 'bg-white hover:bg-slate-50'
                      : 'bg-slate-50/50 hover:bg-slate-100/60'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1 text-xs font-medium tabular-nums ${
                      isToday
                        ? 'bg-[#1E3A5F] text-white'
                        : isCurrentMonth
                          ? 'text-slate-900'
                          : 'text-slate-400'
                    }`}
                  >
                    {format(day, 'd')}
                  </span>
                  {hasDiary && (
                    <span
                      title="Diary entry written"
                      className="text-[11px] text-slate-500 hidden sm:inline"
                    >
                      Journal
                    </span>
                  )}
                </div>

                {stats && stats.items.length > 0 && (
                  <div className="mt-1.5 w-full space-y-1">
                    {stats.items.slice(0, 3).map((item) => (
                      <div
                        key={item.id}
                        className={`truncate text-[11px] leading-snug ${
                          item.status === 'completed'
                            ? 'text-slate-400 line-through'
                            : item.dueDate < todayStr
                              ? 'font-medium text-red-700'
                              : item.priority === 'high'
                                ? 'font-medium text-slate-900'
                                : 'text-slate-600'
                        }`}
                      >
                        {item.dueTime ? `${item.dueTime} ` : ''}
                        {item.title}
                      </div>
                    ))}
                    {stats.items.length > 3 && (
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        +{stats.items.length - 3} more
                      </div>
                    )}
                  </div>
                )}
              </button>
            );
          }

          return (
            <button
              key={dateStr}
              type="button"
              onClick={() => onSelectDate(dateStr)}
              className={`relative flex h-9 w-full flex-col items-center justify-center rounded-lg text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#1E3A5F] text-white'
                  : isToday
                    ? 'bg-slate-200/80 text-slate-900'
                    : isCurrentMonth
                      ? 'text-slate-700 hover:bg-slate-100'
                      : 'text-slate-400 hover:bg-slate-100/70'
              }`}
            >
              <span>{format(day, 'd')}</span>
              <span className="mt-0.5 flex items-center gap-0.5 h-1">
                {stats && stats.pending > 0 && (
                  <span
                    className={`h-1 w-1 rounded-full ${
                      isSelected
                        ? 'bg-white'
                        : isOverdue
                          ? 'bg-red-600'
                          : stats.high > 0
                            ? 'bg-amber-600'
                            : 'bg-[#1E3A5F]'
                    }`}
                  />
                )}
                {hasDiary && (
                  <span
                    className={`h-1 w-1 rounded-full ${
                      isSelected ? 'bg-slate-300' : 'bg-slate-400'
                    }`}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
