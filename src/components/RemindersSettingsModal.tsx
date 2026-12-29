import React, { useEffect, useState } from 'react';
import { Bell, CalendarPlus, LogOut, Smartphone, X } from 'lucide-react';
import type { TaskItem, UserProfile } from '../lib/schema';
import { downloadTasksICS } from '../lib/dataService';
import { PWAInstallButton } from './PWAInstallButton';

interface Props {
  isOpen: boolean;
  userEmail: string;
  profile: UserProfile;
  permission: NotificationPermission | 'unsupported';
  upcomingTasks: TaskItem[];
  onClose: () => void;
  onRequestPermission: () => Promise<NotificationPermission | 'unsupported'>;
  onTestNotification: () => Promise<boolean>;
  onSavePreferences: (updates: {
    displayName: string;
    workStart: string;
    workEnd: string;
    notificationsEnabled: boolean;
    defaultReminderMinutes: number;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
  signingOut?: boolean;
  onOpenWelcome?: () => void;
}

export const RemindersSettingsModal: React.FC<Props> = ({
  isOpen,
  userEmail,
  profile,
  permission,
  upcomingTasks,
  onClose,
  onRequestPermission,
  onTestNotification,
  onSavePreferences,
  onSignOut,
  signingOut = false,
  onOpenWelcome,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [workStart, setWorkStart] = useState(profile.workStart);
  const [workEnd, setWorkEnd] = useState(profile.workEnd);
  const [notificationsEnabled, setNotificationsEnabled] = useState(profile.notificationsEnabled);
  const [defaultReminderMinutes, setDefaultReminderMinutes] = useState(profile.defaultReminderMinutes);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setDisplayName(profile.displayName);
    setWorkStart(profile.workStart);
    setWorkEnd(profile.workEnd);
    setNotificationsEnabled(profile.notificationsEnabled);
    setDefaultReminderMinutes(profile.defaultReminderMinutes);
    setStatusMessage('');
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const handleEnablePush = async () => {
    const result = await onRequestPermission();
    if (result === 'granted') {
      setNotificationsEnabled(true);
      setStatusMessage('Device notifications enabled. Tap Test Alert to confirm.');
    } else if (result === 'denied') {
      setNotificationsEnabled(false);
      setStatusMessage('Notifications are blocked in your browser settings. Enable them to receive reminders.');
    } else {
      setStatusMessage('This browser does not support notifications. Use Add to Phone Calendar below for native alarms.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSavePreferences({
        displayName,
        workStart,
        workEnd,
        notificationsEnabled,
        defaultReminderMinutes,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />

        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="settings-modal-title" className="text-base font-semibold text-slate-900">
            Reminders &amp; Preferences
          </h2>
          <button
            type="button"
            aria-label="Close settings"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {/* Phone alerts section */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Bell className="h-4 w-4 text-[#1E3A5F]" />
                <span>Phone &amp; Browser Notifications</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Permission status:{' '}
                <strong className="font-medium text-slate-900 capitalize">{permission}</strong>.
                Reminders alert you when Daybook is open or installed on your phone home screen.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {permission !== 'granted' && (
                  <button
                    type="button"
                    onClick={() => void handleEnablePush()}
                    className="min-h-[40px] rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-medium text-white hover:bg-[#162D4A] transition-colors cursor-pointer"
                  >
                    Allow Notifications
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void onTestNotification()}
                  className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Test Alert
                </button>
                <PWAInstallButton compact />
              </div>

              <label className="flex items-center gap-2.5 pt-1 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notificationsEnabled}
                  onChange={(e) => setNotificationsEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-[#1E3A5F]"
                />
                <span>Check and trigger scheduled reminders automatically</span>
              </label>

              {statusMessage && (
                <p className="text-xs leading-relaxed text-slate-700 bg-slate-100 rounded-lg px-3 py-2">
                  {statusMessage}
                </p>
              )}

              <div className="flex items-start justify-between gap-4 border-t border-slate-100 pt-3">
                <div className="text-xs leading-relaxed text-slate-600">
                  <div className="flex items-center gap-1.5 font-medium text-slate-800">
                    <Smartphone className="h-3.5 w-3.5 text-slate-500" />
                    <span>Native Phone Alarms (.ics)</span>
                  </div>
                  <p className="mt-0.5">
                    Export upcoming deadlines to Apple or Google Calendar so your phone rings even
                    when the app is closed.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={upcomingTasks.length === 0}
                  onClick={() => downloadTasksICS(upcomingTasks, 'daybook-upcoming.ics')}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  <span>Export ({upcomingTasks.length})</span>
                </button>
              </div>
            </div>

            {/* Planning window */}
            <div className="space-y-4 border-t border-slate-200 pt-5">
              <h3 className="text-sm font-semibold text-slate-900">Daily Schedule Window</h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pref-start" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Day starts
                  </label>
                  <input
                    id="pref-start"
                    type="time"
                    value={workStart}
                    onChange={(e) => setWorkStart(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="pref-end" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Day ends
                  </label>
                  <input
                    id="pref-end"
                    type="time"
                    value={workEnd}
                    onChange={(e) => setWorkEnd(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pref-name" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Display name
                  </label>
                  <input
                    id="pref-name"
                    type="text"
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="pref-offset" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Default reminder offset
                  </label>
                  <select
                    id="pref-offset"
                    value={defaultReminderMinutes}
                    onChange={(e) => setDefaultReminderMinutes(Number(e.target.value))}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  >
                    <option value={0}>At due time</option>
                    <option value={15}>15 minutes before</option>
                    <option value={30}>30 minutes before</option>
                    <option value={60}>1 hour before</option>
                    <option value={180}>3 hours before</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Account */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">Signed in as</p>
                <p className="truncate text-sm text-slate-800">{userEmail}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onOpenWelcome && (
                  <button
                    type="button"
                    onClick={onOpenWelcome}
                    className="inline-flex min-h-[40px] shrink-0 items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    Welcome Page
                  </button>
                )}
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => void onSignOut()}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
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
              className="min-h-[44px] rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
