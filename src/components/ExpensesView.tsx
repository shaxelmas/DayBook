import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addMonths, format, getDaysInMonth, subMonths } from 'date-fns';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  Wallet,
  X,
} from 'lucide-react';
import {
  CURRENCY_OPTIONS,
  EXPENSE_CATEGORIES,
  EXPENSE_REMINDER_KIND_LABELS,
  EXPENSE_REMINDER_KINDS,
  formatCurrency,
  SCHEMA_LIMITS,
  type AIExpenseAdviceResponse,
  type CurrencyCode,
  type ExpenseBudget,
  type ExpenseCategory,
  type ExpenseDraft,
  type ExpenseEntry,
  type ExpenseNecessity,
  type ExpenseReminder,
  type ExpenseReminderDraft,
  type ExpenseReminderKind,
} from '../lib/schema';

interface Props {
  budgets: ExpenseBudget[];
  expenses: ExpenseEntry[];
  reminders: ExpenseReminder[];
  todayStr: string;
  onSaveBudget: (
    monthKey: string,
    budgetAmount: number,
    currency: CurrencyCode,
    existsAlready: boolean
  ) => Promise<void>;
  onCreateExpense: (draft: ExpenseDraft) => Promise<string>;
  onUpdateExpense: (expenseId: string, draft: ExpenseDraft) => Promise<void>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
  onCreateReminder: (draft: ExpenseReminderDraft) => Promise<string>;
  onCompleteReminder: (reminder: ExpenseReminder) => Promise<void>;
  onDeleteReminder: (reminderId: string) => Promise<void>;
}

function monthKeyToDate(monthKey: string): Date {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, 15, 12, 0, 0);
}

function defaultDateForMonth(monthKey: string, todayStr: string): string {
  if (todayStr.startsWith(monthKey)) return todayStr;
  return `${monthKey}-01`;
}

function computeDaysRemaining(monthKey: string, todayStr: string): number {
  const currentMonth = todayStr.slice(0, 7);
  const totalDays = getDaysInMonth(monthKeyToDate(monthKey));
  if (monthKey === currentMonth) {
    const todayDay = Number(todayStr.slice(8, 10)) || 1;
    return Math.max(1, totalDays - todayDay + 1);
  }
  if (monthKey > currentMonth) return totalDays;
  return 1;
}

const HEALTH_META: Record<
  AIExpenseAdviceResponse['healthStatus'],
  { label: string; badgeClass: string }
> = {
  on_track: {
    label: 'On Track',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  caution: {
    label: 'Watch Pace',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  over_budget: {
    label: 'Over Budget',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
  },
};

export const ExpensesView: React.FC<Props> = ({
  budgets,
  expenses,
  reminders,
  todayStr,
  onSaveBudget,
  onCreateExpense,
  onUpdateExpense,
  onDeleteExpense,
  onCreateReminder,
  onCompleteReminder,
  onDeleteReminder,
}) => {
  const [monthKey, setMonthKey] = useState<string>(() => todayStr.slice(0, 7));

  const fallbackCurrency: CurrencyCode = budgets[0]?.currency || 'USD';
  const activeBudget = useMemo(
    () => budgets.find((b) => b.monthKey === monthKey) || null,
    [budgets, monthKey]
  );

  const currency: CurrencyCode = activeBudget?.currency || fallbackCurrency;
  const budgetAmount = activeBudget?.budgetAmount ?? 0;

  // Budget inline edit state
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [currencyInput, setCurrencyInput] = useState<CurrencyCode>(currency);
  const [currencyMenuOpen, setCurrencyMenuOpen] = useState(false);
  const [currencyQuery, setCurrencyQuery] = useState('');
  const currencyPickerRef = useRef<HTMLDivElement | null>(null);
  const currencySearchInputRef = useRef<HTMLInputElement | null>(null);
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetError, setBudgetError] = useState('');

  const selectedCurrencyMeta = useMemo(
    () =>
      CURRENCY_OPTIONS.find((c) => c.code === currencyInput) || {
        code: currencyInput,
        name: currencyInput,
        symbol: currencyInput,
      },
    [currencyInput]
  );

  const activeCurrencyMeta = useMemo(
    () =>
      CURRENCY_OPTIONS.find((c) => c.code === currency) || {
        code: currency,
        name: currency,
        symbol: currency,
      },
    [currency]
  );

  const filteredCurrencies = useMemo(() => {
    const q = currencyQuery.trim().toLowerCase();
    if (!q) return CURRENCY_OPTIONS;
    return CURRENCY_OPTIONS.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.symbol.toLowerCase().includes(q)
    );
  }, [currencyQuery]);

  useEffect(() => {
    if (!currencyMenuOpen) return;
    const focusId = window.setTimeout(() => currencySearchInputRef.current?.focus(), 0);
    const handlePointerDown = (event: MouseEvent) => {
      if (
        currencyPickerRef.current &&
        !currencyPickerRef.current.contains(event.target as Node)
      ) {
        setCurrencyMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCurrencyMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusId);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [currencyMenuOpen]);

  // Quick-add expense form state
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Food & Dining');
  const [necessity, setNecessity] = useState<ExpenseNecessity>('discretionary');
  const [expenseDate, setExpenseDate] = useState(() => defaultDateForMonth(monthKey, todayStr));
  const [notes, setNotes] = useState('');
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState('');

  // Edit modal & delete confirm
  const [editingEntry, setEditingEntry] = useState<ExpenseEntry | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState<ExpenseCategory>('Other');
  const [editNecessity, setEditNecessity] = useState<ExpenseNecessity>('discretionary');
  const [editDate, setEditDate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Filter ledger
  const [necessityFilter, setNecessityFilter] = useState<'all' | ExpenseNecessity>('all');

  // AI Money Coach state (keyed by month so switching months keeps insights tidy)
  const [adviceByMonth, setAdviceByMonth] = useState<Record<string, AIExpenseAdviceResponse>>({});
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  // Bill & Recharge reminders state (private-safe alerts surfaced on Home page)
  const [remTitle, setRemTitle] = useState('');
  const [remKind, setRemKind] = useState<ExpenseReminderKind>('recharge');
  const [remDueDate, setRemDueDate] = useState(todayStr);
  const [remTime, setRemTime] = useState('09:00');
  const [remRepeatMonthly, setRemRepeatMonthly] = useState(true);
  const [remNotes, setRemNotes] = useState('');
  const [remSaving, setRemSaving] = useState(false);
  const [remError, setRemError] = useState('');

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = remTitle.trim();
    if (!trimmed) {
      setRemError('Enter a reminder name (e.g., Mobile recharge).');
      return;
    }
    setRemSaving(true);
    setRemError('');
    try {
      await onCreateReminder({
        title: trimmed,
        kind: remKind,
        dueDate: remDueDate || todayStr,
        reminderTime: remTime,
        repeatMonthly: remRepeatMonthly,
        notes: remNotes.trim(),
      });
      setRemTitle('');
      setRemNotes('');
    } catch (err) {
      setRemError(err instanceof Error ? err.message : 'Unable to save reminder.');
    } finally {
      setRemSaving(false);
    }
  };

  const monthExpensesAscending = useMemo(() => {
    return expenses
      .filter((e) => e.monthKey === monthKey)
      .sort((a, b) => {
        if (a.expenseDate !== b.expenseDate) return a.expenseDate.localeCompare(b.expenseDate);
        const aMs = a.createdAt?.toMillis?.() || 0;
        const bMs = b.createdAt?.toMillis?.() || 0;
        if (aMs !== bMs) return aMs - bMs;
        return a.id.localeCompare(b.id);
      });
  }, [expenses, monthKey]);

  // Compute running balance chronologically ascending, then reverse for newest-first display
  const ledgerRows = useMemo(() => {
    let cumulative = 0;
    const withBalance = monthExpensesAscending.map((entry) => {
      cumulative = Math.round((cumulative + entry.amount) * 100) / 100;
      const balanceAfter = Math.round((budgetAmount - cumulative) * 100) / 100;
      return { entry, cumulativeSpent: cumulative, balanceAfter };
    });
    return withBalance.reverse();
  }, [monthExpensesAscending, budgetAmount]);

  const filteredLedgerRows = useMemo(() => {
    if (necessityFilter === 'all') return ledgerRows;
    return ledgerRows.filter((row) => row.entry.necessity === necessityFilter);
  }, [ledgerRows, necessityFilter]);

  const stats = useMemo(() => {
    const totalSpent = Math.round(
      monthExpensesAscending.reduce((s, e) => s + e.amount, 0) * 100
    ) / 100;
    const remaining = Math.round((budgetAmount - totalSpent) * 100) / 100;
    const pctUsed = budgetAmount > 0 ? Math.round((totalSpent / budgetAmount) * 100) : 0;
    const daysRemaining = computeDaysRemaining(monthKey, todayStr);
    const safePerDay =
      remaining > 0 ? Math.round((remaining / daysRemaining) * 100) / 100 : 0;

    let essentialSpent = 0;
    let discretionarySpent = 0;
    const categoryMap = new Map<string, number>();

    for (const item of monthExpensesAscending) {
      if (item.necessity === 'essential') essentialSpent += item.amount;
      else discretionarySpent += item.amount;
      categoryMap.set(item.category, (categoryMap.get(item.category) || 0) + item.amount);
    }

    const topCategories = Array.from(categoryMap.entries())
      .map(([cat, total]) => ({
        category: cat,
        total: Math.round(total * 100) / 100,
        share: totalSpent > 0 ? Math.round((total / totalSpent) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);

    return {
      totalSpent,
      remaining,
      pctUsed,
      daysRemaining,
      safePerDay,
      essentialSpent: Math.round(essentialSpent * 100) / 100,
      discretionarySpent: Math.round(discretionarySpent * 100) / 100,
      topCategories,
    };
  }, [monthExpensesAscending, budgetAmount, monthKey, todayStr]);

  const changeMonth = (delta: number) => {
    const current = monthKeyToDate(monthKey);
    const next = delta > 0 ? addMonths(current, 1) : subMonths(current, 1);
    const nextKey = format(next, 'yyyy-MM');
    setMonthKey(nextKey);
    setExpenseDate(defaultDateForMonth(nextKey, todayStr));
    setEditingBudget(false);
    setBudgetError('');
    setAiError('');
    setConfirmDeleteId(null);
  };

  const openBudgetEditor = () => {
    setBudgetInput(budgetAmount > 0 ? String(budgetAmount) : '');
    setCurrencyInput(currency);
    setCurrencyQuery('');
    setCurrencyMenuOpen(false);
    setBudgetError('');
    setEditingBudget(true);
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(budgetInput);
    if (!Number.isFinite(num) || num < 0) {
      setBudgetError('Enter a valid monthly budget amount.');
      return;
    }
    setSavingBudget(true);
    setBudgetError('');
    try {
      await onSaveBudget(monthKey, num, currencyInput, Boolean(activeBudget));
      setCurrencyMenuOpen(false);
      setEditingBudget(false);
    } catch (err) {
      setBudgetError(err instanceof Error ? err.message : 'Unable to save budget.');
    } finally {
      setSavingBudget(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    const amt = Number(amountInput);
    if (!trimmed) {
      setFormError('Enter what you spent on.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('Enter an amount greater than 0.');
      return;
    }
    setAdding(true);
    setFormError('');
    try {
      const targetDate = expenseDate && expenseDate.slice(0, 7) === monthKey
        ? expenseDate
        : defaultDateForMonth(monthKey, todayStr);
      await onCreateExpense({
        expenseDate: targetDate,
        title: trimmed,
        amount: Math.round(amt * 100) / 100,
        category,
        necessity,
        notes: notes.trim(),
      });
      setTitle('');
      setAmountInput('');
      setNotes('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to add expense.');
    } finally {
      setAdding(false);
    }
  };

  const openEditModal = (entry: ExpenseEntry) => {
    setEditingEntry(entry);
    setEditTitle(entry.title);
    setEditAmount(String(entry.amount));
    setEditCategory(entry.category);
    setEditNecessity(entry.necessity);
    setEditDate(entry.expenseDate);
    setEditNotes(entry.notes);
    setEditError('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    const trimmed = editTitle.trim();
    const amt = Number(editAmount);
    if (!trimmed) {
      setEditError('Description is required.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setEditError('Enter a valid amount greater than 0.');
      return;
    }
    setSavingEdit(true);
    setEditError('');
    try {
      await onUpdateExpense(editingEntry.id, {
        expenseDate: editDate || editingEntry.expenseDate,
        title: trimmed,
        amount: Math.round(amt * 100) / 100,
        category: editCategory,
        necessity: editNecessity,
        notes: editNotes.trim(),
      });
      setEditingEntry(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update expense.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAnalyzeSpending = async () => {
    if (monthExpensesAscending.length === 0) {
      setAiError('Log at least one expense this month before asking AI for advice.');
      return;
    }
    setAiLoading(true);
    setAiError('');
    try {
      const res = await fetch('/api/ai/expense-advice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthKey,
          currency,
          budgetAmount,
          daysRemainingInMonth: stats.daysRemaining,
          expenses: monthExpensesAscending.map((e) => ({
            title: e.title,
            amount: e.amount,
            category: e.category,
            necessity: e.necessity,
            expenseDate: e.expenseDate,
            notes: e.notes,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not analyze expenses.');
      setAdviceByMonth((prev) => ({
        ...prev,
        [monthKey]: data as AIExpenseAdviceResponse,
      }));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI money coach.');
    } finally {
      setAiLoading(false);
    }
  };

  const activeAdvice = adviceByMonth[monthKey] || null;
  const monthLabel = format(monthKeyToDate(monthKey), 'MMMM yyyy');
  const barWidth = Math.min(100, Math.max(0, stats.pctUsed));
  const barColor =
    budgetAmount > 0 && stats.remaining < 0
      ? 'bg-red-600'
      : stats.pctUsed >= 80
        ? 'bg-amber-500'
        : 'bg-[#1E3A5F]';

  return (
    <div className="space-y-6">
      {/* Month switcher & inline budget control */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => changeMonth(-1)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[148px] text-center text-base font-semibold text-slate-900 tabular-nums">
            {monthLabel}
          </span>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => changeMonth(1)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {!editingBudget ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-slate-500 tabular-nums">
              {budgetAmount > 0
                ? `Budget: ${formatCurrency(budgetAmount, currency)} (${activeCurrencyMeta.code} · ${activeCurrencyMeta.name})`
                : `Currency: ${activeCurrencyMeta.code} · ${activeCurrencyMeta.name}`}
            </span>
            <button
              type="button"
              onClick={openBudgetEditor}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Wallet className="h-3.5 w-3.5 text-[#1E3A5F]" />
              <span>{budgetAmount > 0 ? 'Edit Budget & Currency' : 'Set Monthly Budget'}</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSaveBudget} className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div ref={currencyPickerRef} className="relative">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={currencyMenuOpen}
                aria-label="Select currency"
                onClick={() => {
                  setCurrencyMenuOpen((prev) => !prev);
                  setCurrencyQuery('');
                }}
                className="inline-flex min-h-[38px] items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 hover:bg-slate-50 focus:border-[#1E3A5F] focus:outline-none cursor-pointer whitespace-nowrap"
              >
                <span className="tabular-nums">
                  {selectedCurrencyMeta.code}
                  {selectedCurrencyMeta.symbol !== selectedCurrencyMeta.code
                    ? ` (${selectedCurrencyMeta.symbol})`
                    : ''}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              </button>

              {currencyMenuOpen && (
                <div
                  role="listbox"
                  aria-label="All world currencies"
                  className="absolute left-0 sm:left-auto sm:right-0 top-full z-40 mt-1.5 w-[min(19rem,calc(100vw-3rem))] rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden"
                >
                  <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                    <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <input
                      ref={currencySearchInputRef}
                      type="text"
                      value={currencyQuery}
                      onChange={(e) => setCurrencyQuery(e.target.value)}
                      placeholder={`Search ${CURRENCY_OPTIONS.length} currencies...`}
                      className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />
                    {currencyQuery && (
                      <button
                        type="button"
                        aria-label="Clear currency search"
                        onClick={() => setCurrencyQuery('')}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="max-h-64 overflow-y-auto py-1">
                    {filteredCurrencies.length === 0 ? (
                      <p className="px-3 py-4 text-center text-xs text-slate-500">
                        No currencies match &ldquo;{currencyQuery}&rdquo;
                      </p>
                    ) : (
                      filteredCurrencies.map((opt) => {
                        const isSelected = opt.code === currencyInput;
                        return (
                          <button
                            key={opt.code}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              setCurrencyInput(opt.code);
                              setCurrencyMenuOpen(false);
                              setCurrencyQuery('');
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#1E3A5F]/10 text-[#1E3A5F] font-medium'
                                : 'text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-semibold shrink-0 w-9">
                                {opt.code}
                              </span>
                              <span className="truncate">{opt.name}</span>
                            </span>
                            <span className="flex items-center gap-1.5 shrink-0 text-slate-500 tabular-nums">
                              <span>{opt.symbol}</span>
                              {isSelected && <Check className="h-3.5 w-3.5 text-[#1E3A5F]" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
            <input
              type="number"
              step="0.01"
              min="0"
              autoFocus
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              placeholder={`Monthly budget (${selectedCurrencyMeta.symbol})`}
              className="w-40 sm:w-44 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingBudget}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#1E3A5F] px-3.5 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{savingBudget ? 'Saving...' : 'Save'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCurrencyMenuOpen(false);
                setEditingBudget(false);
              }}
              className="min-h-[38px] rounded-lg px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            {budgetError && <span className="w-full text-xs text-red-700">{budgetError}</span>}
          </form>
        )}
      </div>

      {/* 4 Summary Metric Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Monthly Budget</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {formatCurrency(budgetAmount, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">{currency} · {monthLabel}</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Spent</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {formatCurrency(stats.totalSpent, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {monthExpensesAscending.length} {monthExpensesAscending.length === 1 ? 'entry' : 'entries'}
            {budgetAmount > 0 ? ` · ${stats.pctUsed}% used` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Remaining Balance</p>
          <p
            className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${
              budgetAmount > 0 && stats.remaining < 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatCurrency(stats.remaining, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {budgetAmount <= 0
              ? 'Set a budget above'
              : stats.remaining < 0
                ? 'Over budget this month'
                : `${Math.max(0, 100 - stats.pctUsed)}% left`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Safe / Day</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {formatCurrency(stats.safePerDay, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.daysRemaining} {stats.daysRemaining === 1 ? 'day' : 'days'} left in month
          </p>
        </div>
      </div>

      {/* Budget Progress & Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Budget Progress</h2>
            <span className="text-xs font-medium text-slate-600 tabular-nums">
              {budgetAmount > 0
                ? `${formatCurrency(stats.totalSpent, currency)} of ${formatCurrency(budgetAmount, currency)}`
                : 'Add a budget to track remaining balance'}
            </span>
          </div>

          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full transition-all ${barColor}`}
              style={{ width: `${budgetAmount > 0 ? barWidth : 0}%` }}
            />
          </div>

          <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 tabular-nums">
            <div>
              <p className="text-xs text-slate-500">Essential</p>
              <p className="mt-0.5 text-base font-semibold text-slate-900">
                {formatCurrency(stats.essentialSpent, currency)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Optional / Discretionary</p>
              <p className="mt-0.5 text-base font-semibold text-slate-900">
                {formatCurrency(stats.discretionarySpent, currency)}
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Top Categories</h2>
          {stats.topCategories.length === 0 ? (
            <p className="py-4 text-xs text-slate-500">
              Your category breakdown will appear here as you add expenses.
            </p>
          ) : (
            <div className="space-y-2.5">
              {stats.topCategories.map((cat) => (
                <div key={cat.category} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-800 truncate">{cat.category}</span>
                    <span className="font-mono text-slate-600 tabular-nums shrink-0">
                      {formatCurrency(cat.total, currency)} ({cat.share}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full bg-[#1E3A5F]"
                      style={{ width: `${Math.max(4, cat.share)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Quick Add + Ledger on Left, AI Money Coach on Right */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 space-y-6">
          {/* Quick-Add Expense Form */}
          <form
            onSubmit={handleAddExpense}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Add Expense</h2>
              <span className="text-xs text-slate-500">Deducted from balance immediately</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label htmlFor="exp-title" className="sr-only">
                  Description
                </label>
                <input
                  id="exp-title"
                  type="text"
                  maxLength={SCHEMA_LIMITS.expenseTitleMax}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Coffee, Grocery run, Uber ride"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="exp-amount" className="sr-only">
                  Amount
                </label>
                <input
                  id="exp-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder={`Amount (${currency})`}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label htmlFor="exp-cat" className="sr-only">
                  Category
                </label>
                <select
                  id="exp-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setNecessity('essential')}
                    className={`min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer ${
                      necessity === 'essential'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Essential
                  </button>
                  <button
                    type="button"
                    onClick={() => setNecessity('discretionary')}
                    className={`min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer ${
                      necessity === 'discretionary'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Optional
                  </button>
                </div>

                <input
                  type="date"
                  aria-label="Expense date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={adding}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>{adding ? 'Adding...' : 'Add Expense'}</span>
              </button>
            </div>

            <input
              type="text"
              maxLength={SCHEMA_LIMITS.expenseNotesMax}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note (e.g., ordered lunch at work)"
              className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
            />

            {formError && <p className="text-xs text-red-700">{formError}</p>}
          </form>

          {/* Running Deduction Ledger */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Expense Ledger ({filteredLedgerRows.length})
              </h2>
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['all', 'essential', 'discretionary'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setNecessityFilter(mode)}
                    className={`min-h-[30px] rounded-md px-2.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                      necessityFilter === mode
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode === 'discretionary' ? 'Optional' : mode}
                  </button>
                ))}
              </div>
            </div>

            {filteredLedgerRows.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Wallet className="mx-auto h-7 w-7 text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-800">
                  No expenses logged for {monthLabel}.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Add your first entry above to watch your remaining balance update automatically.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredLedgerRows.map(({ entry, balanceAfter }) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {entry.title}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {entry.category}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          · {entry.necessity === 'essential' ? 'Essential' : 'Optional'}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 tabular-nums">
                        <span>
                          {format(new Date(`${entry.expenseDate}T12:00:00`), 'MMM d, yyyy')}
                        </span>
                        {entry.notes && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-xs">{entry.notes}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right tabular-nums">
                        <div className="text-sm font-semibold text-slate-900">
                          −{formatCurrency(entry.amount, currency)}
                        </div>
                        <div
                          className={`text-[11px] font-mono ${
                            budgetAmount > 0 && balanceAfter < 0
                              ? 'text-red-700'
                              : 'text-slate-500'
                          }`}
                        >
                          Bal: {formatCurrency(balanceAfter, currency)}
                        </div>
                      </div>

                      {confirmDeleteId === entry.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            No
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void onDeleteExpense(entry.id);
                              setConfirmDeleteId(null);
                            }}
                            className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Edit ${entry.title}`}
                            onClick={() => openEditModal(entry)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${entry.title}`}
                            onClick={() => setConfirmDeleteId(entry.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* AI Money Coach Panel */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <Sparkles className="h-4 w-4 text-[#1E3A5F]" />
                  <span>AI Money Coach</span>
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  Spots avoidable spending and suggests smarter money habits from your real entries.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleAnalyzeSpending()}
              disabled={aiLoading || monthExpensesAscending.length === 0}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-55 cursor-pointer"
            >
              {aiLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Analyzing spending...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Analyze Spending &amp; Save</span>
                </>
              )}
            </button>

            {aiError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{aiError}</span>
              </div>
            )}

            {activeAdvice ? (
              <div className="space-y-4 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      HEALTH_META[activeAdvice.healthStatus].badgeClass
                    }`}
                  >
                    {HEALTH_META[activeAdvice.healthStatus].label}
                  </span>
                  <span className="text-xs font-medium text-slate-600 tabular-nums">
                    Safe/day: {formatCurrency(activeAdvice.safeDailySpend, currency)}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-700">{activeAdvice.summary}</p>

                <div className="rounded-lg bg-slate-50 px-3.5 py-3 flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-600">
                    Potential monthly savings
                  </span>
                  <span className="text-base font-semibold text-[#1E3A5F] tabular-nums">
                    {formatCurrency(activeAdvice.avoidableTotalEstimate, currency)}
                  </span>
                </div>

                {activeAdvice.avoidableExpenses.length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <TrendingDown className="h-3.5 w-3.5 text-[#1E3A5F]" />
                      <span>Expenses to Avoid or Trim</span>
                    </h3>
                    <div className="space-y-2">
                      {activeAdvice.avoidableExpenses.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-1"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {item.title}
                            </span>
                            <span className="font-mono text-xs font-medium text-red-700 tabular-nums shrink-0">
                              {formatCurrency(item.amount, currency)}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-slate-600">
                            {item.reason}
                          </p>
                          <p className="text-[11px] font-medium text-[#1E3A5F]">
                            Try: {item.alternative}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeAdvice.actionPlan.length > 0 && (
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <h3 className="text-xs font-semibold text-slate-900">Better Money Habits</h3>
                    <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600 list-disc pl-4">
                      {activeAdvice.actionPlan.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-slate-500 border-t border-slate-100 pt-3">
                Once you add a few expenses, tap the button above to uncover leaks, optional spends worth cutting, and a realistic daily spending target.
              </p>
            )}
          </div>

          {/* Bill & Recharge Reminders (also displayed on Main Overview without amounts) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Bell className="h-4 w-4 text-[#1E3A5F]" />
                <span>Bill &amp; Recharge Alerts</span>
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Set recharge, bill, or renewal reminders. Only these alerts appear on your Home summary—no budgets or amounts.
              </p>
            </div>

            <form onSubmit={handleAddReminder} className="space-y-2.5 border-t border-slate-100 pt-3">
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.expenseReminderTitleMax}
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="e.g., Mobile recharge, Wi-Fi bill"
                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Reminder type"
                  value={remKind}
                  onChange={(e) => setRemKind(e.target.value as ExpenseReminderKind)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                >
                  {EXPENSE_REMINDER_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {EXPENSE_REMINDER_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  aria-label="Reminder due date"
                  value={remDueDate}
                  onChange={(e) => setRemDueDate(e.target.value)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <input
                  type="time"
                  aria-label="Reminder time"
                  value={remTime}
                  onChange={(e) => setRemTime(e.target.value)}
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
                <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={remRepeatMonthly}
                    onChange={(e) => setRemRepeatMonthly(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-[#1E3A5F]"
                  />
                  <span>Repeat monthly</span>
                </label>
              </div>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.expenseReminderNotesMax}
                value={remNotes}
                onChange={(e) => setRemNotes(e.target.value)}
                placeholder="Optional note (e.g., 28-day plan)"
                className="w-full min-h-[36px] rounded-lg border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
              />
              {remError && <p className="text-xs text-red-700">{remError}</p>}
              <button
                type="submit"
                disabled={remSaving}
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-55 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[#1E3A5F]" />
                <span>{remSaving ? 'Saving...' : 'Add Alert'}</span>
              </button>
            </form>

            {reminders.length === 0 ? (
              <p className="text-xs text-slate-500 pt-1">No recharge or bill alerts set yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border-t border-slate-100">
                {reminders.map((rem) => {
                  const isDone = rem.status === 'done';
                  const isOverdue = !isDone && rem.dueDate < todayStr;
                  return (
                    <div key={rem.id} className="flex items-start justify-between gap-2 py-2.5">
                      <button
                        type="button"
                        aria-label={isDone ? `Reopen ${rem.title}` : `Mark ${rem.title} paid or done`}
                        onClick={() => void onCompleteReminder(rem)}
                        className="mt-0.5 text-slate-400 hover:text-[#1E3A5F] cursor-pointer shrink-0"
                      >
                        {isDone ? (
                          <CheckCircle2 className="h-4 w-4 text-[#1E3A5F]" />
                        ) : (
                          <Circle className="h-4 w-4" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs font-medium leading-snug ${
                            isDone ? 'text-slate-400 line-through' : 'text-slate-900'
                          }`}
                        >
                          {rem.title}
                        </p>
                        <p className={`text-[11px] tabular-nums ${isOverdue ? 'text-red-700 font-medium' : 'text-slate-500'}`}>
                          {EXPENSE_REMINDER_KIND_LABELS[rem.kind]} ·{' '}
                          {isOverdue ? 'Overdue · ' : ''}
                          {format(new Date(`${rem.dueDate}T12:00:00`), 'MMM d')}
                          {rem.reminderTime ? ` ${rem.reminderTime}` : ''}
                          {rem.repeatMonthly ? ' · Monthly' : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete ${rem.title}`}
                        onClick={() => void onDeleteReminder(rem.id)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Edit Expense Modal */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">Edit Expense</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEditingEntry(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 px-6 py-5">
              <div>
                <label htmlFor="edit-exp-title" className="block text-xs font-medium text-slate-600 mb-1">
                  Description
                </label>
                <input
                  id="edit-exp-title"
                  type="text"
                  maxLength={SCHEMA_LIMITS.expenseTitleMax}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-exp-amount" className="block text-xs font-medium text-slate-600 mb-1">
                    Amount ({currency})
                  </label>
                  <input
                    id="edit-exp-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="edit-exp-date" className="block text-xs font-medium text-slate-600 mb-1">
                    Date
                  </label>
                  <input
                    id="edit-exp-date"
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-exp-cat" className="block text-xs font-medium text-slate-600 mb-1">
                    Category
                  </label>
                  <select
                    id="edit-exp-cat"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as ExpenseCategory)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-exp-nec" className="block text-xs font-medium text-slate-600 mb-1">
                    Type
                  </label>
                  <select
                    id="edit-exp-nec"
                    value={editNecessity}
                    onChange={(e) => setEditNecessity(e.target.value as ExpenseNecessity)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  >
                    <option value="essential">Essential</option>
                    <option value="discretionary">Optional</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="edit-exp-notes" className="block text-xs font-medium text-slate-600 mb-1">
                  Notes
                </label>
                <input
                  id="edit-exp-notes"
                  type="text"
                  maxLength={SCHEMA_LIMITS.expenseNotesMax}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              {editError && <p className="text-xs text-red-700">{editError}</p>}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="min-h-[42px] rounded-lg px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="min-h-[42px] rounded-lg bg-[#1E3A5F] px-5 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
