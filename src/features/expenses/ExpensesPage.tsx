import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/LoadingState';
import { useStore } from '@/features/auth/StoreProvider';
import { RangeFilter } from '@/features/reports/RangeFilter';
import { groupExpenses } from '@/features/reports/buildReport';
import { deleteExpense, listExpenses } from '@/features/reports/reports.service';
import { useAction } from '@/hooks/useAction';
import { useResource } from '@/hooks/useResource';
import { formatNumber, formatVND } from '@/lib/currency';
import { formatDate, rangeFor, todayStore, type DateRange } from '@/lib/date';
import type { Expense } from '@/types';
import { ExpenseModal } from './ExpenseModal';

export default function ExpensesPage() {
  const { store, canWrite, isOwner } = useStore();
  const run = useAction();
  const [range, setRange] = useState<DateRange>(() => rangeFor('month', todayStore()));
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const res = useResource(() => listExpenses(store.id, range), [store.id, range.from, range.to]);
  const rows = useMemo(() => res.data ?? [], [res.data]);
  const groups = useMemo(() => groupExpenses(rows), [rows]);
  const total = rows.reduce((a, e) => a + e.amount_vnd, 0);

  const cols: Column<Expense>[] = [
    { key: 'd', header: 'Ngày', cell: (e) => formatDate(e.expense_date) },
    { key: 'c', header: 'Loại chi phí', cell: (e) => e.category },
    { key: 'a', header: 'Số tiền', align: 'right', cell: (e) => formatVND(e.amount_vnd) },
    { key: 'n', header: 'Ghi chú', cell: (e) => e.note ?? '—', hideOnMobile: true },
    ...(canWrite ? [{
      key: 'x', header: '', align: 'right' as const,
      cell: (e: Expense) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => setEditing(e)} aria-label={`Sửa chi phí ${e.category}`}><Pencil className="h-4 w-4" /></Button>
          {isOwner && <Button variant="ghost" size="sm" onClick={() => setDeleting(e)} aria-label={`Xóa chi phí ${e.category}`}><Trash2 className="h-4 w-4" /></Button>}
        </div>
      ),
    }] : []),
  ];

  return (
    <PageContainer>
      <PageHeader title="Chi phí" subtitle="Chi phí vận hành shop (đóng gói, in ấn, quảng cáo...). Tự động trừ vào lợi nhuận ở trang Báo cáo, mỗi khoản chỉ trừ một lần."
        actions={canWrite ? <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" />Thêm chi phí</Button> : undefined} />
      <div className="mb-4"><RangeFilter onChange={setRange} /></div>
      {res.error && !res.data ? <Card><ErrorState message={res.error} onRetry={res.reload} /></Card> : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card><p className="text-xs text-slate-500">Tổng chi phí trong kỳ</p><p className="text-xl font-bold tabular-nums text-red-600">{formatVND(total)}</p></Card>
            <Card><p className="text-xs text-slate-500">Số khoản chi</p><p className="text-xl font-bold tabular-nums">{formatNumber(rows.length)}</p></Card>
            <Card><p className="text-xs text-slate-500">Loại chi nhiều nhất</p><p className="truncate text-xl font-bold">{groups[0]?.category ?? '—'}</p></Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Thống kê theo loại" className="lg:col-span-1">
              {groups.length === 0 ? <p className="py-4 text-center text-sm text-slate-500">Chưa có chi phí trong kỳ.</p> : (
                <ul className="space-y-2 text-sm">
                  {groups.map((g) => (
                    <li key={g.category}>
                      <div className="flex justify-between gap-2"><span className="min-w-0 truncate">{g.category} <span className="text-xs text-slate-500">({g.count})</span></span><b className="tabular-nums">{formatVND(g.total)}</b></div>
                      <div className="mt-1 h-1.5 rounded-full bg-brand-50"><div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${total > 0 ? Math.max(2, Math.round((g.total / total) * 100)) : 0}%` }} /></div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Danh sách chi phí" padded={false} className="lg:col-span-2">
              <DataTable columns={cols} rows={res.data} rowKey={(e) => e.id} loading={res.loading} error={res.error} onRetry={res.reload} pageSize={10} emptyTitle="Chưa có chi phí trong kỳ" />
            </Card>
          </div>
        </div>
      )}
      <ConfirmDialog open={deleting !== null} danger loading={deletingBusy} title="Xóa chi phí?" confirmLabel="Xóa" onCancel={() => setDeleting(null)}
        onConfirm={() => { const e = deleting; if (!e) return; void (async () => { setDeletingBusy(true); const r = await run(() => deleteExpense(e.id), 'Đã xóa chi phí'); setDeletingBusy(false); if (r.ok) { setDeleting(null); res.reload(); } })(); }}>
        {deleting ? `${deleting.category} · ${formatVND(deleting.amount_vnd)} · ${formatDate(deleting.expense_date)}. Lợi nhuận trong kỳ sẽ được tính lại.` : null}
      </ConfirmDialog>
      {editing && <ExpenseModal expense={editing === 'new' ? undefined : editing} extraCategories={groups.map((g) => g.category)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); res.reload(); }} />}
    </PageContainer>
  );
}
