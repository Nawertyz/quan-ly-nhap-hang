# Product Backlog – Epic / Feature / User Story / Acceptance Criteria

Trạng thái: ✅ Hoàn thành và có kiểm thử · ⛔ BLOCKED (thiếu quyền)

## EPIC-1 Hạ tầng Cloudflare
| ID | User Story | Acceptance Criteria | Trạng thái |
|---|---|---|---|
| US-1.1 | Là chủ cửa hàng, tôi muốn toàn bộ dữ liệu nằm trong một database Cloudflare D1 để không phụ thuộc Supabase | Không còn `@supabase/*` trong mã; schema D1 duy nhất; D1 `naw-store` remote đã tạo và áp schema | ✅ |
| US-1.2 | Là chủ cửa hàng, tôi muốn ứng dụng chạy trong gói Free | Không dùng R2/KV/DO; wrangler chỉ có D1 + Assets | ✅ |
| US-1.3 | Là chủ cửa hàng, tôi muốn ứng dụng được triển khai lên workers.dev | Worker phản hồi `/api/health` trên Internet | ⛔ (xem ACCEPTANCE_REPORT) |

## EPIC-2 Xác thực và phân quyền
| ID | User Story | AC | Trạng thái |
|---|---|---|---|
| US-2.1 | Đăng nhập bằng email/mật khẩu | Sai mật khẩu và email không tồn tại cùng một thông báo; khóa tạm sau 8 lần sai/15 phút; cookie HttpOnly SameSite=Strict | ✅ |
| US-2.2 | Đổi mật khẩu | Bắt buộc mật khẩu cũ; ≥8 ký tự có chữ và số; thiết bị khác bị đăng xuất | ✅ |
| US-2.3 | Owner thêm nhân viên chưa có tài khoản | Nhập email + tên + mật khẩu ban đầu; nhân viên đăng nhập được | ✅ |
| US-2.4 | Owner đặt lại mật khẩu nhân viên | Phiên cũ của nhân viên bị thu hồi | ✅ |
| US-2.5 | Người ngoài không xem/sửa được dữ liệu cửa hàng | Mọi API kiểm tra thành viên; owner cửa hàng khác nhận 403 | ✅ |
| US-2.6 | Tài khoản Supabase cũ đăng nhập được | Hash bcrypt được chấp nhận và nâng cấp PBKDF2 | ✅ |

## EPIC-3 Nhập hàng và giá vốn
| US-3.1 | Tạo/sửa đơn nhập CNY | Lưu đúng tỷ giá, ship nội địa, cân nặng; mã tự sinh | ✅ |
| US-3.2 | Nhập kho | Tồn tăng, giá vốn bình quân đúng công thức BR-11/12 (75.600đ/74.800đ trong ví dụ chuẩn) | ✅ |
| US-3.3 | Tính lại giá vốn theo cân | Giá vốn dòng và bình quân cập nhật đúng như PostgreSQL | ✅ (parity) |
| US-3.4 | Xóa đơn nhập có công tắc | Chỉ owner, công tắc bật; đảo tồn/giá vốn; audit | ✅ |

## EPIC-4 Bán hàng
| US-4.1 | Tạo đơn giữ hàng | Tồn giảm ngay; không đủ tồn bị từ chối kèm thông báo rõ | ✅ |
| US-4.2 | Giao thành công | Một lần duy nhất kể cả bấm đồng thời; chốt giá vốn | ✅ |
| US-4.3 | Hủy đơn, xử lý cọc | Hoàn kho đúng; forfeit/refund đúng số tiền; cờ đã gửi | ✅ |
| US-4.4 | Thanh toán nhiều lần, hoàn tiền | Trạng thái thanh toán tự tính; không hoàn vượt đã thu | ✅ |
| US-4.5 | Trả hàng một phần | Hoàn kho, tính lại trạng thái thanh toán | ✅ |
| US-4.6 | Xem đơn trên điện thoại | Danh sách hiện tổng tiền + trạng thái, không tràn ngang | ✅ |

## EPIC-5 Danh mục, khách, chi phí, báo cáo
| US-5.1 | Quản lý sản phẩm, ảnh, nhập Excel | Trùng SKU báo rõ; nhập Excel tất cả-hoặc-không; ảnh kiểm tra định dạng thật | ✅ |
| US-5.2 | Loại sản phẩm | Không trùng kể cả chữ có dấu khác hoa thường | ✅ |
| US-5.3 | Khách hàng, chi phí | Thêm/sửa; xóa chi phí chỉ owner | ✅ |
| US-5.4 | Báo cáo kỳ | Dữ liệu đơn/ thanh toán/ chi phí/ nhập hàng của kỳ theo giờ VN | ✅ |
| US-5.5 | Đồng bộ thiết bị | Màn hình tự làm mới ≤10 giây sau khi thiết bị khác thay đổi | ✅ |

## EPIC-6 Chuyển dữ liệu
| US-6.1 | Xuất dữ liệu Supabase sang D1 | Giữ ID, mã, phiên bản, tiền, tồn; manifest checksum | ✅ (đã chạy với dữ liệu kiểm thử) |
| US-6.2 | Đối soát | Số dòng + checksum 16 bảng + 6 tổng nghiệp vụ khớp | ✅ (dữ liệu kiểm thử) / ⛔ dữ liệu thật (chưa có quyền Supabase) |
| US-6.3 | Chuyển ảnh | Script tải ảnh lên API và gắn lại sản phẩm | ✅ (công cụ) / ⛔ chạy thật |

## EPIC-7 UI/UX
| US-7.1 | Giao diện chuyên nghiệp, đúng nhận diện Naw Store | Không gradient trang trí, bỏ tông tím; màu thương hiệu hồng đậm lấy từ logo; nền trung tính | ✅ |
| US-7.2 | Tiếp cận | Chữ trắng trên nút 6,4:1; viền ô nhập ≥3:1; focus 2px | ✅ |
