import { beforeEach, describe, expect, it, vi } from 'vitest'

const inserts: Array<Record<string, unknown>> = []
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ insert: (row: Record<string, unknown>) => ({ select: () => ({ single: async () => { inserts.push(row); return { data: { id: `new-${inserts.length}` }, error: null } } }) }) }) },
  unwrap: (r: { data: unknown }) => r.data,
}))

import { resolveProductIds } from '@/features/imports/imports.service'
import type { Product } from '@/types'

const products = [{ id: 'p1', sku: 'XE-01', name: 'Xe đẩy mini' }] as unknown as Product[]
const line = (product_name: string, extra: Record<string, unknown> = {}) => ({ product_name, variant: '', quantity: 1, unit_price_cny: 1, weight_kg: 0, ...extra })

describe('nhập tên sản phẩm gõ tay', () => {
  beforeEach(() => { inserts.length = 0 })
  it('dùng sản phẩm đã có khi trùng tên hoặc SKU (không phân biệt hoa thường)', async () => {
    const ids = await resolveProductIds('s', [line('xe ĐẨY mini'), line('xe-01')], products, 3)
    expect(ids).toEqual(['p1', 'p1'])
    expect(inserts).toHaveLength(0)
  })
  it('tạo sản phẩm mới một lần cho cùng một tên mới', async () => {
    const ids = await resolveProductIds('s', [line('Gấu bông'), line('gấu bông'), line('Xe đẩy mini')], products, 3)
    expect(ids).toEqual(['new-1', 'new-1', 'p1'])
    expect(inserts).toHaveLength(1)
    expect(inserts[0]).toMatchObject({ store_id: 's', name: 'Gấu bông', selling_price_vnd: 0, low_stock_threshold: 3 })
  })
  it('giữ nguyên sản phẩm khi sửa đơn mà không đổi tên', async () => {
    const ids = await resolveProductIds('s', [line('Tên cũ đã đổi', { product_id: 'p9', initial_name: 'Tên cũ đã đổi' })], products, 3)
    expect(ids).toEqual(['p9'])
    expect(inserts).toHaveLength(0)
  })
})
