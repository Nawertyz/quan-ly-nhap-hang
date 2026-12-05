import { Boxes, CircleDollarSign, PackageCheck, PackageX, ShoppingBag, Timer, TrendingUp, Wallet } from 'lucide-react';
import { StatCard } from '@/components/ui/Card';
import { formatNumber, formatVND } from '@/lib/currency';
import type { ReportResult } from '@/features/reports/buildReport';

export function SummaryCards({ month, today }: { month: ReportResult; today: ReportResult }) {
  const s = month.summary;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Doanh thu hôm nay" value={formatVND(today.summary.totalRevenue)} icon={<CircleDollarSign className="h-5 w-5" />} />
      <StatCard label="Doanh thu tháng này" value={formatVND(s.totalRevenue)} tone="purple" icon={<CircleDollarSign className="h-5 w-5" />} />
      <StatCard label="Lợi nhuận đã xác định" value={formatVND(s.netProfit)} tone={s.netProfit >= 0 ? 'green' : 'red'} hint="Đơn đã giao, sau chi phí" icon={<TrendingUp className="h-5 w-5" />} />
      <StatCard label="Lợi nhuận tạm tính" value={formatVND(s.provisionalProfit)} tone="orange" hint="Đơn chưa giao, theo giá vốn hiện tại" icon={<Timer className="h-5 w-5" />} />
      <StatCard label="Đơn khách mua (tháng)" value={formatNumber(month.counts.createdInRange)} icon={<ShoppingBag className="h-5 w-5" />} />
      <StatCard label="Đơn chưa giao" value={formatNumber(month.counts.pendingNow)} tone="orange" icon={<Timer className="h-5 w-5" />} />
      <StatCard label="Đơn giao thành công" value={formatNumber(month.counts.deliveredInRange)} tone="green" icon={<PackageCheck className="h-5 w-5" />} />
      <StatCard label="Đơn đã hủy" value={formatNumber(month.counts.cancelledInRange)} tone="red" icon={<PackageX className="h-5 w-5" />} />
      <StatCard label="Sản phẩm tồn kho" value={formatNumber(month.inventory.units)} icon={<Boxes className="h-5 w-5" />} />
      <StatCard label="Giá trị tồn kho" value={formatVND(month.inventory.value)} hint="Giá vốn bình quân gia quyền" icon={<Wallet className="h-5 w-5" />} />
      <StatCard label="Công nợ khách hàng" value={formatVND(s.receivables)} tone={s.receivables > 0 ? 'orange' : 'default'} icon={<Wallet className="h-5 w-5" />} />
      <StatCard label="Tiền đã thu (tháng)" value={formatVND(month.collected)} tone="green" icon={<CircleDollarSign className="h-5 w-5" />} />
    </div>
  );
}
