/**
 * In-memory view of the products an operation touches, written back with revision guards.
 * Replaces "SELECT * FROM products WHERE id = ? FOR UPDATE" + per-row UPDATEs of the PL/pgSQL functions.
 */
import type { Env } from '../env';
import { all, newId, type Tx } from '../lib/db';
import { nowIso } from '../lib/time';

export interface ProductState {
  id: string;
  store_id: string;
  name: string;
  sku: string;
  stock_quantity: number;
  avg_cost_vnd: number;
  rev: number;
}

export type MovementType = 'import' | 'sale' | 'return' | 'adjustment';

export interface Movement {
  productId: string;
  type: MovementType;
  delta: number;
  unitCost: number | null;
  stockAfter: number;
  importOrderId?: string | null;
  salesOrderId?: string | null;
  note: string | null;
}

export class ProductBook {
  private readonly products = new Map<string, ProductState>();
  private readonly original = new Map<string, { stock: number; avg: number; rev: number }>();
  private readonly movements: Movement[] = [];

  /** Loads products of one store; ids not found (or of another store) are simply absent. */
  static async load(env: Env, storeId: string, ids: Iterable<string>): Promise<ProductBook> {
    const book = new ProductBook();
    const list = [...new Set(ids)];
    if (list.length === 0) return book;
    const rows = await all<ProductState>(
      env,
      `SELECT id, store_id, name, sku, stock_quantity, avg_cost_vnd, rev FROM products
        WHERE store_id = ? AND id IN (SELECT value FROM json_each(?))`,
      storeId,
      JSON.stringify(list),
    );
    for (const r of rows) {
      book.products.set(r.id, { ...r });
      book.original.set(r.id, { stock: r.stock_quantity, avg: r.avg_cost_vnd, rev: r.rev });
    }
    return book;
  }

  has(id: string): boolean {
    return this.products.has(id);
  }

  get(id: string): ProductState {
    const p = this.products.get(id);
    if (!p) throw new Error(`product ${id} not loaded`);
    return p;
  }

  /** Changes stock (and optionally average cost) and records a stock movement with stock_after. */
  move(m: Omit<Movement, 'stockAfter'> & { newAvg?: number }): void {
    const p = this.get(m.productId);
    p.stock_quantity += m.delta;
    if (m.newAvg !== undefined) p.avg_cost_vnd = m.newAvg;
    this.movements.push({ ...m, stockAfter: p.stock_quantity });
  }

  /** Changes average cost only (recost_import_order). */
  setAvg(id: string, avg: number): void {
    this.get(id).avg_cost_vnd = avg;
  }

  /**
   * Appends movement inserts and guarded product updates to the batch. Products are also guarded when
   * they were only read (e.g. their avg cost was copied into a snapshot), so stale reads abort the batch.
   */
  flush(tx: Tx, storeId: string, guardReadOnly: Iterable<string> = []): void {
    const now = nowIso();
    for (const m of this.movements) {
      tx.add(
        `INSERT INTO stock_movements (id, store_id, product_id, movement_type, quantity_delta, unit_cost_vnd, stock_after,
           import_order_id, sales_order_id, note, created_by, created_at, seq)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(),
        storeId,
        m.productId,
        m.type,
        m.delta,
        m.unitCost,
        m.stockAfter,
        m.importOrderId ?? null,
        m.salesOrderId ?? null,
        m.note,
        tx.actor,
        now,
        tx.nextSeq(),
      );
    }
    const guardOnly = new Set(guardReadOnly);
    for (const [id, p] of this.products) {
      const o = this.original.get(id)!;
      if (p.stock_quantity !== o.stock || p.avg_cost_vnd !== o.avg) {
        tx.add(
          'UPDATE products SET stock_quantity = ?, avg_cost_vnd = ?, updated_at = ?, rev = rev + 1 WHERE id = ? AND rev = ?',
          p.stock_quantity,
          p.avg_cost_vnd,
          now,
          id,
          o.rev,
        ).expectChanged();
      } else if (guardOnly.has(id)) {
        tx.add('UPDATE products SET rev = rev + 1 WHERE id = ? AND rev = ?', id, o.rev).expectChanged();
      }
    }
  }
}
