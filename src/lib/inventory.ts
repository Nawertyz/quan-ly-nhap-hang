/**
 * Quy tắc tồn kho (hàm thuần, phản chiếu các hàm SQL deliver_sales_order / cancel_sales_order).
 * Database là nơi thực thi thật (khóa dòng, an toàn nhiều thiết bị); module này dùng để kiểm tra
 * trước trên giao diện và để kiểm thử logic.
 *  - Tồn tăng khi xác nhận nhập kho.
 *  - Tồn GIẢM NGAY KHI TẠO ĐƠN (giữ hàng), kể cả chưa giao (createOrder).
 *  - Giao thành công: không trừ thêm. Hủy đơn (giao không thành công): cộng lại kho. Trả hàng: cộng lại phần trả.
 */
import type { DeliveryStatus } from '@/types'

export type StockMap = Record<string, number>

export interface StockLine {
  productId: string
  quantity: number
}

export interface StockShortage {
  productId: string
  available: number
  needed: number
}

function totalByProduct(lines: StockLine[]): StockMap {
  const out: StockMap = {}
  for (const l of lines) out[l.productId] = (out[l.productId] ?? 0) + l.quantity
  return out
}

export function findShortages(lines: StockLine[], stock: StockMap): StockShortage[] {
  const needs = totalByProduct(lines)
  return Object.entries(needs)
    .filter(([id, needed]) => (stock[id] ?? 0) < needed)
    .map(([productId, needed]) => ({ productId, available: stock[productId] ?? 0, needed }))
}

export type StockResult = { ok: true; stock: StockMap } | { ok: false; reason: string }

export function receiveImport(stock: StockMap, lines: StockLine[], alreadyReceived: boolean): StockResult {
  if (alreadyReceived) return { ok: false, reason: 'Đơn nhập đã nhập kho' }
  const next = { ...stock }
  for (const [id, q] of Object.entries(totalByProduct(lines))) next[id] = (next[id] ?? 0) + q
  return { ok: true, stock: next }
}

/** Tạo đơn: trừ tồn ngay (không âm). Hết hàng và không cho vượt tồn => lỗi. */
export function createOrder(stock: StockMap, lines: StockLine[], allowOversell = false): StockResult {
  if (!allowOversell && findShortages(lines, stock).length > 0) return { ok: false, reason: 'Không đủ tồn kho' }
  const next = { ...stock }
  for (const [id, q] of Object.entries(totalByProduct(lines))) next[id] = Math.max(0, (next[id] ?? 0) - q)
  return { ok: true, stock: next }
}

/** Giao thành công: tồn đã trừ từ lúc tạo đơn nên KHÔNG đổi (và không giao lại đơn đã giao / đã hủy). */
export function deliverOrder(status: DeliveryStatus, stock: StockMap): StockResult {
  if (status !== 'pending' && status !== 'shipping') {
    return { ok: false, reason: `Đơn đã ở trạng thái "${status}", không giao lại` }
  }
  return { ok: true, stock: { ...stock } }
}

/** Hủy đơn / giao không thành công: cộng lại kho phần đã giữ (mọi trạng thái trừ đơn đã hủy). */
export function cancelOrder(status: DeliveryStatus, stock: StockMap, lines: StockLine[]): StockResult {
  if (status === 'cancelled') return { ok: false, reason: 'Đơn đã hủy trước đó' }
  const next = { ...stock }
  for (const [id, q] of Object.entries(totalByProduct(lines))) next[id] = (next[id] ?? 0) + q
  return { ok: true, stock: next }
}

export function isLowStock(stock: number, threshold: number): boolean {
  return stock <= threshold
}
