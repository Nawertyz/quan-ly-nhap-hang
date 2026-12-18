/**
 * Naw Store Worker: JSON API under /api/* and the React SPA (Workers Static Assets) for everything else.
 */
import { Hono } from 'hono';
import type { AppEnv } from './env';
import { csrfGuard } from './lib/auth';
import { ApiError, fromDbError } from './lib/errors';
import { account } from './routes/account';
import { files } from './routes/files';
import { imports } from './routes/imports';
import { orders } from './routes/orders';
import { store } from './routes/store';

const api = new Hono<AppEnv>();

api.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', c.res.headers.get('Cache-Control') ?? 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'same-origin');
});
api.use('*', csrfGuard);

api.get('/health', async (c) => {
  const row = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM d1_migrations').first<{ n: number }>().catch(() => null);
  return c.json({ ok: true, migrations: row?.n ?? null, time: new Date().toISOString() });
});

api.route('/', account);
api.route('/', store);
api.route('/', orders);
api.route('/', imports);
api.route('/', files);

api.notFound((c) => c.json({ code: 'not_found', message: 'Không tìm thấy API.' }, 404));
api.onError((err, c) => {
  const e = fromDbError(err);
  if (e instanceof ApiError) return c.json({ code: e.code, message: e.message }, e.status as 400);
  console.error('Unhandled error', err);
  return c.json({ code: 'internal', message: 'Lỗi máy chủ. Vui lòng thử lại.' }, 500);
});

const app = new Hono<AppEnv>();
app.route('/api', api);
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
