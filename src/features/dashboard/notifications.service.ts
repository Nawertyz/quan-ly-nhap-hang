import { fetchAll, supabase } from '@/lib/supabase';
import type { Product } from '@/types';

export interface Notifications { lowStock: Pick<Product, 'id' | 'sku' | 'name' | 'stock_quantity'>[]; pendingOrders: number }

export async function fetchNotifications(storeId: string): Promise<Notifications> {
  const [products, o] = await Promise.all([
    fetchAll<Pick<Product, 'id' | 'sku' | 'name' | 'stock_quantity' | 'low_stock_threshold'>>(() => supabase.from('products').select('id, sku, name, stock_quantity, low_stock_threshold').eq('store_id', storeId).eq('is_active', true).order('id')),
    supabase.from('sales_orders').select('id', { count: 'exact', head: true }).eq('store_id', storeId).eq('delivery_status', 'pending'),
  ]);
  if (o.error) throw new Error(o.error.message);
  return {
    lowStock: products.filter((x) => x.stock_quantity <= x.low_stock_threshold).slice(0, 8),
    pendingOrders: o.count ?? 0,
  };
}
