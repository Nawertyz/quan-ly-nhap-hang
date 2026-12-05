import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/Card';
import { formatVND } from '@/lib/currency';
import type { AttentionItem } from './attention';

function Group({ title, items, tone }: { title: string; items: AttentionItem[]; tone: string }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className={`mb-1 text-sm font-semibold ${tone}`}>{title} ({items.length})</p>
      <ul className="space-y-1">
        {items.slice(0, 5).map(({ order, amount }) => (
          <li key={order.id} className="flex items-center justify-between gap-2 text-sm">
            <Link to={`/orders/${order.id}`} className="min-w-0 truncate text-brand-700 hover:underline">{order.order_code} · {order.customers?.name ?? '—'}</Link>
            <span className="shrink-0 tabular-nums">{formatVND(amount)}</span>
          </li>
        ))}
        {items.length > 5 && <li className="text-xs text-slate-500">và {items.length - 5} đơn khác…</li>}
      </ul>
    </div>
  );
}

export function AttentionCard({ debt, refund, stale }: { debt: AttentionItem[]; refund: AttentionItem[]; stale: AttentionItem[] }) {
  const total = debt.length + refund.length + stale.length;
  return (
    <Card title="Cần chú ý">
      {total === 0 ? <p className="py-2 text-sm text-slate-500">Không có đơn nào cần xử lý. 🎉</p> : (
        <div className="space-y-4">
          <Group title="Khách còn nợ" items={debt} tone="text-red-600" />
          <Group title="Cần hoàn tiền cho khách" items={refund} tone="text-amber-700" />
          <Group title="Đơn chưa giao quá 7 ngày" items={stale} tone="text-slate-700" />
        </div>
      )}
    </Card>
  );
}
