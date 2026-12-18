# Defect Report – Naw Store

| ID | Mức | Mô tả | Phát hiện bởi | Xử lý | Trạng thái |
|---|---|---|---|---|---|
| DEF-N01 | Thấp | Bộ test SQL gốc `10_business_and_rls.sql` còn kỳ vọng "tạo đơn chưa trừ tồn" – lỗi thời so với migration 011 (giữ hàng khi tạo đơn) | Chạy baseline trên PostgreSQL thật (`evidence/baseline_pg_sql_tests.log`) | Kỳ vọng đúng (giữ hàng khi tạo) được viết lại trong `business.test.ts` | Đóng |
| DEF-N02 | Thấp | Test gốc 12 lỗi "Không tìm thấy đơn hàng" (dữ liệu mẫu D1 không tồn tại trong file đó), test 13 dòng 55 lỗi kiểm tra trạng thái giao | Baseline | Hệ thống cũ không còn được phát triển; các kiểm tra tương ứng (viewer không trả hàng, staff không đổi trạng thái tùy ý – API mới không có endpoint sửa trạng thái trực tiếp) có test mới | Đóng (thay thế) |
| DEF-N03 | Trung bình | PostgREST trả 0 dòng cho cả "không có quyền", "không tồn tại" và "sai phiên bản" ⇒ giao diện báo nhầm "đã cập nhật ở thiết bị khác" | Kiểm thử parity | API mới trả 403 / 404 / 40001 riêng biệt | Đóng |
| DEF-N04 | Trung bình | Thêm nhân viên phải tạo user trong Supabase Dashboard; không có cách đặt lại mật khẩu cho nhân viên | Rà soát nghiệp vụ | Owner tạo tài khoản kèm mật khẩu ban đầu, đặt lại mật khẩu thành viên trong Cài đặt | Đóng |
| DEF-N05 | Trung bình | `next_code` = đếm + 1 ⇒ trùng mã (lỗi unique) sau khi xóa một đơn nhập trong ngày | Rà soát hàm PL/pgSQL | Dùng số lớn nhất + 1, thử lại khi trùng do đồng thời | Đóng |
| DEF-N06 | Thấp | Người chỉ xem gửi hoàn tiền vượt mức nhận thông báo nghiệp vụ thay vì "không có quyền" (trigger BEFORE chạy trước RLS) | Parity seed 3 | Kiểm tra quyền trước | Đóng |
| DEF-N07 | Thấp | Staff đổi ảnh sản phẩm để lại file mồ côi (chỉ owner xóa được file) | Rà soát Storage policy | Máy chủ xóa ảnh cũ trong cùng batch khi đổi ảnh | Đóng |
| DEF-N08 | Cao (A11y) | Viền ô nhập 1,32:1, chữ phụ 2,56:1, nút tím | Đo tương phản | Token mới (UI_UX_DESIGN) | Đóng |
| DEF-N09 | Trung bình | Điện thoại: danh sách đơn/sản phẩm phải cuộn ngang mới thấy tổng tiền, trạng thái, tồn kho | E2E 390px | Hiện ngay dưới tên ở màn hình hẹp | Đóng |
| DEF-N10 | Cao (bảo mật) | `react-router-dom` 7.18.4 có advisory (prototype pollution, DoS SSR) | `npm audit` | Nâng 7.18.7 | Đóng |
| DEF-N11 | Thấp | `exceljs` 4.4.0 kéo theo `glob`, `unzipper`, `archiver` có advisory | `npm audit` | Không có bản sửa tương thích. Rủi ro chấp nhận: các nhánh mã bị ảnh hưởng (giải nén ra đĩa, glob) chỉ chạy trên Node, ứng dụng chỉ đọc/ghi file Excel trong bộ nhớ trình duyệt của chính người dùng | Chấp nhận rủi ro |
| DEF-N12 | Thấp | Lỗi tạo loại khi lưu sản phẩm bị nuốt bằng so khớp chuỗi thông báo | Rà soát | So theo mã lỗi (42501/23505) | Đóng |
| DEF-N13 | Thấp | CSP cho phép `*.supabase.co` | Rà soát | Gỡ, chỉ `'self'` | Đóng |
| DEF-N14 | Thấp | Ảnh lỗi hiện biểu tượng vỡ | Rà soát | Fallback biểu tượng | Đóng |
