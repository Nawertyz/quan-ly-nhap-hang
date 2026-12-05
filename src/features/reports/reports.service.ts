import { fetchAll, supabase } from '@/lib/supabase';
import type { DateRange } from '@/lib/date';
import type { Expense, ImportOrder, Product, SalesOrder } from '@/types';
import type { PaymentRow, PeriodData } from './buildReport';

const ORDER_SELECT = '*, customers(id, name, phone, address), sales_order_items(*), payments(*)';

/** Mốc thời gian đầu/cuối ngày theo giờ Việt Nam (UTC+7), đổi sang ISO UTC để truy vấn. */
const startOf = (ymd: string) => new Date(`${ymd}T00:00:00+07:00`).toISOString();
const endOf = (ymd: string) => new Date(`${ymd}T23:59:59.999+07:00`).toISOString();

export async function fetchPeriodData(storeId: string, range: DateRange): Promise<PeriodData> {
  const { from, to } = range;
  const fromTs = startOf(from);
  const toTs = endOf(to);

  const [orders, pending, open, payments, expenseRows, imports, products] = await Promise.all([
    fetchAll<SalesOrder>(() => supabase.from('sales_orders').select(ORDER_SELECT).eq('store_id', storeId)
      .or(`and(order_date.gte.${from},order_date.lte.${to}),and(delivered_at.gte.${fromTs},delivered_at.lte.${toTs}),and(cancelled_at.gte.${fromTs},cancelled_at.lte.${toTs})`).order('id')),
    fetchAll<SalesOrder>(() => supabase.from('sales_orders').select(ORDER_SELECT).eq('store_id', storeId).in('delivery_status', ['pending', 'shipping']).order('id')),
    fetchAll<SalesOrder>(() => supabase.from('sales_orders').select(ORDER_SELECT).eq('store_id', storeId).neq('delivery_status', 'cancelled').in('payment_status', ['unpaid', 'partial']).order('id')),
    fetchAll<PaymentRow>(() => supabase.from('payments').select('id, kind, is_deposit, amount_vnd, payment_date').eq('store_id', storeId).gte('payment_date', from).lte('payment_date', to).order('id')),
    fetchAll<Expense>(() => supabase.from('expenses').select('*').eq('store_id', storeId).gte('expense_date', from).lte('expense_date', to).order('id')),
    fetchAll<ImportOrder>(() => supabase.from('import_orders').select('*, import_order_items(*)').eq('store_id', storeId).gte('ordered_at', from).lte('ordered_at', to).order('id')),
    fetchAll<Product>(() => supabase.from('products').select('*').eq('store_id', storeId).order('id')),
  ]);

  return {
    orders,
    pendingOrders: pending,
    openOrders: open,
    payments,
    expenses: expenseRows,
    imports,
    products,
  };
}

export async function addExpense(storeId: string, e: { category: string; amount: number; date: string; note?: string }): Promise<void> {
  const { error } = await supabase.from('expenses').insert({ store_id: storeId, category: e.category.trim(), amount_vnd: e.amount, expense_date: e.date, note: e.note?.trim() || null });
  if (error) throw error;
}

export async function listExpenses(storeId: string, range: DateRange): Promise<Expense[]> {
  return fetchAll<Expense>(() => supabase.from('expenses').select('*').eq('store_id', storeId).gte('expense_date', range.from).lte('expense_date', range.to)
    .order('expense_date', { ascending: false }).order('id'));
}

export async function deleteExpense(id: string): Promise<void> {
  const res = await supabase.from('expenses').delete().eq('id', id).select('id');
  if (res.error) throw res.error;
  if (!res.data || res.data.length === 0) throw new Error('Không xóa được chi phí (chỉ chủ cửa hàng được xóa, hoặc chi phí đã bị xóa).');
}

export async function updateExpense(id: string, e: { category: string; amount: number; date: string; note?: string }): Promise<void> {
  const res = await supabase.from('expenses')
    .update({ category: e.category.trim(), amount_vnd: e.amount, expense_date: e.date, note: e.note?.trim() || null })
    .eq('id', id).select('id');
  if (res.error) throw res.error;
  if (!res.data || res.data.length === 0) throw new Error('Không sửa được chi phí (không có quyền hoặc chi phí đã bị xóa).');
}
