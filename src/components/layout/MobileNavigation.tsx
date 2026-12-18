import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { LogOut, MoreHorizontal } from 'lucide-react';
import clsx from 'clsx';
import { NAV_ITEMS } from './nav';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/features/auth/AuthProvider';

const PRIMARY = NAV_ITEMS.slice(0, 4);
const MORE = NAV_ITEMS.slice(4);

export function MobileNavigation() {
  const [open, setOpen] = useState(false);
  const { signOut } = useAuth();
  const tab = 'flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium';

  return (
    <>
      <nav aria-label="Menu chính" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-stone-200 bg-white/95 pb-safe backdrop-blur lg:hidden">
        {PRIMARY.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => clsx(tab, isActive ? 'text-brand-700' : 'text-stone-500')}>
            <Icon className="h-5 w-5" aria-hidden /><span className="max-w-full truncate px-1">{label === 'Đơn khách mua' ? 'Đơn hàng' : label}</span>
          </NavLink>
        ))}
        <button type="button" onClick={() => setOpen(true)} className={clsx(tab, 'text-stone-500')} aria-haspopup="dialog">
          <MoreHorizontal className="h-5 w-5" aria-hidden />Thêm
        </button>
      </nav>
      <Modal open={open} title="Menu" onClose={() => setOpen(false)} size="sm">
        <div className="space-y-1">
          {MORE.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} onClick={() => setOpen(false)} className={({ isActive }) => clsx('flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-sm font-medium', isActive ? 'bg-brand-100 text-brand-800' : 'text-stone-700 hover:bg-stone-100')}>
              <Icon className="h-5 w-5" aria-hidden />{label}
            </NavLink>
          ))}
          <button type="button" onClick={() => void signOut()} className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-red-600 hover:bg-red-50">
            <LogOut className="h-5 w-5" aria-hidden />Đăng xuất
          </button>
        </div>
      </Modal>
    </>
  );
}
