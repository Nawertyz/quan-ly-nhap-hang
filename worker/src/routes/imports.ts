/** Import (purchase) order endpoints. */
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { requireAuth, requireMember, requireOwner, requireWrite } from '../lib/auth';
import { all, runOperation, type Row } from '../lib/db';
import { ApiError, invalid } from '../lib/errors';
import { readJson } from '../lib/http';
import * as ser from '../lib/serialize';
import * as v from '../lib/validate';
import * as imp from '../domain/imports';

export const imports = new Hono<AppEnv>();
imports.use('/stores/:sid/imports', requireAuth);
imports.use('/stores/:sid/imports/*', requireAuth);
imports.use('/imports/*', requireAuth);

const importId = (c: Context<AppEnv>) => v.uuid(c.req.param('id'), 'Đơn nhập');

async function withImport(c: Context<AppEnv>, ownerOnly: boolean, op: (o: imp.ImportRow) => Promise<void>): Promise<Response> {
  const id = importId(c);
  await runOperation(async () => {
    const o = await imp.loadImport(c.env, id);
    if (ownerOnly) await requireOwner(c, o.store_id, 'Chỉ chủ cửa hàng (owner) được xóa đơn nhập.');
    else await requireWrite(c, o.store_id);
    await op(o);
  });
  return c.json({ ok: true });
}

imports.get('/stores/:sid/imports', async (c) => {
  const storeId = v.uuid(c.req.param('sid'), 'Cửa hàng');
  await requireMember(c, storeId);
  const rows = await all<Row>(c.env, 'SELECT * FROM import_orders WHERE store_id = ? ORDER BY ordered_at DESC, created_at DESC, id', storeId);
  const items = await all<Row>(c.env, 'SELECT * FROM import_order_items WHERE store_id = ? ORDER BY position, rowid', storeId);
  const map = new Map<string, Row[]>();
  for (const i of items) map.set(i.import_order_id as string, [...(map.get(i.import_order_id as string) ?? []), i]);
  return c.json(rows.map((r) => ser.importOrder(r, map.get(r.id as string) ?? [])));
});

imports.get('/imports/:id', async (c) => {
  const o = await imp.loadImport(c.env, importId(c));
  await requireMember(c, o.store_id);
  const items = await all<Row>(c.env, 'SELECT * FROM import_order_items WHERE import_order_id = ? ORDER BY position, rowid', o.id);
  return c.json(ser.importOrder(o as Row, items));
});

imports.post('/stores/:sid/imports/save', async (c) => {
  const storeId = v.uuid(c.req.param('sid'), 'Cửa hàng');
  await requireWrite(c, storeId);
  const body = await readJson(c.req.raw);
  for (let attempt = 1; ; attempt++) {
    try {
      const id = await runOperation(() => imp.saveImportOrder(c.env, c.get('user').id, storeId, body));
      return c.json({ id });
    } catch (e) {
      const autoCode = !body.id && !body.import_code;
      if (e instanceof ApiError && e.code === '23505' && autoCode && attempt < 4) continue;
      throw e;
    }
  }
});

imports.post('/imports/:id/receive', (c) => withImport(c, false, (o) => imp.receiveImport(c.env, c.get('user').id, o)));
imports.post('/imports/:id/cancel', (c) => withImport(c, false, (o) => imp.cancelImport(c.env, c.get('user').id, o)));
imports.post('/imports/:id/status', async (c) => {
  const b = await readJson(c.req.raw);
  if (b.status !== 'ordered' && b.status !== 'shipping') throw invalid('Trạng thái không hợp lệ (nhập kho / hủy dùng thao tác riêng).');
  const status = b.status;
  return withImport(c, false, (o) => imp.setImportStatus(c.env, c.get('user').id, o, status));
});
imports.post('/imports/:id/fees', async (c) => {
  const b = await readJson(c.req.raw);
  return withImport(c, false, (o) => imp.updateImportFees(c.env, c.get('user').id, o, b));
});
imports.post('/imports/:id/recost', async (c) => {
  const b = await readJson(c.req.raw);
  return withImport(c, false, (o) => imp.recostImport(c.env, c.get('user').id, o, b));
});
imports.delete('/imports/:id', (c) => withImport(c, true, (o) => imp.deleteImport(c.env, c.get('user').id, o)));
