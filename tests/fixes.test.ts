import { describe, expect, it } from 'vitest'
import { fetchAll } from '@/lib/supabase'
import { prepareImage, MAX_IMAGE_BYTES } from '@/lib/storage'
import { parseProductRows } from '@/features/products/productImport'

const H = ['SKU', 'Tên sản phẩm', 'Nhóm', 'Giá bán (VND)', 'Ngưỡng cảnh báo tồn']

/** Giả lập truy vấn Supabase: mỗi lượt chỉ trả tối đa `cap` dòng. */
function fakeTable(total: number, calls: Array<[number, number]>) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: i }))
  return () => ({
    range: async (from: number, to: number) => {
      calls.push([from, to])
      return { data: rows.slice(from, Math.min(to + 1, from + 1000)), error: null }
    },
  })
}

describe('fetchAll (trần 1000 dòng của Supabase)', () => {
  it('lấy đủ dữ liệu khi vượt 1000 dòng', async () => {
    const calls: Array<[number, number]> = []
    const out = await fetchAll<{ id: number }>(fakeTable(2500, calls))
    expect(out).toHaveLength(2500)
    expect(new Set(out.map((r) => r.id)).size).toBe(2500)
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })
  it('đúng 1000 dòng thì gọi thêm một lượt để chắc chắn đã hết', async () => {
    const calls: Array<[number, number]> = []
    expect(await fetchAll(fakeTable(1000, calls))).toHaveLength(1000)
    expect(calls).toHaveLength(2)
  })
  it('ít dòng chỉ gọi một lượt; không có dòng nào trả mảng rỗng', async () => {
    const calls: Array<[number, number]> = []
    expect(await fetchAll(fakeTable(3, calls))).toHaveLength(3)
    expect(calls).toHaveLength(1)
    expect(await fetchAll(fakeTable(0, []))).toEqual([])
  })
  it('ném lỗi của Supabase thay vì trả dữ liệu thiếu', async () => {
    const bad = () => ({ range: async () => ({ data: null, error: { message: 'boom' } }) })
    await expect(fetchAll(bad)).rejects.toMatchObject({ message: 'boom' })
  })
})

describe('prepareImage', () => {
  it('giữ nguyên ảnh đã nhỏ hơn giới hạn', async () => {
    const f = new File([new Uint8Array(1000)], 'a.png', { type: 'image/png' })
    expect(await prepareImage(f)).toBe(f)
  })
  it('trả lại file gốc khi không thu nhỏ được (để validateImage báo lỗi)', async () => {
    const f = new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], 'big.jpg', { type: 'image/jpeg' })
    expect(await prepareImage(f)).toBe(f) // jsdom không có createImageBitmap
  })
})

describe('nhập Excel: số thập phân và ngưỡng mặc định', () => {
  it('"1.5" ở ngưỡng cảnh báo bị báo lỗi, không bị đọc thành 15', () => {
    const r = parseProductRows([H, ['A1', 'Xe', '', 1000, '1.5']])
    expect(r.products).toHaveLength(0)
    expect(r.errors[0]).toMatch(/ngưỡng cảnh báo/)
  })
  it('vẫn đọc đúng giá có dấu phân cách hàng nghìn', () => {
    const r = parseProductRows([H, ['A1', 'Xe', '', '1.200.000', ''], ['A2', 'Gấu', '', '85,000 ₫', '']])
    expect(r.products.map((p) => p.selling_price_vnd)).toEqual([1200000, 85000])
  })
  it('dùng ngưỡng mặc định của cửa hàng khi ô để trống', () => {
    expect(parseProductRows([H, ['A1', 'Xe', '', 1000, '']], new Set(), 9).products[0].low_stock_threshold).toBe(9)
  })
})

describe('thông báo lỗi form (zod 4)', () => {
  it('ô số tiền bỏ trống hoặc không phải số hiện đúng thông báo tiếng Việt', async () => {
    const { paymentSchema } = await import('@/schemas')
    const base = { kind: 'payment', payment_method: 'cash', payment_date: '2026-10-30' }
    const empty = paymentSchema.safeParse({ ...base, amount_vnd: undefined })
    expect(empty.success).toBe(false)
    expect(empty.error?.issues[0].message).toBe('Nhập số tiền')
    const nan = paymentSchema.safeParse({ ...base, amount_vnd: NaN })
    expect(nan.error?.issues[0].message).toBe('Nhập số tiền')
    expect(paymentSchema.safeParse({ ...base, amount_vnd: 0 }).error?.issues[0].message).toBe('Số tiền phải lớn hơn 0')
    expect(paymentSchema.safeParse({ ...base, amount_vnd: 1000 }).success).toBe(true)
  })
})
