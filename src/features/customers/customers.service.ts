import { get, patch, post } from '@/lib/api';
import type { Customer } from '@/types';
import type { CustomerFormValues } from '@/schemas';

export async function listCustomers(storeId: string): Promise<Customer[]> {
  return get<Customer[]>(`/stores/${storeId}/customers`);
}

export async function saveCustomer(storeId: string, v: CustomerFormValues, existing?: Customer): Promise<void> {
  const row = { name: v.name.trim(), phone: v.phone?.trim() || null, address: v.address?.trim() || null, notes: v.notes?.trim() || null };
  if (!existing) {
    await post(`/stores/${storeId}/customers`, row);
    return;
  }
  await patch(`/customers/${existing.id}`, { ...row, expected_version: existing.version });
}
