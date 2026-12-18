#!/usr/bin/env node
/**
 * Chuyển ảnh sản phẩm từ Supabase Storage sang kho ảnh D1 của hệ thống mới.
 * 1) Tải thư mục bucket "product-images" về máy (vd. Supabase Dashboard > Storage, hoặc `supabase storage cp -r`).
 * 2) Chạy: NAW_EMAIL=... NAW_PASSWORD=... node scripts/migration/upload-legacy-images.mjs --api https://<worker> --dir ./product-images
 * Mỗi sản phẩm có image_url cũ được tải ảnh lên qua API (kiểm tra định dạng, ≤1,9MB) rồi gắn đường dẫn mới.
 * Ảnh lớn hơn giới hạn cần nén lại trước. Ảnh đại diện (avatars) do từng người tự tải lại trong Cài đặt.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const api = String(args.api ?? '').replace(/\/$/, '');
const base = { 'x-naw-client': '1' };
const login = await fetch(`${api}/api/auth/login`, { method: 'POST', headers: { ...base, 'content-type': 'application/json' }, body: JSON.stringify({ email: process.env.NAW_EMAIL, password: process.env.NAW_PASSWORD }) });
if (!login.ok) throw new Error(`Đăng nhập thất bại: ${login.status}`);
const cookie = login.headers.get('set-cookie').split(';')[0];
const h = { ...base, cookie };
const m = await (await fetch(`${api}/api/me/membership`, { headers: h })).json();
const products = await (await fetch(`${api}/api/stores/${m.store.id}/products`, { headers: h })).json();
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
let done = 0, missing = 0, failed = 0;
for (const p of products) {
  if (!p.image_url) continue;
  const file = path.join(args.dir, p.image_url.split('/').slice(1).join('/'));
  if (!existsSync(file)) { missing++; console.warn(`Không thấy file cho ${p.sku}: ${file}`); continue; }
  const form = new FormData();
  form.set('scope', m.store.id);
  form.set('file', new Blob([readFileSync(file)], { type: TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream' }), path.basename(file));
  const up = await fetch(`${api}/api/files/product-images`, { method: 'POST', headers: h, body: form });
  if (!up.ok) { failed++; console.warn(`Lỗi tải ${p.sku}: ${(await up.json()).message}`); continue; }
  const { path: newPath } = await up.json();
  const put = await fetch(`${api}/api/products/${p.id}/image`, { method: 'PUT', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ image_url: newPath }) });
  if (put.ok) done++; else failed++;
}
console.log(JSON.stringify({ uploaded: done, missing, failed }));
process.exit(failed ? 1 : 0);
