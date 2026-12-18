import { get } from '@/lib/api';
import type { Product } from '@/types';

export interface Notifications { lowStock: Pick<Product, 'id' | 'sku' | 'name' | 'stock_quantity'>[]; pendingOrders: number }

export async function fetchNotifications(storeId: string): Promise<Notifications> {
  return get<Notifications>(`/stores/${storeId}/notifications`);
}
