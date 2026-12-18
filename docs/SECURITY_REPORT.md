# Security Report

| Hạng mục | Biện pháp | Kiểm chứng |
|---|---|---|
| Xác thực | PBKDF2-SHA256 20.000 vòng, salt 16 byte; so sánh thời gian hằng; bcrypt cũ chỉ để nâng cấp | TC-AUTH-07 |
| Phiên | token 256 bit, chỉ lưu SHA-256, cookie HttpOnly/Secure/SameSite=Strict, hết hạn 30 ngày, thu hồi khi đăng xuất/đổi mật khẩu/owner đặt lại | TC-AUTH-01,06,08 |
| Brute force | 8 lần sai/15 phút/email → 429; thông báo không lộ email tồn tại; vẫn tốn công băm với email lạ | TC-AUTH-02,03 |
| CSRF | header `X-Naw-Client` bắt buộc cho mọi request ghi + SameSite=Strict | TC-AUTH-04 |
| Phân quyền (thay RLS) | kiểm tra thành viên/vai trò ở mọi route; tải bản ghi theo id rồi kiểm cửa hàng của chính bản ghi (chống IDOR) | TC-RBAC-01..03, E2E-11 |
| Toàn vẹn | CHECK/UNIQUE/FK, trigger guard, batch nguyên tử + khóa `rev` | TC-CON-*, parity |
| SQL injection | 100% câu lệnh dùng tham số bind; tên bảng/cột cố định trong mã | TC-SEC-01 |
| Upload | kiểm tra magic bytes (không tin Content-Type), ≤1,9MB, đường dẫn do máy chủ đặt, phục vụ với `CSP: sandbox`, `nosniff` | TC-FILE-01 |
| Header | CSP `default-src 'self'` (không còn supabase), HSTS, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy (`public/_headers`); API: `no-store`, `nosniff` | |
| Bí mật | không có secret trong mã/wrangler (D1 binding không cần khóa); `.dev.vars`, `.env` bị gitignore | |
| Audit | trigger ghi mọi INSERT/UPDATE/DELETE của 10 bảng nghiệp vụ kèm người thao tác; xóa đơn nhập lưu toàn bộ nội dung | test audit |
| Phụ thuộc | Worker 0 lỗ hổng; frontend: DEF-N11 (chấp nhận, có lý do) | npm audit |

Việc chủ sở hữu cần làm sau khi chuyển: đặt `ALLOW_LEGACY_BCRYPT=0` khi mọi người đã đăng nhập lại;
bật 2FA tài khoản Cloudflare/GitHub; sau khi chuyển đổi chính thức, thu hồi khóa Supabase và tắt project cũ.
