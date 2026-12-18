# Migration Report – Supabase/PostgreSQL → Cloudflare D1

## 1. Kết quả tổng quát
| Hạng mục | Trạng thái | Minh chứng |
|---|---|---|
| Đọc toàn bộ hệ thống cũ (12 migration, 56 hàm PL/pgSQL, trigger, RLS, Storage, Realtime, mọi lời gọi Supabase ở frontend) | Hoàn thành | phần 2 |
| Schema D1 tương đương + bảng thay thế Auth/Storage/Realtime | Hoàn thành | `worker/migrations/0001_initial_schema.sql` |
| Port logic nghiệp vụ sang Worker | Hoàn thành | `worker/src/domain/*` |
| Kiểm thử đối chiếu PostgreSQL ↔ D1 | **0 sai lệch / 5.214 thao tác** | `evidence/parity_pg_vs_d1.log` |
| Tạo D1 remote `naw-store` + áp schema | Hoàn thành | `evidence/d1_remote_probe.json` |
| Kiểm tra hành vi trên D1 remote (rollback batch, trigger, UPDATE…FROM, json_each) | 7/7 PASS, đã dọn sạch | `evidence/d1_remote_probe.json` |
| Công cụ xuất dữ liệu + đối soát | Hoàn thành, chạy thử với dữ liệu 1.218 dòng: 16/16 bảng + 6/6 tổng KHỚP | phần 4 |
| Chuyển **dữ liệu thật** từ Supabase | **BLOCKED** – chưa có quyền truy cập project Supabase | ACCEPTANCE_REPORT |
| Hệ thống cũ | Giữ nguyên, không xóa | |

## 2. Ánh xạ hàm PL/pgSQL → Worker
| Nhóm | Hàm gốc | Thay bằng |
|---|---|---|
| Phân quyền | is_store_member, can_write, is_store_owner, assert_can_write, current_user_role | `lib/auth.ts` |
| Đơn bán | save_sales_order, sync_order_stock, order_unrestored_qty, mark_order_shipping, deliver_sales_order, cancel_sales_order, set_order_shipped, return_sales_items, next_code | `domain/sales.ts` |
| Thanh toán | recalc_payment_status, on_payment_change, after_order_fee_change, guard_payment_* | `recalcPaymentStatus` + trigger SQLite |
| Nhập hàng | save_import_order, receive_import_order, set_import_status, update_import_fees, recost_import_order, cancel_import_order, delete_import_order | `domain/imports.ts` |
| Kho | adjust_stock | `routes/store.ts` + `domain/stock.ts` |
| Cửa hàng | create_first_store, add_store_member, remove_store_member, seed_default_categories, guard_store_members | `routes/account.ts`, `routes/store.ts`, trigger |
| Loại SP | rename_product_category, delete_product_category | `routes/store.ts` |
| Hạ tầng | log_audit, touch_updated_at, guard_* (không đổi cửa hàng/mã) | trigger audit (+`_ctx`), cập nhật `updated_at`/`version` tường minh, trigger guard |

## 3. Khác biệt có chủ đích (đã ghi trong DEFECT_REPORT)
- `next_code` dùng số lớn nhất + 1 (bản gốc dùng đếm + 1, có thể trùng mã sau khi xóa đơn nhập) – DEF-N05.
- Kiểm tra quyền trước kiểm tra nghiệp vụ (bản gốc: trigger BEFORE INSERT chạy trước RLS WITH CHECK) – DEF-N06.
- Ảnh cũ được xóa khi sản phẩm/ảnh đại diện đổi ảnh (bản gốc để lại file mồ côi khi staff đổi ảnh).
- Thành viên mới được tạo trực tiếp trong ứng dụng (bản gốc phải vào Supabase Dashboard).

## 4. Quy trình chuyển dữ liệu thật (khi chủ sở hữu đồng ý)
1. **Sao lưu nguồn**: `pg_dump "<SUPABASE_DB_URL>" -Fc -f naw-supabase-$(date +%F).dump` (chỉ đọc); tải bucket `product-images`.
2. **Đóng băng ghi**: thông báo ngừng thao tác trong lúc chuyển (dữ liệu xuất là ảnh chụp nhất quán REPEATABLE READ).
3. **Xuất**: `SOURCE_DATABASE_URL=… node worker/scripts/migration/export-supabase.mjs --out naw-d1-import.sql`
   → `naw-d1-import.sql` + `.manifest.json` (số dòng, checksum, 6 tổng nghiệp vụ, danh sách tài khoản thiếu mật khẩu). File chứa dữ liệu thật: lưu riêng tư.
4. **Nhập**: D1 phải trống (file tự kiểm tra và dừng nếu đã có dữ liệu): `npx wrangler d1 execute naw-store --remote --file naw-d1-import.sql`.
   File tạm tắt trigger trong lúc nạp lịch sử và bật lại ở cuối.
5. **Đối soát**: `wrangler d1 export naw-store --remote --output after.sql`, nạp vào D1 cục bộ, rồi
   `node worker/scripts/migration/reconcile.mjs --manifest naw-d1-import.sql.manifest.json --d1-file <sqlite>` → phải "tất cả KHỚP".
6. **Ảnh**: `NAW_EMAIL=… NAW_PASSWORD=… node worker/scripts/migration/upload-legacy-images.mjs --api https://<worker> --dir ./product-images`.
7. **Tài khoản**: mật khẩu Supabase (bcrypt) vẫn dùng được ở lần đăng nhập đầu (`ALLOW_LEGACY_BCRYPT=1`); tài khoản thiếu mật khẩu: `create-user.mjs`. Khi mọi người đã đăng nhập lại, đặt `ALLOW_LEGACY_BCRYPT=0`.
8. **Chạy thử nghiệm thu** trên dữ liệu thật (checklist ACCEPTANCE_REPORT), rồi mới trỏ người dùng sang hệ thống mới.
9. **Rollback**: hệ thống Supabase cũ vẫn nguyên vẹn; nếu lỗi, tiếp tục dùng bản cũ. D1 có Time Travel 7 ngày.

## 5. Chạy thử quy trình (dữ liệu kiểm thử)
Nguồn: PostgreSQL 19 với migration gốc 001–012, dữ liệu sinh bởi 600 thao tác nghiệp vụ thật (parity seed 8) + 2 tài khoản bcrypt.

| Bảng | Nguồn | D1 | Checksum |
|---|---|---|---|
| users / profiles / stores / store_members | 3 / 3 / 1 / 3 | = | MATCH |
| product_categories / products / customers | 3 / 5 / 26 | = | MATCH |
| import_orders / import_order_items | 37 / 65 | = | MATCH |
| sales_orders / sales_order_items / payments | 72 / 129 / 69 | = | MATCH |
| stock_movements / audit_logs / expenses / suppliers | 173 / 629 / 0 / 0 | = | MATCH |
| Tổng tồn (đơn vị) / giá trị tồn | 92 / 10.616.427đ | = | MATCH |
| Tiền ròng đã thu / tiền hàng đơn chưa hủy / chi phí / tổng biến động kho | 5.265.000đ / 34.947.588đ / 0 / 92 | = | MATCH |

Sau khi nhập: chủ cửa hàng đăng nhập bằng mật khẩu bcrypt cũ → thành công, hash được nâng cấp PBKDF2; 41 trigger được khôi phục; trigger "đơn đã hủy không thu thêm" hoạt động; danh sách 72 đơn đọc được qua API; nạp lại lần hai bị chặn (database không trống).
