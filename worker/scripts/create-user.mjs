#!/usr/bin/env node
/**
 * Tạo hoặc đặt lại mật khẩu tài khoản bằng SQL cho D1 (dùng khi khởi tạo chủ cửa hàng đầu tiên, hoặc cho
 * tài khoản chuyển từ Supabase không có mật khẩu). Mật khẩu được nhập qua biến môi trường, không ghi ra log.
 *
 *   NAW_PASSWORD='...' node scripts/create-user.mjs --email chu@cuahang.vn --name "Chủ cửa hàng" > user.sql
 *   npx wrangler d1 execute naw-store --remote --file user.sql   (rồi xóa user.sql)
 *
 * Với --owner-of <store_id>: cấp quyền owner cho cửa hàng đó. Không có cửa hàng nào: đăng nhập rồi bấm
 * "Tạo cửa hàng" trên giao diện (create_first_store).
 */
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const email = String(args.email ?? '').trim().toLowerCase();
const password = process.env.NAW_PASSWORD ?? '';
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('--email không hợp lệ');
if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new Error('NAW_PASSWORD: tối thiểu 8 ký tự, có chữ và số');
const iterations = 20000;
const salt = randomBytes(16);
const hash = `pbkdf2-sha256$${iterations}$${salt.toString('base64')}$${pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('base64')}`;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const id = randomUUID();
const lines = [
  `INSERT INTO users (id, email, password_hash) VALUES (${q(id)}, ${q(email)}, ${q(hash)})`,
  `  ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash, password_changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');`,
  `INSERT INTO profiles (id, display_name) SELECT id, ${q(args.name ?? email.split('@')[0])} FROM users WHERE email = ${q(email)} ON CONFLICT (id) DO NOTHING;`,
  `DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ${q(email)});`,
];
if (args['owner-of']) {
  lines.push(`INSERT INTO store_members (store_id, user_id, role) SELECT ${q(args['owner-of'])}, id, 'owner' FROM users WHERE email = ${q(email)} ON CONFLICT (store_id, user_id) DO UPDATE SET role = 'owner';`);
}
console.log(lines.join('\n'));
