import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import clsx from 'clsx';
import { EmptyState } from './EmptyState';
import { LoadingState, ErrorState } from './LoadingState';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  align?: 'left' | 'right' | 'center';
  /** Ẩn cột trên màn hình nhỏ để bảng gọn hơn (vẫn cuộn ngang được). */
  hideOnMobile?: boolean;
}

interface Props<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onRowClick?: (row: T) => void;
  pageSize?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
}

export function DataTable<T>({ columns, rows, rowKey, loading, error, onRetry, onRowClick, pageSize = 10, emptyTitle = 'Chưa có dữ liệu', emptyDescription, emptyAction }: Props<T>) {
  const [page, setPage] = useState(1);
  const total = rows?.length ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  useEffect(() => { setPage(1); }, [rows]);
  const slice = useMemo(() => (rows ?? []).slice((page - 1) * pageSize, page * pageSize), [rows, page, pageSize]);

  if (loading && !rows) return <LoadingState />;
  if (error && !rows) return <ErrorState message={error} onRetry={onRetry} />;
  if (!rows || rows.length === 0) return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />;

  return (
    <div>
      {/* Bảng rộng cuộn ngang bên trong vùng bảng, không làm tràn cả trang */}
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[640px] border-collapse">
          <thead className="border-b border-brand-100 bg-brand-50/60">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={clsx('th', c.align === 'right' && 'text-right', c.align === 'center' && 'text-center', c.hideOnMobile && 'hidden md:table-cell')}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-50">
            {slice.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(row); } : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                className={clsx(onRowClick && 'cursor-pointer hover:bg-brand-50/60 focus-visible:bg-brand-50')}
              >
                {columns.map((c) => (
                  <td key={c.key} className={clsx('td', c.align === 'right' && 'text-right tabular-nums', c.align === 'center' && 'text-center', c.hideOnMobile && 'hidden md:table-cell', c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-between border-t border-brand-100 px-3 py-2 text-sm text-slate-600">
          <span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} / {total}</span>
          <div className="flex items-center gap-1">
            <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Trang trước"><ChevronLeft className="h-4 w-4" /></button>
            <span className="px-2 tabular-nums">{page}/{pages}</span>
            <button type="button" className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Trang sau"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
