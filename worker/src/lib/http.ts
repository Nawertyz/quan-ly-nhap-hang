import { invalid, ApiError } from './errors';

/** Reads a JSON object body (≤ 256 KB). Empty body -> {}. */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const body = await request.text();
  if (!body.trim()) return {};
  if (body.length > 256 * 1024) throw new ApiError(413, '22023', 'Dữ liệu gửi lên quá lớn.');
  try {
    const value: unknown = JSON.parse(body);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value as Record<string, unknown>;
  } catch {
    throw invalid('Dữ liệu gửi lên không đúng định dạng JSON.');
  }
}
