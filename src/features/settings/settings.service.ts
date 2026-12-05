import { supabase, unwrap } from '@/lib/supabase';
import type { StoreSettingsValues } from '@/schemas';
import type { Role } from '@/types';

export async function updateStoreSettings(storeId: string, v: StoreSettingsValues): Promise<void> {
  const { error } = await supabase.from('stores').update({
    name: v.name.trim(),
    default_low_stock_threshold: v.default_low_stock_threshold,
    allow_oversell: v.allow_oversell,
    allow_delete_imports: v.allow_delete_imports,
  }).eq('id', storeId);
  if (error) throw error;
}

export interface MemberView { user_id: string; role: Role; display_name: string }

export async function listMembers(storeId: string): Promise<MemberView[]> {
  const members = unwrap<Array<{ user_id: string; role: Role }>>(
    await supabase.from('store_members').select('user_id, role').eq('store_id', storeId).order('created_at', { ascending: true }),
  );
  const profiles = unwrap<Array<{ id: string; display_name: string }>>(
    await supabase.from('profiles').select('id, display_name').in('id', members.map((m) => m.user_id)),
  );
  const names = new Map(profiles.map((p) => [p.id, p.display_name]));
  return members.map((m) => ({ ...m, display_name: names.get(m.user_id) || 'Chưa đặt tên' }));
}

export async function addMember(storeId: string, email: string, role: Role): Promise<void> {
  const { error } = await supabase.rpc('add_store_member', { p_store: storeId, p_email: email.trim(), p_role: role });
  if (error) throw error;
}

export async function removeMember(storeId: string, userId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_store_member', { p_store: storeId, p_user: userId });
  if (error) throw error;
}
