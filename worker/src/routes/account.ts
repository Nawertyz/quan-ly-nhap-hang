/**
 * Authentication, the signed-in user's profile and store membership
 * (replaces supabase.auth.*, profiles policies and create_first_store()).
 */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { createSession, destroySession, requireAuth, resolveUser, sessionCookie } from '../lib/auth';
import { hashPassword, verifyPassword, DEFAULT_ITERATIONS } from '../lib/crypto';
import { first, newId, Tx } from '../lib/db';
import { ApiError, forbidden, invalid, unauthenticated } from '../lib/errors';
import { readJson } from '../lib/http';
import { assertStrongPassword } from '../lib/password';
import * as ser from '../lib/serialize';
import { nowIso } from '../lib/time';
import * as v from '../lib/validate';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;

export const account = new Hono<AppEnv>();

const iterations = (env: AppEnv['Bindings']): number => {
  const n = Number.parseInt(env.PASSWORD_ITERATIONS ?? '', 10);
  return Number.isSafeInteger(n) && n >= 10_000 && n <= 200_000 ? n : DEFAULT_ITERATIONS;
};

account.post('/auth/login', async (c) => {
  const body = await readJson(c.req.raw);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) throw invalid('Nhập email và mật khẩu.');
  const since = new Date(Date.now() - LOGIN_WINDOW_MS).toISOString();
  const recent = await first<{ n: number }>(c.env, 'SELECT COUNT(*) AS n FROM login_attempts WHERE email = ? AND attempted_at > ?', email, since);
  if ((recent?.n ?? 0) >= LOGIN_MAX_FAILURES) {
    throw new ApiError(429, 'too_many_attempts', 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.');
  }
  const user = await first<{ id: string; email: string; password_hash: string; disabled: number }>(
    c.env,
    'SELECT id, email, password_hash, disabled FROM users WHERE email = ?',
    email,
  );
  const result = user
    ? await verifyPassword(password, user.password_hash, { targetIterations: iterations(c.env), allowBcrypt: c.env.ALLOW_LEGACY_BCRYPT === '1' })
    : (await hashPassword(password, 1_000), { ok: false, needsRehash: false }); // similar work for unknown emails
  if (!user || !result.ok || user.disabled === 1) {
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM login_attempts WHERE attempted_at < ?').bind(since),
      c.env.DB.prepare('INSERT INTO login_attempts (email) VALUES (?)').bind(email),
    ]);
    throw new ApiError(400, 'invalid_credentials', 'Email hoặc mật khẩu không đúng.');
  }
  const stmts = [c.env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email)];
  if (result.needsRehash) {
    stmts.push(c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(password, iterations(c.env)), user.id));
  }
  await c.env.DB.batch(stmts);
  c.header('Set-Cookie', await createSession(c.env, c.req.raw, user.id));
  return c.json({ user: { id: user.id, email: user.email } });
});

account.post('/auth/logout', async (c) => {
  await destroySession(c.env, c.req.raw);
  c.header('Set-Cookie', sessionCookie(c.req.raw, '', 0));
  return c.json({ ok: true });
});

account.get('/auth/session', async (c) => {
  const user = await resolveUser(c.env, c.req.raw);
  return c.json({ user });
});

account.use('/me/*', requireAuth);
account.use('/stores', requireAuth);

/** Change password: re-verify the current password, then end every other session. */
account.post('/me/password', async (c) => {
  const body = await readJson(c.req.raw);
  const user = c.get('user');
  const row = await first<{ password_hash: string }>(c.env, 'SELECT password_hash FROM users WHERE id = ?', user.id);
  if (!row) throw unauthenticated();
  const check = await verifyPassword(String(body.current_password ?? ''), row.password_hash, { allowBcrypt: c.env.ALLOW_LEGACY_BCRYPT === '1' });
  if (!check.ok) throw new ApiError(400, 'invalid_credentials', 'Mật khẩu hiện tại không đúng.');
  const next = assertStrongPassword(body.new_password);
  if (next === body.current_password) throw invalid('Mật khẩu mới phải khác mật khẩu hiện tại.');
  const hash = await hashPassword(next, iterations(c.env));
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?').bind(hash, nowIso(), user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
  ]);
  c.header('Set-Cookie', await createSession(c.env, c.req.raw, user.id));
  return c.json({ ok: true });
});

/** First membership of the user (fetchMembership in the original frontend). */
account.get('/me/membership', async (c) => {
  const row = await first<Record<string, unknown>>(
    c.env,
    `SELECT m.role AS member_role, s.* FROM store_members m JOIN stores s ON s.id = m.store_id
      WHERE m.user_id = ? ORDER BY m.created_at, m.store_id LIMIT 1`,
    c.get('user').id,
  );
  if (!row) return c.json(null);
  const { member_role, ...store } = row;
  return c.json({ role: member_role, store: ser.store(store) });
});

account.get('/me/profile', async (c) => {
  const p = await first(c.env, 'SELECT id, display_name, avatar_url FROM profiles WHERE id = ?', c.get('user').id);
  return c.json(p);
});

account.patch('/me/profile', async (c) => {
  const body = await readJson(c.req.raw);
  const user = c.get('user');
  const tx = new Tx(c.env.DB, user.id, null);
  if ('display_name' in body) {
    tx.add('UPDATE profiles SET display_name = ?, updated_at = ? WHERE id = ?', v.text(body.display_name, 'Tên hiển thị', 1, 80), nowIso(), user.id);
  }
  if ('avatar_url' in body) {
    const path = body.avatar_url === null ? null : String(body.avatar_url);
    if (path !== null && !path.startsWith(`${user.id}/`)) throw forbidden('Ảnh đại diện không thuộc tài khoản này.');
    const prev = await first<{ avatar_url: string | null }>(c.env, 'SELECT avatar_url FROM profiles WHERE id = ?', user.id);
    tx.add('UPDATE profiles SET avatar_url = ?, updated_at = ? WHERE id = ?', path, nowIso(), user.id);
    // The previous avatar is no longer referenced: remove it in the same batch.
    if (prev?.avatar_url && prev.avatar_url !== path) tx.add("DELETE FROM files WHERE bucket = 'avatars' AND path = ?", prev.avatar_url);
  }
  await tx.commit();
  return c.json(await first(c.env, 'SELECT id, display_name, avatar_url FROM profiles WHERE id = ?', user.id));
});

/** create_first_store(): only when the system has no store yet. */
account.post('/stores', async (c) => {
  const body = await readJson(c.req.raw);
  const user = c.get('user');
  if (await first(c.env, 'SELECT 1 AS x FROM stores LIMIT 1')) {
    throw forbidden('Hệ thống đã có cửa hàng. Hãy nhờ chủ cửa hàng cấp quyền cho tài khoản này.');
  }
  const id = newId();
  const name = v.optText(body.name, 120) ?? 'Naw Store';
  const tx = new Tx(c.env.DB, user.id, null);
  tx.add('INSERT INTO stores (id, name) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM stores)', id, name).expectChanged();
  tx.add("INSERT INTO store_members (store_id, user_id, role) VALUES (?, ?, 'owner')", id, user.id);
  try {
    await tx.commit();
  } catch {
    throw forbidden('Hệ thống đã có cửa hàng. Hãy nhờ chủ cửa hàng cấp quyền cho tài khoản này.');
  }
  return c.json({ id }, 201);
});
