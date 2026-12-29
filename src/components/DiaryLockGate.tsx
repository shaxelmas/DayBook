import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { hashPassphrase, verifyPassphrase } from '../lib/crypto';
import type { DiaryLockDoc } from '../lib/schema';

interface LockScreenProps {
  lockDoc: DiaryLockDoc;
  onUnlock: () => void;
  onResetLock: () => Promise<void>;
  heading?: string;
  subtitle?: string;
  buttonLabel?: string;
  forgotLabel?: string;
  resetNote?: string;
  inputId?: string;
}

export const DiaryLockScreen: React.FC<LockScreenProps> = ({
  lockDoc,
  onUnlock,
  onResetLock,
  heading = 'Your diary is locked',
  subtitle = 'Enter your diary password to view or write personal thoughts.',
  buttonLabel = 'Unlock Diary',
  forgotLabel = 'Forgot diary password?',
  resetNote = 'Because you are signed in with your verified Google account, you can remove this device lock and set a new password. Your diary entries remain safe.',
  inputId = 'diary-unlock-pw',
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [showReset, setShowReset] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Enter your diary password to unlock.');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const ok = await verifyPassphrase(
        password,
        lockDoc.passwordHash,
        lockDoc.salt,
        lockDoc.iterations
      );
      if (ok) {
        setPassword('');
        onUnlock();
      } else {
        setError('Incorrect password. Please try again.');
      }
    } catch {
      setError('Could not verify password in this browser.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[460px] max-w-md flex-col items-center justify-center py-10">
      <div className="w-full rounded-xl border border-slate-200 bg-white p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-[#1E3A5F]">
          <Lock className="h-5 w-5" />
        </div>

        <h1 className="mt-5 text-center font-diary text-2xl font-semibold text-slate-900">
          {heading}
        </h1>
        <p className="mt-2 text-center text-sm leading-relaxed text-slate-600">
          {subtitle}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="relative">
            <label htmlFor={inputId} className="sr-only">
              Password
            </label>
            <input
              id={inputId}
              type={showPassword ? 'text' : 'password'}
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full min-h-[46px] rounded-lg border border-slate-300 bg-white pl-4 pr-11 py-2.5 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {error && <p className="text-sm text-red-700">{error}</p>}

          <button
            type="submit"
            disabled={checking}
            className="min-h-[46px] w-full rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {checking ? 'Checking...' : buttonLabel}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-100 pt-4 text-center">
          {!showReset ? (
            <button
              type="button"
              onClick={() => setShowReset(true)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              {forgotLabel}
            </button>
          ) : (
            <div className="space-y-2.5 text-left">
              <p className="text-xs leading-relaxed text-slate-600">
                {resetNote}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowReset(false)}
                  className="rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void onResetLock()}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                >
                  Remove Lock
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface PasswordModalProps {
  isOpen: boolean;
  existingLock: DiaryLockDoc | null;
  onClose: () => void;
  onSaveLock: (hash: string, salt: string, iterations: number, existsAlready: boolean) => Promise<void>;
  onRemoveLock: () => Promise<void>;
  existingTitle?: string;
  createTitle?: string;
  securityNote?: string;
}

export const DiaryPasswordModal: React.FC<PasswordModalProps> = ({
  isOpen,
  existingLock,
  onClose,
  onSaveLock,
  onRemoveLock,
  existingTitle = 'Diary Password Settings',
  createTitle = 'Protect Diary with Password',
  securityNote = 'Stored as a salted PBKDF2 hash—never as plain text. Your diary locks automatically every time you leave it, switch away, reload, or tap Lock Diary.',
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const resetFields = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError('');
  };

  const handleClose = () => {
    resetFields();
    onClose();
  };

  const handleSetOrChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (existingLock) {
      const ok = await verifyPassphrase(
        currentPassword,
        existingLock.passwordHash,
        existingLock.salt,
        existingLock.iterations
      );
      if (!ok) {
        setError('Your current diary password is incorrect.');
        return;
      }
    }

    if (newPassword.length < 4) {
      setError('Choose a password with at least 4 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      const { hashHex, saltHex, iterations } = await hashPassphrase(newPassword);
      await onSaveLock(hashHex, saltHex, iterations, Boolean(existingLock));
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save diary password.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!existingLock) return;
    setError('');
    const ok = await verifyPassphrase(
      currentPassword,
      existingLock.passwordHash,
      existingLock.salt,
      existingLock.iterations
    );
    if (!ok) {
      setError('Enter your current password to remove the lock.');
      return;
    }
    setSaving(true);
    try {
      await onRemoveLock();
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <KeyRound className="h-4 w-4 text-[#1E3A5F]" />
            <span>{existingLock ? existingTitle : createTitle}</span>
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSetOrChange} className="space-y-4 px-6 py-5">
          <div className="flex items-start gap-2.5 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A5F]" />
            <span>{securityNote}</span>
          </div>

          {existingLock && (
            <div>
              <label htmlFor="pw-current" className="block text-xs font-medium text-slate-600 mb-1.5">
                Current password
              </label>
              <input
                id="pw-current"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="pw-new" className="block text-xs font-medium text-slate-600 mb-1.5">
              {existingLock ? 'New password' : 'Password'}
            </label>
            <input
              id="pw-new"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 4 characters"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="pw-confirm" className="block text-xs font-medium text-slate-600 mb-1.5">
              Confirm password
            </label>
            <input
              id="pw-confirm"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
            />
          </div>

          {error && <p className="text-sm text-red-700">{error}</p>}

          <div className="flex items-center justify-between gap-2 pt-2">
            <div>
              {existingLock && (
                <button
                  type="button"
                  onClick={() => void handleRemove()}
                  disabled={saving}
                  className="min-h-[42px] rounded-lg px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                >
                  Remove Password
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[42px] rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {saving ? 'Saving...' : existingLock ? 'Update' : 'Enable Lock'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
