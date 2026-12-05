import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { buildWorkbook } from '@/features/reports/excel'
import { buildReport, type PeriodData } from '@/features/reports/buildReport'
import { currentMonthVn, monthRange, todayVn } from '@/lib/date'
import type { SalesOrder } from '@/types'

const now = new Date().toISOString()
const range = monthRange(currentMonthVn())
const order = (over: Partial<SalesOrder>): SalesOrder => ({
  id: 'o1', store_id: 's', order_code: 'DH-1', customer_id: 'c', order_date: todayVn(), delivery_method: 'ghn', carrier_name: null, tracking_number: null,
  customer_shipping_fee_vnd: 25000, actual_shipping_cost_vnd: 30000, deposit_amount_vnd: 50000, payment_status: 'partial', delivery_status: 'delivered',
  delivered_at: now, shipped_at: now, cancelled_at: null, cancel_reason: null, notes: null, version: 1, customers: { id: 'c', name: 'Khách A', phone: '0900', address: null },
  sales_order_items: [{ id: 'i', sales_order_id: 'o1', product_id: 'p', product_name_snapshot: 'Xe', sku_snapshot: 'X', quantity: 1, selling_price_vnd: 100000, unit_cost_vnd_snapshot: 40000, returned_quantity: 0 }],
  payments: [{ id: 'p', sales_order_id: 'o1', kind: 'payment', is_deposit: true, amount_vnd: 50000, payment_method: 'cash', payment_date: todayVn(), note: null, created_at: now }],
  ...over,
})
const data: PeriodData = {
  orders: [order({})], pendingOrders: [], openOrders: [order({})], payments: [], expenses: [{ id: 'e', store_id: 's', category: 'Đóng gói', amount_vnd: 7000, expense_date: todayVn(), related_import_order_id: null, related_sales_order_id: null, note: null }],
  imports: [{ id: 'i1', store_id: 's', import_code: 'NH-1', supplier_name: 'NCC', ordered_at: todayVn(), exchange_rate_vnd_per_cny: 3600, domestic_shipping_cny: 10, consignment_shipping_vnd: 20000, consignment_per_kg_vnd: null, warehouse_to_home_shipping_vnd: null, status: 'received', received_at: now, notes: null, version: 1,
    import_order_items: [{ id: 'ii', import_order_id: 'i1', product_id: 'p', product_name_snapshot: 'Xe', sku_snapshot: 'X', variant: null, quantity: 10, unit_price_cny: 20, unit_cost_vnd: 75600, weight_kg: 0 }] }],
  products: [{ id: 'p', store_id: 's', sku: 'X', name: 'Xe', category: null, image_url: null, reference_price_cny: null, reference_rate_vnd_per_cny: null, avg_cost_vnd: 75600, selling_price_vnd: 100000, stock_quantity: 9, low_stock_threshold: 3, is_active: true, version: 1 }],
}

describe('xuất Excel', () => {
  it('19. tạo workbook đủ sheet, số đúng, công thức thật, đọc lại được', async () => {
    const report = buildReport(data, range)
    const wb = await buildWorkbook({ data, report, range, storeName: 'Naw Store', customers: [{ id: 'c', store_id: 's', name: 'Khách A', phone: '0900', address: null, notes: null, version: 1 }] })
    const buf = await wb.xlsx.writeBuffer()
    const back = new ExcelJS.Workbook()
    await back.xlsx.load(buf)
    expect(back.worksheets.map((w) => w.name)).toEqual(['Tổng quan', 'Đơn bán', 'Chi tiết hàng bán', 'Đơn nhập', 'Tồn kho', 'Công nợ khách', 'Chi phí khác', 'Khách hàng'])
    const ov = back.getWorksheet('Tổng quan') as ExcelJS.Worksheet
    const find = (label: string) => { let v: unknown; ov.eachRow((row) => { if (String(row.getCell(1).value).startsWith(label)) v = row.getCell(2).value; }); return v as { formula?: string; result?: number } | number }
    expect(find('Doanh thu bán hàng')).toBe(100000)
    const gross = find('Lãi gộp') as { formula: string; result: number }
    expect(gross.formula).toMatch(/^B\d+-B\d+$/)
    expect(gross.result).toBe(60000)
    const net = find('Lợi nhuận cuối cùng') as { formula: string; result: number }
    expect(net.result).toBe(report.summary.netProfit)
    expect(net.result).toBe(60000 + 25000 - 30000 - 20000 - 7000) // lãi gộp + ship khách trả - ship thực tế - phí ký gửi - chi phí khác
  })
  it('sheet "Đơn bán": đơn giao ngoài kỳ không cộng doanh thu/lợi nhuận (khớp Tổng quan)', async () => {
    const outside = order({ id: 'o2', order_code: 'DH-2', delivered_at: '2020-01-05T03:00:00.000Z' })
    const d2: PeriodData = { ...data, orders: [order({}), outside] }
    const report = buildReport(d2, range)
    const wb = await buildWorkbook({ data: d2, report, range, storeName: 'Naw Store', customers: [] })
    const sheet = wb.getWorksheet('Đơn bán') as ExcelJS.Worksheet
    const header: Record<string, number> = {}
    sheet.getRow(1).eachCell((c, n) => { header[String(c.value)] = n })
    const rows: Record<string, ExcelJS.Row> = {}
    sheet.eachRow((row) => { rows[String(row.getCell(1).value)] = row })
    expect(rows['DH-1'].getCell(header['DT bán hàng']).value).toBe(100000)
    expect(rows['DH-2'].getCell(header['DT bán hàng']).value).toBe(0)
    expect(rows['DH-2'].getCell(header['Lợi nhuận đã ghi nhận']).value).toBe(0)
  })
})