/** Định dạng và đọc số tiền. Tiền VND luôn là số nguyên. */
const vnd = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })
const kg = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 })
const cny = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function formatVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return `${vnd.format(Math.round(value))}đ`
}

export function formatNumber(value: number): string {
  return vnd.format(value)
}

/** Cân nặng (kg): giữ tối đa 3 chữ số thập phân, vd 3,1 / 1,32 (KHÔNG làm tròn về số nguyên). */
export function formatKg(value: number): string {
  return kg.format(value)
}

export function formatCny(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return `¥${cny.format(value)}`
}

/** "1.250.000" -> 1250000; chuỗi rỗng -> null */
export function parseMoney(input: string): number | null {
  const digits = input.replace(/[^\d]/g, '')
  if (digits === '') return null
  return Number.parseInt(digits, 10)
}

/** Chuẩn hóa số điện thoại VN để so khớp (bỏ khoảng trắng, dấu chấm, +84 -> 0) */
export function normalizePhone(phone: string): string {
  const d = phone.replace(/[^\d+]/g, '')
  return d.startsWith('+84') ? `0${d.slice(3)}` : d
}

// --- Tên gọi dùng chung trong giao diện ---
export const formatVND = formatVnd
export const formatCNY = formatCny
export const round2 = (n: number): number => Math.round(n * 100) / 100
