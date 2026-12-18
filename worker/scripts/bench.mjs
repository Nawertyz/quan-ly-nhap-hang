#!/usr/bin/env node
/** Đo độ trễ API cục bộ (wrangler dev + D1 cục bộ): N lượt mỗi endpoint, in p50/p95. */
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const API = args.api, N = Number(args.n ?? 50);
const login = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-naw-client': '1' }, body: JSON.stringify({ email: process.env.NAW_EMAIL, password: process.env.NAW_PASSWORD }) });
const cookie = login.headers.get('set-cookie').split(';')[0];
const h = { cookie, 'x-naw-client': '1' };
const S = (await (await fetch(`${API}/api/me/membership`, { headers: h })).json()).store.id;
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const eps = { session: '/api/auth/session', products: `/api/stores/${S}/products`, orders: `/api/stores/${S}/orders`, imports: `/api/stores/${S}/imports`, report: `/api/stores/${S}/reports/period?from=2026-11-01&to=${today}`, changes: `/api/stores/${S}/changes`, spa: '/' };
const rows = [];
for (const [name, path] of Object.entries(eps)) {
  const t = [];
  for (let i = 0; i < N; i++) { const s = performance.now(); const r = await fetch(`${API}${path}`, { headers: h }); await r.arrayBuffer(); t.push(performance.now() - s); }
  t.sort((a, b) => a - b);
  rows.push({ endpoint: name, p50_ms: +t[Math.floor(N * 0.5)].toFixed(1), p95_ms: +t[Math.floor(N * 0.95)].toFixed(1) });
}
console.table(rows);
