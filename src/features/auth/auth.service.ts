import { get, patch, post } from '@/lib/api';
import { AVATAR_BUCKET, removeImage, uploadImage } from '@/lib/storage';
import type { Profile, Role, Store } from '@/types';

export interface SessionUser { id: string; email: string }

export async function signIn(email: string, password: string): Promise<SessionUser> {
  const res = await post<{ user: SessionUser }>('/auth/login', { email: email.trim(), password });
  return res.user;
}

export async function signOut(): Promise<void> {
  try { await post('/auth/logout'); } catch { /* phiên đã hết hạn: coi như đã đăng xuất */ }
}

export async function currentUser(): Promise<SessionUser | null> {
  const res = await get<{ user: SessionUser | null }>('/auth/session');
  return res.user;
}

/** Đổi mật khẩu an toàn: máy chủ xác thực lại mật khẩu hiện tại và đăng xuất các thiết bị khác. */
export async function changePassword(_email: string, currentPassword: string, newPassword: string): Promise<void> {
  await post('/me/password', { current_password: currentPassword, new_password: newPassword });
}

export interface Membership { store: Store; role: Role }

export async function fetchMembership(_userId: string): Promise<Membership | null> {
  return get<Membership | null>('/me/membership');
}

export async function createFirstStore(name: string): Promise<void> {
  await post('/stores', { name });
}

export async function fetchProfile(_userId: string): Promise<Profile | null> {
  return get<Profile | null>('/me/profile');
}

export async function updateDisplayName(_userId: string, displayName: string): Promise<void> {
  await patch('/me/profile', { display_name: displayName.trim() });
}

/** Ảnh mới được tải lên trước; máy chủ xóa ảnh cũ khi hồ sơ chuyển sang ảnh mới. */
export async function updateAvatar(userId: string, file: File, _previousPath: string | null): Promise<string> {
  const path = await uploadImage(AVATAR_BUCKET, userId, file);
  try {
    await patch('/me/profile', { avatar_url: path });
  } catch (e) {
    await removeImage(AVATAR_BUCKET, path);
    throw e;
  }
  return path;
}

export async function resetAvatar(_userId: string, _previousPath: string | null): Promise<void> {
  await patch('/me/profile', { avatar_url: null });
}
