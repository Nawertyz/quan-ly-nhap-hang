import { supabase, unwrap, AVATAR_BUCKET } from '@/lib/supabase';
import { removeImage, uploadImage } from '@/lib/storage';
import type { Profile, Role, Store } from '@/types';

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    // Không tiết lộ email có tồn tại hay không
    if (/invalid login credentials/i.test(error.message)) throw new Error('Email hoặc mật khẩu không đúng.');
    throw error;
  }
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}

/** Đổi mật khẩu an toàn: xác thực lại bằng mật khẩu hiện tại trước khi đặt mật khẩu mới. */
export async function changePassword(email: string, currentPassword: string, newPassword: string): Promise<void> {
  const check = await supabase.auth.signInWithPassword({ email, password: currentPassword });
  if (check.error) throw new Error('Mật khẩu hiện tại không đúng.');
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export interface Membership { store: Store; role: Role }

export async function fetchMembership(userId: string): Promise<Membership | null> {
  const res = await supabase
    .from('store_members')
    .select('role, stores(*)')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(1);
  const rows = unwrap<Array<{ role: Role; stores: Store | Store[] | null }>>(res);
  const row = rows[0];
  if (!row || !row.stores) return null;
  const store = Array.isArray(row.stores) ? row.stores[0] : row.stores;
  // Chưa chạy migration 005 thì cột chưa có -> coi như công tắc TẮT (không làm hỏng đăng nhập).
  return store ? { store: { ...store, allow_delete_imports: store.allow_delete_imports === true }, role: row.role } : null;
}

export async function fetchProfile(userId: string): Promise<Profile | null> {
  const res = await supabase.from('profiles').select('id, display_name, avatar_url').eq('id', userId).maybeSingle();
  return unwrap<Profile | null>(res);
}

export async function updateDisplayName(userId: string, displayName: string): Promise<void> {
  const { error } = await supabase.from('profiles').update({ display_name: displayName.trim() }).eq('id', userId);
  if (error) throw error;
}

export async function updateAvatar(userId: string, file: File, previousPath: string | null): Promise<string> {
  const path = await uploadImage(AVATAR_BUCKET, userId, file, 2 * 1024 * 1024);
  const { error } = await supabase.from('profiles').update({ avatar_url: path }).eq('id', userId);
  if (error) { await removeImage(AVATAR_BUCKET, path); throw error; }
  await removeImage(AVATAR_BUCKET, previousPath);
  return path;
}

export async function resetAvatar(userId: string, previousPath: string | null): Promise<void> {
  const { error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', userId);
  if (error) throw error;
  await removeImage(AVATAR_BUCKET, previousPath);
}
