/** Input parsing helpers. All throw ApiError 22023 with a Vietnamese message on bad input. */
import { invalid } from './errors';
import { isYmd } from './time';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw invalid(`${field} không hợp lệ.`);
  return value.toLowerCase();
}

export function optUuid(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  return uuid(value, field);
}

/** trim + empty -> null (nullif(trim(x), '') in the original SQL). */
export function optText(value: unknown, max = 2000): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (s.length > max) throw invalid(`Nội dung quá dài (tối đa ${max} ký tự).`);
  return s === '' ? null : s;
}

export function text(value: unknown, field: string, min = 1, max = 200): string {
  const s = value === null || value === undefined ? '' : String(value).trim();
  if ([...s].length < min || [...s].length > max) throw invalid(`${field} phải từ ${min} đến ${max} ký tự.`);
  return s;
}

/** Integer (bigint columns hold VND; JS safe integers cover ±9e15 đồng). */
export function int(value: unknown, field: string, opts: { min?: number; max?: number } = {}): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(n)) throw invalid(`${field} phải là số nguyên.`);
  if (opts.min !== undefined && n < opts.min) throw invalid(`${field} không được nhỏ hơn ${opts.min}.`);
  if (opts.max !== undefined && n > opts.max) throw invalid(`${field} không được lớn hơn ${opts.max}.`);
  return n;
}

export function optInt(value: unknown, field: string, opts: { min?: number; max?: number } = {}): number | null {
  if (value === null || value === undefined || value === '') return null;
  return int(value, field, opts);
}

export function bool(value: unknown, field: string): boolean {
  if (typeof value === 'boolean') return value;
  throw invalid(`${field} phải là true/false.`);
}

export function ymd(value: unknown, field: string): string {
  if (!isYmd(value)) throw invalid(`${field} phải có dạng YYYY-MM-DD.`);
  return value;
}

export function optYmd(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  return ymd(value, field);
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) throw invalid(`${field} không hợp lệ.`);
  return value as T;
}

export function array(value: unknown, field: string, max = 500): unknown[] {
  if (!Array.isArray(value)) throw invalid(`${field} phải là danh sách.`);
  if (value.length > max) throw invalid(`${field} quá nhiều dòng (tối đa ${max}).`);
  return value;
}

export function obj(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Unicode-aware case-insensitive key (PostgreSQL lower(btrim(x)) with a UTF-8 locale). */
export const ciKey = (s: string): string => s.trim().toLowerCase();
