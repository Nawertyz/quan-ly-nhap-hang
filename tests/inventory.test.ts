import { describe, expect, it } from 'vitest'
import { cancelOrder, createOrder, deliverOrder, findShortages, isLowStock, receiveImport } from '@/lib/inventory'

const lines = [{ productId: 'p1', quantity: 2 }]

describe('tồn kho', () => {
  it('5. tăng tồn sau khi nhập kho, và không nhập kho hai lần', () => {
    const r = receiveImport({ p1: 3 }, [{ productId: 'p1', quantity: 10 }], false)
    expect(r).toEqual({ ok: true, stock: { p1: 13 } })
    expect(receiveImport({ p1: 13 }, [{ productId: 'p1', quantity: 10 }], true).ok).toBe(false)
  })

  it('6. tạo đơn trừ tồn ngay dù chưa giao', () => {
    expect(findShortages(lines, { p1: 5 })).toEqual([])
    expect(createOrder({ p1: 5 }, lines)).toEqual({ ok: true, stock: { p1: 3 } })
  })

  it('7. giao thành công KHÔNG trừ thêm (đã trừ lúc tạo đơn), và không giao hai lần', () => {
    expect(deliverOrder('pending', { p1: 3 })).toEqual({ ok: true, stock: { p1: 3 } })
    expect(deliverOrder('shipping', { p1: 3 })).toEqual({ ok: true, stock: { p1: 3 } })
    expect(deliverOrder('delivered', { p1: 3 }).ok).toBe(false)
  })

  it('ngăn bán vượt tồn kho khi tạo đơn trừ khi cho phép', () => {
    expect(createOrder({ p1: 1 }, lines).ok).toBe(false)
    expect(createOrder({ p1: 1 }, lines, true)).toEqual({ ok: true, stock: { p1: 0 } })
  })

  it('8. hủy / giao không thành công cộng lại kho ở mọi trạng thái, không hủy hai lần', () => {
    expect(cancelOrder('pending', { p1: 3 }, lines)).toEqual({ ok: true, stock: { p1: 5 } })
    expect(cancelOrder('shipping', { p1: 3 }, lines)).toEqual({ ok: true, stock: { p1: 5 } })
    expect(cancelOrder('delivered', { p1: 3 }, lines)).toEqual({ ok: true, stock: { p1: 5 } })
    expect(cancelOrder('cancelled', { p1: 5 }, lines).ok).toBe(false)
  })

  it('15. hai thiết bị cùng giao một đơn: lần thứ hai bị từ chối, tồn không đổi', () => {
    const stock = { p1: 3 }
    let status: 'pending' | 'delivered' = 'pending'
    let accepted = 0
    for (let device = 0; device < 2; device++) {
      const r = deliverOrder(status, stock)
      if (r.ok) { status = 'delivered'; accepted++ }
    }
    expect(accepted).toBe(1)
    expect(stock.p1).toBe(3)
  })

  it('cảnh báo sắp hết', () => {
    expect(isLowStock(2, 3)).toBe(true)
    expect(isLowStock(4, 3)).toBe(false)
  })
})
