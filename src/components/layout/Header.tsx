import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, LogOut, Search, Settings } from 'lucide-react';
import { Logo } from '@/components/shared/Brand';
import { SaveIndicator } from '@/components/ui/SaveIndicator';
import { useAuth } from '@/features/auth/AuthProvider';
import { useStore } from '@/features/auth/StoreProvider';
import { useSignedUrl } from '@/hooks/useSignedUrl';
import { AVATAR_BUCKET } from '@/lib/storage';
import { useResource } from '@/hooks/useResource';
import { fetchNotifications } from '@/features/dashboard/notifications.service';

const SEARCHABLE = ['/imports', '/products', '/orders', '/customers'];

function useOutsideClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, close]);
  return ref;
}

export function Header() {
  const { user, signOut } = useAuth();
  const { profile, store } = useStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(false);
  const [bell, setBell] = useState(false);
  const avatar = useSignedUrl(AVATAR_BUCKET, profile?.avatar_url);
  const notif = useResource(() => fetchNotifications(store.id), [store.id]);
  const menuRef = useOutsideClose(menu, () => setMenu(false));
  const bellRef = useOutsideClose(bell, () => setBell(false));
  const name = profile?.display_name || user?.email?.split('@')[0] || 'Tài khoản';
  const count = (notif.data?.lowStock.length ?? 0) + (notif.data?.pendingOrders ? 1 : 0);

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    const base = SEARCHABLE.find((p) => pathname === p || pathname.startsWith(`${p}/`)) ?? '/orders';
    navigate(`${base}${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
  };

  return (
    <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-stone-200 bg-white/90 px-3 py-2 backdrop-blur sm:gap-3 sm:px-6">
      <div className="flex items-center gap-2 lg:hidden"><Logo className="h-9 w-9" /></div>
      <form onSubmit={onSearch} role="search" className="relative min-w-0 flex-1 sm:max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -transtone-y-1/2 text-stone-500" aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm đơn, sản phẩm, khách hàng…" aria-label="Tìm kiếm" className="field rounded-full bg-stone-100 pl-9" />
      </form>
      <div className="ml-auto flex items-center gap-1 sm:gap-3">
        <SaveIndicator />
        <div ref={bellRef} className="relative">
          <button type="button" onClick={() => setBell((v) => !v)} aria-label={`Thông báo${count ? `, ${count} mục` : ''}`} aria-expanded={bell} className="relative flex h-11 w-11 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100">
            <Bell className="h-5 w-5" />
            {count > 0 && <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-brand-600 ring-2 ring-white" />}
          </button>
          {bell && (
            <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-stone-200 bg-white p-3 shadow-xl">
              <p className="mb-2 text-sm font-bold">Thông báo</p>
              {notif.loading && !notif.data ? <p className="text-sm text-stone-500">Đang tải…</p> : count === 0 ? <p className="text-sm text-stone-500">Không có thông báo mới.</p> : (
                <ul className="space-y-2 text-sm">
                  {notif.data && notif.data.pendingOrders > 0 && (
                    <li><button type="button" className="w-full text-left text-stone-700 hover:underline" onClick={() => { setBell(false); navigate('/orders?status=pending'); }}>
                      <span className="font-semibold text-amber-600">{notif.data.pendingOrders}</span> đơn chưa giao</button></li>
                  )}
                  {notif.data?.lowStock.map((p) => (
                    <li key={p.id}><button type="button" className="w-full text-left text-stone-700 hover:underline" onClick={() => { setBell(false); navigate(`/products?q=${encodeURIComponent(p.sku)}`); }}>
                      <span className="font-semibold text-red-600">Sắp hết:</span> {p.name} (còn {p.stock_quantity})</button></li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        <div ref={menuRef} className="relative">
          <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu} className="flex min-h-[44px] items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-stone-100">
            {avatar ? <img src={avatar} alt="" className="h-9 w-9 rounded-full object-cover" /> : <Logo className="h-9 w-9" />}
            <span className="hidden max-w-[10rem] truncate text-sm font-semibold text-stone-800 md:block">{name}</span>
            <ChevronDown className="hidden h-4 w-4 text-stone-500 md:block" aria-hidden />
          </button>
          {menu && (
            <div role="menu" className="absolute right-0 mt-2 w-56 rounded-xl border border-stone-200 bg-white p-1 shadow-xl">
              <div className="border-b border-stone-200 px-3 py-2"><p className="truncate text-sm font-semibold">{name}</p><p className="truncate text-xs text-stone-500">{user?.email}</p></div>
              <button role="menuitem" type="button" onClick={() => { setMenu(false); navigate('/settings'); }} className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-sm hover:bg-stone-100"><Settings className="h-4 w-4" />Cài đặt tài khoản</button>
              <button role="menuitem" type="button" onClick={() => void signOut()} className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-sm text-red-600 hover:bg-red-50"><LogOut className="h-4 w-4" />Đăng xuất</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
