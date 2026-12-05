import { AlertCircle, CheckCircle2, Cloud, Loader2 } from 'lucide-react';
import { useSync } from '@/hooks/useSync';

export function SaveIndicator() {
  const { state, message, retry } = useSync();
  if (state === 'idle') return <span className="hidden items-center gap-1 text-xs text-slate-400 md:flex"><Cloud className="h-4 w-4" aria-hidden />Đã đồng bộ</span>;
  if (state === 'saving') return <span className="flex items-center gap-1 text-xs text-brand-600" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /><span className="hidden sm:inline">Đang lưu…</span></span>;
  if (state === 'saved') return <span className="flex items-center gap-1 text-xs text-emerald-600" role="status"><CheckCircle2 className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Đã lưu</span></span>;
  return (
    <span className="flex items-center gap-1 text-xs text-red-600" role="alert" title={message ?? undefined}>
      <AlertCircle className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Lỗi đồng bộ</span>
      {retry && <button type="button" onClick={retry} className="ml-1 underline">Thử lại</button>}
    </span>
  );
}
