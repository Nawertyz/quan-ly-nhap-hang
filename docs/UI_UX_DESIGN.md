# UI/UX Design

## Đánh giá giao diện cũ (ảnh `screenshots/before/`)
| Vấn đề | Mức | Xử lý |
|---|---|---|
| Màu thương hiệu tím (#8556e0) – tông "AI mặc định", không liên quan logo hồng–đen của Naw Store | Cao | Đổi sang hồng đậm lấy từ logo (`brand-600 #a83263`) |
| Nền trang gradient hồng→tím→trắng ở đăng nhập; nền app tím nhạt | Trung bình | Nền trung tính `stone-50/100`, không gradient |
| Viền ô nhập `#e6dbff` trên trắng ≈1,3:1 (WCAG 1.4.11 yêu cầu 3:1) | Cao | `line.input #8a8580` ≈3,6:1 |
| Chữ phụ `slate-400` 2,6:1 | Cao | Tối thiểu `stone-500` (4,8:1); tiêu đề bảng `stone-600` |
| Điện thoại: danh sách đơn/sản phẩm chỉ thấy 2 cột, tổng tiền/trạng thái/tồn kho phải cuộn ngang | Cao | Thông tin chính hiện ngay dưới tên ở màn hình hẹp; bộ lọc xếp dọc |
| Ảnh lỗi hiển thị biểu tượng vỡ | Thấp | Ảnh lỗi chuyển sang biểu tượng thay thế |

## Design tokens (`tailwind.config.ts`, `src/styles`)
| Token | Giá trị | Dùng cho | Tương phản |
|---|---|---|---|
| brand-600 | #a83263 | nút chính, mục đang chọn | chữ trắng 6,4:1 |
| brand-700/800 | #8c2551 / #721f43 | liên kết, chữ nhấn | trên trắng 8,4:1 trở lên |
| brand-50/100 | #fdf5f8 / #fae6ee | nền nhấn nhẹ (ô ghi chú, mục menu đang chọn) | |
| stone-50/100 | #fafaf9 / #f5f5f4 | nền trang, nền ô tìm kiếm | |
| stone-200 | #e7e5e4 | viền thẻ, đường kẻ | (trang trí) |
| line.input | #8a8580 | viền ô nhập | 3,6:1 |
| stone-500/600/800 | #78716c / #57534e / #292524 | chữ phụ / tiêu đề bảng / chữ chính | 4,8 / 7,6 / 15:1 |
| Trạng thái | emerald (thành công), amber (đã tạo/chờ), sky (đang giao), red (hủy) | badge kèm chữ, không chỉ dựa màu |
| Bo góc | thẻ 12px, nút/ô 8px | |
| Bóng | 0 1px 2px / 0 2px 8px rgba(28,25,23,.05/.04) | |
| Focus | vòng 2px brand-600, offset 2px | |

Logo và banner gốc của cửa hàng được giữ nguyên (tài sản thương hiệu của chủ sở hữu).

## Kiểm chứng
- E2E chụp 9 trang × desktop 1366px và điện thoại 390px (`screenshots/after/`), không tràn ngang, không lỗi console.
- Ô nhập ≥16px trên điện thoại (tránh Safari phóng to), vùng chạm ≥44px.
