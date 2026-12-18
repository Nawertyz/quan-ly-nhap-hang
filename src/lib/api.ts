/**
 * Client for the Naw Store Worker API (same origin, /api/*).
 *
 * - The session lives in an HttpOnly cookie set by the server; the browser sends it automatically.
 * - Every request carries X-Naw-Client: 1, which the server requires on writes (CSRF protection).
 * - Errors keep the PostgreSQL-style codes the UI already understands (see lib/errors.ts).
 */
export class ApiRequestError extends Error {
  readonly code?: string;
  readonly status: number;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

type Listener = () => void;
const expiredListeners = new Set<Listener>();

/** Called when the server says the session is gone (401), so the app can show the login screen. */
export function onSessionExpired(cb: Listener): () => void {
  expiredListeners.add(cb);
  return () => { expiredListeners.delete(cb); };
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'X-Naw-Client': '1', Accept: 'application/json' };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin' });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }
  if (!res.ok) {
    const err = (data ?? {}) as { message?: string; code?: string };
    if (res.status === 401 && !path.startsWith('/auth/')) expiredListeners.forEach((cb) => cb());
    const fallback = res.status >= 500 ? 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.' : `Yêu cầu không thành công (HTTP ${res.status}).`;
    throw new ApiRequestError(err.message || fallback, res.status, err.code ?? (res.status === 401 ? '28000' : undefined));
  }
  return data as T;
}

export const get = <T>(path: string) => api<T>('GET', path);
export const post = <T>(path: string, body?: unknown) => api<T>('POST', path, body ?? {});
export const patch = <T>(path: string, body: unknown) => api<T>('PATCH', path, body);
export const put = <T>(path: string, body: unknown) => api<T>('PUT', path, body);
export const del = <T>(path: string) => api<T>('DELETE', path);

/** Builds a query string from defined values. */
export const qs = (params: Record<string, string | number | undefined>): string => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) s.set(k, String(v));
  const out = s.toString();
  return out ? `?${out}` : '';
};
