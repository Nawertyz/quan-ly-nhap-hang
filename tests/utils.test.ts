import { describe, expect, it } from 'vitest'
import { formatVnd, parseMoney, normalizePhone, formatCny } from '@/lib/currency'
import { eachDay, formatDate, monthRange, toVnDate, yearRange, inRange } from '@/lib/date'
import { toAppError } from '@/lib/errors'
import { toCsv } from '@/lib/csv'
import { validateImage, safeFileName, MAX_IMAGE_BYTES } from '@/lib/storage'
import { suggestCode } from '@/utils/order-code'

describe('tiền tệ', () => {
  it('định dạng VND và CNY', () => {
    expect(formatVnd(1250000)).toBe('1.250.000đ')
    expect(formatVnd(null)).toBe('—')
    expect(formatCny(45)).toBe('¥45,00')
  })
  it('đọc số từ chuỗi nhập', () => {
    expect(parseMoney('1.250.000đ')).toBe(1250000)
    expect(parseMoney('')).toBeNull()
  })
  it('chuẩn hóa số điện thoại', () => {
    expect(normalizePhone('+84 912.345.678')).toBe('0912345678')
  })
})

describe('ngày giờ (Asia/Ho_Chi_Minh)', () => {
  it('23:30 UTC ngày 31/12 đã là ngày 01/01 theo giờ Việt Nam', () => {
    expect(toVnDate('2025-12-31T23:30:00Z')).toBe('2026-01-01')
  })
  it('khoảng tháng/năm', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(yearRange(2026).to).toBe('2026-12-31')
    expect(inRange('2026-02-10', monthRange('2026-02'))).toBe(true)
    expect(eachDay(monthRange('2026-02'))).toHaveLength(28)
  })
  it('định dạng hiển thị', () => {
    expect(formatDate('2026-03-05')).toBe('05/03/2026')
  })
})

describe('thông báo lỗi', () => {
  it('lỗi mạng cho phép thử lại', () => {
    const e = toAppError(new TypeError('Failed to fetch'))
    expect(e.retryable).toBe(true)
    expect(e.message).toMatch(/mạng/)
  })
  it('lỗi trùng mã và thiếu quyền', () => {
    expect(toAppError({ code: '23505', message: 'dup' }).message).toMatch(/trùng/)
    expect(toAppError({ code: '42501', message: '' }).message).toMatch(/quyền/)
  })
  it('giữ thông điệp tiếng Việt từ hàm nghiệp vụ', () => {
    expect(toAppError({ code: '23514', message: 'Không đủ tồn kho' }).message).toBe('Không đủ tồn kho')
  })
})

describe('xuất báo cáo CSV', () => {
  it('19. escape dấu phẩy/ngoặc kép, chống công thức Excel', () => {
    const csv = toCsv(['Tên', 'Tiền'], [['A, B', 100], ['say "hi"', 5], ['=HYPERLINK("x")', 1]])
    expect(csv).toContain('"A, B",100')
    expect(csv).toContain('"say ""hi""",5')
    expect(csv).toContain(`"'=HYPERLINK(""x"")",1`)
  })
})

describe('tải ảnh sản phẩm', () => {
  const f = (type: string, size: number) => ({ type, size }) as File
  it('18. kiểm tra loại và kích thước', () => {
    expect(validateImage(f('image/png', 1000))).toBeNull()
    expect(validateImage(f('application/pdf', 1000))).toMatch(/JPG/)
    expect(validateImage(f('image/jpeg', MAX_IMAGE_BYTES + 1))).toMatch(/lớn/)
  })
  it('tên file an toàn, không dùng tên gốc', () => {
    expect(safeFileName(f('image/webp', 1))).toMatch(/^[0-9a-f-]{36}\.webp$/)
  })
})

describe('mã đơn', () => {
  it('đúng định dạng', () => {
    expect(suggestCode('DH', new Date('2026-03-05T05:00:00Z'), () => 0)).toBe('DH-260305-0000')
  })
})
