import { del, get, patch, post } from '@/lib/api';
import type { StoreSettingsValues } from '@/schemas';
import type { Role } from '@/types';

export async function updateStoreSettings(storeId: string, v: StoreSettingsValues): Promise<void> {
  await patch(`/stores/${storeId}`, {
    name: v.name.trim(),
    default_low_stock_threshold: v.default_low_stock_threshold,
    allow_oversell: v.allow_oversell,
    allow_delete_imports: v.allow_delete_imports,
  });
}

export interface MemberView { user_id: string; role: Role; display_name: string }

export async function listMembers(storeId: string): Promise<MemberView[]> {
  return get<MemberView[]>(`/stores/${storeId}/members`);
}

/** Thêm thành viên theo email. Nếu email chưa có tài khoản, cần mật khẩu ban đầu để tạo tài khoản mới. */
export async function addMember(storeId: string, email: string, role: Role, initial?: { password?: string; displayName?: string }): Promise<void> {
  await post(`/stores/${storeId}/members`, {
    email: email.trim(), role, password: initial?.password || undefined, display_name: initial?.displayName?.trim() || undefined,
  });
}

export async function removeMember(storeId: string, userId: string): Promise<void> {
  await del(`/stores/${storeId}/members/${userId}`);
}

/** Chủ cửa hàng đặt lại mật khẩu cho thành viên quên mật khẩu (các phiên đăng nhập cũ bị đăng xuất). */
export async function resetMemberPassword(storeId: string, userId: string, password: string): Promise<void> {
  await post(`/stores/${storeId}/members/${userId}/password`, { password });
}
