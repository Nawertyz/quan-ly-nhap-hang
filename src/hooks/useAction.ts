import { useCallback } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useSync } from './useSync';
import { useAuth } from '@/features/auth/AuthProvider';
import { isAuthExpired, toUserMessage } from '@/lib/errors';

/**
 * Chạy một thao tác ghi: hiện trạng thái đang lưu/đã lưu/lỗi, toast kết quả,
 * và đăng xuất nếu phiên đã hết hạn. Chỉ báo thành công khi database xác nhận.
 */
export function useAction() {
  const toast = useToast();
  const sync = useSync();
  const { signOut } = useAuth();
  return useCallback(
    async function run<T>(op: () => Promise<T>, successMessage?: string): Promise<{ ok: true; value: T } | { ok: false }> {
      try {
        const value = await sync.track(op);
        if (successMessage) toast.success(successMessage);
        return { ok: true, value };
      } catch (e) {
        if (isAuthExpired(e)) void signOut();
        toast.error(toUserMessage(e));
        return { ok: false };
      }
    },
    [sync, toast, signOut],
  );
}
