/**
 * Quy tắc ngày giờ: mọi thống kê theo ngày/tháng/năm dùng múi giờ Asia/Ho_Chi_Minh (UTC+7).
 * Thời điểm (timestamptz) từ database được quy đổi về ngày theo múi giờ này.
 */
export const TIMEZONE = 'Asia/Ho_Chi_Minh'
const VN_OFFSET_MS = 7 * 60 * 60 * 1000

/** ISO timestamp -> 'YYYY-MM-DD' theo giờ Việt Nam */
export function toVnDate(iso: string | Date): string {
  const t = typeof iso === 'string' ? new Date(iso).getTime() : iso.getTime()
  return new Date(t + VN_OFFSET_MS).toISOString().slice(0, 10)
}

export function todayVn(now: Date = new Date()): string {
  return toVnDate(now)
}

export function currentMonthVn(now: Date = new Date()): string {
  return todayVn(now).slice(0, 7)
}

export interface DateRange {
  from: string // YYYY-MM-DD gồm
  to: string // YYYY-MM-DD gồm
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function monthRange(ym: string): DateRange {
  const [y, m] = ym.split('-').map(Number)
  return { from: `${ym}-01`, to: `${ym}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}` }
}

export function yearRange(year: number): DateRange {
  return { from: `${year}-01-01`, to: `${year}-12-31` }
}

export function dayRange(day: string): DateRange {
  return { from: day, to: day }
}

export function inRange(date: string, range: DateRange): boolean {
  return date >= range.from && date <= range.to
}

/** 'YYYY-MM-DD' -> 'DD/MM/YYYY' */
export function formatDate(date: string | null | undefined): string {
  if (!date) return '—'
  const d = date.length > 10 ? toVnDate(date) : date
  const [y, m, day] = d.split('-')
  return `${day}/${m}/${y}`
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const time = new Intl.DateTimeFormat('vi-VN', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit' }).format(d)
  return `${formatDate(toVnDate(d))} ${time}`
}

/** Liệt kê các ngày trong khoảng (tối đa 366) */
export function eachDay(range: DateRange): string[] {
  const out: string[] = []
  const cur = new Date(`${range.from}T00:00:00Z`)
  const end = new Date(`${range.to}T00:00:00Z`)
  while (cur <= end && out.length < 366) {
    out.push(cur.toISOString().slice(0, 10))
    cur.setUTCDate(cur.getUTCDate() + 1)
  }
  return out
}

// --- Tên gọi/hàm dùng trong giao diện ---
export const toStoreDate = toVnDate
export const todayStore = todayVn
export type RangePreset = 'day' | 'month' | 'year' | 'custom'

/** Khoảng thời gian theo loại bộ lọc; anchor là ngày bất kỳ trong kỳ (YYYY-MM-DD) */
export function rangeFor(preset: RangePreset, anchor: string, custom?: DateRange): DateRange {
  switch (preset) {
    case 'day':
      return dayRange(anchor)
    case 'month':
      return monthRange(anchor.slice(0, 7))
    case 'year':
      return yearRange(Number(anchor.slice(0, 4)))
    default:
      return custom ?? dayRange(anchor)
  }
}
