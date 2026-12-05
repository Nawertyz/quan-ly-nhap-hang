import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatVND } from '@/lib/currency';
import type { SeriesPoint } from '@/features/reports/buildReport';

const compact = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}tr` : Math.abs(n) >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));

export function RevenueChart({ data }: { data: SeriesPoint[] }) {
  const empty = data.every((d) => d.revenue === 0 && d.profit === 0);
  return (
    <div className="h-64 w-full" role="img" aria-label="Biểu đồ doanh thu và lợi nhuận theo thời gian">
      {empty ? (
        <div className="flex h-full items-center justify-center text-sm text-slate-500">Chưa có đơn giao thành công trong kỳ này.</div>
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#ece4ff" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
            <YAxis tick={{ fontSize: 11 }} tickFormatter={compact} width={44} />
            <Tooltip formatter={(v) => formatVND(Number(v))} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="revenue" name="Doanh thu" fill="#9d73ec" radius={[4, 4, 0, 0]} />
            <Bar dataKey="profit" name="Lợi nhuận" fill="#34c38f" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
