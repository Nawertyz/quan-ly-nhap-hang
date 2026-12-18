/**
 * API error with an HTTP status, a PostgreSQL-compatible error code and a Vietnamese message.
 * The codes keep the frontend's existing error mapping (src/lib/errors.ts) unchanged:
 *   22023 invalid input, 23505 duplicate, 23514 business rule, 28000 not signed in,
 *   40001 version conflict, 42501 forbidden, P0002 not found.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const invalid = (message: string) => new ApiError(400, '22023', message);
export const rule = (message: string) => new ApiError(409, '23514', message);
export const duplicate = (message = 'Dữ liệu bị trùng (mã đã tồn tại). Hãy dùng mã khác.') => new ApiError(409, '23505', message);
export const forbidden = (message = 'Bạn không có quyền thực hiện thao tác này.') => new ApiError(403, '42501', message);
export const notFound = (message = 'Không tìm thấy dữ liệu.') => new ApiError(404, 'P0002', message);
export const unauthenticated = (message = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.') => new ApiError(401, '28000', message);
export const versionConflict = (what: string) =>
  new ApiError(409, '40001', `VERSION_CONFLICT: ${what} đã được cập nhật ở thiết bị khác`);

/** Raised inside a write batch when a row changed between read and write; the operation is retried. */
export class ConcurrentChange extends Error {
  constructor() {
    super('CONCURRENT_CHANGE');
  }
}

/**
 * Translates SQLite/D1 errors into ApiError. Trigger messages raised with RAISE(ABORT, '...') are already
 * Vietnamese and are passed through; constraint failures get a generic message.
 */
export function fromDbError(error: unknown): Error {
  if (error instanceof ApiError || error instanceof ConcurrentChange) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('CHECK constraint failed: ok = 1')) return new ConcurrentChange();
  if (message.includes('UNIQUE constraint failed')) return duplicate();
  if (message.includes('FOREIGN KEY constraint failed')) {
    return new ApiError(409, '23503', 'Dữ liệu đang được tham chiếu nên không thể thực hiện thao tác này.');
  }
  if (message.includes('CHECK constraint failed')) {
    return new ApiError(409, '23514', 'Dữ liệu không hợp lệ (vi phạm ràng buộc).');
  }
  const raised = /D1_ERROR: (.*): SQLITE_CONSTRAINT \(extended: SQLITE_CONSTRAINT_TRIGGER\)/s.exec(message);
  if (raised) {
    const text = raised[1].trim();
    // Same codes as the original triggers: store mismatches are permission errors, the rest business rules.
    return text.includes('không thuộc cửa hàng') ? forbidden(text) : rule(text);
  }
  return error instanceof Error ? error : new Error(message);
}
