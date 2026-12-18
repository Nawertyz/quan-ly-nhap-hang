import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/StatusBadge';
import { Modal } from '@/components/ui/Modal';
import { formatKg, formatVND } from '@/lib/currency';
import { formatDate } from '@/lib/date';
import type { ImportCostRow } from './buildReport';

const NOT_UPDATED = <span className="text-amber-600">Chưa cập nhật</span>;

/** Danh sách mã vận đơn (đơn nhập) trong kỳ báo cáo: số cân, tiền cân, ship kho về VN. */
export function ImportCostModal({ open, onClose, rows, rangeLabel }: { open: boolean; onClose: () => void; rows: ImportCostRow[]; rangeLabel: string }) {
  const totalKg = rows.reduce((a, r) => a + r.weightKg, 0);
  const totalFee = rows.reduce((a, r) => a + (r.consignmentVnd ?? 0), 0);
  const totalHome = rows.reduce((a, r) => a + (r.warehouseToHomeVnd ?? 0), 0);
  return (
    <Modal open={open} onClose={onClose} title="Chi phí nhập hàng theo mã vận đơn" size="lg">
      <p className="mb-3 text-xs text-stone-500">Các đơn nhập đặt trong {rangeLabel} (không gồm đơn đã hủy). Số tiền khớp với phần Chi phí nhập hàng của báo cáo.</p>
      {rows.length === 0 ? <p className="py-6 text-center text-sm text-stone-500">Không có đơn nhập trong kỳ.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-xs uppercase text-stone-500">
                <th className="py-2 pr-3">Mã vận đơn</th><th className="py-2 pr-3">Ngày đặt</th><th className="py-2 pr-3">Số cân</th>
                <th className="py-2 pr-3">Tiền cân</th><th className="py-2 pr-3">Ship về VN</th><th className="py-2">Tổng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3 font-semibold"><Link to={`/imports/${r.id}`} className="text-brand-700 hover:underline">{r.code}</Link>{r.status !== 'received' && <Badge tone="gray">{r.status === 'shipping' ? 'Đang giao' : 'Đã đặt'}</Badge>}</td>
                  <td className="py-2 pr-3">{formatDate(r.orderedAt)}</td>
                  <td className="py-2 pr-3 tabular-nums">{r.weightKg > 0 ? `${formatKg(r.weightKg)} kg` : '—'}</td>
                  <td className="py-2 pr-3 tabular-nums">{r.consignmentVnd == null ? NOT_UPDATED : formatVND(r.consignmentVnd)}</td>
                  <td className="py-2 pr-3 tabular-nums">{r.warehouseToHomeVnd == null ? NOT_UPDATED : formatVND(r.warehouseToHomeVnd)}</td>
                  <td className="py-2 tabular-nums font-medium">{formatVND((r.consignmentVnd ?? 0) + (r.warehouseToHomeVnd ?? 0))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-stone-200 font-bold">
                <td className="py-2 pr-3" colSpan={2}>Tổng ({rows.length} đơn)</td>
                <td className="py-2 pr-3 tabular-nums">{formatKg(totalKg)} kg</td>
                <td className="py-2 pr-3 tabular-nums">{formatVND(totalFee)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatVND(totalHome)}</td>
                <td className="py-2 tabular-nums">{formatVND(totalFee + totalHome)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Modal>
  );
}
