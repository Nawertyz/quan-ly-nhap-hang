import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { signOut as doSignOut } from './auth.service';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  /** true khi phiên đăng nhập bị hết hạn / bị thu hồi ngoài ý muốn. */
  sessionExpired: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setExpired] = useState(false);
  const [manualOut, setManualOut] = useState(false);

  useEffect(() => {
    let live = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (live) { setSession(data.session); setLoading(false); }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'SIGNED_IN') { setExpired(false); setManualOut(false); }
      if (event === 'SIGNED_OUT') setExpired(true);
    });
    return () => { live = false; sub.subscription.unsubscribe(); };
  }, []);

  const signOut = useCallback(async () => { setManualOut(true); await doSignOut(); }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ session, user: session?.user ?? null, loading, sessionExpired: sessionExpired && !manualOut, signOut }),
    [session, loading, sessionExpired, manualOut, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải nằm trong AuthProvider');
  return ctx;
}
