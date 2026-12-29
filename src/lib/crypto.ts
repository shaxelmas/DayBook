// Client-side PBKDF2-SHA256 hashing & AES-GCM-256 encryption using Web Crypto API

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0) {
    throw new Error('Invalid hex string length.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export const DEFAULT_PBKDF2_ITERATIONS = 120000;

export function generateRandomSaltHex(byteLength = 16): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function hashPassphrase(
  passphrase: string,
  saltHex?: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS
): Promise<{ hashHex: string; saltHex: string; iterations: number }> {
  const encoder = new TextEncoder();
  const saltBytes = saltHex
    ? hexToBytes(saltHex)
    : crypto.getRandomValues(new Uint8Array(16));

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return {
    hashHex: bytesToHex(new Uint8Array(derived)),
    saltHex: bytesToHex(saltBytes),
    iterations,
  };
}

export async function verifyPassphrase(
  passphrase: string,
  expectedHashHex: string,
  saltHex: string,
  iterations: number
): Promise<boolean> {
  const { hashHex } = await hashPassphrase(passphrase, saltHex, iterations);
  if (hashHex.length !== expectedHashHex.length) return false;
  // Constant-time comparison
  let diff = 0;
  for (let i = 0; i < hashHex.length; i++) {
    diff |= hashHex.charCodeAt(i) ^ expectedHashHex.charCodeAt(i);
  }
  return diff === 0;
}

// Derive an AES-GCM-256 CryptoKey kept exclusively in memory while the vault is unlocked.
export async function deriveVaultAesKey(
  passphrase: string,
  encryptionSaltHex: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const saltBytes = hexToBytes(encryptionSaltHex);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptVaultText(
  key: CryptoKey,
  plaintext: string
): Promise<{ cipherHex: string; ivHex: string }> {
  const encoder = new TextEncoder();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoder.encode(plaintext)
  );
  return {
    cipherHex: bytesToHex(new Uint8Array(encrypted)),
    ivHex: bytesToHex(iv),
  };
}

export async function decryptVaultText(
  key: CryptoKey,
  cipherHex: string,
  ivHex: string
): Promise<string> {
  const decoder = new TextDecoder();
  const cipherBytes = hexToBytes(cipherHex);
  const ivBytes = hexToBytes(ivHex);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes as BufferSource },
    key,
    cipherBytes as BufferSource
  );
  return decoder.decode(decrypted);
}

export function generateStrongPassword(length = 16): string {
  const safeLen = Math.max(12, Math.min(32, length));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?-_+=';
  const all = upper + lower + digits + symbols;

  const pick = (pool: string): string => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < safeLen) {
    chars.push(pick(all));
  }

  // Fisher-Yates shuffle with CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
