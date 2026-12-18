/** Kiểu dữ liệu API (khớp schema D1 trong worker/migrations, cùng tên trường với schema PostgreSQL cũ). */

export type Role = 'owner' | 'staff' | 'viewer';
export type DeliveryMethod = 'self' | 'ghn' | 'ghtk' | 'shopee_express' | 'other' | 'pickup';
/** Đã tạo (pending) → Đang giao (shipping) → Thành công (delivered) hoặc Đã hủy (cancelled). Việc đã gửi hàng hay chưa lưu ở shipped_at. */
export type DeliveryStatus = 'pending' | 'shipping' | 'delivered' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'partial' | 'paid' | 'overpaid' | 'refund_due' | 'refunded';
export type PaymentKind = 'payment' | 'refund' | 'forfeit';
export type PaymentMethod = 'cash' | 'transfer' | 'other';
export type ImportStatus = 'ordered' | 'shipping' | 'received' | 'cancelled';
export type MovementType = 'import' | 'sale' | 'return' | 'adjustment';

export interface Store {
  id: string;
  name: string;
  is_demo: boolean;
  costing_method: 'weighted_average';
  default_low_stock_threshold: number;
  allow_oversell: boolean;
  /** Công tắc cho phép chủ cửa hàng xóa đơn nhập (mặc định tắt). */
  allow_delete_imports: boolean;
}

export interface Profile {
  id: string;
  display_name: string;
  avatar_url: string | null;
}

export interface Product {
  id: string;
  store_id: string;
  sku: string;
  name: string;
  category: string | null;
  image_url: string | null;
  reference_price_cny: number | null;
  reference_rate_vnd_per_cny: number | null;
  avg_cost_vnd: number;
  selling_price_vnd: number;
  stock_quantity: number;
  low_stock_threshold: number;
  is_active: boolean;
  version: number;
}

export interface ProductCategory {
  id: string;
  store_id: string;
  name: string;
}

export interface Customer {
  id: string;
  store_id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  version: number;
}

export interface ImportItem {
  id: string;
  import_order_id: string;
  product_id: string;
  product_name_snapshot: string;
  sku_snapshot: string;
  variant: string | null;
  quantity: number;
  unit_price_cny: number;
  unit_cost_vnd: number | null;
  /** Cân nặng MỖI CÁI (kg), dùng tính phí cân vào giá vốn */
  weight_kg: number;
}

export interface ImportOrder {
  id: string;
  store_id: string;
  import_code: string;
  supplier_name: string | null;
  ordered_at: string;
  exchange_rate_vnd_per_cny: number;
  domestic_shipping_cny: number;
  consignment_shipping_vnd: number | null;
  /** Giá cân / 1 kg (VND) của đơn; null = chưa nhập */
  consignment_per_kg_vnd: number | null;
  /** Tổng cân thực tế của cả đơn (kg); null = chưa nhập */
  total_weight_kg?: number | null;
  warehouse_to_home_shipping_vnd: number | null;
  status: ImportStatus;
  received_at: string | null;
  notes: string | null;
  version: number;
  import_order_items?: ImportItem[];
}

export interface SalesItem {
  id: string;
  sales_order_id: string;
  product_id: string;
  product_name_snapshot: string;
  sku_snapshot: string;
  quantity: number;
  selling_price_vnd: number;
  unit_cost_vnd_snapshot: number | null;
  returned_quantity: number;
}

export interface Payment {
  id: string;
  sales_order_id: string;
  kind: PaymentKind;
  is_deposit: boolean;
  amount_vnd: number;
  payment_method: PaymentMethod;
  payment_date: string;
  note: string | null;
  created_at: string;
}

export interface SalesOrder {
  id: string;
  store_id: string;
  order_code: string;
  customer_id: string | null;
  order_date: string;
  delivery_method: DeliveryMethod;
  carrier_name: string | null;
  tracking_number: string | null;
  customer_shipping_fee_vnd: number;
  actual_shipping_cost_vnd: number | null;
  deposit_amount_vnd: number;
  payment_status: PaymentStatus;
  delivery_status: DeliveryStatus;
  delivered_at: string | null;
  /** Thời điểm gửi hàng; null = chưa gửi. Đang giao / đã giao luôn có giá trị. */
  shipped_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  notes: string | null;
  version: number;
  customers?: Pick<Customer, 'id' | 'name' | 'phone' | 'address'> | null;
  sales_order_items?: SalesItem[];
  payments?: Payment[];
}

export interface Expense {
  id: string;
  store_id: string;
  category: string;
  amount_vnd: number;
  expense_date: string;
  related_import_order_id: string | null;
  related_sales_order_id: string | null;
  note: string | null;
}

export interface StockMovement {
  id: string;
  product_id: string;
  movement_type: MovementType;
  quantity_delta: number;
  stock_after: number;
  note: string | null;
  created_at: string;
}

export interface StoreMemberRow {
  user_id: string;
  role: Role;
  created_at: string;
  profiles?: { display_name: string } | null;
}

export const DELIVERY_METHOD_LABEL: Record<DeliveryMethod, string> = {
  self: 'Tự đi ship',
  ghn: 'Giao Hàng Nhanh (GHN)',
  ghtk: 'Giao Hàng Tiết Kiệm (GHTK)',
  shopee_express: 'Shopee Express',
  other: 'Đơn vị vận chuyển khác',
  pickup: 'Khách tự đến lấy hàng',
};
export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  pending: 'Đã tạo',
  shipping: 'Đang giao',
  delivered: 'Thành công',
  cancelled: 'Đã hủy',
};
export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  unpaid: 'Chưa thanh toán',
  partial: 'Thanh toán một phần',
  paid: 'Đã thanh toán đủ',
  overpaid: 'Thu thừa',
  refund_due: 'Cần hoàn tiền',
  refunded: 'Đã hoàn tiền',
};
export const PAYMENT_KIND_LABEL: Record<PaymentKind, string> = {
  payment: 'Thanh toán',
  refund: 'Hoàn tiền khách',
  forfeit: 'Giữ lại tiền cọc',
};
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Tiền mặt',
  transfer: 'Chuyển khoản',
  other: 'Khác',
};
export const IMPORT_STATUS_LABEL: Record<ImportStatus, string> = {
  ordered: 'Đã đặt',
  shipping: 'Đang giao',
  received: 'Đã nhập kho',
  cancelled: 'Đã hủy',
};
export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Chủ cửa hàng (owner)',
  staff: 'Nhân viên (staff)',
  viewer: 'Chỉ xem (viewer)',
};
