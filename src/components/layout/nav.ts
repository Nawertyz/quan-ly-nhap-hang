import { BarChart3, LayoutDashboard, PackageSearch, Settings, ShoppingBag, Truck, Users, Wallet, type LucideIcon } from 'lucide-react';

export interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean }

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Tổng quan', icon: LayoutDashboard, end: true },
  { to: '/imports', label: 'Nhập hàng', icon: Truck },
  { to: '/products', label: 'Sản phẩm', icon: PackageSearch },
  { to: '/orders', label: 'Đơn khách mua', icon: ShoppingBag },
  { to: '/customers', label: 'Khách hàng', icon: Users },
  { to: '/expenses', label: 'Chi phí', icon: Wallet },
  { to: '/reports', label: 'Báo cáo', icon: BarChart3 },
  { to: '/settings', label: 'Cài đặt', icon: Settings },
];
