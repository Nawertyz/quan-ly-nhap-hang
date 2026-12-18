import { env, exports } from 'cloudflare:workers';
import { hashPassword } from '../../src/lib/crypto';

export const STORE_A = '00000000-0000-4000-8000-00000000000a';
export const STORE_B = '00000000-0000-4000-8000-00000000000b';
export const OWNER_A = '00000000-0000-4000-8000-0000000000a1';
export const STAFF_A = '00000000-0000-4000-8000-0000000000a2';
export const VIEWER_A = '00000000-0000-4000-8000-0000000000a3';
export const OWNER_B = '00000000-0000-4000-8000-0000000000b1';
export const PASSWORD = 'Matkhau123';

const sessions = new Map<string, string>();
let seeded = false;

/** Two stores, owner/staff/viewer in A and an owner in B (same fixture as supabase/tests/10_business_and_rls.sql). */
export async function seed(): Promise<void> {
  if (seeded) return;
  const hash = await hashPassword(PASSWORD, 1000);
  const users: [string, string][] = [
    [OWNER_A, 'owner-a@test.vn'],
    [STAFF_A, 'staff-a@test.vn'],
    [VIEWER_A, 'viewer-a@test.vn'],
    [OWNER_B, 'owner-b@test.vn'],
  ];
  const stmts = [];
  for (const [id, email] of users) {
    stmts.push(env.DB.prepare('INSERT OR IGNORE INTO users (id, email, password_hash) VALUES (?, ?, ?)').bind(id, email, hash));
    stmts.push(env.DB.prepare('INSERT OR IGNORE INTO profiles (id, display_name) VALUES (?, ?)').bind(id, email.split('@')[0]));
  }
  stmts.push(env.DB.prepare("INSERT OR IGNORE INTO stores (id, name) VALUES (?, 'A'), (?, 'B')").bind(STORE_A, STORE_B));
  stmts.push(
    env.DB.prepare(
      "INSERT OR IGNORE INTO store_members (store_id, user_id, role) VALUES (?, ?, 'owner'), (?, ?, 'staff'), (?, ?, 'viewer'), (?, ?, 'owner')",
    ).bind(STORE_A, OWNER_A, STORE_A, STAFF_A, STORE_A, VIEWER_A, STORE_B, OWNER_B),
  );
  await env.DB.batch(stmts);
  seeded = true;
}

const EMAIL: Record<string, string> = {
  [OWNER_A]: 'owner-a@test.vn',
  [STAFF_A]: 'staff-a@test.vn',
  [VIEWER_A]: 'viewer-a@test.vn',
  [OWNER_B]: 'owner-b@test.vn',
};

export async function login(userId: string): Promise<string> {
  const hit = sessions.get(userId);
  if (hit) return hit;
  const res = await call(null, 'POST', '/api/auth/login', { email: EMAIL[userId], password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed ${res.status} ${JSON.stringify(res.body)}`);
  sessions.set(userId, res.cookie!);
  return res.cookie!;
}

export interface CallResult<T = any> {
  status: number;
  body: T;
  cookie: string | null;
}

export async function call<T = any>(cookie: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<CallResult<T>> {
  const init: RequestInit = { method, headers: { 'X-Naw-Client': '1', ...headers } };
  if (cookie) (init.headers as Record<string, string>).Cookie = cookie;
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await exports.default.fetch(new Request(`https://naw.test${path}`, init));
  const setCookie = res.headers.get('set-cookie');
  const type = res.headers.get('content-type') ?? '';
  const text = type.includes('json') || type.startsWith('text') ? await res.text() : (await res.arrayBuffer(), '');
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* binary */
  }
  return { status: res.status, body: parsed as T, cookie: setCookie ? setCookie.split(';')[0] : null };
}

/** Calls as a seeded user. */
export async function as<T = any>(userId: string, method: string, path: string, body?: unknown): Promise<CallResult<T>> {
  return call<T>(await login(userId), method, path, body);
}

export async function ok<T = any>(userId: string, method: string, path: string, body?: unknown): Promise<T> {
  const r = await as<T>(userId, method, path, body);
  if (r.status >= 300) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

export async function product(storeId: string, owner: string, sku: string, name = sku, price = 100000): Promise<string> {
  const p = await ok(owner, 'POST', `/api/stores/${storeId}/products`, { sku, name, selling_price_vnd: price, low_stock_threshold: 3, is_active: true });
  return p.id;
}

export async function stockOf(productId: string): Promise<{ stock_quantity: number; avg_cost_vnd: number }> {
  return (await env.DB.prepare('SELECT stock_quantity, avg_cost_vnd FROM products WHERE id = ?').bind(productId).first())!;
}

export async function orderRow(id: string): Promise<Record<string, any>> {
  return (await env.DB.prepare('SELECT * FROM sales_orders WHERE id = ?').bind(id).first())!;
}
