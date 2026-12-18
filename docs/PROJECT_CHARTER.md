# Project Charter – Naw Store 2.0 (Supabase → Cloudflare)

| Mục | Nội dung |
|---|---|
| Dự án | Chuyển Naw Store (quản lý nhập hàng – bán hàng) từ Supabase/PostgreSQL sang Cloudflare Workers + D1 |
| Chủ sở hữu | Chủ cửa hàng Naw Store (người yêu cầu) |
| Thực hiện | Claude (phân tích, thiết kế, lập trình, kiểm thử, tài liệu) |
| Ngày | 16/12/2026 |

## Mục tiêu
1. Bỏ hoàn toàn phụ thuộc Supabase (Auth, PostgREST, RLS, Storage, Realtime, PL/pgSQL).
2. Một database production chính thức duy nhất: Cloudflare D1 `naw-store`.
3. Bảo toàn 100% logic nghiệp vụ của ~4.600 dòng SQL / 56 hàm PL/pgSQL; chứng minh bằng kiểm thử đối chiếu.
4. Bảo toàn dữ liệu, tài khoản, quyền, lịch sử giao dịch, tiền, tồn kho khi chuyển; có công cụ đối soát.
5. Giao diện chuyên nghiệp, không gradient trang trí, không tông tím–xanh mặc định; đạt tương phản WCAG AA.
6. Chạy trong gói Cloudflare Free, không phát sinh chi phí.

## Phạm vi
- Trong phạm vi: backend Worker, schema D1, xác thực/phân quyền, kho ảnh, đồng bộ, frontend gọi API mới, UI/UX, kiểm thử các cấp, CI/CD, tài liệu, công cụ chuyển dữ liệu và đối soát.
- Ngoài phạm vi: thay đổi quy tắc nghiệp vụ (trừ lỗi được ghi trong DEFECT_REPORT), app di động gốc, gửi email.

## Ràng buộc
- Không nhận token/mật khẩu qua hội thoại; chỉ dùng quyền qua connector.
- Không xóa hệ thống cũ trước khi đối soát, kiểm thử và chủ sở hữu đồng ý chuyển đổi.
- Không tuyên bố triển khai/nghiệm thu khi chưa có minh chứng.

## Rủi ro chính và xử lý
| Rủi ro | Xử lý |
|---|---|
| D1 không có giao dịch tương tác / SELECT FOR UPDATE | Batch nguyên tử + cột `rev` + bảng `_assert` (ADR-02), thử lại tự động; kiểm thử song song |
| D1 không có kiểu numeric | Lưu số nguyên có tỉ lệ, tính bằng BigInt hữu tỉ (ADR-03); đối chiếu với PostgreSQL |
| Mật khẩu bcrypt của Supabase | Chấp nhận bcrypt ở lần đăng nhập đầu rồi đổi sang PBKDF2 (ADR-04) |
| Gói Free giới hạn CPU 10 ms | PBKDF2 20.000 vòng qua WebCrypto; truy vấn có chỉ mục; đo độ trễ |
| Không có quyền mạng tới api.cloudflare.com từ môi trường làm việc | Dùng Cloudflare connector cho D1; triển khai Worker ghi BLOCKED, có quy trình cho chủ sở hữu |
