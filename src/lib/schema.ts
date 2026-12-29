import type { Timestamp } from 'firebase/firestore';

// Synced verbatim with firebase-blueprint.json
export const SCHEMA_LIMITS = {
  ownerIdMax: 128,
  ownerIdPattern: /^[a-zA-Z0-9_\-]+$/,
  displayNameMax: 80,
  datePattern: /^\d{4}-\d{2}-\d{2}$/,
  timeRequiredPattern: /^([01]\d|2[0-3]):[0-5]\d$/,
  timeOptionalPattern: /^$|^([01]\d|2[0-3]):[0-5]\d$/,
  taskTitleMax: 160,
  taskNotesMax: 1000,
  reminderAtMax: 32,
  aiReasonMax: 240,
  diaryTitleMax: 140,
  diaryContentMax: 15000,
  notebookTitleMax: 80,
  notebookSubjectMax: 60,
  notebookDescriptionMax: 240,
  noteTitleMax: 140,
  noteContentMax: 15000,
  noteTagsMax: 8,
  noteTagMaxLen: 32,
  syllabusUnitMax: 80,
  syllabusTitleMax: 180,
  syllabusDetailsMax: 400,
  courseTitleMax: 160,
  courseUrlMax: 400,
  courseSyllabusMax: 8000,
  courseSummaryMax: 600,
  coursePaceNoteMax: 400,
  courseMaterialTitleMax: 160,
  courseMaterialUrlMax: 500,
  moduleTitleMax: 200,
  modulePeriodLabelMax: 60,
  moduleDailyEffortMax: 160,
  moduleTopicsMax: 1000,
  timetableTitleMax: 120,
  timetableNotesMax: 300,
  diaryMessageMax: 4000,
  expenseTitleMax: 140,
  expenseNotesMax: 300,
  expenseReminderTitleMax: 120,
  expenseReminderNotesMax: 240,
  vaultEntityMax: 120,
  vaultUsernameMax: 180,
  vaultWebsiteMax: 400,
  vaultSecretNoteMax: 320,
  vaultCipherMax: 4096,
  vaultTotpCipherMax: 512,
  monthKeyPattern: /^\d{4}-(0[1-9]|1[0-2])$/,
  minMinutes: 5,
  maxMinutes: 480,
  minReminderOffset: 0,
  maxReminderOffset: 1440,
  maxAiRank: 1000,
} as const;

export const POPULAR_CURRENCY_CODES = [
  'USD',
  'INR',
  'EUR',
  'GBP',
  'AED',
  'SAR',
  'PKR',
  'BDT',
  'CAD',
  'AUD',
  'SGD',
  'JPY',
  'CNY',
  'CHF',
  'BRL',
  'MXN',
  'ZAR',
  'KRW',
  'TRY',
  'NGN',
  'IDR',
  'MYR',
  'PHP',
  'THB',
  'VND',
  'EGP',
  'QAR',
  'KWD',
  'OMR',
  'BHD',
  'NPR',
  'LKR',
  'HKD',
  'NZD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'HUF',
  'RON',
  'ILS',
  'CLP',
  'COP',
  'PEN',
  'ARS',
  'KES',
  'GHS',
  'MAD',
  'TWD',
  'UAH',
] as const;

export type CurrencyCode = string;

export interface CurrencyOption {
  code: string;
  name: string;
  symbol: string;
}

function getAllSupportedCurrencyCodes(): string[] {
  try {
    const intlObj = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    if (typeof intlObj.supportedValuesOf === 'function') {
      const codes = intlObj
        .supportedValuesOf('currency')
        .filter((c) => /^[A-Z]{3}$/.test(c));
      if (codes.length > 0) return codes;
    }
  } catch {
    // Fallback below
  }
  return [...POPULAR_CURRENCY_CODES];
}

function resolveCurrencySymbol(code: string): string {
  try {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value || code;
  } catch {
    return code;
  }
}

function buildCurrencyOptions(): CurrencyOption[] {
  const allCodes = Array.from(
    new Set([...POPULAR_CURRENCY_CODES, ...getAllSupportedCurrencyCodes()])
  );
  let displayNames: Intl.DisplayNames | null = null;
  try {
    displayNames = new Intl.DisplayNames(['en'], { type: 'currency' });
  } catch {
    displayNames = null;
  }

  const popularRank = new Map<string, number>();
  POPULAR_CURRENCY_CODES.forEach((code, idx) => popularRank.set(code, idx));

  return allCodes
    .map((code) => ({
      code,
      name: displayNames?.of(code) || code,
      symbol: resolveCurrencySymbol(code),
    }))
    .sort((a, b) => {
      const ra = popularRank.get(a.code);
      const rb = popularRank.get(b.code);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return a.code.localeCompare(b.code);
    });
}

export const CURRENCY_OPTIONS: CurrencyOption[] = buildCurrencyOptions();
export const CURRENCY_CODES: string[] = CURRENCY_OPTIONS.map((c) => c.code);

export const EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Groceries',
  'Transport',
  'Shopping',
  'Bills & Utilities',
  'Rent',
  'Entertainment',
  'Subscriptions',
  'Health',
  'Education',
  'Personal',
  'Other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_NECESSITIES = ['essential', 'discretionary'] as const;
export type ExpenseNecessity = (typeof EXPENSE_NECESSITIES)[number];

export const EXPENSE_REMINDER_KINDS = ['recharge', 'bill', 'subscription', 'other'] as const;
export type ExpenseReminderKind = (typeof EXPENSE_REMINDER_KINDS)[number];

export const EXPENSE_REMINDER_KIND_LABELS: Record<ExpenseReminderKind, string> = {
  recharge: 'Recharge',
  bill: 'Bill',
  subscription: 'Renewal',
  other: 'Alert',
};

export const TIMETABLE_CATEGORIES = [
  'Class',
  'Chore',
  'Work',
  'Study',
  'Health',
  'Meal',
  'Commute',
  'Personal',
] as const;
export type TimetableCategory = (typeof TIMETABLE_CATEGORIES)[number];

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const NOTEBOOK_ACCENTS = ['navy', 'slate', 'sage', 'amber', 'plum', 'teal'] as const;
export type NotebookAccent = (typeof NOTEBOOK_ACCENTS)[number];

export const COURSE_SOURCES = ['youtube', 'syllabus', 'book', 'other'] as const;
export type CourseSourceType = (typeof COURSE_SOURCES)[number];

export const MODULE_STATUSES = ['pending', 'in_progress', 'completed'] as const;
export type ModuleStatus = (typeof MODULE_STATUSES)[number];

export const TASK_PRIORITIES = ['high', 'medium', 'low'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ['pending', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_CATEGORIES = [
  'Work',
  'Personal',
  'Health',
  'Errands',
  'Study',
  'Finance',
] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export const DIARY_MOODS = [
  'Calm',
  'Focused',
  'Grateful',
  'Energized',
  'Tired',
  'Stressed',
  'Reflective',
] as const;
export type DiaryMood = (typeof DIARY_MOODS)[number];

export interface UserProfile {
  ownerId: string;
  displayName: string;
  workStart: string;
  workEnd: string;
  notificationsEnabled: boolean;
  defaultReminderMinutes: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TaskItem {
  id: string;
  ownerId: string;
  title: string;
  notes: string;
  dueDate: string; // YYYY-MM-DD
  dueTime: string; // HH:mm or ""
  reminderAt: string; // ISO string or ""
  priority: TaskPriority;
  status: TaskStatus;
  category: TaskCategory;
  estimatedMinutes: number;
  scheduledStart: string; // HH:mm or ""
  scheduledEnd: string; // HH:mm or ""
  aiReason: string;
  aiRank: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TaskDraft {
  title: string;
  notes: string;
  dueDate: string;
  dueTime: string;
  reminderAt: string;
  priority: TaskPriority;
  category: TaskCategory;
  estimatedMinutes: number;
  scheduledStart: string;
  scheduledEnd: string;
}

export interface DiaryEntry {
  id: string; // YYYY-MM-DD
  ownerId: string;
  entryDate: string; // YYYY-MM-DD
  title: string;
  content: string;
  mood: DiaryMood;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DiaryLockDoc {
  ownerId: string;
  passwordHash: string;
  salt: string;
  iterations: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export const VAULT_CATEGORIES = [
  'Banking',
  'Email',
  'Social',
  'Work',
  'Study',
  'Shopping',
  'Entertainment',
  'Finance',
  'Other',
] as const;
export type VaultCategory = (typeof VAULT_CATEGORIES)[number];

export interface VaultLockDoc {
  ownerId: string;
  passwordHash: string;
  salt: string;
  encryptionSalt: string;
  iterations: number;
  totpEnabled: boolean;
  totpSecretCipher: string;
  totpSecretIv: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface VaultItemDoc {
  id: string;
  ownerId: string;
  entityName: string;
  category: VaultCategory;
  username: string;
  websiteUrl: string;
  passwordCipher: string;
  passwordIv: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface VaultSecretPayload {
  p: string; // Password
  n: string; // Optional encrypted note / hint / PIN
}

export interface Notebook {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  description: string;
  accentColor: NotebookAccent;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NotePage {
  id: string;
  ownerId: string;
  notebookId: string;
  title: string;
  content: string;
  tags: string[];
  isPinned: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SyllabusItem {
  id: string;
  ownerId: string;
  notebookId: string;
  unitLabel: string;
  title: string;
  details: string;
  estimatedMinutes: number;
  sortOrder: number;
  completed: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SyllabusItemDraft {
  unitLabel: string;
  title: string;
  details: string;
  estimatedMinutes: number;
}

export type NoteExplainMode = 'simple' | 'summary' | 'exam' | 'quiz' | 'ask';

export interface NoteExplainResponse {
  headline: string;
  explanation: string;
  keyPoints: string[];
  example: string;
  practiceQuestions: Array<{ question: string; answer: string }>;
}

export interface CourseItem {
  id: string;
  ownerId: string;
  title: string;
  sourceType: CourseSourceType;
  sourceUrl: string;
  rawSyllabus: string;
  totalLessons: number;
  completedLessons: number;
  totalHours: number;
  targetCompletionDate: string;
  hoursPerWeek: number;
  aiSummary: string;
  aiPaceNote: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CourseDraft {
  title: string;
  sourceType: CourseSourceType;
  sourceUrl: string;
  rawSyllabus: string;
  totalLessons: number;
  totalHours: number;
  targetCompletionDate: string;
  hoursPerWeek: number;
}

export interface CourseModule {
  id: string;
  ownerId: string;
  courseId: string;
  title: string;
  periodType: 'day' | 'week' | 'month';
  periodLabel: string;
  periodIndex: number;
  estimatedMinutes: number;
  lessonsCount: number;
  dailyEffort: string;
  topics: string;
  status: ModuleStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CourseNotebookLink {
  id: string; // courseId
  ownerId: string;
  courseId: string;
  notebookId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CourseMaterialKind = 'youtube' | 'web' | 'pdf' | 'doc';

export interface CourseMaterial {
  id: string;
  ownerId: string;
  courseId: string;
  title: string;
  url: string;
  kind: CourseMaterialKind;
  estimatedMinutes: number;
  status: 'pending' | 'completed';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CourseMaterialDraft {
  title: string;
  url: string;
  kind: CourseMaterialKind;
  estimatedMinutes: number;
}

export interface AIMaterialsExtractResponse extends AIYouTubeUnlockResponse {
  materials: CourseMaterialDraft[];
}

export interface AICourseTargetItem {
  periodIndex: number;
  periodLabel: string;
  title: string;
  lessonsCount: number;
  estimatedMinutes: number;
  dailyEffort: string;
  topics: string;
}

export interface AICoursePlanResponse {
  summary: string;
  paceRecommendation: string;
  requiredDailyMinutes: number;
  requiredWeeklyHours: number;
  isRealistic: boolean;
  adjustmentTip: string;
  dailyTargets?: AICourseTargetItem[];
  monthlyTargets: AICourseTargetItem[];
  weeklyTargets: AICourseTargetItem[];
}

export interface AIPrioritizedTask {
  taskId: string;
  rank: number;
  suggestedPriority: TaskPriority;
  reason: string;
}

export interface AIScheduleBlock {
  taskId?: string;
  startTime: string;
  endTime: string;
  title: string;
  type: 'focus' | 'break' | 'buffer';
  note: string;
}

export interface AIPlanResponse {
  summary: string;
  prioritizedTasks: AIPrioritizedTask[];
  scheduleBlocks: AIScheduleBlock[];
  suggestions: string[];
}

export interface AICourseEstimateResponse {
  totalLessons: number;
  totalHours: number;
  averageLessonMinutes: number;
  confidence: 'high' | 'medium' | 'estimated';
  reasoning: string;
}

export interface TimetableBlock {
  id: string;
  ownerId: string;
  title: string;
  category: TimetableCategory;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  durationMinutes: number;
  days: number[]; // 0=Sun..6=Sat
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TimetableBlockDraft {
  title: string;
  category: TimetableCategory;
  startTime: string;
  endTime: string;
  days: number[];
  notes: string;
}

export interface TimetableSettings {
  ownerId: string;
  sleepStart: string; // HH:MM
  sleepEnd: string; // HH:MM
  sleepMinutes: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DiaryMessage {
  id: string;
  ownerId: string;
  entryDate: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt?: Timestamp;
}

export interface ExpenseBudget {
  id: string; // YYYY-MM
  ownerId: string;
  monthKey: string;
  budgetAmount: number;
  currency: CurrencyCode;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ExpenseEntry {
  id: string;
  ownerId: string;
  monthKey: string;
  expenseDate: string; // YYYY-MM-DD
  title: string;
  amount: number;
  category: ExpenseCategory;
  necessity: ExpenseNecessity;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ExpenseDraft {
  expenseDate: string;
  title: string;
  amount: number;
  category: ExpenseCategory;
  necessity: ExpenseNecessity;
  notes: string;
}

export interface ExpenseReminder {
  id: string;
  ownerId: string;
  title: string;
  kind: ExpenseReminderKind;
  dueDate: string; // YYYY-MM-DD
  reminderTime: string; // HH:mm or ""
  repeatMonthly: boolean;
  notes: string;
  status: 'active' | 'done';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ExpenseReminderDraft {
  title: string;
  kind: ExpenseReminderKind;
  dueDate: string;
  reminderTime: string;
  repeatMonthly: boolean;
  notes: string;
}

export interface AIAvoidableExpense {
  title: string;
  category: string;
  amount: number;
  reason: string;
  alternative: string;
}

export interface AIExpenseAdviceResponse {
  summary: string;
  healthStatus: 'on_track' | 'caution' | 'over_budget';
  avoidableTotalEstimate: number;
  safeDailySpend: number;
  avoidableExpenses: AIAvoidableExpense[];
  actionPlan: string[];
}

export interface AIYouTubeUnlockResponse {
  courseTitle: string;
  sourceUrl: string;
  sourceType: CourseSourceType;
  rawSyllabus: string;
  totalLessons: number;
  totalHours: number;
  targetCompletionDate: string;
  hoursPerWeek: number;
  extractionMethod: 'playlist_live' | 'search_grounded' | 'ai_structured';
  extractionNote: string;
  plan: AICoursePlanResponse;
}

export function formatCurrency(amount: number, currency: CurrencyCode): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = /^[A-Z]{3}$/.test(currency || '') ? currency : 'USD';
  try {
    const locale = code === 'INR' ? 'en-IN' : 'en-US';
    const maxFraction =
      code === 'JPY' || code === 'KRW' || code === 'VND' || code === 'IDR' ? 0 : 2;
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
      maximumFractionDigits: maxFraction,
      minimumFractionDigits: safe % 1 === 0 ? 0 : maxFraction,
    }).format(safe);
  } catch {
    return `${code} ${safe.toFixed(2)}`;
  }
}

export function timeToMinutes(hhmm: string): number {
  if (!SCHEMA_LIMITS.timeRequiredPattern.test(hhmm)) return 0;
  const [hh, mm] = hhmm.split(':').map(Number);
  return hh * 60 + mm;
}

export function computeDurationMinutes(startTime: string, endTime: string): number {
  if (
    !SCHEMA_LIMITS.timeRequiredPattern.test(startTime) ||
    !SCHEMA_LIMITS.timeRequiredPattern.test(endTime)
  ) {
    return 0;
  }
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  if (end === start) return 0;
  return end > start ? end - start : 1440 - start + end;
}

export function formatMinutesAsHours(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function computeMergedMinutes(
  intervals: Array<{ startTime: string; endTime: string }>
): number {
  const ranges: Array<[number, number]> = [];
  for (const item of intervals) {
    const start = timeToMinutes(item.startTime);
    const end = timeToMinutes(item.endTime);
    if (start === end) continue;
    if (end > start) {
      ranges.push([start, end]);
    } else {
      ranges.push([start, 1440]);
      if (end > 0) ranges.push([0, end]);
    }
  }
  if (ranges.length === 0) return 0;
  ranges.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [curStart, curEnd] = ranges[0];
  for (let i = 1; i < ranges.length; i += 1) {
    const [nextStart, nextEnd] = ranges[i];
    if (nextStart <= curEnd) {
      curEnd = Math.max(curEnd, nextEnd);
    } else {
      total += curEnd - curStart;
      curStart = nextStart;
      curEnd = nextEnd;
    }
  }
  total += curEnd - curStart;
  return total;
}

export interface ParsedSyllabusEstimate {
  lessonCount: number;
  detectedDurationMinutes: number;
  itemsWithDuration: number;
  estimatedTotalHours: number;
  source: 'exact' | 'mixed' | 'inferred' | 'empty';
}

const DEFAULT_MIN_PER_ITEM: Record<CourseSourceType, number> = {
  youtube: 20,
  syllabus: 45,
  book: 45,
  other: 30,
};

function extractLineDurationMinutes(line: string): number {
  // Match hh:mm:ss or mm:ss timestamps first
  const colonMatch = line.match(/\b(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\b/);
  if (colonMatch) {
    const a = Number(colonMatch[1]);
    const b = Number(colonMatch[2]);
    const c = colonMatch[3] ? Number(colonMatch[3]) : null;
    if (c !== null) {
      return a * 60 + b + c / 60;
    }
    return a + b / 60;
  }

  let total = 0;
  const hourMatch = line.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i);
  if (hourMatch) total += parseFloat(hourMatch[1]) * 60;

  const minMatch = line.match(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b/i);
  if (minMatch) total += parseFloat(minMatch[1]);

  if (total > 0 && total <= 1200) return total;
  return 0;
}

export function parseCourseSyllabus(
  rawSyllabus: string,
  sourceType: CourseSourceType
): ParsedSyllabusEstimate {
  const lines = rawSyllabus
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 2 && !/^(week|month|module|section|part)\s+\d+\s*:?$/i.test(l));

  if (lines.length === 0) {
    return {
      lessonCount: 0,
      detectedDurationMinutes: 0,
      itemsWithDuration: 0,
      estimatedTotalHours: 0,
      source: 'empty',
    };
  }

  let detected = 0;
  let withDuration = 0;
  const fallbackPerItem = DEFAULT_MIN_PER_ITEM[sourceType] || 30;

  for (const line of lines) {
    const mins = extractLineDurationMinutes(line);
    if (mins > 0) {
      detected += mins;
      withDuration += 1;
    }
  }

  const missingCount = lines.length - withDuration;
  const totalMins = detected + missingCount * fallbackPerItem;
  const roundedHours = Math.max(0.5, Math.round((totalMins / 60) * 2) / 2);

  return {
    lessonCount: lines.length,
    detectedDurationMinutes: Math.round(detected),
    itemsWithDuration: withDuration,
    estimatedTotalHours: roundedHours,
    source:
      withDuration === lines.length
        ? 'exact'
        : withDuration > 0
          ? 'mixed'
          : 'inferred',
  };
}

export function clampString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function sanitizeTimeOptional(value: string): string {
  const trimmed = value.trim();
  return SCHEMA_LIMITS.timeOptionalPattern.test(trimmed) ? trimmed : '';
}

export function sanitizeTimeRequired(value: string, fallback: string): string {
  const trimmed = value.trim();
  return SCHEMA_LIMITS.timeRequiredPattern.test(trimmed) ? trimmed : fallback;
}

export function sanitizeDate(value: string, fallback: string): string {
  const trimmed = value.trim();
  return SCHEMA_LIMITS.datePattern.test(trimmed) ? trimmed : fallback;
}

export function clampMinutes(value: number): number {
  if (!Number.isFinite(value)) return 30;
  return Math.max(
    SCHEMA_LIMITS.minMinutes,
    Math.min(SCHEMA_LIMITS.maxMinutes, Math.round(value))
  );
}

export function formatReminderFromDue(
  dueDate: string,
  dueTime: string,
  offsetMinutes: number
): string {
  if (!dueDate || !dueTime || !SCHEMA_LIMITS.timeRequiredPattern.test(dueTime)) {
    return '';
  }
  const localDate = new Date(`${dueDate}T${dueTime}:00`);
  if (Number.isNaN(localDate.getTime())) return '';
  localDate.setMinutes(localDate.getMinutes() - offsetMinutes);
  return localDate.toISOString().slice(0, 19) + 'Z';
}

export function formatReminderDisplay(reminderAt: string): string {
  if (!reminderAt) return '';
  const d = new Date(reminderAt);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function toLocalDateTimeInput(reminderAt: string): string {
  if (!reminderAt) return '';
  const d = new Date(reminderAt);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalDateTimeInput(localStr: string): string {
  if (!localStr) return '';
  const d = new Date(localStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 19) + 'Z';
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}
