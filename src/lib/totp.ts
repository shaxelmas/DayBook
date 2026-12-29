// Standards-compliant RFC 6238 TOTP (Google Authenticator / Apple Passwords / Authy)
// Implemented with Web Crypto HMAC-SHA1 — runs 100% locally in the browser with no external calls.

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecretBase32(byteLength = 20): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32ToBytes(secret: string): Uint8Array {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function formatSecretForDisplay(secret: string): string {
  return secret.replace(/[^A-Z2-7]/gi, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim();
}

export function buildTotpOtpAuthUrl(secretBase32: string, accountLabel: string): string {
  const issuer = 'Daybook';
  const cleanAccount = (accountLabel || 'Password Vault').trim().slice(0, 64);
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(cleanAccount)}`;
  const params = new URLSearchParams({
    secret: secretBase32.replace(/[^A-Z2-7]/gi, '').toUpperCase(),
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

async function computeTotpAtCounter(secretBytes: Uint8Array, counter: number): Promise<string> {
  const counterBytes = new Uint8Array(8);
  let remaining = counter;
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = remaining & 0xff;
    remaining = Math.floor(remaining / 256);
  }

  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, counterBytes as BufferSource)
  );
  const offset = signature[signature.length - 1] & 0x0f;
  const binary =
    ((signature[offset] & 0x7f) << 24) |
    ((signature[offset + 1] & 0xff) << 16) |
    ((signature[offset + 2] & 0xff) << 8) |
    (signature[offset + 3] & 0xff);

  const code = binary % 1000000;
  return String(code).padStart(6, '0');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyTotpCode(
  secretBase32: string,
  userInput: string,
  windowSteps = 1
): Promise<boolean> {
  const cleanCode = userInput.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;

  const secretBytes = base32ToBytes(secretBase32);
  if (secretBytes.length === 0) return false;

  const currentCounter = Math.floor(Date.now() / 1000 / 30);
  let matched = false;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = await computeTotpAtCounter(secretBytes, currentCounter + delta);
    if (constantTimeEqual(candidate, cleanCode)) {
      matched = true;
    }
  }
  return matched;
}
