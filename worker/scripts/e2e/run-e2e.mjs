#!/usr/bin/env node
/**
 * Kiểm thử E2E trên trình duyệt thật (Chrome headless qua playwright-core) với Worker + D1 cục bộ đã có dữ liệu
 * mẫu (seed-demo.mjs). Mỗi ca ghi PASS/FAIL; chụp màn hình desktop + điện thoại cho mọi trang; kiểm tra
 * lỗi console, lỗi mạng và tràn ngang.
 *   node scripts/e2e/run-e2e.mjs --base http://127.0.0.1:8787 --out ../docs/screenshots/after
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]]] : a), []));
const BASE = args.base ?? 'http://127.0.0.1:8787';
const OUT = args.out ?? 'e2e-shots';
const OWNER = { email: process.env.NAW_EMAIL, password: process.env.NAW_PASSWORD };
const STAFF = { email: process.env.NAW_STAFF_EMAIL ?? 'nhanvien@nawstore.demo', password: process.env.NAW_STAFF_PASSWORD ?? 'Nhanvien2026' };
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const results = [];
const problems = [];

async function newPage(viewport) {
  const ctx = await browser.newContext({ viewport, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', deviceScaleFactor: viewport.width < 500 ? 2 : 1, isMobile: viewport.width < 500, hasTouch: viewport.width < 500 });
  // The sandbox has no internet: external fonts fail gracefully (system font fallback).
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_FAILED/.test(m.text()) && !(page.url().endsWith('/login') && /status of 400/.test(m.text()))) problems.push(`[console ${viewport.width}] ${page.url()} ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[pageerror ${viewport.width}] ${page.url()} ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`[HTTP ${r.status()}] ${r.url()}`); });
  return { ctx, page };
}

async function step(name, fn) {
  try {
    await fn();
    results.push({ name, status: 'PASS' });
  } catch (e) {
    results.push({ name, status: 'FAIL', error: String(e.message ?? e).split('\n')[0] });
  }
}

async function login(page, who) {
  await page.goto(`${BASE}/login`);
  await page.locator('input[autocomplete=username]').fill(who.email);
  await page.locator('input[autocomplete=current-password]').fill(who.password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
}

async function noOverflow(page, label) {
  const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (w > 1) problems.push(`[overflow] ${label}: ${w}px`);
}

const PAGES = [['dashboard', '/'], ['imports', '/imports'], ['products', '/products'], ['orders', '/orders'], ['customers', '/customers'], ['expenses', '/expenses'], ['reports', '/reports'], ['settings', '/settings']];

// ---------------------------------------------------------------- desktop, owner
{
  const { ctx, page } = await newPage({ width: 1366, height: 860 });
  await step('E2E-01 Đăng nhập sai hiển thị thông báo chung', async () => {
    await page.goto(`${BASE}/login`);
    await page.screenshot({ path: `${OUT}/desktop-login.png` });
    await page.locator('input[autocomplete=username]').fill(OWNER.email);
    await page.locator('input[autocomplete=current-password]').fill('sai-mat-khau-1');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await page.getByText('Email hoặc mật khẩu không đúng.').waitFor({ timeout: 10000 });
  });
  await step('E2E-02 Chủ cửa hàng đăng nhập, xem tổng quan', async () => {
    await login(page, OWNER);
    await page.getByText('Naw Store').first().waitFor();
    await page.waitForLoadState('networkidle');
  });
  await step('E2E-03 Mọi trang hiển thị dữ liệu, không lỗi, không tràn ngang (desktop)', async () => {
    for (const [name, path] of PAGES) {
      await page.goto(`${BASE}${path}`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(400);
      await noOverflow(page, `desktop ${name}`);
      await page.screenshot({ path: `${OUT}/desktop-${name}.png`, fullPage: true });
    }
    await page.goto(`${BASE}/products`);
    await page.getByText('Mô hình Mercedes G63 1:18').first().waitFor();
  });
  await step('E2E-04 Thêm sản phẩm qua form', async () => {
    await page.goto(`${BASE}/products`);
    await page.getByRole('button', { name: 'Thêm sản phẩm' }).first().click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Mã SKU').fill('E2E-001');
    await dlg.getByLabel('Tên sản phẩm').fill('Mô hình Ford Mustang 1:24 (E2E)');
    await dlg.getByLabel('Giá bán').fill('650000');
    await page.screenshot({ path: `${OUT}/desktop-product-form.png` });
    await dlg.getByRole('button', { name: 'Lưu sản phẩm' }).click();
    await page.getByText('Mô hình Ford Mustang 1:24 (E2E)').first().waitFor({ timeout: 10000 });
  });
  await step('E2E-05 Thêm khách hàng', async () => {
    await page.goto(`${BASE}/customers`);
    await page.getByRole('button', { name: 'Thêm khách' }).first().click();
    await page.getByRole('dialog').getByLabel('Tên khách').fill('Khách E2E Đỗ Văn Bình');
    await page.getByRole('dialog').getByLabel('Số điện thoại').fill('0911 000 111');
    await page.getByRole('dialog').getByRole('button', { name: /^Lưu/ }).click();
    await page.getByText('Khách E2E Đỗ Văn Bình').first().waitFor({ timeout: 10000 });
  });
  await step('E2E-06 Giao thành công một đơn đang chờ, tồn kho & trạng thái cập nhật', async () => {
    await page.goto(`${BASE}/orders`);
    await page.getByText('Lê Quang Huy').first().click();
    await page.waitForURL(/\/orders\/[0-9a-f-]{36}$/);
    const orderId = new URL(page.url()).pathname.split('/').pop();
    const read = async path => {
      const res = await page.request.get(BASE + '/api' + path);
      if (!res.ok()) throw new Error('GET ' + path + ' HTTP ' + res.status());
      return res.json();
    };
    const membership = await read('/me/membership');
    const inventory = async () => {
      const list = await read('/stores/' + membership.store.id + '/products');
      const item = list.find(p => p.sku === 'XM-1202');
      if (!Number.isInteger(item?.stock_quantity)) throw new Error('Thiếu tồn kho XM-1202');
      return item.stock_quantity;
    };
    const before = await inventory();
    const orderPath = '/orders/' + orderId;
    if ((await read(orderPath)).delivery_status !== 'pending') throw new Error('Đơn mẫu không ở trạng thái chờ');
    await page.getByRole('button', { name: 'Giao thành công' }).first().waitFor();
    await page.screenshot({ path: `${OUT}/desktop-order-detail.png`, fullPage: true });
    await page.getByRole('button', { name: 'Giao thành công' }).first().click();
    const confirm = page.getByRole('dialog').getByRole('button', { name: /Giao thành công|Xác nhận/ });
    if (await confirm.count()) await confirm.first().click();
    await page.waitForFunction(async path => {
      const res = await fetch('/api' + path);
      return res.ok && (await res.json()).delivery_status === 'delivered';
    }, orderPath, { timeout: 10000 });
    await page.getByText(/Thành công|Đã giao/).first().waitFor({ timeout: 10000 });
    if (await inventory() !== before) throw new Error('Đã giữ hàng khi tạo đơn nhưng tồn kho lại đổi khi giao');
  });
  await step('E2E-07 Ghi chi phí', async () => {
    await page.goto(`${BASE}/expenses`);
    await page.getByRole('button', { name: 'Thêm chi phí' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Loại chi phí').fill('Phí ship trả hàng E2E');
    await dlg.getByLabel('Số tiền đã thanh toán').fill('45000');
    await dlg.getByRole('button', { name: 'Lưu' }).click();
    await page.getByText('Phí ship trả hàng E2E').first().waitFor({ timeout: 10000 });
  });
  await step('E2E-08 Báo cáo kỳ hiện tại có doanh thu', async () => {
    await page.goto(`${BASE}/reports`);
    await page.waitForLoadState('networkidle');
    await page.getByText(/Doanh thu/).first().waitFor();
  });
  await step('E2E-09 Đăng xuất thu hồi phiên', async () => {
    await page.goto(`${BASE}/`);
    await page.getByRole('button', { name: /Naw|Chủ|tài khoản|menu/i }).last().click().catch(() => {});
    const out = page.getByRole('menuitem', { name: /Đăng xuất/ });
    if (await out.count()) await out.click();
    else await page.getByRole('button', { name: /Đăng xuất/ }).first().click();
    await page.waitForURL(/\/login/, { timeout: 10000 });
    const r = await page.request.get(`${BASE}/api/me/profile`);
    if (r.status() !== 401) throw new Error(`profile after logout: ${r.status()}`);
  });
  await ctx.close();
}

// ---------------------------------------------------------------- mobile, staff
{
  const { ctx, page } = await newPage({ width: 390, height: 844 });
  await step('E2E-10 Nhân viên đăng nhập trên điện thoại; mọi trang không tràn ngang', async () => {
    await page.goto(`${BASE}/login`);
    await page.screenshot({ path: `${OUT}/mobile-login.png` });
    await login(page, STAFF);
    for (const [name, path] of PAGES) {
      await page.goto(`${BASE}${path}`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(400);
      await noOverflow(page, `mobile ${name}`);
      await page.screenshot({ path: `${OUT}/mobile-${name}.png`, fullPage: true });
    }
  });
  await step('E2E-11 Nhân viên không có quyền chủ (điều chỉnh kho bị máy chủ từ chối)', async () => {
    const products = await (await page.request.get(`${BASE}/api/me/membership`)).json();
    const list = await (await page.request.get(`${BASE}/api/stores/${products.store.id}/products`)).json();
    const r = await page.request.post(`${BASE}/api/products/${list[0].id}/adjust`, { headers: { 'x-naw-client': '1' }, data: { delta: 1 } });
    if (r.status() !== 403) throw new Error(`adjust as staff: ${r.status()}`);
    const settings = await page.request.patch(`${BASE}/api/stores/${products.store.id}`, { headers: { 'x-naw-client': '1' }, data: { name: 'x', default_low_stock_threshold: 1, allow_oversell: true, allow_delete_imports: true } });
    if (settings.status() !== 403) throw new Error(`settings as staff: ${settings.status()}`);
  });
  await ctx.close();
}

await browser.close();
const summary = { pass: results.filter((r) => r.status === 'PASS').length, fail: results.filter((r) => r.status === 'FAIL').length, results, problems };
writeFileSync(`${OUT}/e2e-result.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 1));
process.exit(summary.fail || problems.length ? 1 : 0);
