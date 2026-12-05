import { describe, expect, it } from 'vitest'
import { calcImportTotals, calcLandedUnitCosts, calcInventoryValue, calcTotalWeightKg, calcWeightFeeInCost, weightedAverageCost } from '@/lib/accounting'
import { buildImportProductRows, findImportsByCode } from '@/lib/importView'
import type { ImportOrder } from '@/types'

describe('đơn nhập hàng Trung Quốc', () => {
  const items = [{ quantity: 6, unitPriceCny: 45 }, { quantity: 4, unitPriceCny: 55 }]

  it('1. tính thành tiền CNY/VND theo tỷ giá riêng của đơn', () => {
    const t = calcImportTotals(items, 3650, 20, 150000, null)
    expect(t.lines[0]).toEqual({ cny: 270, vnd: 985500 })
    expect(t.lines[1]).toEqual({ cny: 220, vnd: 803000 })
    expect(t.goodsCny).toBe(490)
    expect(t.goodsVnd).toBe(1788500)
    expect(t.domesticShippingVnd).toBe(73000)
    expect(t.goodsAndDomesticVnd).toBe(1861500)
  })

  it('2. đổi tỷ giá của đơn mới không ảnh hưởng đơn cũ (mỗi đơn mang tỷ giá riêng)', () => {
    const oldOrder = calcImportTotals(items, 3650, 20, null, null)
    const newOrder = calcImportTotals(items, 3800, 20, null, null)
    expect(newOrder.goodsVnd).not.toBe(oldOrder.goodsVnd)
    expect(calcImportTotals(items, 3650, 20, null, null).goodsVnd).toBe(oldOrder.goodsVnd)
  })

  it('3. phí ký gửi còn trống: không coi là miễn phí, tổng chi phí chưa đầy đủ', () => {
    const t = calcImportTotals(items, 3650, 20, null, null)
    expect(t.isComplete).toBe(false)
    expect(t.unknownFees).toEqual(['consignment', 'warehouseToHome'])
    expect(t.knownExtraVnd).toBe(0)
    expect(t.totalKnownVnd).toBe(t.goodsAndDomesticVnd)
  })

  it('phân biệt 0đ (miễn phí thật) với chưa biết', () => {
    const t = calcImportTotals(items, 3650, 20, 0, null)
    expect(t.unknownFees).toEqual(['warehouseToHome'])
  })

  it('4. cập nhật phí ký gửi sau khi nhận hàng => tính lại tổng', () => {
    const before = calcImportTotals(items, 3650, 20, null, 30000)
    const after = calcImportTotals(items, 3650, 20, 120000, 30000)
    expect(after.totalKnownVnd - before.totalKnownVnd).toBe(120000)
    expect(after.isComplete).toBe(true)
  })

  it('giá vốn đơn vị: ship nội địa chia đều theo số lượng (khớp SQL)', () => {
    // 10 cái × 20 CNY × 3600 = 720.000 + ship 10 CNY × 3600 = 36.000 => 75.600/cái
    expect(calcLandedUnitCosts([{ quantity: 10, unitPriceCny: 20 }], 3600, 10)).toEqual([75600])
  })

  it('ví dụ 3 sản phẩm giá 30/35/45 tệ, ship 30 tệ => giá vốn 40/45/55 tệ', () => {
    const lines = [{ quantity: 1, unitPriceCny: 30 }, { quantity: 1, unitPriceCny: 35 }, { quantity: 1, unitPriceCny: 45 }]
    expect(calcLandedUnitCosts(lines, 1, 30)).toEqual([40, 45, 55])
  })

  it('ship chia đều theo SỐ LƯỢNG, không theo giá trị dòng', () => {
    // 4 cái: 1 cái 10 tệ + 3 cái 100 tệ, ship 40 tệ => mỗi cái +10 tệ
    expect(calcLandedUnitCosts([{ quantity: 1, unitPriceCny: 10 }, { quantity: 3, unitPriceCny: 100 }], 1, 40)).toEqual([20, 110])
  })

  it('giá vốn bình quân gia quyền không ghi đè giá vốn cũ', () => {
    expect(weightedAverageCost(10, 75600, 10, 74000)).toBe(74800)
    expect(weightedAverageCost(0, 0, 5, 100)).toBe(100)
  })

  it('giá trị tồn kho = Σ tồn × giá vốn', () => {
    expect(calcInventoryValue([{ stockQuantity: 2, avgCostVnd: 100 }, { stockQuantity: 3, avgCostVnd: 50 }])).toBe(350)
  })
})

describe('giá vốn ban đầu có phí cân + xem sản phẩm theo đơn nhập', () => {
  // Đơn A: ford gt 30 tệ, f1 mer 40 tệ, ship nội địa 10 tệ, ford nặng 1,32 kg, giá cân 50.000đ/kg, tỷ giá 3.600
  const A = [{ quantity: 1, unitPriceCny: 30, weightKg: 1.32 }, { quantity: 1, unitPriceCny: 40 }]

  it('giá vốn = giá tệ × tỷ giá + (ship ÷ tổng SL) × tỷ giá + cân × giá/kg', () => {
    const [ford, f1] = calcLandedUnitCosts(A, 3600, 10, 50000)
    expect(ford).toBe(30 * 3600 + (10 / 2) * 3600 + Math.round(1.32 * 50000)) // 108.000 + 18.000 + 66.000
    expect(f1).toBe(40 * 3600 + (10 / 2) * 3600) // f1 không có cân nặng => không có phí cân
  })

  it('không nhập cân / giá kg thì giống công thức cũ', () => {
    expect(calcLandedUnitCosts([{ quantity: 1, unitPriceCny: 30 }, { quantity: 1, unitPriceCny: 40 }], 1, 10, null)).toEqual([35, 45])
    expect(calcLandedUnitCosts([{ quantity: 1, unitPriceCny: 30 }, { quantity: 1, unitPriceCny: 40 }], 1, 10)).toEqual([35, 45])
  })

  it('cân nặng là cân MỖI CÁI: SL 3 × 0,5 kg × 40.000đ = 60.000đ cả dòng, 20.000đ/cái', () => {
    expect(calcLandedUnitCosts([{ quantity: 3, unitPriceCny: 10, weightKg: 0.5 }], 1, 0, 40000)).toEqual([10 + 20000])
    expect(calcWeightFeeInCost([{ quantity: 3, unitPriceCny: 10, weightKg: 0.5 }], 40000)).toBe(60000)
    expect(calcTotalWeightKg([{ quantity: 3, unitPriceCny: 10, weightKg: 0.5 }, { quantity: 2, unitPriceCny: 1, weightKg: 1.32 }])).toBe(4.14)
  })

  const mkOrder = (code: string, price: number, cost: number | null): ImportOrder => ({
    id: code, store_id: 's', import_code: code, supplier_name: null, ordered_at: '2026-10-01', exchange_rate_vnd_per_cny: 1, domestic_shipping_cny: 20,
    consignment_shipping_vnd: null, consignment_per_kg_vnd: null, warehouse_to_home_shipping_vnd: null, status: cost == null ? 'ordered' : 'received',
    received_at: null, notes: null, version: 1,
    import_order_items: [
      { id: `${code}-1`, import_order_id: code, product_id: 'ford', product_name_snapshot: 'Ford GT', sku_snapshot: 'F', variant: null, quantity: 1, unit_price_cny: price, unit_cost_vnd: cost, weight_kg: 0 },
      { id: `${code}-2`, import_order_id: code, product_id: 'f1', product_name_snapshot: 'F1 Mer', sku_snapshot: 'M', variant: null, quantity: 1, unit_price_cny: 40, unit_cost_vnd: cost == null ? null : 50, weight_kg: 0 },
    ],
  })

  it('xem theo đơn: mỗi đơn giữ giá vốn ban đầu riêng (đơn A ford 40, đơn B ford 45 — không bình quân)', () => {
    const a = buildImportProductRows(mkOrder('A', 30, 40))
    const b = buildImportProductRows(mkOrder('B', 35, 45))
    expect(a.rows.map((r) => [r.name, r.quantity, r.unitCostVnd])).toEqual([['Ford GT', 1, 40], ['F1 Mer', 1, 50]])
    expect(b.rows.map((r) => [r.name, r.quantity, r.unitCostVnd])).toEqual([['Ford GT', 1, 45], ['F1 Mer', 1, 50]])
    expect(a.totalQuantity + b.totalQuantity).toBe(4)
  })

  it('đơn chưa nhập kho: giá vốn tạm tính theo cùng công thức và được đánh dấu', () => {
    const g = buildImportProductRows(mkOrder('C', 30, null))
    expect(g.rows.map((r) => [r.unitCostVnd, r.estimated])).toEqual([[40, true], [50, true]])
  })

  it('tìm theo mã vận đơn: khớp chính xác ưu tiên; mã rỗng không trả gì', () => {
    const orders = [mkOrder('VD1', 1, 1), mkOrder('VD10', 1, 1), mkOrder('XYZ', 1, 1)]
    expect(findImportsByCode(orders, 'vd1').map((o) => o.import_code)).toEqual(['VD1'])
    expect(findImportsByCode(orders, 'vd').map((o) => o.import_code)).toEqual(['VD1', 'VD10'])
    expect(findImportsByCode(orders, '  ')).toEqual([])
  })
})
