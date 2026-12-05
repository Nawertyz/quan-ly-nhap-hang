/**
 * MODULE KẾ TOÁN - nguồn duy nhất cho công thức tiền, doanh thu, lợi nhuận, giá vốn.
 * Hàm thuần (pure), không phụ thuộc React/Supabase để dễ kiểm thử. Mọi component PHẢI gọi lại ở đây.
 *
 * Quy tắc nghiệp vụ (xem README mục "Quy tắc doanh thu"):
 *  - Doanh thu chỉ ghi nhận khi đơn "Đã giao thành công" (đơn chưa giao => chỉ là lợi nhuận tạm tính).
 *  - Doanh thu bán hàng = tiền hàng (Σ số lượng × đơn giá).
 *  - Phí ship khách trả (mọi hình thức giao) là khoản thu của đơn thành công; phí ship thực tế là chi phí.
 *    Lợi nhuận ship = ship khách trả - ship thực tế (có thể âm).
 *  - Tiền cọc chỉ là một khoản thanh toán, không cộng thêm vào doanh thu (đơn thành công đã tính trong tổng tiền đơn).
 *  - Đơn hủy: không có doanh thu; tiền đã thu phải hoàn, hoặc ghi nhận "giữ lại" (khách mất cọc) khi chủ cửa hàng xác nhận.
 *    Lợi nhuận đơn hủy = cọc giữ lại - ship thực tế; đơn hủy CHƯA GỬI hàng thì ship thực tế = 0.
 *  - Phí nhập hàng: ship nội địa TQ đã nằm trong giá vốn (không trừ lại); phí cân/ký gửi và ship kho về nhà là chi phí nhập hàng riêng.
 *  - Mỗi khoản chi chỉ trừ một lần.
 */
import type { DeliveryMethod, DeliveryStatus, PaymentKind } from '@/types'

// ---------------------------------------------------------------------------
// Đơn bán
// ---------------------------------------------------------------------------
export interface OrderLine {
  quantity: number
  sellingPriceVnd: number
  /** Giá vốn đơn vị: snapshot khi đã giao; hoặc giá vốn hiện tại để ước tính nếu chưa giao. null = chưa biết */
  unitCostVnd: number | null
}

export interface PaymentLine {
  kind: PaymentKind
  amountVnd: number
  /** Khoản thu là tiền cọc (ghi nhận lúc tạo đơn) */
  isDeposit?: boolean
}

export interface OrderInput {
  deliveryMethod: DeliveryMethod
  deliveryStatus: DeliveryStatus
  customerShippingFeeVnd: number
  actualShippingCostVnd: number | null
  /** Đã gửi hàng chưa. Chỉ ảnh hưởng đơn HỦY: chưa gửi => ship thực tế = 0. Bỏ trống = coi là chưa gửi. */
  shipped?: boolean
  items: OrderLine[]
  payments: PaymentLine[]
}

const CARRIER_METHODS: DeliveryMethod[] = ['ghn', 'ghtk', 'shopee_express', 'other']

/** Đơn vị vận chuyển bên ngoài (phí khách trả chỉ là tiền thu hộ) */
export function isCarrierMethod(method: DeliveryMethod): boolean {
  return CARRIER_METHODS.includes(method)
}

export function calcGoodsTotal(items: Pick<OrderLine, 'quantity' | 'sellingPriceVnd'>[]): number {
  return items.reduce((sum, i) => sum + i.quantity * i.sellingPriceVnd, 0)
}

/** Tổng số tiền đơn = tiền hàng + phí ship khách trả */
export function calcOrderTotal(items: Pick<OrderLine, 'quantity' | 'sellingPriceVnd'>[], shippingFeeVnd: number): number {
  return calcGoodsTotal(items) + shippingFeeVnd
}

export interface PaymentSummary {
  /** Tiền hàng (chưa gồm ship) */
  goodsTotal: number
  /** Phí ship khách trả */
  shippingFee: number
  /** Tiền cọc khách đã đưa (các khoản thu đánh dấu cọc) */
  deposit: number
  /** Các khoản thu khác ngoài cọc (thu khi giao / thanh toán thêm) */
  otherPaid: number
  orderTotal: number
  collected: number // tổng đã thu (các khoản kind = payment)
  refunded: number
  forfeited: number // tiền cọc cửa hàng giữ lại (đã xác nhận)
  held: number // đã thu - đã hoàn - giữ lại: số tiền khách còn đang để ở cửa hàng
  outstanding: number // còn phải thu = max(0, tổng đơn - held); đơn hủy = 0
  overpaid: number // số dư cần xử lý nếu thu thừa
  refundDue: number // cần hoàn khi đơn hủy
}

export function calcPaymentSummary(order: Pick<OrderInput, 'items' | 'customerShippingFeeVnd' | 'payments' | 'deliveryStatus'>): PaymentSummary {
  const goodsTotal = calcGoodsTotal(order.items)
  const shippingFee = order.customerShippingFeeVnd
  const orderTotal = goodsTotal + shippingFee
  const deposit = order.payments.filter((p) => p.kind === 'payment' && p.isDeposit).reduce((s, p) => s + p.amountVnd, 0)
  const sum = (k: PaymentKind) => order.payments.filter((p) => p.kind === k).reduce((s, p) => s + p.amountVnd, 0)
  const collected = sum('payment')
  const refunded = sum('refund')
  const forfeited = sum('forfeit')
  const held = collected - refunded - forfeited
  const otherPaid = collected - deposit
  const base = { goodsTotal, shippingFee, deposit, otherPaid }
  if (order.deliveryStatus === 'cancelled') {
    return { ...base, orderTotal, collected, refunded, forfeited, held, outstanding: 0, overpaid: 0, refundDue: Math.max(0, held) }
  }
  return {
    ...base,
    orderTotal,
    collected,
    refunded,
    forfeited,
    held,
    outstanding: Math.max(0, orderTotal - held),
    overpaid: Math.max(0, held - orderTotal),
    refundDue: 0,
  }
}

export interface OrderFinancials {
  /** Đơn đã được ghi nhận (đã giao). false = đơn chưa giao => số liệu chỉ mang tính tạm tính */
  recognized: boolean
  goodsRevenue: number
  /** Phí ship khách trả (mọi hình thức giao) */
  shippingFeeRevenue: number
  totalRevenue: number
  cogs: number
  costKnown: boolean
  /** Ship thực tế đã trả (đơn hủy chưa gửi = 0) */
  shippingCost: number
  grossProfit: number // doanh thu bán hàng - giá vốn
  forfeitedIncome: number
  /** Lợi nhuận đơn = lãi gộp + ship khách trả - ship thực tế (đơn hủy: cọc giữ lại - ship thực tế) */
  profit: number
}

const ZERO: OrderFinancials = {
  recognized: false, goodsRevenue: 0, shippingFeeRevenue: 0, totalRevenue: 0,
  cogs: 0, costKnown: true, shippingCost: 0, grossProfit: 0, forfeitedIncome: 0, profit: 0,
}

export function calcOrderFinancials(order: OrderInput): OrderFinancials {
  const rawShipping = order.actualShippingCostVnd ?? 0

  if (order.deliveryStatus === 'cancelled') {
    // Không có doanh thu. Đã gửi hàng thì ship thực tế là chi phí không thu hồi được; chưa gửi thì không có chi phí ship.
    // Tiền cọc giữ lại (khách mất cọc, đã xác nhận) là thu nhập khác.
    const shippingCost = order.shipped === true ? rawShipping : 0
    const forfeitedIncome = order.payments.filter((p) => p.kind === 'forfeit').reduce((s, p) => s + p.amountVnd, 0)
    return { ...ZERO, shippingCost, forfeitedIncome, profit: forfeitedIncome - shippingCost }
  }

  const goodsRevenue = calcGoodsTotal(order.items)
  const shippingFeeRevenue = order.customerShippingFeeVnd
  const shippingCost = rawShipping
  const costKnown = order.items.every((i) => i.unitCostVnd !== null)
  const cogs = order.items.reduce((s, i) => s + i.quantity * (i.unitCostVnd ?? 0), 0)
  const grossProfit = goodsRevenue - cogs
  return {
    recognized: order.deliveryStatus === 'delivered',
    goodsRevenue,
    shippingFeeRevenue,
    totalRevenue: goodsRevenue + shippingFeeRevenue,
    cogs,
    costKnown,
    shippingCost,
    grossProfit,
    forfeitedIncome: 0,
    profit: grossProfit + shippingFeeRevenue - shippingCost,
  }
}

// ---------------------------------------------------------------------------
// Tổng hợp báo cáo
// ---------------------------------------------------------------------------
export interface ReportTotals {
  goodsRevenue: number
  /** Tổng ship khách trả (đơn thành công) */
  shippingFeeRevenue: number
  totalRevenue: number
  cogs: number
  /** Tổng ship thực tế đã trả (đơn thành công + đơn hủy đã gửi) */
  shippingCost: number
  /** Chênh lệch tiền ship = ship khách trả - ship thực tế (có thể âm) */
  shippingDiff: number
  importCost: number // TỔNG THỰC TẾ phí cân/ký gửi + ship kho về nhà đã biết của các đơn nhập trong kỳ
  consignmentCost: number // tổng tiền cân / ký gửi thực tế (đúng bằng tổng tiền cân từng đơn nhập)
  warehouseToHomeCost: number // tổng ship kho VN về nhà đã biết trong kỳ
  /** Phần phí cân đã nằm trong giá vốn (cân nặng × giá/kg) - KHÔNG trừ lại khi tính lợi nhuận. Chỉ để hiển thị */
  weightFeeInCogs: number
  /** Ship nội địa TQ của các đơn nhập trong kỳ - chỉ để hiển thị: đã nằm trong giá vốn, KHÔNG trừ lại */
  domesticShippingInCogs: number
  otherExpenses: number
  forfeitedIncome: number
  grossProfit: number
  /** Lợi nhuận cuối = lãi gộp + ship khách trả - ship thực tế + cọc giữ lại - (chi phí nhập hàng - phí cân đã nằm trong giá vốn) - chi phí khác */
  netProfit: number
  provisionalProfit: number // lợi nhuận tạm tính của đơn chưa giao
  deliveredCount: number
  pendingCount: number
  cancelledCount: number
}

export interface ReportOrderInput {
  order: OrderInput
}

export function summarizeReport(
  orders: OrderInput[],
  extra: { importCostVnd: number; otherExpensesVnd: number; consignmentVnd?: number; warehouseToHomeVnd?: number; domesticShippingVnd?: number; weightFeeInCogsVnd?: number },
): ReportTotals {
  const t: ReportTotals = {
    goodsRevenue: 0, shippingFeeRevenue: 0, totalRevenue: 0, cogs: 0, shippingCost: 0, shippingDiff: 0,
    importCost: extra.importCostVnd, consignmentCost: extra.consignmentVnd ?? 0, warehouseToHomeCost: extra.warehouseToHomeVnd ?? 0, weightFeeInCogs: extra.weightFeeInCogsVnd ?? 0, domesticShippingInCogs: extra.domesticShippingVnd ?? 0, otherExpenses: extra.otherExpensesVnd, forfeitedIncome: 0, grossProfit: 0, netProfit: 0,
    provisionalProfit: 0, deliveredCount: 0, pendingCount: 0, cancelledCount: 0,
  }
  for (const o of orders) {
    const f = calcOrderFinancials(o)
    if (o.deliveryStatus === 'cancelled') {
      t.cancelledCount += 1
      t.shippingCost += f.shippingCost
      t.forfeitedIncome += f.forfeitedIncome
    } else if (o.deliveryStatus === 'delivered') {
      t.deliveredCount += 1
      t.goodsRevenue += f.goodsRevenue
      t.shippingFeeRevenue += f.shippingFeeRevenue
      t.cogs += f.cogs
      t.shippingCost += f.shippingCost
    } else {
      t.pendingCount += 1
      t.provisionalProfit += f.profit
    }
  }
  t.totalRevenue = t.goodsRevenue + t.shippingFeeRevenue
  t.grossProfit = t.goodsRevenue - t.cogs
  t.shippingDiff = t.shippingFeeRevenue - t.shippingCost
  t.netProfit = t.grossProfit + t.shippingFeeRevenue + t.forfeitedIncome - t.shippingCost - (t.importCost - t.weightFeeInCogs) - t.otherExpenses
  return t
}

// ---------------------------------------------------------------------------
// Đơn nhập hàng Trung Quốc
// ---------------------------------------------------------------------------
export interface ImportLine {
  quantity: number
  unitPriceCny: number
  /** Cân nặng MỖI CÁI (kg). Bỏ trống/0 = không tính phí cân vào giá vốn */
  weightKg?: number
}

export interface ImportTotals {
  lines: { cny: number; vnd: number }[]
  goodsCny: number
  goodsVnd: number
  domesticShippingVnd: number
  goodsAndDomesticVnd: number
  /** Chỉ cộng các khoản ĐÃ BIẾT. Khoản null = chưa cập nhật, KHÔNG coi là miễn phí */
  knownExtraVnd: number
  unknownFees: ('consignment' | 'warehouseToHome')[]
  isComplete: boolean
  totalKnownVnd: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function calcImportTotals(
  items: ImportLine[],
  rate: number,
  domesticShippingCny: number,
  consignmentVnd: number | null,
  warehouseToHomeVnd: number | null,
): ImportTotals {
  const lines = items.map((i) => {
    const cny = round2(i.quantity * i.unitPriceCny)
    return { cny, vnd: Math.round(cny * rate) }
  })
  const goodsCny = round2(lines.reduce((s, l) => s + l.cny, 0))
  const goodsVnd = lines.reduce((s, l) => s + l.vnd, 0)
  const domesticShippingVnd = Math.round(domesticShippingCny * rate)
  const unknownFees: ImportTotals['unknownFees'] = []
  if (consignmentVnd === null) unknownFees.push('consignment')
  if (warehouseToHomeVnd === null) unknownFees.push('warehouseToHome')
  const knownExtraVnd = (consignmentVnd ?? 0) + (warehouseToHomeVnd ?? 0)
  const goodsAndDomesticVnd = goodsVnd + domesticShippingVnd
  return {
    lines, goodsCny, goodsVnd, domesticShippingVnd, goodsAndDomesticVnd, knownExtraVnd, unknownFees,
    isComplete: unknownFees.length === 0,
    totalKnownVnd: goodsAndDomesticVnd + knownExtraVnd,
  }
}

/**
 * Giá vốn BAN ĐẦU (đơn vị) của từng dòng trong một đơn nhập:
 *   giá CNY × tỷ giá  +  (ship nội địa CNY × tỷ giá ÷ tổng SL cả đơn)  +  cân nặng/cái (kg) × giá cân/kg (VND).
 * VD: 3 sản phẩm × 1 cái giá 30/35/45 tệ, ship 30 tệ => mỗi cái +10 tệ => 40/45/55 tệ (chưa có phí cân).
 * VD đơn A: ford 30 tệ, f1 40 tệ, ship 10 tệ, ford nặng 1,32 kg => ford = 30×tỷ giá + (10÷2)×tỷ giá + 1,32 × giá/kg.
 * Khớp với hàm receive_import_order trong SQL. Giá vốn này của TỪNG ĐƠN và không đổi sau khi nhập kho
 * (giá vốn tổng của sản phẩm mới là bình quân gia quyền).
 */
export function calcLandedUnitCosts(items: ImportLine[], rate: number, domesticShippingCny: number, pricePerKgVnd: number | null = 0): number[] {
  const totalQty = items.reduce((s, i) => s + i.quantity, 0)
  const perUnitVnd = totalQty > 0 ? (domesticShippingCny * rate) / totalQty : 0
  const perKg = pricePerKgVnd ?? 0
  return items.map((i) => (i.quantity > 0
    ? Math.round((i.quantity * i.unitPriceCny * rate + perUnitVnd * i.quantity) / i.quantity + (i.weightKg ?? 0) * perKg)
    : 0))
}

/** Phần phí cân đã nằm trong giá vốn của cả đơn = Σ SL × cân/cái × giá/kg. Dùng để báo cáo không trừ trùng. */
export function calcWeightFeeInCost(items: ImportLine[], pricePerKgVnd: number | null | undefined): number {
  const perKg = pricePerKgVnd ?? 0
  return Math.round(items.reduce((s, i) => s + i.quantity * (i.weightKg ?? 0) * perKg, 0))
}

/** Tổng cân của đơn (kg) = Σ SL × cân/cái */
export function calcTotalWeightKg(items: ImportLine[]): number {
  return Math.round(items.reduce((s, i) => s + i.quantity * (i.weightKg ?? 0), 0) * 1000) / 1000
}

/**
 * Số cân để HIỂN THỊ của đơn: ưu tiên tổng cân nhập cho cả đơn; rồi tổng (SL × cân/cái); đơn cũ chưa nhập cân từng sản phẩm thì suy ra
 * từ tổng tiền cân ÷ giá cân/kg (vd 77.510 ÷ 23.000 = 3,37 kg). Không đủ dữ liệu => 0 (không hiển thị).
 */
export function calcDisplayWeightKg(items: ImportLine[], consignmentFeeVnd: number | null | undefined, pricePerKgVnd: number | null | undefined, totalWeightKg?: number | null): number {
  if (totalWeightKg && totalWeightKg > 0) return totalWeightKg
  const fromItems = calcTotalWeightKg(items)
  if (fromItems > 0) return fromItems
  if (!consignmentFeeVnd || !pricePerKgVnd || consignmentFeeVnd <= 0 || pricePerKgVnd <= 0) return 0
  return Math.round((consignmentFeeVnd / pricePerKgVnd) * 1000) / 1000
}

/** Giá vốn bình quân gia quyền sau khi nhập thêm một lô */
export function weightedAverageCost(stockQty: number, avgCostVnd: number, addQty: number, addUnitCostVnd: number): number {
  const total = stockQty + addQty
  if (total <= 0) return 0
  return Math.round((stockQty * avgCostVnd + addQty * addUnitCostVnd) / total)
}

export function calcInventoryValue(products: { stockQuantity: number; avgCostVnd: number }[]): number {
  return products.reduce((s, p) => s + p.stockQuantity * p.avgCostVnd, 0)
}

/** Phí cân/ký gửi = số kg × giá mỗi kg (làm tròn đồng). Thiếu một trong hai => null (chưa biết). */
export function calcConsignmentFee(kg: number | null | undefined, pricePerKgVnd: number | null | undefined): number | null {
  if (!kg || !pricePerKgVnd || kg <= 0 || pricePerKgVnd <= 0) return null
  return Math.round(kg * pricePerKgVnd)
}
