import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onSessionExpired } from '@/lib/api';
import { currentUser, signIn as doSignIn, signOut as doSignOut, type SessionUser } from './auth.service';

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  /** true khi phiên đăng nhập bị hết hạn / bị thu hồi ngoài ý muốn. */
  sessionExpired: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Phiên đăng nhập nằm trong cookie HttpOnly do máy chủ quản lý; ở đây chỉ giữ thông tin người dùng. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setExpired] = useState(false);

  useEffect(() => {
    let live = true;
    currentUser()
      .then((u) => { if (live) setUser(u); })
      .catch(() => { if (live) setUser(null); })
      .finally(() => { if (live) setLoading(false); });
    const off = onSessionExpired(() => { setUser(null); setExpired(true); });
    return () => { live = false; off(); };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const u = await doSignIn(email, password);
    setExpired(false);
    setUser(u);
  }, []);

  const signOut = useCallback(async () => {
    await doSignOut();
    setExpired(false);
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(() => ({ user, loading, sessionExpired, signIn, signOut }), [user, loading, sessionExpired, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải nằm trong AuthProvider');
  return ctx;
}
