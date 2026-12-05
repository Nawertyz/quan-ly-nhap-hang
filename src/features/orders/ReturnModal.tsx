import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useAction } from '@/hooks/useAction';
import { formatVND } from '@/lib/currency';
import { returnItems } from './orders.service';
import type { SalesOrder } from '@/types';

/** Trả hàng một phần cho đơn đã giao: chọn số lượng khách trả lại từng dòng. */
export function ReturnModal({ order, open, onClose, onDone }: { order: SalesOrder; open: boolean; onClose: () => void; onDone: () => void }) {
  const run = useAction();
  const items = order.sales_order_items ?? [];
  const [qty, setQty] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const lines = items.map((i) => ({ item: i, left: i.quantity - (i.returned_quantity ?? 0), q: qty[i.id] ?? 0 }));
  const refundValue = lines.reduce((s, l) => s + l.q * l.item.selling_price_vnd, 0);
  const picked = lines.filter((l) => l.q > 0);
  const invalid = lines.some((l) => l.q < 0 || l.q > l.left || !Number.isInteger(l.q));

  const submit = async () => {
    setBusy(true);
    const r = await run(() => returnItems(order.id, picked.map((l) => ({ item_id: l.item.id, quantity: l.q })), note.trim()), 'Đã ghi nhận trả hàng, tồn kho đã được hoàn lại');
    setBusy(false);
    if (r.ok) { setQty({}); setNote(''); onDone(); }
  };

  return (
    <Modal open={open} title={`Trả hàng – đơn ${order.order_code}`} onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Đóng</Button>
        <Button loading={busy} disabled={picked.length === 0 || invalid} onClick={() => void submit()}>Xác nhận trả hàng</Button>
      </>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-600">Nhập số lượng khách trả lại. Hàng được cộng lại vào kho theo giá vốn lúc bán, tiền hàng của đơn giảm tương ứng. Nếu khách đã trả dư, hệ thống hiện khoản cần hoàn; bạn ghi giao dịch hoàn tiền ở phần Thanh toán.</p>
        {lines.map(({ item, left, q }) => (
          <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{item.product_name_snapshot}</p>
              <p className="text-xs text-slate-500">Còn có thể trả: {left} · {formatVND(item.selling_price_vnd)}/cái</p>
            </div>
            <input type="number" inputMode="numeric" min={0} max={left} disabled={left === 0} aria-label={`Số lượng trả ${item.product_name_snapshot}`}
              className="field w-20 text-right" value={q || ''} placeholder="0"
              onChange={(e) => setQty((p) => ({ ...p, [item.id]: e.target.value === '' ? 0 : Number(e.target.value) }))} />
          </div>
        ))}
        <Input label="Lý do (tùy chọn)" value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="text-sm font-semibold">Tiền hàng giảm: {formatVND(refundValue)}</p>
        {invalid && <p role="alert" className="text-sm text-red-600">Số lượng trả không hợp lệ.</p>}
      </div>
    </Modal>
  );
}
