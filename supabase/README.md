> **HỆ THỐNG CŨ (legacy).** Từ phiên bản 2.0 ứng dụng chạy trên Cloudflare Workers + D1 (`worker/`). Thư mục này giữ lại làm chuẩn đối chiếu (kiểm thử parity) và để rollback cho tới khi chủ cửa hàng đồng ý chuyển đổi chính thức. Không dùng cho triển khai mới.

# Thư mục supabase

- `migrations/001_initial_schema.sql` – chạy một lần trong SQL Editor để tạo toàn bộ cơ sở dữ liệu, RLS, hàm nghiệp vụ, bucket ảnh.
- `migrations/002_product_categories.sql` – thêm bảng loại sản phẩm (xe ô tô, xe máy, hoa… do chủ cửa hàng tự quản lý). Chạy một lần sau 001.
- `migrations/003_import_shipping_status.sql` – thêm trạng thái đơn nhập "Đang giao" + hàm đổi trạng thái. **Bắt buộc chạy một lần** (SQL Editor) sau 002 nếu đã có dữ liệu; `setup_full.sql` đã gộp sẵn cho DB mới.
- `migrations/004_lock_closed_orders.sql` – khóa các cột ảnh hưởng doanh thu của đơn đã giao/đã hủy khi sửa qua API. **Chạy một lần** sau 003 nếu đã có dữ liệu; `setup_full.sql` đã gộp sẵn.
- `migrations/005_delete_import_order.sql` – thêm công tắc `stores.allow_delete_imports` (mặc định tắt) + hàm `delete_import_order` (chỉ owner, hoàn tồn/giá vốn khi xóa đơn đã nhập kho). **Chạy một lần** sau 004 nếu đã có dữ liệu; `setup_full.sql` đã gộp sẵn.
- `migrations/006_equal_domestic_shipping.sql` – đổi cách phân bổ ship nội địa TQ sang chia đều theo số lượng (hàm `receive_import_order`). **Chạy một lần** sau 005 nếu đã có dữ liệu; `setup_full.sql` đã gộp sẵn. Đơn đã nhập kho giữ giá vốn cũ.
- `migrations/007_shipped_flag_cancel_deposit.sql` – thêm cột `sales_orders.shipped_at` (đơn đã gửi hàng chưa), hủy đơn có thể giữ/hoàn cọc ngay (`cancel_sales_order` thêm 2 tham số tùy chọn), hàm `set_order_shipped`. **Chạy một lần** sau 006 nếu đã có dữ liệu; `setup_full.sql` đã gộp sẵn. Đơn hủy cũ: coi là đã gửi nếu từng giao thành công hoặc đã nhập phí ship thực tế > 0.
- `migrations/012_shopee_express.sql` – thêm hình thức vận chuyển Shopee Express. **Chạy một lần** sau 011 nếu đã có dữ liệu; `setup_full.sql` đã gộp sẵn.
- `seed.sql` – dữ liệu DEMO (cửa hàng riêng, chạy thủ công, sửa email trước khi chạy).
- `tests/` – kiểm thử SQL; chạy `bash supabase/tests/run-local.sh` trên PostgreSQL thường (không chạy trên Supabase thật).

Xem hướng dẫn đầy đủ ở `README.md` gốc.
