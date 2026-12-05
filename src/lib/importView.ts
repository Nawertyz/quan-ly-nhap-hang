/**
 * Xem sản phẩm THEO TỪNG ĐƠN NHẬP (hàm thuần).
 *  - Mỗi dòng = một sản phẩm của một đơn nhập, với số lượng của đơn đó và giá vốn BAN ĐẦU của đơn đó
 *    (giá CNY × tỷ giá + ship nội địa chia đều + cân nặng × giá/kg). Giá này không bị bình quân hóa.
 *  - Đơn đã nhập kho: dùng giá vốn đã chốt (unit_cost_vnd). Đơn chưa nhập kho: tính tạm bằng cùng công thức.
 *  - Tổng sản phẩm (tồn kho + giá vốn bình quân gia quyền) vẫn lấy từ bảng products, không tính ở đây.
 */
import { calcLandedUnitCosts } from '@/lib/accounting';
import type { ImportOrder } from '@/types';

export interface ImportProductRow {
  key: string;
  productId: string;
  name: string;
  sku: string;
  variant: string | null;
  quantity: number;
  weightKg: number;
  unitCostVnd: number;
  /** true = giá vốn tạm tính (đơn chưa nhập kho, chưa chốt) */
  estimated: boolean;
}

export interface ImportProductGroup {
  order: ImportOrder;
  rows: ImportProductRow[];
  totalQuantity: number;
  totalCostVnd: number;
}

export function buildImportProductRows(order: ImportOrder): ImportProductGroup {
  const items = order.import_order_items ?? [];
  const lines = items.map((i) => ({ quantity: i.quantity, unitPriceCny: i.unit_price_cny, weightKg: i.weight_kg ?? 0 }));
  const estimates = calcLandedUnitCosts(lines, order.exchange_rate_vnd_per_cny, order.domestic_shipping_cny, order.consignment_per_kg_vnd);
  const rows = items.map((i, idx): ImportProductRow => ({
    key: i.id, productId: i.product_id, name: i.product_name_snapshot, sku: i.sku_snapshot, variant: i.variant,
    quantity: i.quantity, weightKg: i.weight_kg ?? 0,
    unitCostVnd: i.unit_cost_vnd ?? estimates[idx] ?? 0, estimated: i.unit_cost_vnd == null,
  }));
  return {
    order, rows,
    totalQuantity: rows.reduce((s, r) => s + r.quantity, 0),
    totalCostVnd: rows.reduce((s, r) => s + r.quantity * r.unitCostVnd, 0),
  };
}

/** Tìm đơn nhập theo mã đơn / mã vận đơn (không phân biệt hoa thường). Khớp chính xác thì chỉ trả về đơn đó. */
export function findImportsByCode(orders: ImportOrder[], code: string, limit = 10): ImportOrder[] {
  const needle = code.trim().toLowerCase();
  if (!needle) return [];
  const exact = orders.filter((o) => o.import_code.trim().toLowerCase() === needle);
  if (exact.length > 0) return exact;
  return orders.filter((o) => o.import_code.toLowerCase().includes(needle)).slice(0, limit);
}
