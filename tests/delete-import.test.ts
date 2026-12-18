import { describe, expect, it, vi, beforeEach } from 'vitest'

const del = vi.fn()
const get = vi.fn()

vi.mock('@/lib/api', () => ({
  del: (...a: unknown[]) => del(...a),
  get: (...a: unknown[]) => get(...a),
  post: async () => ({}), patch: async () => ({}), put: async () => ({}),
}))

import { storeSettingsSchema } from '@/schemas'
import { deleteImport } from '@/features/imports/imports.service'
import { fetchMembership } from '@/features/auth/auth.service'

beforeEach(() => { del.mockReset(); get.mockReset() })

describe('công tắc xóa đơn nhập', () => {
  it('schema cài đặt cửa hàng có trường allow_delete_imports (boolean)', () => {
    const ok = storeSettingsSchema.safeParse({ name: 'Naw Store', default_low_stock_threshold: 3, allow_oversell: false, allow_delete_imports: true })
    expect(ok.success).toBe(true)
    const missing = storeSettingsSchema.safeParse({ name: 'Naw Store', default_low_stock_threshold: 3, allow_oversell: false })
    expect(missing.success).toBe(false)
  })

  it('deleteImport gọi API xóa đơn nhập với đúng id', async () => {
    del.mockResolvedValue({ ok: true })
    await deleteImport('abc')
    expect(del).toHaveBeenCalledWith('/imports/abc')
  })

  it('deleteImport ném lỗi khi database từ chối (công tắc tắt / không đủ tồn)', async () => {
    del.mockRejectedValue(Object.assign(new Error('Chức năng xóa đơn nhập đang tắt.'), { code: '23514' }))
    await expect(deleteImport('abc')).rejects.toMatchObject({ code: '23514' })
  })

  it('đọc đúng giá trị công tắc từ API', async () => {
    get.mockResolvedValue({ role: 'owner', store: { id: 's1', name: 'Naw', is_demo: false, costing_method: 'weighted_average', default_low_stock_threshold: 3, allow_oversell: false, allow_delete_imports: true } })
    const m = await fetchMembership('u1')
    expect(get).toHaveBeenCalledWith('/me/membership')
    expect(m?.store.allow_delete_imports).toBe(true)
  })
})
