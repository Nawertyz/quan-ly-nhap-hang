/**
 * Xuất Excel (.xlsx) chuẩn: nhiều sheet, định dạng số/ngày, tiêu đề cố định, bộ lọc, hàng tổng dùng công thức thật.
 * Số liệu lấy từ buildReport/accounting nên khớp với màn hình; không tính lại công thức ở nơi khác.
 */
import type { Workbook, Worksheet } from 'exceljs';
import { calcImportTotals, calcOrderFinancials, calcPaymentSummary } from '@/lib/accounting';
import { formatDate, inRange, TIMEZONE, toStoreDate, type DateRange } from '@/lib/date';
import { toOrderInput } from '@/features/orders/orderMapping';
import type { PeriodData, ReportResult } from './buildReport';
import { DELIVERY_METHOD_LABEL, DELIVERY_STATUS_LABEL, IMPORT_STATUS_LABEL, PAYMENT_STATUS_LABEL, type Customer, type SalesOrder } from '@/types';

const VND = '#,##0" đ";[Red]-#,##0" đ"';
const CNY = '#,##0.00" ¥"';
const INT = '#,##0';
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8556E0' } } as const;

interface Col { header: string; key: string; width: number; fmt?: string }

function addTable(ws: Worksheet, cols: Col[], rows: Array<Record<string, string | number | null>>, totalKeys: string[] = []): void {
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.fmt ? { numFmt: c.fmt } : {} }));
  const head = ws.getRow(1);
  head.height = 30;
  head.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  rows.forEach((r) => ws.addRow(r));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (rows.length > 0) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  if (totalKeys.length > 0 && rows.length > 0) {
    const last = rows.length + 1;
    const total = ws.addRow({});
    total.getCell(1).value = 'TỔNG';
    cols.forEach((c, i) => {
      if (totalKeys.includes(c.key)) {
        const letter = ws.getColumn(i + 1).letter;
        total.getCell(i + 1).value = { formula: `SUBTOTAL(109,${letter}2:${letter}${last})`, result: rows.reduce((a, r) => a + (Number(r[c.key]) || 0), 0) };
        total.getCell(i + 1).numFmt = c.fmt ?? INT;
      }
    });
    total.font = { bold: true };
    total.eachCell((cell) => { cell.border = { top: { style: 'medium' } }; });
  }
}

export interface ExportInput {
  data: PeriodData;
  report: ReportResult;
  range: DateRange;
  storeName: string;
  customers?: Customer[];
  /** true = xuất toàn bộ dữ liệu (sao lưu), false = báo cáo theo kỳ */
  full?: boolean;
}

export async function buildWorkbook(input: ExportInput): Promise<Workbook> {
  const { default: ExcelJS } = await import('exceljs');
  const { data, report, range, storeName } = input;
  const wb = new ExcelJS.Workbook();
  wb.creator = storeName;
  wb.created = new Date();
  const s = report.summary;
  const productMap = new Map(data.products.map((p) => [p.id, p]));

  // ---- 1. Tổng quan (có công thức thật cho lãi gộp và lợi nhuận) ----
  const ov = wb.addWorksheet('Tổng quan');
  ov.columns = [{ width: 62 }, { width: 22 }, { width: 60 }];
  ov.mergeCells('A1:C1');
  ov.getCell('A1').value = `${storeName} – ${input.full ? 'Sao lưu toàn bộ dữ liệu' : 'Báo cáo kinh doanh'}`;
  ov.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FF58379C' } };
  ov.getCell('A2').value = `Kỳ: ${formatDate(range.from)} – ${formatDate(range.to)} · Múi giờ ${TIMEZONE} · Xuất lúc ${new Date().toLocaleString('vi-VN', { timeZone: TIMEZONE })}`;
  ov.getCell('A3').value = 'Quy tắc: doanh thu ghi nhận theo ngày giao thành công; tiền ship khách trả là khoản thu, ship thực tế là chi phí; đơn hủy không có doanh thu (chỉ tính cọc giữ lại trừ ship thực tế nếu đã gửi hàng).';
  ov.getCell('A3').font = { italic: true, color: { argb: 'FF666666' } };
  const lines: Array<[string, number | { formula: string; result: number }, string, string?]> = [
    ['Doanh thu bán hàng', s.goodsRevenue, VND],
    ['Tiền ship khách trả', s.shippingFeeRevenue, VND],
    ['Giá vốn hàng bán', s.cogs, VND],
    ['Chi phí ship thực tế', s.shippingCost, VND],
    ['Chi phí nhập hàng (phí ký gửi + ship kho về nhà đã biết)', s.importCost, VND, report.importsWithUnknownFees > 0 ? `${report.importsWithUnknownFees} đơn nhập còn phí chưa cập nhật` : undefined],
    ['Chi phí khác', s.otherExpenses, VND],
    ['Tiền cọc giữ lại đã xác nhận', s.forfeitedIncome, VND],
  ];
  let r = 5;
  ov.getRow(r).values = ['Chỉ tiêu', 'Giá trị', 'Ghi chú'];
  ov.getRow(r).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ov.getRow(r).eachCell((c) => { c.fill = HEADER_FILL; });
  const rowOf: Record<string, number> = {};
  for (const [label, value, fmt, note] of lines) {
    r += 1;
    rowOf[label] = r;
    ov.getRow(r).values = [label, value, note ?? ''];
    ov.getCell(`B${r}`).numFmt = fmt;
  }
  const rv = (l: string) => `B${rowOf[l]}`;
  r += 1;
  ov.getRow(r).values = ['Lãi gộp = Doanh thu bán hàng − Giá vốn', { formula: `${rv('Doanh thu bán hàng')}-${rv('Giá vốn hàng bán')}`, result: s.grossProfit }, ''];
  ov.getCell(`B${r}`).numFmt = VND; ov.getRow(r).font = { bold: true };
  const gross = `B${r}`;
  r += 1;
  ov.getRow(r).values = ['Lợi nhuận cuối cùng', { formula: `${gross}+${rv('Tiền ship khách trả')}+${rv('Tiền cọc giữ lại đã xác nhận')}-${rv('Chi phí ship thực tế')}-${rv('Chi phí nhập hàng (phí ký gửi + ship kho về nhà đã biết)')}-${rv('Chi phí khác')}`, result: s.netProfit }, 'Lãi gộp + ship khách trả + cọc giữ lại − ship thực tế − chi phí nhập hàng − chi phí khác'];
  ov.getCell(`B${r}`).numFmt = VND; ov.getRow(r).font = { bold: true, color: { argb: 'FF1A7F5A' } };
  r += 2;
  const more: Array<[string, number, string]> = [
    ['Tiền đã thu trong kỳ (thu − hoàn)', report.collected, VND], ['Tổng tiền thu từ khách (đơn giao thành công = cọc + COD)', report.cod.deliveredTotal, VND],
    ['Tiền COD thu từ khách (đơn giao thành công trong kỳ)', report.cod.deliveredCod, VND],
    ['Tiền COD sắp thu (đơn chưa giao / đang giao)', report.cod.codToCollect, VND], ['Công nợ khách hàng hiện tại', s.receivables, VND],
    ['Lợi nhuận tạm tính (đơn chưa giao)', s.provisionalProfit, VND], ['Đơn giao thành công trong kỳ', report.counts.deliveredInRange, INT],
    ['Đơn chưa giao (hiện tại)', report.counts.pendingNow, INT], ['Đơn đã hủy trong kỳ', report.counts.cancelledInRange, INT],
    ['Số sản phẩm tồn kho', report.inventory.units, INT], ['Giá trị tồn kho (giá vốn bình quân gia quyền)', report.inventory.value, VND],
  ];
  for (const [label, value, fmt] of more) { ov.getRow(r).values = [label, value]; ov.getCell(`B${r}`).numFmt = fmt; r += 1; }

  // ---- 2. Đơn bán ----
  const seen = new Set<string>();
  const allOrders: SalesOrder[] = [];
  for (const o of [...data.orders, ...data.pendingOrders]) if (!seen.has(o.id)) { seen.add(o.id); allOrders.push(o); }
  allOrders.sort((a, b) => (a.order_date < b.order_date ? 1 : -1));
  addTable(wb.addWorksheet('Đơn bán'), [
    { header: 'Mã đơn', key: 'code', width: 18 }, { header: 'Ngày tạo', key: 'date', width: 12 }, { header: 'Ngày giao', key: 'dd', width: 12 },
    { header: 'Khách hàng', key: 'cust', width: 22 }, { header: 'SĐT', key: 'phone', width: 14 }, { header: 'Đơn vị giao hàng', key: 'method', width: 24 },
    { header: 'Trạng thái giao', key: 'st', width: 18 }, { header: 'Thanh toán', key: 'pay', width: 20 },
    { header: 'Tiền hàng', key: 'goods', width: 15, fmt: VND }, { header: 'Phí ship khách trả', key: 'fee', width: 15, fmt: VND },
    { header: 'Tổng tiền đơn', key: 'total', width: 15, fmt: VND }, { header: 'Đã thu (ròng)', key: 'held', width: 15, fmt: VND },
    { header: 'Còn phải thu', key: 'owe', width: 15, fmt: VND }, { header: 'Cần hoàn khách', key: 'refund', width: 15, fmt: VND },
    { header: 'DT bán hàng', key: 'rev', width: 15, fmt: VND }, { header: 'Ship khách trả', key: 'selfrev', width: 16, fmt: VND },
    { header: 'Giá vốn', key: 'cogs', width: 15, fmt: VND }, { header: 'Ship thực tế', key: 'ship', width: 15, fmt: VND },
    { header: 'Lợi nhuận đã ghi nhận', key: 'profit', width: 16, fmt: VND }, { header: 'Lợi nhuận tạm tính (chưa giao)', key: 'prov', width: 18, fmt: VND },
  ], allOrders.map((o) => {
    const input2 = toOrderInput(o, productMap);
    const f = calcOrderFinancials(input2);
    const p = calcPaymentSummary(input2);
    // Chỉ ghi nhận doanh thu/lợi nhuận cho đơn giao (hoặc hủy) TRONG kỳ, khớp sheet "Tổng quan"
    const delivered = o.delivery_status === 'delivered' && !!o.delivered_at && inRange(toStoreDate(o.delivered_at), range);
    const cancelledInRange = o.delivery_status === 'cancelled' && !!o.cancelled_at && inRange(toStoreDate(o.cancelled_at), range);
    const open = o.delivery_status === 'pending' || o.delivery_status === 'shipping';
    return {
      code: o.order_code, date: formatDate(o.order_date), dd: formatDate(o.delivered_at), cust: o.customers?.name ?? '', phone: o.customers?.phone ?? '',
      method: DELIVERY_METHOD_LABEL[o.delivery_method], st: DELIVERY_STATUS_LABEL[o.delivery_status], pay: PAYMENT_STATUS_LABEL[o.payment_status],
      goods: (o.sales_order_items ?? []).reduce((a, i) => a + (i.quantity - (i.returned_quantity ?? 0)) * i.selling_price_vnd, 0), fee: o.customer_shipping_fee_vnd,
      total: p.orderTotal, held: p.held, owe: p.outstanding, refund: p.refundDue,
      rev: delivered ? f.goodsRevenue : 0, selfrev: delivered ? f.shippingFeeRevenue : 0, cogs: delivered ? f.cogs : 0, ship: f.shippingCost,
      profit: delivered || cancelledInRange ? f.profit : 0, prov: open ? f.profit : 0,
    };
  }), ['goods', 'fee', 'total', 'held', 'owe', 'refund', 'rev', 'selfrev', 'cogs', 'ship', 'profit', 'prov']);

  // ---- 3. Chi tiết hàng bán ----
  const lineRows: Array<Record<string, string | number | null>> = [];
  for (const o of allOrders) for (const i of o.sales_order_items ?? []) {
    lineRows.push({ code: o.order_code, date: formatDate(o.order_date), st: DELIVERY_STATUS_LABEL[o.delivery_status], sku: i.sku_snapshot, name: i.product_name_snapshot, qty: i.quantity, ret: i.returned_quantity ?? 0, price: i.selling_price_vnd, amount: (i.quantity - (i.returned_quantity ?? 0)) * i.selling_price_vnd, cost: i.unit_cost_vnd_snapshot, costTotal: i.unit_cost_vnd_snapshot == null ? null : i.unit_cost_vnd_snapshot * (i.quantity - (i.returned_quantity ?? 0)) });
  }
  addTable(wb.addWorksheet('Chi tiết hàng bán'), [
    { header: 'Mã đơn', key: 'code', width: 18 }, { header: 'Ngày tạo', key: 'date', width: 12 }, { header: 'Trạng thái', key: 'st', width: 18 },
    { header: 'SKU', key: 'sku', width: 16 }, { header: 'Sản phẩm', key: 'name', width: 34 }, { header: 'Số lượng', key: 'qty', width: 10, fmt: INT }, { header: 'Đã trả lại', key: 'ret', width: 10, fmt: INT },
    { header: 'Đơn giá', key: 'price', width: 14, fmt: VND }, { header: 'Thành tiền', key: 'amount', width: 15, fmt: VND },
    { header: 'Giá vốn/cái (chốt khi giao)', key: 'cost', width: 18, fmt: VND }, { header: 'Giá vốn dòng', key: 'costTotal', width: 15, fmt: VND },
  ], lineRows, ['qty', 'amount', 'costTotal']);

  // ---- 4. Đơn nhập ----
  addTable(wb.addWorksheet('Đơn nhập'), [
    { header: 'Mã đơn nhập', key: 'code', width: 18 }, { header: 'Ngày đặt', key: 'date', width: 12 }, { header: 'Nhà cung cấp', key: 'sup', width: 22 },
    { header: 'Trạng thái', key: 'st', width: 14 }, { header: 'Tỷ giá (VND/CNY)', key: 'rate', width: 14, fmt: INT }, { header: 'Tiền hàng (CNY)', key: 'cny', width: 15, fmt: CNY },
    { header: 'Tiền hàng (VND)', key: 'vnd', width: 16, fmt: VND }, { header: 'Ship nội địa (CNY)', key: 'domcny', width: 15, fmt: CNY }, { header: 'Ship nội địa (VND)', key: 'domvnd', width: 16, fmt: VND },
    { header: 'Phí ký gửi TQ→VN', key: 'cons', width: 16, fmt: VND }, { header: 'Ship kho về nhà', key: 'home', width: 16, fmt: VND },
    { header: 'Tổng chi phí đã biết', key: 'total', width: 18, fmt: VND }, { header: 'Phí chưa cập nhật', key: 'missing', width: 24 },
  ], data.imports.map((o) => {
    const t = calcImportTotals((o.import_order_items ?? []).map((i) => ({ quantity: i.quantity, unitPriceCny: i.unit_price_cny })), o.exchange_rate_vnd_per_cny, o.domestic_shipping_cny, o.consignment_shipping_vnd, o.warehouse_to_home_shipping_vnd);
    return { code: o.import_code, date: formatDate(o.ordered_at), sup: o.supplier_name ?? '', st: IMPORT_STATUS_LABEL[o.status], rate: o.exchange_rate_vnd_per_cny, cny: t.goodsCny, vnd: t.goodsVnd, domcny: o.domestic_shipping_cny, domvnd: t.domesticShippingVnd, cons: o.consignment_shipping_vnd, home: o.warehouse_to_home_shipping_vnd, total: t.totalKnownVnd, missing: t.unknownFees.map((u) => (u === 'consignment' ? 'Phí ký gửi' : 'Ship kho về nhà')).join(', ') };
  }), ['cny', 'vnd', 'domcny', 'domvnd', 'cons', 'home', 'total']);

  // ---- 5. Tồn kho (giá trị = công thức tồn × giá vốn) ----
  const stockWs = wb.addWorksheet('Tồn kho');
  addTable(stockWs, [
    { header: 'SKU', key: 'sku', width: 16 }, { header: 'Sản phẩm', key: 'name', width: 34 }, { header: 'Danh mục', key: 'cat', width: 16 },
    { header: 'Tồn kho', key: 'stock', width: 10, fmt: INT }, { header: 'Ngưỡng cảnh báo', key: 'low', width: 12, fmt: INT }, { header: 'Giá vốn BQGQ', key: 'cost', width: 15, fmt: VND },
    { header: 'Giá bán', key: 'price', width: 15, fmt: VND }, { header: 'Giá trị tồn kho', key: 'value', width: 16, fmt: VND }, { header: 'Trạng thái', key: 'st', width: 16 },
  ], data.products.map((p) => ({ sku: p.sku, name: p.name, cat: p.category ?? '', stock: p.stock_quantity, low: p.low_stock_threshold, cost: p.avg_cost_vnd, price: p.selling_price_vnd, value: p.stock_quantity * p.avg_cost_vnd, st: !p.is_active ? 'Ngừng bán' : p.stock_quantity === 0 ? 'Hết hàng' : p.stock_quantity <= p.low_stock_threshold ? 'Sắp hết' : 'Đang bán' })), ['stock', 'value']);
  data.products.forEach((p, i) => { stockWs.getCell(`H${i + 2}`).value = { formula: `D${i + 2}*F${i + 2}`, result: p.stock_quantity * p.avg_cost_vnd }; });

  // ---- 6. Công nợ ----
  addTable(wb.addWorksheet('Công nợ khách'), [
    { header: 'Mã đơn', key: 'code', width: 18 }, { header: 'Khách hàng', key: 'cust', width: 24 }, { header: 'SĐT', key: 'phone', width: 14 },
    { header: 'Ngày tạo', key: 'date', width: 12 }, { header: 'Tổng tiền đơn', key: 'total', width: 16, fmt: VND }, { header: 'Đã thu', key: 'held', width: 16, fmt: VND }, { header: 'Còn phải thu', key: 'owe', width: 16, fmt: VND },
  ], data.openOrders.map((o) => { const p = calcPaymentSummary(toOrderInput(o)); return { code: o.order_code, cust: o.customers?.name ?? '', phone: o.customers?.phone ?? '', date: formatDate(o.order_date), total: p.orderTotal, held: p.held, owe: p.outstanding }; }), ['total', 'held', 'owe']);

  // ---- 7. Chi phí khác ----
  addTable(wb.addWorksheet('Chi phí khác'), [
    { header: 'Ngày', key: 'date', width: 12 }, { header: 'Loại chi phí', key: 'cat', width: 24 }, { header: 'Số tiền', key: 'amt', width: 16, fmt: VND }, { header: 'Ghi chú', key: 'note', width: 40 },
  ], data.expenses.map((e) => ({ date: formatDate(e.expense_date), cat: e.category, amt: e.amount_vnd, note: e.note ?? '' })), ['amt']);

  // ---- 8. Khách hàng (khi sao lưu toàn bộ) ----
  if (input.customers) {
    addTable(wb.addWorksheet('Khách hàng'), [
      { header: 'Tên', key: 'name', width: 26 }, { header: 'SĐT', key: 'phone', width: 16 }, { header: 'Địa chỉ', key: 'addr', width: 40 }, { header: 'Ghi chú', key: 'note', width: 40 },
    ], input.customers.map((c) => ({ name: c.name, phone: c.phone ?? '', addr: c.address ?? '', note: c.notes ?? '' })));
  }
  return wb;
}

export async function downloadWorkbook(wb: Workbook, filename: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
