import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  decryptVaultText,
  deriveVaultAesKey,
  encryptVaultText,
  generateRandomSaltHex,
  hashPassphrase,
  verifyPassphrase,
} from '../lib/crypto';
import {
  VAULT_CATEGORIES,
  type VaultCategory,
  type VaultItemDoc,
  type VaultLockDoc,
  type VaultSecretPayload,
} from '../lib/schema';
import { verifyTotpCode } from '../lib/totp';
import {
  VaultItemModal,
  VaultSecurityModal,
  type DecryptedVaultItem,
} from './VaultModals';

interface Props {
  userEmail: string;
  lockDoc: VaultLockDoc | null;
  lockLoaded: boolean;
  rawItems: VaultItemDoc[];
  isUnlocked: boolean;
  cryptoKey: CryptoKey | null;
  securityModalOpen: boolean;
  onCloseSecurityModal: () => void;
  onOpenSecurityModal: () => void;
  onSetupLock: (
    config: Omit<VaultLockDoc, 'ownerId' | 'createdAt' | 'updatedAt'>,
    key: CryptoKey
  ) => Promise<void>;
  onUnlock: (key: CryptoKey) => void;
  onUpdateConfig: (
    nextConfig: Omit<VaultLockDoc, 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onRotateMasterPassword: (
    nextConfig: Omit<VaultLockDoc, 'ownerId' | 'createdAt' | 'updatedAt'>,
    nextKey: CryptoKey,
    reencryptedItems: Array<{
      id: string;
      entityName: string;
      category: VaultCategory;
      username: string;
      websiteUrl: string;
      passwordCipher: string;
      passwordIv: string;
    }>
  ) => Promise<void>;
  onCreateItem: (draft: {
    entityName: string;
    category: VaultCategory;
    username: string;
    websiteUrl: string;
    passwordCipher: string;
    passwordIv: string;
  }) => Promise<void>;
  onUpdateItem: (
    itemId: string,
    draft: {
      entityName: string;
      category: VaultCategory;
      username: string;
      websiteUrl: string;
      passwordCipher: string;
      passwordIv: string;
    }
  ) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
}

function getSafeExternalUrl(url: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export const PasswordsView: React.FC<Props> = ({
  userEmail,
  lockDoc,
  lockLoaded,
  rawItems,
  isUnlocked,
  cryptoKey,
  securityModalOpen,
  onCloseSecurityModal,
  onOpenSecurityModal,
  onSetupLock,
  onUnlock,
  onUpdateConfig,
  onRotateMasterPassword,
  onCreateItem,
  onUpdateItem,
  onDeleteItem,
}) => {
  // First-run setup form
  const [setupPw, setSetupPw] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupShow, setSetupShow] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);

  // Unlock flow (Step 1: Master Password, Step 2: Optional 6-digit Mobile OTP)
  const [unlockPw, setUnlockPw] = useState('');
  const [unlockShow, setUnlockShow] = useState(false);
  const [pendingUnlockKey, setPendingUnlockKey] = useState<CryptoKey | null>(null);
  const [pendingTotpSecret, setPendingTotpSecret] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  // Unlocked vault state
  const [decryptedItems, setDecryptedItems] = useState<DecryptedVaultItem[]>([]);
  const [decrypting, setDecrypting] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | VaultCategory>('All');
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<DecryptedVaultItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const clipboardTimerRef = useRef<number | null>(null);

  // Reset in-memory decrypted entries and reveal states immediately when locked
  useEffect(() => {
    if (!isUnlocked || !cryptoKey) {
      setDecryptedItems([]);
      setRevealedIds({});
      setConfirmDeleteId(null);
      setItemModalOpen(false);
      setEditingItem(null);
      setPendingUnlockKey(null);
      setPendingTotpSecret('');
      setOtpCode('');
      setUnlockPw('');
      setUnlockError('');
    }
  }, [isUnlocked, cryptoKey]);

  // Decrypt entries strictly in browser memory while unlocked
  useEffect(() => {
    if (!isUnlocked || !cryptoKey) return;
    let active = true;
    setDecrypting(true);

    void Promise.all(
      rawItems.map(async (raw) => {
        try {
          const plain = await decryptVaultText(cryptoKey, raw.passwordCipher, raw.passwordIv);
          let parsed: VaultSecretPayload;
          try {
            const candidate = JSON.parse(plain) as Partial<VaultSecretPayload>;
            parsed = {
              p: typeof candidate.p === 'string' ? candidate.p : plain,
              n: typeof candidate.n === 'string' ? candidate.n : '',
            };
          } catch {
            parsed = { p: plain, n: '' };
          }
          return {
            id: raw.id,
            entityName: raw.entityName,
            category: raw.category,
            username: raw.username,
            websiteUrl: raw.websiteUrl,
            password: parsed.p,
            secretNote: parsed.n,
            raw,
          };
        } catch {
          return {
            id: raw.id,
            entityName: raw.entityName,
            category: raw.category,
            username: raw.username,
            websiteUrl: raw.websiteUrl,
            password: 'Unable to decrypt',
            secretNote: '',
            raw,
          };
        }
      })
    ).then((list) => {
      if (!active) return;
      setDecryptedItems(list);
      setDecrypting(false);
    });

    return () => {
      active = false;
    };
  }, [isUnlocked, cryptoKey, rawItems]);

  useEffect(() => {
    return () => {
      if (clipboardTimerRef.current !== null) {
        window.clearTimeout(clipboardTimerRef.current);
      }
    };
  }, []);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return decryptedItems.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.entityName.toLowerCase().includes(q) ||
        item.username.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [decryptedItems, searchQuery, categoryFilter]);

  const handleCopy = (value: string, keyId: string, clearAfterDelay = false) => {
    if (!value) return;
    void navigator.clipboard.writeText(value);
    setCopiedKey(keyId);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === keyId ? null : prev));
    }, 1800);

    if (clearAfterDelay) {
      if (clipboardTimerRef.current !== null) {
        window.clearTimeout(clipboardTimerRef.current);
      }
      clipboardTimerRef.current = window.setTimeout(() => {
        // Attempt to clear password from clipboard after 20 seconds when tab is focused
        if (document.hasFocus()) {
          void navigator.clipboard.writeText('').catch(() => {});
        }
      }, 20000);
    }
  };

  const handleCreateVaultLock = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupError('');
    if (setupPw.length < 6) {
      setSetupError('Choose a Master Password with at least 6 characters.');
      return;
    }
    if (setupPw !== setupConfirm) {
      setSetupError('Passwords do not match.');
      return;
    }
    setSetupBusy(true);
    try {
      const { hashHex, saltHex, iterations } = await hashPassphrase(setupPw);
      const encryptionSalt = generateRandomSaltHex(16);
      const key = await deriveVaultAesKey(setupPw, encryptionSalt, iterations);
      await onSetupLock(
        {
          passwordHash: hashHex,
          salt: saltHex,
          encryptionSalt,
          iterations,
          totpEnabled: false,
          totpSecretCipher: '',
          totpSecretIv: '',
        },
        key
      );
      setSetupPw('');
      setSetupConfirm('');
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Unable to create vault lock.');
    } finally {
      setSetupBusy(false);
    }
  };

  const handleVerifyMasterPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockDoc) return;
    if (!unlockPw) {
      setUnlockError('Enter your Vault Master Password.');
      return;
    }
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const ok = await verifyPassphrase(
        unlockPw,
        lockDoc.passwordHash,
        lockDoc.salt,
        lockDoc.iterations
      );
      if (!ok) {
        setUnlockError('Incorrect Master Password. Please try again.');
        return;
      }
      const key = await deriveVaultAesKey(unlockPw, lockDoc.encryptionSalt, lockDoc.iterations);
      setUnlockPw('');

      if (lockDoc.totpEnabled && lockDoc.totpSecretCipher && lockDoc.totpSecretIv) {
        const plainSecret = await decryptVaultText(
          key,
          lockDoc.totpSecretCipher,
          lockDoc.totpSecretIv
        );
        setPendingUnlockKey(key);
        setPendingTotpSecret(plainSecret);
        return;
      }

      onUnlock(key);
    } catch {
      setUnlockError('Could not verify your Master Password in this browser.');
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingUnlockKey || !pendingTotpSecret) return;
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const ok = await verifyTotpCode(pendingTotpSecret, otpCode);
      if (!ok) {
        setUnlockError('Incorrect 6-digit OTP code. Enter the current code from your phone.');
        return;
      }
      const key = pendingUnlockKey;
      setPendingUnlockKey(null);
      setPendingTotpSecret('');
      setOtpCode('');
      onUnlock(key);
    } catch {
      setUnlockError('Unable to verify OTP code.');
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleSaveEntry = async (
    data: {
      entityName: string;
      category: VaultCategory;
      username: string;
      websiteUrl: string;
      password: string;
      secretNote: string;
    },
    editingId?: string
  ) => {
    if (!cryptoKey) throw new Error('Vault is locked.');
    const payload: VaultSecretPayload = { p: data.password, n: data.secretNote };
    const encrypted = await encryptVaultText(cryptoKey, JSON.stringify(payload));
    const docData = {
      entityName: data.entityName,
      category: data.category,
      username: data.username,
      websiteUrl: data.websiteUrl,
      passwordCipher: encrypted.cipherHex,
      passwordIv: encrypted.ivHex,
    };
    if (editingId) {
      await onUpdateItem(editingId, docData);
    } else {
      await onCreateItem(docData);
    }
  };

  if (!lockLoaded) {
    return (
      <div className="space-y-4">
        <div className="h-14 rounded-xl bg-slate-200/70 animate-pulse" />
        <div className="h-52 rounded-xl bg-slate-200/70 animate-pulse" />
      </div>
    );
  }

  // First-Run Setup Screen
  if (!lockDoc) {
    return (
      <div className="mx-auto flex max-w-lg flex-col justify-center py-6">
        <div className="rounded-xl border border-slate-200 bg-white p-7 sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-[#1E3A5F]">
            <ShieldCheck className="h-5 w-5" />
          </div>

          <h1 className="mt-5 text-center text-2xl font-semibold tracking-tight text-slate-900">
            Create Your Password Vault
          </h1>
          <p className="mt-2 text-center text-sm leading-relaxed text-slate-600">
            Store passwords for banks, email, portals, and apps — encrypted in your browser before anything is saved.
          </p>

          <div className="mt-6 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/70 px-4 text-xs text-slate-700">
            <div className="flex items-center gap-2.5 py-2.5">
              <Check className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
              <span>Layer 1: Verified Google account sign-in</span>
            </div>
            <div className="flex items-center gap-2.5 py-2.5">
              <KeyRound className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
              <span>Layer 2: Master Password (AES-256 encryption in browser)</span>
            </div>
            <div className="flex items-center gap-2.5 py-2.5">
              <Smartphone className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
              <span>Layer 3: Optional Mobile Phone OTP (Authenticator app)</span>
            </div>
          </div>

          <form onSubmit={handleCreateVaultLock} className="mt-6 space-y-4">
            <div className="relative">
              <label htmlFor="setup-vault-pw" className="block text-xs font-medium text-slate-600 mb-1.5">
                Vault Master Password
              </label>
              <input
                id="setup-vault-pw"
                type={setupShow ? 'text' : 'password'}
                value={setupPw}
                onChange={(e) => setSetupPw(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-11 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
              />
              <button
                type="button"
                aria-label={setupShow ? 'Hide password' : 'Show password'}
                onClick={() => setSetupShow((prev) => !prev)}
                className="absolute right-2 top-[34px] inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {setupShow ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <div>
              <label htmlFor="setup-vault-confirm" className="block text-xs font-medium text-slate-600 mb-1.5">
                Confirm Master Password
              </label>
              <input
                id="setup-vault-confirm"
                type={setupShow ? 'text' : 'password'}
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                placeholder="Re-enter Master Password"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
              />
            </div>

            <p className="text-[11px] leading-relaxed text-slate-500">
              Important: Remember your Master Password. Because passwords are encrypted with it inside your browser, they cannot be decrypted without it.
            </p>

            {setupError && <p className="text-xs text-red-700">{setupError}</p>}

            <button
              type="submit"
              disabled={setupBusy}
              className="min-h-[46px] w-full rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer"
            >
              {setupBusy ? 'Creating encrypted vault...' : 'Create Vault'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Multi-Layer Locked Screen
  if (!isUnlocked || !cryptoKey) {
    const awaitingOtp = Boolean(pendingUnlockKey && pendingTotpSecret);

    return (
      <div className="mx-auto flex min-h-[460px] max-w-md flex-col items-center justify-center py-10">
        <div className="w-full rounded-xl border border-slate-200 bg-white p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-[#1E3A5F]">
            {awaitingOtp ? <Smartphone className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </div>

          <h1 className="mt-5 text-center text-2xl font-semibold tracking-tight text-slate-900">
            {awaitingOtp ? 'Enter Mobile OTP' : 'Password Vault is locked'}
          </h1>
          <p className="mt-2 text-center text-sm leading-relaxed text-slate-600">
            {awaitingOtp
              ? 'Open your Authenticator app on your phone and enter the current 6-digit code.'
              : 'Enter your Master Password to decrypt your saved passwords in this browser.'}
          </p>

          <div className="mt-4 flex items-center justify-center gap-2 text-[11px] font-medium text-slate-500">
            <span>Google verified</span>
            <span aria-hidden="true">·</span>
            <span className={awaitingOtp ? 'text-emerald-700' : 'text-slate-700'}>
              {awaitingOtp ? 'Password verified' : 'Master Password'}
            </span>
            {lockDoc.totpEnabled && (
              <>
                <span aria-hidden="true">·</span>
                <span className={awaitingOtp ? 'text-[#1E3A5F] font-semibold' : 'text-slate-500'}>
                  Mobile OTP
                </span>
              </>
            )}
          </div>

          {!awaitingOtp ? (
            <form onSubmit={handleVerifyMasterPassword} className="mt-6 space-y-4">
              <div className="relative">
                <label htmlFor="vault-unlock-pw" className="sr-only">
                  Master Password
                </label>
                <input
                  id="vault-unlock-pw"
                  type={unlockShow ? 'text' : 'password'}
                  autoFocus
                  value={unlockPw}
                  onChange={(e) => setUnlockPw(e.target.value)}
                  placeholder="Enter Vault Master Password"
                  className="w-full min-h-[46px] rounded-lg border border-slate-300 bg-white pl-4 pr-11 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
                <button
                  type="button"
                  aria-label={unlockShow ? 'Hide password' : 'Show password'}
                  onClick={() => setUnlockShow((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {unlockShow ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {unlockError && <p className="text-xs text-red-700">{unlockError}</p>}

              <button
                type="submit"
                disabled={unlockBusy}
                className="min-h-[46px] w-full rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer"
              >
                {unlockBusy
                  ? 'Verifying...'
                  : lockDoc.totpEnabled
                    ? 'Continue to Mobile OTP'
                    : 'Unlock Vault'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
              <div>
                <label htmlFor="vault-otp-input" className="sr-only">
                  6-digit Mobile OTP
                </label>
                <input
                  id="vault-otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={7}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/[^\d\s]/g, ''))}
                  placeholder="000000"
                  className="w-full min-h-[50px] rounded-lg border border-slate-300 bg-white px-4 text-center font-mono text-xl tracking-[0.4em] text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>

              {unlockError && <p className="text-xs text-red-700">{unlockError}</p>}

              <button
                type="submit"
                disabled={unlockBusy || otpCode.replace(/\s+/g, '').length !== 6}
                className="min-h-[46px] w-full rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer"
              >
                {unlockBusy ? 'Verifying OTP...' : 'Verify & Unlock Vault'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setPendingUnlockKey(null);
                  setPendingTotpSecret('');
                  setOtpCode('');
                  setUnlockError('');
                }}
                className="w-full py-1 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Back to Master Password
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Unlocked Password Vault View
  return (
    <div className="space-y-5">
      {/* Search, Filter & Add Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search entities, emails, or categories..."
              className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenSecurityModal}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Smartphone className="h-3.5 w-3.5 text-[#1E3A5F]" />
              <span>{lockDoc.totpEnabled ? 'OTP On' : 'Add Mobile OTP'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setItemModalOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Password</span>
            </button>
          </div>
        </div>

        {/* Category segmented buttons */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {(['All', ...VAULT_CATEGORIES] as const).map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`shrink-0 min-h-[30px] rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Stored Entities List with Eye Hide / View in Front of Each Entry */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="hidden md:grid md:grid-cols-12 gap-4 border-b border-slate-200 bg-slate-50/70 px-5 py-2.5 text-xs font-medium text-slate-500">
          <div className="col-span-4">Entity &amp; Username</div>
          <div className="col-span-6">Password</div>
          <div className="col-span-2 text-right">Actions</div>
        </div>

        {decrypting ? (
          <div className="p-8 text-center text-sm text-slate-500">Decrypting vault entries...</div>
        ) : filteredItems.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <KeyRound className="mx-auto h-7 w-7 text-slate-300" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900">
              {decryptedItems.length === 0 ? 'No saved passwords yet' : 'No matching entities'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {decryptedItems.length === 0
                ? 'Add your first bank, email, app, or portal password to keep it encrypted and handy.'
                : 'Try clearing your search or selecting All categories.'}
            </p>
            {decryptedItems.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  setEditingItem(null);
                  setItemModalOpen(true);
                }}
                className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Password</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredItems.map((item) => {
              const isRevealed = Boolean(revealedIds[item.id]);
              const safeUrl = getSafeExternalUrl(item.websiteUrl);
              const userCopied = copiedKey === `user:${item.id}`;
              const pwCopied = copiedKey === `pw:${item.id}`;

              return (
                <div
                  key={item.id}
                  className="grid grid-cols-1 gap-3 px-5 py-4 md:grid-cols-12 md:items-center hover:bg-slate-50/70 transition-colors"
                >
                  {/* Entity & Username */}
                  <div className="md:col-span-4 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-sm font-semibold text-slate-900">
                        {item.entityName}
                      </span>
                      {safeUrl && (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${item.entityName}`}
                          className="shrink-0 text-slate-400 hover:text-[#1E3A5F]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 min-w-0">
                      <span>{item.category}</span>
                      {item.username && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[180px] text-slate-600">
                            {item.username}
                          </span>
                          <button
                            type="button"
                            aria-label={`Copy username for ${item.entityName}`}
                            onClick={() => handleCopy(item.username, `user:${item.id}`, false)}
                            className="inline-flex items-center text-slate-400 hover:text-[#1E3A5F] cursor-pointer"
                          >
                            {userCopied ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Password displayed right in front of entity with Eye Hide/View & Copy */}
                  <div className="md:col-span-6 min-w-0 space-y-1">
                    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
                      <span
                        className={`flex-1 min-w-0 truncate font-mono text-sm ${
                          isRevealed ? 'text-slate-900 select-all' : 'text-slate-500 tracking-widest'
                        }`}
                      >
                        {isRevealed ? item.password : '••••••••••••'}
                      </span>

                      <button
                        type="button"
                        aria-label={
                          isRevealed
                            ? `Hide password for ${item.entityName}`
                            : `Show password for ${item.entityName}`
                        }
                        title={isRevealed ? 'Hide password' : 'Show password'}
                        onClick={() =>
                          setRevealedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                        }
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-white hover:text-[#1E3A5F] cursor-pointer"
                      >
                        {isRevealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>

                      <button
                        type="button"
                        aria-label={`Copy password for ${item.entityName}`}
                        title="Copy password"
                        onClick={() => handleCopy(item.password, `pw:${item.id}`, true)}
                        className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:text-[#1E3A5F] cursor-pointer"
                      >
                        {pwCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="text-emerald-700">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    {isRevealed && item.secretNote && (
                      <p className="px-1 text-xs leading-relaxed text-slate-600">
                        Note: {item.secretNote}
                      </p>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div className="md:col-span-2 flex items-center justify-end gap-1">
                    {confirmDeleteId === item.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void onDeleteItem(item.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-label={`Edit ${item.entityName}`}
                          onClick={() => {
                            setEditingItem(item);
                            setItemModalOpen(true);
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${item.entityName}`}
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <p className="text-center text-xs text-slate-500">
        Passwords are encrypted in your browser (AES-256-GCM) and the vault auto-locks every time you leave this tab.
      </p>

      <VaultItemModal
        isOpen={itemModalOpen}
        editingItem={editingItem}
        onClose={() => setItemModalOpen(false)}
        onSave={handleSaveEntry}
      />

      <VaultSecurityModal
        isOpen={securityModalOpen}
        userEmail={userEmail}
        lockDoc={lockDoc}
        cryptoKey={cryptoKey}
        items={decryptedItems}
        onClose={onCloseSecurityModal}
        onUpdateConfig={onUpdateConfig}
        onRotateMasterPassword={onRotateMasterPassword}
      />
    </div>
  );
};
