import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { readProduct } from './products.mjs'

const columns = JSON.parse(readFileSync(new URL('./columns.json', import.meta.url)))
const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')
const records = readFileSync(process.argv[2], 'utf8').trimEnd().split('\n').map(line => JSON.parse(line))
const [end, order] = records.pop()
assert.equal(end, 'complete')
assert.deepEqual([...order].sort(), Object.keys(columns).sort())

// Use an ephemeral local binding. A failed rehearsal is restarted with a new DB.
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: 'qa',
    modules: true,
    compatibilityDate: '2026-12-01',
    scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
    assets: {
      directory: fileURLToPath(new URL('../dist/', import.meta.url)),
      binding: 'ASSETS',
      assetConfig: { not_found_handling: 'single-page-application' },
    },
    d1Databases: ['DB'],
  }],
}))
try {
  const db = await mf.getD1Database('DB', 'qa')
  const statements = schema.replace(/--[^\n]*/g, '').split(';').map(s => s.trim()).filter(Boolean)
  await db.batch(statements.map(sql => db.prepare(sql)))
  for (const table of order) {
    const fields = Object.keys(columns[table])
    const rows = records.filter(([name]) => name === table).map(([, row]) => row)
    const insert = db.prepare(`INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?')})`)
    for (let start = 0; start < rows.length; start += 20) {
      await db.batch(rows.slice(start, start + 20).map(row => insert.bind(...row)))
    }
    const projection = fields.map(f => columns[table][f] === 'bigint' ? `CAST(${f} AS TEXT)` : f)
    const actual = await db.prepare(`SELECT ${projection.join(',')} FROM ${table}`).raw()
    const canonical = data => data.map(row => JSON.stringify(row)).sort()
    const expected = canonical(rows)
    const got = canonical(actual)
    if (got.length !== expected.length || got.some((v, i) => v !== expected[i])) {
      throw new Error(`Mismatch in ${table}`)
    }
    console.log(table, rows.length, actual.length, 'MATCH')
  }
  assert.equal(await db.prepare('PRAGMA foreign_key_check').first(), null)
  const product = await db.prepare('SELECT id, store_id FROM products LIMIT 1').first()
  assert.ok(product, 'Test snapshot must include a product')
  const member = await db.prepare('SELECT user_id FROM store_members WHERE store_id = ?').bind(product.store_id).first()
  const other = await db.prepare('SELECT user_id FROM store_members EXCEPT SELECT user_id FROM store_members WHERE store_id = ?').bind(product.store_id).first()
  assert.equal((await readProduct(db, member.user_id, product.store_id, product.id)).id, product.id)
  assert.equal(await readProduct(db, other.user_id, product.store_id, product.id), null)
  const before = await readProduct(db, member.user_id, product.store_id, product.id)
  await assert.rejects(db.batch([
    db.prepare('UPDATE products SET stock_quantity = stock_quantity + 1 WHERE id = ?').bind(product.id),
    db.prepare('UPDATE products SET stock_quantity = -1 WHERE id = ?').bind(product.id),
  ]), /CHECK constraint failed/i)
  assert.equal((await readProduct(db, member.user_id, product.store_id, product.id)).stock_quantity, before.stock_quantity)
  const worker = await mf.getWorker('qa')
  const check = await worker.scheduled()
  assert.equal(check.outcome, 'ok')
  const index = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8')
  for (const route of ['/', '/orders']) {
    const response = await mf.dispatchFetch('http://localhost' + route, {
      headers: { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' },
    })
    assert.equal(response.status, 200, route)
    assert.equal(await response.text(), index)
  }
  console.log('Worker D1 check and SPA navigation OK')
  console.log('FK, member read, cross-store denial, batch rollback OK')
} finally {
  await mf.dispose()
}
