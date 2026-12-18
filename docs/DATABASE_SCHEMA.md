# Database Schema – D1 `naw-store`

Nguồn duy nhất: `worker/migrations/0001_initial_schema.sql` (sinh bởi `scripts/dev/generate_d1_schema.py`).
23 bảng · 25 chỉ mục · 41 trigger (đã áp dụng trên D1 remote, sha256 `6906f899…656d`).

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--|| profiles : has
  users ||--o{ store_members : joins
  stores ||--o{ store_members : has
  stores ||--|| store_changes : counter
  stores ||--o{ product_categories : has
  stores ||--o{ products : has
  stores ||--o{ customers : has
  stores ||--o{ suppliers : has
  stores ||--o{ import_orders : has
  import_orders ||--o{ import_order_items : contains
  products ||--o{ import_order_items : in
  customers ||--o{ sales_orders : places
  sales_orders ||--o{ sales_order_items : contains
  products ||--o{ sales_order_items : in
  sales_orders ||--o{ payments : has
  stores ||--o{ expenses : has
  products ||--o{ stock_movements : logs
  sales_orders |o--o{ stock_movements : causes
  import_orders |o--o{ stock_movements : causes
  stores ||--o{ audit_logs : logs
  stores ||--o{ files : "product-images"
```

## Quy ước kiểu
| PostgreSQL | D1 | Ghi chú |
|---|---|---|
| uuid | TEXT | giữ nguyên giá trị (chữ thường) |
| bigint VND | INTEGER | đồng |
| numeric(14,2) CNY | INTEGER `*_x100` | API trả lại số thập phân |
| numeric(12,4) tỷ giá | INTEGER `*_x10000` | |
| numeric(10,3) kg | INTEGER `*_g` (gram) | |
| timestamptz | TEXT ISO 8601 UTC, ms | `2026-12-16T03:04:05.678Z` |
| date | TEXT `YYYY-MM-DD` | ngày theo giờ Việt Nam |
| boolean | INTEGER 0/1 + CHECK | |
| jsonb (audit) | TEXT JSON | |

## Cột/bảng bổ sung
- `rev` (products, import_orders, sales_orders): bộ đếm nội bộ cho ADR-02, không trả qua API.
- `_ctx` (người thao tác cho trigger audit), `_assert` (điều kiện batch), `store_changes` (đồng bộ), `sessions`, `login_attempts`, `files`.
- `position` (dòng đơn), `seq` (thứ tự lịch sử kho trong cùng thời điểm).

## Ràng buộc chính
CHECK cho mọi trạng thái/enum, số tiền ≥ 0 (thanh toán/chi phí > 0), tồn ≥ 0, `returned_quantity ≤ quantity`, UNIQUE (store, sku/order_code/import_code), UNIQUE (store, lower(name)) cho loại, FK có CASCADE/RESTRICT/SET NULL như bản gốc.
