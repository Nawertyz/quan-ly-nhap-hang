import { describe, expect, it } from 'vitest'
import { api, ApiRequestError, onSessionExpired, qs } from '@/lib/api'
import { toAppError } from '@/lib/errors'
import { prepareImage, MAX_IMAGE_BYTES } from '@/lib/storage'
import { parseProductRows } from '@/features/products/productImport'

const H = ['SKU', 'Tên sản phẩm', 'Nhóm', 'Giá bán (VND)', 'Ngưỡng cảnh báo tồn']

const mockFetch = (status: number, body: unknown) => {
  const calls: Array<[string, RequestInit]> = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push([url, init])
    return new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return calls
}

describe('API client (thay cho supabase-js)', () => {
  it('gửi header chống CSRF, JSON và cookie cùng nguồn', async () => {
    const calls = mockFetch(200, { id: 'x' })
    expect(await api('POST', '/stores/s/customers', { name: 'A' })).toEqual({ id: 'x' })
    const [url, init] = calls[0]
    expect(url).toBe('/api/stores/s/customers')
    expect((init.headers as Record<string, string>)['X-Naw-Client']).toBe('1')
    expect(init.credentials).toBe('same-origin')
    expect(init.body).toBe('{"name":"A"}')
  })
  it('giữ mã lỗi kiểu PostgreSQL để giao diện hiển thị đúng thông báo', async () => {
    mockFetch(409, { code: '23514', message: 'Chỉ sửa được đơn chưa giao.' })
    const e = await api('POST', '/x').catch((x) => x)
    expect(e).toBeInstanceOf(ApiRequestError)
    expect(toAppError(e).message).toBe('Chỉ sửa được đơn chưa giao.')
    mockFetch(409, { code: '40001', message: 'VERSION_CONFLICT: đơn hàng đã được cập nhật ở thiết bị khác' })
    expect(toAppError(await api('POST', '/x').catch((x) => x)).code).toBe('40001')
  })
  it('báo phiên hết hạn khi máy chủ trả 401 (trừ khi đang đăng nhập)', async () => {
    let expired = 0
    const off = onSessionExpired(() => { expired++ })
    mockFetch(401, { code: '28000', message: 'Phiên đăng nhập đã hết hạn.' })
    await api('GET', '/stores/s/products').catch(() => undefined)
    await api('POST', '/auth/login', {}).catch(() => undefined)
    off()
    expect(expired).toBe(1)
  })
  it('lỗi máy chủ không có JSON vẫn có thông báo tiếng Việt', async () => {
    globalThis.fetch = (async () => new Response('oops', { status: 502 })) as typeof fetch
    await expect(api('GET', '/x')).rejects.toMatchObject({ message: 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.' })
  })
  it('tạo query string bỏ qua giá trị rỗng', () => {
    expect(qs({ from: '2026-01-01', to: undefined })).toBe('?from=2026-01-01')
    expect(qs({})).toBe('')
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
