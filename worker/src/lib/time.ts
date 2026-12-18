/** Time helpers. Timestamps are stored as ISO 8601 UTC; business dates use Vietnam time (UTC+7, no DST). */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export const nowIso = (): string => new Date().toISOString();

/** Today's date in Vietnam, YYYY-MM-DD. */
export const vnToday = (now = new Date()): string => new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

/** YYMMDD in Vietnam time, used by order/import codes (next_code in the original schema). */
export const vnCodeDay = (now = new Date()): string => vnToday(now).slice(2).replace(/-/g, '');

/** ISO UTC instant of the start / end of a Vietnam calendar day. */
export const vnDayStartIso = (ymd: string): string => new Date(`${ymd}T00:00:00+07:00`).toISOString();
export const vnDayEndIso = (ymd: string): string => new Date(`${ymd}T23:59:59.999+07:00`).toISOString();

export function isYmd(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
