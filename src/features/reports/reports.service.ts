import { del, get, patch, post, qs } from '@/lib/api';
import type { DateRange } from '@/lib/date';
import type { Expense } from '@/types';
import type { PeriodData } from './buildReport';

/**
 * Dữ liệu của một kỳ báo cáo. Máy chủ lọc đơn theo ngày đặt / ngày giao / ngày hủy (giờ Việt Nam, UTC+7)
 * và trả về đầy đủ, không giới hạn số dòng.
 */
export async function fetchPeriodData(storeId: string, range: DateRange): Promise<PeriodData> {
  return get<PeriodData>(`/stores/${storeId}/reports/period${qs({ from: range.from, to: range.to })}`);
}

export async function addExpense(storeId: string, e: { category: string; amount: number; date: string; note?: string }): Promise<void> {
  await post(`/stores/${storeId}/expenses`, { category: e.category.trim(), amount_vnd: e.amount, expense_date: e.date, note: e.note?.trim() || null });
}

export async function listExpenses(storeId: string, range: DateRange): Promise<Expense[]> {
  return get<Expense[]>(`/stores/${storeId}/expenses${qs({ from: range.from, to: range.to })}`);
}

export async function deleteExpense(id: string): Promise<void> {
  await del(`/expenses/${id}`);
}

export async function updateExpense(id: string, e: { category: string; amount: number; date: string; note?: string }): Promise<void> {
  await patch(`/expenses/${id}`, { category: e.category.trim(), amount_vnd: e.amount, expense_date: e.date, note: e.note?.trim() || null });
}
