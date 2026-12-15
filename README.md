# Naw Store – Hệ thống quản lý cửa hàng online

Website quản lý nội bộ: nhập hàng Trung Quốc, sản phẩm & tồn kho, đơn khách mua, thu tiền/công nợ, chi phí vận chuyển, doanh thu – giá vốn – lợi nhuận, báo cáo ngày/tháng/năm. Chạy trên trình duyệt (iPhone, Android, tablet, máy tính), dữ liệu đồng bộ qua Supabase.

Công nghệ: React + TypeScript + Vite, Tailwind CSS, Lucide, React Hook Form + Zod, Recharts, Supabase (Auth, PostgreSQL, Storage), Vitest + Testing Library. Phiên bản thư viện được khóa trong `package.json` và `package-lock.json`.

Logo và banner dùng **đúng file ảnh gốc** của Naw Store: `public/assets/naw-store-logo.png` (ảnh đại diện, favicon, sidebar, màn hình đăng nhập) và `public/assets/naw-store-banner.jpg` (nền đăng nhập, đầu Dashboard). Không chỉnh sửa hay vẽ lại.

## 1. Chạy thử ở máy (local)

```bash
npm install
cp .env.example .env     # rồi điền VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY
npm run dev              # http://localhost:5173
npm run lint
npm run test
npm run build
```

Chưa có `.env` thì trang hiển thị hướng dẫn cấu hình thay vì lỗi trắng trang.

## 2. Thiết lập Supabase từ đầu

1. Vào https://supabase.com tạo Project mới (chọn vùng gần Việt Nam, ví dụ Singapore).
2. **Authentication → Sign In / Providers → Email**: **tắt "Allow new users to sign up"** (không có đăng ký công khai). Có thể tắt "Confirm email" nếu bạn tự tạo tài khoản.
3. **SQL Editor** → dán toàn bộ `supabase/migrations/setup_full.sql` (đã gộp 001 + 002 + 003 + 004 + 005) → Run một lần. (Hoặc chạy lần lượt `001_initial_schema.sql`, `002_product_categories.sql`, `003_import_shipping_status.sql`, `004_lock_closed_orders.sql`, `005_delete_import_order.sql`) (bắt buộc, nếu thiếu sẽ báo "could not find the table product_categories"). File tạo bảng, ràng buộc, index, **bật RLS cho mọi bảng**, các hàm nghiệp vụ và bucket ảnh riêng tư (`product-images`, `avatars`).
4. **Project Settings → API**: lấy `Project URL` và `anon`/publishable key điền vào `.env`. **Không bao giờ** đưa `service_role` key vào frontend hay commit lên Git.

## 3. Tạo tài khoản quản trị viên đầu tiên

1. **Authentication → Users → Add user → Create new user**: nhập email và mật khẩu mạnh, chọn *Auto Confirm User*. Hệ thống tự tạo hồ sơ (`profiles`).
2. **Cách nhanh (dùng một mình):** đăng nhập vào website bằng tài khoản vừa tạo, màn hình "Chưa có cửa hàng" sẽ có nút **Tạo cửa hàng Naw Store**: bạn trở thành chủ cửa hàng. Nút này chỉ hoạt động khi hệ thống chưa có cửa hàng nào (vì vậy phải tắt đăng ký công khai ở bước 2.2).
   **Cách thay thế bằng SQL** (thay email của bạn):

```sql
with s as (insert into public.stores (name) values ('Naw Store') returning id)
insert into public.store_members (store_id, user_id, role)
select s.id, u.id, 'owner' from s, auth.users u where u.email = 'email-cua-ban@example.com';
```

Không có tài khoản hay mật khẩu nào được cài sẵn trong mã nguồn.

## 4. Cấp tài khoản cho nhân viên

Tạo user như bước 3.1, rồi gán vào cửa hàng (role `staff` = thao tác dữ liệu, `viewer` = chỉ xem):

```sql
insert into public.store_members (store_id, user_id, role)
select (select id from public.stores where name = 'Naw Store' limit 1), id, 'staff'
from auth.users where email = 'nhan-vien@example.com';
```

Phân quyền: **owner** (toàn quyền, điều chỉnh kho, xóa chi phí, đổi cài đặt), **staff** (tạo/sửa dữ liệu, nhập kho, giao/hủy đơn), **viewer** (chỉ đọc). Không ai tự nâng quyền cho mình: bảng `store_members` chỉ owner sửa được và không sửa chính mình; cửa hàng luôn còn ít nhất một owner.

## 5. Bảo mật và RLS (đã kiểm thử)

- RLS bật cho toàn bộ bảng dữ liệu; mọi truy vấn kiểm tra thành viên cửa hàng ở database, không chỉ ẩn nút trên giao diện.
- Dòng hàng (`*_items`), lịch sử kho, nhật ký thao tác **chỉ ghi qua hàm `SECURITY DEFINER`** (tự kiểm tra quyền). Tồn kho, giá vốn, trạng thái giao hàng/thanh toán bị trigger chặn sửa trực tiếp từ client.
- Không có policy xóa với sản phẩm, đơn bán, đơn nhập, thanh toán (không mất lịch sử); dùng "ngừng bán", "hủy đơn", giao dịch hoàn. Ngoại lệ duy nhất: **xóa đơn nhập** qua hàm `delete_import_order` (chỉ owner, chỉ khi công tắc trong Cài đặt đang bật, có ghi nhật ký) – xem mục 13.
- Mọi bảng chính có snapshot tên/SKU/giá/giá vốn tại thời điểm giao dịch.
- Ảnh trong Storage là bucket riêng tư, đường dẫn `{store_id}/…` (ảnh sản phẩm) và `{user_id}/…` (ảnh đại diện), giới hạn 2MB, JPG/PNG/WebP; hiển thị bằng signed URL.
- Khóa lạc quan bằng cột `version`: hai thiết bị cùng sửa một bản ghi thì bản sau bị từ chối kèm thông báo tải lại.

Kiểm thử SQL trên PostgreSQL thật: xem mục 11.

## 6. Quy tắc doanh thu, giá vốn, tồn kho

Công thức nằm ở một module duy nhất `src/lib/accounting.ts` (và `src/lib/inventory.ts`), có unit test.

- **Doanh thu chỉ ghi nhận khi đơn "Đã giao thành công"**, tính theo ngày giao, múi giờ **Asia/Ho_Chi_Minh (UTC+7)**. Đơn chưa giao chỉ là *lợi nhuận tạm tính* (theo giá vốn hiện tại).
- **Trạng thái đơn**: Đã tạo → Đang giao → Thành công, hoặc Đã hủy. Mỗi đơn lưu thêm *đã gửi hàng chưa* (`shipped_at`): chuyển Đang giao / Thành công thì tự coi là đã gửi; khi hủy đơn Đã tạo thì chọn đã gửi hay chưa.
- **Phí ship**: tiền ship khách trả là khoản thu của đơn thành công (mọi hình thức giao); ship thực tế là chi phí. Chênh lệch = ship khách trả − ship thực tế (có thể âm).
- **Khách tự đến lấy**: doanh thu = tiền hàng, phí ship mặc định 0 (vẫn sửa được).
- Tiền cọc là một giao dịch thanh toán, **không cộng thêm** vào doanh thu. Còn phải thu = max(0, tổng đơn − đã thu ròng); thu thừa hiển thị là số dư cần xử lý.
- **Đơn hủy**: không có doanh thu; tiền đã thu hiển thị "cần hoàn" cho tới khi xử lý. Khi hủy có thể chọn luôn *khách mất cọc* (giữ lại, là thu nhập khác, hiển thị riêng) hoặc *hoàn cọc*. Lợi nhuận đơn hủy = cọc giữ lại − ship thực tế; **chưa gửi hàng thì ship thực tế = 0**, đã gửi thì trừ ship thực tế đã phát sinh. Hoàn cọc thì cọc không vào lợi nhuận.
- Lợi nhuận đơn thành công = (tiền hàng − giá vốn) + ship khách trả − ship thực tế. Lợi nhuận cuối cùng của báo cáo = tổng lợi nhuận đơn thành công + cọc giữ lại − ship thực tế đơn hủy đã gửi − chi phí nhập hàng − chi phí khác.
- **Giá vốn: bình quân gia quyền.** Giá vốn đơn vị của lô = (CNY dòng × tỷ giá của đơn + ship nội địa TQ chia đều theo số lượng cả đơn) ÷ số lượng; khi nhập kho, giá vốn sản phẩm = (tồn × giá vốn cũ + SL lô × giá vốn lô) ÷ tồn mới. Giá vốn chốt vào dòng đơn lúc giao. Ship nội địa TQ đã nằm trong giá vốn nên báo cáo **không trừ thêm**. Phí cân/ký gửi và ship kho về nhà **không** vào giá vốn mà là *chi phí nhập hàng* tính theo ngày đặt đơn nhập; khoản chưa biết (trống) **không** được coi là 0đ, báo cáo cảnh báo "thiếu phí".
- **Giá vốn ban đầu của từng đơn nhập** = giá CNY × tỷ giá + (ship nội địa CNY × tỷ giá ÷ tổng SL cả đơn) + cân nặng/cái (kg) × giá cân/kg. Chốt lúc nhập kho và không đổi; trang Sản phẩm có chế độ **Theo đơn nhập** (nhập mã vận đơn/mã đơn nhập) hiển thị đúng giá này. Giá vốn ở chế độ **Tổng sản phẩm** vẫn là bình quân gia quyền. Phí cân đã nằm trong giá vốn nên báo cáo chỉ trừ phần chênh giữa tổng tiền cân thực tế và phần đã tính (cần chạy migration `008_weight_fee_cost.sql`).
- **Tồn kho**: tăng khi xác nhận nhập kho; giảm NGAY KHI TẠO ĐƠN (giữ hàng, sửa đơn thì cộng/trừ phần chênh); giao thành công không trừ thêm; hủy đơn / giao không thành công / khách trả hàng thì cộng lại kho đúng phần đã trừ (migration 011); chặn giao vượt tồn trừ khi bật "cho phép vượt tồn". Các thao tác khóa dòng sản phẩm nên an toàn khi nhiều thiết bị dùng cùng lúc.

**Chi phí khác** (băng dính, túi, in card, quảng cáo...): trang *Chi phí* — thêm, sửa, xóa (xóa chỉ chủ cửa hàng), thống kê theo loại, lọc ngày/tháng/năm; tự trừ một lần vào lợi nhuận ở trang Báo cáo. Không nhập lại phí nhập hàng ở đây.

## 7. Cấu trúc thư mục và nhiệm vụ từng phần

```
public/assets/            Ảnh gốc: naw-store-logo.png, naw-store-banner.jpg
src/app/                  App.tsx (khung + màn hình chưa cấu hình), router.tsx (route, lazy), providers.tsx
src/components/layout/    AppLayout, Sidebar (desktop), MobileNavigation (thanh dưới + menu), Header, PageContainer, nav
src/components/ui/        Button, Input (Input/Select/MoneyInput/NumberInput), Modal, ConfirmDialog, DataTable,
                          StatusBadge, EmptyState, LoadingState, Toast, SaveIndicator, ErrorBoundary, Card
src/components/shared/    Brand (logo/banner), PageHeader, SearchBox, ProductImage, ImageField
src/features/auth/        Đăng nhập, AuthProvider (phiên, hết hạn), StoreProvider (cửa hàng + quyền), ProtectedRoute, auth.service
src/features/dashboard/   Tổng quan, thẻ số liệu, biểu đồ, thông báo
src/features/imports/     Danh sách/chi tiết/form đơn nhập, imports.service
src/features/products/    Sản phẩm, form, điều chỉnh/lịch sử kho, products.service
src/features/orders/      Danh sách/chi tiết/form đơn bán, PaymentSection, orderMapping, orders.service
src/features/customers/   Khách hàng + lịch sử mua
src/features/reports/     Báo cáo, bộ lọc ngày/tháng/năm/tùy chọn, buildReport, xuất CSV
src/features/settings/    Hồ sơ, ảnh đại diện, đổi mật khẩu, cài đặt cửa hàng, thành viên
src/hooks/                useResource (tải + tự tải lại khi quay lại tab), useAction (ghi + trạng thái lưu), useSync, ...
src/lib/                  accounting.ts, inventory.ts, currency.ts, date.ts, errors.ts, supabase.ts, storage.ts, csv.ts
src/schemas/              Zod schema cho mọi form
src/types/                Kiểu dữ liệu khớp database + nhãn tiếng Việt
supabase/migrations/      001_initial_schema.sql (bảng, RLS, hàm nghiệp vụ, storage)
supabase/seed.sql         Dữ liệu DEMO tách riêng (không tự chạy)
supabase/tests/           Kiểm thử SQL (nghiệp vụ, RLS, sửa đơn, đồng thời)
tests/                    Vitest: kế toán, nhập hàng, tồn kho, tiện ích, thành phần giao diện
```

## 8. Dữ liệu demo

`supabase/seed.sql` tạo **một cửa hàng riêng** "Naw Store (DEMO)" (cờ `is_demo`), gồm Toyota AE86 Trueno, Honda Civic Type R, Lamborghini Huracan, một đơn nhập tỷ giá 3.650 có phí ký gửi và ship về nhà chưa cập nhật, và 4 đơn bán minh họa (thuê GHN, tự ship, khách tự lấy, đơn hủy có cọc). Cách dùng: sửa `v_email` trong file thành email user đã tạo rồi chạy trong SQL Editor. File này không bao giờ chạy tự động và nằm tách khỏi cửa hàng thật.

## 9. Triển khai Vercel hoặc Netlify

**Vercel**: đẩy mã lên GitHub → Add New Project → chọn repo (Framework: Vite) → Environment Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` → Deploy. `vercel.json` đã cấu hình rewrite và header bảo mật.
**Netlify**: New site from Git → build `npm run build`, publish `dist` (đã có `netlify.toml` và `public/_redirects`) → thêm hai biến môi trường như trên.

Sau khi có địa chỉ website, vào Supabase **Authentication → URL Configuration** điền Site URL đó.

**Domain riêng**: Vercel *Settings → Domains* (hoặc Netlify *Domain management*) → thêm domain → tạo bản ghi DNS (A/CNAME) theo hướng dẫn tại nhà cung cấp domain → chờ SSL tự cấp → cập nhật Site URL trong Supabase.

## 10. Sao lưu và khôi phục

- Supabase **Database → Backups**: bật sao lưu hằng ngày (gói Pro) hoặc dùng *Point-in-time recovery*.
- Sao lưu thủ công: `pg_dump "postgresql://…" --schema=public -Fc -f naw-store.dump` (chuỗi kết nối ở *Project Settings → Database*). Khôi phục: `pg_restore --clean --if-exists -d "postgresql://…" naw-store.dump`.
- **Xuất Excel**: trang Báo cáo → *Xuất Excel* (theo ngày/tháng/năm/khoảng tùy chọn) và Cài đặt → *Xuất toàn bộ (Excel)* (sao lưu mọi dữ liệu). File .xlsx có các sheet Tổng quan (lãi gộp và lợi nhuận là công thức Excel thật), Đơn bán, Chi tiết hàng bán, Đơn nhập, Tồn kho (giá trị = tồn × giá vốn), Công nợ khách, Chi phí khác, Khách hàng; có định dạng tiền, dòng tiêu đề cố định, bộ lọc và hàng tổng. Vẫn có thêm *Xuất CSV*. Ảnh trong Storage cần sao lưu riêng (tải qua Dashboard hoặc CLI).
- Thử khôi phục trên một project Supabase phụ trước khi cần dùng thật.

## 11. Kiểm thử

- `npm run test` – 103 test Vitest (nhập sản phẩm từ Excel, trả hàng một phần, đơn cần chú ý, công thức tiền/doanh thu/ship/cọc/công nợ, nhập hàng và tỷ giá, giá vốn, tồn kho, xuất CSV và Excel (đọc lại file để kiểm tra), kiểm tra tải ảnh, chuyển hướng khi chưa đăng nhập, bảng/modal).
- Bộ lịch sử dừng ở schema 007. Xem hướng dẫn kiểm tra migration 012 bên dưới.
- Kiểm tra bố cục: đã chạy trình duyệt thật (Chromium) với dữ liệu giả lập ở chiều rộng 320, 375, 390, 430, 768, 1280px cho 10 trang: không tràn ngang.

## 12. Hạn chế đã biết

- Chưa triển khai lên hosting thật và chưa chạy với một project Supabase thật (cần tài khoản của bạn). Phần SQL đã chạy trên PostgreSQL 16 thật với giả lập `auth`/`storage`; cần chạy lại migration trên Supabase thật để xác nhận.
- Chưa kiểm tra trên Safari iOS thật (đã dùng modal tự dựng, cỡ chữ ô nhập ≥16px, `dvh`, safe-area để giảm rủi ro).
- Danh sách/báo cáo lấy dữ liệu theo từng trang 1000 dòng nên không bị cắt khi dữ liệu lớn.
- Realtime dùng Supabase Realtime (migration đã bật sẵn cho các bảng chính); chưa thử với Supabase thật. Nếu Realtime không chạy, ứng dụng vẫn tự tải lại khi quay lại tab.
- Chỉ hỗ trợ giá vốn bình quân gia quyền. Đơn đã giao/phiếu nhập đã nhận không sửa trực tiếp được: dùng Trả hàng, Hủy đơn hoặc Điều chỉnh tồn kho để giữ nhật ký chính xác (đơn nhập có thể xóa nếu owner bật công tắc xóa, xem mục 13).
- Danh sách tải toàn bộ dữ liệu về trình duyệt rồi lọc/phân trang phía máy: phù hợp cửa hàng nhỏ (vài nghìn đơn); dữ liệu rất lớn cần phân trang phía máy chủ.
- Cài như app (PWA) chỉ ở mức "Thêm vào màn hình chính" (manifest); cố ý không có chế độ offline để tránh hiển thị số liệu cũ.

## 13. Tính năng bổ sung

- **Trả hàng một phần** (trang đơn đã giao → Trả hàng): hoàn tồn kho theo giá vốn lúc bán, doanh thu/giá vốn/lợi nhuận tính lại; khách đã trả dư thì hiện khoản cần hoàn.
- **In hóa đơn / phiếu giao hàng** (trang đơn → In hóa đơn): in hoặc Lưu thành PDF; phiếu giao không hiện giá vốn và có số tiền thu hộ.
- **Nhập sản phẩm từ Excel** (trang Sản phẩm): tải file mẫu, điền, tải lên; báo rõ dòng lỗi/trùng SKU.
- **Thành viên** (Cài đặt): chủ cửa hàng thêm theo email (user đã tạo trong Supabase) hoặc gỡ.
- **Cần chú ý** (Tổng quan): khách còn nợ, khoản cần hoàn, đơn chưa giao quá 7 ngày.
- **Đồng bộ realtime** giữa điện thoại và máy tính.
- **Xóa đơn nhập (có công tắc bật/tắt)**: Cài đặt → Cửa hàng → *Cho phép xóa đơn nhập* (mặc định **TẮT**, chỉ owner đổi được). Khi bật, owner thấy nút **Xóa đơn** ở trang chi tiết đơn nhập (mọi trạng thái). Đơn chưa nhập kho/đã hủy: xóa thẳng, tồn kho không đổi. Đơn đã nhập kho: hệ thống trừ lại số lượng khỏi tồn kho, tính lại giá vốn bình quân (đảo đúng công thức lúc nhập) và ghi dòng "Điều chỉnh" vào lịch sử kho; nếu tồn hiện tại thấp hơn số đã nhập (hàng đã bán/điều chỉnh giảm) thì **từ chối**. Đơn bán đã giao giữ nguyên giá vốn đã chốt; chi phí nhập hàng của đơn bị xóa không còn tính trong báo cáo. Toàn bộ nội dung đơn + dòng hàng được lưu trong bảng `audit_logs` (action `DELETE_ORDER`). Công tắc và quyền được kiểm tra ở database nên tắt công tắc là không ai xóa được, kể cả gọi API trực tiếp. **Cần chạy migration 005** trước khi dùng; chưa chạy thì ứng dụng vẫn hoạt động và coi như công tắc tắt.

## 14. Bảo mật khi đưa lên hosting

Trong code đã có: RLS trên mọi bảng, hàm nghiệp vụ chỉ cho người đã đăng nhập, ảnh ở bucket riêng tư, tiêu đề bảo mật (CSP, HSTS, chống nhúng khung) trong `vercel.json`, `netlify.toml`, `public/_headers`.

Bạn cần tự làm trên Supabase và hosting:
1. **Tắt đăng ký tự do**: Authentication → Sign In / Providers → tắt "Allow new users to sign up".
2. Dùng mật khẩu dài, độc nhất; nên bật 2FA cho tài khoản Supabase và GitHub/Vercel của bạn.
3. Chỉ để **publishable/anon key** trong biến môi trường hosting. Không bao giờ dùng `service_role`/secret key trong web.
4. Authentication → URL Configuration: đặt Site URL là tên miền web thật.
5. Không commit file `.env`. Nếu lỡ lộ key, vào Supabase tạo key mới và xóa key cũ.
6. Bật sao lưu của Supabase và xuất Excel định kỳ.

## Kiểm tra kỹ thuật

Dùng PostgreSQL 17 cục bộ riêng với quyền tạo DB và role thử nghiệm. Đặt PGHOST=127.0.0.1, PGPORT và PGUSER phù hợp. Sau `npm ci`, `npm run build` và `npm ci --prefix cloudflare --ignore-scripts`, chạy `bash supabase/tests/run-current.sh` rồi `bash cloudflare/run-local.sh`. Bộ thứ hai dùng Python 3.12, Node 24 và Miniflare. Không trỏ đến production. `bash supabase/tests/run-local.sh` chỉ kiểm tra logic lịch sử đến 007. Dùng `wrangler deploy --dry-run --config wrangler.qa.jsonc` để kiểm tra đóng gói.

Bảo toàn RLS, Auth, Storage, logic tồn kho và RPC. Cần đối soát toàn bộ dữ liệu thật, xác minh binding Worker từ xa và phục hồi với dữ liệu mới. Audit npm còn 2 High và 5 Moderate.

[Hồ sơ nghiệm thu](docs/ACCEPTANCE_REPORT.md) · [Chuyển đổi](docs/MIGRATION_REPORT.md)

## Kiểm tra kỹ thuật

Dùng PostgreSQL 17 cục bộ riêng với quyền tạo DB và role thử nghiệm. Đặt PGHOST=127.0.0.1, PGPORT và PGUSER phù hợp. Sau `npm ci`, `npm run build` và `npm ci --prefix cloudflare --ignore-scripts`, chạy `bash supabase/tests/run-current.sh` rồi `bash cloudflare/run-local.sh`. Bộ thứ hai dùng Python 3.12, Node 24 và Miniflare. Không trỏ đến production. `bash supabase/tests/run-local.sh` chỉ kiểm tra logic lịch sử đến 007. Dùng `wrangler deploy --dry-run --config wrangler.qa.jsonc` để kiểm tra đóng gói.

Bảo toàn RLS, Auth, Storage, logic tồn kho và RPC. Cần đối soát toàn bộ dữ liệu thật, xác minh binding Worker từ xa và phục hồi với dữ liệu mới. Audit npm còn 2 High và 5 Moderate.

[Hồ sơ nghiệm thu](docs/ACCEPTANCE_REPORT.md) · [Chuyển đổi](docs/MIGRATION_REPORT.md)
