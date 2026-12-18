/**
 * Store-scoped resources: settings, members, change feed, products, categories, customers, expenses,
 * notifications and report data. Permissions follow the original RLS policies:
 *   read = member, write = owner/staff (can_write), delete & settings = owner.
 */
import { Hono, type Context } from 'hono';
import type { AppEnv, Role } from '../env';
import { requireAuth, requireMember, requireOwner, requireWrite } from '../lib/auth';
import { hashPassword } from '../lib/crypto';
import { all, first, newId, runOperation, Tx, type Row } from '../lib/db';
import { toScaled } from '../lib/decimal';
import { duplicate, forbidden, invalid, notFound, rule, versionConflict } from '../lib/errors';
import { readJson } from '../lib/http';
import { assertStrongPassword, normalizeEmail } from '../lib/password';
import * as ser from '../lib/serialize';
import { nowIso, vnDayEndIso, vnDayStartIso, vnToday } from '../lib/time';
import * as v from '../lib/validate';
import { ProductBook } from '../domain/stock';
import { listOrdersWhere } from './orders';

export const store = new Hono<AppEnv>();
store.use('/stores/:sid/*', requireAuth);
store.use('/stores/:sid', requireAuth);
store.use('/products/*', requireAuth);
store.use('/categories/*', requireAuth);
store.use('/customers/*', requireAuth);
store.use('/expenses/*', requireAuth);

const sid = (c: Context<AppEnv>): string => v.uuid(c.req.param('sid'), 'Cửa hàng');

// ---------------------------------------------------------------- settings, change feed, members
store.patch('/stores/:sid', async (c) => {
  const storeId = sid(c);
  await requireOwner(c, storeId, 'Chỉ chủ cửa hàng được sửa cài đặt cửa hàng.');
  const b = await readJson(c.req.raw);
  const tx = new Tx(c.env.DB, c.get('user').id, storeId);
  tx.add(
    `UPDATE stores SET name = ?, default_low_stock_threshold = ?, allow_oversell = ?, allow_delete_imports = ?, updated_at = ? WHERE id = ?`,
    v.text(b.name, 'Tên cửa hàng', 1, 100),
    v.int(b.default_low_stock_threshold, 'Ngưỡng cảnh báo', { min: 0, max: 1_000_000 }),
    v.bool(b.allow_oversell, 'allow_oversell') ? 1 : 0,
    v.bool(b.allow_delete_imports, 'allow_delete_imports') ? 1 : 0,
    nowIso(),
    storeId,
  );
  await tx.commit();
  return c.json(ser.store((await first<Row>(c.env, 'SELECT * FROM stores WHERE id = ?', storeId))!));
});

/** Change counter polled by the client instead of Supabase Realtime. */
store.get('/stores/:sid/changes', async (c) => {
  const storeId = sid(c);
  await requireMember(c, storeId);
  const row = await first<{ seq: number }>(c.env, 'SELECT seq FROM store_changes WHERE store_id = ?', storeId);
  return c.json({ seq: row?.seq ?? 0 });
});

store.get('/stores/:sid/members', async (c) => {
  const storeId = sid(c);
  await requireMember(c, storeId);
  const rows = await all(
    c.env,
    `SELECT m.user_id, m.role, m.created_at, COALESCE(NULLIF(p.display_name, ''), 'Chưa đặt tên') AS display_name
       FROM store_members m LEFT JOIN profiles p ON p.id = m.user_id WHERE m.store_id = ? ORDER BY m.created_at, m.user_id`,
    storeId,
  );
  return c.json(rows);
});

/**
 * add_store_member(). Supabase required creating the user in the dashboard first; here the owner may create
 * the account directly by giving an initial password (the member changes it in Settings).
 */
store.post('/stores/:sid/members', async (c) => {
  const storeId = sid(c);
  await requireOwner(c, storeId, 'Chỉ chủ cửa hàng được thêm thành viên.');
  const b = await readJson(c.req.raw);
  const role = v.oneOf(b.role, ['owner', 'staff', 'viewer'] as const, 'Vai trò') as Role;
  const email = normalizeEmail(b.email);
  const actor = c.get('user').id;
  let user = await first<{ id: string }>(c.env, 'SELECT id FROM users WHERE email = ?', email);
  const tx = new Tx(c.env.DB, actor, storeId);
  if (!user) {
    if (b.password === undefined || b.password === null || b.password === '') {
      throw notFound('Chưa có tài khoản với email này. Nhập mật khẩu ban đầu để tạo tài khoản mới cho thành viên.');
    }
    const password = assertStrongPassword(b.password);
    user = { id: newId() };
    tx.add('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', user.id, email, await hashPassword(password));
    tx.add('INSERT INTO profiles (id, display_name) VALUES (?, ?)', user.id, v.optText(b.display_name, 80) ?? email.split('@')[0]);
  }
  if (user.id === actor) throw rule('Bạn đã là thành viên của cửa hàng.');
  tx.add(
    `INSERT INTO store_members (store_id, user_id, role) VALUES (?, ?, ?)
     ON CONFLICT (store_id, user_id) DO UPDATE SET role = excluded.role`,
    storeId,
    user.id,
    role,
  );
  await tx.commit();
  return c.json({ user_id: user.id }, 201);
});

store.delete('/stores/:sid/members/:uid', async (c) => {
  const storeId = sid(c);
  await requireOwner(c, storeId, 'Chỉ chủ cửa hàng được gỡ thành viên.');
  const uid = v.uuid(c.req.param('uid'), 'Thành viên');
  if (uid === c.get('user').id) throw rule('Không thể tự gỡ chính mình.');
  const tx = new Tx(c.env.DB, c.get('user').id, storeId);
  tx.add('DELETE FROM store_members WHERE store_id = ? AND user_id = ?', storeId, uid);
  await tx.commit();
  return c.json({ ok: true });
});

/** Owner sets a new password for a member who forgot theirs (replaces the Supabase dashboard). */
store.post('/stores/:sid/members/:uid/password', async (c) => {
  const storeId = sid(c);
  await requireOwner(c, storeId, 'Chỉ chủ cửa hàng được đặt lại mật khẩu thành viên.');
  const uid = v.uuid(c.req.param('uid'), 'Thành viên');
  if (uid === c.get('user').id) throw rule('Hãy đổi mật khẩu của chính bạn trong phần Tài khoản.');
  const member = await first<{ role: Role }>(c.env, 'SELECT role FROM store_members WHERE store_id = ? AND user_id = ?', storeId, uid);
  if (!member) throw notFound('Thành viên không thuộc cửa hàng này.');
  if (member.role === 'owner') throw forbidden('Không đặt lại mật khẩu cho chủ cửa hàng khác.');
  const b = await readJson(c.req.raw);
  const hash = await hashPassword(assertStrongPassword(b.password));
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?').bind(hash, nowIso(), uid),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid),
  ]);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- products
async function loadProduct(c: Context<AppEnv>, id: string): Promise<Row & { store_id: string; version: number; rev: number; image_url: string | null }> {
  const p = await first<Row & { store_id: string; version: number; rev: number; image_url: string | null }>(c.env, 'SELECT * FROM products WHERE id = ?', id);
  if (!p) throw notFound('Không tìm thấy sản phẩm.');
  return p;
}

function productFields(b: Row, storeId: string): Row {
  const image = b.image_url === undefined || b.image_url === null || b.image_url === '' ? null : String(b.image_url);
  if (image !== null && !image.startsWith(`${storeId}/`)) throw forbidden('Ảnh không thuộc cửa hàng này.');
  const price = b.reference_price_cny === null || b.reference_price_cny === undefined || b.reference_price_cny === '' ? null : toScaled(b.reference_price_cny, 2, 'Giá tham khảo CNY', 12);
  const rate = b.reference_rate_vnd_per_cny === null || b.reference_rate_vnd_per_cny === undefined || b.reference_rate_vnd_per_cny === '' ? null : toScaled(b.reference_rate_vnd_per_cny, 4, 'Tỷ giá tham khảo', 8);
  if (price !== null && price < 0) throw invalid('Giá tham khảo CNY không được âm.');
  if (rate !== null && rate <= 0) throw invalid('Tỷ giá tham khảo phải lớn hơn 0.');
  return {
    sku: v.text(b.sku, 'SKU', 1, 60),
    name: v.text(b.name, 'Tên sản phẩm', 1, 200),
    category: v.optText(b.category, 60),
    image_url: image,
    reference_price_cny_x100: price,
    reference_rate_x10000: rate,
    selling_price_vnd: v.optInt(b.selling_price_vnd, 'Giá bán', { min: 0 }) ?? 0,
    low_stock_threshold: v.optInt(b.low_stock_threshold, 'Ngưỡng cảnh báo', { min: 0, max: 1_000_000 }) ?? 3,
    is_active: b.is_active === undefined ? 1 : v.bool(b.is_active, 'is_active') ? 1 : 0,
  };
}

function insertProduct(tx: Tx, storeId: string, f: Row): string {
  const id = newId();
  const now = nowIso();
  tx.add(
    `INSERT INTO products (id, store_id, sku, name, category, image_url, reference_price_cny_x100, reference_rate_x10000,
       selling_price_vnd, low_stock_threshold, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, storeId, f.sku, f.name, f.category, f.image_url, f.reference_price_cny_x100, f.reference_rate_x10000,
    f.selling_price_vnd, f.low_stock_threshold, f.is_active, now, now,
  );
  return id;
}

store.get('/stores/:sid/products', async (c) => {
  const storeId = sid(c);
  await requireMember(c, storeId);
  const rows = await all<Row>(c.env, 'SELECT * FROM products WHERE store_id = ? ORDER BY name, id', storeId);
  return c.json(rows.map(ser.product));
});

store.post('/stores/:sid/products', async (c) => {
  const storeId = sid(c);
  await requireWrite(c, storeId);
  const tx = new Tx(c.env.DB, c.get('user').id, storeId);
  const id = insertProduct(tx, storeId, productFields(await readJson(c.req.raw), storeId));
  await tx.commit();
  return c.json(ser.product((await first<Row>(c.env, 'SELECT * FROM products WHERE id = ?', id))!), 201);
});

/** Bulk insert from Excel: all rows or none (one statement in PostgREST). */
store.post('/stores/:sid/products/bulk', async (c) => {
  const storeId = sid(c);
  await requireWrite(c, storeId);
  const b = await readJson(c.req.raw);
  const rows = v.array(b.products, 'products', 2000);
  if (rows.length === 0) throw invalid('Không có sản phẩm nào để thêm.');
  const tx = new Tx(c.env.DB, c.get('user').id, storeId);
  for (const r of rows) insertProduct(tx, storeId, productFields({ ...v.obj(r), image_url: null }, storeId));
  await tx.commit();
  return c.json({ inserted: rows.length }, 201);
});

store.patch('/products/:id', async (c) => {
  const p = await loadProduct(c, v.uuid(c.req.param('id'), 'Sản phẩm'));
  await requireWrite(c, p.store_id);
  const b = await readJson(c.req.raw);
  const expected = v.int(b.expected_version, 'expected_version');
  if (p.version !== expected) throw versionConflict('sản phẩm');
  const merged = { ...b, image_url: b.image_url === undefined ? p.image_url : b.image_url };
  const f = productFields(merged, p.store_id);
  const tx = new Tx(c.env.DB, c.get('user').id, p.store_id);
  tx.add(
    `UPDATE products SET sku = ?, name = ?, category = ?, image_url = ?, reference_price_cny_x100 = ?, reference_rate_x10000 = ?,
       selling_price_vnd = ?, low_stock_threshold = ?, is_active = ?, version = version + 1, updated_at = ?
     WHERE id = ? AND version = ?`,
    f.sku, f.name, f.category, f.image_url, f.reference_price_cny_x100, f.reference_rate_x10000,
    f.selling_price_vnd, f.low_stock_threshold, f.is_active, nowIso(), p.id, expected,
  ).expectChanged();
  if (p.image_url && p.image_url !== f.image_url) tx.add("DELETE FROM files WHERE bucket = 'product-images' AND path = ?", p.image_url);
  try {
    await tx.commit();
  } catch (e) {
    if (e instanceof Error && e.message === 'CONCURRENT_CHANGE') throw versionConflict('sản phẩm');
    throw e;
  }
  return c.json(ser.product((await first<Row>(c.env, 'SELECT * FROM products WHERE id = ?', p.id))!));
});

/** Attach an image to a product (resolveProductIds in the import form). */
store.put('/products/:id/image', async (c) => {
  const p = await loadProduct(c, v.uuid(c.req.param('id'), 'Sản phẩm'));
  await requireWrite(c, p.store_id);
  const b = await readJson(c.req.raw);
  const path = v.text(b.image_url, 'Ảnh', 3, 200);
  if (!path.startsWith(`${p.store_id}/`)) throw forbidden('Ảnh không thuộc cửa hàng này.');
  const tx = new Tx(c.env.DB, c.get('user').id, p.store_id);
  tx.add('UPDATE products SET image_url = ?, version = version + 1, updated_at = ? WHERE id = ?', path, nowIso(), p.id);
  if (p.image_url && p.image_url !== path) tx.add("DELETE FROM files WHERE bucket = 'product-images' AND path = ?", p.image_url);
  await tx.commit();
  return c.json({ ok: true });
});

/** adjust_stock(): owner only, never below zero. */
store.post('/products/:id/adjust', async (c) => {
  const id = v.uuid(c.req.param('id'), 'Sản phẩm');
  const b = await readJson(c.req.raw);
  await runOperation(async () => {
    const p = await loadProduct(c, id);
    await requireOwner(c, p.store_id, 'Chỉ owner được điều chỉnh kho.');
    const delta = v.int(b.delta, 'Số lượng điều chỉnh');
    if (delta === 0) throw invalid('Số lượng điều chỉnh phải khác 0.');
    const book = await ProductBook.load(c.env, p.store_id, [id]);
    const s = book.get(id);
    if (s.stock_quantity + delta < 0) throw rule('Tồn kho sau điều chỉnh không được âm.');
    const tx = new Tx(c.env.DB, c.get('user').id, p.store_id);
    book.move({ productId: id, type: 'adjustment', delta, unitCost: s.avg_cost_vnd, note: v.optText(b.note, 200) ?? 'Điều chỉnh kho' });
    book.flush(tx, p.store_id);
    await tx.commit();
  });
  return c.json({ ok: true });
});

store.get('/products/:id/movements', async (c) => {
  const p = await loadProduct(c, v.uuid(c.req.param('id'), 'Sản phẩm'));
  await requireMember(c, p.store_id);
  return c.json(
    await all(
      c.env,
      `SELECT id, product_id, movement_type, quantity_delta, stock_after, note, created_at FROM stock_movements
        WHERE product_id = ? ORDER BY created_at DESC, seq DESC, rowid DESC LIMIT 100`,
      p.id,
    ),
  );
});

// ---------------------------------------------------------------- categories
async function loadCategory(c: Context<AppEnv>, id: string): Promise<{ id: string; store_id: string; name: string }> {
  const cat = await first<{ id: string; store_id: string; name: string }>(c.env, 'SELECT id, store_id, name FROM product_categories WHERE id = ?', id);
  if (!cat) throw notFound('Không tìm thấy loại sản phẩm.');
  return cat;
}

async function sameNameCategory(c: Context<AppEnv>, storeId: string, name: string, exceptId: string | null): Promise<boolean> {
  const rows = await all<{ id: string; name: string }>(c.env, 'SELECT id, name FROM product_categories WHERE store_id = ?', storeId);
  return rows.some((r) => r.id !== exceptId && v.ciKey(r.name) === v.ciKey(name));
}

/** Product ids whose category matches a name case-insensitively (lower(btrim(category)) in PostgreSQL). */
async function productsInCategory(c: Context<AppEnv>, storeId: string, name: string): Promise<string[]> {
  const rows = await all<{ id: string; category: string }>(c.env, 'SELECT id, category FROM products WHERE store_id = ? AND category IS NOT NULL', storeId);
  return rows.filter((r) => v.ciKey(r.category) === v.ciKey(name)).map((r) => r.id);
}

store.get('/stores/:sid/categories', async (c) => {
  const storeId = sid(c);
  await requireMember(c, storeId);
  return c.json(await all(c.env, 'SELECT id, store_id, name FROM product_categories WHERE store_id = ?', storeId));
});

store.post('/stores/:sid/categories', async (c) => {
  const storeId = sid(c);
  await requireOwner(c, storeId, 'Chỉ chủ cửa hàng được thêm loại sản phẩm.');
  const name = v.text((await readJson(c.req.raw)).name, 'Tên loại', 1, 60);
  if (await sameNameCategory(c, storeId, name, null)) throw duplicate(`Đã có loại sản phẩm tên "${name}".`);
  const id = newId();
  const tx = new Tx(c.env.DB, c.get('user').id, storeId);
  tx.add('INSERT INTO product_categories (id, store_id, name) VALUES (?, ?, ?)', id, storeId, name);
  await tx.commit();
  return c.json({ id, store_id: storeId, name }, 201);
});

store.patch('/categories/:id', async (c) => {
  const cat = await loadCategory(c, v.uuid(c.req.param('id'), 'Loại sản phẩm'));
  await requireOwner(c, cat.store_id, 'Chỉ chủ cửa hàng được sửa loại sản phẩm.');
  const raw = (await readJson(c.req.raw)).name;
  const name = typeof raw === 'string' ? raw.trim() : '';
  if ([...name].length < 1 || [...name].length > 60) throw invalid('Tên loại phải từ 1 đến 60 ký tự.');
  if (await sameNameCategory(c, cat.store_id, name, cat.id)) throw duplicate(`Đã có loại sản phẩm tên "${name}".`);
  const tx = new Tx(c.env.DB, c.get('user').id, cat.store_id);
  const now = nowIso();
  for (const pid of await productsInCategory(c, cat.store_id, cat.name)) {
    tx.add('UPDATE products SET category = ?, version = version + 1, updated_at = ? WHERE id = ?', name, now, pid);
  }
  tx.add('UPDATE product_categories SET name = ?, updated_at = ? WHERE id = ?', name, now, cat.id);
  await tx.commit();
  return c.json({ ok: true });
});

store.delete('/categories/:id', async (c) => {
  const cat = await loadCategory(c, v.uuid(c.req.param('id'), 'Loại sản phẩm'));
  await requireOwner(c, cat.store_id, 'Chỉ chủ cửa hàng được xóa loại sản phẩm.');
  const ids = await productsInCategory(c, cat.store_id, cat.name);
  const tx = new Tx(c.env.DB, c.get('user').id, cat.store_id);
  const now = nowIso();
  for (const pid of ids) tx.add('UPDATE products SET category = NULL, version = version + 1, updated_at = ? WHERE id = ?', now, pid);
  tx.add('DELETE FROM product_categories WHERE id = ?', cat.id);
  await tx.commit();
  return c.json({ affected: ids.length });
});

// ---------------------------------------------------------------- customers
store.get('/stores/:sid/customers', async (c) => {
  const storeId = sid(c);
  await requireMember(c, storeId);
  return c.json(await all(c.env, 'SELECT * FROM customers WHERE store_id = ? ORDER BY name, id', storeId));
});

const customerFields = (b: Row) => [v.text(b.name, 'Tên khách', 1, 200), v.optText(b.phone, 50), v.optText(b.address, 500), v.optText(b.notes)];

store.post('/stores/:sid/customers', async (c) => {
  const storeId = sid(c);
  await requireWrite(c, storeId);
  const id = newId();
  const now = nowIso();
  const tx = new Tx(c.env.DB, c.get('user').id, storeId);
  tx.add(
    'INSERT INTO customers (id, store_id, name, phone, address, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, storeId, ...customerFields(await readJson(c.req.raw)), now, now,
  );
  await tx.commit();
  return c.json({ id }, 201);
});

store.patch('/customers/:id', async (c) => {
  const cu = await first<{ id: string; store_id: string; version: number }>(c.env, 'SELECT id, store_id, version FROM customers WHERE id = ?', v.uuid(c.req.param('id'), 'Khách hàng'));
  if (!cu) throw notFound('Không tìm thấy khách hàng.');
  await requireWrite(c, cu.store_id);
  const b = await readJson(c.req.raw);
  const expected = v.int(b.expected_version, 'expected_version');
  if (cu.version !== expected) throw versionConflict('khách hàng');
  const tx = new Tx(c.env.DB, c.get('user').id, cu.store_id);
  tx.add(
    'UPDATE customers SET name = ?, phone = ?, address = ?, notes = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?',
    ...customerFields(b), nowIso(), cu.id, expected,
  ).expectChanged();
  try {
    await tx.commit();
  } catch (e) {
    if (e instanceof Error && e.message === 'CONCURRENT_CHANGE') throw versionConflict('khách hàng');
    throw e;
  }
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- expenses
function range(c: Context<AppEnv>): { from: string; to: string } {
  return { from: v.ymd(c.req.query('from'), 'Từ ngày'), to: v.ymd(c.req.query('to'), 'Đến ngày') };
}

const expenseFields = (b: Row) => [
  v.text(b.category, 'Loại chi phí', 1, 80),
  v.int(b.amount_vnd, 'Số tiền', { min: 1 }),
  v.optYmd(b.expense_date, 'Ngày chi') ?? vnToday(),
  v.optText(b.note, 500),
];

store.get('/stores/:sid/expenses', async (c) => {
  const storeId = sid(c);
  await requireMember(c, storeId);
  const { from, to } = range(c);
  return c.json(
    await all(c.env, 'SELECT * FROM expenses WHERE store_id = ? AND expense_date BETWEEN ? AND ? ORDER BY expense_date DESC, id', storeId, from, to),
  );
});

store.post('/stores/:sid/expenses', async (c) => {
  const storeId = sid(c);
  await requireWrite(c, storeId);
  const id = newId();
  const now = nowIso();
  const tx = new Tx(c.env.DB, c.get('user').id, storeId);
  tx.add(
    'INSERT INTO expenses (id, store_id, category, amount_vnd, expense_date, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, storeId, ...expenseFields(await readJson(c.req.raw)), now, now,
  );
  await tx.commit();
  return c.json({ id }, 201);
});

async function loadExpense(c: Context<AppEnv>): Promise<{ id: string; store_id: string }> {
  const e = await first<{ id: string; store_id: string }>(c.env, 'SELECT id, store_id FROM expenses WHERE id = ?', v.uuid(c.req.param('id'), 'Chi phí'));
  if (!e) throw notFound('Không tìm thấy chi phí (có thể đã bị xóa).');
  return e;
}

store.patch('/expenses/:id', async (c) => {
  const e = await loadExpense(c);
  await requireWrite(c, e.store_id);
  const tx = new Tx(c.env.DB, c.get('user').id, e.store_id);
  tx.add(
    'UPDATE expenses SET category = ?, amount_vnd = ?, expense_date = ?, note = ?, updated_at = ? WHERE id = ?',
    ...expenseFields(await readJson(c.req.raw)), nowIso(), e.id,
  );
  await tx.commit();
  return c.json({ ok: true });
});

store.delete('/expenses/:id', async (c) => {
  const e = await loadExpense(c);
  await requireOwner(c, e.store_id, 'Không xóa được chi phí (chỉ chủ cửa hàng được xóa).');
  const tx = new Tx(c.env.DB, c.get('user').id, e.store_id);
  tx.add('DELETE FROM expenses WHERE id = ?', e.id);
  await tx.commit();
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- dashboard & reports
store.get('/stores/:sid/notifications', async (c) => {
  const storeId = sid(c);
  await requireMember(c, storeId);
  const [low, pending] = await Promise.all([
    all(
      c.env,
      `SELECT id, sku, name, stock_quantity FROM products
        WHERE store_id = ? AND is_active = 1 AND stock_quantity <= low_stock_threshold ORDER BY id LIMIT 8`,
      storeId,
    ),
    first<{ n: number }>(c.env, "SELECT COUNT(*) AS n FROM sales_orders WHERE store_id = ? AND delivery_status = 'pending'", storeId),
  ]);
  return c.json({ lowStock: low, pendingOrders: pending?.n ?? 0 });
});

/** Everything the reports page needs for one period (fetchPeriodData in the original frontend). */
store.get('/stores/:sid/reports/period', async (c) => {
  const storeId = sid(c);
  await requireMember(c, storeId);
  const { from, to } = range(c);
  const fromTs = vnDayStartIso(from);
  const toTs = vnDayEndIso(to);
  const [orders, pendingOrders, openOrders, payments, expenses, importRows, products] = await Promise.all([
    listOrdersWhere(
      c.env,
      storeId,
      `(o.order_date BETWEEN ? AND ?) OR (o.delivered_at BETWEEN ? AND ?) OR (o.cancelled_at BETWEEN ? AND ?)`,
      [from, to, fromTs, toTs, fromTs, toTs],
    ),
    listOrdersWhere(c.env, storeId, "o.delivery_status IN ('pending', 'shipping')", []),
    listOrdersWhere(c.env, storeId, "o.delivery_status <> 'cancelled' AND o.payment_status IN ('unpaid', 'partial')", []),
    all<Row>(c.env, 'SELECT id, kind, is_deposit, amount_vnd, payment_date FROM payments WHERE store_id = ? AND payment_date BETWEEN ? AND ? ORDER BY id', storeId, from, to),
    all(c.env, 'SELECT * FROM expenses WHERE store_id = ? AND expense_date BETWEEN ? AND ? ORDER BY id', storeId, from, to),
    all<Row>(c.env, 'SELECT * FROM import_orders WHERE store_id = ? AND ordered_at BETWEEN ? AND ? ORDER BY id', storeId, from, to),
    all<Row>(c.env, 'SELECT * FROM products WHERE store_id = ? ORDER BY id', storeId),
  ]);
  const importItems = importRows.length
    ? await all<Row>(
        c.env,
        `SELECT * FROM import_order_items WHERE import_order_id IN (SELECT value FROM json_each(?)) ORDER BY position, rowid`,
        JSON.stringify(importRows.map((r) => r.id)),
      )
    : [];
  return c.json({
    orders,
    pendingOrders,
    openOrders,
    payments: payments.map(ser.payment),
    expenses,
    imports: importRows.map((r) => ser.importOrder(r, importItems.filter((i) => i.import_order_id === r.id))),
    products: products.map(ser.product),
  });
});
