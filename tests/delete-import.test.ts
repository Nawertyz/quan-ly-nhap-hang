import { describe, expect, it, vi, beforeEach } from 'vitest'

const rpc = vi.fn()
const limit = vi.fn()

vi.mock('@/lib/supabase', () => ({
  unwrap: (res: { data: unknown; error: unknown }) => { if (res.error) throw res.error; return res.data },
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({ select: () => ({ eq: () => ({ order: () => ({ limit: (...a: unknown[]) => limit(...a) }) }) }) }),
  },
}))

import { storeSettingsSchema } from '@/schemas'
import { deleteImport } from '@/features/imports/imports.service'
import { fetchMembership } from '@/features/auth/auth.service'

beforeEach(() => { rpc.mockReset(); limit.mockReset() })

describe('công tắc xóa đơn nhập', () => {
  it('schema cài đặt cửa hàng có trường allow_delete_imports (boolean)', () => {
    const ok = storeSettingsSchema.safeParse({ name: 'Naw Store', default_low_stock_threshold: 3, allow_oversell: false, allow_delete_imports: true })
    expect(ok.success).toBe(true)
    const missing = storeSettingsSchema.safeParse({ name: 'Naw Store', default_low_stock_threshold: 3, allow_oversell: false })
    expect(missing.success).toBe(false)
  })

  it('deleteImport gọi hàm delete_import_order với đúng id', async () => {
    rpc.mockResolvedValue({ error: null })
    await deleteImport('abc')
    expect(rpc).toHaveBeenCalledWith('delete_import_order', { p_id: 'abc' })
  })

  it('deleteImport ném lỗi khi database từ chối (công tắc tắt / không đủ tồn)', async () => {
    rpc.mockResolvedValue({ error: { message: 'Chức năng xóa đơn nhập đang tắt.', code: '23514' } })
    await expect(deleteImport('abc')).rejects.toMatchObject({ code: '23514' })
  })

  it('chưa chạy migration 005 (thiếu cột) thì công tắc mặc định TẮT, không làm hỏng đăng nhập', async () => {
    limit.mockResolvedValue({ data: [{ role: 'owner', stores: { id: 's1', name: 'Naw', is_demo: false, costing_method: 'weighted_average', default_low_stock_threshold: 3, allow_oversell: false } }], error: null })
    const m = await fetchMembership('u1')
    expect(m?.store.allow_delete_imports).toBe(false)
  })

  it('đọc đúng giá trị khi công tắc đang bật', async () => {
    limit.mockResolvedValue({ data: [{ role: 'owner', stores: [{ id: 's1', name: 'Naw', is_demo: false, costing_method: 'weighted_average', default_low_stock_threshold: 3, allow_oversell: false, allow_delete_imports: true }] }], error: null })
    const m = await fetchMembership('u1')
    expect(m?.store.allow_delete_imports).toBe(true)
  })
})
