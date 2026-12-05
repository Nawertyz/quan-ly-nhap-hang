import { describe, expect, it } from 'vitest'
import {
  calcGoodsTotal, calcOrderFinancials, calcOrderTotal, calcPaymentSummary, summarizeReport,
  type OrderInput,
} from '@/lib/accounting'

const base = (over: Partial<OrderInput> = {}): OrderInput => ({
  deliveryMethod: 'ghn',
  deliveryStatus: 'delivered',
  customerShippingFeeVnd: 25000,
  actualShippingCostVnd: 30000,
  items: [{ quantity: 1, sellingPriceVnd: 100000, unitCostVnd: 40000 }],
  payments: [{ kind: 'payment', amountVnd: 50000 }],
  ...over,
})

describe('tổng tiền đơn', () => {
  it('tiền hàng = Σ số lượng × đơn giá; tổng đơn = tiền hàng + phí ship khách trả', () => {
    const items = [{ quantity: 2, sellingPriceVnd: 50000 }, { quantity: 1, sellingPriceVnd: 30000 }]
    expect(calcGoodsTotal(items)).toBe(130000)
    expect(calcOrderTotal(items, 25000)).toBe(155000)
  })
})

describe('Trường hợp A - thuê đơn vị vận chuyển (ví dụ trong đặc tả)', () => {
  const o = base()
  const f = calcOrderFinancials(o)
  it('doanh thu bán hàng 100.000đ; ship khách trả 25.000đ được ghi nhận riêng', () => {
    expect(f.goodsRevenue).toBe(100000)
    expect(f.shippingFeeRevenue).toBe(25000)
    expect(f.totalRevenue).toBe(125000)
  })
  it('cọc 50.000 là tiền đã thu, còn phải thu 75.000 và không cộng cọc vào doanh thu', () => {
    const p = calcPaymentSummary(o)
    expect(p.collected).toBe(50000)
    expect(p.outstanding).toBe(75000)
    expect(p.orderTotal).toBe(125000)
  })
  it('ship thực tế 30.000 trừ đúng một lần, ship khách trả 25.000 được cộng: lợi nhuận = 60.000 + 25.000 − 30.000', () => {
    expect(f.shippingCost).toBe(30000)
    expect(f.profit).toBe(100000 - 40000 + 25000 - 30000)
  })
})

describe('Trường hợp B - chủ cửa hàng tự đi ship', () => {
  const o = base({ deliveryMethod: 'self', actualShippingCostVnd: null })
  const f = calcOrderFinancials(o)
  it('tổng doanh thu 125.000 = 100.000 bán hàng + 25.000 giao hàng tự thực hiện', () => {
    expect(f.goodsRevenue).toBe(100000)
    expect(f.shippingFeeRevenue).toBe(25000)
    expect(f.totalRevenue).toBe(125000)
  })
  it('phát sinh chi phí giao hàng thực tế thì ghi nhận riêng để tính lợi nhuận', () => {
    const withCost = calcOrderFinancials({ ...o, actualShippingCostVnd: 10000 })
    expect(withCost.profit).toBe(60000 + 25000 - 10000)
  })
})

describe('Trường hợp C - khách tự đến lấy', () => {
  it('doanh thu = tiền hàng, không có phí ship', () => {
    const f = calcOrderFinancials(base({ deliveryMethod: 'pickup', customerShippingFeeVnd: 0, actualShippingCostVnd: null }))
    expect(f.totalRevenue).toBe(100000)
    expect(f.shippingFeeRevenue).toBe(0)
  })
  it('vẫn ghi nhận khoản thu hợp lệ nếu người dùng nhập phí', () => {
    const f = calcOrderFinancials(base({ deliveryMethod: 'pickup', customerShippingFeeVnd: 5000, actualShippingCostVnd: null }))
    expect(f.shippingFeeRevenue).toBe(5000)
  })
})

describe('thanh toán', () => {
  it('khách cọc một phần => còn phải thu', () => {
    expect(calcPaymentSummary(base()).outstanding).toBe(75000)
  })
  it('khách thanh toán nhiều lần => cộng dồn, còn phải thu về 0', () => {
    const p = calcPaymentSummary(base({
      payments: [{ kind: 'payment', amountVnd: 50000 }, { kind: 'payment', amountVnd: 30000 }, { kind: 'payment', amountVnd: 45000 }],
    }))
    expect(p.collected).toBe(125000)
    expect(p.outstanding).toBe(0)
    expect(p.overpaid).toBe(0)
  })
  it('khách thanh toán thừa => hiển thị số dư cần xử lý, không âm thầm bỏ qua', () => {
    const p = calcPaymentSummary(base({ payments: [{ kind: 'payment', amountVnd: 130000 }] }))
    expect(p.outstanding).toBe(0)
    expect(p.overpaid).toBe(5000)
  })
  it('hoàn một phần đơn đang hoạt động được trừ vào số dư', () => {
    const p = calcPaymentSummary(base({ payments: [{ kind: 'payment', amountVnd: 130000 }, { kind: 'refund', amountVnd: 5000 }] }))
    expect(p.overpaid).toBe(0)
    expect(p.outstanding).toBe(0)
  })
})

describe('đơn hủy', () => {
  const cancelled = base({ deliveryStatus: 'cancelled', actualShippingCostVnd: null })
  it('không tính doanh thu và không còn phải thu', () => {
    const f = calcOrderFinancials(cancelled)
    expect(f.totalRevenue).toBe(0)
    expect(f.goodsRevenue).toBe(0)
    expect(calcPaymentSummary(cancelled).outstanding).toBe(0)
  })
  it('đã cọc 50.000 => cần hoàn 50.000, không tự coi là doanh thu', () => {
    const p = calcPaymentSummary(cancelled)
    expect(p.refundDue).toBe(50000)
    expect(calcOrderFinancials(cancelled).profit).toBe(0)
  })
  it('hoàn đủ => hết khoản cần hoàn', () => {
    const p = calcPaymentSummary({ ...cancelled, payments: [...cancelled.payments, { kind: 'refund', amountVnd: 50000 }] })
    expect(p.refundDue).toBe(0)
  })
  it('chỉ khi chủ cửa hàng xác nhận giữ cọc thì mới là thu nhập khác', () => {
    const kept = { ...cancelled, payments: [...cancelled.payments, { kind: 'forfeit' as const, amountVnd: 20000 }] }
    expect(calcPaymentSummary(kept).refundDue).toBe(30000)
    expect(calcOrderFinancials(kept).forfeitedIncome).toBe(20000)
    expect(calcOrderFinancials(kept).totalRevenue).toBe(0)
  })
  it('đã gửi hàng thì chi phí ship thực tế vẫn bị trừ dù đơn hủy', () => {
    expect(calcOrderFinancials({ ...cancelled, shipped: true, actualShippingCostVnd: 15000 }).profit).toBe(-15000)
  })
  it('chưa gửi hàng thì KHÔNG trừ ship dù đã nhập phí ship dự kiến', () => {
    const f = calcOrderFinancials({ ...cancelled, shipped: false, actualShippingCostVnd: 15000 })
    expect(f.shippingCost).toBe(0)
    expect(f.profit).toBe(0)
  })
  it('hủy chưa gửi, khách mất cọc 90.000 => lợi nhuận 90.000', () => {
    const o = base({ deliveryStatus: 'cancelled', shipped: false, actualShippingCostVnd: null, payments: [{ kind: 'payment', amountVnd: 90000 }, { kind: 'forfeit', amountVnd: 90000 }] })
    expect(calcOrderFinancials(o).profit).toBe(90000)
    expect(calcPaymentSummary(o).refundDue).toBe(0)
  })
  it('hủy đã gửi (ship thực tế 20.000), khách mất cọc 90.000 => lợi nhuận 70.000', () => {
    const o = base({ deliveryStatus: 'cancelled', shipped: true, actualShippingCostVnd: 20000, payments: [{ kind: 'payment', amountVnd: 90000 }, { kind: 'forfeit', amountVnd: 90000 }] })
    const f = calcOrderFinancials(o)
    expect(f.forfeitedIncome).toBe(90000)
    expect(f.shippingCost).toBe(20000)
    expect(f.profit).toBe(70000)
    expect(f.goodsRevenue).toBe(0)
  })
  it('đã hoàn cọc => cọc không vào lợi nhuận (đã gửi vẫn trừ ship)', () => {
    const o = base({ deliveryStatus: 'cancelled', shipped: true, actualShippingCostVnd: 20000, payments: [{ kind: 'payment', amountVnd: 90000 }, { kind: 'refund', amountVnd: 90000 }] })
    expect(calcOrderFinancials(o).forfeitedIncome).toBe(0)
    expect(calcOrderFinancials(o).profit).toBe(-20000)
  })
})

describe('đơn chưa giao', () => {
  it('chỉ là lợi nhuận tạm tính, chưa được ghi nhận', () => {
    const f = calcOrderFinancials(base({ deliveryStatus: 'pending' }))
    expect(f.recognized).toBe(false)
    expect(f.profit).toBe(55000)
  })
  it('cọc không tính hai lần: đơn thành công đã cọc 50.000 vẫn chỉ có doanh thu = tiền hàng + ship', () => {
    const f = calcOrderFinancials(base({ payments: [{ kind: 'payment', amountVnd: 50000 }, { kind: 'payment', amountVnd: 75000 }] }))
    expect(f.totalRevenue).toBe(125000)
    expect(f.forfeitedIncome).toBe(0)
  })
  it('giá vốn chưa biết được đánh dấu', () => {
    const f = calcOrderFinancials(base({ items: [{ quantity: 1, sellingPriceVnd: 100000, unitCostVnd: null }] }))
    expect(f.costKnown).toBe(false)
  })
})

describe('báo cáo tổng hợp', () => {
  const orders: OrderInput[] = [
    base(), // A: giao, thuê ship
    base({ deliveryMethod: 'self', actualShippingCostVnd: 10000 }), // B: giao, tự ship
    base({ deliveryStatus: 'pending' }),
    base({ deliveryStatus: 'cancelled', shipped: true, actualShippingCostVnd: 5000 }),
  ]
  const r = summarizeReport(orders, { importCostVnd: 20000, otherExpensesVnd: 7000 })
  it('đếm đơn theo trạng thái', () => {
    expect([r.deliveredCount, r.pendingCount, r.cancelledCount]).toEqual([2, 1, 1])
  })
  it('doanh thu tách bạch', () => {
    expect(r.goodsRevenue).toBe(200000)
    expect(r.shippingFeeRevenue).toBe(50000)
    expect(r.totalRevenue).toBe(250000)
  })
  it('lãi gộp và lợi nhuận sau chi phí không trừ trùng', () => {
    expect(r.cogs).toBe(80000)
    expect(r.grossProfit).toBe(120000)
    expect(r.shippingCost).toBe(30000 + 10000 + 5000)
    expect(r.shippingDiff).toBe(50000 - 45000)
    expect(r.netProfit).toBe(120000 + 50000 - 45000 - 20000 - 7000)
  })
  it('đơn hủy mất cọc cộng riêng, không lẫn doanh thu bán hàng', () => {
    const t = summarizeReport([
      base({ deliveryStatus: 'cancelled', shipped: true, actualShippingCostVnd: 20000, payments: [{ kind: 'payment', amountVnd: 90000 }, { kind: 'forfeit', amountVnd: 90000 }] }),
    ], { importCostVnd: 0, otherExpensesVnd: 0 })
    expect(t.goodsRevenue).toBe(0)
    expect(t.forfeitedIncome).toBe(90000)
    expect(t.netProfit).toBe(70000)
  })
  it('lợi nhuận tạm tính chỉ gồm đơn chưa giao', () => {
    expect(r.provisionalProfit).toBe(55000)
  })
})

describe('báo cáo: phí cân hiển thị đủ nhưng không trừ lại phần đã nằm trong giá vốn', () => {
  it('importCost là tổng thực tế; lợi nhuận chỉ trừ phần chưa nằm trong giá vốn', () => {
    const t = summarizeReport([], { importCostVnd: 1_030_350, consignmentVnd: 930_350, warehouseToHomeVnd: 100_000, otherExpensesVnd: 0, weightFeeInCogsVnd: 400_000 })
    expect(t.consignmentCost).toBe(930_350)
    expect(t.importCost).toBe(1_030_350)
    expect(t.weightFeeInCogs).toBe(400_000)
    expect(t.netProfit).toBe(-(1_030_350 - 400_000))
  })

  it('không có phí cân trong giá vốn thì trừ đủ như cũ', () => {
    const t = summarizeReport([], { importCostVnd: 50_000, otherExpensesVnd: 0 })
    expect(t.weightFeeInCogs).toBe(0)
    expect(t.netProfit).toBe(-50_000)
  })
})
