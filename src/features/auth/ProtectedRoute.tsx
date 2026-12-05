import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { StoreProvider } from './StoreProvider';
import { LoadingState } from '@/components/ui/LoadingState';

/** Người chưa đăng nhập bị chuyển về /login. Bảo vệ thật sự nằm ở RLS của database. */
export function ProtectedRoute() {
  const { user, loading, sessionExpired } = useAuth();
  const location = useLocation();
  if (loading) return <div className="min-h-dvh bg-brand-50 pt-24"><LoadingState /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search, expired: sessionExpired }} />;
  return <StoreProvider><Outlet /></StoreProvider>;
}
