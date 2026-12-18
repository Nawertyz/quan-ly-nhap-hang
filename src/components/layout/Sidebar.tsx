import { NavLink } from 'react-router-dom';
import clsx from 'clsx';
import { NAV_ITEMS } from './nav';
import { Logo } from '@/components/shared/Brand';
import { useStore } from '@/features/auth/StoreProvider';

export function Sidebar() {
  const { store } = useStore();
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-stone-200 bg-white lg:flex">
      <div className="flex items-center gap-3 border-b border-stone-200 px-5 py-4">
        <Logo className="h-16 w-16 shadow-sm" />
        <div className="min-w-0">
          <p className="truncate text-base font-bold text-stone-900">{store.name}</p>
          <p className="text-xs text-stone-500">Quản lý cửa hàng</p>
        </div>
      </div>
      <nav aria-label="Menu chính" className="flex-1 space-y-1 overflow-y-auto p-3">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              clsx('flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors',
                isActive ? 'bg-brand-100 text-brand-800' : 'text-stone-600 hover:bg-stone-100')}
          >
            <Icon className="h-5 w-5" aria-hidden />{label}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
