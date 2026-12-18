/**
 * Sessions and store-level authorization (replaces Supabase Auth + Row Level Security).
 *
 * - A session is a random 256-bit token in an HttpOnly, SameSite=Strict cookie; only its SHA-256 is stored.
 * - Every state-changing request must carry the header X-Naw-Client: 1. Browsers cannot send custom headers
 *   cross-site without a CORS preflight (which this API never approves), so this blocks CSRF.
 * - Store permissions mirror the original RLS helpers: is_store_member / can_write (owner, staff) / is_store_owner.
 */
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv, Env, Role, SessionUser } from '../env';
import { first } from './db';
import { forbidden, unauthenticated, ApiError } from './errors';
import { randomToken, sha256Hex } from './crypto';

export const SESSION_COOKIE = 'naw_session';
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export const sessionDays = (env: Env): number => {
  const n = Number.parseInt(env.SESSION_DAYS ?? '', 10);
  return Number.isSafeInteger(n) && n > 0 && n <= 90 ? n : 30;
};

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function sessionCookie(request: Request, token: string, maxAgeSeconds: number): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

export async function createSession(env: Env, request: Request, userId: string): Promise<string> {
  const token = randomToken();
  const days = sessionDays(env);
  const expires = new Date(Date.now() + days * 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(userId, new Date().toISOString()),
    env.DB.prepare('INSERT INTO sessions (id_hash, user_id, expires_at, user_agent) VALUES (?, ?, ?, ?)').bind(
      await sha256Hex(token),
      userId,
      expires,
      (request.headers.get('user-agent') ?? '').slice(0, 200),
    ),
  ]);
  return sessionCookie(request, token, days * 86_400);
}

export async function destroySession(env: Env, request: Request): Promise<void> {
  const token = readCookie(request.headers.get('cookie'), SESSION_COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha256Hex(token)).run();
}

/** Resolves the session cookie to a user, or null. Extends the session at most once per hour. */
export async function resolveUser(env: Env, request: Request): Promise<SessionUser | null> {
  const token = readCookie(request.headers.get('cookie'), SESSION_COOKIE);
  if (!token || token.length > 100) return null;
  const idHash = await sha256Hex(token);
  const row = await first<{ id: string; email: string; disabled: number; expires_at: string; last_seen_at: string }>(
    env,
    `SELECT u.id, u.email, u.disabled, s.expires_at, s.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`,
    idHash,
  );
  if (!row || row.disabled === 1 || row.expires_at <= new Date().toISOString()) return null;
  if (Date.now() - Date.parse(row.last_seen_at) > TOUCH_INTERVAL_MS) {
    const expires = new Date(Date.now() + sessionDays(env) * 86_400_000).toISOString();
    await env.DB.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id_hash = ?')
      .bind(new Date().toISOString(), expires, idHash)
      .run();
  }
  return { id: row.id, email: row.email };
}

/** Rejects state-changing requests without the client header (CSRF protection). */
export const csrfGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.header('x-naw-client') !== '1') {
    throw new ApiError(403, '42501', 'Yêu cầu không hợp lệ (thiếu header bảo vệ CSRF).');
  }
  await next();
};

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await resolveUser(c.env, c.req.raw);
  if (!user) throw unauthenticated();
  c.set('user', user);
  await next();
};

export async function roleOf(env: Env, storeId: string, userId: string): Promise<Role | null> {
  const row = await first<{ role: Role }>(env, 'SELECT role FROM store_members WHERE store_id = ? AND user_id = ?', storeId, userId);
  return row?.role ?? null;
}

/** is_store_member(): any role may read the store's data. */
export async function requireMember(c: Context<AppEnv>, storeId: string): Promise<Role> {
  const role = await roleOf(c.env, storeId, c.get('user').id);
  if (!role) throw forbidden('Bạn không phải thành viên của cửa hàng này.');
  return role;
}

/** can_write(): owner or staff (assert_can_write() in the original functions). */
export async function requireWrite(c: Context<AppEnv>, storeId: string): Promise<Role> {
  const role = await roleOf(c.env, storeId, c.get('user').id);
  if (role !== 'owner' && role !== 'staff') throw forbidden('Bạn không có quyền thao tác trên cửa hàng này.');
  return role;
}

/** is_store_owner(). */
export async function requireOwner(c: Context<AppEnv>, storeId: string, message?: string): Promise<void> {
  const role = await roleOf(c.env, storeId, c.get('user').id);
  if (role !== 'owner') throw forbidden(message ?? 'Chỉ chủ cửa hàng được thực hiện thao tác này.');
}
