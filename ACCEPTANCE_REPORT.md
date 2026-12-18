# Acceptance Report – Naw Store 2.0

**Kết luận: CHẤP NHẬN CÓ ĐIỀU KIỆN (Conditionally accepted)** – mã nguồn, database D1 production và quy trình chuyển
đổi đã hoàn thành và được kiểm chứng; **chưa** triển khai Worker lên Internet và **chưa** chuyển dữ liệu Supabase thật
(thiếu quyền). Hệ thống cũ được giữ nguyên.

## Đã hoàn thành (có minh chứng)
| Hạng mục | Minh chứng |
|---|---|
| Bỏ hoàn toàn Supabase khỏi ứng dụng; backend Workers + D1 | mã `worker/`, `src/lib/api.ts`; `@supabase/supabase-js` đã gỡ |
| Bảo toàn logic 56 hàm PL/pgSQL | parity 5.214 thao tác, 0 sai lệch |
| Database production duy nhất `naw-store` trên Cloudflare | `docs/evidence/d1_remote_probe.json` |
| Xác thực/phân quyền thay Auth + RLS; ảnh thay Storage; đồng bộ thay Realtime | TEST_REPORT, SECURITY_REPORT |
| Công cụ chuyển dữ liệu + đối soát (chạy thử khớp 100%) | MIGRATION_REPORT |
| UI/UX: bỏ tông tím và gradient, đạt tương phản AA, sửa giao diện điện thoại | UI_UX_DESIGN, `screenshots/before|after` |
| Kiểm thử: 103 + 38 test, 11 E2E, parity, D1 remote | TEST_REPORT |
| Tài liệu SDLC, CI/CD | `docs/`, `.github/workflows/` |

## BLOCKED (không tự làm được vì thiếu quyền)
| Hạng mục | Lý do | Cách mở khóa |
|---|---|---|
| Triển khai Worker `naw-store` + kiểm thử trên Internet | Môi trường làm việc bị chặn `api.cloudflare.com` (không tải được mã/tệp tĩnh lên); connector Cloudflare tải được Worker nhưng chỉ nhận mã gõ trực tiếp (không đọc tệp), không chuyển được 4,0 MB tệp tĩnh (60 tệp) trong `dist/` | Cho phép `api.cloudflare.com` trong claude.ai → Settings → Capabilities, **hoặc** chạy `npm run deploy` trên máy bạn, **hoặc** cấp quyền repo GitHub để dùng workflow Deploy |
| Chuyển dữ liệu thật từ Supabase | Không có quyền truy cập project Supabase | Chạy `export-supabase.mjs` trên máy bạn (MIGRATION_REPORT mục 4) hoặc cấp quyền qua connector |
| Đẩy mã lên GitHub | Repo này chưa được cấp quyền cho connector GitHub | claude.ai → Connectors → GitHub, cấp repo |

## Checklist nghiệm thu khi chuyển đổi chính thức (chủ sở hữu duyệt)
- [ ] Worker phản hồi `/api/health` trên workers.dev / tên miền riêng
- [ ] Dữ liệu thật đã nhập, `reconcile.mjs` báo "tất cả KHỚP", lưu đầu ra vào `docs/evidence/`
- [ ] Đăng nhập được bằng tài khoản cũ; 1 đơn nhập → nhập kho; 1 đơn bán → giao → thanh toán; báo cáo tháng khớp số cũ
- [ ] Chủ sở hữu đồng ý chuyển đổi → ngừng dùng Supabase (không xóa ngay; giữ bản sao lưu)
