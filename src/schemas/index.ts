import { z } from 'zod';

const num = (msg = 'Nhập số hợp lệ') => z.number({ error: msg });
const money = (msg = 'Nhập số tiền') => num(msg).int('Số tiền phải là số nguyên').min(0, 'Không được âm');
const optText = z.string().trim().max(500).optional().or(z.literal(''));
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Chọn ngày hợp lệ');

export const productSchema = z.object({
  sku: z.string().trim().min(1, 'Nhập mã SKU').max(50, 'Tối đa 50 ký tự'),
  name: z.string().trim().min(1, 'Nhập tên sản phẩm').max(200),
  category: optText,
  reference_price_cny: z.number({ error: 'Nhập số hợp lệ' }).min(0).nullable(),
  reference_rate_vnd_per_cny: z.number({ error: 'Nhập số hợp lệ' }).positive('Tỷ giá phải lớn hơn 0').nullable(),
  selling_price_vnd: money('Nhập giá bán'),
  low_stock_threshold: num().int().min(0, 'Không được âm'),
  is_active: z.boolean(),
});
export type ProductFormValues = z.infer<typeof productSchema>;

export const categoryNameSchema = z.string().trim().min(1, 'Nhập tên loại sản phẩm').max(60, 'Tối đa 60 ký tự');

export const importItemSchema = z.object({
  /** Có khi dòng đã gắn với sản phẩm trong kho; để trống nếu là sản phẩm mới gõ tay */
  product_id: z.string().optional(),
  product_name: z.string().trim().min(1, 'Nhập tên sản phẩm').max(200, 'Tối đa 200 ký tự'),
  initial_name: z.string().optional(),
  variant: optText,
  quantity: num('Nhập số lượng').int('Số lượng phải là số nguyên').positive('Số lượng phải lớn hơn 0'),
  unit_price_cny: num('Nhập giá CNY').min(0, 'Không được âm'),
  /** Cân nặng mỗi cái (kg); 0 = không tính phí cân vào giá vốn */
  weight_kg: num().min(0, 'Không được âm'),
});

export const importSchema = z.object({
  import_code: optText,
  supplier_name: optText,
  ordered_at: dateStr,
  exchange_rate_vnd_per_cny: num('Nhập tỷ giá').positive('Tỷ giá phải lớn hơn 0'),
  domestic_shipping_cny: num('Nhập phí ship nội địa').min(0, 'Không được âm'),
  consignment_shipping_vnd: z.number().int().min(0).nullable(),
  consignment_per_kg_vnd: z.number().int().min(0).nullable(),
  warehouse_to_home_shipping_vnd: z.number().int().min(0).nullable(),
  total_weight_kg: z.number().min(0, 'Không được âm').nullable(),
  notes: optText,
  items: z.array(importItemSchema).min(1, 'Thêm ít nhất một sản phẩm'),
}).superRefine((v, ctx) => {
  // Tổng cân của đơn tự nhập được, nhưng phải bằng tổng cân các sản phẩm (SL × cân/cái) khi các sản phẩm đã có cân nặng
  const itemsKg = Math.round(v.items.reduce((a, i) => a + (Number(i.quantity) || 0) * (Number(i.weight_kg) || 0), 0) * 1000) / 1000;
  if (v.total_weight_kg != null && itemsKg > 0 && Math.abs(v.total_weight_kg - itemsKg) > 0.0005) {
    ctx.addIssue({ code: 'custom', path: ['total_weight_kg'], message: `Tổng cân phải bằng tổng cân các sản phẩm (${itemsKg} kg)` });
  }
});
export type ImportFormValues = z.infer<typeof importSchema>;

export const orderItemSchema = z.object({
  product_id: z.string().min(1, 'Chọn sản phẩm'),
  quantity: num('Nhập số lượng').int('Số lượng phải là số nguyên').positive('Số lượng phải lớn hơn 0'),
  selling_price_vnd: money('Nhập đơn giá'),
});

export const orderSchema = z.object({
  customer_id: z.string().optional(),
  customer_name: z.string().trim().max(200).optional(),
  customer_phone: z.string().trim().max(30).optional(),
  customer_address: optText,
  order_date: dateStr,
  delivery_method: z.enum(['self', 'ghn', 'ghtk', 'shopee_express', 'other', 'pickup']),
  carrier_name: optText,
  tracking_number: optText,
  customer_shipping_fee_vnd: money('Nhập phí ship'),
  actual_shipping_cost_vnd: z.number().int().min(0).nullable(),
  deposit_amount_vnd: money('Nhập tiền cọc'),
  deposit_method: z.enum(['cash', 'transfer', 'other']),
  notes: optText,
  items: z.array(orderItemSchema).min(1, 'Thêm ít nhất một sản phẩm'),
}).superRefine((v, ctx) => {
  if (!v.customer_id && !v.customer_name?.trim()) ctx.addIssue({ code: 'custom', path: ['customer_name'], message: 'Chọn khách có sẵn hoặc nhập tên khách mới' });
  if (v.delivery_method === 'other' && !v.carrier_name?.trim()) ctx.addIssue({ code: 'custom', path: ['carrier_name'], message: 'Nhập tên đơn vị vận chuyển' });
});
export type OrderFormValues = z.infer<typeof orderSchema>;

export const paymentSchema = z.object({
  kind: z.enum(['payment', 'refund', 'forfeit']),
  amount_vnd: z.number({ error: 'Nhập số tiền' }).int().positive('Số tiền phải lớn hơn 0'),
  payment_method: z.enum(['cash', 'transfer', 'other']),
  payment_date: dateStr,
  note: optText,
});
export type PaymentFormValues = z.infer<typeof paymentSchema>;

export const customerSchema = z.object({
  name: z.string().trim().min(1, 'Nhập tên khách').max(200),
  phone: z.string().trim().max(30).regex(/^[0-9+.\-\s()]*$/, 'Số điện thoại không hợp lệ').optional().or(z.literal('')),
  address: optText,
  notes: optText,
});
export type CustomerFormValues = z.infer<typeof customerSchema>;

export const passwordSchema = z.object({
  current: z.string().min(1, 'Nhập mật khẩu hiện tại'),
  next: z.string().min(8, 'Mật khẩu mới tối thiểu 8 ký tự').regex(/[A-Za-z]/, 'Cần có chữ cái').regex(/\d/, 'Cần có chữ số'),
  confirm: z.string(),
}).refine((v) => v.next === v.confirm, { path: ['confirm'], message: 'Mật khẩu nhập lại không khớp' })
  .refine((v) => v.next !== v.current, { path: ['next'], message: 'Mật khẩu mới phải khác mật khẩu hiện tại' });
export type PasswordFormValues = z.infer<typeof passwordSchema>;

export const feesSchema = z.object({
  consignment_shipping_vnd: z.number().int().min(0).nullable(),
  warehouse_to_home_shipping_vnd: z.number().int().min(0).nullable(),
  total_weight_kg: z.number().min(0, 'Không được âm').nullable(),
});
export type FeesFormValues = z.infer<typeof feesSchema>;

export const storeSettingsSchema = z.object({
  name: z.string().trim().min(1, 'Nhập tên cửa hàng').max(100),
  default_low_stock_threshold: num().int().min(0, 'Không được âm'),
  allow_oversell: z.boolean(),
  allow_delete_imports: z.boolean(),
});
export type StoreSettingsValues = z.infer<typeof storeSettingsSchema>;

export const adjustSchema = z.object({
  delta: num('Nhập số lượng').int('Phải là số nguyên').refine((n) => n !== 0, 'Số điều chỉnh phải khác 0'),
  note: z.string().trim().min(1, 'Nhập lý do điều chỉnh').max(200),
});
export type AdjustValues = z.infer<typeof adjustSchema>;

export const displayNameSchema = z.object({ display_name: z.string().trim().min(1, 'Nhập tên hiển thị').max(80, 'Tối đa 80 ký tự') });
export type DisplayNameValues = z.infer<typeof displayNameSchema>;

export const expenseSchema = z.object({
  category: z.string().trim().min(1, 'Nhập loại chi phí').max(80),
  amount_vnd: z.number({ error: 'Nhập số tiền' }).int().positive('Số tiền phải lớn hơn 0'),
  expense_date: dateStr,
  note: optText,
});
export type ExpenseFormValues = z.infer<typeof expenseSchema>;