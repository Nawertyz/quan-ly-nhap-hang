-- Naw Store – schema chính thức trên Cloudflare D1 (SQLite).
-- Sinh bởi scripts/dev/generate_d1_schema.py từ schema PostgreSQL cuối cùng (supabase/migrations 001–012).
-- Quy ước: UUID -> TEXT (giữ nguyên ID), timestamptz -> TEXT ISO 8601 UTC, date -> TEXT YYYY-MM-DD (giờ VN),
-- boolean -> INTEGER 0/1, VND bigint -> INTEGER đồng, CNY numeric(14,2) -> INTEGER ×100,
-- tỷ giá numeric(12,4) -> INTEGER ×10000, cân nặng numeric(10,3) kg -> INTEGER gram, jsonb -> TEXT JSON.
-- Supabase Auth/RLS/Storage/Realtime được thay bằng: users + sessions, kiểm tra quyền trong Worker,
-- bảng files (ảnh ≤ 1,5 MB lưu BLOB) và stores.change_seq (client hỏi định kỳ).

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL CHECK (email = lower(trim(email)) AND length(email) BETWEEN 3 AND 254),
  password_hash TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  password_changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX users_email_uq ON users (email);

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  user_agent TEXT
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE login_attempts (
  email TEXT NOT NULL,
  attempted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX login_attempts_email_idx ON login_attempts (email, attempted_at);

CREATE TABLE profiles (
  id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  default_low_stock_threshold INTEGER NOT NULL DEFAULT 3 CHECK (default_low_stock_threshold >= 0),
  costing_method TEXT NOT NULL DEFAULT 'weighted_average' CHECK (costing_method = 'weighted_average'),
  allow_oversell INTEGER NOT NULL DEFAULT 0 CHECK (allow_oversell IN (0, 1)),
  allow_delete_imports INTEGER NOT NULL DEFAULT 0 CHECK (allow_delete_imports IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
-- Bộ đếm thay đổi của từng cửa hàng; client hỏi định kỳ để làm mới (thay cho Supabase Realtime).
CREATE TABLE store_changes (
  store_id TEXT PRIMARY KEY REFERENCES stores (id) ON DELETE CASCADE,
  seq INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE store_members (
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff', 'viewer')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (store_id, user_id)
);
CREATE INDEX store_members_user_idx ON store_members (user_id);

CREATE TABLE suppliers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  contact TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX suppliers_store_idx ON suppliers (store_id);

CREATE TABLE product_categories (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name = trim(name) AND length(name) BETWEEN 1 AND 60),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
-- lower() in SQLite folds ASCII only; the Worker also compares names case-insensitively in Unicode.
CREATE UNIQUE INDEX product_categories_store_name_uq ON product_categories (store_id, lower(name));

CREATE TABLE products (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (store_id, sku)
);
CREATE INDEX products_store_idx ON products (store_id);

CREATE TABLE import_orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  import_code TEXT NOT NULL,
  supplier_id TEXT REFERENCES suppliers (id) ON DELETE RESTRICT,
  supplier_name TEXT,
  ordered_at TEXT NOT NULL DEFAULT (date('now', '+7 hours')),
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (store_id, import_code)
);
CREATE INDEX import_orders_store_date_idx ON import_orders (store_id, ordered_at DESC);

CREATE TABLE import_order_items (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX import_items_order_idx ON import_order_items (import_order_id);
CREATE INDEX import_items_store_idx ON import_order_items (store_id);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  phone TEXT,
  address TEXT,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX customers_store_idx ON customers (store_id);
CREATE INDEX customers_phone_idx ON customers (store_id, phone);

CREATE TABLE sales_orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  order_code TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  order_date TEXT NOT NULL DEFAULT (date('now', '+7 hours')),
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (store_id, order_code)
);
CREATE INDEX sales_orders_store_date_idx ON sales_orders (store_id, order_date DESC);
CREATE INDEX sales_orders_customer_idx ON sales_orders (customer_id);
CREATE INDEX sales_orders_status_idx ON sales_orders (store_id, delivery_status);

CREATE TABLE sales_order_items (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (returned_quantity >= 0 AND returned_quantity <= quantity)
);
CREATE INDEX sales_items_order_idx ON sales_order_items (sales_order_id);
CREATE INDEX sales_items_store_idx ON sales_order_items (store_id);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  sales_order_id TEXT NOT NULL REFERENCES sales_orders (id) ON DELETE RESTRICT,
  kind TEXT NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment', 'refund', 'forfeit')),
  is_deposit INTEGER NOT NULL DEFAULT 0 CHECK (is_deposit IN (0, 1)),
  amount_vnd INTEGER NOT NULL CHECK (amount_vnd > 0),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'transfer', 'other')),
  payment_date TEXT NOT NULL DEFAULT (date('now', '+7 hours')),
  note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX payments_order_idx ON payments (sales_order_id);
CREATE INDEX payments_store_date_idx ON payments (store_id, payment_date);

CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores (id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  amount_vnd INTEGER NOT NULL CHECK (amount_vnd > 0),
  expense_date TEXT NOT NULL DEFAULT (date('now', '+7 hours')),
  related_import_order_id TEXT REFERENCES import_orders (id) ON DELETE SET NULL,
  related_sales_order_id TEXT REFERENCES sales_orders (id) ON DELETE SET NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX expenses_store_date_idx ON expenses (store_id, expense_date DESC);

CREATE TABLE stock_movements (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  seq INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX stock_movements_product_idx ON stock_movements (product_id, created_at DESC);
CREATE INDEX stock_movements_store_idx ON stock_movements (store_id, created_at DESC);
CREATE INDEX stock_movements_order_idx ON stock_movements (sales_order_id, product_id);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id TEXT,
  table_name TEXT NOT NULL,
  record_id TEXT,
  action TEXT NOT NULL,
  actor TEXT,
  old_data TEXT,
  new_data TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX audit_logs_store_idx ON audit_logs (store_id, created_at DESC);

CREATE TABLE files (
  bucket TEXT NOT NULL CHECK (bucket IN ('product-images', 'avatars')),
  path TEXT NOT NULL CHECK (length(path) BETWEEN 3 AND 200),
  owner_scope TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 1900000),
  sha256 TEXT NOT NULL,
  data BLOB NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (bucket, path)
);
CREATE INDEX files_scope_idx ON files (bucket, owner_scope);

-- Ngữ cảnh của batch hiện tại (người thao tác) cho trigger audit; Worker ghi dòng này đầu mỗi batch.
CREATE TABLE _ctx (id INTEGER PRIMARY KEY CHECK (id = 1), actor TEXT);
INSERT INTO _ctx (id, actor) VALUES (1, NULL);

-- Điều kiện tiên quyết trong batch: INSERT 0 vào đây làm hỏng CHECK và hủy cả batch (thay cho SELECT ... FOR UPDATE).
CREATE TABLE _assert (ok INTEGER NOT NULL CHECK (ok = 1), reason TEXT);

CREATE TRIGGER audit_stores_insert AFTER INSERT ON stores BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.id, 'stores', NEW.id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', NEW.id, 'name', NEW.name, 'is_demo', NEW.is_demo, 'default_low_stock_threshold', NEW.default_low_stock_threshold, 'costing_method', NEW.costing_method, 'allow_oversell', NEW.allow_oversell, 'allow_delete_imports', NEW.allow_delete_imports, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_stores_update AFTER UPDATE OF id, name, is_demo, default_low_stock_threshold, costing_method, allow_oversell, allow_delete_imports, created_at, updated_at ON stores BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.id, 'stores', NEW.id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'name', OLD.name, 'is_demo', OLD.is_demo, 'default_low_stock_threshold', OLD.default_low_stock_threshold, 'costing_method', OLD.costing_method, 'allow_oversell', OLD.allow_oversell, 'allow_delete_imports', OLD.allow_delete_imports, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at), json_object('id', NEW.id, 'name', NEW.name, 'is_demo', NEW.is_demo, 'default_low_stock_threshold', NEW.default_low_stock_threshold, 'costing_method', NEW.costing_method, 'allow_oversell', NEW.allow_oversell, 'allow_delete_imports', NEW.allow_delete_imports, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_stores_delete AFTER DELETE ON stores BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.id, 'stores', OLD.id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'name', OLD.name, 'is_demo', OLD.is_demo, 'default_low_stock_threshold', OLD.default_low_stock_threshold, 'costing_method', OLD.costing_method, 'allow_oversell', OLD.allow_oversell, 'allow_delete_imports', OLD.allow_delete_imports, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at));
END;

CREATE TRIGGER audit_store_members_insert AFTER INSERT ON store_members BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.store_id, 'store_members', NEW.user_id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('store_id', NEW.store_id, 'user_id', NEW.user_id, 'role', NEW.role, 'created_at', NEW.created_at));
END;
CREATE TRIGGER audit_store_members_update AFTER UPDATE OF store_id, user_id, role, created_at ON store_members BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.store_id, 'store_members', NEW.user_id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('store_id', OLD.store_id, 'user_id', OLD.user_id, 'role', OLD.role, 'created_at', OLD.created_at), json_object('store_id', NEW.store_id, 'user_id', NEW.user_id, 'role', NEW.role, 'created_at', NEW.created_at));
END;
CREATE TRIGGER audit_store_members_delete AFTER DELETE ON store_members BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.store_id, 'store_members', OLD.user_id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('store_id', OLD.store_id, 'user_id', OLD.user_id, 'role', OLD.role, 'created_at', OLD.created_at));
END;

CREATE TRIGGER audit_suppliers_insert AFTER INSERT ON suppliers BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.store_id, 'suppliers', NEW.id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', NEW.id, 'store_id', NEW.store_id, 'name', NEW.name, 'contact', NEW.contact, 'notes', NEW.notes, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_suppliers_update AFTER UPDATE OF id, store_id, name, contact, notes, created_at, updated_at ON suppliers BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.store_id, 'suppliers', NEW.id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'name', OLD.name, 'contact', OLD.contact, 'notes', OLD.notes, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at), json_object('id', NEW.id, 'store_id', NEW.store_id, 'name', NEW.name, 'contact', NEW.contact, 'notes', NEW.notes, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_suppliers_delete AFTER DELETE ON suppliers BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.store_id, 'suppliers', OLD.id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'name', OLD.name, 'contact', OLD.contact, 'notes', OLD.notes, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at));
END;

CREATE TRIGGER audit_product_categories_insert AFTER INSERT ON product_categories BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.store_id, 'product_categories', NEW.id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', NEW.id, 'store_id', NEW.store_id, 'name', NEW.name, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_product_categories_update AFTER UPDATE OF id, store_id, name, created_at, updated_at ON product_categories BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.store_id, 'product_categories', NEW.id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'name', OLD.name, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at), json_object('id', NEW.id, 'store_id', NEW.store_id, 'name', NEW.name, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_product_categories_delete AFTER DELETE ON product_categories BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.store_id, 'product_categories', OLD.id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'name', OLD.name, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at));
END;

CREATE TRIGGER audit_products_insert AFTER INSERT ON products BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.store_id, 'products', NEW.id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', NEW.id, 'store_id', NEW.store_id, 'sku', NEW.sku, 'name', NEW.name, 'category', NEW.category, 'image_url', NEW.image_url, 'reference_price_cny_x100', NEW.reference_price_cny_x100, 'reference_rate_x10000', NEW.reference_rate_x10000, 'selling_price_vnd', NEW.selling_price_vnd, 'avg_cost_vnd', NEW.avg_cost_vnd, 'stock_quantity', NEW.stock_quantity, 'low_stock_threshold', NEW.low_stock_threshold, 'is_active', NEW.is_active, 'version', NEW.version, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_products_update AFTER UPDATE OF id, store_id, sku, name, category, image_url, reference_price_cny_x100, reference_rate_x10000, selling_price_vnd, avg_cost_vnd, stock_quantity, low_stock_threshold, is_active, version, created_at, updated_at ON products BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.store_id, 'products', NEW.id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'sku', OLD.sku, 'name', OLD.name, 'category', OLD.category, 'image_url', OLD.image_url, 'reference_price_cny_x100', OLD.reference_price_cny_x100, 'reference_rate_x10000', OLD.reference_rate_x10000, 'selling_price_vnd', OLD.selling_price_vnd, 'avg_cost_vnd', OLD.avg_cost_vnd, 'stock_quantity', OLD.stock_quantity, 'low_stock_threshold', OLD.low_stock_threshold, 'is_active', OLD.is_active, 'version', OLD.version, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at), json_object('id', NEW.id, 'store_id', NEW.store_id, 'sku', NEW.sku, 'name', NEW.name, 'category', NEW.category, 'image_url', NEW.image_url, 'reference_price_cny_x100', NEW.reference_price_cny_x100, 'reference_rate_x10000', NEW.reference_rate_x10000, 'selling_price_vnd', NEW.selling_price_vnd, 'avg_cost_vnd', NEW.avg_cost_vnd, 'stock_quantity', NEW.stock_quantity, 'low_stock_threshold', NEW.low_stock_threshold, 'is_active', NEW.is_active, 'version', NEW.version, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_products_delete AFTER DELETE ON products BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.store_id, 'products', OLD.id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'sku', OLD.sku, 'name', OLD.name, 'category', OLD.category, 'image_url', OLD.image_url, 'reference_price_cny_x100', OLD.reference_price_cny_x100, 'reference_rate_x10000', OLD.reference_rate_x10000, 'selling_price_vnd', OLD.selling_price_vnd, 'avg_cost_vnd', OLD.avg_cost_vnd, 'stock_quantity', OLD.stock_quantity, 'low_stock_threshold', OLD.low_stock_threshold, 'is_active', OLD.is_active, 'version', OLD.version, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at));
END;

CREATE TRIGGER audit_import_orders_insert AFTER INSERT ON import_orders BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.store_id, 'import_orders', NEW.id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', NEW.id, 'store_id', NEW.store_id, 'import_code', NEW.import_code, 'supplier_id', NEW.supplier_id, 'supplier_name', NEW.supplier_name, 'ordered_at', NEW.ordered_at, 'exchange_rate_x10000', NEW.exchange_rate_x10000, 'domestic_shipping_cny_x100', NEW.domestic_shipping_cny_x100, 'consignment_shipping_vnd', NEW.consignment_shipping_vnd, 'consignment_per_kg_vnd', NEW.consignment_per_kg_vnd, 'warehouse_to_home_shipping_vnd', NEW.warehouse_to_home_shipping_vnd, 'total_weight_g', NEW.total_weight_g, 'status', NEW.status, 'received_at', NEW.received_at, 'notes', NEW.notes, 'version', NEW.version, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_import_orders_update AFTER UPDATE OF id, store_id, import_code, supplier_id, supplier_name, ordered_at, exchange_rate_x10000, domestic_shipping_cny_x100, consignment_shipping_vnd, consignment_per_kg_vnd, warehouse_to_home_shipping_vnd, total_weight_g, status, received_at, notes, version, created_at, updated_at ON import_orders BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.store_id, 'import_orders', NEW.id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'import_code', OLD.import_code, 'supplier_id', OLD.supplier_id, 'supplier_name', OLD.supplier_name, 'ordered_at', OLD.ordered_at, 'exchange_rate_x10000', OLD.exchange_rate_x10000, 'domestic_shipping_cny_x100', OLD.domestic_shipping_cny_x100, 'consignment_shipping_vnd', OLD.consignment_shipping_vnd, 'consignment_per_kg_vnd', OLD.consignment_per_kg_vnd, 'warehouse_to_home_shipping_vnd', OLD.warehouse_to_home_shipping_vnd, 'total_weight_g', OLD.total_weight_g, 'status', OLD.status, 'received_at', OLD.received_at, 'notes', OLD.notes, 'version', OLD.version, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at), json_object('id', NEW.id, 'store_id', NEW.store_id, 'import_code', NEW.import_code, 'supplier_id', NEW.supplier_id, 'supplier_name', NEW.supplier_name, 'ordered_at', NEW.ordered_at, 'exchange_rate_x10000', NEW.exchange_rate_x10000, 'domestic_shipping_cny_x100', NEW.domestic_shipping_cny_x100, 'consignment_shipping_vnd', NEW.consignment_shipping_vnd, 'consignment_per_kg_vnd', NEW.consignment_per_kg_vnd, 'warehouse_to_home_shipping_vnd', NEW.warehouse_to_home_shipping_vnd, 'total_weight_g', NEW.total_weight_g, 'status', NEW.status, 'received_at', NEW.received_at, 'notes', NEW.notes, 'version', NEW.version, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_import_orders_delete AFTER DELETE ON import_orders BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.store_id, 'import_orders', OLD.id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'import_code', OLD.import_code, 'supplier_id', OLD.supplier_id, 'supplier_name', OLD.supplier_name, 'ordered_at', OLD.ordered_at, 'exchange_rate_x10000', OLD.exchange_rate_x10000, 'domestic_shipping_cny_x100', OLD.domestic_shipping_cny_x100, 'consignment_shipping_vnd', OLD.consignment_shipping_vnd, 'consignment_per_kg_vnd', OLD.consignment_per_kg_vnd, 'warehouse_to_home_shipping_vnd', OLD.warehouse_to_home_shipping_vnd, 'total_weight_g', OLD.total_weight_g, 'status', OLD.status, 'received_at', OLD.received_at, 'notes', OLD.notes, 'version', OLD.version, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at));
END;

CREATE TRIGGER audit_customers_insert AFTER INSERT ON customers BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.store_id, 'customers', NEW.id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', NEW.id, 'store_id', NEW.store_id, 'name', NEW.name, 'phone', NEW.phone, 'address', NEW.address, 'notes', NEW.notes, 'version', NEW.version, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_customers_update AFTER UPDATE OF id, store_id, name, phone, address, notes, version, created_at, updated_at ON customers BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.store_id, 'customers', NEW.id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'name', OLD.name, 'phone', OLD.phone, 'address', OLD.address, 'notes', OLD.notes, 'version', OLD.version, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at), json_object('id', NEW.id, 'store_id', NEW.store_id, 'name', NEW.name, 'phone', NEW.phone, 'address', NEW.address, 'notes', NEW.notes, 'version', NEW.version, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_customers_delete AFTER DELETE ON customers BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.store_id, 'customers', OLD.id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'name', OLD.name, 'phone', OLD.phone, 'address', OLD.address, 'notes', OLD.notes, 'version', OLD.version, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at));
END;

CREATE TRIGGER audit_sales_orders_insert AFTER INSERT ON sales_orders BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.store_id, 'sales_orders', NEW.id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', NEW.id, 'store_id', NEW.store_id, 'order_code', NEW.order_code, 'customer_id', NEW.customer_id, 'order_date', NEW.order_date, 'delivery_method', NEW.delivery_method, 'carrier_name', NEW.carrier_name, 'tracking_number', NEW.tracking_number, 'customer_shipping_fee_vnd', NEW.customer_shipping_fee_vnd, 'actual_shipping_cost_vnd', NEW.actual_shipping_cost_vnd, 'deposit_amount_vnd', NEW.deposit_amount_vnd, 'payment_status', NEW.payment_status, 'delivery_status', NEW.delivery_status, 'delivered_at', NEW.delivered_at, 'shipped_at', NEW.shipped_at, 'cancelled_at', NEW.cancelled_at, 'cancel_reason', NEW.cancel_reason, 'notes', NEW.notes, 'version', NEW.version, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_sales_orders_update AFTER UPDATE OF id, store_id, order_code, customer_id, order_date, delivery_method, carrier_name, tracking_number, customer_shipping_fee_vnd, actual_shipping_cost_vnd, deposit_amount_vnd, payment_status, delivery_status, delivered_at, shipped_at, cancelled_at, cancel_reason, notes, version, created_at, updated_at ON sales_orders BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.store_id, 'sales_orders', NEW.id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'order_code', OLD.order_code, 'customer_id', OLD.customer_id, 'order_date', OLD.order_date, 'delivery_method', OLD.delivery_method, 'carrier_name', OLD.carrier_name, 'tracking_number', OLD.tracking_number, 'customer_shipping_fee_vnd', OLD.customer_shipping_fee_vnd, 'actual_shipping_cost_vnd', OLD.actual_shipping_cost_vnd, 'deposit_amount_vnd', OLD.deposit_amount_vnd, 'payment_status', OLD.payment_status, 'delivery_status', OLD.delivery_status, 'delivered_at', OLD.delivered_at, 'shipped_at', OLD.shipped_at, 'cancelled_at', OLD.cancelled_at, 'cancel_reason', OLD.cancel_reason, 'notes', OLD.notes, 'version', OLD.version, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at), json_object('id', NEW.id, 'store_id', NEW.store_id, 'order_code', NEW.order_code, 'customer_id', NEW.customer_id, 'order_date', NEW.order_date, 'delivery_method', NEW.delivery_method, 'carrier_name', NEW.carrier_name, 'tracking_number', NEW.tracking_number, 'customer_shipping_fee_vnd', NEW.customer_shipping_fee_vnd, 'actual_shipping_cost_vnd', NEW.actual_shipping_cost_vnd, 'deposit_amount_vnd', NEW.deposit_amount_vnd, 'payment_status', NEW.payment_status, 'delivery_status', NEW.delivery_status, 'delivered_at', NEW.delivered_at, 'shipped_at', NEW.shipped_at, 'cancelled_at', NEW.cancelled_at, 'cancel_reason', NEW.cancel_reason, 'notes', NEW.notes, 'version', NEW.version, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_sales_orders_delete AFTER DELETE ON sales_orders BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.store_id, 'sales_orders', OLD.id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'order_code', OLD.order_code, 'customer_id', OLD.customer_id, 'order_date', OLD.order_date, 'delivery_method', OLD.delivery_method, 'carrier_name', OLD.carrier_name, 'tracking_number', OLD.tracking_number, 'customer_shipping_fee_vnd', OLD.customer_shipping_fee_vnd, 'actual_shipping_cost_vnd', OLD.actual_shipping_cost_vnd, 'deposit_amount_vnd', OLD.deposit_amount_vnd, 'payment_status', OLD.payment_status, 'delivery_status', OLD.delivery_status, 'delivered_at', OLD.delivered_at, 'shipped_at', OLD.shipped_at, 'cancelled_at', OLD.cancelled_at, 'cancel_reason', OLD.cancel_reason, 'notes', OLD.notes, 'version', OLD.version, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at));
END;

CREATE TRIGGER audit_payments_insert AFTER INSERT ON payments BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.store_id, 'payments', NEW.id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', NEW.id, 'store_id', NEW.store_id, 'sales_order_id', NEW.sales_order_id, 'kind', NEW.kind, 'is_deposit', NEW.is_deposit, 'amount_vnd', NEW.amount_vnd, 'payment_method', NEW.payment_method, 'payment_date', NEW.payment_date, 'note', NEW.note, 'created_by', NEW.created_by, 'created_at', NEW.created_at));
END;
CREATE TRIGGER audit_payments_update AFTER UPDATE OF id, store_id, sales_order_id, kind, is_deposit, amount_vnd, payment_method, payment_date, note, created_by, created_at ON payments BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.store_id, 'payments', NEW.id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'sales_order_id', OLD.sales_order_id, 'kind', OLD.kind, 'is_deposit', OLD.is_deposit, 'amount_vnd', OLD.amount_vnd, 'payment_method', OLD.payment_method, 'payment_date', OLD.payment_date, 'note', OLD.note, 'created_by', OLD.created_by, 'created_at', OLD.created_at), json_object('id', NEW.id, 'store_id', NEW.store_id, 'sales_order_id', NEW.sales_order_id, 'kind', NEW.kind, 'is_deposit', NEW.is_deposit, 'amount_vnd', NEW.amount_vnd, 'payment_method', NEW.payment_method, 'payment_date', NEW.payment_date, 'note', NEW.note, 'created_by', NEW.created_by, 'created_at', NEW.created_at));
END;
CREATE TRIGGER audit_payments_delete AFTER DELETE ON payments BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.store_id, 'payments', OLD.id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'sales_order_id', OLD.sales_order_id, 'kind', OLD.kind, 'is_deposit', OLD.is_deposit, 'amount_vnd', OLD.amount_vnd, 'payment_method', OLD.payment_method, 'payment_date', OLD.payment_date, 'note', OLD.note, 'created_by', OLD.created_by, 'created_at', OLD.created_at));
END;

CREATE TRIGGER audit_expenses_insert AFTER INSERT ON expenses BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, new_data)
  VALUES (NEW.store_id, 'expenses', NEW.id, 'INSERT', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', NEW.id, 'store_id', NEW.store_id, 'category', NEW.category, 'amount_vnd', NEW.amount_vnd, 'expense_date', NEW.expense_date, 'related_import_order_id', NEW.related_import_order_id, 'related_sales_order_id', NEW.related_sales_order_id, 'note', NEW.note, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_expenses_update AFTER UPDATE OF id, store_id, category, amount_vnd, expense_date, related_import_order_id, related_sales_order_id, note, created_at, updated_at ON expenses BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data, new_data)
  VALUES (NEW.store_id, 'expenses', NEW.id, 'UPDATE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'category', OLD.category, 'amount_vnd', OLD.amount_vnd, 'expense_date', OLD.expense_date, 'related_import_order_id', OLD.related_import_order_id, 'related_sales_order_id', OLD.related_sales_order_id, 'note', OLD.note, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at), json_object('id', NEW.id, 'store_id', NEW.store_id, 'category', NEW.category, 'amount_vnd', NEW.amount_vnd, 'expense_date', NEW.expense_date, 'related_import_order_id', NEW.related_import_order_id, 'related_sales_order_id', NEW.related_sales_order_id, 'note', NEW.note, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at));
END;
CREATE TRIGGER audit_expenses_delete AFTER DELETE ON expenses BEGIN
  INSERT INTO audit_logs (store_id, table_name, record_id, action, actor, old_data)
  VALUES (OLD.store_id, 'expenses', OLD.id, 'DELETE', (SELECT actor FROM _ctx WHERE id = 1), json_object('id', OLD.id, 'store_id', OLD.store_id, 'category', OLD.category, 'amount_vnd', OLD.amount_vnd, 'expense_date', OLD.expense_date, 'related_import_order_id', OLD.related_import_order_id, 'related_sales_order_id', OLD.related_sales_order_id, 'note', OLD.note, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at));
END;

-- Chủ cửa hàng cuối cùng không bị xóa hoặc hạ quyền (guard_store_members). Cho phép khi cả cửa hàng bị xóa.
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
