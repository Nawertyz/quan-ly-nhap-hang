# Naw Store · Quản lý nhập hàng và bán hàng

Naw Store quản lý hàng nhập từ Trung Quốc, tồn kho, đơn khách mua, công nợ và lợi nhuận. Nhân viên dùng trình duyệt trên điện thoại hoặc máy tính. Chủ cửa hàng thiết lập tài khoản và cấp quyền.

## Nếu đã có tài khoản

Mở địa chỉ cửa hàng do quản trị viên cung cấp, đăng nhập bằng email và mật khẩu, sau đó chọn **Tổng quan**. Nếu chưa thấy cửa hàng, hãy kiểm tra với chủ cửa hàng xem email đã được thêm vào đúng cửa hàng chưa.

## Từ lúc nhập hàng đến khi thu tiền

1. Trong **Sản phẩm**, tạo mã SKU, nhập tên và giá bán. Dùng một mã riêng cho mỗi mặt hàng cần theo dõi tồn kho.
2. Mở **Nhập hàng**, tạo đơn, nhập tỷ giá của đơn, sản phẩm, số lượng, đơn giá CNY và các khoản vận chuyển đã biết. Lưu đơn để theo dõi.
3. Khi hàng về, kiểm tra số lượng thực nhận rồi xác nhận nhập kho. Mở lại **Sản phẩm** để xem tồn và giá vốn.
4. Thêm hoặc chọn khách trong **Khách hàng**. Vào **Đơn khách mua** để tạo đơn bán, nhập số lượng, phương thức giao và khoản đặt cọc nếu có.
5. Cập nhật trạng thái gửi hàng, giao hàng và các khoản thanh toán. Nếu khách trả một phần đơn đã giao, mở đơn và chọn **Trả hàng**.
6. Ghi các khoản như bao bì và quảng cáo vào **Chi phí**. Tránh nhập lại khoản vận chuyển đã ghi ở đơn nhập.
7. Mở **Báo cáo**, chọn thời gian cần xem và chọn **Xuất Excel** nếu muốn lưu bảng tính. **Tổng quan** giúp theo dõi đơn chưa giao, khoản nợ và khoản cần hoàn.

## Tồn kho thay đổi khi nào?

Ví dụ bạn đã nhập kho 10 sản phẩm và vừa tạo đơn bán 3 sản phẩm. Tồn còn 7 ngay khi tạo đơn. Khi giao thành công, tồn vẫn là 7. Nếu khách trả lại 1 sản phẩm và bạn ghi nhận trả hàng, tồn tăng lên 8.

Kho tăng khi xác nhận nhập hàng. Khi sửa đơn chưa giao, hệ thống chỉ điều chỉnh phần chênh lệch. Đơn hủy hoàn lại số đã giữ. Tiền cọc và trạng thái giao được theo dõi riêng để phân biệt số tiền đã thu và số hàng đã giao.

## Cài đặt cho cửa hàng mới

Trên GitHub, mở thư mục gốc của dự án ở nhánh đang xem, chọn **Code → Download ZIP** rồi giải nén. Nếu đã có mã nguồn, bạn có thể bỏ qua bước này.

Giao diện dùng React và Vite. Bản đang chạy cần Supabase để đăng nhập, lưu dữ liệu PostgreSQL và quản lý ảnh. Cấu hình Cloudflare trong nhánh QA phục vụ thử nghiệm.

### 1. Chuẩn bị Supabase

1. Tạo dự án riêng cho cửa hàng. Trong phần Authentication, tắt đăng ký tự do trước khi tạo chủ cửa hàng đầu tiên.
2. Với database **mới, trống**, mở SQL Editor và chạy từng tệp đánh số trong [supabase/migrations](supabase/migrations/) theo thứ tự từ `001_initial_schema.sql` đến `012_shopee_express.sql`. Chờ từng tệp chạy xong trước khi chuyển sang tệp tiếp theo. Không chạy thêm `setup_full.sql` sau chuỗi này.
3. Lấy Project URL và khóa công khai dành cho trình duyệt. Không đưa khóa `service_role` vào giao diện.
4. Trong **Authentication → Users**, tạo người dùng đầu tiên bằng email của chủ cửa hàng và xác nhận tài khoản.

Nếu tiếp quản cửa hàng có dữ liệu, hãy sao lưu và xác định các migration đã chạy trước khi áp dụng phần còn thiếu. Migration 011 có thể điều chỉnh tồn cho các đơn đã tạo nhưng chưa giao.

### 2. Cài và mở giao diện

Cài Node.js 24 và npm. Mở PowerShell ở thư mục chứa `package.json` rồi chạy các lệnh sau.

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Trong `.env`, đặt `VITE_SUPABASE_URL` bằng Project URL và `VITE_SUPABASE_ANON_KEY` bằng khóa công khai ở bước trên. Lưu tệp rồi chạy `npm run dev`. Mở [http://localhost:5173](http://localhost:5173) hoặc địa chỉ Vite in ra.

### 3. Tạo cửa hàng và cấp quyền

Đăng nhập bằng tài khoản đầu tiên. Trên màn hình **Chưa có cửa hàng**, chọn **Tạo cửa hàng Naw Store**. Nút này chỉ dành cho lần khởi tạo khi hệ thống chưa có cửa hàng nào.

Để cấp quyền cho người khác, tạo tài khoản của họ trong **Authentication → Users** trên Supabase. Sau đó đăng nhập Naw Store bằng tài khoản chủ cửa hàng.

1. Vào **Cài đặt → Thành viên & quyền → Thêm thành viên**.
2. Nhập đúng email vừa tạo. Chọn **Nhân viên (xem và nhập liệu)** để cho phép thao tác đơn hàng hoặc **Chỉ xem** nếu người đó chỉ cần đọc dữ liệu. Chỉ cấp **Chủ cửa hàng** cho người cần quản trị.
3. Nhấn **Thêm** và kiểm tra tên thành viên trong danh sách.

## Cách lưu và sao lưu dữ liệu

Supabase Auth xác định người dùng. PostgreSQL kiểm tra tư cách thành viên và vai trò của họ khi đọc hoặc ghi dữ liệu. Ảnh sản phẩm và ảnh đại diện được lưu trong hai bucket riêng. Sau khi đổi cấu hình `.env`, khởi động lại Vite.

Chọn **Cài đặt → Xuất toàn bộ (Excel)** để tải các bảng phục vụ đối chiếu. Để khôi phục đầy đủ, cần sao lưu riêng database, tài khoản và ảnh. Thử khôi phục trên môi trường cách ly trước khi dùng dữ liệu thật.

Để tạo giao diện triển khai, chạy `npm run build`. Kết quả nằm trong `dist/`. Máy chủ phục vụ giao diện cần trả về `index.html` khi mở trực tiếp đường dẫn như `/orders`.
