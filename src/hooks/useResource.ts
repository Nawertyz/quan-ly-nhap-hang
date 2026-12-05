import { useCallback, useEffect, useRef, useState } from 'react';
import { toUserMessage } from '@/lib/errors';
import { onRemoteChange } from '@/lib/realtime';

export interface Resource<T> {
  data: T | undefined;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** Tải dữ liệu từ Supabase. Tự tải lại khi quay lại tab (để đồng bộ giữa các thiết bị). */
export function useResource<T>(fetcher: () => Promise<T>, deps: unknown[], refetchOnFocus = true): Resource<T> {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const seq = useRef(0);

  const run = useCallback((silent: boolean) => {
    const id = ++seq.current;
    if (!silent) setLoading(true);
    fetcherRef.current()
      .then((d) => { if (id === seq.current) { setData(d); setError(null); } })
      .catch((e: unknown) => { if (id === seq.current) setError(toUserMessage(e)); })
      .finally(() => { if (id === seq.current) setLoading(false); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  // seq là bộ đếm (không phải DOM node): tăng khi hủy để bỏ qua kết quả cũ
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { run(false); return () => { seq.current++; }; }, [run]);

  useEffect(() => {
    if (!refetchOnFocus) return;
    const onVisible = () => { if (document.visibilityState === 'visible') run(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [run, refetchOnFocus]);

  useEffect(() => {
    if (!refetchOnFocus) return;
    return onRemoteChange(() => run(true));
  }, [run, refetchOnFocus]);

  return { data, loading, error, reload: () => run(false) };
}
