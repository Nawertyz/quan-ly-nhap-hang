/**
 * Exact decimal arithmetic for money/cost formulas.
 *
 * PostgreSQL stored CNY prices as numeric(14,2), exchange rates as numeric(12,4) and weights as numeric(10,3),
 * and computed costs with numeric (decimal) arithmetic, then round() (half away from zero). D1/SQLite has no
 * decimal type, so the D1 schema stores these as scaled integers (×100, ×10000, grams) and the Worker evaluates
 * formulas as exact rationals with BigInt before rounding. This matches PostgreSQL for every input whose exact
 * result is not within 1e-16 of a .5 boundary (PostgreSQL itself rounds intermediate quotients at ~20 digits).
 */
import { invalid } from './errors';

export interface Rational {
  n: bigint;
  d: bigint;
}

/**
 * Parses a JSON number (or numeric string) into an exact rational. Uses the shortest round-trip decimal
 * representation, which is what JSON.stringify sent and what PostgreSQL parsed.
 */
export function parseDecimal(value: unknown, field: string): Rational {
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : typeof value === 'string' ? value.trim() : '';
  const m = /^(-)?(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!m) throw invalid(`${field} không phải là số hợp lệ.`);
  const [, sign, int, frac = '', exp = '0'] = m;
  let n = BigInt(int + frac);
  const scale = frac.length - Number.parseInt(exp, 10);
  if (Math.abs(scale) > 40) throw invalid(`${field} không phải là số hợp lệ.`);
  let d = 1n;
  if (scale > 0) d = 10n ** BigInt(scale);
  else if (scale < 0) n *= 10n ** BigInt(-scale);
  if (sign) n = -n;
  return { n, d };
}

/** Rounds n/d to the nearest integer, ties away from zero (PostgreSQL round(numeric)). */
export function roundHalfAway(n: bigint, d: bigint): bigint {
  if (d === 0n) throw new Error('division by zero');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const neg = n < 0n;
  const a = neg ? -n : n;
  const q = (2n * a + d) / (2n * d);
  return neg ? -q : q;
}

/**
 * Converts a decimal input to a scaled integer the way numeric(p, s) does on insert:
 * value × 10^scale rounded half away from zero, rejecting values outside the column's precision.
 */
export function toScaled(value: unknown, scale: number, field: string, maxIntegerDigits: number): number {
  const r = parseDecimal(value, field);
  const scaled = roundHalfAway(r.n * 10n ** BigInt(scale), r.d);
  const limit = 10n ** BigInt(maxIntegerDigits + scale);
  if (scaled >= limit || scaled <= -limit) throw invalid(`${field} vượt quá giới hạn cho phép.`);
  return Number(scaled);
}

/** Scaled integer back to a JS number for API responses (e.g. 650 with scale 2 -> 6.5). */
export const fromScaled = (value: number | null, scale: number): number | null =>
  value === null || value === undefined ? null : Number((value / 10 ** scale).toFixed(scale));

export const toNumber = (v: bigint): number => {
  if (v > BigInt(Number.MAX_SAFE_INTEGER) || v < -BigInt(Number.MAX_SAFE_INTEGER)) throw invalid('Giá trị vượt quá giới hạn.');
  return Number(v);
};
