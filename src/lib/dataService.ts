import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  clampMinutes,
  clampString,
  computeDurationMinutes,
  sanitizeDate,
  sanitizeTimeOptional,
  sanitizeTimeRequired,
  SCHEMA_LIMITS,
  type AICoursePlanResponse,
  type AIPlanResponse,
  type CourseDraft,
  type CourseItem,
  type CourseMaterial,
  type CourseMaterialDraft,
  type CourseModule,
  type CourseNotebookLink,
  type DiaryEntry,
  type DiaryLockDoc,
  type DiaryMessage,
  type DiaryMood,
  type CurrencyCode,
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
  type TaskPriority,
  type TaskStatus,
  type TimetableBlock,
  type TimetableBlockDraft,
  type TimetableSettings,
  type UserProfile,
  type VaultCategory,
  type VaultItemDoc,
  type VaultLockDoc,
} from './schema';

function makeTaskId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `task_${ts}_${rand}`;
}

export async function ensureUserProfile(
  uid: string,
  displayName: string
): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const fresh: UserProfile = {
      ownerId: uid,
      displayName: clampString(displayName || 'Planner', SCHEMA_LIMITS.displayNameMax),
      workStart: '09:00',
      workEnd: '18:00',
      notificationsEnabled: false,
      defaultReminderMinutes: 15,
    };
    await setDoc(ref, {
      ...fresh,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return fresh;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserProfilePreferences(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      'displayName' | 'workStart' | 'workEnd' | 'notificationsEnabled' | 'defaultReminderMinutes'
    >
  >
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.displayName !== undefined) {
      payload.displayName = clampString(updates.displayName, SCHEMA_LIMITS.displayNameMax);
    }
    if (updates.workStart !== undefined) {
      payload.workStart = sanitizeTimeRequired(updates.workStart, '09:00');
    }
    if (updates.workEnd !== undefined) {
      payload.workEnd = sanitizeTimeRequired(updates.workEnd, '18:00');
    }
    if (updates.notificationsEnabled !== undefined) {
      payload.notificationsEnabled = Boolean(updates.notificationsEnabled);
    }
    if (updates.defaultReminderMinutes !== undefined) {
      const clamped = Math.max(
        SCHEMA_LIMITS.minReminderOffset,
        Math.min(SCHEMA_LIMITS.maxReminderOffset, Math.round(updates.defaultReminderMinutes))
      );
      payload.defaultReminderMinutes = clamped;
    }
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeTasks(
  uid: string,
  onData: (tasks: TaskItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/tasks`;
  const q = query(
    collection(db, 'users', uid, 'tasks'),
    where('ownerId', '==', uid),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: TaskItem[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TaskItem, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function createTask(uid: string, draft: TaskDraft, todayStr: string): Promise<string> {
  const id = makeTaskId();
  const path = `users/${uid}/tasks/${id}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.taskTitleMax);
    if (!title) throw new Error('Task title is required.');

    await setDoc(doc(db, 'users', uid, 'tasks', id), {
      ownerId: uid,
      title,
      notes: clampString(draft.notes, SCHEMA_LIMITS.taskNotesMax),
      dueDate: sanitizeDate(draft.dueDate, todayStr),
      dueTime: sanitizeTimeOptional(draft.dueTime),
      reminderAt: clampString(draft.reminderAt, SCHEMA_LIMITS.reminderAtMax),
      priority: draft.priority,
      status: 'pending' as TaskStatus,
      category: draft.category,
      estimatedMinutes: clampMinutes(draft.estimatedMinutes),
      scheduledStart: sanitizeTimeOptional(draft.scheduledStart),
      scheduledEnd: sanitizeTimeOptional(draft.scheduledEnd),
      aiReason: '',
      aiRank: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTask(
  uid: string,
  taskId: string,
  draft: Partial<TaskDraft> & {
    status?: TaskStatus;
    aiReason?: string;
    aiRank?: number;
  },
  fallbackDate: string
): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (draft.title !== undefined) {
      payload.title = clampString(draft.title, SCHEMA_LIMITS.taskTitleMax) || 'Untitled task';
    }
    if (draft.notes !== undefined) {
      payload.notes = clampString(draft.notes, SCHEMA_LIMITS.taskNotesMax);
    }
    if (draft.dueDate !== undefined) {
      payload.dueDate = sanitizeDate(draft.dueDate, fallbackDate);
    }
    if (draft.dueTime !== undefined) {
      payload.dueTime = sanitizeTimeOptional(draft.dueTime);
    }
    if (draft.reminderAt !== undefined) {
      payload.reminderAt = clampString(draft.reminderAt, SCHEMA_LIMITS.reminderAtMax);
    }
    if (draft.priority !== undefined) {
      payload.priority = draft.priority;
    }
    if (draft.category !== undefined) {
      payload.category = draft.category;
    }
    if (draft.estimatedMinutes !== undefined) {
      payload.estimatedMinutes = clampMinutes(draft.estimatedMinutes);
    }
    if (draft.scheduledStart !== undefined) {
      payload.scheduledStart = sanitizeTimeOptional(draft.scheduledStart);
    }
    if (draft.scheduledEnd !== undefined) {
      payload.scheduledEnd = sanitizeTimeOptional(draft.scheduledEnd);
    }
    if (draft.status !== undefined) {
      payload.status = draft.status;
    }
    if (draft.aiReason !== undefined) {
      payload.aiReason = clampString(draft.aiReason, SCHEMA_LIMITS.aiReasonMax);
    }
    if (draft.aiRank !== undefined) {
      payload.aiRank = Math.max(0, Math.min(SCHEMA_LIMITS.maxAiRank, Math.round(draft.aiRank)));
    }
    await updateDoc(doc(db, 'users', uid, 'tasks', taskId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleTaskStatus(
  uid: string,
  taskId: string,
  currentStatus: TaskStatus
): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'tasks', taskId), {
      status: currentStatus === 'completed' ? 'pending' : 'completed',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTask(uid: string, taskId: string): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'tasks', taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function applyAISchedulePlan(
  uid: string,
  selectedDate: string,
  plan: AIPlanResponse,
  existingTasks: TaskItem[]
): Promise<number> {
  const taskById = new Map<string, TaskItem>();
  for (const t of existingTasks) {
    taskById.set(t.id.trim(), t);
  }

  const blockByTask = new Map<string, { start: string; end: string }>();
  for (const block of Array.isArray(plan.scheduleBlocks) ? plan.scheduleBlocks : []) {
    const id = typeof block.taskId === 'string' ? block.taskId.trim() : '';
    if (id && taskById.has(id)) {
      const start = sanitizeTimeOptional(block.startTime);
      const end = sanitizeTimeOptional(block.endTime);
      if (start && end) {
        blockByTask.set(id, { start, end });
      }
    }
  }

  const safeDate = sanitizeDate(selectedDate, selectedDate);
  const path = `users/${uid}/tasks`;
  try {
    const batch = writeBatch(db);
    const updatedIds = new Set<string>();
    let updatedCount = 0;

    for (const item of Array.isArray(plan.prioritizedTasks) ? plan.prioritizedTasks : []) {
      const id = typeof item.taskId === 'string' ? item.taskId.trim() : '';
      const existing = taskById.get(id);
      if (!existing || updatedIds.has(id)) continue;

      const rawPriority = String(item.suggestedPriority || '').toLowerCase();
      const safePriority: TaskPriority =
        rawPriority === 'high' || rawPriority === 'medium' || rawPriority === 'low'
          ? rawPriority
          : existing.priority;

      const slot = blockByTask.get(id);
      const ref = doc(db, 'users', uid, 'tasks', id);
      const patch: Record<string, unknown> = {
        priority: safePriority,
        aiRank: Math.max(0, Math.min(SCHEMA_LIMITS.maxAiRank, Math.round(Number(item.rank) || 0))),
        aiReason: clampString(String(item.reason || ''), SCHEMA_LIMITS.aiReasonMax),
        updatedAt: serverTimestamp(),
      };
      if (slot && slot.start && slot.end) {
        patch.dueDate = safeDate;
        patch.scheduledStart = slot.start;
        patch.scheduledEnd = slot.end;
      }
      batch.update(ref, patch);
      updatedIds.add(id);
      updatedCount += 1;
    }

    // Also schedule any valid task present in scheduleBlocks but missing from prioritizedTasks
    for (const [id, slot] of blockByTask.entries()) {
      if (updatedIds.has(id)) continue;
      const ref = doc(db, 'users', uid, 'tasks', id);
      batch.update(ref, {
        dueDate: safeDate,
        scheduledStart: slot.start,
        scheduledEnd: slot.end,
        updatedAt: serverTimestamp(),
      });
      updatedIds.add(id);
      updatedCount += 1;
    }

    if (updatedCount > 0) {
      await batch.commit();
    }
    return updatedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Diary ---
export function subscribeDiaryEntries(
  uid: string,
  onData: (entries: DiaryEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/diary`;
  const q = query(
    collection(db, 'users', uid, 'diary'),
    where('ownerId', '==', uid),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: DiaryEntry[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DiaryEntry, 'id'>),
        }))
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function saveDiaryEntry(
  uid: string,
  entryDate: string,
  title: string,
  content: string,
  mood: DiaryMood,
  existsAlready: boolean
): Promise<void> {
  const path = `users/${uid}/diary/${entryDate}`;
  try {
    const ref = doc(db, 'users', uid, 'diary', entryDate);
    const safeTitle = clampString(title, SCHEMA_LIMITS.diaryTitleMax);
    const safeContent = content.slice(0, SCHEMA_LIMITS.diaryContentMax);

    if (existsAlready) {
      await updateDoc(ref, {
        title: safeTitle,
        content: safeContent,
        mood,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        entryDate,
        title: safeTitle,
        content: safeContent,
        mood,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDiaryEntry(uid: string, entryDate: string): Promise<void> {
  const path = `users/${uid}/diary/${entryDate}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'diary', entryDate));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Diary Companion Messages ---
export function subscribeDiaryMessages(
  uid: string,
  entryDate: string,
  onData: (messages: DiaryMessage[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/diary/${entryDate}/messages`;
  const q = query(
    collection(db, 'users', uid, 'diary', entryDate, 'messages'),
    where('ownerId', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: DiaryMessage[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DiaryMessage, 'id'>),
        }))
        .sort((a, b) => {
          const aMs = a.createdAt?.toMillis?.() || 0;
          const bMs = b.createdAt?.toMillis?.() || 0;
          if (aMs !== bMs) return aMs - bMs;
          return a.id.localeCompare(b.id);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function addDiaryMessage(
  uid: string,
  entryDate: string,
  role: 'user' | 'assistant',
  text: string
): Promise<string> {
  const id = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${uid}/diary/${entryDate}/messages/${id}`;
  try {
    const safeText = clampString(text, SCHEMA_LIMITS.diaryMessageMax);
    if (!safeText) throw new Error('Message text is required.');
    await setDoc(doc(db, 'users', uid, 'diary', entryDate, 'messages', id), {
      ownerId: uid,
      entryDate,
      role,
      text: safeText,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearDiaryMessages(
  uid: string,
  entryDate: string,
  messageIds: string[]
): Promise<void> {
  if (messageIds.length === 0) return;
  const path = `users/${uid}/diary/${entryDate}/messages`;
  try {
    const batch = writeBatch(db);
    for (const mid of messageIds.slice(0, 100)) {
      batch.delete(doc(db, 'users', uid, 'diary', entryDate, 'messages', mid));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Timetable Sleep Settings & Daily Blocks ---
export async function getTimetableSettings(uid: string): Promise<TimetableSettings | null> {
  const path = `users/${uid}/settings/timetable`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'timetable'));
    return snap.exists() ? (snap.data() as TimetableSettings) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveTimetableSettings(
  uid: string,
  sleepStart: string,
  sleepEnd: string,
  existsAlready: boolean
): Promise<TimetableSettings> {
  const path = `users/${uid}/settings/timetable`;
  try {
    const safeStart = sanitizeTimeRequired(sleepStart, '23:00');
    const safeEnd = sanitizeTimeRequired(sleepEnd, '07:00');
    const rawMins = computeDurationMinutes(safeStart, safeEnd);
    const sleepMinutes = Math.max(60, Math.min(960, rawMins || 480));
    const ref = doc(db, 'users', uid, 'settings', 'timetable');
    if (existsAlready) {
      await updateDoc(ref, {
        sleepStart: safeStart,
        sleepEnd: safeEnd,
        sleepMinutes,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        sleepStart: safeStart,
        sleepEnd: safeEnd,
        sleepMinutes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ownerId: uid,
      sleepStart: safeStart,
      sleepEnd: safeEnd,
      sleepMinutes,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeTimetableBlocks(
  uid: string,
  onData: (blocks: TimetableBlock[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/timetable`;
  const q = query(
    collection(db, 'users', uid, 'timetable'),
    where('ownerId', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: TimetableBlock[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TimetableBlock, 'id'>),
        }))
        .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

function sanitizeWeekdays(days: number[]): number[] {
  const unique = Array.from(
    new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  ).sort((a, b) => a - b);
  return unique.length > 0 ? unique.slice(0, 7) : [1, 2, 3, 4, 5];
}

export async function createTimetableBlock(
  uid: string,
  draft: TimetableBlockDraft
): Promise<string> {
  const id = makeEntityId('tt');
  const path = `users/${uid}/timetable/${id}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.timetableTitleMax);
    if (!title) throw new Error('Activity title is required.');
    const startTime = sanitizeTimeRequired(draft.startTime, '09:00');
    const endTime = sanitizeTimeRequired(draft.endTime, '10:00');
    const durationMinutes = Math.max(
      5,
      Math.min(1440, computeDurationMinutes(startTime, endTime) || 60)
    );
    await setDoc(doc(db, 'users', uid, 'timetable', id), {
      ownerId: uid,
      title,
      category: draft.category,
      startTime,
      endTime,
      durationMinutes,
      days: sanitizeWeekdays(draft.days),
      notes: clampString(draft.notes, SCHEMA_LIMITS.timetableNotesMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTimetableBlock(
  uid: string,
  blockId: string,
  draft: TimetableBlockDraft
): Promise<void> {
  const path = `users/${uid}/timetable/${blockId}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.timetableTitleMax) || 'Untitled slot';
    const startTime = sanitizeTimeRequired(draft.startTime, '09:00');
    const endTime = sanitizeTimeRequired(draft.endTime, '10:00');
    const durationMinutes = Math.max(
      5,
      Math.min(1440, computeDurationMinutes(startTime, endTime) || 60)
    );
    await updateDoc(doc(db, 'users', uid, 'timetable', blockId), {
      title,
      category: draft.category,
      startTime,
      endTime,
      durationMinutes,
      days: sanitizeWeekdays(draft.days),
      notes: clampString(draft.notes, SCHEMA_LIMITS.timetableNotesMax),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTimetableBlock(uid: string, blockId: string): Promise<void> {
  const path = `users/${uid}/timetable/${blockId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'timetable', blockId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function importTimetableBlocks(
  uid: string,
  drafts: TimetableBlockDraft[],
  replaceIds: string[] = []
): Promise<number> {
  const path = `users/${uid}/timetable`;
  try {
    const batch = writeBatch(db);
    const uniqueReplaceIds = Array.from(new Set(replaceIds.filter(Boolean)));
    for (const oldId of uniqueReplaceIds) {
      batch.delete(doc(db, 'users', uid, 'timetable', oldId));
    }

    let createdCount = 0;
    for (const draft of drafts.slice(0, 40)) {
      const title = clampString(draft.title, SCHEMA_LIMITS.timetableTitleMax);
      if (!title) continue;
      const startTime = sanitizeTimeRequired(draft.startTime, '09:00');
      const endTime = sanitizeTimeRequired(draft.endTime, '10:00');
      const durationMinutes = Math.max(
        5,
        Math.min(1440, computeDurationMinutes(startTime, endTime) || 60)
      );
      const id = makeEntityId('tt');
      batch.set(doc(db, 'users', uid, 'timetable', id), {
        ownerId: uid,
        title,
        category: draft.category,
        startTime,
        endTime,
        durationMinutes,
        days: sanitizeWeekdays(draft.days),
        notes: clampString(draft.notes, SCHEMA_LIMITS.timetableNotesMax),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdCount += 1;
    }

    if (createdCount > 0 || uniqueReplaceIds.length > 0) {
      await batch.commit();
    }
    return createdCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Diary Lock ---
function makeEntityId(prefix: string): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${ts}_${rand}`;
}

export async function getSecurityLock(
  uid: string,
  lockId: 'diaryLock' | 'expenseLock'
): Promise<DiaryLockDoc | null> {
  const path = `users/${uid}/security/${lockId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'security', lockId));
    return snap.exists() ? (snap.data() as DiaryLockDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSecurityLock(
  uid: string,
  lockId: 'diaryLock' | 'expenseLock',
  passwordHash: string,
  salt: string,
  iterations: number,
  existsAlready: boolean
): Promise<DiaryLockDoc> {
  const path = `users/${uid}/security/${lockId}`;
  try {
    const ref = doc(db, 'users', uid, 'security', lockId);
    if (existsAlready) {
      await updateDoc(ref, {
        passwordHash,
        salt,
        iterations,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        passwordHash,
        salt,
        iterations,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ownerId: uid, passwordHash, salt, iterations };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeSecurityLock(
  uid: string,
  lockId: 'diaryLock' | 'expenseLock'
): Promise<void> {
  const path = `users/${uid}/security/${lockId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'security', lockId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getDiaryLock(uid: string): Promise<DiaryLockDoc | null> {
  return getSecurityLock(uid, 'diaryLock');
}

export async function saveDiaryLock(
  uid: string,
  passwordHash: string,
  salt: string,
  iterations: number,
  existsAlready: boolean
): Promise<DiaryLockDoc> {
  return saveSecurityLock(uid, 'diaryLock', passwordHash, salt, iterations, existsAlready);
}

export async function removeDiaryLock(uid: string): Promise<void> {
  return removeSecurityLock(uid, 'diaryLock');
}

// --- Monthly Expense Tracker ---
export function subscribeExpenseBudgets(
  uid: string,
  onData: (budgets: ExpenseBudget[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/expenseBudgets`;
  const q = query(
    collection(db, 'users', uid, 'expenseBudgets'),
    where('ownerId', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ExpenseBudget[] = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ExpenseBudget, 'id'>) }))
        .sort((a, b) => b.monthKey.localeCompare(a.monthKey));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function saveExpenseBudget(
  uid: string,
  monthKey: string,
  budgetAmount: number,
  currency: CurrencyCode,
  existsAlready: boolean
): Promise<void> {
  const path = `users/${uid}/expenseBudgets/${monthKey}`;
  try {
    const safeAmount = Math.max(
      0,
      Math.min(100000000, Math.round((Number(budgetAmount) || 0) * 100) / 100)
    );
    const ref = doc(db, 'users', uid, 'expenseBudgets', monthKey);
    if (existsAlready) {
      await updateDoc(ref, {
        budgetAmount: safeAmount,
        currency,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        monthKey,
        budgetAmount: safeAmount,
        currency,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeExpenses(
  uid: string,
  onData: (expenses: ExpenseEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/expenses`;
  const q = query(
    collection(db, 'users', uid, 'expenses'),
    where('ownerId', '==', uid),
    limit(400)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ExpenseEntry[] = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ExpenseEntry, 'id'>) }))
        .sort((a, b) => {
          if (a.expenseDate !== b.expenseDate) return a.expenseDate.localeCompare(b.expenseDate);
          const aMs = a.createdAt?.toMillis?.() || 0;
          const bMs = b.createdAt?.toMillis?.() || 0;
          if (aMs !== bMs) return aMs - bMs;
          return a.id.localeCompare(b.id);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function createExpense(
  uid: string,
  draft: ExpenseDraft,
  fallbackDate: string
): Promise<string> {
  const id = makeEntityId('exp');
  const path = `users/${uid}/expenses/${id}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.expenseTitleMax);
    if (!title) throw new Error('Expense description is required.');
    const amount = Math.round((Number(draft.amount) || 0) * 100) / 100;
    if (amount <= 0 || amount > 10000000) {
      throw new Error('Enter a valid amount greater than 0.');
    }
    const expenseDate = sanitizeDate(draft.expenseDate, fallbackDate);
    const monthKey = expenseDate.slice(0, 7);
    await setDoc(doc(db, 'users', uid, 'expenses', id), {
      ownerId: uid,
      monthKey,
      expenseDate,
      title,
      amount,
      category: draft.category,
      necessity: draft.necessity,
      notes: clampString(draft.notes, SCHEMA_LIMITS.expenseNotesMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExpense(
  uid: string,
  expenseId: string,
  draft: ExpenseDraft,
  fallbackDate: string
): Promise<void> {
  const path = `users/${uid}/expenses/${expenseId}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.expenseTitleMax) || 'Expense';
    const amount = Math.max(
      0.01,
      Math.min(10000000, Math.round((Number(draft.amount) || 0) * 100) / 100)
    );
    const expenseDate = sanitizeDate(draft.expenseDate, fallbackDate);
    const monthKey = expenseDate.slice(0, 7);
    await updateDoc(doc(db, 'users', uid, 'expenses', expenseId), {
      monthKey,
      expenseDate,
      title,
      amount,
      category: draft.category,
      necessity: draft.necessity,
      notes: clampString(draft.notes, SCHEMA_LIMITS.expenseNotesMax),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExpense(uid: string, expenseId: string): Promise<void> {
  const path = `users/${uid}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'expenses', expenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Expense Bill / Recharge Reminders ---
export function subscribeExpenseReminders(
  uid: string,
  onData: (reminders: ExpenseReminder[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/expenseReminders`;
  const q = query(
    collection(db, 'users', uid, 'expenseReminders'),
    where('ownerId', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ExpenseReminder[] = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ExpenseReminder, 'id'>) }))
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
          if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
          return a.title.localeCompare(b.title);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function createExpenseReminder(
  uid: string,
  draft: ExpenseReminderDraft,
  fallbackDate: string
): Promise<string> {
  const id = makeEntityId('erem');
  const path = `users/${uid}/expenseReminders/${id}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.expenseReminderTitleMax);
    if (!title) throw new Error('Reminder title is required.');
    await setDoc(doc(db, 'users', uid, 'expenseReminders', id), {
      ownerId: uid,
      title,
      kind: draft.kind,
      dueDate: sanitizeDate(draft.dueDate, fallbackDate),
      reminderTime: sanitizeTimeOptional(draft.reminderTime),
      repeatMonthly: Boolean(draft.repeatMonthly),
      notes: clampString(draft.notes, SCHEMA_LIMITS.expenseReminderNotesMax),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExpenseReminder(
  uid: string,
  reminderId: string,
  draft: ExpenseReminderDraft,
  status: 'active' | 'done',
  fallbackDate: string
): Promise<void> {
  const path = `users/${uid}/expenseReminders/${reminderId}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.expenseReminderTitleMax) || 'Reminder';
    await updateDoc(doc(db, 'users', uid, 'expenseReminders', reminderId), {
      title,
      kind: draft.kind,
      dueDate: sanitizeDate(draft.dueDate, fallbackDate),
      reminderTime: sanitizeTimeOptional(draft.reminderTime),
      repeatMonthly: Boolean(draft.repeatMonthly),
      notes: clampString(draft.notes, SCHEMA_LIMITS.expenseReminderNotesMax),
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function advanceDateOneMonth(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const nextMonthIndex = m; // 0-indexed next month
  const targetYear = y + Math.floor(nextMonthIndex / 12);
  const targetMonth = nextMonthIndex % 12;
  const lastDayOfTarget = new Date(targetYear, targetMonth + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDayOfTarget);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${targetYear}-${pad(targetMonth + 1)}-${pad(clampedDay)}`;
}

export async function completeExpenseReminder(
  uid: string,
  reminder: ExpenseReminder
): Promise<'advanced' | 'completed'> {
  const path = `users/${uid}/expenseReminders/${reminder.id}`;
  try {
    const ref = doc(db, 'users', uid, 'expenseReminders', reminder.id);
    if (reminder.status === 'active' && reminder.repeatMonthly) {
      await updateDoc(ref, {
        dueDate: advanceDateOneMonth(reminder.dueDate),
        status: 'active',
        updatedAt: serverTimestamp(),
      });
      return 'advanced';
    }
    await updateDoc(ref, {
      status: reminder.status === 'done' ? 'active' : 'done',
      updatedAt: serverTimestamp(),
    });
    return 'completed';
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExpenseReminder(uid: string, reminderId: string): Promise<void> {
  const path = `users/${uid}/expenseReminders/${reminderId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'expenseReminders', reminderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Subject Notebooks & Note Pages ---
export function subscribeNotebooks(
  uid: string,
  onData: (items: Notebook[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/notebooks`;
  const q = query(
    collection(db, 'users', uid, 'notebooks'),
    where('ownerId', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: Notebook[] = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Notebook, 'id'>) }))
        .sort((a, b) => a.title.localeCompare(b.title));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function createNotebook(
  uid: string,
  data: { title: string; subject: string; description: string; accentColor: NotebookAccent }
): Promise<string> {
  const id = makeEntityId('nb');
  const path = `users/${uid}/notebooks/${id}`;
  try {
    const title = clampString(data.title, SCHEMA_LIMITS.notebookTitleMax);
    if (!title) throw new Error('Notebook title is required.');
    await setDoc(doc(db, 'users', uid, 'notebooks', id), {
      ownerId: uid,
      title,
      subject: clampString(data.subject, SCHEMA_LIMITS.notebookSubjectMax),
      description: clampString(data.description, SCHEMA_LIMITS.notebookDescriptionMax),
      accentColor: data.accentColor,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateNotebook(
  uid: string,
  notebookId: string,
  data: { title: string; subject: string; description: string; accentColor: NotebookAccent }
): Promise<void> {
  const path = `users/${uid}/notebooks/${notebookId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notebooks', notebookId), {
      title: clampString(data.title, SCHEMA_LIMITS.notebookTitleMax) || 'Untitled notebook',
      subject: clampString(data.subject, SCHEMA_LIMITS.notebookSubjectMax),
      description: clampString(data.description, SCHEMA_LIMITS.notebookDescriptionMax),
      accentColor: data.accentColor,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNotebookAndNotes(
  uid: string,
  notebookId: string,
  noteIds: string[],
  syllabusItemIds: string[] = []
): Promise<void> {
  const path = `users/${uid}/notebooks/${notebookId}`;
  try {
    const batch = writeBatch(db);
    for (const nid of noteIds) {
      batch.delete(doc(db, 'users', uid, 'notes', nid));
    }
    for (const sid of syllabusItemIds) {
      batch.delete(doc(db, 'users', uid, 'syllabusItems', sid));
    }
    batch.delete(doc(db, 'users', uid, 'notebooks', notebookId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeSyllabusItems(
  uid: string,
  onData: (items: SyllabusItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/syllabusItems`;
  const q = query(
    collection(db, 'users', uid, 'syllabusItems'),
    where('ownerId', '==', uid),
    limit(250)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: SyllabusItem[] = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<SyllabusItem, 'id'>) }))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function createSyllabusItem(
  uid: string,
  notebookId: string,
  draft: SyllabusItemDraft,
  sortOrder: number
): Promise<string> {
  const id = makeEntityId('syl');
  const path = `users/${uid}/syllabusItems/${id}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.syllabusTitleMax);
    if (!title) throw new Error('Topic title is required.');
    await setDoc(doc(db, 'users', uid, 'syllabusItems', id), {
      ownerId: uid,
      notebookId,
      unitLabel: clampString(draft.unitLabel, SCHEMA_LIMITS.syllabusUnitMax) || 'General',
      title,
      details: clampString(draft.details, SCHEMA_LIMITS.syllabusDetailsMax),
      estimatedMinutes: clampMinutes(draft.estimatedMinutes),
      sortOrder: Math.max(0, Math.min(1000, Math.round(sortOrder))),
      completed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleSyllabusItem(
  uid: string,
  itemId: string,
  completed: boolean
): Promise<void> {
  const path = `users/${uid}/syllabusItems/${itemId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'syllabusItems', itemId), {
      completed,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSyllabusItem(uid: string, itemId: string): Promise<void> {
  const path = `users/${uid}/syllabusItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'syllabusItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSyllabusBreakdown(
  uid: string,
  notebookId: string,
  items: SyllabusItemDraft[],
  replaceIds: string[] = [],
  startOrder = 0
): Promise<number> {
  const path = `users/${uid}/syllabusItems`;
  try {
    const batch = writeBatch(db);
    for (const oldId of replaceIds) {
      batch.delete(doc(db, 'users', uid, 'syllabusItems', oldId));
    }

    let created = 0;
    let idx = startOrder;
    for (const draft of items.slice(0, 60)) {
      const title = clampString(draft.title, SCHEMA_LIMITS.syllabusTitleMax);
      if (!title) continue;
      const id = makeEntityId('syl');
      batch.set(doc(db, 'users', uid, 'syllabusItems', id), {
        ownerId: uid,
        notebookId,
        unitLabel: clampString(draft.unitLabel, SCHEMA_LIMITS.syllabusUnitMax) || 'Unit 1',
        title,
        details: clampString(draft.details, SCHEMA_LIMITS.syllabusDetailsMax),
        estimatedMinutes: clampMinutes(draft.estimatedMinutes),
        sortOrder: Math.max(0, Math.min(1000, Math.round(idx))),
        completed: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      created += 1;
      idx += 1;
    }

    if (created > 0 || replaceIds.length > 0) {
      await batch.commit();
    }
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeNotes(
  uid: string,
  onData: (items: NotePage[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/notes`;
  const q = query(
    collection(db, 'users', uid, 'notes'),
    where('ownerId', '==', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: NotePage[] = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<NotePage, 'id'>) }))
        .sort((a, b) => {
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          const aMs = a.updatedAt?.toMillis?.() || 0;
          const bMs = b.updatedAt?.toMillis?.() || 0;
          return bMs - aMs;
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

function sanitizeTags(tags: string[]): string[] {
  return tags
    .map((t) => clampString(t, SCHEMA_LIMITS.noteTagMaxLen))
    .filter(Boolean)
    .slice(0, SCHEMA_LIMITS.noteTagsMax);
}

export async function createNotePage(
  uid: string,
  notebookId: string,
  title = '',
  content = '',
  tags: string[] = []
): Promise<string> {
  const id = makeEntityId('note');
  const path = `users/${uid}/notes/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'notes', id), {
      ownerId: uid,
      notebookId,
      title: clampString(title, SCHEMA_LIMITS.noteTitleMax),
      content: content.slice(0, SCHEMA_LIMITS.noteContentMax),
      tags: sanitizeTags(tags),
      isPinned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateNotePage(
  uid: string,
  noteId: string,
  updates: Partial<Pick<NotePage, 'notebookId' | 'title' | 'content' | 'tags' | 'isPinned'>>
): Promise<void> {
  const path = `users/${uid}/notes/${noteId}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.notebookId !== undefined) payload.notebookId = updates.notebookId;
    if (updates.title !== undefined) {
      payload.title = clampString(updates.title, SCHEMA_LIMITS.noteTitleMax);
    }
    if (updates.content !== undefined) {
      payload.content = updates.content.slice(0, SCHEMA_LIMITS.noteContentMax);
    }
    if (updates.tags !== undefined) {
      payload.tags = sanitizeTags(updates.tags);
    }
    if (updates.isPinned !== undefined) {
      payload.isPinned = Boolean(updates.isPinned);
    }
    await updateDoc(doc(db, 'users', uid, 'notes', noteId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNotePage(uid: string, noteId: string): Promise<void> {
  const path = `users/${uid}/notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Courses & AI Roadmap Modules ---
export function subscribeCourses(
  uid: string,
  onData: (items: CourseItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/courses`;
  const q = query(
    collection(db, 'users', uid, 'courses'),
    where('ownerId', '==', uid),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CourseItem[] = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<CourseItem, 'id'>) }))
        .sort((a, b) => a.targetCompletionDate.localeCompare(b.targetCompletionDate));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export function subscribeCourseModules(
  uid: string,
  onData: (items: CourseModule[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/courseModules`;
  const q = query(
    collection(db, 'users', uid, 'courseModules'),
    where('ownerId', '==', uid),
    limit(250)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CourseModule[] = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<CourseModule, 'id'>) }))
        .sort((a, b) => {
          const rank: Record<'day' | 'week' | 'month', number> = { day: 0, week: 1, month: 2 };
          if (a.periodType !== b.periodType) {
            return (rank[a.periodType] ?? 1) - (rank[b.periodType] ?? 1);
          }
          return a.periodIndex - b.periodIndex;
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function createCourse(
  uid: string,
  draft: CourseDraft,
  fallbackDate: string
): Promise<string> {
  const id = makeEntityId('course');
  const path = `users/${uid}/courses/${id}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.courseTitleMax);
    if (!title) throw new Error('Course title is required.');
    await setDoc(doc(db, 'users', uid, 'courses', id), {
      ownerId: uid,
      title,
      sourceType: draft.sourceType,
      sourceUrl: clampString(draft.sourceUrl, SCHEMA_LIMITS.courseUrlMax),
      rawSyllabus: draft.rawSyllabus.slice(0, SCHEMA_LIMITS.courseSyllabusMax),
      totalLessons: Math.max(0, Math.min(500, Math.round(draft.totalLessons))),
      completedLessons: 0,
      totalHours: Math.max(0, Math.min(1000, Number(draft.totalHours))),
      targetCompletionDate: sanitizeDate(draft.targetCompletionDate, fallbackDate),
      hoursPerWeek: Math.max(0.5, Math.min(100, Number(draft.hoursPerWeek))),
      aiSummary: '',
      aiPaceNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCourse(
  uid: string,
  courseId: string,
  draft: Partial<CourseDraft> & {
    completedLessons?: number;
    aiSummary?: string;
    aiPaceNote?: string;
  },
  fallbackDate: string
): Promise<void> {
  const path = `users/${uid}/courses/${courseId}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (draft.title !== undefined) {
      payload.title = clampString(draft.title, SCHEMA_LIMITS.courseTitleMax) || 'Untitled course';
    }
    if (draft.sourceType !== undefined) payload.sourceType = draft.sourceType;
    if (draft.sourceUrl !== undefined) {
      payload.sourceUrl = clampString(draft.sourceUrl, SCHEMA_LIMITS.courseUrlMax);
    }
    if (draft.rawSyllabus !== undefined) {
      payload.rawSyllabus = draft.rawSyllabus.slice(0, SCHEMA_LIMITS.courseSyllabusMax);
    }
    if (draft.totalLessons !== undefined) {
      payload.totalLessons = Math.max(0, Math.min(500, Math.round(draft.totalLessons)));
    }
    if (draft.completedLessons !== undefined) {
      payload.completedLessons = Math.max(0, Math.min(500, Math.round(draft.completedLessons)));
    }
    if (draft.totalHours !== undefined) {
      payload.totalHours = Math.max(0, Math.min(1000, Number(draft.totalHours)));
    }
    if (draft.targetCompletionDate !== undefined) {
      payload.targetCompletionDate = sanitizeDate(draft.targetCompletionDate, fallbackDate);
    }
    if (draft.hoursPerWeek !== undefined) {
      payload.hoursPerWeek = Math.max(0.5, Math.min(100, Number(draft.hoursPerWeek)));
    }
    if (draft.aiSummary !== undefined) {
      payload.aiSummary = clampString(draft.aiSummary, SCHEMA_LIMITS.courseSummaryMax);
    }
    if (draft.aiPaceNote !== undefined) {
      payload.aiPaceNote = clampString(draft.aiPaceNote, SCHEMA_LIMITS.coursePaceNoteMax);
    }
    await updateDoc(doc(db, 'users', uid, 'courses', courseId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCourseAndModules(
  uid: string,
  courseId: string,
  moduleIds: string[],
  materialIds: string[] = [],
  hasLink = false
): Promise<void> {
  const path = `users/${uid}/courses/${courseId}`;
  try {
    const batch = writeBatch(db);
    for (const mid of moduleIds) {
      batch.delete(doc(db, 'users', uid, 'courseModules', mid));
    }
    for (const matId of materialIds) {
      batch.delete(doc(db, 'users', uid, 'courseMaterials', matId));
    }
    if (hasLink) {
      batch.delete(doc(db, 'users', uid, 'courseLinks', courseId));
    }
    batch.delete(doc(db, 'users', uid, 'courses', courseId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Course <-> Subject Notebook Links ---
export function subscribeCourseLinks(
  uid: string,
  onData: (items: CourseNotebookLink[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/courseLinks`;
  const q = query(
    collection(db, 'users', uid, 'courseLinks'),
    where('ownerId', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CourseNotebookLink[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CourseNotebookLink, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function setCourseNotebookLink(
  uid: string,
  courseId: string,
  notebookId: string,
  existsAlready: boolean
): Promise<void> {
  const path = `users/${uid}/courseLinks/${courseId}`;
  try {
    const ref = doc(db, 'users', uid, 'courseLinks', courseId);
    if (existsAlready) {
      await updateDoc(ref, {
        notebookId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        courseId,
        notebookId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeCourseNotebookLink(
  uid: string,
  courseId: string
): Promise<void> {
  const path = `users/${uid}/courseLinks/${courseId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'courseLinks', courseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Course YouTube & Web Study Materials ---
export function subscribeCourseMaterials(
  uid: string,
  onData: (items: CourseMaterial[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/courseMaterials`;
  const q = query(
    collection(db, 'users', uid, 'courseMaterials'),
    where('ownerId', '==', uid),
    limit(300)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CourseMaterial[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CourseMaterial, 'id'>),
        }))
        .sort((a, b) => {
          const aMs = a.createdAt?.toMillis?.() || 0;
          const bMs = b.createdAt?.toMillis?.() || 0;
          if (aMs !== bMs) return aMs - bMs;
          return a.title.localeCompare(b.title);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

export async function addCourseMaterial(
  uid: string,
  courseId: string,
  draft: CourseMaterialDraft
): Promise<string> {
  const id = makeEntityId('mat');
  const path = `users/${uid}/courseMaterials/${id}`;
  try {
    const title = clampString(draft.title, SCHEMA_LIMITS.courseMaterialTitleMax) || 'Study Resource';
    const url = clampString(draft.url, SCHEMA_LIMITS.courseMaterialUrlMax);
    if (!/^https?:\/\/.+/.test(url)) {
      throw new Error('Provide a valid http or https link.');
    }
    await setDoc(doc(db, 'users', uid, 'courseMaterials', id), {
      ownerId: uid,
      courseId,
      title,
      url,
      kind: draft.kind,
      estimatedMinutes: clampMinutes(draft.estimatedMinutes),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function batchAddCourseMaterials(
  uid: string,
  courseId: string,
  drafts: CourseMaterialDraft[]
): Promise<number> {
  const path = `users/${uid}/courseMaterials`;
  try {
    const batch = writeBatch(db);
    let added = 0;
    for (const draft of drafts.slice(0, 25)) {
      const url = clampString(draft.url, SCHEMA_LIMITS.courseMaterialUrlMax);
      if (!/^https?:\/\/.+/.test(url)) continue;
      const title = clampString(draft.title, SCHEMA_LIMITS.courseMaterialTitleMax) || 'Study Resource';
      const id = makeEntityId('mat');
      batch.set(doc(db, 'users', uid, 'courseMaterials', id), {
        ownerId: uid,
        courseId,
        title,
        url,
        kind: draft.kind,
        estimatedMinutes: clampMinutes(draft.estimatedMinutes),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      added += 1;
    }
    if (added > 0) {
      await batch.commit();
    }
    return added;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleCourseMaterialStatus(
  uid: string,
  materialId: string,
  nextStatus: 'pending' | 'completed'
): Promise<void> {
  const path = `users/${uid}/courseMaterials/${materialId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'courseMaterials', materialId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCourseMaterial(
  uid: string,
  materialId: string
): Promise<void> {
  const path = `users/${uid}/courseMaterials/${materialId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'courseMaterials', materialId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCourseRoadmap(
  uid: string,
  courseId: string,
  oldModuleIds: string[],
  plan: AICoursePlanResponse
): Promise<void> {
  const path = `users/${uid}/courseModules`;
  try {
    const batch = writeBatch(db);
    for (const mid of oldModuleIds) {
      batch.delete(doc(db, 'users', uid, 'courseModules', mid));
    }

    batch.update(doc(db, 'users', uid, 'courses', courseId), {
      aiSummary: clampString(plan.summary, SCHEMA_LIMITS.courseSummaryMax),
      aiPaceNote: clampString(plan.paceRecommendation, SCHEMA_LIMITS.coursePaceNoteMax),
      hoursPerWeek: Math.max(0.5, Math.min(100, Number(plan.requiredWeeklyHours) || 1)),
      updatedAt: serverTimestamp(),
    });

    const addItems = (
      items: AICoursePlanResponse['monthlyTargets'],
      periodType: 'day' | 'week' | 'month',
      cap: number
    ) => {
      items.slice(0, cap).forEach((item, idx) => {
        const prefix = periodType === 'day' ? 'cd' : periodType === 'month' ? 'cm' : 'cw';
        const fallbackLabel =
          periodType === 'day'
            ? `Day ${Math.max(1, Math.min(52, Math.round(item.periodIndex || idx + 1)))}`
            : `${periodType === 'month' ? 'Month' : 'Week'} ${Math.max(1, Math.min(52, Math.round(item.periodIndex || idx + 1)))}`;
        const id = makeEntityId(prefix);
        const periodIndex = Math.max(1, Math.min(52, Math.round(item.periodIndex || idx + 1)));
        batch.set(doc(db, 'users', uid, 'courseModules', id), {
          ownerId: uid,
          courseId,
          title: clampString(item.title || fallbackLabel, SCHEMA_LIMITS.moduleTitleMax),
          periodType,
          periodLabel: clampString(
            item.periodLabel || fallbackLabel,
            SCHEMA_LIMITS.modulePeriodLabelMax
          ),
          periodIndex,
          estimatedMinutes: Math.max(5, Math.min(6000, Math.round(item.estimatedMinutes || 60))),
          lessonsCount: Math.max(0, Math.min(200, Math.round(item.lessonsCount || 0))),
          dailyEffort: clampString(item.dailyEffort || '', SCHEMA_LIMITS.moduleDailyEffortMax),
          topics: (item.topics || '').slice(0, SCHEMA_LIMITS.moduleTopicsMax),
          status: 'pending' as ModuleStatus,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    };

    addItems(plan.dailyTargets || [], 'day', 14);
    addItems(plan.monthlyTargets || [], 'month', 8);
    addItems(plan.weeklyTargets || [], 'week', 20);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateCourseModuleStatus(
  uid: string,
  moduleId: string,
  status: ModuleStatus
): Promise<void> {
  const path = `users/${uid}/courseModules/${moduleId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'courseModules', moduleId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Native phone calendar .ics export for guaranteed background alarms ---
function escapeICS(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function toICSDateTime(dateStr: string, timeStr: string): string {
  const [y, m, d] = dateStr.split('-');
  const [hh, mm] = (timeStr || '09:00').split(':');
  return `${y}${m}${d}T${hh}${mm}00`;
}

export function downloadTasksICS(tasks: TaskItem[], filename = 'daybook-reminders.ics'): void {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Daybook//Daily Planner//EN',
    'CALSCALE:GREGORIAN',
  ];

  for (const task of tasks) {
    const startTime = task.scheduledStart || task.dueTime || '09:00';
    const startDate = new Date(`${task.dueDate}T${startTime}:00`);
    if (Number.isNaN(startDate.getTime())) continue;
    const endDate = new Date(startDate.getTime() + Math.max(15, task.estimatedMinutes) * 60000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const endStr = `${endDate.getFullYear()}-${pad(endDate.getMonth() + 1)}-${pad(endDate.getDate())}`;
    const endTime = `${pad(endDate.getHours())}:${pad(endDate.getMinutes())}`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${task.id}@daybook.app`);
    lines.push(`DTSTART:${toICSDateTime(task.dueDate, startTime)}`);
    lines.push(`DTEND:${toICSDateTime(endStr, endTime)}`);
    lines.push(`SUMMARY:${escapeICS(task.title)}`);
    if (task.notes) {
      lines.push(`DESCRIPTION:${escapeICS(task.notes)}`);
    }
    lines.push('BEGIN:VALARM');
    lines.push('TRIGGER:-PT15M');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${escapeICS(task.title)}`);
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// --- Password Vault (Client-Side AES-GCM-256 Encrypted) ---
function sanitizeVaultWebsiteUrl(raw: string): string {
  const trimmed = raw.trim().slice(0, SCHEMA_LIMITS.vaultWebsiteMax);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, SCHEMA_LIMITS.vaultWebsiteMax);
    }
  } catch {
    try {
      const withHttps = new URL(`https://${trimmed}`);
      if (withHttps.hostname.includes('.')) {
        return withHttps.toString().slice(0, SCHEMA_LIMITS.vaultWebsiteMax);
      }
    } catch {
      return '';
    }
  }
  return '';
}

export async function getVaultConfig(uid: string): Promise<VaultLockDoc | null> {
  const path = `users/${uid}/vaultConfig/main`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'vaultConfig', 'main'));
    return snap.exists() ? (snap.data() as VaultLockDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveVaultConfig(
  uid: string,
  payload: Omit<VaultLockDoc, 'ownerId' | 'createdAt' | 'updatedAt'>,
  existsAlready: boolean
): Promise<VaultLockDoc> {
  const path = `users/${uid}/vaultConfig/main`;
  try {
    const ref = doc(db, 'users', uid, 'vaultConfig', 'main');
    if (existsAlready) {
      await updateDoc(ref, {
        passwordHash: payload.passwordHash,
        salt: payload.salt,
        encryptionSalt: payload.encryptionSalt,
        iterations: payload.iterations,
        totpEnabled: payload.totpEnabled,
        totpSecretCipher: payload.totpSecretCipher,
        totpSecretIv: payload.totpSecretIv,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        passwordHash: payload.passwordHash,
        salt: payload.salt,
        encryptionSalt: payload.encryptionSalt,
        iterations: payload.iterations,
        totpEnabled: payload.totpEnabled,
        totpSecretCipher: payload.totpSecretCipher,
        totpSecretIv: payload.totpSecretIv,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ownerId: uid, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeVaultItems(
  uid: string,
  onData: (items: VaultItemDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/vaultItems`;
  const q = query(
    collection(db, 'users', uid, 'vaultItems'),
    where('ownerId', '==', uid),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<VaultItemDoc, 'id'>) }))
        .sort((a, b) => a.entityName.localeCompare(b.entityName));
      onData(items);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createVaultItem(
  uid: string,
  draft: {
    entityName: string;
    category: VaultCategory;
    username: string;
    websiteUrl: string;
    passwordCipher: string;
    passwordIv: string;
  }
): Promise<string> {
  const id = makeEntityId('vault');
  const path = `users/${uid}/vaultItems/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'vaultItems', id), {
      ownerId: uid,
      entityName: clampString(draft.entityName, SCHEMA_LIMITS.vaultEntityMax) || 'Account',
      category: draft.category,
      username: clampString(draft.username, SCHEMA_LIMITS.vaultUsernameMax),
      websiteUrl: sanitizeVaultWebsiteUrl(draft.websiteUrl),
      passwordCipher: draft.passwordCipher.slice(0, SCHEMA_LIMITS.vaultCipherMax),
      passwordIv: draft.passwordIv,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateVaultItem(
  uid: string,
  itemId: string,
  draft: {
    entityName: string;
    category: VaultCategory;
    username: string;
    websiteUrl: string;
    passwordCipher: string;
    passwordIv: string;
  }
): Promise<void> {
  const path = `users/${uid}/vaultItems/${itemId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'vaultItems', itemId), {
      entityName: clampString(draft.entityName, SCHEMA_LIMITS.vaultEntityMax) || 'Account',
      category: draft.category,
      username: clampString(draft.username, SCHEMA_LIMITS.vaultUsernameMax),
      websiteUrl: sanitizeVaultWebsiteUrl(draft.websiteUrl),
      passwordCipher: draft.passwordCipher.slice(0, SCHEMA_LIMITS.vaultCipherMax),
      passwordIv: draft.passwordIv,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVaultItem(uid: string, itemId: string): Promise<void> {
  const path = `users/${uid}/vaultItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'vaultItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchReencryptVault(
  uid: string,
  nextConfig: Omit<VaultLockDoc, 'ownerId' | 'createdAt' | 'updatedAt'>,
  reencryptedItems: Array<{
    id: string;
    entityName: string;
    category: VaultCategory;
    username: string;
    websiteUrl: string;
    passwordCipher: string;
    passwordIv: string;
  }>
): Promise<VaultLockDoc> {
  const path = `users/${uid}/vaultConfig/main`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'vaultConfig', 'main'), {
      passwordHash: nextConfig.passwordHash,
      salt: nextConfig.salt,
      encryptionSalt: nextConfig.encryptionSalt,
      iterations: nextConfig.iterations,
      totpEnabled: nextConfig.totpEnabled,
      totpSecretCipher: nextConfig.totpSecretCipher,
      totpSecretIv: nextConfig.totpSecretIv,
      updatedAt: serverTimestamp(),
    });
    for (const item of reencryptedItems) {
      batch.update(doc(db, 'users', uid, 'vaultItems', item.id), {
        entityName: clampString(item.entityName, SCHEMA_LIMITS.vaultEntityMax) || 'Account',
        category: item.category,
        username: clampString(item.username, SCHEMA_LIMITS.vaultUsernameMax),
        websiteUrl: sanitizeVaultWebsiteUrl(item.websiteUrl),
        passwordCipher: item.passwordCipher.slice(0, SCHEMA_LIMITS.vaultCipherMax),
        passwordIv: item.passwordIv,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return { ownerId: uid, ...nextConfig };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
