/** Sales order endpoints (sales_orders policies + RPC functions of the original backend). */
import { Hono, type Context } from 'hono';
import type { AppEnv, Env } from '../env';
import { requireAuth, requireMember, requireWrite } from '../lib/auth';
import { all, runOperation, type Row } from '../lib/db';
import { ApiError, invalid, versionConflict } from '../lib/errors';
import { readJson } from '../lib/http';
import * as ser from '../lib/serialize';
import * as v from '../lib/validate';
import * as sales from '../domain/sales';

export const orders = new Hono<AppEnv>();
orders.use('/stores/:sid/orders', requireAuth);
orders.use('/stores/:sid/orders/*', requireAuth);
orders.use('/orders/*', requireAuth);

/**
 * Orders with customers(id, name, phone, address), sales_order_items(*) and payments(*), like the PostgREST
 * embedded select of the original. `where` filters alias o; parameters are bound in order.
 */
export async function listOrdersWhere(env: Env, storeId: string, where: string, params: unknown[]): Promise<Row[]> {
  const rows = await all<Row>(
    env,
    `SELECT o.*, c.id AS c_id, c.name AS c_name, c.phone AS c_phone, c.address AS c_address
       FROM sales_orders o LEFT JOIN customers c ON c.id = o.customer_id
      WHERE o.store_id = ? AND (${where})
      ORDER BY o.order_date DESC, o.created_at DESC, o.id`,
    storeId,
    ...params,
  );
  if (rows.length === 0) return [];
  const ids = JSON.stringify(rows.map((r) => r.id));
  const [items, payments] = await Promise.all([
    all<Row>(env, 'SELECT * FROM sales_order_items WHERE sales_order_id IN (SELECT value FROM json_each(?)) ORDER BY position, rowid', ids),
    all<Row>(env, 'SELECT * FROM payments WHERE sales_order_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, rowid', ids),
  ]);
  const byOrder = <T extends Row>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of list) {
      const k = x.sales_order_id as string;
      m.set(k, [...(m.get(k) ?? []), x]);
    }
    return m;
  };
  const itemMap = byOrder(items);
  const payMap = byOrder(payments);
  return rows.map((r) => {
    const { c_id, c_name, c_phone, c_address, ...order } = r;
    const customer = c_id ? { id: c_id, name: c_name, phone: c_phone, address: c_address } : null;
    return ser.salesOrder(order, customer, itemMap.get(r.id as string) ?? [], payMap.get(r.id as string) ?? []);
  });
}

const orderId = (c: Context<AppEnv>) => v.uuid(c.req.param('id'), 'Đơn hàng');

/** Loads the order, checks write permission and runs the operation with retry on concurrent change. */
async function withOrder(c: Context<AppEnv>, op: (o: sales.OrderRow) => Promise<void>): Promise<Response> {
  const id = orderId(c);
  await runOperation(async () => {
    const o = await sales.loadOrder(c.env, id);
    await requireWrite(c, o.store_id);
    await op(o);
  });
  return c.json({ ok: true });
}

orders.get('/stores/:sid/orders', async (c) => {
  const storeId = v.uuid(c.req.param('sid'), 'Cửa hàng');
  await requireMember(c, storeId);
  return c.json(await listOrdersWhere(c.env, storeId, '1 = 1', []));
});

orders.get('/orders/:id', async (c) => {
  const o = await sales.loadOrder(c.env, orderId(c));
  await requireMember(c, o.store_id);
  const [row] = await listOrdersWhere(c.env, o.store_id, 'o.id = ?', [o.id]);
  return c.json(row);
});

/** save_sales_order(): create (no id) or edit a pending order. */
orders.post('/stores/:sid/orders/save', async (c) => {
  const storeId = v.uuid(c.req.param('sid'), 'Cửa hàng');
  await requireWrite(c, storeId);
  const body = await readJson(c.req.raw);
  const actor = c.get('user').id;
  // An automatically numbered order may collide with a concurrent one: retry with the next number.
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await runOperation(() => sales.saveSalesOrder(c.env, actor, storeId, body));
      return c.json({ id: res.id });
    } catch (e) {
      const autoCode = !body.id && !body.order_code;
      if (e instanceof ApiError && e.code === '23505' && autoCode && attempt < 4) continue;
      throw e;
    }
  }
});

orders.post('/orders/:id/ship', (c) => withOrder(c, (o) => sales.markShipping(c.env, c.get('user').id, o)));
orders.post('/orders/:id/deliver', (c) => withOrder(c, (o) => sales.deliverOrder(c.env, c.get('user').id, o)));

orders.post('/orders/:id/cancel', async (c) => {
  const b = await readJson(c.req.raw);
  const action = b.deposit_action ?? null;
  if (action !== null && action !== 'keep' && action !== 'refund') throw invalid('Cách xử lý tiền cọc không hợp lệ.');
  const shipped = typeof b.shipped === 'boolean' ? b.shipped : null;
  return withOrder(c, (o) => sales.cancelOrder(c.env, c.get('user').id, o, v.optText(b.reason, 500), shipped, action));
});

orders.post('/orders/:id/shipped', async (c) => {
  const b = await readJson(c.req.raw);
  return withOrder(c, (o) => sales.setShipped(c.env, c.get('user').id, o, b.shipped === true));
});

orders.post('/orders/:id/returns', async (c) => {
  const b = await readJson(c.req.raw);
  return withOrder(c, (o) => sales.returnItems(c.env, c.get('user').id, o, b.items, v.optText(b.note, 500)));
});

orders.post('/orders/:id/payments', async (c) => {
  const b = await readJson(c.req.raw);
  return withOrder(c, (o) => sales.addPayment(c.env, c.get('user').id, o, b));
});

orders.patch('/orders/:id/shipping-info', async (c) => {
  const b = await readJson(c.req.raw);
  const id = orderId(c);
  const o = await sales.loadOrder(c.env, id);
  await requireWrite(c, o.store_id);
  try {
    await sales.updateShippingInfo(c.env, c.get('user').id, o, b);
  } catch (e) {
    if (e instanceof Error && e.message === 'CONCURRENT_CHANGE') throw versionConflict('đơn hàng');
    throw e;
  }
  return c.json({ ok: true });
});

