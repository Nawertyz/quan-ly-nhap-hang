import { describe, expect, it } from 'vitest'
import { parseProductRows } from '@/features/products/productImport'
import { findAttention } from '@/features/dashboard/attention'
import { calcConsignmentFee, calcOrderFinancials } from '@/lib/accounting'
import { toOrderInput, orderTotalOf } from '@/features/orders/orderMapping'
import type { SalesOrder } from '@/types'

const H = ['SKU', 'Tên sản phẩm', 'Nhóm', 'Giá bán (VND)', 'Ngưỡng cảnh báo tồn']

describe('nhập sản phẩm từ Excel', () => {
  it('đọc dòng hợp lệ, bỏ qua dòng lỗi và SKU trùng', () => {
    const r = parseProductRows([
      H,
      ['A1', 'Xe', 'Đồ chơi', 120000, 3],
      ['A2', 'Gấu', '', '85.000', ''],
      ['', 'Thiếu SKU', '', 1000, ''],
      ['A1', 'Trùng trong file', '', 1000, ''],
      ['OLD', 'Đã có', '', 1000, ''],
      ['B1', 'Giá sai', '', 'abc', ''],
      [null, null, null, null, null],
    ], new Set(['old']))
    expect(r.products.map((p) => p.sku)).toEqual(['A1', 'A2'])
    expect(r.products[1]).toMatchObject({ selling_price_vnd: 85000, low_stock_threshold: 5, category: null })
    expect(r.errors).toHaveLength(4)
  })
  it('báo lỗi khi thiếu cột bắt buộc hoặc file rỗng', () => {
    expect(parseProductRows([['Foo', 'Bar'], [1, 2]]).errors[0]).toMatch(/Thiếu cột/)
    expect(parseProductRows([H]).errors[0]).toMatch(/không có dòng/)
  })
})

const order = (over: Partial<SalesOrder>, qty = 3, returned = 0, pays: Array<[string, number]> = []): SalesOrder => ({
  id: over.id ?? 'o', store_id: 's', order_code: 'DH-1', customer_id: null, order_date: '2026-10-01', delivery_method: 'pickup', carrier_name: null, tracking_number: null,
  customer_shipping_fee_vnd: 0, actual_shipping_cost_vnd: null, delivery_status: 'delivered', payment_status: 'unpaid', delivered_at: '2026-10-02T00:00:00Z', cancelled_at: null, cancel_reason: null, notes: null, version: 1,
  sales_order_items: [{ id: 'i', sales_order_id: 'o', product_id: 'p', product_name_snapshot: 'Xe', sku_snapshot: 'X', quantity: qty, returned_quantity: returned, selling_price_vnd: 100000, unit_cost_vnd_snapshot: 40000 }],
  payments: pays.map(([kind, amount], k) => ({ id: `p${k}`, sales_order_id: 'o', kind, is_deposit: false, amount_vnd: amount })),
  ...over,
} as unknown as SalesOrder)

describe('trả hàng một phần', () => {
  it('doanh thu, giá vốn và lợi nhuận tính theo số lượng còn lại', () => {
    const o = order({}, 3, 1)
    expect(orderTotalOf(o)).toBe(200000)
    const f = calcOrderFinancials(toOrderInput(o))
    expect(f.goodsRevenue).toBe(200000)
    expect(f.cogs).toBe(80000)
    expect(f.profit).toBe(120000)
  })
})

describe('đơn cần chú ý', () => {
  it('phân loại nợ, cần hoàn và đơn treo', () => {
    const debt = order({ id: 'd' }, 2, 0, [['payment', 50000]])
    const over = order({ id: 'r' }, 3, 1, [['payment', 300000]])
    const stale = order({ id: 's', delivery_status: 'pending', delivered_at: null })
    const fine = order({ id: 'f' }, 1, 0, [['payment', 100000]])
    const r = findAttention([debt, over, stale, fine], '2026-10-27')
    expect(r.debt.map((x) => [x.order.id, x.amount])).toEqual([['d', 150000]])
    expect(r.refund.map((x) => [x.order.id, x.amount])).toEqual([['r', 100000]])
    expect(r.stale.map((x) => x.order.id)).toEqual(['s'])
  })
})

describe('phí cân ký gửi', () => {
  it('số kg × giá/kg, làm tròn đồng; thiếu dữ liệu thì chưa biết', () => {
    expect(calcConsignmentFee(2.5, 30000)).toBe(75000)
    expect(calcConsignmentFee(1.234, 25000)).toBe(30850)
    expect(calcConsignmentFee(null, 30000)).toBeNull()
    expect(calcConsignmentFee(2, 0)).toBeNull()
  })
})
