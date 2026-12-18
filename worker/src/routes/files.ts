/**
 * Private image storage in D1 (replaces the Supabase Storage buckets "product-images" and "avatars").
 * Paths keep the original layout {store_id | user_id}/{uuid}.{ext} and the original access rules:
 *   product-images: members read, owner/staff upload, owner delete
 *   avatars:        the user and members of the same store read, only the user uploads/deletes
 */
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { requireAuth, roleOf } from '../lib/auth';
import { first } from '../lib/db';
import { forbidden, invalid, notFound } from '../lib/errors';
import { sha256Hex } from '../lib/crypto';
import { UUID_RE } from '../lib/validate';

export const MAX_FILE_BYTES = 1_900_000; // D1 limits a BLOB to 2,000,000 bytes
const BUCKETS = ['product-images', 'avatars'] as const;
type Bucket = (typeof BUCKETS)[number];
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export const files = new Hono<AppEnv>();
files.use('/files/*', requireAuth);

function parseBucket(value: string | undefined): Bucket {
  if (!value || !(BUCKETS as readonly string[]).includes(value)) throw invalid('Kho ảnh không hợp lệ.');
  return value as Bucket;
}

/** Detects the real image type from the file's first bytes (the declared type is not trusted). */
export function sniffImage(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return 'image/png';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

async function canRead(c: Context<AppEnv>, bucket: Bucket, scope: string): Promise<boolean> {
  const me = c.get('user').id;
  if (bucket === 'product-images') return (await roleOf(c.env, scope, me)) !== null;
  if (scope === me) return true;
  return (
    (await first(
      c.env,
      'SELECT 1 AS x FROM store_members a JOIN store_members b ON a.store_id = b.store_id WHERE a.user_id = ? AND b.user_id = ?',
      me,
      scope,
    )) !== null
  );
}

async function canWrite(c: Context<AppEnv>, bucket: Bucket, scope: string, del: boolean): Promise<boolean> {
  const me = c.get('user').id;
  if (bucket === 'avatars') return scope === me;
  const role = await roleOf(c.env, scope, me);
  return del ? role === 'owner' : role === 'owner' || role === 'staff';
}

files.post('/files/:bucket', async (c) => {
  const bucket = parseBucket(c.req.param('bucket'));
  const form = await c.req.formData();
  const scope = String(form.get('scope') ?? '').toLowerCase();
  const file = form.get('file');
  if (!UUID_RE.test(scope)) throw invalid('Thư mục ảnh không hợp lệ.');
  if (!(await canWrite(c, bucket, scope, false))) throw forbidden('Bạn không có quyền tải ảnh lên đây.');
  if (!file || typeof file === 'string') throw invalid('Chưa chọn ảnh.');
  const bytes = new Uint8Array(await (file as File).arrayBuffer());
  if (bytes.length === 0) throw invalid('Ảnh rỗng.');
  if (bytes.length > MAX_FILE_BYTES) throw invalid(`Ảnh quá lớn (tối đa ${(MAX_FILE_BYTES / 1_000_000).toFixed(1)}MB).`);
  const type = sniffImage(bytes);
  if (!type) throw invalid('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.');
  const path = `${scope}/${crypto.randomUUID()}.${EXT[type]}`;
  await c.env.DB.prepare(
    'INSERT INTO files (bucket, path, owner_scope, content_type, size_bytes, sha256, data, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(bucket, path, scope, type, bytes.length, await sha256Hex(bytes), bytes, c.get('user').id)
    .run();
  return c.json({ path }, 201);
});

files.get('/files/:bucket/:scope/:name', async (c) => {
  const bucket = parseBucket(c.req.param('bucket'));
  const scope = c.req.param('scope').toLowerCase();
  const path = `${scope}/${c.req.param('name')}`;
  if (!UUID_RE.test(scope) || !(await canRead(c, bucket, scope))) throw notFound('Không tìm thấy ảnh.');
  const row = await first<{ content_type: string; sha256: string; data: ArrayBuffer | number[] }>(
    c.env,
    'SELECT content_type, sha256, data FROM files WHERE bucket = ? AND path = ?',
    bucket,
    path,
  );
  if (!row) throw notFound('Không tìm thấy ảnh.');
  const etag = `"${row.sha256}"`;
  const headers = {
    'Content-Type': row.content_type,
    'Cache-Control': 'private, max-age=86400, immutable',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  };
  if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const body = Array.isArray(row.data) ? new Uint8Array(row.data) : new Uint8Array(row.data);
  return new Response(body, { headers });
});

files.delete('/files/:bucket/:scope/:name', async (c) => {
  const bucket = parseBucket(c.req.param('bucket'));
  const scope = c.req.param('scope').toLowerCase();
  if (!UUID_RE.test(scope) || !(await canWrite(c, bucket, scope, true))) throw forbidden('Bạn không có quyền xóa ảnh này.');
  await c.env.DB.prepare('DELETE FROM files WHERE bucket = ? AND path = ?').bind(bucket, `${scope}/${c.req.param('name')}`).run();
  return c.json({ ok: true });
});
