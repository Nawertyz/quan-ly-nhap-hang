import {
  calcDisplayWeightKg, calcImportTotals, calcWeightFeeInCost, calcInventoryValue, calcOrderFinancials, calcPaymentSummary, summarizeReport,
  type OrderFinancials, type ReportTotals,
} from '@/lib/accounting';
import { isLowStock } from '@/lib/inventory';
import { eachDay, inRange, toStoreDate, type DateRange } from '@/lib/date';
import { toOrderInput } from '@/features/orders/orderMapping';
import type { DeliveryMethod, Expense, ImportOrder, PaymentKind, Product, SalesOrder } from '@/types';

export interface PaymentRow { kind: PaymentKind; is_deposit?: boolean; amount_vnd: number; payment_date: string }

/** Gom chi phí theo loại (không phân biệt hoa thường / khoảng trắng thừa), lớn nhất trước. */
export function groupExpenses(expenses: Pick<Expense, 'category' | 'amount_vnd'>[]): CategoryTotal[] {
  const m = new Map<string, CategoryTotal>();
  for (const e of expenses) {
    const label = e.category.trim().replace(/\s+/g, ' ');
    const key = label.toLocaleLowerCase('vi');
    const t = m.get(key) ?? { category: label, total: 0, count: 0 };
    t.total += e.amount_vnd;
    t.count += 1;
    m.set(key, t);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

export interface PeriodData {
  /** Đơn có ngày tạo / ngày giao / ngày hủy nằm trong kỳ. */
  orders: SalesOrder[];
  /** Tất cả đơn đang chưa giao (không giới hạn ngày) - dùng cho lợi nhuận tạm tính & đếm đơn chưa giao. */
  pendingOrders: SalesOrder[];
  /** Đơn chưa hủy còn công nợ (không giới hạn ngày). */
  openOrders: SalesOrder[];
  payments: PaymentRow[];
  expenses: Expense[];
  imports: ImportOrder[];
  products: Product[];
}

export interface ImportCostRow {
  id: string;
  code: string;
  orderedAt: string;
  receivedAt: string | null;
  status: ImportOrder['status'];
  /** Số cân của đơn (kg); 0 = chưa có dữ liệu */
  weightKg: number;
  /** Tiền cân thực tế; null = chưa cập nhật */
  consignmentVnd: number | null;
  /** Ship kho Việt Nam về nhà; null = chưa cập nhật */
  warehouseToHomeVnd: number | null;
}

export interface SeriesPoint { label: string; revenue: number; profit: number }

export interface ReportSummary extends ReportTotals {
  /** Công nợ khách hàng hiện tại (Σ còn phải thu của đơn chưa hủy) */
  receivables: number;
}

export interface CategoryTotal { category: string; total: number; count: number }

export interface CodSummary {
  /** Tiền cọc khách đưa trong kỳ (theo ngày ghi nhận) */
  depositReceived: number;
  /** Tiền thu thêm ngoài cọc (COD đã ghi nhận) trong kỳ */
  codCollected: number;
  /** Tổng tiền thu từ khách của đơn giao thành công trong kỳ = cọc + COD = tổng tiền đơn (hàng + ship) */
  deliveredTotal: number;
  /** COD của đơn giao thành công trong kỳ = tổng tiền đơn (hàng + ship) − tiền cọc */
  deliveredCod: number;
  /** COD sắp thu: còn lại khách phải trả của các đơn chưa giao / đang giao */
  codToCollect: number;
}

export interface OrderRow { order: SalesOrder; f: OrderFinancials }

/** Nhóm hình thức giao hàng dùng trong báo cáo. */
export type DeliveryGroup = 'self' | 'carrier' | 'pickup';
export const deliveryGroupOf = (m: DeliveryMethod): DeliveryGroup => (m === 'self' ? 'self' : m === 'pickup' ? 'pickup' : 'carrier');
export interface DeliveryGroupSummary { revenue: number; count: number }

export interface ReportResult {
  range: DateRange;
  summary: ReportSummary;
  deliveredRows: OrderRow[];
  cancelledRows: OrderRow[];
  counts: { createdInRange: number; deliveredInRange: number; pendingNow: number; cancelledInRange: number };
  /** Tiền đã thu trong kỳ = thu - hoàn */
  collected: number;
  /** Tiền thu từ khách: cọc / COD */
  cod: CodSummary;
  /** Doanh thu bán hàng (đơn thành công trong kỳ) theo hình thức giao: tự đi ship / đơn vị vận chuyển / khách tự lấy */
  byDelivery: Record<DeliveryGroup, DeliveryGroupSummary>;
  importsWithUnknownFees: number;
  /** Đơn nhập trong kỳ (mã vận đơn, số cân, tiền cân, ship về VN) - mở khi bấm "Tổng chi phí nhập hàng" */
  importRows: ImportCostRow[];
  inventory: { units: number; value: number; lowStock: Product[] };
  series: SeriesPoint[];
  statusShare: Array<{ name: string; value: number }>;
  topProducts: Array<{ name: string; quantity: number; revenue: number }>;
  /** Chi phí khác theo loại, lớn nhất trước */
  expensesByCategory: CategoryTotal[];
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

function buildSeries(range: DateRange, delivered: OrderRow[]): SeriesPoint[] {
  const monthly = daysBetween(range.from, range.to) > 62;
  const keyOf = (ymd: string) => (monthly ? ymd.slice(0, 7) : ymd);
  const map = new Map<string, SeriesPoint>();
  for (const ymd of eachDay(range)) {
    const key = keyOf(ymd);
    if (!map.has(key)) map.set(key, { label: monthly ? `${key.slice(5)}/${key.slice(0, 4)}` : `${ymd.slice(8)}/${ymd.slice(5, 7)}`, revenue: 0, profit: 0 });
  }
  for (const { order, f } of delivered) {
    const p = map.get(keyOf(toStoreDate(order.delivered_at as string)));
    if (p) { p.revenue += f.totalRevenue; p.profit += f.profit; }
  }
  return [...map.values()];
}

/** Ghép dữ liệu thô thành báo cáo. Hàm thuần - toàn bộ công thức tiền nằm ở lib/accounting. */
export function buildReport(data: PeriodData, range: DateRange): ReportResult {
  const productMap = new Map(data.products.map((p) => [p.id, p]));
  const row = (order: SalesOrder): OrderRow => ({ order, f: calcOrderFinancials(toOrderInput(order, productMap)) });

  // Doanh thu ghi nhận theo NGÀY GIAO THÀNH CÔNG (giờ Việt Nam); đơn hủy theo ngày hủy
  const delivered = data.orders.filter((o) => o.delivery_status === 'delivered' && o.delivered_at && inRange(toStoreDate(o.delivered_at), range)).map(row);
  const cancelled = data.orders.filter((o) => o.delivery_status === 'cancelled' && o.cancelled_at && inRange(toStoreDate(o.cancelled_at), range)).map(row);
  const pending = data.pendingOrders;

  const activeImports = data.imports.filter((i) => i.status !== 'cancelled');
  const importTotals = activeImports.map((i) => calcImportTotals(
    (i.import_order_items ?? []).map((x) => ({ quantity: x.quantity, unitPriceCny: x.unit_price_cny })),
    i.exchange_rate_vnd_per_cny, i.domestic_shipping_cny, i.consignment_shipping_vnd, i.warehouse_to_home_shipping_vnd,
  ));
  // HIỂN THỊ: phí cân = đúng tổng tiền cân thực tế của các đơn nhập (khớp số bạn tự cộng).
  // Phần phí cân đã nằm trong giá vốn (cân nặng × giá/kg) không bị trừ lại khi tính lợi nhuận (tối đa bằng tiền cân đã ghi của đơn đó).
  const lineOf = (i: ImportOrder) => (i.import_order_items ?? []).map((x) => ({ quantity: x.quantity, unitPriceCny: x.unit_price_cny, weightKg: x.weight_kg }));
  const weightFeeInCogsOf = (i: ImportOrder) => (i.consignment_shipping_vnd == null ? 0 : Math.min(i.consignment_shipping_vnd, calcWeightFeeInCost(lineOf(i), i.consignment_per_kg_vnd)));
  const weightFeeInCogsVnd = activeImports.reduce((a, i) => a + weightFeeInCogsOf(i), 0);
  const consignmentVnd = activeImports.reduce((a, i) => a + (i.consignment_shipping_vnd ?? 0), 0);
  const importCostVnd = consignmentVnd + activeImports.reduce((a, i) => a + (i.warehouse_to_home_shipping_vnd ?? 0), 0);
  const warehouseToHomeVnd = activeImports.reduce((a, i) => a + (i.warehouse_to_home_shipping_vnd ?? 0), 0);
  const domesticShippingVnd = importTotals.reduce((a, t) => a + t.domesticShippingVnd, 0);
  const otherExpensesVnd = data.expenses.reduce((a, e) => a + e.amount_vnd, 0);

  const totals = summarizeReport(
    [...delivered.map((r) => r.order), ...cancelled.map((r) => r.order), ...pending].map((o) => toOrderInput(o, productMap)),
    { importCostVnd, otherExpensesVnd, consignmentVnd, warehouseToHomeVnd, domesticShippingVnd, weightFeeInCogsVnd },
  );
  const receivables = data.openOrders.reduce((a, o) => a + calcPaymentSummary(toOrderInput(o)).outstanding, 0);

  const created = data.orders.filter((o) => inRange(o.order_date, range));
  const counts = { createdInRange: created.length, deliveredInRange: delivered.length, pendingNow: pending.length, cancelledInRange: cancelled.length };

  const collected = data.payments.reduce((a, p) => a + (p.kind === 'payment' ? p.amount_vnd : p.kind === 'refund' ? -p.amount_vnd : 0), 0);

  const depositReceived = data.payments.reduce((a, p) => a + (p.kind === 'payment' && p.is_deposit ? p.amount_vnd : 0), 0);
  const codCollected = data.payments.reduce((a, p) => a + (p.kind === 'payment' && !p.is_deposit ? p.amount_vnd : 0), 0);
  const deliveredCod = delivered.reduce((a, { order }) => { const s = calcPaymentSummary(toOrderInput(order)); return a + Math.max(0, s.orderTotal - s.deposit); }, 0);
  const codToCollect = pending.reduce((a, o) => a + calcPaymentSummary(toOrderInput(o)).outstanding, 0);
  const deliveredTotal = delivered.reduce((a, { order }) => a + calcPaymentSummary(toOrderInput(order)).orderTotal, 0);
  const cod: CodSummary = { depositReceived, codCollected, deliveredTotal, deliveredCod, codToCollect };

  const byDelivery: Record<DeliveryGroup, DeliveryGroupSummary> = { self: { revenue: 0, count: 0 }, carrier: { revenue: 0, count: 0 }, pickup: { revenue: 0, count: 0 } };
  for (const { order, f } of delivered) { const g = byDelivery[deliveryGroupOf(order.delivery_method)]; g.revenue += f.goodsRevenue; g.count += 1; }

  const active = data.products.filter((p) => p.is_active);
  const top = new Map<string, { name: string; quantity: number; revenue: number }>();
  for (const { order } of delivered) {
    for (const it of order.sales_order_items ?? []) {
      const t = top.get(it.product_id) ?? { name: it.product_name_snapshot, quantity: 0, revenue: 0 };
      const net = it.quantity - (it.returned_quantity ?? 0);
      t.quantity += net;
      t.revenue += net * it.selling_price_vnd;
      top.set(it.product_id, t);
    }
  }

  const share = { pending: 0, shipping: 0, delivered: 0, cancelled: 0 };
  for (const o of created) share[o.delivery_status]++;

  return {
    range,
    summary: { ...totals, receivables },
    deliveredRows: delivered,
    cancelledRows: cancelled,
    counts,
    collected,
    cod,
    byDelivery,
    importsWithUnknownFees: importTotals.filter((t) => !t.isComplete).length,
    importRows: activeImports.map((i): ImportCostRow => ({
      id: i.id, code: i.import_code, orderedAt: i.ordered_at, receivedAt: i.received_at, status: i.status,
      weightKg: calcDisplayWeightKg(lineOf(i), i.consignment_shipping_vnd, i.consignment_per_kg_vnd, i.total_weight_kg),
      consignmentVnd: i.consignment_shipping_vnd, warehouseToHomeVnd: i.warehouse_to_home_shipping_vnd,
    })).sort((a, b) => b.orderedAt.localeCompare(a.orderedAt)),
    inventory: {
      units: data.products.reduce((a, p) => a + p.stock_quantity, 0),
      value: calcInventoryValue(data.products.map((p) => ({ stockQuantity: p.stock_quantity, avgCostVnd: p.avg_cost_vnd }))),
      lowStock: active.filter((p) => isLowStock(p.stock_quantity, p.low_stock_threshold)),
    },
    series: buildSeries(range, delivered),
    statusShare: [
      { name: 'Đã tạo', value: share.pending },
      { name: 'Đang giao', value: share.shipping },
      { name: 'Thành công', value: share.delivered },
      { name: 'Đã hủy', value: share.cancelled },
    ].filter((s) => s.value > 0),
    topProducts: [...top.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5),
    expensesByCategory: groupExpenses(data.expenses),
  };
}
