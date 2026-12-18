#!/usr/bin/env node
// Production check in a real Chromium against the public URL (run in CI).
// Config: qa/prod-check.json  { "url": "...", "pages": [{ "name", "path", "expect"? }],
//   "login": { "path", "user": "#selector", "pass": "#selector", "submit": "selector", "username": "...", "passwordEnv": "DEMO_PASSWORD"|"password": "...", "after": [{ "name", "path", "expect"? }] } }
// Output: docs/evidence/production/<date>/{report.json, *.png}
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const cfg = JSON.parse(fs.readFileSync(process.argv[2] || 'qa/prod-check.json', 'utf8'));
const day = new Date().toISOString().slice(0, 10);
const out = path.join('docs/evidence/production', day);
fs.mkdirSync(out, { recursive: true });
const results = [];
const browser = await chromium.launch();

async function visit(page, vp, { name, path: p, expect }) {
  const errors = [], failed = [];
  const onErr = (e) => errors.push(String(e.message || e));
  const onConsole = (m) => { if (m.type() === 'error') errors.push(m.text()); };
  const onFail = (r) => { if (!r.url().includes('favicon')) failed.push(`${r.status()} ${r.url()}`); };
  page.on('pageerror', onErr); page.on('console', onConsole);
  page.on('response', (r) => { if (r.status() >= 500) onFail(r); });
  const t0 = Date.now();
  const res = await page.goto(cfg.url + p, { waitUntil: 'networkidle', timeout: 45000 });
  const load = Date.now() - t0;
  await page.waitForTimeout(600);
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return n ? { ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd) } : {}; });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const text = await page.evaluate(() => document.body.innerText.slice(0, 4000));
  const ok = res && res.status() < 400 && overflow <= 1 && errors.length === 0 && failed.length === 0 && (!expect || text.includes(expect));
  const shot = `${vp}-${name}.png`;
  await page.screenshot({ path: path.join(out, shot), fullPage: false });
  results.push({ viewport: vp, name, path: p, status: res?.status(), ok, load_ms: load, ...nav, overflow_px: overflow, expect: expect ?? null, expect_found: expect ? text.includes(expect) : null, console_errors: errors, server_errors: failed, screenshot: shot });
  page.off('pageerror', onErr); page.off('console', onConsole);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${vp} ${name} ${res?.status()} ${load}ms`);
}

for (const [vp, viewport] of [['desktop', { width: 1366, height: 860 }], ['mobile', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport, locale: 'vi-VN' });
  const page = await ctx.newPage();
  for (const pg of cfg.pages) await visit(page, vp, pg);
  if (cfg.login) {
    const l = cfg.login;
    const password = l.passwordEnv ? process.env[l.passwordEnv] : l.password;
    await page.goto(cfg.url + l.path, { waitUntil: 'networkidle' });
    await page.fill(l.user, l.username);
    await page.fill(l.pass, password ?? '');
    const t0 = Date.now();
    await page.click(l.submit);
    // Logged in = the password field is gone (the app left the login form). A slow login must not be
    // cut off by the next navigation, and a failed login must fail the check instead of passing silently.
    let loggedIn = true;
    try { await page.waitForSelector(l.pass, { state: 'detached', timeout: 30000 }); } catch { loggedIn = false; }
    await page.waitForLoadState('networkidle').catch(() => {});
    const shot = `${vp}-login-result.png`;
    await page.screenshot({ path: path.join(out, shot), fullPage: false });
    results.push({ viewport: vp, name: 'login-result', path: l.path, status: null, ok: loggedIn, load_ms: Date.now() - t0, overflow_px: 0, expect: 'left the login form', expect_found: loggedIn, console_errors: [], server_errors: [], screenshot: shot });
    if (!loggedIn) { await ctx.close(); continue; }
    for (const pg of l.after) await visit(page, vp, pg);
  }
  await ctx.close();
}
await browser.close();
const summary = { url: cfg.url, when: new Date().toISOString(), runner: 'GitHub Actions ubuntu-latest, Playwright Chromium', passed: results.filter((r) => r.ok).length, total: results.length, results };
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(summary, null, 2));
console.log(`${summary.passed}/${summary.total} PASS`);
process.exitCode = summary.passed === summary.total ? 0 : 1;
