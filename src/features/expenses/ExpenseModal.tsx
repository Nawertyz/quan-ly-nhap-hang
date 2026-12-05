import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/Button';
import { Input, MoneyInput } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useStore } from '@/features/auth/StoreProvider';
import { useAction } from '@/hooks/useAction';
import { todayStore } from '@/lib/date';
import { expenseSchema, type ExpenseFormValues } from '@/schemas';
import { addExpense, updateExpense } from '@/features/reports/reports.service';
import type { Expense } from '@/types';

/** Gợi ý loại chi phí vận hành; vẫn nhập tự do được. */
export const EXPENSE_CATEGORY_SUGGESTIONS = [
  'Băng dính', 'Túi chống sốc', 'Túi đựng hàng', 'Hộp đóng gói', 'In card cảm ơn', 'In tem, nhãn',
  'Quảng cáo Facebook', 'Quảng cáo TikTok', 'Dụng cụ đóng hàng', 'Chi phí khác',
];

/** Thêm mới (không truyền expense) hoặc sửa một khoản chi phí khác. */
export function ExpenseModal({ expense, extraCategories = [], onClose, onSaved }: {
  expense?: Expense; extraCategories?: string[]; onClose: () => void; onSaved: () => void;
}) {
  const { store } = useStore();
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const { register, control, handleSubmit, formState: { errors } } = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: expense
      ? { category: expense.category, amount_vnd: expense.amount_vnd, expense_date: expense.expense_date, note: expense.note ?? '' }
      : { category: '', amount_vnd: undefined as unknown as number, expense_date: todayStore(), note: '' },
  });
  const options = [...new Set([...EXPENSE_CATEGORY_SUGGESTIONS, ...extraCategories])];
  const submit = handleSubmit(async (v) => {
    setBusy(true);
    const payload = { category: v.category, amount: v.amount_vnd, date: v.expense_date, note: v.note };
    const r = await run(() => (expense ? updateExpense(expense.id, payload) : addExpense(store.id, payload)), expense ? 'Đã lưu chi phí' : 'Đã thêm chi phí');
    setBusy(false);
    if (r.ok) onSaved();
  });
  return (
    <Modal open title={expense ? 'Sửa chi phí' : 'Thêm chi phí'} onClose={onClose} size="sm"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Hủy</Button><Button type="submit" form="expense-form" loading={busy}>Lưu</Button></>}>
      <form id="expense-form" onSubmit={(e) => { e.stopPropagation(); void submit(e); }} className="space-y-4" noValidate>
        <Input label="Loại chi phí" required list="expense-categories" placeholder="VD: Băng dính, quảng cáo Facebook" {...register('category')} error={errors.category?.message} />
        <datalist id="expense-categories">{options.map((c) => <option key={c} value={c} />)}</datalist>
        <Controller control={control} name="amount_vnd" render={({ field }) => <MoneyInput label="Số tiền đã thanh toán" required value={field.value} onChange={field.onChange} error={errors.amount_vnd?.message} />} />
        <Input label="Ngày chi" type="date" {...register('expense_date')} error={errors.expense_date?.message} />
        <Input label="Ghi chú" {...register('note')} />
        <p className="text-xs text-slate-500">Phí cân, ký gửi, ship kho về nhà và ship nội địa Trung Quốc nhập ở từng đơn nhập hàng, không nhập lại ở đây để tránh trừ hai lần.</p>
      </form>
    </Modal>
  );
}
