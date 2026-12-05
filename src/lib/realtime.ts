import { supabase } from '@/lib/supabase';

/**
 * Đồng bộ thời gian thực: khi thiết bị khác thay đổi dữ liệu, mọi màn hình đang mở tự làm mới.
 * Chỉ hoạt động khi bảng đã bật Realtime (migration đã làm sẵn). Nếu Realtime không khả dụng, ứng dụng vẫn
 * tự tải lại khi quay lại tab, nên đây chỉ là phần cải thiện.
 */
const TABLES = ['products', 'product_categories', 'sales_orders', 'sales_order_items', 'payments', 'import_orders', 'customers', 'expenses'];
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

export function onRemoteChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

function emit() {
  clearTimeout(timer);
  timer = setTimeout(() => listeners.forEach((cb) => cb()), 600); // gộp nhiều thay đổi liên tiếp
}

export function startRealtime(storeId: string): () => void {
  if (typeof supabase.channel !== 'function') return () => undefined;
  try {
    let ch = supabase.channel(`store-${storeId}`);
    for (const table of TABLES) {
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, emit);
    }
    ch.subscribe();
    return () => { void supabase.removeChannel(ch); };
  } catch {
    return () => undefined;
  }
}
