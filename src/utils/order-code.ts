import { toVnDate } from '@/lib/date'

/** Mã gợi ý: PREFIX-YYMMDD-XXXX (người dùng có thể sửa). Trùng mã sẽ bị database từ chối. */
export function suggestCode(prefix: 'NH' | 'DH', now: Date = new Date(), random: () => number = Math.random): string {
  const d = toVnDate(now).replace(/-/g, '').slice(2)
  const suffix = Math.floor(random() * 36 ** 4).toString(36).toUpperCase().padStart(4, '0')
  return `${prefix}-${d}-${suffix}`
}
