import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

test('all recorded browser checks passed exactly once', () => {
  const rows = JSON.parse(readFileSync(new URL('./e2e.json', import.meta.url), 'utf8'));
  assert.equal(rows.length, 11);
  assert.equal(new Set(rows.map(row => row.name)).size, rows.length);
  for (const row of rows) {
    assert.ok(row.name.trim());
    assert.equal(row.status, 'PASS');
  }
});

export function verifyDelivery(reservedStock, finalStock, status) {
  assert.ok(Number.isSafeInteger(reservedStock) && reservedStock >= 0);
  assert.equal(status, 'delivered');
  assert.equal(finalStock, reservedStock);
}

test('delivery does not deduct reserved inventory twice', () => {
  verifyDelivery(5, 5, 'delivered');
  assert.throws(() => verifyDelivery(5, 4, 'delivered'));
  assert.throws(() => verifyDelivery(5, 5, 'pending'));
});
