# Test Cases (trích – mã nguồn test là bản đầy đủ)

| ID | Ca kiểm thử | Kỳ vọng | Tệp |
|---|---|---|---|
| TC-AUTH-01 | Cookie phiên | HttpOnly, SameSite=Strict, Secure; không chứa hash | auth-security.test.ts |
| TC-AUTH-02 | Sai email / sai mật khẩu | Cùng thông báo | 〃 |
| TC-AUTH-03 | 9 lần sai | 429 | 〃 |
| TC-AUTH-04 | Ghi không có X-Naw-Client | 403 | 〃 |
| TC-AUTH-05 | Không phiên / phiên giả | 401 / 28000 | 〃 |
| TC-AUTH-06 | Đăng xuất | phiên bị thu hồi ở máy chủ | 〃 |
| TC-AUTH-07 | Hash bcrypt từ Supabase | đăng nhập được, đổi sang PBKDF2 | 〃 |
| TC-AUTH-08 | Đổi mật khẩu | cần mật khẩu cũ, kiểm độ mạnh, thiết bị khác bị đăng xuất | 〃 |
| TC-RBAC-01 | Owner B vào cửa hàng A | 403 mọi thao tác | 〃 |
| TC-RBAC-02 | Viewer ghi / staff làm việc của owner | 403 với thông báo gốc | 〃 |
| TC-RBAC-03 | Tạo cửa hàng thứ hai | 403 | 〃 |
| TC-SEC-01 | SQL injection trong tên khách | lưu nguyên văn, bảng còn nguyên | 〃 |
| TC-MEM-01 | Thêm/tạo/đặt lại mật khẩu/gỡ thành viên; owner cuối | đúng quy tắc BR-20 | 〃 |
| TC-IMP-01 | Nhập kho 2 lô, tỷ giá khác | giá vốn 75.600 → 74.800 | business.test.ts |
| TC-IMP-02 | Mã NH tự sinh, sửa phí sai phiên bản | định dạng đúng; 40001 | 〃 |
| TC-IMP-03 | Xóa đơn nhập (công tắc, quyền, đảo giá vốn, audit) | đúng BR-14 | 〃 |
| TC-ORD-01 | Giữ hàng, thanh toán nhiều lần, giao, hủy, hoàn | trạng thái partial→paid→overpaid→refund_due→refunded | 〃 |
| TC-ORD-02 | Khách mới, sửa đơn, phiên bản, vượt tồn, sản phẩm cửa hàng khác | đúng BR-02, BR-17 | 〃 |
| TC-ORD-03 | Trả hàng một phần | tồn và thanh toán đúng | 〃 |
| TC-ORD-04 | Hủy giữ cọc, cờ đã gửi, thu thêm sau hủy | đúng BR-06..08 | 〃 |
| TC-CON-01 | 5 đơn tranh 1 sản phẩm | đúng 1 thành công, tồn 0, mã không trùng | 〃 |
| TC-CON-02 | 4 lần giao đồng thời | giao 1 lần | 〃 |
| TC-CON-03 | 3 đơn tự đánh số đồng thời | mã khác nhau | 〃 |
| TC-CAT-01 | Loại trùng "XE Ô TÔ"; đổi tên/xóa | 23505; sản phẩm được cập nhật | 〃 |
| TC-FILE-01 | Ảnh: quyền, giả mạo SVG, >1,9MB, đọc chéo cửa hàng | đúng ADR-05 | 〃 |
| TC-PAR-* | 5.214 thao tác ngẫu nhiên × 19 loại | trùng PostgreSQL | scripts/parity.mjs |
| E2E-01..11 | Luồng trên trình duyệt | xem TEST_REPORT | scripts/e2e/run-e2e.mjs |
