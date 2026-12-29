import { useCallback, useEffect, useState } from 'react';
import type { ExpenseReminder, TaskItem } from '../lib/schema';

export interface ActiveReminderToast {
  id: string;
  taskId: string;
  title: string;
  body: string;
  timeLabel: string;
}

const FIRED_STORAGE_KEY = 'daybook_fired_reminders_v1';

function loadFiredSet(): Set<string> {
  try {
    const raw = localStorage.getItem(FIRED_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return new Set(arr.slice(-200));
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function saveFiredSet(set: Set<string>) {
  try {
    localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(Array.from(set).slice(-200)));
  } catch {
    // ignore storage errors
  }
}

export async function dispatchSystemNotification(title: string, body: string, tag?: string): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: tag || `daybook-${Date.now()}`,
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: tag || `daybook-${Date.now()}`,
    });
    return true;
  } catch {
    return false;
  }
}

export function useReminderScheduler(
  tasks: TaskItem[],
  enabled: boolean,
  expenseReminders: ExpenseReminder[] = []
) {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  });
  const [activeToasts, setActiveToasts] = useState<ActiveReminderToast[]>([]);

  const requestPermission = useCallback(async (): Promise<NotificationPermission | 'unsupported'> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermission('unsupported');
      return 'unsupported';
    }
    const result = await Notification.requestPermission();
    setPermission(result);
    return result;
  }, []);

  const dismissToast = useCallback((id: string) => {
    setActiveToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const sendTestNotification = useCallback(async () => {
    const title = 'Daybook reminder check';
    const body = 'Reminders are active. You will be alerted when a scheduled task comes up.';
    const sentSystem = await dispatchSystemNotification(title, body, 'daybook-test');
    const toastId = `toast_test_${Date.now()}`;
    setActiveToasts((prev) => [
      {
        id: toastId,
        taskId: '',
        title,
        body: sentSystem
          ? 'Sent to your device notification tray.'
          : 'Shown in-app. Allow browser notifications to see alerts outside this tab.',
        timeLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
      ...prev,
    ].slice(0, 3));
    return sentSystem;
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const checkReminders = () => {
      const nowMs = Date.now();
      const fired = loadFiredSet();
      let changed = false;

      for (const task of tasks) {
        if (task.status !== 'pending' || !task.reminderAt) continue;
        const reminderMs = Date.parse(task.reminderAt);
        if (Number.isNaN(reminderMs)) continue;

        const key = `${task.id}@${task.reminderAt}`;
        if (fired.has(key)) continue;

        // Fire if due now or within the last 10 minutes
        if (reminderMs <= nowMs && nowMs - reminderMs <= 10 * 60 * 1000) {
          fired.add(key);
          changed = true;

          const body = task.dueTime
            ? `Due at ${task.dueTime} · ${task.category}`
            : `Scheduled for ${task.dueDate} · ${task.category}`;

          void dispatchSystemNotification(task.title, body, `task-${task.id}`);

          setActiveToasts((prev) => [
            {
              id: `toast_${task.id}_${nowMs}`,
              taskId: task.id,
              title: task.title,
              body,
              timeLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
            ...prev,
          ].slice(0, 4));
        }
      }

      for (const rem of expenseReminders) {
        if (rem.status !== 'active' || !rem.dueDate) continue;
        const timePart = rem.reminderTime || '09:00';
        const dueMs = Date.parse(`${rem.dueDate}T${timePart}:00`);
        if (Number.isNaN(dueMs)) continue;
        const key = `erem:${rem.id}@${rem.dueDate}T${timePart}`;
        if (fired.has(key)) continue;

        if (dueMs <= nowMs && nowMs - dueMs <= 10 * 60 * 1000) {
          fired.add(key);
          changed = true;

          const body = rem.reminderTime
            ? `Due today at ${rem.reminderTime}${rem.notes ? ` · ${rem.notes}` : ''}`
            : `Due today (${rem.dueDate})${rem.notes ? ` · ${rem.notes}` : ''}`;

          void dispatchSystemNotification(rem.title, body, `erem-${rem.id}`);

          setActiveToasts((prev) => [
            {
              id: `toast_erem_${rem.id}_${nowMs}`,
              taskId: '',
              title: rem.title,
              body,
              timeLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
            ...prev,
          ].slice(0, 4));
        }
      }

      if (changed) {
        saveFiredSet(fired);
      }
    };

    checkReminders();
    const timer = window.setInterval(checkReminders, 20000);
    return () => window.clearInterval(timer);
  }, [tasks, expenseReminders, enabled]);

  return {
    permission,
    requestPermission,
    sendTestNotification,
    activeToasts,
    dismissToast,
  };
}
