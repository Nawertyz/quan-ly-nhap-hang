#!/usr/bin/env python3
"""
Generates worker/migrations/0001_initial_schema.sql from the table list below.

The table and column set mirrors the final PostgreSQL schema produced by
supabase/migrations/001..012 (read from pg_catalog of a real PostgreSQL instance).
Audit triggers are generated so every audited table logs its full row as JSON, like log_audit().
"""
TABLES = {}

def table(name, ddl, audit_cols=None, store_expr='NEW.store_id', id_expr='NEW.id'):
    TABLES[name] = (ddl, audit_cols, store_expr, id_expr)

ISO_NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))"
VN_TODAY = "(date('now', '+7 hours'))"

table('users', f"""CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL CHECK (email = lower(trim(email)) AND length(email) BETWEEN 3 AND 254),
  password_hash TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  password_changed_at TEXT NOT NULL DEFAULT {ISO_NOW},
  created_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
CREATE UNIQUE INDEX users_email_uq ON users (email);""")

table('sessions', f"""CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT {ISO_NOW},
  user_agent TEXT
);
CREATE INDEX sessions_user_idx ON sessions (user_id);""")

table('login_attempts', f"""CREATE TABLE login_attempts (
  email TEXT NOT NULL,
  attempted_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
CREATE INDEX login_attempts_email_idx ON login_attempts (email, attempted_at);""")

table('profiles', f"""CREATE TABLE profiles (
  id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  updated_at TEXT NOT NULL DEFAULT {ISO_NOW}
);""")

stores_cols = ['id', 'name', 'is_demo', 'default_low_stock_threshold', 'costing_method', 'allow_oversell', 'allow_delete_imports', 'created_at', 'updated_at']
table('stores', f"""CREATE TABLE stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  default_low_stock_threshold INTEGER NOT NULL DEFAULT 3 CHECK (default_low_stock_threshold >= 0),
  costing_method TEXT NOT NULL DEFAULT 'weighted_average' CHECK (costing_method = 'weighted_average'),
  allow_oversell INTEGER NOT NULL DEFAULT 0 CHECK (allow_oversell IN (0, 1)),
  allow_delete_imports INTEGER NOT NULL DEFAULT 0 CHECK (allow_delete_imports IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  updated_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
-- Bộ đếm thay đổi của từng cửa hàng; client hỏi định kỳ để làm mới (thay cho Supabase Realtime).
CREATE TABLE store_changes (
  store_id TEXT PRIMARY KEY REFERENCES stores (id) ON DELETE CASCADE,
  seq INTEGER NOT NULL DEFAULT 0
);""", stores_cols, 'NEW.id')

members_cols = ['store_id', 'user_id', 'role', 'created_at']
table('store_members', f"""CREATE TABLE store_members (
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff', 'viewer')),
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  PRIMARY KEY (store_id, user_id)
);
CREATE INDEX store_members_user_idx ON store_members (user_id);""", members_cols, 'NEW.store_id', 'NEW.user_id')

suppliers_cols = ['id', 'store_id', 'name', 'contact', 'notes', 'created_at', 'updated_at']
table('suppliers', f"""CREATE TABLE suppliers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  contact TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  updated_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
CREATE INDEX suppliers_store_idx ON suppliers (store_id);""", suppliers_cols)

cat_cols = ['id', 'store_id', 'name', 'created_at', 'updated_at']
table('product_categories', f"""CREATE TABLE product_categories (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name = trim(name) AND length(name) BETWEEN 1 AND 60),
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  updated_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
-- lower() in SQLite folds ASCII only; the Worker also compares names case-insensitively in Unicode.
CREATE UNIQUE INDEX product_categories_store_name_uq ON product_categories (store_id, lower(name));""", cat_cols)

prod_cols = ['id', 'store_id', 'sku', 'name', 'category', 'image_url', 'reference_price_cny_x100', 'reference_rate_x10000', 'selling_price_vnd', 'avg_cost_vnd', 'stock_quantity', 'low_stock_threshold', 'is_active', 'version', 'created_at', 'updated_at']
table('products', f"""CREATE TABLE products (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  sku TEXT NOT NULL CHECK (length(sku) BETWEEN 1 AND 60),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  category TEXT,
  image_url TEXT,
  -- numeric(14,2) CNY stored as integer hundredths (fen); numeric(12,4) rates as integer 1/10000.
  reference_price_cny_x100 INTEGER CHECK (reference_price_cny_x100 IS NULL OR reference_price_cny_x100 >= 0),
  reference_rate_x10000 INTEGER CHECK (reference_rate_x10000 IS NULL OR reference_rate_x10000 > 0),
  selling_price_vnd INTEGER NOT NULL DEFAULT 0 CHECK (selling_price_vnd >= 0),
  avg_cost_vnd INTEGER NOT NULL DEFAULT 0 CHECK (avg_cost_vnd >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  low_stock_threshold INTEGER NOT NULL DEFAULT 3 CHECK (low_stock_threshold >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1,
  -- Internal revision for optimistic concurrency of stock/cost changes (not exposed).
  rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  updated_at TEXT NOT NULL DEFAULT {ISO_NOW},
  UNIQUE (store_id, sku)
);
CREATE INDEX products_store_idx ON products (store_id);""", prod_cols)

imp_cols = ['id', 'store_id', 'import_code', 'supplier_id', 'supplier_name', 'ordered_at', 'exchange_rate_x10000', 'domestic_shipping_cny_x100', 'consignment_shipping_vnd', 'consignment_per_kg_vnd', 'warehouse_to_home_shipping_vnd', 'total_weight_g', 'status', 'received_at', 'notes', 'version', 'created_at', 'updated_at']
table('import_orders', f"""CREATE TABLE import_orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  import_code TEXT NOT NULL,
  supplier_id TEXT REFERENCES suppliers (id) ON DELETE RESTRICT,
  supplier_name TEXT,
  ordered_at TEXT NOT NULL DEFAULT {VN_TODAY},
  exchange_rate_x10000 INTEGER NOT NULL CHECK (exchange_rate_x10000 > 0),
  domestic_shipping_cny_x100 INTEGER NOT NULL DEFAULT 0 CHECK (domestic_shipping_cny_x100 >= 0),
  consignment_shipping_vnd INTEGER CHECK (consignment_shipping_vnd IS NULL OR consignment_shipping_vnd >= 0),
  consignment_per_kg_vnd INTEGER CHECK (consignment_per_kg_vnd IS NULL OR consignment_per_kg_vnd >= 0),
  warehouse_to_home_shipping_vnd INTEGER CHECK (warehouse_to_home_shipping_vnd IS NULL OR warehouse_to_home_shipping_vnd >= 0),
  -- numeric(10,3) kg stored as grams.
  total_weight_g INTEGER CHECK (total_weight_g IS NULL OR total_weight_g >= 0),
  status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'shipping', 'received', 'cancelled')),
  received_at TEXT,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  updated_at TEXT NOT NULL DEFAULT {ISO_NOW},
  UNIQUE (store_id, import_code)
);
CREATE INDEX import_orders_store_date_idx ON import_orders (store_id, ordered_at DESC);""", imp_cols)

table('import_order_items', f"""CREATE TABLE import_order_items (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  import_order_id TEXT NOT NULL REFERENCES import_orders (id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL,
  sku_snapshot TEXT NOT NULL,
  variant TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_cny_x100 INTEGER NOT NULL CHECK (unit_price_cny_x100 >= 0),
  unit_cost_vnd INTEGER CHECK (unit_cost_vnd IS NULL OR unit_cost_vnd >= 0),
  weight_g INTEGER NOT NULL DEFAULT 0 CHECK (weight_g >= 0),
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
CREATE INDEX import_items_order_idx ON import_order_items (import_order_id);
CREATE INDEX import_items_store_idx ON import_order_items (store_id);""")

cust_cols = ['id', 'store_id', 'name', 'phone', 'address', 'notes', 'version', 'created_at', 'updated_at']
table('customers', f"""CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  phone TEXT,
  address TEXT,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  updated_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
CREATE INDEX customers_store_idx ON customers (store_id);
CREATE INDEX customers_phone_idx ON customers (store_id, phone);""", cust_cols)

so_cols = ['id', 'store_id', 'order_code', 'customer_id', 'order_date', 'delivery_method', 'carrier_name', 'tracking_number', 'customer_shipping_fee_vnd', 'actual_shipping_cost_vnd', 'deposit_amount_vnd', 'payment_status', 'delivery_status', 'delivered_at', 'shipped_at', 'cancelled_at', 'cancel_reason', 'notes', 'version', 'created_at', 'updated_at']
table('sales_orders', f"""CREATE TABLE sales_orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  order_code TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  order_date TEXT NOT NULL DEFAULT {VN_TODAY},
  delivery_method TEXT NOT NULL CHECK (delivery_method IN ('self', 'ghn', 'ghtk', 'shopee_express', 'other', 'pickup')),
  carrier_name TEXT,
  tracking_number TEXT,
  customer_shipping_fee_vnd INTEGER NOT NULL DEFAULT 0 CHECK (customer_shipping_fee_vnd >= 0),
  actual_shipping_cost_vnd INTEGER CHECK (actual_shipping_cost_vnd IS NULL OR actual_shipping_cost_vnd >= 0),
  deposit_amount_vnd INTEGER NOT NULL DEFAULT 0 CHECK (deposit_amount_vnd >= 0),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'overpaid', 'refund_due', 'refunded')),
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending', 'shipping', 'delivered', 'cancelled')),
  delivered_at TEXT,
  shipped_at TEXT,
  cancelled_at TEXT,
  cancel_reason TEXT,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  updated_at TEXT NOT NULL DEFAULT {ISO_NOW},
  UNIQUE (store_id, order_code)
);
CREATE INDEX sales_orders_store_date_idx ON sales_orders (store_id, order_date DESC);
CREATE INDEX sales_orders_customer_idx ON sales_orders (customer_id);
CREATE INDEX sales_orders_status_idx ON sales_orders (store_id, delivery_status);""", so_cols)

table('sales_order_items', f"""CREATE TABLE sales_order_items (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  sales_order_id TEXT NOT NULL REFERENCES sales_orders (id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL,
  sku_snapshot TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  selling_price_vnd INTEGER NOT NULL CHECK (selling_price_vnd >= 0),
  unit_cost_vnd_snapshot INTEGER CHECK (unit_cost_vnd_snapshot IS NULL OR unit_cost_vnd_snapshot >= 0),
  returned_quantity INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  CHECK (returned_quantity >= 0 AND returned_quantity <= quantity)
);
CREATE INDEX sales_items_order_idx ON sales_order_items (sales_order_id);
CREATE INDEX sales_items_store_idx ON sales_order_items (store_id);""")

pay_cols = ['id', 'store_id', 'sales_order_id', 'kind', 'is_deposit', 'amount_vnd', 'payment_method', 'payment_date', 'note', 'created_by', 'created_at']
table('payments', f"""CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  sales_order_id TEXT NOT NULL REFERENCES sales_orders (id) ON DELETE RESTRICT,
  kind TEXT NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment', 'refund', 'forfeit')),
  is_deposit INTEGER NOT NULL DEFAULT 0 CHECK (is_deposit IN (0, 1)),
  amount_vnd INTEGER NOT NULL CHECK (amount_vnd > 0),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'transfer', 'other')),
  payment_date TEXT NOT NULL DEFAULT {VN_TODAY},
  note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
CREATE INDEX payments_order_idx ON payments (sales_order_id);
CREATE INDEX payments_store_date_idx ON payments (store_id, payment_date);""", pay_cols)

exp_cols = ['id', 'store_id', 'category', 'amount_vnd', 'expense_date', 'related_import_order_id', 'related_sales_order_id', 'note', 'created_at', 'updated_at']
table('expenses', f"""CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  amount_vnd INTEGER NOT NULL CHECK (amount_vnd > 0),
  expense_date TEXT NOT NULL DEFAULT {VN_TODAY},
  related_import_order_id TEXT REFERENCES import_orders (id) ON DELETE SET NULL,
  related_sales_order_id TEXT REFERENCES sales_orders (id) ON DELETE SET NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  updated_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
CREATE INDEX expenses_store_date_idx ON expenses (store_id, expense_date DESC);""", exp_cols)

table('stock_movements', f"""CREATE TABLE stock_movements (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('import', 'sale', 'return', 'adjustment')),
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0),
  unit_cost_vnd INTEGER,
  stock_after INTEGER NOT NULL,
  import_order_id TEXT REFERENCES import_orders (id) ON DELETE SET NULL,
  sales_order_id TEXT REFERENCES sales_orders (id) ON DELETE SET NULL,
  note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  seq INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX stock_movements_product_idx ON stock_movements (product_id, created_at DESC);
CREATE INDEX stock_movements_store_idx ON stock_movements (store_id, created_at DESC);
CREATE INDEX stock_movements_order_idx ON stock_movements (sales_order_id, product_id);""")

table('audit_logs', f"""CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id TEXT,
  table_name TEXT NOT NULL,
  record_id TEXT,
  action TEXT NOT NULL,
  actor TEXT,
  old_data TEXT,
  new_data TEXT,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW}
);
CREATE INDEX audit_logs_store_idx ON audit_logs (store_id, created_at DESC);""")

table('files', f"""CREATE TABLE files (
  bucket TEXT NOT NULL CHECK (bucket IN ('product-images', 'avatars')),
  path TEXT NOT NULL CHECK (length(path) BETWEEN 3 AND 200),
  owner_scope TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 1900000),
  sha256 TEXT NOT NULL,
  data BLOB NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT {ISO_NOW},
  PRIMARY KEY (bucket, path)
);
CREATE INDEX files_scope_idx ON files (bucket, owner_scope);""")

out = ["""-- Naw Store – schema chính thức trên Cloudflare D1 (SQLite).
-- Sinh bởi scripts/dev/generate_d1_schema.py từ schema PostgreSQL cuối cùng (supabase/migrations 001–012).
-- Quy ước: UUID -> TEXT (giữ nguyên ID), timestamptz -> TEXT ISO 8601 UTC, date -> TEXT YYYY-MM-DD (giờ VN),
-- boolean -> INTEGER 0/1, VND bigint -> INTEGER đồng, CNY numeric(14,2) -> INTEGER ×100,
-- tỷ giá numeric(12,4) -> INTEGER ×10000, cân nặng numeric(10,3) kg -> INTEGER gram, jsonb -> TEXT JSON.
-- Supabase Auth/RLS/Storage/Realtime được thay bằng: users + sessions, kiểm tra quyền trong Worker,
-- bảng files (ảnh ≤ 1,5 MB lưu BLOB) và stores.change_seq (client hỏi định kỳ).
"""]
for name, (ddl, cols, store_expr, id_expr) in TABLES.items():
    out.append(ddl + '\n')

out.append("""-- Ngữ cảnh của batch hiện tại (người thao tác) cho trigger audit; Worker ghi dòng này đầu mỗi batch.
CREATE TABLE _ctx (id INTEGER PRIMARY KEY CHECK (id = 1), actor TEXT);
INSERT INTO _ctx (id, actor) VALUES (1, NULL);

-- Điều kiện tiên quyết trong batch: INSERT 0 vào đây làm hỏng CHECK và hủy cả batch (thay cho SELECT ... FOR UPDATE).
CREATE TABLE _assert (ok INTEGER NOT NULL CHECK (ok = 1), reason TEXT);
""")

def obj(cols, prefix):
    return 'json_object(' + ', '.join(f"'{c}', {prefix}.{c}" for c in cols) + ')'

for name, (ddl, cols, store_expr, id_expr) in TABLES.items():
    if not cols:
        continue
    old_store = store_expr.replace('NEW.', 'OLD.')
    old_id = id_expr.replace('NEW.', 'OLD.')
    out.append(f"""CREATE TRIGGER audit_{name}_insert AFTER INSERT ON {name} BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES ({store_expr}, '{name}', {id_expr}, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), {obj(cols, 'NEW')});
END;
CREATE TRIGGER audit_{name}_update AFTER UPDATE OF {', '.join(cols)} ON {name} BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES ({store_expr}, '{name}', {id_expr}, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), {obj(cols, 'OLD')}, {obj(cols, 'NEW')});
END;
CREATE TRIGGER audit_{name}_delete AFTER DELETE ON {name} BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES ({old_store}, '{name}', {old_id}, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), {obj(cols, 'OLD')});
END;
""")

out.append("""-- Chủ cửa hàng cuối cùng không bị xóa hoặc hạ quyền (guard_store_members). Cho phép khi cả cửa hàng bị xóa.
CREATE TRIGGER guard_store_members_update BEFORE UPDATE ON store_members
WHEN OLD.role = 'owner' AND (NEW.role <> 'owner' OR NEW.store_id <> OLD.store_id)
  AND NOT EXISTS (SELECT 1 FROM store_members WHERE store_id = OLD.store_id AND role = 'owner' AND user_id <> OLD.user_id)
BEGIN
  SELECT RAISE(ABORT, 'Cửa hàng phải còn ít nhất một owner.');
END;
CREATE TRIGGER guard_store_members_delete BEFORE DELETE ON store_members
WHEN OLD.role = 'owner'
  AND NOT EXISTS (SELECT 1 FROM store_members WHERE store_id = OLD.store_id AND role = 'owner' AND user_id <> OLD.user_id)
  AND EXISTS (SELECT 1 FROM stores WHERE id = OLD.store_id)
BEGIN
  SELECT RAISE(ABORT, 'Cửa hàng phải còn ít nhất một owner.');
END;

-- Không chuyển bản ghi sang cửa hàng khác (guard_products / guard_import_orders / guard_sales_orders).
CREATE TRIGGER guard_products_store BEFORE UPDATE OF store_id ON products WHEN NEW.store_id <> OLD.store_id
BEGIN SELECT RAISE(ABORT, 'Không được chuyển sản phẩm sang cửa hàng khác.'); END;
CREATE TRIGGER guard_import_orders_store BEFORE UPDATE OF store_id ON import_orders WHEN NEW.store_id <> OLD.store_id
BEGIN SELECT RAISE(ABORT, 'Không được chuyển đơn nhập sang cửa hàng khác.'); END;
CREATE TRIGGER guard_sales_orders_code BEFORE UPDATE OF store_id, order_code ON sales_orders
WHEN NEW.store_id <> OLD.store_id OR NEW.order_code <> OLD.order_code
BEGIN SELECT RAISE(ABORT, 'Không được đổi cửa hàng hoặc mã đơn.'); END;
CREATE TRIGGER guard_categories_store BEFORE UPDATE OF store_id ON product_categories WHEN NEW.store_id <> OLD.store_id
BEGIN SELECT RAISE(ABORT, 'Không được chuyển loại sản phẩm sang cửa hàng khác.'); END;

-- Thanh toán và liên kết chi phí phải cùng cửa hàng (guard_payment_store / guard_expense_links).
CREATE TRIGGER guard_payment_store BEFORE INSERT ON payments
WHEN NOT EXISTS (SELECT 1 FROM sales_orders WHERE id = NEW.sales_order_id AND store_id = NEW.store_id)
BEGIN SELECT RAISE(ABORT, 'Đơn hàng không thuộc cửa hàng này.'); END;
CREATE TRIGGER guard_payment_cancelled BEFORE INSERT ON payments
WHEN NEW.kind = 'payment' AND EXISTS (SELECT 1 FROM sales_orders WHERE id = NEW.sales_order_id AND delivery_status = 'cancelled')
BEGIN SELECT RAISE(ABORT, 'Đơn đã hủy: không ghi nhận thu thêm.'); END;
CREATE TRIGGER guard_payment_refund BEFORE INSERT ON payments
WHEN NEW.kind IN ('refund', 'forfeit') AND NEW.amount_vnd > (
  SELECT COALESCE(SUM(CASE kind WHEN 'payment' THEN amount_vnd ELSE -amount_vnd END), 0)
  FROM payments WHERE sales_order_id = NEW.sales_order_id)
BEGIN SELECT RAISE(ABORT, 'Số tiền hoàn/giữ lại vượt quá số tiền khách đã thanh toán.'); END;
CREATE TRIGGER guard_expense_links_insert BEFORE INSERT ON expenses
WHEN (NEW.related_import_order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM import_orders WHERE id = NEW.related_import_order_id AND store_id = NEW.store_id))
  OR (NEW.related_sales_order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sales_orders WHERE id = NEW.related_sales_order_id AND store_id = NEW.store_id))
BEGIN SELECT RAISE(ABORT, 'Chi phí liên kết với đơn không thuộc cửa hàng này.'); END;

-- Loại mặc định cho cửa hàng mới (seed_default_categories).
CREATE TRIGGER seed_categories AFTER INSERT ON stores BEGIN
  INSERT INTO store_changes (store_id, seq) VALUES (NEW.id, 0);
  INSERT INTO product_categories (id, store_id, name) VALUES
    (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-a' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))), NEW.id, 'Xe ô tô'),
    (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-a' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))), NEW.id, 'Xe máy'),
    (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-a' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))), NEW.id, 'Hoa');
END;
""")
open('worker/migrations/0001_initial_schema.sql', 'w').write('\n'.join(out))
print('ok', len(TABLES))
