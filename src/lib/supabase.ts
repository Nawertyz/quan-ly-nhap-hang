import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Làm sạch giá trị .env: bỏ khoảng trắng và dấu ngoặc kép người dùng hay dán nhầm. */
const clean = (v: string | undefined) => (v ?? '').trim().replace(/^["']|["']$/g, '')
const cleanUrl = clean(url)
const cleanKey = clean(anonKey)

function isValidUrl(v: string): boolean {
  try { return /^https?:$/.test(new URL(v).protocol) } catch { return false }
}

export const isSupabaseConfigured = Boolean(cleanKey && isValidUrl(cleanUrl) && !cleanUrl.includes('YOUR-PROJECT-REF'))

export const PRODUCT_BUCKET = 'product-images'
export const AVATAR_BUCKET = 'avatars'

/**
 * Chỉ dùng anon/publishable key ở frontend. Quyền dữ liệu do RLS trong database quyết định.
 * Nếu chưa cấu hình, UI hiển thị màn hình hướng dẫn cấu hình (xem App).
 */
export const supabase: SupabaseClient = createClient(
  isSupabaseConfigured ? cleanUrl : 'http://localhost:54321',
  isSupabaseConfigured ? cleanKey : 'not-configured',
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } },
)

/** Lấy dữ liệu từ kết quả truy vấn Supabase hoặc ném lỗi (đã đổi sang AppError tiếng Việt) */
export function unwrap<T>(res: { data: unknown; error: { message: string; code?: string } | null }): T {
  if (res.error) throw res.error
  return res.data as T
}

interface Rangeable {
  range(from: number, to: number): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>
}

/**
 * Supabase chỉ trả tối đa 1000 dòng mỗi lượt (mặc định). Hàm này lấy lần lượt từng trang cho tới khi hết,
 * để danh sách/báo cáo/sao lưu không bị cắt âm thầm. `make` phải tạo truy vấn MỚI mỗi lần gọi và có
 * `.order(...)` ổn định (thêm `id` làm khóa phụ) để các trang không chồng hoặc sót dòng.
 */
export async function fetchAll<T>(make: () => Rangeable, pageSize = 1000): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += pageSize) {
    const rows = unwrap<T[] | null>(await make().range(from, from + pageSize - 1)) ?? []
    out.push(...rows)
    if (rows.length < pageSize) return out
  }
}
