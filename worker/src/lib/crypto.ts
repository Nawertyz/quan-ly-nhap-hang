/**
 * Password hashing with PBKDF2-SHA256 from Web Crypto (no native modules on Workers).
 * Format: pbkdf2-sha256$<iterations>$<salt base64>$<hash base64>.
 * Legacy bcrypt hashes copied from Supabase Auth ($2a$/$2b$) are verified with bcryptjs and replaced by a
 * PBKDF2 hash after the first successful login (see routes/auth.ts).
 */
import bcrypt from 'bcryptjs';

const encoder = new TextEncoder();
export const DEFAULT_ITERATIONS = 20_000;
const MAX_ITERATIONS = 200_000;

export const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string): Uint8Array => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const toHex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, iterations);
  return `pbkdf2-sha256$${iterations}$${toBase64(salt)}$${toBase64(hash)}`;
}

export const isLegacyBcrypt = (stored: string): boolean => /^\$2[aby]\$\d{2}\$/.test(stored);

export async function verifyPassword(
  password: string,
  stored: string,
  options: { targetIterations?: number; allowBcrypt?: boolean } = {},
): Promise<{ ok: boolean; needsRehash: boolean }> {
  const target = options.targetIterations ?? DEFAULT_ITERATIONS;
  if (isLegacyBcrypt(stored)) {
    if (!options.allowBcrypt) return { ok: false, needsRehash: false };
    const ok = await bcrypt.compare(password, stored);
    return { ok, needsRehash: ok };
  }
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return { ok: false, needsRehash: false };
  const iterations = Number.parseInt(parts[1], 10);
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) {
    return { ok: false, needsRehash: false };
  }
  const expected = fromBase64(parts[3]);
  const actual = await derive(password, fromBase64(parts[2]), iterations);
  return { ok: timingSafeEqual(actual, expected), needsRehash: iterations < target };
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const data = typeof value === 'string' ? encoder.encode(value) : value;
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
}

/** 256-bit random token, URL-safe. */
export function randomToken(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
