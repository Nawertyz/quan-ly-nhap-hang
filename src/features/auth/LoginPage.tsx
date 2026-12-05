import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { signIn } from './auth.service';
import { Banner, Logo } from '@/components/shared/Brand';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { toUserMessage } from '@/lib/errors';

export function LoginPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { from?: string; expired?: boolean } | null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && user) return <Navigate to={state?.from && state.from !== '/login' ? state.from : '/'} replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) { setError('Vui lòng nhập email và mật khẩu.'); return; }
    setBusy(true);
    try {
      await signIn(email, password);
      navigate(state?.from ?? '/', { replace: true });
    } catch (err) {
      setError(toUserMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-gradient-to-b from-pink-50 via-brand-50 to-white">
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-4 py-8">
        <div className="overflow-hidden rounded-3xl border border-pink-100 bg-white shadow-card">
          {/* Ảnh nền/banner gốc của Naw Store */}
          <Banner className="aspect-[1280/476]" />
          <div className="relative px-6 pb-8 pt-0 sm:px-10">
            <Logo className="-mt-14 h-28 w-28 border-4 border-white shadow-md" />
            <h1 className="mt-3 text-xl font-bold text-slate-900">Đăng nhập quản lý cửa hàng</h1>
            <p className="mt-1 text-sm text-slate-500">Tài khoản do quản trị viên cấp. Dùng được trên điện thoại và máy tính.</p>

            {state?.expired && (
              <p role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.
              </p>
            )}

            <form onSubmit={(e) => void onSubmit(e)} className="mt-5 space-y-4" noValidate>
              <Input label="Email" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <div className="relative">
                <Input label="Mật khẩu" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="pr-11" />
                <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} className="absolute bottom-0 right-0 flex h-11 w-11 items-center justify-center text-slate-400 hover:text-slate-600">
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <Button type="submit" loading={busy} className="w-full"><LogIn className="h-4 w-4" />Đăng nhập</Button>
            </form>
            <p className="mt-4 text-center text-xs text-slate-400">Quên mật khẩu? Liên hệ quản trị viên để được cấp lại.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
