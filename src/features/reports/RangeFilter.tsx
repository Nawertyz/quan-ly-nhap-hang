import { useState } from 'react';
import clsx from 'clsx';
import { rangeFor, todayStore, type DateRange, type RangePreset } from '@/lib/date';

const PRESETS: Array<{ id: RangePreset; label: string }> = [
  { id: 'day', label: 'Ngày' },
  { id: 'month', label: 'Tháng' },
  { id: 'year', label: 'Năm' },
  { id: 'custom', label: 'Tùy chọn' },
];

/** Bộ lọc ngày / tháng / năm / khoảng tùy chọn. Trả về DateRange (gồm cả hai đầu) theo giờ Việt Nam. */
export function RangeFilter({ onChange, initial = 'month' }: { onChange: (r: DateRange) => void; initial?: RangePreset }) {
  const [preset, setPreset] = useState<RangePreset>(initial);
  const [anchor, setAnchor] = useState(todayStore());
  const [custom, setCustom] = useState<DateRange>({ from: todayStore().slice(0, 8) + '01', to: todayStore() });

  const emit = (p: RangePreset, a: string, c: DateRange) => onChange(rangeFor(p, a, c));
  const year = anchor.slice(0, 4);

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div role="group" aria-label="Kiểu khoảng thời gian" className="inline-flex rounded-xl border border-stone-300 bg-white p-0.5">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={preset === p.id}
            onClick={() => { setPreset(p.id); emit(p.id, anchor, custom); }}
            className={clsx('min-h-[40px] flex-1 rounded-[10px] px-3 text-sm font-medium', preset === p.id ? 'bg-brand-600 text-white' : 'text-stone-600 hover:bg-stone-100')}
          >
            {p.label}
          </button>
        ))}
      </div>
      {preset === 'day' && (
        <input type="date" aria-label="Chọn ngày" className="field sm:w-44" value={anchor} onChange={(e) => { if (e.target.value) { setAnchor(e.target.value); emit('day', e.target.value, custom); } }} />
      )}
      {preset === 'month' && (
        <input type="month" aria-label="Chọn tháng" className="field sm:w-44" value={anchor.slice(0, 7)} onChange={(e) => { if (e.target.value) { const a = `${e.target.value}-01`; setAnchor(a); emit('month', a, custom); } }} />
      )}
      {preset === 'year' && (
        <input type="number" aria-label="Chọn năm" min={2000} max={2100} className="field sm:w-32" value={year} onChange={(e) => { const y = e.target.value; if (/^\d{4}$/.test(y)) { const a = `${y}-01-01`; setAnchor(a); emit('year', a, custom); } }} />
      )}
      {preset === 'custom' && (
        <div className="flex items-center gap-2">
          <input type="date" aria-label="Từ ngày" className="field" value={custom.from} max={custom.to} onChange={(e) => { if (e.target.value) { const c = { ...custom, from: e.target.value }; setCustom(c); emit('custom', anchor, c); } }} />
          <span className="text-stone-500">–</span>
          <input type="date" aria-label="Đến ngày" className="field" value={custom.to} min={custom.from} onChange={(e) => { if (e.target.value) { const c = { ...custom, to: e.target.value }; setCustom(c); emit('custom', anchor, c); } }} />
        </div>
      )}
    </div>
  );
}
