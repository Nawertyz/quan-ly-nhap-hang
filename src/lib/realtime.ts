import { get } from '@/lib/api';

/**
 * Đồng bộ giữa các thiết bị: máy chủ tăng một bộ đếm thay đổi của cửa hàng sau mỗi lần ghi dữ liệu.
 * Ứng dụng hỏi bộ đếm định kỳ (khi tab đang mở) và khi quay lại tab; nếu bộ đếm đổi, mọi màn hình đang mở
 * tự làm mới. Thay cho Supabase Realtime, không cần kết nối WebSocket và nằm trong hạn mức Cloudflare Free.
 */
const POLL_MS = 10_000;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

export function onRemoteChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

function emit() {
  clearTimeout(timer);
  timer = setTimeout(() => listeners.forEach((cb) => cb()), 300); // gộp nhiều thay đổi liên tiếp
}

export function startRealtime(storeId: string): () => void {
  let last: number | null = null;
  let stopped = false;
  let poll: ReturnType<typeof setTimeout> | undefined;

  const check = async () => {
    if (stopped || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    try {
      const { seq } = await get<{ seq: number }>(`/stores/${storeId}/changes`);
      if (last !== null && seq !== last) emit();
      last = seq;
    } catch { /* mất mạng tạm thời: lần sau thử lại */ }
  };
  const loop = async () => {
    await check();
    if (!stopped) poll = setTimeout(() => void loop(), POLL_MS);
  };
  const onVisible = () => { if (document.visibilityState === 'visible') void check(); };

  void loop();
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
  return () => {
    stopped = true;
    clearTimeout(poll);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
  };
}
