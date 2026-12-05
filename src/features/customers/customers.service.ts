import { fetchAll, supabase, unwrap } from '@/lib/supabase';
import type { Customer } from '@/types';
import type { CustomerFormValues } from '@/schemas';

export async function listCustomers(storeId: string): Promise<Customer[]> {
  return fetchAll<Customer>(() => supabase.from('customers').select('*').eq('store_id', storeId).order('name', { ascending: true }).order('id'));
}

export async function saveCustomer(storeId: string, v: CustomerFormValues, existing?: Customer): Promise<void> {
  const row = { name: v.name.trim(), phone: v.phone?.trim() || null, address: v.address?.trim() || null, notes: v.notes?.trim() || null };
  if (!existing) {
    const { error } = await supabase.from('customers').insert({ ...row, store_id: storeId });
    if (error) throw error;
    return;
  }
  const res = await supabase.from('customers').update(row).eq('id', existing.id).eq('version', existing.version).select('id');
  if (unwrap<unknown[]>(res).length === 0) throw new Error('VERSION_CONFLICT: khách hàng đã được cập nhật ở thiết bị khác');
}
