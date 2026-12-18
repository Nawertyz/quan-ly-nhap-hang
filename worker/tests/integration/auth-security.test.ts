import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import bcrypt from 'bcryptjs';
import { as, call, login, ok, seed, OWNER_A, OWNER_B, PASSWORD, STAFF_A, STORE_A, STORE_B, VIEWER_A } from './helpers';

beforeAll(seed);

describe('sessions (replaces Supabase Auth)', () => {
  it('sets an HttpOnly SameSite=Strict cookie and never returns the hash', async () => {
    const res = await call(null, 'POST', '/api/auth/login', { email: 'OWNER-A@test.vn ', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('pbkdf2');
    const raw = await (await import('cloudflare:workers')).exports.default.fetch(
      new Request('https://naw.test/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-naw-client': '1' },
        body: JSON.stringify({ email: 'owner-a@test.vn', password: PASSWORD }),
      }),
    );
    const cookie = raw.headers.get('set-cookie')!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Secure/);
    const stored = await env.DB.prepare('SELECT id_hash FROM sessions LIMIT 1').first<{ id_hash: string }>();
    expect(cookie).not.toContain(stored!.id_hash);
  });

  it('gives the same message for unknown email and wrong password', async () => {
    const a = await call(null, 'POST', '/api/auth/login', { email: 'nobody@test.vn', password: 'x' });
    const b = await call(null, 'POST', '/api/auth/login', { email: 'staff-a@test.vn', password: 'wrong-password1' });
    expect(a.status).toBe(400);
    expect(a.body.message).toBe('Email hoặc mật khẩu không đúng.');
    expect(b.body.message).toBe(a.body.message);
  });

  it('throttles repeated failures per email', async () => {
    for (let i = 0; i < 8; i++) await call(null, 'POST', '/api/auth/login', { email: 'victim@test.vn', password: `bad${i}` });
    const r = await call(null, 'POST', '/api/auth/login', { email: 'victim@test.vn', password: 'bad' });
    expect(r.status).toBe(429);
  });

  it('rejects state-changing requests without the CSRF header', async () => {
    const cookie = await login(OWNER_A);
    const r = await (await import('cloudflare:workers')).exports.default.fetch(
      new Request(`https://naw.test/api/stores/${STORE_A}/customers`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'CSRF' }),
      }),
    );
    expect(r.status).toBe(403);
  });

  it('requires a session for data and reports expiry as 28000', async () => {
    const r = await call(null, 'GET', `/api/stores/${STORE_A}/products`);
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('28000');
    const bogus = await call('naw_session=forged-token', 'GET', `/api/stores/${STORE_A}/products`);
    expect(bogus.status).toBe(401);
  });

  it('logout revokes the session server-side', async () => {
    const res = await call(null, 'POST', '/api/auth/login', { email: 'viewer-a@test.vn', password: PASSWORD });
    const cookie = res.cookie!;
    expect((await call(cookie, 'GET', '/api/me/profile')).status).toBe(200);
    await call(cookie, 'POST', '/api/auth/logout');
    expect((await call(cookie, 'GET', '/api/me/profile')).status).toBe(401);
  });

  it('accepts migrated Supabase bcrypt hashes once and upgrades them to PBKDF2', async () => {
    const id = '00000000-0000-4000-8000-0000000000c9';
    await env.DB.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').bind(id, 'legacy@test.vn', bcrypt.hashSync('Legacy123', 4)).run();
    const r = await call(null, 'POST', '/api/auth/login', { email: 'legacy@test.vn', password: 'Legacy123' });
    expect(r.status).toBe(200);
    const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(id).first<{ password_hash: string }>();
    expect(row!.password_hash.startsWith('pbkdf2-sha256$')).toBe(true);
    expect((await call(null, 'POST', '/api/auth/login', { email: 'legacy@test.vn', password: 'Legacy123' })).status).toBe(200);
  });

  it('changes password only with the current one, enforces strength and ends other sessions', async () => {
    const id = '00000000-0000-4000-8000-0000000000c8';
    const { hashPassword } = await import('../../src/lib/crypto');
    await env.DB.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').bind(id, 'pw@test.vn', await hashPassword('OldPass123', 1000)).run();
    const s1 = (await call(null, 'POST', '/api/auth/login', { email: 'pw@test.vn', password: 'OldPass123' })).cookie!;
    const s2 = (await call(null, 'POST', '/api/auth/login', { email: 'pw@test.vn', password: 'OldPass123' })).cookie!;
    expect((await call(s1, 'POST', '/api/me/password', { current_password: 'nope', new_password: 'NewPass123' })).status).toBe(400);
    expect((await call(s1, 'POST', '/api/me/password', { current_password: 'OldPass123', new_password: 'short' })).status).toBe(400);
    const changed = await call(s1, 'POST', '/api/me/password', { current_password: 'OldPass123', new_password: 'NewPass123' });
    expect(changed.status).toBe(200);
    expect(changed.cookie).toBeTruthy();
    expect((await call(s2, 'GET', '/api/me/profile')).status).toBe(401);
    expect((await call(changed.cookie, 'GET', '/api/me/profile')).status).toBe(200);
  });
});

describe('store isolation and roles (replaces RLS)', () => {
  it('owner B cannot read or write store A (17)', async () => {
    expect((await as(OWNER_B, 'GET', `/api/stores/${STORE_A}/products`)).status).toBe(403);
    expect((await as(OWNER_B, 'GET', `/api/stores/${STORE_A}/orders`)).status).toBe(403);
    expect((await as(OWNER_B, 'POST', `/api/stores/${STORE_A}/products`, { sku: 'HACK', name: 'x' })).status).toBe(403);
    expect((await as(OWNER_B, 'PATCH', `/api/stores/${STORE_A}`, { name: 'hack', default_low_stock_threshold: 1, allow_oversell: true, allow_delete_imports: true })).status).toBe(403);
    expect((await as(OWNER_B, 'POST', `/api/stores/${STORE_A}/orders/save`, { delivery_method: 'self', items: [{}] })).status).toBe(403);
    const mine = await ok(OWNER_B, 'GET', `/api/stores/${STORE_B}/products`);
    expect(Array.isArray(mine)).toBe(true);
  });

  it('viewer reads but cannot write; staff cannot do owner-only actions', async () => {
    expect((await as(VIEWER_A, 'GET', `/api/stores/${STORE_A}/products`)).status).toBe(200);
    expect((await as(VIEWER_A, 'POST', `/api/stores/${STORE_A}/customers`, { name: 'x' })).status).toBe(403);
    const p = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/products`, { sku: 'ROLE1', name: 'Role 1' });
    const adj = await as(STAFF_A, 'POST', `/api/products/${p.id}/adjust`, { delta: 5, note: 'x' });
    expect(adj.status).toBe(403);
    expect(adj.body.message).toBe('Chỉ owner được điều chỉnh kho.');
    expect((await as(STAFF_A, 'PATCH', `/api/stores/${STORE_A}`, { name: 'x', default_low_stock_threshold: 1, allow_oversell: true, allow_delete_imports: true })).status).toBe(403);
    expect((await as(STAFF_A, 'POST', `/api/stores/${STORE_A}/members`, { email: 'owner-b@test.vn', role: 'owner' })).status).toBe(403);
    expect((await as(STAFF_A, 'POST', `/api/stores/${STORE_A}/categories`, { name: 'Staff cat' })).status).toBe(403);
    const exp = await ok(STAFF_A, 'POST', `/api/stores/${STORE_A}/expenses`, { category: 'Ship', amount_vnd: 10000, expense_date: '2026-12-01' });
    expect((await as(STAFF_A, 'DELETE', `/api/expenses/${exp.id}`)).status).toBe(403);
    expect((await as(OWNER_A, 'DELETE', `/api/expenses/${exp.id}`)).status).toBe(200);
  });

  it('cannot create a second store (create_first_store)', async () => {
    const r = await as(OWNER_B, 'POST', '/api/stores', { name: 'Hack' });
    expect(r.status).toBe(403);
    expect(r.body.message).toContain('Hệ thống đã có cửa hàng');
  });

  it('rejects malformed ids and JSON', async () => {
    expect((await as(OWNER_A, 'GET', '/api/orders/not-a-uuid')).status).toBe(400);
    const cookie = await login(OWNER_A);
    const r = await (await import('cloudflare:workers')).exports.default.fetch(
      new Request(`https://naw.test/api/stores/${STORE_A}/customers`, { method: 'POST', headers: { cookie, 'x-naw-client': '1' }, body: '{bad json' }),
    );
    expect(r.status).toBe(400);
  });

  it('uses parameterised SQL (injection attempts are plain data)', async () => {
    const name = "x'); DROP TABLE products; --";
    const c = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/customers`, { name });
    const row = await env.DB.prepare('SELECT name FROM customers WHERE id = ?').bind(c.id).first<{ name: string }>();
    expect(row!.name).toBe(name);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'products'").first()).toEqual({ n: 1 });
  });
});

describe('members', () => {
  it('adds an existing user, creates a new one with a password, and protects the last owner', async () => {
    const missing = await as(OWNER_A, 'POST', `/api/stores/${STORE_A}/members`, { email: 'new-staff@test.vn', role: 'staff' });
    expect(missing.status).toBe(404);
    expect((await as(OWNER_A, 'POST', `/api/stores/${STORE_A}/members`, { email: 'new-staff@test.vn', role: 'staff', password: 'weak' })).status).toBe(400);
    const created = await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/members`, { email: 'New-Staff@test.vn', role: 'staff', password: 'Batdau123', display_name: 'Nhân viên mới' });
    const loginNew = await call(null, 'POST', '/api/auth/login', { email: 'new-staff@test.vn', password: 'Batdau123' });
    expect(loginNew.status).toBe(200);
    const members = await ok(OWNER_A, 'GET', `/api/stores/${STORE_A}/members`);
    expect(members.find((m: { user_id: string }) => m.user_id === created.user_id).display_name).toBe('Nhân viên mới');
    expect((await as(OWNER_A, 'POST', `/api/stores/${STORE_A}/members`, { email: 'owner-a@test.vn', role: 'staff' })).body.message).toBe('Bạn đã là thành viên của cửa hàng.');
    expect((await as(OWNER_A, 'DELETE', `/api/stores/${STORE_A}/members/${OWNER_A}`)).body.message).toBe('Không thể tự gỡ chính mình.');
    // owner resets the member's password; old sessions end
    const s = loginNew.cookie!;
    await ok(OWNER_A, 'POST', `/api/stores/${STORE_A}/members/${created.user_id}/password`, { password: 'Moilan456' });
    expect((await call(s, 'GET', '/api/me/profile')).status).toBe(401);
    expect((await call(null, 'POST', '/api/auth/login', { email: 'new-staff@test.vn', password: 'Moilan456' })).status).toBe(200);
    await ok(OWNER_A, 'DELETE', `/api/stores/${STORE_A}/members/${created.user_id}`);
    // trigger: the store must keep an owner
    await expect(env.DB.prepare('DELETE FROM store_members WHERE store_id = ? AND user_id = ?').bind(STORE_B, OWNER_B).run()).rejects.toThrow(/ít nhất một owner/);
  });
});
