import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { startRealtime } from '@/lib/realtime';
import type { Profile, Role, Store } from '@/types';
import { toUserMessage } from '@/lib/errors';
import { useAuth } from './AuthProvider';
import { fetchMembership, fetchProfile } from './auth.service';
import { LoadingState, ErrorState } from '@/components/ui/LoadingState';
import { Logo } from '@/components/shared/Brand';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase';

interface StoreContextValue {
  store: Store;
  role: Role;
  profile: Profile | null;
  canWrite: boolean;
  isOwner: boolean;
  refresh: () => Promise<void>;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const [store, setStore] = useState<Store | null>(null);
  const [role, setRole] = useState<Role>('viewer');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const [m, p] = await Promise.all([fetchMembership(user.id), fetchProfile(user.id)]);
      setStore(m?.store ?? null);
      setRole(m?.role ?? 'viewer');
      setProfile(p);
      setError(null);
    } catch (e) {
      setError(toUserMessage(e));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const storeId = store?.id;
  useEffect(() => (storeId ? startRealtime(storeId) : undefined), [storeId]);

  const value = useMemo<StoreContextValue | null>(
    () => (store ? { store, role, profile, canWrite: role !== 'viewer', isOwner: role === 'owner', refresh: load } : null),
    [store, role, profile, load],
  );

  if (loading) return <div className="min-h-dvh bg-brand-50 pt-24"><LoadingState label="Đang tải cửa hàng…" /></div>;
  if (error) return <div className="min-h-dvh bg-brand-50 pt-24"><ErrorState message={error} onRetry={() => { setLoading(true); void load(); }} /></div>;
  if (!value) {
    const create = async () => {
      setCreating(true);
      const { error: e } = await supabase.rpc('create_first_store', { p_name: 'Naw Store' });
      setCreating(false);
      if (e) { setCreateError(toUserMessage(e)); return; }
      setLoading(true);
      await load();
    };
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-brand-50 px-6 text-center">
        <Logo className="h-24 w-24" />
        <h1 className="text-lg font-bold">Chưa có cửa hàng cho tài khoản này</h1>
        <p className="max-w-sm text-sm text-slate-600">Nếu đây là lần đầu bạn dùng hệ thống, bấm nút dưới để tạo cửa hàng Naw Store và trở thành chủ cửa hàng. Nếu hệ thống đã có cửa hàng, hãy nhờ chủ cửa hàng cấp quyền cho bạn.</p>
        {createError && <p role="alert" className="max-w-sm rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{createError}</p>}
        <div className="flex gap-2">
          <Button loading={creating} onClick={() => void create()}>Tạo cửa hàng Naw Store</Button>
          <Button variant="secondary" onClick={() => void signOut()}>Đăng xuất</Button>
        </div>
      </div>
    );
  }
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore phải nằm trong StoreProvider');
  return ctx;
}
