import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';

const COLORS: Record<string, string> = { 'Đã tạo': '#f59e0b', 'Đang giao': '#38bdf8', 'Thành công': '#34c38f', 'Đã hủy': '#ef4444' };

export function OrderStatusChart({ data }: { data: Array<{ name: string; value: number }> }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Tỷ lệ đơn hàng theo trạng thái">
      {data.length === 0 ? (
        <div className="flex h-full items-center justify-center text-sm text-slate-500">Chưa có đơn hàng trong kỳ này.</div>
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={2}>
              {data.map((d) => <Cell key={d.name} fill={COLORS[d.name] ?? '#9d73ec'} />)}
            </Pie>
            <Tooltip formatter={(v) => `${v} đơn`} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
          </PieChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
