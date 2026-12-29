import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { addDays, format, isSameDay, startOfWeek, subDays } from 'date-fns';
import {
  Bell,
  BookMarked,
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  GraduationCap,
  Home,
  KeyRound,
  ListTodo,
  Lock,
  MoreHorizontal,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase';
import {
  addCourseMaterial,
  applyAISchedulePlan,
  batchAddCourseMaterials,
  batchReencryptVault,
  completeExpenseReminder,
  createCourse,
  createExpense,
  createExpenseReminder,
  createNotebook,
  createNotePage,
  createSyllabusItem,
  createTask,
  createTimetableBlock,
  createVaultItem,
  deleteCourseAndModules,
  deleteCourseMaterial,
  deleteDiaryEntry,
  deleteExpense,
  deleteExpenseReminder,
  deleteNotebookAndNotes,
  deleteNotePage,
  deleteSyllabusItem,
  deleteTask,
  deleteTimetableBlock,
  deleteVaultItem,
  ensureUserProfile,
  getDiaryLock,
  getSecurityLock,
  getTimetableSettings,
  getVaultConfig,
  importTimetableBlocks,
  removeCourseNotebookLink,
  removeDiaryLock,
  removeSecurityLock,
  saveCourseRoadmap,
  saveDiaryEntry,
  saveDiaryLock,
  saveExpenseBudget,
  saveSecurityLock,
  saveSyllabusBreakdown,
  saveTimetableSettings,
  saveUserProfilePreferences,
  saveVaultConfig,
  setCourseNotebookLink,
  subscribeCourseLinks,
  subscribeCourseMaterials,
  subscribeCourseModules,
  subscribeCourses,
  subscribeDiaryEntries,
  subscribeExpenseBudgets,
  subscribeExpenseReminders,
  subscribeExpenses,
  subscribeNotebooks,
  subscribeNotes,
  subscribeSyllabusItems,
  subscribeTasks,
  subscribeTimetableBlocks,
  subscribeVaultItems,
  toggleCourseMaterialStatus,
  toggleSyllabusItem,
  toggleTaskStatus,
  updateCourse,
  updateCourseModuleStatus,
  updateExpense,
  updateNotebook,
  updateNotePage,
  updateTask,
  updateTimetableBlock,
  updateVaultItem,
} from './lib/dataService';
import {
  formatReminderDisplay,
  type AICoursePlanResponse,
  type AIMaterialsExtractResponse,
  type AIPlanResponse,
  type AIYouTubeUnlockResponse,
  type CourseDraft,
  type CourseItem,
  type CourseMaterial,
  type CourseMaterialDraft,
  type CourseModule,
  type CourseNotebookLink,
  type CurrencyCode,
  type DiaryEntry,
  type DiaryLockDoc,
  type DiaryMood,
  type ExpenseBudget,
  type ExpenseDraft,
  type ExpenseEntry,
  type ExpenseReminder,
  type ExpenseReminderDraft,
  type ModuleStatus,
  type Notebook,
  type NotebookAccent,
  type NotePage,
  type SyllabusItem,
  type SyllabusItemDraft,
  type TaskDraft,
  type TaskItem,
  type TimetableBlock,
  type TimetableBlockDraft,
  type TimetableSettings,
  type UserProfile,
  type VaultCategory,
  type VaultItemDoc,
  type VaultLockDoc,
} from './lib/schema';
import { useReminderScheduler } from './hooks/useReminderScheduler';
import { AuthGate } from './components/AuthGate';
import { HomeView } from './components/HomeView';
import { MonthCalendar } from './components/MonthCalendar';
import { TaskModal } from './components/TaskModal';
import { AIPlannerPanel } from './components/AIPlannerPanel';
import { DiaryView } from './components/DiaryView';
import { DiaryLockScreen, DiaryPasswordModal } from './components/DiaryLockGate';
import { NotesView } from './components/NotesView';
import { CoursesView } from './components/CoursesView';
import { TimetableView } from './components/TimetableView';
import { ExpensesView } from './components/ExpensesView';
import { PasswordsView } from './components/PasswordsView';
import { RemindersSettingsModal } from './components/RemindersSettingsModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineBanner } from './components/OfflineBanner';

type AppTab = 'home' | 'daily' | 'timetable' | 'calendar' | 'courses' | 'notes' | 'expenses' | 'diary' | 'vault';

const DEFAULT_PROFILE = (uid: string, name: string): UserProfile => ({
  ownerId: uid,
  displayName: name || 'Planner',
  workStart: '09:00',
  workEnd: '18:00',
  notificationsEnabled: false,
  defaultReminderMinutes: 15,
});

function sortTasks(list: TaskItem[]): TaskItem[] {
  const weight = { high: 0, medium: 1, low: 2 };
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    if (a.aiRank > 0 && b.aiRank > 0 && a.aiRank !== b.aiRank) return a.aiRank - b.aiRank;
    if (a.aiRank > 0 && b.aiRank === 0) return -1;
    if (b.aiRank > 0 && a.aiRank === 0) return 1;
    if (a.scheduledStart && b.scheduledStart && a.scheduledStart !== b.scheduledStart) {
      return a.scheduledStart.localeCompare(b.scheduledStart);
    }
    if (a.scheduledStart && !b.scheduledStart) return -1;
    if (!a.scheduledStart && b.scheduledStart) return 1;
    if (weight[a.priority] !== weight[b.priority]) return weight[a.priority] - weight[b.priority];
    if (a.dueTime && b.dueTime) return a.dueTime.localeCompare(b.dueTime);
    return a.title.localeCompare(b.title);
  });
}

export default function App() {
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [justSignedOut, setJustSignedOut] = useState(false);
  const signOutInProgressRef = useRef(false);
  const unsubscribeDataRef = useRef<(() => void) | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[]>([]);
  const [diaryLock, setDiaryLock] = useState<DiaryLockDoc | null>(null);
  const [diaryLockLoaded, setDiaryLockLoaded] = useState(false);
  const [diaryUnlocked, setDiaryUnlocked] = useState(false);
  const [diaryPasswordModalOpen, setDiaryPasswordModalOpen] = useState(false);

  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [notes, setNotes] = useState<NotePage[]>([]);
  const [syllabusItems, setSyllabusItems] = useState<SyllabusItem[]>([]);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [courseModules, setCourseModules] = useState<CourseModule[]>([]);
  const [courseLinks, setCourseLinks] = useState<CourseNotebookLink[]>([]);
  const [courseMaterials, setCourseMaterials] = useState<CourseMaterial[]>([]);
  const [timetableBlocks, setTimetableBlocks] = useState<TimetableBlock[]>([]);
  const [sleepSettings, setSleepSettings] = useState<TimetableSettings | null>(null);

  const [expenseBudgets, setExpenseBudgets] = useState<ExpenseBudget[]>([]);
  const [expenses, setExpenses] = useState<ExpenseEntry[]>([]);
  const [expenseReminders, setExpenseReminders] = useState<ExpenseReminder[]>([]);
  const [expenseLock, setExpenseLock] = useState<DiaryLockDoc | null>(null);
  const [expenseLockLoaded, setExpenseLockLoaded] = useState(false);
  const [expenseUnlocked, setExpenseUnlocked] = useState(false);
  const [expensePasswordModalOpen, setExpensePasswordModalOpen] = useState(false);

  const [vaultLock, setVaultLock] = useState<VaultLockDoc | null>(null);
  const [vaultLockLoaded, setVaultLockLoaded] = useState(false);
  const [vaultItems, setVaultItems] = useState<VaultItemDoc[]>([]);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [vaultCryptoKey, setVaultCryptoKey] = useState<CryptoKey | null>(null);
  const [vaultSecurityModalOpen, setVaultSecurityModalOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);

  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState('');

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [dailySubView, setDailySubView] = useState<'day' | 'upcoming'>('day');
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [visibleMonth, setVisibleMonth] = useState<Date>(() => new Date());
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiPlansByDate, setAiPlansByDate] = useState<Record<string, AIPlanResponse>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showWelcomePreview, setShowWelcomePreview] = useState(false);

  const [quickTitle, setQuickTitle] = useState('');
  const [quickAdding, setQuickAdding] = useState(false);
  const [bannerNotice, setBannerNotice] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setJustSignedOut(false);
        setSigningOut(false);
        signOutInProgressRef.current = false;
      } else {
        if (unsubscribeDataRef.current) {
          unsubscribeDataRef.current();
          unsubscribeDataRef.current = null;
        }
        setProfile(null);
        setTasks([]);
        setDiaryEntries([]);
        setDiaryLock(null);
        setDiaryLockLoaded(false);
        setDiaryUnlocked(false);
        setDiaryPasswordModalOpen(false);
        setNotebooks([]);
        setNotes([]);
        setSyllabusItems([]);
        setCourses([]);
        setCourseModules([]);
        setCourseLinks([]);
        setCourseMaterials([]);
        setTimetableBlocks([]);
        setSleepSettings(null);
        setExpenseBudgets([]);
        setExpenses([]);
        setExpenseReminders([]);
        setExpenseLock(null);
        setExpenseLockLoaded(false);
        setExpenseUnlocked(false);
        setExpensePasswordModalOpen(false);
        setVaultLock(null);
        setVaultLockLoaded(false);
        setVaultItems([]);
        setVaultUnlocked(false);
        setVaultCryptoKey(null);
        setVaultSecurityModalOpen(false);
        setAiPlansByDate({});
        setAiPanelOpen(false);
        setEditingTask(null);
        setTaskModalOpen(false);
        setSettingsOpen(false);
        setMoreSheetOpen(false);
        setShowWelcomePreview(false);
        setQuickTitle('');
        setBannerNotice('');
        setDataError('');
        setActiveTab('home');
        setDataLoading(false);
        if (signOutInProgressRef.current) {
          setJustSignedOut(true);
          signOutInProgressRef.current = false;
        }
        setSigningOut(false);
      }
    });
    return unsub;
  }, []);

  // Automatically re-lock protected sections whenever the user leaves them
  useEffect(() => {
    if (activeTab !== 'diary') {
      setDiaryUnlocked(false);
      setDiaryPasswordModalOpen(false);
    }
    if (activeTab !== 'expenses') {
      setExpenseUnlocked(false);
      setExpensePasswordModalOpen(false);
    }
    if (activeTab !== 'vault') {
      setVaultUnlocked(false);
      setVaultCryptoKey(null);
      setVaultSecurityModalOpen(false);
    }
  }, [activeTab]);

  // Also re-lock when switching browser tabs, minimizing the app, or locking the device screen
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        setDiaryUnlocked(false);
        setDiaryPasswordModalOpen(false);
        setExpenseUnlocked(false);
        setExpensePasswordModalOpen(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  const uid = user?.uid || '';

  useEffect(() => {
    if (!authReady || !uid || signingOut) return;
    let active = true;
    setDataLoading(true);
    setDataError('');
    setDiaryLockLoaded(false);
    setDiaryUnlocked(false);
    setExpenseLockLoaded(false);
    setExpenseUnlocked(false);

    void ensureUserProfile(uid, user?.displayName || 'Planner')
      .then((loaded) => {
        if (active) setProfile(loaded);
      })
      .catch((err) => {
        if (active) setDataError(err instanceof Error ? err.message : 'Unable to load profile.');
      });

    void getDiaryLock(uid)
      .then((lock) => {
        if (!active) return;
        setDiaryLock(lock);
        setDiaryLockLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setDataError(err instanceof Error ? err.message : 'Unable to verify diary lock status.');
        setDiaryLockLoaded(true);
      });

    void getSecurityLock(uid, 'expenseLock')
      .then((lock) => {
        if (!active) return;
        setExpenseLock(lock);
        setExpenseLockLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setDataError(err instanceof Error ? err.message : 'Unable to verify expense lock status.');
        setExpenseLockLoaded(true);
      });

    void getVaultConfig(uid)
      .then((cfg) => {
        if (!active) return;
        setVaultLock(cfg);
        setVaultLockLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setDataError(err instanceof Error ? err.message : 'Unable to verify vault lock status.');
        setVaultLockLoaded(true);
      });

    let tasksLoaded = false;
    let diaryLoaded = false;
    const markReady = () => {
      if (active && tasksLoaded && diaryLoaded) setDataLoading(false);
    };

    const onSubError = (err: Error) => {
      if (active && !signOutInProgressRef.current) setDataError(err.message);
    };

    const unsubTasks = subscribeTasks(
      uid,
      (list) => {
        if (!active) return;
        setTasks(list);
        tasksLoaded = true;
        markReady();
      },
      (err) => {
        onSubError(err);
        tasksLoaded = true;
        markReady();
      }
    );

    const unsubDiary = subscribeDiaryEntries(
      uid,
      (list) => {
        if (!active) return;
        setDiaryEntries(list);
        diaryLoaded = true;
        markReady();
      },
      (err) => {
        onSubError(err);
        diaryLoaded = true;
        markReady();
      }
    );

    void getTimetableSettings(uid)
      .then((settings) => {
        if (active) setSleepSettings(settings);
      })
      .catch((err) => {
        if (active) setDataError(err instanceof Error ? err.message : 'Unable to load sleep schedule.');
      });

    const unsubNotebooks = subscribeNotebooks(uid, (list) => active && setNotebooks(list), onSubError);
    const unsubNotes = subscribeNotes(uid, (list) => active && setNotes(list), onSubError);
    const unsubSyllabus = subscribeSyllabusItems(uid, (list) => active && setSyllabusItems(list), onSubError);
    const unsubCourses = subscribeCourses(uid, (list) => active && setCourses(list), onSubError);
    const unsubModules = subscribeCourseModules(uid, (list) => active && setCourseModules(list), onSubError);
    const unsubCourseLinks = subscribeCourseLinks(uid, (list) => active && setCourseLinks(list), onSubError);
    const unsubCourseMaterials = subscribeCourseMaterials(uid, (list) => active && setCourseMaterials(list), onSubError);
    const unsubTimetable = subscribeTimetableBlocks(uid, (list) => active && setTimetableBlocks(list), onSubError);
    const unsubBudgets = subscribeExpenseBudgets(uid, (list) => active && setExpenseBudgets(list), onSubError);
    const unsubExpenses = subscribeExpenses(uid, (list) => active && setExpenses(list), onSubError);
    const unsubExpenseReminders = subscribeExpenseReminders(
      uid,
      (list) => active && setExpenseReminders(list),
      onSubError
    );
    const unsubVaultItems = subscribeVaultItems(
      uid,
      (list) => active && setVaultItems(list),
      onSubError
    );

    const cleanupSubs = () => {
      active = false;
      unsubTasks();
      unsubDiary();
      unsubNotebooks();
      unsubNotes();
      unsubSyllabus();
      unsubCourses();
      unsubModules();
      unsubCourseLinks();
      unsubCourseMaterials();
      unsubTimetable();
      unsubBudgets();
      unsubExpenses();
      unsubExpenseReminders();
      unsubVaultItems();
    };
    unsubscribeDataRef.current = cleanupSubs;

    return () => {
      cleanupSubs();
      if (unsubscribeDataRef.current === cleanupSubs) {
        unsubscribeDataRef.current = null;
      }
    };
  }, [authReady, uid, user?.displayName, signingOut]);

  const activeProfile = profile || (uid ? DEFAULT_PROFILE(uid, user?.displayName || 'Planner') : null);
  const scheduler = useReminderScheduler(
    tasks,
    Boolean(activeProfile?.notificationsEnabled),
    expenseReminders
  );

  const diaryDateSet = useMemo(
    () => (diaryLock && !diaryUnlocked ? new Set<string>() : new Set(diaryEntries.map((e) => e.entryDate))),
    [diaryEntries, diaryLock, diaryUnlocked]
  );

  const selectedDateObj = useMemo(() => new Date(`${selectedDate}T12:00:00`), [selectedDate]);
  const weekDays = useMemo(() => {
    const start = startOfWeek(selectedDateObj, { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [selectedDateObj]);

  const overdueTasks = useMemo(
    () => sortTasks(tasks.filter((t) => t.status === 'pending' && t.dueDate < todayStr)),
    [tasks, todayStr]
  );

  const dayTasksAll = useMemo(
    () => sortTasks(tasks.filter((t) => t.dueDate === selectedDate)),
    [tasks, selectedDate]
  );

  const visibleDayTasks = useMemo(() => {
    if (statusFilter === 'all') return dayTasksAll;
    return dayTasksAll.filter((t) => t.status === statusFilter);
  }, [dayTasksAll, statusFilter]);

  const pendingForDay = dayTasksAll.filter((t) => t.status === 'pending');
  const completedForDay = dayTasksAll.filter((t) => t.status === 'completed');
  const scheduledDayBlocks = useMemo(
    () =>
      dayTasksAll
        .filter((t) => t.scheduledStart && t.scheduledEnd)
        .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart)),
    [dayTasksAll]
  );

  const planningPool = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const t of overdueTasks) map.set(t.id, t);
    for (const t of dayTasksAll.filter((item) => item.status === 'pending')) map.set(t.id, t);
    return Array.from(map.values());
  }, [overdueTasks, dayTasksAll]);

  const upcomingGrouped = useMemo(() => {
    const pending = tasks
      .filter((t) => t.status === 'pending' && t.dueDate >= todayStr)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.dueTime.localeCompare(b.dueTime));
    const groups = new Map<string, TaskItem[]>();
    for (const task of pending) {
      const list = groups.get(task.dueDate) || [];
      list.push(task);
      groups.set(task.dueDate, list);
    }
    return Array.from(groups.entries());
  }, [tasks, todayStr]);

  const upcomingReminderTasks = useMemo(
    () => tasks.filter((t) => t.status === 'pending' && t.dueDate >= todayStr),
    [tasks, todayStr]
  );

  const showNotice = (msg: string) => {
    setBannerNotice(msg);
    window.setTimeout(() => {
      setBannerNotice((prev) => (prev === msg ? '' : prev));
    }, 3500);
  };

  const handleSelectDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    const parsed = new Date(`${dateStr}T12:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      setVisibleMonth(parsed);
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid || !quickTitle.trim() || quickAdding) return;
    setQuickAdding(true);
    try {
      await createTask(
        uid,
        {
          title: quickTitle.trim(),
          notes: '',
          dueDate: selectedDate,
          dueTime: '',
          reminderAt: '',
          priority: 'medium',
          category: 'Work',
          estimatedMinutes: 30,
          scheduledStart: '',
          scheduledEnd: '',
        },
        todayStr
      );
      setQuickTitle('');
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to add task.');
    } finally {
      setQuickAdding(false);
    }
  };

  const handleSaveTask = async (draft: TaskDraft, taskId?: string) => {
    if (!uid) return;
    if (taskId) {
      await updateTask(uid, taskId, draft, selectedDate);
      showNotice('Task updated.');
    } else {
      await createTask(uid, draft, todayStr);
      showNotice('Task added.');
    }
  };

  const handleToggleTask = async (task: TaskItem) => {
    if (!uid) return;
    await toggleTaskStatus(uid, task.id, task.status);
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!uid) return;
    await deleteTask(uid, taskId);
    showNotice('Task removed.');
  };

  const handleApplyAIPlan = async (plan: AIPlanResponse, sourceTasks: TaskItem[]) => {
    if (!uid) return 0;
    const count = await applyAISchedulePlan(uid, selectedDate, plan, sourceTasks);
    if (count > 0) {
      showNotice(`Updated schedule for ${count} task${count === 1 ? '' : 's'}.`);
    }
    return count;
  };

  const handleSaveDiary = async (
    entryDate: string,
    title: string,
    content: string,
    mood: DiaryMood,
    existsAlready: boolean
  ) => {
    if (!uid) return;
    await saveDiaryEntry(uid, entryDate, title, content, mood, existsAlready);
  };

  const handleDeleteDiary = async (entryDate: string) => {
    if (!uid) return;
    await deleteDiaryEntry(uid, entryDate);
    showNotice('Diary entry deleted.');
  };

  const handleSaveDiaryLock = async (
    hash: string,
    salt: string,
    iterations: number,
    existsAlready: boolean
  ) => {
    if (!uid) return;
    const docData = await saveDiaryLock(uid, hash, salt, iterations, existsAlready);
    setDiaryLock(docData);
    setDiaryUnlocked(true);
    showNotice(existsAlready ? 'Diary password updated.' : 'Diary password enabled.');
  };

  const handleRemoveDiaryLock = async () => {
    if (!uid) return;
    await removeDiaryLock(uid);
    setDiaryLock(null);
    setDiaryUnlocked(true);
    showNotice('Diary password removed.');
  };

  // Notes handlers
  const handleCreateNotebook = async (data: {
    title: string;
    subject: string;
    description: string;
    accentColor: NotebookAccent;
  }) => {
    if (!uid) return '';
    const id = await createNotebook(uid, data);
    showNotice('Notebook created.');
    return id;
  };

  const handleUpdateNotebook = async (
    id: string,
    data: { title: string; subject: string; description: string; accentColor: NotebookAccent }
  ) => {
    if (!uid) return;
    await updateNotebook(uid, id, data);
    showNotice('Notebook updated.');
  };

  const handleDeleteNotebook = async (
    notebookId: string,
    noteIds: string[],
    syllabusItemIds: string[] = []
  ) => {
    if (!uid) return;
    await deleteNotebookAndNotes(uid, notebookId, noteIds, syllabusItemIds);
    showNotice('Notebook deleted.');
  };

  const handleCreateNote = async (
    notebookId: string,
    initial?: { title?: string; content?: string; tags?: string[] }
  ) => {
    if (!uid) return '';
    return createNotePage(
      uid,
      notebookId,
      initial?.title || '',
      initial?.content || '',
      initial?.tags || []
    );
  };

  const handleUpdateNote = async (
    noteId: string,
    updates: Partial<Pick<NotePage, 'notebookId' | 'title' | 'content' | 'tags' | 'isPinned'>>
  ) => {
    if (!uid) return;
    await updateNotePage(uid, noteId, updates);
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!uid) return;
    await deleteNotePage(uid, noteId);
    showNotice('Page deleted.');
  };

  const handleToggleSyllabusItem = async (item: SyllabusItem) => {
    if (!uid) return;
    await toggleSyllabusItem(uid, item.id, !item.completed);
  };

  const handleAddSyllabusItem = async (
    notebookId: string,
    draft: SyllabusItemDraft,
    sortOrder: number
  ) => {
    if (!uid) return;
    await createSyllabusItem(uid, notebookId, draft, sortOrder);
    showNotice('Topic added to syllabus.');
  };

  const handleDeleteSyllabusItem = async (itemId: string) => {
    if (!uid) return;
    await deleteSyllabusItem(uid, itemId);
  };

  const handleSaveSyllabusBreakdown = async (
    notebookId: string,
    items: SyllabusItemDraft[],
    replaceIds: string[],
    startOrder: number
  ) => {
    if (!uid) return 0;
    const count = await saveSyllabusBreakdown(uid, notebookId, items, replaceIds, startOrder);
    showNotice(`Saved ${count} syllabus topic${count === 1 ? '' : 's'}.`);
    return count;
  };

  // Courses handlers
  const handleCreateCourse = async (draft: CourseDraft) => {
    if (!uid) return '';
    const id = await createCourse(uid, draft, todayStr);
    showNotice('Course added.');
    return id;
  };

  const handleUpdateCourse = async (
    courseId: string,
    draft: Partial<CourseDraft> & { completedLessons?: number }
  ) => {
    if (!uid) return;
    await updateCourse(uid, courseId, draft, todayStr);
  };

  const handleDeleteCourse = async (
    courseId: string,
    moduleIds: string[],
    materialIds: string[] = [],
    hasLink = false
  ) => {
    if (!uid) return;
    await deleteCourseAndModules(uid, courseId, moduleIds, materialIds, hasLink);
    showNotice('Course removed.');
  };

  const handleSaveRoadmap = async (
    courseId: string,
    oldModuleIds: string[],
    plan: AICoursePlanResponse
  ) => {
    if (!uid) return;
    await saveCourseRoadmap(uid, courseId, oldModuleIds, plan);
    showNotice('Study roadmap saved.');
  };

  const handleCreateCourseFromYouTube = async (data: AIYouTubeUnlockResponse) => {
    if (!uid) return '';
    const id = await createCourse(
      uid,
      {
        title: data.courseTitle,
        sourceType: 'youtube',
        sourceUrl: data.sourceUrl,
        rawSyllabus: data.rawSyllabus,
        totalLessons: data.totalLessons,
        totalHours: data.totalHours,
        targetCompletionDate: data.targetCompletionDate,
        hoursPerWeek: data.hoursPerWeek,
      },
      todayStr
    );
    await saveCourseRoadmap(uid, id, [], data.plan);
    showNotice('YouTube playlist unlocked with daily targets.');
    return id;
  };

  const handleCreateCourseFromMaterials = async (data: AIMaterialsExtractResponse) => {
    if (!uid) return '';
    const id = await createCourse(
      uid,
      {
        title: data.courseTitle,
        sourceType: data.sourceType,
        sourceUrl: data.sourceUrl,
        rawSyllabus: data.rawSyllabus,
        totalLessons: data.totalLessons,
        totalHours: data.totalHours,
        targetCompletionDate: data.targetCompletionDate,
        hoursPerWeek: data.hoursPerWeek,
      },
      todayStr
    );
    await batchAddCourseMaterials(uid, id, data.materials);
    await saveCourseRoadmap(uid, id, [], data.plan);
    showNotice('Study links distributed into daily targets.');
    return id;
  };

  const handleDistributeMaterialsIntoCourse = async (
    courseId: string,
    oldModuleIds: string[],
    existingMaterialUrls: string[],
    result: AIMaterialsExtractResponse
  ) => {
    if (!uid) return;
    const existingSet = new Set(existingMaterialUrls);
    const freshMats = result.materials.filter((m) => !existingSet.has(m.url));
    if (freshMats.length > 0) {
      await batchAddCourseMaterials(uid, courseId, freshMats);
    }
    await updateCourse(
      uid,
      courseId,
      {
        rawSyllabus: result.rawSyllabus,
        totalLessons: result.totalLessons,
        totalHours: result.totalHours,
        targetCompletionDate: result.targetCompletionDate,
        hoursPerWeek: result.hoursPerWeek,
      },
      todayStr
    );
    await saveCourseRoadmap(uid, courseId, oldModuleIds, result.plan);
    showNotice('Updated course roadmap from your study links.');
  };

  const handleLinkNotebookToCourse = async (courseId: string, notebookId: string) => {
    if (!uid) return;
    const existsAlready = courseLinks.some((l) => l.courseId === courseId);
    await setCourseNotebookLink(uid, courseId, notebookId, existsAlready);
    showNotice('Notebook connected to course.');
  };

  const handleUnlinkNotebookFromCourse = async (courseId: string) => {
    if (!uid) return;
    await removeCourseNotebookLink(uid, courseId);
    showNotice('Notebook disconnected (your notes stay safe in Notes).');
  };

  const handleCreateNotebookForCourse = async (
    courseId: string,
    data: { title: string; subject: string; description: string; accentColor: NotebookAccent }
  ) => {
    if (!uid) return '';
    const nbId = await createNotebook(uid, data);
    const existsAlready = courseLinks.some((l) => l.courseId === courseId);
    await setCourseNotebookLink(uid, courseId, nbId, existsAlready);
    showNotice('Created and connected course notebook.');
    return nbId;
  };

  const handleAddCourseMaterial = async (courseId: string, draft: CourseMaterialDraft) => {
    if (!uid) return;
    await addCourseMaterial(uid, courseId, draft);
    showNotice('Resource link saved.');
  };

  const handleToggleCourseMaterial = async (material: CourseMaterial) => {
    if (!uid) return;
    await toggleCourseMaterialStatus(
      uid,
      material.id,
      material.status === 'completed' ? 'pending' : 'completed'
    );
  };

  const handleDeleteCourseMaterial = async (materialId: string) => {
    if (!uid) return;
    await deleteCourseMaterial(uid, materialId);
    showNotice('Resource link removed.');
  };

  const handleToggleModuleStatus = async (moduleId: string, nextStatus: ModuleStatus) => {
    if (!uid) return;
    await updateCourseModuleStatus(uid, moduleId, nextStatus);
  };

  const handleAddCourseTargetToTasks = async (courseTitle: string, mod: CourseModule) => {
    if (!uid) return;
    await createTask(
      uid,
      {
        title: `${courseTitle}: ${mod.title}`.slice(0, 160),
        notes: `${mod.periodLabel}${mod.dailyEffort ? ` · ${mod.dailyEffort}` : ''}\n${mod.topics}`.slice(0, 1000),
        dueDate: selectedDate,
        dueTime: '',
        reminderAt: '',
        priority: 'medium',
        category: 'Study',
        estimatedMinutes: Math.min(480, Math.max(15, Math.round(mod.estimatedMinutes / 5))),
        scheduledStart: '',
        scheduledEnd: '',
      },
      todayStr
    );
    showNotice('Added study target to your tasks.');
  };

  const handleSavePreferences = async (updates: {
    displayName: string;
    workStart: string;
    workEnd: string;
    notificationsEnabled: boolean;
    defaultReminderMinutes: number;
  }) => {
    if (!uid) return;
    await saveUserProfilePreferences(uid, updates);
    setProfile((prev) => (prev ? { ...prev, ...updates } : { ownerId: uid, ...updates }));
    showNotice('Preferences saved.');
  };

  // Timetable handlers
  const handleSaveSleep = async (sleepStart: string, sleepEnd: string, existsAlready: boolean) => {
    if (!uid) return;
    const saved = await saveTimetableSettings(uid, sleepStart, sleepEnd, existsAlready);
    setSleepSettings(saved);
    showNotice('Sleep schedule saved.');
  };

  const handleCreateTimetableBlock = async (draft: TimetableBlockDraft) => {
    if (!uid) return '';
    const id = await createTimetableBlock(uid, draft);
    showNotice('Timetable slot added.');
    return id;
  };

  const handleUpdateTimetableBlock = async (blockId: string, draft: TimetableBlockDraft) => {
    if (!uid) return;
    await updateTimetableBlock(uid, blockId, draft);
    showNotice('Timetable slot updated.');
  };

  const handleDeleteTimetableBlock = async (blockId: string) => {
    if (!uid) return;
    await deleteTimetableBlock(uid, blockId);
    showNotice('Timetable slot deleted.');
  };

  const handleImportTimetableBlocks = async (
    drafts: TimetableBlockDraft[],
    replaceIds: string[]
  ) => {
    if (!uid) return 0;
    const count = await importTimetableBlocks(uid, drafts, replaceIds);
    showNotice(
      replaceIds.length > 0
        ? `Integrated ${count} slot${count === 1 ? '' : 's'} (replaced ${replaceIds.length}).`
        : `Integrated ${count} timetable slot${count === 1 ? '' : 's'}.`
    );
    return count;
  };

  // Expense Tracker handlers & independent lock
  const handleSaveExpenseLock = async (
    hash: string,
    salt: string,
    iterations: number,
    existsAlready: boolean
  ) => {
    if (!uid) return;
    const docData = await saveSecurityLock(
      uid,
      'expenseLock',
      hash,
      salt,
      iterations,
      existsAlready
    );
    setExpenseLock(docData);
    setExpenseUnlocked(true);
    showNotice(existsAlready ? 'Expense password updated.' : 'Expense password enabled.');
  };

  const handleRemoveExpenseLock = async () => {
    if (!uid) return;
    await removeSecurityLock(uid, 'expenseLock');
    setExpenseLock(null);
    setExpenseUnlocked(true);
    showNotice('Expense password removed.');
  };

  const handleSaveExpenseBudget = async (
    monthKey: string,
    budgetAmount: number,
    currency: CurrencyCode,
    existsAlready: boolean
  ) => {
    if (!uid) return;
    await saveExpenseBudget(uid, monthKey, budgetAmount, currency, existsAlready);
    showNotice('Monthly budget saved.');
  };

  const handleCreateExpense = async (draft: ExpenseDraft) => {
    if (!uid) return '';
    const id = await createExpense(uid, draft, todayStr);
    showNotice('Expense added.');
    return id;
  };

  const handleUpdateExpense = async (expenseId: string, draft: ExpenseDraft) => {
    if (!uid) return;
    await updateExpense(uid, expenseId, draft, todayStr);
    showNotice('Expense updated.');
  };

  const handleDeleteExpense = async (expenseId: string) => {
    if (!uid) return;
    await deleteExpense(uid, expenseId);
    showNotice('Expense removed.');
  };

  const handleCreateExpenseReminder = async (draft: ExpenseReminderDraft) => {
    if (!uid) return '';
    const id = await createExpenseReminder(uid, draft, todayStr);
    showNotice('Alert saved.');
    return id;
  };

  const handleCompleteExpenseReminder = async (reminder: ExpenseReminder) => {
    if (!uid) return;
    const outcome = await completeExpenseReminder(uid, reminder);
    showNotice(outcome === 'advanced' ? 'Alert moved to next month.' : 'Alert updated.');
  };

  const handleDeleteExpenseReminder = async (reminderId: string) => {
    if (!uid) return;
    await deleteExpenseReminder(uid, reminderId);
    showNotice('Alert removed.');
  };

  const handleQuickAddTodayTask = async (title: string) => {
    if (!uid) return;
    await createTask(
      uid,
      {
        title,
        notes: '',
        dueDate: todayStr,
        dueTime: '',
        reminderAt: '',
        priority: 'medium',
        category: 'Work',
        estimatedMinutes: 30,
        scheduledStart: '',
        scheduledEnd: '',
      },
      todayStr
    );
    showNotice('Task added for today.');
  };

  const selectedDayTimetableBlocks = useMemo(() => {
    const weekday = selectedDateObj.getDay();
    return timetableBlocks.filter((b) => Array.isArray(b.days) && b.days.includes(weekday));
  }, [timetableBlocks, selectedDateObj]);

  const allPendingTasks = useMemo(
    () => sortTasks(tasks.filter((t) => t.status === 'pending')),
    [tasks]
  );

  const todayPendingTasks = useMemo(
    () => tasks.filter((t) => t.dueDate === todayStr && t.status === 'pending'),
    [tasks, todayStr]
  );

  const handleSignOut = async () => {
    if (signOutInProgressRef.current) return;
    signOutInProgressRef.current = true;
    setSigningOut(true);
    setSettingsOpen(false);
    setMoreSheetOpen(false);
    setShowWelcomePreview(false);
    setDiaryUnlocked(false);
    setDiaryPasswordModalOpen(false);
    setExpenseUnlocked(false);
    setExpensePasswordModalOpen(false);
    setVaultUnlocked(false);
    setVaultCryptoKey(null);
    setVaultSecurityModalOpen(false);
    setDataError('');
    setBannerNotice('');

    // Unsubscribe live Firestore listeners before revoking auth to avoid mid-logout permission errors
    if (unsubscribeDataRef.current) {
      unsubscribeDataRef.current();
      unsubscribeDataRef.current = null;
    }

    try {
      await signOut(auth);
    } catch (err) {
      signOutInProgressRef.current = false;
      setSigningOut(false);
      setDataError(err instanceof Error ? err.message : 'Unable to sign out right now.');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F9FB]">
        <p className="text-sm text-slate-500">Loading Daybook...</p>
      </div>
    );
  }

  if (signingOut) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#F8F9FB] px-6 text-center">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-[#1E3A5F]" aria-hidden="true" />
        <p className="text-sm font-medium text-slate-700">Signing out safely...</p>
        <p className="text-xs text-slate-500">Clearing your locked session and preferences</p>
      </div>
    );
  }

  if (!user) {
    return <AuthGate justSignedOut={justSignedOut} />;
  }

  if (showWelcomePreview) {
    return (
      <AuthGate
        isSignedInPreview
        onBackToApp={() => setShowWelcomePreview(false)}
      />
    );
  }

  const navItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'daily', label: 'Daily', icon: ListTodo },
    { id: 'timetable', label: 'Timetable', icon: Clock },
    { id: 'calendar', label: 'Calendar', icon: CalendarIcon },
    { id: 'courses', label: 'Courses', icon: GraduationCap },
    { id: 'notes', label: 'Notes', icon: BookMarked },
    { id: 'expenses', label: 'Expenses', icon: Wallet },
    { id: 'diary', label: 'Diary', icon: BookOpen },
    { id: 'vault', label: 'Vault', icon: ShieldCheck },
  ];

  const renderTaskRow = (task: TaskItem, showDate = false) => {
    const isCompleted = task.status === 'completed';
    const isOverdue = !isCompleted && task.dueDate < todayStr;
    const reminderLabel = formatReminderDisplay(task.reminderAt);

    return (
      <div
        key={task.id}
        className="group flex items-start gap-3 px-4 py-3.5 hover:bg-slate-50/90 transition-colors"
      >
        <button
          type="button"
          aria-label={isCompleted ? `Mark "${task.title}" pending` : `Complete "${task.title}"`}
          onClick={() => void handleToggleTask(task)}
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-[#1E3A5F] transition-colors cursor-pointer"
        >
          {isCompleted ? (
            <CheckCircle2 className="h-5 w-5 text-[#1E3A5F]" />
          ) : (
            <Circle className="h-5 w-5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setEditingTask(task);
            setTaskModalOpen(true);
          }}
          className="min-w-0 flex-1 text-left cursor-pointer"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span
              className={`text-sm font-medium leading-snug ${
                isCompleted ? 'text-slate-400 line-through' : 'text-slate-900'
              }`}
            >
              {task.aiRank > 0 && !isCompleted && (
                <span className="mr-2 font-mono text-xs text-slate-400 tabular-nums">
                  {String(task.aiRank).padStart(2, '0')}
                </span>
              )}
              {task.title}
            </span>
            {task.scheduledStart && task.scheduledEnd && (
              <span className="font-mono text-xs text-[#1E3A5F] tabular-nums shrink-0">
                {task.scheduledStart}–{task.scheduledEnd}
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span
              className={
                isCompleted
                  ? 'text-slate-400'
                  : task.priority === 'high'
                    ? 'font-medium text-red-700'
                    : task.priority === 'medium'
                      ? 'text-amber-700'
                      : 'text-slate-500'
              }
            >
              {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)} priority
            </span>
            <span aria-hidden="true">·</span>
            <span>{task.category}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{task.estimatedMinutes}m</span>
            {(showDate || isOverdue) && (
              <>
                <span aria-hidden="true">·</span>
                <span className={`tabular-nums ${isOverdue ? 'font-medium text-red-700' : ''}`}>
                  {isOverdue ? 'Overdue · ' : ''}
                  {format(new Date(`${task.dueDate}T12:00:00`), 'MMM d')}
                </span>
              </>
            )}
            {task.dueTime && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Due {task.dueTime}</span>
              </>
            )}
            {reminderLabel && !isCompleted && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums text-slate-600">
                  <Bell className="h-3 w-3" />
                  {reminderLabel}
                </span>
              </>
            )}
          </div>

          {task.aiReason && !isCompleted && (
            <p className="mt-1 text-xs leading-relaxed text-slate-500">{task.aiReason}</p>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-slate-900 pb-24 md:pb-12">
      {/* Top Bar Contract: Brand — 5 single-word nav links — 1 primary action */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 md:h-16 max-w-7xl items-center justify-between gap-4 lg:gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('home');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Daybook
          </a>

          <nav className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-[#1E3A5F]" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingTask(null);
                setTaskModalOpen(true);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs sm:text-sm font-medium text-white hover:bg-[#162D4A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>New Task</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-6 md:pt-8">
        {/* Contextual Workspace Toolbar */}
        {(activeTab === 'daily' || activeTab === 'calendar') && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                  {activeTab === 'calendar'
                    ? 'Calendar'
                    : dailySubView === 'upcoming'
                      ? 'Upcoming'
                      : selectedDate === todayStr
                        ? 'Today'
                        : format(selectedDateObj, 'EEEE')}
                </h1>
                <span className="text-sm text-slate-500 tabular-nums">
                  {activeTab === 'daily' && dailySubView === 'upcoming'
                    ? `${upcomingReminderTasks.length} pending`
                    : format(selectedDateObj, 'MMMM d, yyyy')}
                </span>
              </div>

              {activeTab === 'daily' && (
                <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
                  <button
                    type="button"
                    onClick={() => setDailySubView('day')}
                    className={`min-h-[30px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      dailySubView === 'day'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Day View
                  </button>
                  <button
                    type="button"
                    onClick={() => setDailySubView('upcoming')}
                    className={`min-h-[30px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      dailySubView === 'upcoming'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Upcoming
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => setAiPanelOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="h-4 w-4 text-[#1E3A5F]" />
                <span>Plan My Day</span>
              </button>
              <button
                type="button"
                aria-label="Reminders and preferences"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {(activeTab === 'timetable' || activeTab === 'courses' || activeTab === 'notes') && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                {activeTab === 'timetable'
                  ? 'Daily Timetable'
                  : activeTab === 'courses'
                    ? 'Courses & Playlists'
                    : 'Subject Notebooks'}
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                {activeTab === 'timetable'
                  ? 'Track classes, chores, and sleep hours to see your true remaining free time.'
                  : activeTab === 'courses'
                    ? 'Auto-calculate course length and split playlists into realistic targets.'
                    : 'Keep structured study and reference notes separated by subject.'}
              </p>
            </div>
            <button
              type="button"
              aria-label="Reminders and preferences"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        )}

        {activeTab === 'expenses' && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Monthly Expenses
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                Password-protected budget tracker with running balance and smart savings advice.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {expenseLock && expenseUnlocked && (
                <button
                  type="button"
                  onClick={() => setExpenseUnlocked(false)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <Lock className="h-4 w-4 text-[#1E3A5F]" />
                  <span>Lock Expenses</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setExpensePasswordModalOpen(true)}
                disabled={Boolean(expenseLock && !expenseUnlocked)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="h-4 w-4 text-[#1E3A5F]" />
                <span>{expenseLock ? 'Expense Password' : 'Set Password'}</span>
              </button>
              <button
                type="button"
                aria-label="Reminders and preferences"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'diary' && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Personal Diary
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                Private reflections kept separate from your tasks and notebooks.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {diaryLock && diaryUnlocked && (
                <button
                  type="button"
                  onClick={() => setDiaryUnlocked(false)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <Lock className="h-4 w-4 text-[#1E3A5F]" />
                  <span>Lock Diary</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setDiaryPasswordModalOpen(true)}
                disabled={Boolean(diaryLock && !diaryUnlocked)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="h-4 w-4 text-[#1E3A5F]" />
                <span>{diaryLock ? 'Diary Password' : 'Set Password'}</span>
              </button>
              <button
                type="button"
                aria-label="Reminders and preferences"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'vault' && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Password Vault
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                Multi-layer encrypted passwords with optional mobile phone OTP and eye hide/view.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {vaultLock && vaultUnlocked && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setVaultUnlocked(false);
                      setVaultCryptoKey(null);
                      setVaultSecurityModalOpen(false);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <Lock className="h-4 w-4 text-[#1E3A5F]" />
                    <span>Lock Vault</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVaultSecurityModalOpen(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <ShieldCheck className="h-4 w-4 text-[#1E3A5F]" />
                    <span>Security &amp; OTP</span>
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="Reminders and preferences"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {dataError && (
          <div className="mb-6 flex items-start justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <span>{dataError}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setDataError('')}
              className="text-red-700 hover:text-red-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {dataLoading ? (
          <div className="space-y-4">
            <div className="h-12 rounded-xl bg-slate-200/70 animate-pulse" />
            <div className="h-48 rounded-xl bg-slate-200/70 animate-pulse" />
          </div>
        ) : activeTab === 'home' ? (
          <HomeView
            displayName={activeProfile?.displayName || 'Planner'}
            todayStr={todayStr}
            tasks={tasks}
            courses={courses}
            courseModules={courseModules}
            timetableBlocks={timetableBlocks}
            sleepSettings={sleepSettings}
            expenseReminders={expenseReminders}
            onToggleTask={handleToggleTask}
            onEditTask={(task) => {
              setEditingTask(task);
              setTaskModalOpen(true);
            }}
            onQuickAddTask={handleQuickAddTodayTask}
            onToggleModuleStatus={handleToggleModuleStatus}
            onAddTargetToTasks={handleAddCourseTargetToTasks}
            onCompleteExpenseReminder={handleCompleteExpenseReminder}
            onOpenAIPlanner={() => {
              handleSelectDate(todayStr);
              setAiPanelOpen(true);
            }}
            onNavigate={(tab) => setActiveTab(tab)}
          />
        ) : activeTab === 'daily' && dailySubView === 'day' ? (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Left Sidebar: Mini Month Calendar + Day Summary */}
            <aside className="hidden lg:block lg:col-span-4 xl:col-span-3 space-y-6">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <MonthCalendar
                  selectedDate={selectedDate}
                  visibleMonth={visibleMonth}
                  onChangeMonth={setVisibleMonth}
                  onSelectDate={handleSelectDate}
                  tasks={tasks}
                  diaryDates={diaryDateSet}
                  variant="sidebar"
                />
              </div>

              {activeProfile && (
                <div className="space-y-3 border-t border-slate-200 pt-5 px-1">
                  <h2 className="text-xs font-medium text-slate-500">Day summary</h2>
                  <div className="grid grid-cols-2 gap-4 tabular-nums">
                    <div>
                      <div className="text-2xl font-semibold text-slate-900">
                        {pendingForDay.length}
                      </div>
                      <div className="text-xs text-slate-500">Remaining</div>
                    </div>
                    <div>
                      <div className="text-2xl font-semibold text-slate-900">
                        {completedForDay.length}
                      </div>
                      <div className="text-xs text-slate-500">Completed</div>
                    </div>
                  </div>
                  <div className="pt-2 flex items-center justify-between text-xs text-slate-600">
                    <span>Reminders</span>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                    >
                      {activeProfile.notificationsEnabled && scheduler.permission === 'granted'
                        ? 'Active'
                        : 'Configure'}
                    </button>
                  </div>
                </div>
              )}
            </aside>

            {/* Primary Day Column */}
            <div className="lg:col-span-8 xl:col-span-9 space-y-6">
              {/* Mobile / Tablet horizontal week strip */}
              <div className="lg:hidden">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-600">
                    {format(selectedDateObj, 'MMMM yyyy')}
                  </span>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => handleSelectDate(format(subDays(selectedDateObj, 7), 'yyyy-MM-dd'))}
                      className="px-2 py-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectDate(todayStr)}
                      className="px-2 py-1 font-medium text-[#1E3A5F] cursor-pointer"
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectDate(format(addDays(selectedDateObj, 7), 'yyyy-MM-dd'))}
                      className="px-2 py-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {weekDays.map((day) => {
                    const ds = format(day, 'yyyy-MM-dd');
                    const active = isSameDay(day, selectedDateObj);
                    const hasPending = tasks.some((t) => t.dueDate === ds && t.status === 'pending');
                    return (
                      <button
                        key={ds}
                        type="button"
                        onClick={() => handleSelectDate(ds)}
                        className={`flex min-h-[56px] flex-col items-center justify-center rounded-xl text-xs transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1E3A5F] text-white'
                            : ds === todayStr
                              ? 'bg-slate-200/80 text-slate-900'
                              : 'bg-white border border-slate-200 text-slate-700'
                        }`}
                      >
                        <span className={active ? 'text-slate-200' : 'text-slate-500'}>
                          {format(day, 'EEE').slice(0, 1)}
                        </span>
                        <span className="mt-0.5 text-sm font-semibold tabular-nums">
                          {format(day, 'd')}
                        </span>
                        <span className="mt-0.5 h-1">
                          {hasPending && (
                            <span
                              className={`block h-1 w-1 rounded-full ${
                                active ? 'bg-white' : 'bg-[#1E3A5F]'
                              }`}
                            />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {overdueTasks.length > 0 && selectedDate === todayStr && (
                <section className="rounded-xl border border-red-200 bg-white overflow-hidden">
                  <div className="flex items-center justify-between border-b border-red-100 bg-red-50/70 px-4 py-3">
                    <h2 className="text-xs font-semibold text-red-900 tabular-nums">
                      Overdue ({overdueTasks.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setAiPanelOpen(true)}
                      className="text-xs font-medium text-red-800 hover:underline cursor-pointer"
                    >
                      Reprioritize with AI
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {overdueTasks.map((t) => renderTaskRow(t, true))}
                  </div>
                </section>
              )}

              <form onSubmit={handleQuickAdd} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={160}
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  placeholder={`Add a task for ${selectedDate === todayStr ? 'today' : format(selectedDateObj, 'MMM d')}...`}
                  className="flex-1 min-h-[46px] rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
                <button
                  type="submit"
                  disabled={!quickTitle.trim() || quickAdding}
                  className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Add
                </button>
              </form>

              <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    {(['all', 'pending', 'completed'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setStatusFilter(mode)}
                        className={`min-h-[32px] rounded-md px-3 text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                          statusFilter === mode
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {pendingForDay.reduce((sum, t) => sum + t.estimatedMinutes, 0)} min planned
                  </span>
                </div>

                {visibleDayTasks.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <p className="text-sm font-medium text-slate-800">
                      {dayTasksAll.length === 0
                        ? `Nothing scheduled for ${selectedDate === todayStr ? 'today' : format(selectedDateObj, 'MMMM d')}.`
                        : 'No tasks match this filter.'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Add a task above or click New Task to set a deadline and reminder.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {visibleDayTasks.map((t) => renderTaskRow(t, false))}
                  </div>
                )}
              </section>

              {scheduledDayBlocks.length > 0 && (
                <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                    <h2 className="text-sm font-semibold text-slate-900">Time-Blocked Schedule</h2>
                    <button
                      type="button"
                      onClick={() => setAiPanelOpen(true)}
                      className="text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                    >
                      Adjust plan
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {scheduledDayBlocks.map((block) => (
                      <button
                        key={block.id}
                        type="button"
                        onClick={() => {
                          setEditingTask(block);
                          setTaskModalOpen(true);
                        }}
                        className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <span className="w-28 shrink-0 font-mono text-xs text-slate-600 tabular-nums">
                          {block.scheduledStart} – {block.scheduledEnd}
                        </span>
                        <span
                          className={`min-w-0 flex-1 truncate text-sm ${
                            block.status === 'completed'
                              ? 'text-slate-400 line-through'
                              : 'font-medium text-slate-900'
                          }`}
                        >
                          {block.title}
                        </span>
                        <span className="hidden sm:inline text-xs text-slate-500">
                          {block.category}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        ) : activeTab === 'daily' && dailySubView === 'upcoming' ? (
          <div className="space-y-6">
            {overdueTasks.length > 0 && (
              <section className="rounded-xl border border-red-200 bg-white overflow-hidden">
                <div className="border-b border-red-100 bg-red-50/70 px-5 py-3">
                  <h2 className="text-xs font-semibold text-red-900 tabular-nums">
                    Overdue ({overdueTasks.length})
                  </h2>
                </div>
                <div className="divide-y divide-slate-100">
                  {overdueTasks.map((t) => renderTaskRow(t, true))}
                </div>
              </section>
            )}

            {upcomingGrouped.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">All caught up.</p>
                <p className="mt-1 text-xs text-slate-500">
                  Create a task with a deadline and reminder to see it lined up here.
                </p>
              </div>
            ) : (
              upcomingGrouped.map(([dateStr, items]) => (
                <section
                  key={dateStr}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/60 px-5 py-3">
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectDate(dateStr);
                        setDailySubView('day');
                      }}
                      className="text-sm font-semibold text-slate-900 hover:text-[#1E3A5F] cursor-pointer"
                    >
                      {dateStr === todayStr
                        ? `Today · ${format(new Date(`${dateStr}T12:00:00`), 'MMM d')}`
                        : format(new Date(`${dateStr}T12:00:00`), 'EEEE, MMMM d')}
                    </button>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {items.length} {items.length === 1 ? 'task' : 'tasks'}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {sortTasks(items).map((t) => renderTaskRow(t, false))}
                  </div>
                </section>
              ))
            )}
          </div>
        ) : activeTab === 'calendar' ? (
          <div className="space-y-6">
            <MonthCalendar
              selectedDate={selectedDate}
              visibleMonth={visibleMonth}
              onChangeMonth={setVisibleMonth}
              onSelectDate={handleSelectDate}
              tasks={tasks}
              diaryDates={diaryDateSet}
              variant="full"
            />
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  {format(selectedDateObj, 'EEEE, MMMM d')}
                </h2>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('diary')}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    {diaryDateSet.has(selectedDate) ? 'Open diary entry' : 'Write diary entry'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTask(null);
                      setTaskModalOpen(true);
                    }}
                    className="text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                  >
                    Add task on this day
                  </button>
                </div>
              </div>
              {dayTasksAll.length === 0 ? (
                <p className="px-5 py-8 text-sm text-slate-500 text-center">
                  No tasks scheduled on this date.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {dayTasksAll.map((t) => renderTaskRow(t, false))}
                </div>
              )}
            </section>
          </div>
        ) : activeTab === 'timetable' ? (
          <TimetableView
            blocks={timetableBlocks}
            sleepSettings={sleepSettings}
            todayPendingTasks={todayPendingTasks}
            onSaveSleep={handleSaveSleep}
            onCreateBlock={handleCreateTimetableBlock}
            onUpdateBlock={handleUpdateTimetableBlock}
            onDeleteBlock={handleDeleteTimetableBlock}
            onImportBlocks={handleImportTimetableBlocks}
          />
        ) : activeTab === 'courses' ? (
          <CoursesView
            courses={courses}
            modules={courseModules}
            notebooks={notebooks}
            notes={notes}
            courseLinks={courseLinks}
            courseMaterials={courseMaterials}
            todayStr={todayStr}
            onCreateCourse={handleCreateCourse}
            onUpdateCourse={handleUpdateCourse}
            onDeleteCourse={handleDeleteCourse}
            onSaveRoadmap={handleSaveRoadmap}
            onToggleModuleStatus={handleToggleModuleStatus}
            onAddTargetToTasks={handleAddCourseTargetToTasks}
            onCreateCourseFromYouTube={handleCreateCourseFromYouTube}
            onCreateCourseFromMaterials={handleCreateCourseFromMaterials}
            onDistributeMaterialsIntoCourse={handleDistributeMaterialsIntoCourse}
            onLinkNotebook={handleLinkNotebookToCourse}
            onUnlinkNotebook={handleUnlinkNotebookFromCourse}
            onCreateNotebookForCourse={handleCreateNotebookForCourse}
            onCreateNote={handleCreateNote}
            onUpdateNote={handleUpdateNote}
            onDeleteNote={handleDeleteNote}
            onAddCourseMaterial={handleAddCourseMaterial}
            onToggleCourseMaterial={handleToggleCourseMaterial}
            onDeleteCourseMaterial={handleDeleteCourseMaterial}
          />
        ) : activeTab === 'notes' ? (
          <NotesView
            notebooks={notebooks}
            notes={notes}
            syllabusItems={syllabusItems}
            onCreateNotebook={handleCreateNotebook}
            onUpdateNotebook={handleUpdateNotebook}
            onDeleteNotebook={handleDeleteNotebook}
            onCreateNote={handleCreateNote}
            onUpdateNote={handleUpdateNote}
            onDeleteNote={handleDeleteNote}
            onToggleSyllabusItem={handleToggleSyllabusItem}
            onAddSyllabusItem={handleAddSyllabusItem}
            onDeleteSyllabusItem={handleDeleteSyllabusItem}
            onSaveSyllabusBreakdown={handleSaveSyllabusBreakdown}
          />
        ) : activeTab === 'expenses' ? (
          !expenseLockLoaded ? (
            <div className="h-64 rounded-xl bg-slate-200/70 animate-pulse" />
          ) : expenseLock && !expenseUnlocked ? (
            <DiaryLockScreen
              lockDoc={expenseLock}
              onUnlock={() => setExpenseUnlocked(true)}
              onResetLock={handleRemoveExpenseLock}
              heading="Your expense tracker is locked"
              subtitle="Enter your expense password to view budgets, balances, and spending insights."
              buttonLabel="Unlock Expenses"
              forgotLabel="Forgot expense password?"
              resetNote="Because you are signed in with your verified Google account, you can remove this device lock and set a new password. Your budget and expense entries remain safe."
              inputId="expense-unlock-pw"
            />
          ) : (
            <ExpensesView
              budgets={expenseBudgets}
              expenses={expenses}
              reminders={expenseReminders}
              todayStr={todayStr}
              onSaveBudget={handleSaveExpenseBudget}
              onCreateExpense={handleCreateExpense}
              onUpdateExpense={handleUpdateExpense}
              onDeleteExpense={handleDeleteExpense}
              onCreateReminder={handleCreateExpenseReminder}
              onCompleteReminder={handleCompleteExpenseReminder}
              onDeleteReminder={handleDeleteExpenseReminder}
            />
          )
        ) : activeTab === 'vault' ? (
          <PasswordsView
            userEmail={user.email || ''}
            lockDoc={vaultLock}
            lockLoaded={vaultLockLoaded}
            rawItems={vaultItems}
            isUnlocked={vaultUnlocked}
            cryptoKey={vaultCryptoKey}
            securityModalOpen={vaultSecurityModalOpen}
            onCloseSecurityModal={() => setVaultSecurityModalOpen(false)}
            onOpenSecurityModal={() => setVaultSecurityModalOpen(true)}
            onSetupLock={async (config, key) => {
              const saved = await saveVaultConfig(uid, config, false);
              setVaultLock(saved);
              setVaultCryptoKey(key);
              setVaultUnlocked(true);
            }}
            onUnlock={(key) => {
              setVaultCryptoKey(key);
              setVaultUnlocked(true);
            }}
            onUpdateConfig={async (nextConfig) => {
              const saved = await saveVaultConfig(uid, nextConfig, true);
              setVaultLock(saved);
            }}
            onRotateMasterPassword={async (nextConfig, nextKey, reencryptedItems) => {
              const saved = await batchReencryptVault(uid, nextConfig, reencryptedItems);
              setVaultLock(saved);
              setVaultCryptoKey(nextKey);
            }}
            onCreateItem={async (draft) => {
              await createVaultItem(uid, draft);
            }}
            onUpdateItem={async (itemId, draft) => {
              await updateVaultItem(uid, itemId, draft);
            }}
            onDeleteItem={async (itemId) => {
              await deleteVaultItem(uid, itemId);
            }}
          />
        ) : !diaryLockLoaded ? (
          <div className="h-64 rounded-xl bg-slate-200/70 animate-pulse" />
        ) : diaryLock && !diaryUnlocked ? (
          <DiaryLockScreen
            lockDoc={diaryLock}
            onUnlock={() => setDiaryUnlocked(true)}
            onResetLock={handleRemoveDiaryLock}
          />
        ) : (
          <DiaryView
            uid={uid}
            entries={diaryEntries}
            selectedDate={selectedDate}
            onSelectDate={handleSelectDate}
            onSave={handleSaveDiary}
            onDelete={handleDeleteDiary}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (5 comfortable slots + More sheet) */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {[
            { id: 'home' as AppTab, label: 'Home', icon: Home },
            { id: 'daily' as AppTab, label: 'Daily', icon: ListTodo },
            { id: 'courses' as AppTab, label: 'Courses', icon: GraduationCap },
            { id: 'expenses' as AppTab, label: 'Expenses', icon: Wallet },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMoreSheetOpen(false);
                }}
                className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-[#1E3A5F]' : 'text-slate-500'
                }`}
              >
                <Icon className="h-[19px] w-[19px]" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreSheetOpen((prev) => !prev)}
            className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors cursor-pointer ${
              moreSheetOpen ||
              activeTab === 'timetable' ||
              activeTab === 'calendar' ||
              activeTab === 'notes' ||
              activeTab === 'diary' ||
              activeTab === 'vault'
                ? 'text-[#1E3A5F]'
                : 'text-slate-500'
            }`}
          >
            <MoreHorizontal className="h-[19px] w-[19px]" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile More Bottom Sheet */}
      {moreSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-slate-900/35 backdrop-blur-[1px] md:hidden"
          onClick={() => setMoreSheetOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-slate-200 bg-white px-5 pb-8 pt-4 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">More Sections</span>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMoreSheetOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {[
              { id: 'timetable' as AppTab, label: 'Daily Timetable', desc: 'Classes, chores & free time', icon: Clock },
              { id: 'calendar' as AppTab, label: 'Calendar', desc: 'Month overview and due dates', icon: CalendarIcon },
              { id: 'notes' as AppTab, label: 'Subject Notes', desc: 'Organized notebooks by topic', icon: BookMarked },
              { id: 'diary' as AppTab, label: 'Personal Diary', desc: 'Password-locked journal & companion', icon: BookOpen },
              { id: 'vault' as AppTab, label: 'Password Vault', desc: 'Encrypted passwords & mobile OTP', icon: ShieldCheck },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMoreSheetOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left transition-colors cursor-pointer ${
                    active ? 'bg-slate-100 text-[#1E3A5F]' : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <div>
                    <div className="text-sm font-medium">{item.label}</div>
                    <div className="text-xs text-slate-500">{item.desc}</div>
                  </div>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setMoreSheetOpen(false);
                setSettingsOpen(true);
              }}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer border-t border-slate-100 mt-1 pt-4"
            >
              <Settings className="h-5 w-5 shrink-0 text-slate-600" />
              <div>
                <div className="text-sm font-medium">Preferences &amp; Reminders</div>
                <div className="text-xs text-slate-500">Notifications, work hours, and account</div>
              </div>
            </button>
            <div className="px-4 pt-2">
              <PWAInstallButton fullWidth />
            </div>
          </div>
        </div>
      )}

      {/* Live Reminder Toast Alerts */}
      {scheduler.activeToasts.length > 0 && (
        <div className="fixed right-4 top-20 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2">
          {scheduler.activeToasts.map((toast) => (
            <div
              key={toast.id}
              className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <Bell className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A5F]" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">{toast.title}</p>
                <p className="mt-0.5 text-xs text-slate-600">{toast.body}</p>
              </div>
              <button
                type="button"
                aria-label="Dismiss reminder"
                onClick={() => scheduler.dismissToast(toast.id)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Subtle transient confirmation toast */}
      {bannerNotice && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-40 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-sm">
          <Check className="h-3.5 w-3.5" />
          <span>{bannerNotice}</span>
        </div>
      )}

      <OfflineBanner />

      <TaskModal
        isOpen={taskModalOpen}
        initialDate={selectedDate}
        editingTask={editingTask}
        defaultReminderMinutes={activeProfile?.defaultReminderMinutes ?? 15}
        onClose={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
        }}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
      />

      <AIPlannerPanel
        isOpen={aiPanelOpen}
        selectedDate={selectedDate}
        tasksForPlanning={planningPool}
        allPendingTasks={allPendingTasks}
        workStart={activeProfile?.workStart || '09:00'}
        workEnd={activeProfile?.workEnd || '18:00'}
        sleepStart={sleepSettings?.sleepStart}
        sleepEnd={sleepSettings?.sleepEnd}
        timetableBlocks={selectedDayTimetableBlocks}
        plan={aiPlansByDate[selectedDate] || null}
        onPlanGenerated={(nextPlan) =>
          setAiPlansByDate((prev) =>
            nextPlan ? { ...prev, [selectedDate]: nextPlan } : prev
          )
        }
        onApplyPlan={handleApplyAIPlan}
        onAddNewTask={() => {
          setEditingTask(null);
          setTaskModalOpen(true);
        }}
        onClose={() => setAiPanelOpen(false)}
      />

      <DiaryPasswordModal
        isOpen={diaryPasswordModalOpen}
        existingLock={diaryLock}
        onClose={() => setDiaryPasswordModalOpen(false)}
        onSaveLock={handleSaveDiaryLock}
        onRemoveLock={handleRemoveDiaryLock}
      />

      <DiaryPasswordModal
        isOpen={expensePasswordModalOpen}
        existingLock={expenseLock}
        onClose={() => setExpensePasswordModalOpen(false)}
        onSaveLock={handleSaveExpenseLock}
        onRemoveLock={handleRemoveExpenseLock}
        existingTitle="Expense Password Settings"
        createTitle="Protect Expenses with Password"
        securityNote="Stored as a separate salted PBKDF2 hash—independent from your diary lock. Your expense tracker locks automatically every time you leave it, switch away, reload, or tap Lock Expenses."
      />

      {activeProfile && (
        <RemindersSettingsModal
          isOpen={settingsOpen}
          userEmail={user.email || ''}
          profile={activeProfile}
          permission={scheduler.permission}
          upcomingTasks={upcomingReminderTasks}
          onClose={() => setSettingsOpen(false)}
          onRequestPermission={scheduler.requestPermission}
          onTestNotification={scheduler.sendTestNotification}
          onSavePreferences={handleSavePreferences}
          onSignOut={handleSignOut}
          signingOut={signingOut}
          onOpenWelcome={() => {
            setSettingsOpen(false);
            setShowWelcomePreview(true);
          }}
        />
      )}
    </div>
  );
}
