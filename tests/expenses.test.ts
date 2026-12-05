import { describe, expect, it } from 'vitest'
import { groupExpenses } from '@/features/reports/buildReport'
import { isShipped } from '@/features/orders/orderMapping'

describe('thống kê chi phí theo loại', () => {
  it('gom cùng loại (không phân biệt hoa thường, khoảng trắng thừa) và xếp lớn nhất trước', () => {
    const g = groupExpenses([
      { category: 'Băng dính', amount_vnd: 20000 },
      { category: 'Quảng cáo Facebook', amount_vnd: 150000 },
      { category: ' băng  dính ', amount_vnd: 30000 },
    ])
    expect(g).toEqual([
      { category: 'Quảng cáo Facebook', total: 150000, count: 1 },
      { category: 'Băng dính', total: 50000, count: 2 },
    ])
  })
  it('không có chi phí => danh sách rỗng', () => {
    expect(groupExpenses([])).toEqual([])
  })
})

describe('đã gửi hàng', () => {
  it('đang giao / đã giao luôn là đã gửi; đơn mới chưa gửi; đơn hủy theo shipped_at', () => {
    expect(isShipped({ shipped_at: null, delivery_status: 'pending' })).toBe(false)
    expect(isShipped({ shipped_at: null, delivery_status: 'shipping' })).toBe(true)
    expect(isShipped({ shipped_at: null, delivery_status: 'delivered' })).toBe(true)
    expect(isShipped({ shipped_at: null, delivery_status: 'cancelled' })).toBe(false)
    expect(isShipped({ shipped_at: '2026-10-01T00:00:00Z', delivery_status: 'cancelled' })).toBe(true)
  })
})
