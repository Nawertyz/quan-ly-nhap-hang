/**
 * D1 access helpers.
 *
 * D1 has no interactive transactions, but a batch() runs atomically: any failing statement rolls back the
 * whole batch. Business operations therefore follow "read → decide in TypeScript → write one batch", and
 * every row whose value the decision depended on is written with a guard on its revision counter:
 *
 *   UPDATE products SET ..., rev = rev + 1 WHERE id = ? AND rev = ?
 *   INSERT INTO _assert (ok) VALUES (changes() = 1)        -- CHECK (ok = 1) aborts the batch otherwise
 *
 * If another request changed the row in between, the batch aborts and the operation is re-run on fresh
 * data (runOperation). This replaces SELECT ... FOR UPDATE in the original PL/pgSQL functions.
 */
import type { Env } from '../env';
import { ApiError, ConcurrentChange, fromDbError } from './errors';

export type Row = Record<string, unknown>;

export class Tx {
  readonly statements: D1PreparedStatement[] = [];
  private seq = 0;

  constructor(
    private readonly db: D1Database,
    readonly actor: string | null,
    private readonly storeId: string | null,
  ) {
    // Audit triggers read the acting user from _ctx (auth.uid() in log_audit()).
    this.statements.push(db.prepare('UPDATE _ctx SET actor = ? WHERE id = 1').bind(actor));
  }

  add(sql: string, ...params: unknown[]): this {
    this.statements.push(this.db.prepare(sql).bind(...params));
    return this;
  }

  /** Aborts the batch unless the previous INSERT/UPDATE/DELETE changed exactly `expected` rows. */
  expectChanged(expected = 1): this {
    this.statements.push(this.db.prepare('INSERT INTO _assert (ok) VALUES (changes() = ?)').bind(expected));
    return this;
  }

  /** Monotonic counter to keep stock movements of one operation in order. */
  nextSeq(): number {
    return ++this.seq;
  }

  async commit(): Promise<D1Result[]> {
    this.statements.push(this.db.prepare('DELETE FROM _assert'));
    if (this.storeId) {
      this.statements.push(this.db.prepare('UPDATE store_changes SET seq = seq + 1 WHERE store_id = ?').bind(this.storeId));
    }
    this.statements.push(this.db.prepare('UPDATE _ctx SET actor = NULL WHERE id = 1'));
    try {
      return await this.db.batch(this.statements);
    } catch (error) {
      throw fromDbError(error);
    }
  }
}

/**
 * Runs a read-decide-write operation, retrying when a guarded row changed concurrently.
 * Business errors (ApiError) are not retried.
 */
export async function runOperation<T>(op: () => Promise<T>, attempts = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await op();
    } catch (error) {
      const e = fromDbError(error);
      if (e instanceof ConcurrentChange && i < attempts) continue;
      if (e instanceof ConcurrentChange) {
        throw new ApiError(409, '40001', 'VERSION_CONFLICT: dữ liệu vừa được cập nhật ở thiết bị khác, vui lòng thử lại');
      }
      throw e;
    }
  }
}

export async function first<T = Row>(env: Env, sql: string, ...params: unknown[]): Promise<T | null> {
  return (await env.DB.prepare(sql).bind(...params).first<T>()) ?? null;
}

export async function all<T = Row>(env: Env, sql: string, ...params: unknown[]): Promise<T[]> {
  const res = await env.DB.prepare(sql).bind(...params).all<T>();
  return res.results ?? [];
}

export const newId = (): string => crypto.randomUUID();
