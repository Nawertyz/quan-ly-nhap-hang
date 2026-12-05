import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

export type SyncState = 'idle' | 'saving' | 'saved' | 'error';

interface SyncContextValue {
  state: SyncState;
  message: string | null;
  /** Bọc một thao tác ghi: chỉ báo "đã lưu" sau khi database xác nhận thành công. */
  track: <T>(op: () => Promise<T>) => Promise<T>;
  retry: (() => void) | null;
}

const SyncContext = createContext<SyncContextValue | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SyncState>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const pending = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const track = useCallback(async <T,>(op: () => Promise<T>): Promise<T> => {
    pending.current++;
    clearTimeout(timer.current);
    setState('saving');
    setRetry(null);
    try {
      const result = await op();
      pending.current--;
      if (pending.current === 0) {
        setState('saved');
        setMessage(null);
        timer.current = setTimeout(() => setState('idle'), 3000);
      }
      return result;
    } catch (e) {
      pending.current--;
      setState('error');
      setMessage(e instanceof Error ? e.message : 'Lỗi đồng bộ');
      setRetry(() => () => { void track(op).catch(() => undefined); });
      throw e;
    }
  }, []);

  const value = useMemo(() => ({ state, message, track, retry }), [state, message, track, retry]);
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync phải nằm trong SyncProvider');
  return ctx;
}
