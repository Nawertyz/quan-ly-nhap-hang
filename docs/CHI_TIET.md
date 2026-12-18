# Naw Store – Quản lý nhập hàng, bán hàng và lợi nhuận

[![CI](https://github.com/Nawertyz1405/quan-ly-nhap-hang/actions/workflows/ci.yml/badge.svg)](https://github.com/Nawertyz1405/quan-ly-nhap-hang/actions/workflows/ci.yml)
[![Deploy](https://github.com/Nawertyz1405/quan-ly-nhap-hang/actions/workflows/deploy.yml/badge.svg)](https://github.com/Nawertyz1405/quan-ly-nhap-hang/actions/workflows/deploy.yml)
[![Production check](https://github.com/Nawertyz1405/quan-ly-nhap-hang/actions/workflows/prod-check.yml/badge.svg)](https://github.com/Nawertyz1405/quan-ly-nhap-hang/actions/workflows/prod-check.yml)

Ứng dụng web (dùng tốt trên điện thoại và máy tính) cho cửa hàng nhập hàng từ Trung Quốc và bán online:
nhập hàng theo CNY/tỷ giá, giá vốn bình quân gia quyền, tồn kho, đơn bán, cọc/thanh toán/hoàn tiền,
trả hàng, chi phí, báo cáo lợi nhuận, xuất Excel, nhiều thiết bị dùng cùng lúc.

## Demo trực tuyến

**https://naw-store.pages.dev** — Cloudflare Workers + D1, gói Free, dữ liệu mẫu (không phải dữ liệu cửa hàng thật).

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Chủ cửa hàng (owner) | `chu@nawstore.demo` | mật khẩu demo ghi trong CV / liên hệ tác giả |
| Nhân viên (staff) | `nhanvien@nawstore.demo` | như trên |

Dữ liệu mẫu do CI nạp khi database trống: 7 sản phẩm, 3 lô nhập, 5 đơn bán, 5 khách hàng, 4 thanh toán, 3 chi phí, 15 biến động kho, tồn kho âm = 0.

| Tổng quan (máy tính) | Đơn bán (điện thoại) |
|---|---|
| ![Dashboard](evidence/production/2026-12-17/desktop-dashboard.png) | <img src="evidence/production/2026-12-17/mobile-orders.png" width="260" alt="Đơn bán trên điện thoại"> |

## Kết quả kiểm thử (17/12/2026)

| Hạng mục | Kết quả | Minh chứng |
|---|---|---|
| Giao diện + công thức (Vitest) | 103/103 | `npm test`, CI |
| API trên D1 cục bộ thật (workerd) | 38/38 | `npm run test:api` |
| E2E Chrome thật, D1 cục bộ | 11/11 | [docs/qa-20261217/e2e.json](qa-20261217/e2e.json) |
| So sánh PostgreSQL cũ ↔ D1 | 382 thao tác, 164 cùng chấp nhận, 218 cùng từ chối, 0 lệch | [docs/TEST_REPORT.md](TEST_REPORT.md) |
| Production, Chromium desktop + mobile, đăng nhập thật | 18/18 trang (gồm bước xác nhận đăng nhập), 0 lỗi console/server, 0 tràn ngang | [docs/evidence/production/](evidence/production/) |

Hồ sơ QA: [QA_PORTFOLIO.md](../QA_PORTFOLIO.md) · Nghiệm thu: [ACCEPTANCE_REPORT.md](../ACCEPTANCE_REPORT.md).
**Giới hạn:** chưa chuyển dữ liệu cửa hàng thật (bản demo chỉ chứa dữ liệu mẫu).

## Kiến trúc
**Phiên bản 2.0 chạy hoàn toàn trên Cloudflare**: một Cloudflare Worker phục vụ cả giao diện (React) và API,
dữ liệu nằm trong **một database Cloudflare D1 duy nhất** (`naw-store`). Không còn phụ thuộc Supabase.

| Thành phần | Công nghệ |
|---|---|
| Giao diện | React 19 + Vite + Tailwind (thư mục `src/`), build ra `dist/` |
| API | Cloudflare Workers + Hono (`worker/src/`) |
| Database | Cloudflare D1 – SQLite (`worker/migrations/0001_initial_schema.sql`) |
| Đăng nhập | Phiên trong cookie HttpOnly, mật khẩu PBKDF2-SHA256 (thay Supabase Auth) |
| Phân quyền | Kiểm tra owner / staff / viewer ở mọi API (thay Row Level Security) |
| Ảnh | Lưu riêng tư trong D1, tối đa 1,9 MB/ảnh, ảnh lớn được nén trên trình duyệt (thay Supabase Storage) |
| Đồng bộ thiết bị | Bộ đếm thay đổi, ứng dụng hỏi mỗi 10 giây khi đang mở (thay Supabase Realtime) |

Tài liệu đầy đủ ở `docs/` (SRS, User Story, Use Case, ERD, API, kiểm thử, chuyển đổi dữ liệu, bảo mật…).
Hồ sơ nghiệm thu: `ACCEPTANCE_REPORT.md`.

## 1. Chạy ở máy (Node ≥ 22)

```bash
npm ci && npm --prefix worker ci
npm run build                      # build giao diện vào dist/
npm run db:migrate:local           # tạo D1 cục bộ
NAW_PASSWORD='MatKhauManh123' node worker/scripts/create-user.mjs --email chu@cuahang.vn --name "Tên chủ" > /tmp/owner.sql
(cd worker && npx wrangler d1 execute naw-store --local --file /tmp/owner.sql)
npm run dev:api                    # Worker + D1 cục bộ tại http://127.0.0.1:8787 (giao diện + API)
# (tùy chọn) npm run dev           # Vite có hot reload tại :5173, chuyển /api sang :8787
```

Đăng nhập bằng email/mật khẩu vừa tạo, bấm **Tạo cửa hàng** ở lần đầu. Dữ liệu mẫu:
`NAW_EMAIL=… NAW_PASSWORD=… node worker/scripts/seed-demo.mjs --api http://127.0.0.1:8787` (chỉ dùng cho demo).

## 2. Triển khai lên Cloudflare (gói Free)

Triển khai tự động bằng GitHub Actions (`.github/workflows/deploy.yml`) mỗi lần push lên `main`:
kiểm thử → áp dụng migration D1 → `wrangler deploy` → nạp dữ liệu demo nếu database trống → smoke test.
Sau đó `prod-check.yml` mở trang thật bằng Chromium (desktop 1366×860 + mobile 390×844) và lưu ảnh chụp vào `docs/evidence/production/`.

| Thành phần | Giá trị |
|---|---|
| Địa chỉ công khai | `https://naw-store.pages.dev` (Pages chỉ chuyển tiếp tới Worker `naw-store`; `workers.dev` tắt) |
| Database | D1 `naw-store`, id `096401ad-610a-4eb9-a915-2c73916bbbd8` |
| Secret GitHub | `CLOUDFLARE_API_TOKEN` (Workers Scripts:Edit, D1:Edit), `DEMO_PASSWORD` |

Triển khai thủ công, kiểm tra sau triển khai và rollback: [docs/DEPLOYMENT.md](DEPLOYMENT.md).
Chuyển dữ liệu từ Supabase (nếu có): `docs/MIGRATION_REPORT.md` mục 4.

Chi phí: Workers Free (100.000 request/ngày) + D1 Free (5 GB, 5 triệu lượt đọc/ngày) đủ cho một cửa hàng nhỏ.
Không dùng R2, Durable Objects hay dịch vụ trả phí nào.

## 3. Phân quyền

| Vai trò | Được làm |
|---|---|
| owner | Mọi thứ: cài đặt cửa hàng, thành viên (thêm, gỡ, đặt lại mật khẩu), điều chỉnh kho, loại sản phẩm, xóa chi phí, xóa đơn nhập (khi bật công tắc) |
| staff | Nhập hàng, sản phẩm, đơn bán, thanh toán, khách hàng, chi phí (không xóa) |
| viewer | Chỉ xem |

Thêm nhân viên: Cài đặt → Thành viên → nhập email; nếu email chưa có tài khoản thì nhập thêm tên và mật khẩu ban
đầu. Quên mật khẩu: chủ cửa hàng đặt lại trong cùng mục; chủ cửa hàng quên mật khẩu thì dùng `create-user.mjs`.

## 4. Quy tắc nghiệp vụ chính

Đầy đủ trong `docs/BUSINESS_RULES.md`. Tóm tắt:
- Doanh thu chỉ ghi nhận khi đơn **Thành công**, theo ngày giao, giờ Việt Nam (UTC+7).
- Tồn kho giảm ngay khi tạo đơn (giữ hàng), sửa đơn thì cộng/trừ phần chênh, hủy/trả hàng thì hoàn đúng phần đã giữ; không bao giờ âm; chặn bán vượt tồn trừ khi bật "cho phép vượt tồn".
- Giá vốn bình quân gia quyền; giá vốn lô = giá CNY × tỷ giá + ship nội địa chia đều theo số lượng + cân nặng × giá cân/kg; chốt vào dòng đơn khi giao.
- Tiền là số nguyên đồng; CNY, tỷ giá, cân nặng lưu dạng số nguyên (×100, ×10000, gram) và tính bằng số hữu tỉ chính xác – kết quả trùng khớp hệ thống cũ (đã kiểm chứng 5.214 thao tác, `docs/TEST_REPORT.md`).
- Hai thiết bị cùng sửa một bản ghi: bản sau bị từ chối kèm thông báo tải lại (khóa phiên bản). Các thao tác kho chạy trong một batch D1 nguyên tử, có kiểm tra phiên bản dòng nên an toàn khi dùng đồng thời.

## 5. Kiểm thử

Kịch bản trình duyệt dùng D1 cục bộ riêng. Sau khi cài thư viện ở thư mục gốc và worker, chạy `CHROME=/usr/bin/google-chrome OUT=/tmp/naw-ui bash worker/scripts/e2e/run-local.sh` trên Linux. Kết quả nằm trong e2e-result.json ở thư mục OUT. Không dùng tài khoản demo để vận hành thật.

```bash
npm test                 # 103 test giao diện/công thức (Vitest + jsdom)
npm run test:api         # 38 test API trên D1 cục bộ thật (workerd), 11 unit + 27 tích hợp
npm run typecheck && npm run lint
npm run test:parity      # so sánh hệ thống cũ (PostgreSQL + PL/pgSQL) với Worker + D1 (cần PostgreSQL)
bash worker/scripts/e2e/run-local.sh   # E2E trên Chrome thật, chụp màn hình desktop + điện thoại
```

## 6. Sao lưu và khôi phục

- D1 có **Time Travel** (gói Free: khôi phục về thời điểm bất kỳ trong 7 ngày):
  `npx wrangler d1 time-travel restore naw-store --timestamp <ISO>`.
- Sao lưu file: `npx wrangler d1 export naw-store --remote --output naw-store-$(date +%F).sql`.
- Trong ứng dụng: Cài đặt → *Xuất toàn bộ (Excel)*.

## 7. Cấu trúc thư mục

```
src/                 giao diện React (features/*, components/*, lib/api.ts gọi API)
worker/src/          API: routes/ (HTTP), domain/ (nghiệp vụ kho, đơn, nhập hàng), lib/ (phiên, D1, số thập phân)
worker/migrations/   schema D1 (nguồn duy nhất), sinh bởi scripts/dev/generate_d1_schema.py
worker/tests/        unit + tích hợp chạy trong workerd với D1 thật
worker/scripts/      create-user, seed-demo, parity (PG vs D1), migration/ (xuất Supabase, đối soát, ảnh), e2e/
supabase/            hệ thống CŨ (PostgreSQL) – giữ lại làm chuẩn đối chiếu và để rollback, không còn được ứng dụng dùng
docs/                tài liệu, báo cáo, minh chứng, ảnh chụp trước/sau
```

## 8. Hạn chế đã biết

- Ảnh tối đa 1,9 MB (giới hạn kích thước BLOB của D1); ảnh lớn hơn được nén tự động trên trình duyệt.
- Danh sách tải toàn bộ dữ liệu cửa hàng rồi lọc trên máy: phù hợp vài nghìn đơn.
- Đồng bộ giữa thiết bị trễ tối đa ~10 giây (không dùng WebSocket để ở trong gói Free).
- Chủ cửa hàng quên mật khẩu cần chạy script `create-user.mjs` (chưa có gửi email đặt lại mật khẩu: cần dịch vụ email).
- Trạng thái triển khai thực tế và các hạng mục BLOCKED: xem `ACCEPTANCE_REPORT.md`.

## Tác giả

Nawertyz1405 — dự án cá nhân dùng trong hồ sơ xin việc (phát triển + QA).
