/** Chuyển lỗi kỹ thuật (API/mạng) thành thông báo tiếng Việt cho người dùng. Mã lỗi giữ quy ước PostgreSQL. */
export class AppError extends Error {
  readonly code?: string
  readonly retryable: boolean
  constructor(message: string, options: { code?: string; retryable?: boolean } = {}) {
    super(message)
    this.name = 'AppError'
    this.code = options.code
    this.retryable = options.retryable ?? false
  }
}

interface ErrorLike {
  message?: unknown
  code?: unknown
  status?: unknown
  name?: unknown
}

const CODE_MESSAGES: Record<string, string> = {
  '23505': 'Dữ liệu bị trùng (mã đã tồn tại). Hãy dùng mã khác.',
  '23503': 'Dữ liệu đang được tham chiếu nên không thể thực hiện thao tác này.',
  '42501': 'Bạn không có quyền thực hiện thao tác này.',
  '28000': 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  PGRST301: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error
  const e = (error ?? {}) as ErrorLike
  const message = typeof e.message === 'string' ? e.message : ''
  const code = typeof e.code === 'string' ? e.code : undefined

  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    return new AppError('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.', { code: 'NETWORK', retryable: true })
  }
  // Lỗi do hàm nghiệp vụ tự ném (check_violation / insufficient_privilege / invalid) đã có thông điệp tiếng Việt
  if (/^VERSION_CONFLICT/.test(message) || code === '40001') {
    return new AppError('Dữ liệu này vừa được cập nhật ở thiết bị khác. Hãy tải lại trang để lấy bản mới nhất rồi sửa lại.', { code: '40001' })
  }
  if (code && ['23514', '22023', 'P0002', '42501', '28000'].includes(code) && message) {
    return new AppError(message, { code })
  }
  if (code && CODE_MESSAGES[code]) {
    const base = CODE_MESSAGES[code]
    return new AppError(base, { code })
  }
  if (e.status === 401 || /jwt expired/i.test(message)) {
    return new AppError(CODE_MESSAGES['28000'], { code: '401' })
  }
  return new AppError(message || 'Đã xảy ra lỗi không xác định. Vui lòng thử lại.', { code, retryable: true })
}

export function errorMessage(error: unknown): string {
  return toAppError(error).message
}

/** Tên gọi dùng trong giao diện */
export const toUserMessage = errorMessage

/** Lỗi phiên đăng nhập hết hạn / chưa đăng nhập */
export function isAuthExpired(error: unknown): boolean {
  const e = toAppError(error)
  return e.code === '28000' || e.code === '401' || e.code === 'PGRST301'
}

/** Xung đột phiên bản: thiết bị khác đã sửa dữ liệu */
export function isVersionConflict(error: unknown): boolean {
  const e = (error ?? {}) as { message?: unknown; code?: unknown }
  return (typeof e.message === 'string' && e.message.startsWith('VERSION_CONFLICT')) || e.code === '40001'
}
