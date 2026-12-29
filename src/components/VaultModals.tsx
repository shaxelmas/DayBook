import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  deriveVaultAesKey,
  encryptVaultText,
  generateRandomSaltHex,
  generateStrongPassword,
  hashPassphrase,
  verifyPassphrase,
} from '../lib/crypto';
import {
  SCHEMA_LIMITS,
  VAULT_CATEGORIES,
  type VaultCategory,
  type VaultItemDoc,
  type VaultLockDoc,
  type VaultSecretPayload,
} from '../lib/schema';
import {
  buildTotpOtpAuthUrl,
  formatSecretForDisplay,
  generateTotpSecretBase32,
  verifyTotpCode,
} from '../lib/totp';

export interface DecryptedVaultItem {
  id: string;
  entityName: string;
  category: VaultCategory;
  username: string;
  websiteUrl: string;
  password: string;
  secretNote: string;
  raw: VaultItemDoc;
}

interface ItemModalProps {
  isOpen: boolean;
  editingItem: DecryptedVaultItem | null;
  onClose: () => void;
  onSave: (
    data: {
      entityName: string;
      category: VaultCategory;
      username: string;
      websiteUrl: string;
      password: string;
      secretNote: string;
    },
    editingId?: string
  ) => Promise<void>;
}

export const VaultItemModal: React.FC<ItemModalProps> = ({
  isOpen,
  editingItem,
  onClose,
  onSave,
}) => {
  const [entityName, setEntityName] = useState('');
  const [category, setCategory] = useState<VaultCategory>('Other');
  const [username, setUsername] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [password, setPassword] = useState('');
  const [secretNote, setSecretNote] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setShowPassword(false);
    if (editingItem) {
      setEntityName(editingItem.entityName);
      setCategory(editingItem.category);
      setUsername(editingItem.username);
      setWebsiteUrl(editingItem.websiteUrl);
      setPassword(editingItem.password);
      setSecretNote(editingItem.secretNote);
    } else {
      setEntityName('');
      setCategory('Other');
      setUsername('');
      setWebsiteUrl('');
      setPassword('');
      setSecretNote('');
    }
  }, [isOpen, editingItem]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entityName.trim()) {
      setError('Enter an account or entity name (e.g., Gmail, Bank, Netflix).');
      return;
    }
    if (!password) {
      setError('Enter or generate a password to save.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          entityName: entityName.trim(),
          category,
          username: username.trim(),
          websiteUrl: websiteUrl.trim(),
          password,
          secretNote: secretNote.trim(),
        },
        editingItem?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save encrypted entry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <KeyRound className="h-4 w-4 text-[#1E3A5F]" />
            <span>{editingItem ? 'Edit Saved Password' : 'Add Saved Password'}</span>
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="vault-entity" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Entity / App / Website
                </label>
                <input
                  id="vault-entity"
                  type="text"
                  maxLength={SCHEMA_LIMITS.vaultEntityMax}
                  autoFocus
                  value={entityName}
                  onChange={(e) => setEntityName(e.target.value)}
                  placeholder="e.g., Gmail, HDFC Bank, Netflix"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="vault-cat" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Category
                </label>
                <select
                  id="vault-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as VaultCategory)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                >
                  {VAULT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="vault-user" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Username / Email / ID
                </label>
                <input
                  id="vault-user"
                  type="text"
                  maxLength={SCHEMA_LIMITS.vaultUsernameMax}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="vault-url" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Website URL (optional)
                </label>
                <input
                  id="vault-url"
                  type="text"
                  maxLength={SCHEMA_LIMITS.vaultWebsiteMax}
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="vault-pw" className="text-xs font-medium text-slate-600">
                  Password (encrypted in your browser)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generateStrongPassword(16));
                    setShowPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Generate strong</span>
                </button>
              </div>
              <div className="relative">
                <input
                  id="vault-pw"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-11 text-sm font-mono text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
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
            </div>

            <div>
              <label htmlFor="vault-note" className="block text-xs font-medium text-slate-600 mb-1.5">
                Encrypted Note / PIN Hint (optional)
              </label>
              <textarea
                id="vault-note"
                rows={2}
                maxLength={SCHEMA_LIMITS.vaultSecretNoteMax}
                value={secretNote}
                onChange={(e) => setSecretNote(e.target.value)}
                placeholder="Security question hint, recovery email, or backup note..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none resize-none"
              />
            </div>

            {error && <p className="text-xs text-red-700">{error}</p>}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-lg px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] rounded-lg bg-[#1E3A5F] px-5 py-2 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Encrypting...' : editingItem ? 'Save Changes' : 'Save Encrypted'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface SecurityModalProps {
  isOpen: boolean;
  userEmail: string;
  lockDoc: VaultLockDoc;
  cryptoKey: CryptoKey;
  items: DecryptedVaultItem[];
  onClose: () => void;
  onUpdateConfig: (nextConfig: Omit<VaultLockDoc, 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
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
}

export const VaultSecurityModal: React.FC<SecurityModalProps> = ({
  isOpen,
  userEmail,
  lockDoc,
  cryptoKey,
  items,
  onClose,
  onUpdateConfig,
  onRotateMasterPassword,
}) => {
  const [tab, setTab] = useState<'otp' | 'password'>('otp');
  const [pendingSecret, setPendingSecret] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [disablePw, setDisablePw] = useState('');

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setNotice('');
    setOtpInput('');
    setDisablePw('');
    setCurrentPw('');
    setNewPw('');
    setConfirmPw('');
    setCopiedSecret(false);

    if (!lockDoc.totpEnabled) {
      const secret = generateTotpSecretBase32();
      setPendingSecret(secret);
      const otpUrl = buildTotpOtpAuthUrl(secret, userEmail || 'Daybook Vault');
      void QRCode.toDataURL(otpUrl, {
        width: 192,
        margin: 1,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      }).then(setQrDataUrl);
    } else {
      setPendingSecret('');
      setQrDataUrl('');
    }
  }, [isOpen, lockDoc.totpEnabled, userEmail]);

  if (!isOpen) return null;

  const handleEnableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const ok = await verifyTotpCode(pendingSecret, otpInput);
    if (!ok) {
      setError('That 6-digit code does not match. Check the clock on your phone and try the current code.');
      return;
    }
    setSaving(true);
    try {
      const enc = await encryptVaultText(cryptoKey, pendingSecret);
      await onUpdateConfig({
        passwordHash: lockDoc.passwordHash,
        salt: lockDoc.salt,
        encryptionSalt: lockDoc.encryptionSalt,
        iterations: lockDoc.iterations,
        totpEnabled: true,
        totpSecretCipher: enc.cipherHex,
        totpSecretIv: enc.ivHex,
      });
      setNotice('Mobile OTP protection is now active! Both your Master Password and 6-digit phone code will be required to unlock.');
      setOtpInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enable Mobile OTP.');
    } finally {
      setSaving(false);
    }
  };

  const handleDisableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const ok = await verifyPassphrase(
      disablePw,
      lockDoc.passwordHash,
      lockDoc.salt,
      lockDoc.iterations
    );
    if (!ok) {
      setError('Current Master Password is incorrect.');
      return;
    }
    setSaving(true);
    try {
      await onUpdateConfig({
        passwordHash: lockDoc.passwordHash,
        salt: lockDoc.salt,
        encryptionSalt: lockDoc.encryptionSalt,
        iterations: lockDoc.iterations,
        totpEnabled: false,
        totpSecretCipher: '',
        totpSecretIv: '',
      });
      setDisablePw('');
      setNotice('Mobile OTP removed. Your vault remains encrypted with your Master Password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove Mobile OTP.');
    } finally {
      setSaving(false);
    }
  };

  const handleRotatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const ok = await verifyPassphrase(
      currentPw,
      lockDoc.passwordHash,
      lockDoc.salt,
      lockDoc.iterations
    );
    if (!ok) {
      setError('Current Master Password is incorrect.');
      return;
    }
    if (newPw.length < 6) {
      setError('Choose a new Master Password with at least 6 characters.');
      return;
    }
    if (newPw !== confirmPw) {
      setError('New passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      const { hashHex, saltHex, iterations } = await hashPassphrase(newPw);
      const nextEncSalt = generateRandomSaltHex(16);
      const nextKey = await deriveVaultAesKey(newPw, nextEncSalt, iterations);

      // Re-encrypt existing TOTP secret with the new Master Password key if enabled
      let nextTotpCipher = '';
      let nextTotpIv = '';
      if (lockDoc.totpEnabled && lockDoc.totpSecretCipher && lockDoc.totpSecretIv) {
        const { decryptVaultText } = await import('../lib/crypto');
        const plainSecret = await decryptVaultText(
          cryptoKey,
          lockDoc.totpSecretCipher,
          lockDoc.totpSecretIv
        );
        const reenc = await encryptVaultText(nextKey, plainSecret);
        nextTotpCipher = reenc.cipherHex;
        nextTotpIv = reenc.ivHex;
      }

      // Re-encrypt every saved password entry cleanly
      const reencryptedItems = await Promise.all(
        items.map(async (item) => {
          const payload: VaultSecretPayload = { p: item.password, n: item.secretNote };
          const enc = await encryptVaultText(nextKey, JSON.stringify(payload));
          return {
            id: item.id,
            entityName: item.entityName,
            category: item.category,
            username: item.username,
            websiteUrl: item.websiteUrl,
            passwordCipher: enc.cipherHex,
            passwordIv: enc.ivHex,
          };
        })
      );

      await onRotateMasterPassword(
        {
          passwordHash: hashHex,
          salt: saltHex,
          encryptionSalt: nextEncSalt,
          iterations,
          totpEnabled: lockDoc.totpEnabled,
          totpSecretCipher: nextTotpCipher,
          totpSecretIv: nextTotpIv,
        },
        nextKey,
        reencryptedItems
      );

      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setNotice('Master Password updated and all saved passwords were re-encrypted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Master Password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-[#1E3A5F]" />
            <span>Vault Multi-Layer Security</span>
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1 border-b border-slate-200 bg-slate-50/70 px-6 py-2">
          <button
            type="button"
            onClick={() => {
              setTab('otp');
              setError('');
              setNotice('');
            }}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium cursor-pointer ${
              tab === 'otp' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>Mobile Phone OTP</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('password');
              setError('');
              setNotice('');
            }}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium cursor-pointer ${
              tab === 'password' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Master Password</span>
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
              {notice}
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}

          {tab === 'otp' ? (
            lockDoc.totpEnabled ? (
              <form onSubmit={handleDisableTotp} className="space-y-4">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-4 text-xs leading-relaxed text-emerald-950">
                  <p className="font-semibold">Mobile Phone OTP is enabled</p>
                  <p className="mt-1">
                    Layer 1 (Google Account) + Layer 2 (Master Password) + Layer 3 (6-digit mobile authenticator OTP) are all required to view your passwords.
                  </p>
                </div>

                <div>
                  <label htmlFor="disable-otp-pw" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Enter Master Password to disable Mobile OTP
                  </label>
                  <input
                    id="disable-otp-pw"
                    type="password"
                    value={disablePw}
                    onChange={(e) => setDisablePw(e.target.value)}
                    placeholder="Current Master Password"
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving || !disablePw}
                  className="min-h-[40px] rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Updating...' : 'Disable Mobile OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleEnableTotp} className="space-y-4">
                <p className="text-xs leading-relaxed text-slate-600">
                  Pair your phone with <strong>Google Authenticator</strong>, <strong>Apple Passwords</strong>, <strong>Microsoft Authenticator</strong>, or <strong>Authy</strong>. Every time you unlock your vault, you&apos;ll enter both your Master Password and the rotating 6-digit OTP code from your phone.
                </p>

                {qrDataUrl && (
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <img
                      src={qrDataUrl}
                      alt="Scan this QR code with your mobile authenticator app"
                      className="h-44 w-44 rounded-lg border border-slate-200 bg-white p-1.5"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <code className="rounded bg-white px-2.5 py-1 font-mono text-[11px] text-slate-800 border border-slate-200">
                        {formatSecretForDisplay(pendingSecret)}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(pendingSecret);
                          setCopiedSecret(true);
                          window.setTimeout(() => setCopiedSecret(false), 1800);
                        }}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        {copiedSecret ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedSecret ? 'Copied' : 'Copy key'}</span>
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="verify-otp" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Enter the 6-digit code shown on your phone to activate
                  </label>
                  <input
                    id="verify-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={7}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/[^\d\s]/g, ''))}
                    placeholder="123456"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 text-center font-mono text-lg tracking-[0.35em] text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving || otpInput.replace(/\s+/g, '').length !== 6}
                  className="min-h-[42px] w-full rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Activating...' : 'Verify & Enable Mobile OTP'}
                </button>

                <p className="text-[11px] leading-relaxed text-slate-500 border-t border-slate-100 pt-3">
                  Note: Authenticator app OTP works immediately on iPhone &amp; Android with no cellular signal required. Carrier SMS OTP requires enabling Phone Authentication in Firebase Console.
                </p>
              </form>
            )
          ) : (
            <form onSubmit={handleRotatePassword} className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-600">
                Changing your Master Password automatically re-encrypts all {items.length} saved {items.length === 1 ? 'entry' : 'entries'} with a brand-new encryption key in your browser.
              </p>

              <div>
                <label htmlFor="v-cur" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Current Master Password
                </label>
                <input
                  id="v-cur"
                  type="password"
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="v-new" className="block text-xs font-medium text-slate-600 mb-1.5">
                  New Master Password
                </label>
                <input
                  id="v-new"
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="v-conf" className="block text-xs font-medium text-slate-600 mb-1.5">
                  Confirm New Master Password
                </label>
                <input
                  id="v-conf"
                  type="password"
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] w-full rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Re-encrypting vault...' : 'Update Master Password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
