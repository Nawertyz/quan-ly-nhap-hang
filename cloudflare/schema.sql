-- Staging only. Workers must supply UUIDs, authenticated actor IDs and UTC timestamps.

CREATE TABLE auth_identities (id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*')) STRICT;

CREATE TABLE audit_logs (
    id INTEGER NOT NULL,
    store_id TEXT CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    table_name TEXT NOT NULL,
    record_id TEXT,
    action TEXT NOT NULL,
    actor TEXT CHECK (length(actor) = 36 AND substr(actor,9,1) = '-' AND substr(actor,14,1) = '-' AND substr(actor,19,1) = '-' AND substr(actor,24,1) = '-' AND length(replace(actor,'-','')) = 32 AND replace(actor,'-','') NOT GLOB '*[^0-9a-f]*'),
    old_data TEXT CHECK (json_valid(old_data)),
    new_data TEXT CHECK (json_valid(new_data)),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT audit_logs_pkey PRIMARY KEY (id)
) STRICT;

CREATE TABLE customers (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    name TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    notes TEXT,
    version INTEGER DEFAULT 1 NOT NULL CHECK (version BETWEEN -2147483648 AND 2147483647),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT customers_name_check CHECK (((length(name) >= 1) AND (length(name) <= 200))),
    CONSTRAINT customers_pkey PRIMARY KEY (id),
    CONSTRAINT customers_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE expenses (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    category TEXT NOT NULL,
    amount_vnd INTEGER NOT NULL,
    expense_date TEXT DEFAULT CURRENT_DATE NOT NULL CHECK (date(expense_date, '+0 days') IS expense_date),
    related_import_order_id TEXT CHECK (length(related_import_order_id) = 36 AND substr(related_import_order_id,9,1) = '-' AND substr(related_import_order_id,14,1) = '-' AND substr(related_import_order_id,19,1) = '-' AND substr(related_import_order_id,24,1) = '-' AND length(replace(related_import_order_id,'-','')) = 32 AND replace(related_import_order_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    related_sales_order_id TEXT CHECK (length(related_sales_order_id) = 36 AND substr(related_sales_order_id,9,1) = '-' AND substr(related_sales_order_id,14,1) = '-' AND substr(related_sales_order_id,19,1) = '-' AND substr(related_sales_order_id,24,1) = '-' AND length(replace(related_sales_order_id,'-','')) = 32 AND replace(related_sales_order_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    note TEXT,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT expenses_amount_vnd_check CHECK ((amount_vnd > 0)),
    CONSTRAINT expenses_pkey PRIMARY KEY (id),
    CONSTRAINT expenses_related_import_order_id_fkey FOREIGN KEY (related_import_order_id) REFERENCES import_orders(id) ON DELETE SET NULL,
    CONSTRAINT expenses_related_sales_order_id_fkey FOREIGN KEY (related_sales_order_id) REFERENCES sales_orders(id) ON DELETE SET NULL,
    CONSTRAINT expenses_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE import_order_items (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    import_order_id TEXT NOT NULL CHECK (length(import_order_id) = 36 AND substr(import_order_id,9,1) = '-' AND substr(import_order_id,14,1) = '-' AND substr(import_order_id,19,1) = '-' AND substr(import_order_id,24,1) = '-' AND length(replace(import_order_id,'-','')) = 32 AND replace(import_order_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    product_id TEXT NOT NULL CHECK (length(product_id) = 36 AND substr(product_id,9,1) = '-' AND substr(product_id,14,1) = '-' AND substr(product_id,19,1) = '-' AND substr(product_id,24,1) = '-' AND length(replace(product_id,'-','')) = 32 AND replace(product_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    product_name_snapshot TEXT NOT NULL,
    sku_snapshot TEXT NOT NULL,
    variant TEXT,
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN -2147483648 AND 2147483647),
    -- numeric(14,2) stored as scaled integer, scale 2
    unit_price_cny INTEGER NOT NULL CHECK (unit_price_cny BETWEEN -99999999999999 AND 99999999999999),
    unit_cost_vnd INTEGER,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    -- numeric(10,3) stored as scaled integer, scale 3
    weight_kg INTEGER DEFAULT 0 NOT NULL CHECK (weight_kg BETWEEN -9999999999 AND 9999999999),
    CONSTRAINT import_order_items_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT import_order_items_unit_cost_vnd_check CHECK (((unit_cost_vnd IS NULL) OR (unit_cost_vnd >= 0))),
    CONSTRAINT import_order_items_unit_price_cny_check CHECK ((unit_price_cny >= (0))),
    CONSTRAINT import_order_items_weight_kg_check CHECK ((weight_kg >= (0))),
    CONSTRAINT import_order_items_pkey PRIMARY KEY (id),
    CONSTRAINT import_order_items_import_order_id_fkey FOREIGN KEY (import_order_id) REFERENCES import_orders(id) ON DELETE CASCADE,
    CONSTRAINT import_order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
    CONSTRAINT import_order_items_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE import_orders (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    import_code TEXT NOT NULL,
    supplier_id TEXT CHECK (length(supplier_id) = 36 AND substr(supplier_id,9,1) = '-' AND substr(supplier_id,14,1) = '-' AND substr(supplier_id,19,1) = '-' AND substr(supplier_id,24,1) = '-' AND length(replace(supplier_id,'-','')) = 32 AND replace(supplier_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    supplier_name TEXT,
    ordered_at TEXT DEFAULT CURRENT_DATE NOT NULL CHECK (date(ordered_at, '+0 days') IS ordered_at),
    -- numeric(12,4) stored as scaled integer, scale 4
    exchange_rate_vnd_per_cny INTEGER NOT NULL CHECK (exchange_rate_vnd_per_cny BETWEEN -999999999999 AND 999999999999),
    -- numeric(14,2) stored as scaled integer, scale 2
    domestic_shipping_cny INTEGER DEFAULT 0 NOT NULL CHECK (domestic_shipping_cny BETWEEN -99999999999999 AND 99999999999999),
    consignment_shipping_vnd INTEGER,
    warehouse_to_home_shipping_vnd INTEGER,
    status TEXT DEFAULT 'ordered' NOT NULL,
    received_at TEXT,
    notes TEXT,
    version INTEGER DEFAULT 1 NOT NULL CHECK (version BETWEEN -2147483648 AND 2147483647),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    consignment_per_kg_vnd INTEGER,
    -- numeric(10,3) stored as scaled integer, scale 3
    total_weight_kg INTEGER CHECK (total_weight_kg BETWEEN -9999999999 AND 9999999999),
    CONSTRAINT import_orders_consignment_per_kg_vnd_check CHECK (((consignment_per_kg_vnd IS NULL) OR (consignment_per_kg_vnd >= 0))),
    CONSTRAINT import_orders_consignment_shipping_vnd_check CHECK (((consignment_shipping_vnd IS NULL) OR (consignment_shipping_vnd >= 0))),
    CONSTRAINT import_orders_domestic_shipping_cny_check CHECK ((domestic_shipping_cny >= (0))),
    CONSTRAINT import_orders_exchange_rate_vnd_per_cny_check CHECK ((exchange_rate_vnd_per_cny > (0))),
    CONSTRAINT import_orders_status_check CHECK ((status IN ('ordered', 'shipping', 'received', 'cancelled'))),
    CONSTRAINT import_orders_total_weight_kg_check CHECK (((total_weight_kg IS NULL) OR (total_weight_kg >= (0)))),
    CONSTRAINT import_orders_warehouse_to_home_shipping_vnd_check CHECK (((warehouse_to_home_shipping_vnd IS NULL) OR (warehouse_to_home_shipping_vnd >= 0))),
    CONSTRAINT import_orders_pkey PRIMARY KEY (id),
    CONSTRAINT import_orders_store_id_import_code_key UNIQUE (store_id, import_code),
    CONSTRAINT import_orders_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
    CONSTRAINT import_orders_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT
) STRICT;

CREATE TABLE payments (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    sales_order_id TEXT NOT NULL CHECK (length(sales_order_id) = 36 AND substr(sales_order_id,9,1) = '-' AND substr(sales_order_id,14,1) = '-' AND substr(sales_order_id,19,1) = '-' AND substr(sales_order_id,24,1) = '-' AND length(replace(sales_order_id,'-','')) = 32 AND replace(sales_order_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    kind TEXT DEFAULT 'payment' NOT NULL,
    is_deposit INTEGER DEFAULT 0 NOT NULL CHECK (is_deposit IN (0, 1)),
    amount_vnd INTEGER NOT NULL,
    payment_method TEXT DEFAULT 'cash' NOT NULL,
    payment_date TEXT DEFAULT CURRENT_DATE NOT NULL CHECK (date(payment_date, '+0 days') IS payment_date),
    note TEXT,
    created_by TEXT CHECK (length(created_by) = 36 AND substr(created_by,9,1) = '-' AND substr(created_by,14,1) = '-' AND substr(created_by,19,1) = '-' AND substr(created_by,24,1) = '-' AND length(replace(created_by,'-','')) = 32 AND replace(created_by,'-','') NOT GLOB '*[^0-9a-f]*'),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT payments_amount_vnd_check CHECK ((amount_vnd > 0)),
    CONSTRAINT payments_kind_check CHECK ((kind IN ('payment', 'refund', 'forfeit'))),
    CONSTRAINT payments_payment_method_check CHECK ((payment_method IN ('cash', 'transfer', 'other'))),
    CONSTRAINT payments_pkey PRIMARY KEY (id),
    CONSTRAINT payments_sales_order_id_fkey FOREIGN KEY (sales_order_id) REFERENCES sales_orders(id) ON DELETE RESTRICT,
    CONSTRAINT payments_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE product_categories (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    name TEXT NOT NULL,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT product_categories_name_check CHECK (((length(trim(name)) >= 1) AND (length(trim(name)) <= 60))),
    CONSTRAINT product_categories_pkey PRIMARY KEY (id),
    CONSTRAINT product_categories_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE products (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    sku TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT,
    image_url TEXT,
    -- numeric(14,2) stored as scaled integer, scale 2
    reference_price_cny INTEGER CHECK (reference_price_cny BETWEEN -99999999999999 AND 99999999999999),
    -- numeric(12,4) stored as scaled integer, scale 4
    reference_rate_vnd_per_cny INTEGER CHECK (reference_rate_vnd_per_cny BETWEEN -999999999999 AND 999999999999),
    selling_price_vnd INTEGER DEFAULT 0 NOT NULL,
    avg_cost_vnd INTEGER DEFAULT 0 NOT NULL,
    stock_quantity INTEGER DEFAULT 0 NOT NULL CHECK (stock_quantity BETWEEN -2147483648 AND 2147483647),
    low_stock_threshold INTEGER DEFAULT 3 NOT NULL CHECK (low_stock_threshold BETWEEN -2147483648 AND 2147483647),
    is_active INTEGER DEFAULT 1 NOT NULL CHECK (is_active IN (0, 1)),
    version INTEGER DEFAULT 1 NOT NULL CHECK (version BETWEEN -2147483648 AND 2147483647),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT products_avg_cost_vnd_check CHECK ((avg_cost_vnd >= 0)),
    CONSTRAINT products_low_stock_threshold_check CHECK ((low_stock_threshold >= 0)),
    CONSTRAINT products_name_check CHECK (((length(name) >= 1) AND (length(name) <= 200))),
    CONSTRAINT products_reference_price_cny_check CHECK (((reference_price_cny IS NULL) OR (reference_price_cny >= (0)))),
    CONSTRAINT products_reference_rate_vnd_per_cny_check CHECK (((reference_rate_vnd_per_cny IS NULL) OR (reference_rate_vnd_per_cny > (0)))),
    CONSTRAINT products_selling_price_vnd_check CHECK ((selling_price_vnd >= 0)),
    CONSTRAINT products_sku_check CHECK (((length(sku) >= 1) AND (length(sku) <= 60))),
    CONSTRAINT products_stock_quantity_check CHECK ((stock_quantity >= 0)),
    CONSTRAINT products_pkey PRIMARY KEY (id),
    CONSTRAINT products_store_id_sku_key UNIQUE (store_id, sku),
    CONSTRAINT products_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE profiles (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    display_name TEXT DEFAULT '' NOT NULL,
    avatar_url TEXT,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT profiles_pkey PRIMARY KEY (id),
    CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth_identities(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE sales_order_items (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    sales_order_id TEXT NOT NULL CHECK (length(sales_order_id) = 36 AND substr(sales_order_id,9,1) = '-' AND substr(sales_order_id,14,1) = '-' AND substr(sales_order_id,19,1) = '-' AND substr(sales_order_id,24,1) = '-' AND length(replace(sales_order_id,'-','')) = 32 AND replace(sales_order_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    product_id TEXT NOT NULL CHECK (length(product_id) = 36 AND substr(product_id,9,1) = '-' AND substr(product_id,14,1) = '-' AND substr(product_id,19,1) = '-' AND substr(product_id,24,1) = '-' AND length(replace(product_id,'-','')) = 32 AND replace(product_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    product_name_snapshot TEXT NOT NULL,
    sku_snapshot TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN -2147483648 AND 2147483647),
    selling_price_vnd INTEGER NOT NULL,
    unit_cost_vnd_snapshot INTEGER,
    returned_quantity INTEGER DEFAULT 0 NOT NULL CHECK (returned_quantity BETWEEN -2147483648 AND 2147483647),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT sales_order_items_check CHECK (((returned_quantity >= 0) AND (returned_quantity <= quantity))),
    CONSTRAINT sales_order_items_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT sales_order_items_selling_price_vnd_check CHECK ((selling_price_vnd >= 0)),
    CONSTRAINT sales_order_items_unit_cost_vnd_snapshot_check CHECK (((unit_cost_vnd_snapshot IS NULL) OR (unit_cost_vnd_snapshot >= 0))),
    CONSTRAINT sales_order_items_pkey PRIMARY KEY (id),
    CONSTRAINT sales_order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
    CONSTRAINT sales_order_items_sales_order_id_fkey FOREIGN KEY (sales_order_id) REFERENCES sales_orders(id) ON DELETE CASCADE,
    CONSTRAINT sales_order_items_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE sales_orders (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    order_code TEXT NOT NULL,
    customer_id TEXT NOT NULL CHECK (length(customer_id) = 36 AND substr(customer_id,9,1) = '-' AND substr(customer_id,14,1) = '-' AND substr(customer_id,19,1) = '-' AND substr(customer_id,24,1) = '-' AND length(replace(customer_id,'-','')) = 32 AND replace(customer_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    order_date TEXT DEFAULT CURRENT_DATE NOT NULL CHECK (date(order_date, '+0 days') IS order_date),
    delivery_method TEXT NOT NULL,
    carrier_name TEXT,
    tracking_number TEXT,
    customer_shipping_fee_vnd INTEGER DEFAULT 0 NOT NULL,
    actual_shipping_cost_vnd INTEGER,
    deposit_amount_vnd INTEGER DEFAULT 0 NOT NULL,
    payment_status TEXT DEFAULT 'unpaid' NOT NULL,
    delivery_status TEXT DEFAULT 'pending' NOT NULL,
    delivered_at TEXT,
    cancelled_at TEXT,
    cancel_reason TEXT,
    notes TEXT,
    version INTEGER DEFAULT 1 NOT NULL CHECK (version BETWEEN -2147483648 AND 2147483647),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    shipped_at TEXT,
    CONSTRAINT sales_orders_actual_shipping_cost_vnd_check CHECK (((actual_shipping_cost_vnd IS NULL) OR (actual_shipping_cost_vnd >= 0))),
    CONSTRAINT sales_orders_customer_shipping_fee_vnd_check CHECK ((customer_shipping_fee_vnd >= 0)),
    CONSTRAINT sales_orders_delivery_method_check CHECK ((delivery_method IN ('self', 'ghn', 'ghtk', 'shopee_express', 'other', 'pickup'))),
    CONSTRAINT sales_orders_delivery_status_check CHECK ((delivery_status IN ('pending', 'shipping', 'delivered', 'cancelled'))),
    CONSTRAINT sales_orders_deposit_amount_vnd_check CHECK ((deposit_amount_vnd >= 0)),
    CONSTRAINT sales_orders_payment_status_check CHECK ((payment_status IN ('unpaid', 'partial', 'paid', 'overpaid', 'refund_due', 'refunded'))),
    CONSTRAINT sales_orders_pkey PRIMARY KEY (id),
    CONSTRAINT sales_orders_store_id_order_code_key UNIQUE (store_id, order_code),
    CONSTRAINT sales_orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
    CONSTRAINT sales_orders_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE stock_movements (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    product_id TEXT NOT NULL CHECK (length(product_id) = 36 AND substr(product_id,9,1) = '-' AND substr(product_id,14,1) = '-' AND substr(product_id,19,1) = '-' AND substr(product_id,24,1) = '-' AND length(replace(product_id,'-','')) = 32 AND replace(product_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    movement_type TEXT NOT NULL,
    quantity_delta INTEGER NOT NULL CHECK (quantity_delta BETWEEN -2147483648 AND 2147483647),
    unit_cost_vnd INTEGER,
    stock_after INTEGER NOT NULL CHECK (stock_after BETWEEN -2147483648 AND 2147483647),
    import_order_id TEXT CHECK (length(import_order_id) = 36 AND substr(import_order_id,9,1) = '-' AND substr(import_order_id,14,1) = '-' AND substr(import_order_id,19,1) = '-' AND substr(import_order_id,24,1) = '-' AND length(replace(import_order_id,'-','')) = 32 AND replace(import_order_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    sales_order_id TEXT CHECK (length(sales_order_id) = 36 AND substr(sales_order_id,9,1) = '-' AND substr(sales_order_id,14,1) = '-' AND substr(sales_order_id,19,1) = '-' AND substr(sales_order_id,24,1) = '-' AND length(replace(sales_order_id,'-','')) = 32 AND replace(sales_order_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    note TEXT,
    created_by TEXT CHECK (length(created_by) = 36 AND substr(created_by,9,1) = '-' AND substr(created_by,14,1) = '-' AND substr(created_by,19,1) = '-' AND substr(created_by,24,1) = '-' AND length(replace(created_by,'-','')) = 32 AND replace(created_by,'-','') NOT GLOB '*[^0-9a-f]*'),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT stock_movements_movement_type_check CHECK ((movement_type IN ('import', 'sale', 'return', 'adjustment'))),
    CONSTRAINT stock_movements_quantity_delta_check CHECK ((quantity_delta <> 0)),
    CONSTRAINT stock_movements_pkey PRIMARY KEY (id),
    CONSTRAINT stock_movements_import_order_id_fkey FOREIGN KEY (import_order_id) REFERENCES import_orders(id) ON DELETE SET NULL,
    CONSTRAINT stock_movements_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
    CONSTRAINT stock_movements_sales_order_id_fkey FOREIGN KEY (sales_order_id) REFERENCES sales_orders(id) ON DELETE SET NULL,
    CONSTRAINT stock_movements_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE store_members (
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    user_id TEXT NOT NULL CHECK (length(user_id) = 36 AND substr(user_id,9,1) = '-' AND substr(user_id,14,1) = '-' AND substr(user_id,19,1) = '-' AND substr(user_id,24,1) = '-' AND length(replace(user_id,'-','')) = 32 AND replace(user_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    role TEXT NOT NULL,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT store_members_role_check CHECK ((role IN ('owner', 'staff', 'viewer'))),
    CONSTRAINT store_members_pkey PRIMARY KEY (store_id, user_id),
    CONSTRAINT store_members_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE,
    CONSTRAINT store_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth_identities(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE stores (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    name TEXT NOT NULL,
    is_demo INTEGER DEFAULT 0 NOT NULL CHECK (is_demo IN (0, 1)),
    default_low_stock_threshold INTEGER DEFAULT 3 NOT NULL CHECK (default_low_stock_threshold BETWEEN -2147483648 AND 2147483647),
    costing_method TEXT DEFAULT 'weighted_average' NOT NULL,
    allow_oversell INTEGER DEFAULT 0 NOT NULL CHECK (allow_oversell IN (0, 1)),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    allow_delete_imports INTEGER DEFAULT 0 NOT NULL CHECK (allow_delete_imports IN (0, 1)),
    CONSTRAINT stores_costing_method_check CHECK ((costing_method = 'weighted_average')),
    CONSTRAINT stores_default_low_stock_threshold_check CHECK ((default_low_stock_threshold >= 0)),
    CONSTRAINT stores_name_check CHECK (((length(name) >= 1) AND (length(name) <= 120))),
    CONSTRAINT stores_pkey PRIMARY KEY (id)
) STRICT;

CREATE TABLE suppliers (
    id TEXT NOT NULL CHECK (length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
    store_id TEXT NOT NULL CHECK (length(store_id) = 36 AND substr(store_id,9,1) = '-' AND substr(store_id,14,1) = '-' AND substr(store_id,19,1) = '-' AND substr(store_id,24,1) = '-' AND length(replace(store_id,'-','')) = 32 AND replace(store_id,'-','') NOT GLOB '*[^0-9a-f]*'),
    name TEXT NOT NULL,
    contact TEXT,
    notes TEXT,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
    CONSTRAINT suppliers_name_check CHECK (((length(name) >= 1) AND (length(name) <= 200))),
    CONSTRAINT suppliers_pkey PRIMARY KEY (id),
    CONSTRAINT suppliers_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
) STRICT;

CREATE INDEX audit_logs_store_idx ON audit_logs (store_id, created_at DESC);

CREATE INDEX customers_phone_idx ON customers (store_id, phone);

CREATE INDEX customers_store_idx ON customers (store_id);

CREATE INDEX expenses_store_date_idx ON expenses (store_id, expense_date DESC);

CREATE INDEX import_items_order_idx ON import_order_items (import_order_id);

CREATE INDEX import_orders_store_date_idx ON import_orders (store_id, ordered_at DESC);

CREATE INDEX payments_order_idx ON payments (sales_order_id);

CREATE UNIQUE INDEX product_categories_store_name_uq ON product_categories (store_id, lower(trim(name)));

CREATE INDEX products_store_idx ON products (store_id);

CREATE INDEX sales_items_order_idx ON sales_order_items (sales_order_id);

CREATE INDEX sales_orders_customer_idx ON sales_orders (customer_id);

CREATE INDEX sales_orders_status_idx ON sales_orders (store_id, delivery_status);

CREATE INDEX sales_orders_store_date_idx ON sales_orders (store_id, order_date DESC);

CREATE INDEX stock_movements_product_idx ON stock_movements (product_id, created_at DESC);

CREATE INDEX stock_movements_store_idx ON stock_movements (store_id, created_at DESC);

CREATE INDEX store_members_user_idx ON store_members (user_id);

CREATE INDEX suppliers_store_idx ON suppliers (store_id);
