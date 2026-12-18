# Software Requirements Specification – Naw Store 2.0

## 1. Giới thiệu
Hệ thống quản lý một cửa hàng bán lẻ online nhập hàng từ Trung Quốc (mô hình xe, hoa len, quà tặng…).
Người dùng: chủ cửa hàng (owner), nhân viên (staff), người xem (viewer). Thiết bị: điện thoại và máy tính.

## 2. Yêu cầu chức năng
| Mã | Yêu cầu |
|---|---|
| FR-01 | Đăng nhập bằng email + mật khẩu; đăng xuất; phiên tự hết hạn sau 30 ngày không dùng |
| FR-02 | Đổi mật khẩu (xác nhận mật khẩu cũ, đăng xuất thiết bị khác) |
| FR-03 | Tạo cửa hàng đầu tiên khi hệ thống chưa có cửa hàng |
| FR-04 | Owner thêm/gỡ thành viên, tạo tài khoản mới với mật khẩu ban đầu, đặt lại mật khẩu thành viên |
| FR-05 | Cài đặt cửa hàng: tên, ngưỡng tồn thấp, cho phép vượt tồn, cho phép xóa đơn nhập |
| FR-06 | Sản phẩm: thêm/sửa (khóa phiên bản), ảnh, nhập từ Excel (tất cả hoặc không), lịch sử kho |
| FR-07 | Loại sản phẩm: thêm/đổi tên/xóa (owner), không trùng tên không phân biệt hoa thường; đổi tên/xóa cập nhật sản phẩm |
| FR-08 | Điều chỉnh tồn kho (owner), không cho âm |
| FR-09 | Đơn nhập: tạo/sửa (chưa nhập kho), mã tự sinh NH-YYMMDD-NNN, đổi trạng thái Đã đặt/Đang về, cập nhật phí, nhập kho (tính giá vốn), tính lại giá vốn theo cân, hủy, xóa (owner + công tắc) |
| FR-10 | Đơn bán: tạo (giữ hàng ngay), sửa đơn chưa giao, mã DH-YYMMDD-NNN, khách mới tạo kèm đơn, tiền cọc |
| FR-11 | Đơn bán: Đang giao, Giao thành công (chốt giá vốn), Hủy (hoàn kho, xử lý cọc giữ/hoàn, cờ đã gửi), chỉnh cờ đã gửi |
| FR-12 | Thanh toán: thu, hoàn, giữ cọc; trạng thái thanh toán tự tính (unpaid/partial/paid/overpaid/refund_due/refunded) |
| FR-13 | Trả hàng một phần cho đơn đã giao (hoàn kho theo giá vốn lúc bán) |
| FR-14 | Cập nhật vận chuyển/ghi chú (mọi trạng thái) có khóa phiên bản |
| FR-15 | Khách hàng: thêm/sửa, lịch sử mua |
| FR-16 | Chi phí khác: thêm/sửa, xóa (owner), theo kỳ |
| FR-17 | Tổng quan và báo cáo theo ngày/tháng/năm/khoảng; xuất Excel/CSV |
| FR-18 | Thông báo: sản phẩm sắp hết, đơn chưa giao |
| FR-19 | Đồng bộ giữa thiết bị (tự làm mới khi dữ liệu đổi) |
| FR-20 | Nhật ký thay đổi (audit) ghi người thao tác cho các bảng nghiệp vụ |
| FR-21 | In hóa đơn / phiếu giao |

## 3. Yêu cầu phi chức năng
| Mã | Yêu cầu | Cách kiểm chứng |
|---|---|---|
| NFR-01 | Bảo mật: không truy cập chéo cửa hàng, phân quyền theo vai trò, chống CSRF, cookie HttpOnly, không lộ hash | Test tích hợp `auth-security.test.ts`, E2E-11 |
| NFR-02 | Toàn vẹn: tồn kho không âm, không giao/hủy hai lần, hoàn tiền không vượt đã thu, thao tác đồng thời an toàn | Test đồng thời, ràng buộc CHECK, parity |
| NFR-03 | Chính xác tiền: đồng nguyên, CNY/tỷ giá/cân chính xác như numeric PostgreSQL | Unit decimal + parity 5.214 thao tác |
| NFR-04 | Hiệu năng: p95 API < 100 ms ở môi trường cục bộ; CPU trong hạn mức Free | `docs/PERFORMANCE_REPORT.md` |
| NFR-05 | Khả dụng trên điện thoại 360–430 px: không tràn ngang, chữ ô nhập ≥16px | E2E-10 |
| NFR-06 | Tiếp cận: tương phản AA, nhãn cho ô nhập, focus rõ | `docs/UI_UX_DESIGN.md` |
| NFR-07 | Chi phí: chỉ dùng Workers + D1 gói Free | `wrangler.jsonc` |
| NFR-08 | Một nguồn dữ liệu duy nhất: D1 `naw-store` | Không còn client Supabase trong mã |

## 4. Ràng buộc kỹ thuật
Cloudflare Workers (Hono), D1 (SQLite), không dùng R2/KV/Durable Objects; frontend tĩnh qua Workers Static Assets cùng tên miền với API.
