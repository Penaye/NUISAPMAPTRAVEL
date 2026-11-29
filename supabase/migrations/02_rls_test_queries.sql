-- ============================================================
--  NUISAP MAP – BỘ TEST SQL KIỂM TRA RLS, SPONSORED & ĐẶC SẢN
--  File: supabase/migrations/02_rls_test_queries.sql
--  Áp dụng sau khi đã chạy:
--    1. 01_enable_strict_rls.sql
--    2. 02_b2b_sponsored.sql
--    3. 03_specialties.sql
-- ============================================================

-- ============================================================
-- CÁCH SỬ DỤNG TRÊN SUPABASE SQL EDITOR:
-- 1. Mở Supabase Dashboard → SQL Editor → New query.
-- 2. Copy từng "--- TEST BLOCK ---" (hoặc từng câu lệnh bên trong) để chạy riêng lẻ.
-- 3. Lưu ý với PostgreSQL RLS:
--    - Câu lệnh SELECT bị chặn bởi USING (...) thường trả về 0 dòng (không văng lỗi đỏ).
--    - Câu lệnh INSERT / UPDATE / DELETE vi phạm RLS hoặc Trigger sẽ báo lỗi đỏ (ERROR: new row violates row-level security policy / RAISE EXCEPTION).
--    - Khi dùng SET LOCAL ROLE / request.jwt.claims, phải bọc trong BEGIN; ... ROLLBACK; thì cấu hình mới có hiệu lực xuyên suốt các câu lệnh và tự động hoàn tác dữ liệu test.
-- ============================================================


-- ============================================================
-- TEST BLOCK 1: GIẢ LẬP KHÁCH VÃNG LAI (anon)
-- ============================================================
BEGIN;
SET LOCAL ROLE anon;
SET LOCAL request.jwt.claims = '{"role": "anon"}';

-- ✅ EXPECT: Chỉ thấy locations với status = 'active'
SELECT id, name, status, is_sponsored FROM public.locations LIMIT 5;

-- ✅ EXPECT: Xem được view địa điểm tài trợ đang còn hạn
SELECT id, name, category_name, sponsored_until FROM public.active_sponsored_locations LIMIT 5;

-- ✅ EXPECT: Thấy được categories, reviews, price_items
SELECT * FROM public.categories;
SELECT id, guest_name, rating FROM public.reviews LIMIT 5;
SELECT id, item_name, price_min FROM public.price_items LIMIT 5;

-- ✅ EXPECT (ĐẶC SẢN): Chỉ thấy các đặc sản có is_active = true
SELECT id, name, category, is_featured, featured_until, view_count, click_count, is_active
FROM public.specialties;

-- ✅ EXPECT (ĐẶC SẢN RPC): Khách vãng lai gọi được hàm tăng lượt xem & lượt bấm mua
SELECT public.increment_specialty_view(id)
FROM public.specialties
WHERE is_active = true
LIMIT 1;

SELECT public.increment_specialty_click(id)
FROM public.specialties
WHERE is_active = true
LIMIT 1;

-- ❌ EXPECT: 0 dòng trả về - anon KHÔNG xem được profiles
SELECT id, full_name, role FROM public.profiles LIMIT 5;

ROLLBACK;

-- (Chạy riêng các lệnh ghi dưới đây với SET ROLE anon để kiểm tra văng lỗi RLS)
-- SET ROLE anon;
-- ❌ EXPECT: LỖI RLS - anon KHÔNG được thêm bookmark
-- INSERT INTO public.user_bookmarks (user_id, location_id) VALUES ('00000000-0000-0000-0000-000000000000', 1);
-- ❌ EXPECT: LỖI RLS - anon KHÔNG được thêm location
-- INSERT INTO public.locations (name, lat, lng, status, owner_id, category_id) VALUES ('Test anon', 10.0, 105.0, 'pending', '00000000-0000-0000-0000-000000000000', 1);
-- ❌ EXPECT: LỖI RLS - anon KHÔNG được thêm / sửa / xóa bảng specialties
-- INSERT INTO public.specialties (name, category, price_range, seller_name, address) VALUES ('Hack Đặc sản', 'khac', '10k', 'Anon', 'Thoại Sơn');
-- RESET ROLE;


-- ============================================================
-- TEST BLOCK 2: GIẢ LẬP USER BÌNH THƯỜNG (role = 'user')
-- Thay <USER_UUID> bằng UUID thực của một tài khoản có role = 'user'
-- ============================================================

-- Bước 1: Lấy UUID của một user thường (chạy với quyền mặc định SQL Editor)
SELECT id, full_name, role FROM public.profiles WHERE role = 'user' LIMIT 3;

-- Bước 2: Chạy khối kiểm tra đọc & ghi hợp lệ (tự động ROLLBACK sau khi test)
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub": "<USER_UUID>", "role": "authenticated"}';

-- ✅ EXPECT: Thấy locations active và locations pending của chính mình
SELECT id, name, status FROM public.locations WHERE status = 'active' LIMIT 3;
SELECT id, name, status FROM public.locations WHERE owner_id = '<USER_UUID>';

-- ❌ EXPECT: 0 dòng - KHÔNG thấy locations pending của người khác
SELECT id, name, status FROM public.locations WHERE status = 'pending' AND owner_id <> '<USER_UUID>';

-- ✅ EXPECT: Thêm review & bookmark cho chính mình thành công
INSERT INTO public.reviews (location_id, guest_name, comment, rating, user_id)
VALUES (1, 'Test User', 'Test comment', 5, '<USER_UUID>');

INSERT INTO public.user_bookmarks (user_id, location_id)
VALUES ('<USER_UUID>', 1)
ON CONFLICT DO NOTHING;

-- ✅ EXPECT: Chỉ thấy bookmark của mình (0 dòng khi lọc user_id <> '<USER_UUID>')
SELECT * FROM public.user_bookmarks WHERE user_id = '<USER_UUID>';
SELECT * FROM public.user_bookmarks WHERE user_id <> '<USER_UUID>';

-- ✅ EXPECT (ĐẶC SẢN): User thường đọc được đặc sản đang mở (is_active = true), KHÔNG thấy đặc sản đang ẩn (is_active = false)
SELECT id, name, is_active FROM public.specialties;
SELECT id, name FROM public.specialties WHERE is_active = false; -- Expect: 0 dòng

ROLLBACK;

-- Bước 3: Các lệnh vi phạm bảo mật của user thường (chạy từng khối nhỏ để thấy lỗi chặn):
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SET LOCAL request.jwt.claims = '{"sub": "<USER_UUID>", "role": "authenticated"}';
-- ❌ EXPECT: LỖI - user thường KHÔNG được tự nâng role lên admin
-- UPDATE public.profiles SET role = 'admin' WHERE id = '<USER_UUID>';
-- ❌ EXPECT: LỖI / 0 dòng - user thường KHÔNG được tự duyệt địa điểm
-- UPDATE public.locations SET status = 'active' WHERE owner_id = '<USER_UUID>' AND status = 'pending';
-- ❌ EXPECT: LỖI RLS - user thường KHÔNG được thêm / sửa / bật ghim / xóa bảng specialties
-- INSERT INTO public.specialties (name, category, price_range, seller_name, address, is_featured)
-- VALUES ('User tự đăng', 'an-vat', '20.000đ', 'Shop A', 'Núi Sập', true);
-- UPDATE public.specialties SET is_featured = true;
-- DELETE FROM public.specialties;
-- ROLLBACK;


-- ============================================================
-- TEST BLOCK 3: GIẢ LẬP CHỦ QUẢN / MANAGER (role = 'manager')
-- Thay <MANAGER_UUID> bằng UUID thực của user có role = 'manager'
-- ============================================================
SELECT id, full_name, role FROM public.profiles WHERE role = 'manager' LIMIT 3;

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub": "<MANAGER_UUID>", "role": "authenticated"}';

-- ✅ EXPECT: Thấy TẤT CẢ locations (kể cả pending của người khác) & xem được profiles
SELECT id, name, status, owner_id FROM public.locations LIMIT 10;
SELECT id, full_name, role FROM public.profiles LIMIT 5;

-- ✅ EXPECT: Duyệt địa điểm của NGƯỜI KHÁC thành công
UPDATE public.locations SET status = 'active'
WHERE status = 'pending' AND owner_id <> '<MANAGER_UUID>'
RETURNING id, name, status;

-- ✅ EXPECT (ĐẶC SẢN): Manager chỉ xem được đặc sản công khai (is_active = true), KHÔNG có quyền sửa/xóa specialties
SELECT id, name, is_featured FROM public.specialties;

ROLLBACK;

-- Các lệnh bị chặn đối với Manager (chạy riêng từng lệnh trong BEGIN...ROLLBACK để xác nhận báo lỗi):
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SET LOCAL request.jwt.claims = '{"sub": "<MANAGER_UUID>", "role": "authenticated"}';
-- ❌ EXPECT: LỖI TRIGGER (prevent_self_approval) - Manager KHÔNG được tự duyệt địa điểm của chính mình
-- UPDATE public.locations SET status = 'active' WHERE status = 'pending' AND owner_id = '<MANAGER_UUID>';
-- ❌ EXPECT: LỖI TRIGGER (prevent_sponsored_self_update) - Manager KHÔNG được tự bật gói Sponsored
-- UPDATE public.locations SET is_sponsored = true WHERE owner_id = '<MANAGER_UUID>';
-- ❌ EXPECT: LỖI RLS - Manager KHÔNG được nâng role lên admin
-- UPDATE public.profiles SET role = 'admin' WHERE id <> '<MANAGER_UUID>';
-- ❌ EXPECT: LỖI RLS - Manager KHÔNG được thêm / sửa / xóa bảng specialties (chỉ Admin mới có quyền)
-- INSERT INTO public.specialties (name, category, price_range, seller_name, address)
-- VALUES ('Manager thêm đặc sản', 'qua-bieu', '50.000đ', 'Cơ sở B', 'Thoại Sơn');
-- ROLLBACK;


-- ============================================================
-- TEST BLOCK 4: GIẢ LẬP QUẢN TRỊ VIÊN / ADMIN (role = 'admin')
-- Thay <ADMIN_UUID> bằng UUID thực của user có role = 'admin'
-- ============================================================
SELECT id, full_name, role FROM public.profiles WHERE role = 'admin' LIMIT 3;

BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub": "<ADMIN_UUID>", "role": "authenticated"}';

-- ✅ EXPECT: Admin thấy TẤT CẢ profiles
SELECT id, full_name, role FROM public.profiles LIMIT 10;

-- ✅ EXPECT: Admin bật/tắt Sponsored cho địa điểm thành công
UPDATE public.locations
SET is_sponsored = true, sponsored_until = NOW() + INTERVAL '30 days'
WHERE id = (SELECT id FROM public.locations LIMIT 1)
RETURNING id, name, is_sponsored, sponsored_until;

-- ✅ EXPECT (ĐẶC SẢN): Admin toàn quyền Thêm -> Ẩn (is_active = false) -> Đọc cả mục ẩn -> Bật Ghim -> Xóa
WITH inserted AS (
  INSERT INTO public.specialties (
    name, category, price_range, seller_name, address,
    is_featured, featured_until, is_active
  ) VALUES (
    'Đặc sản Test Admin RLS',
    'nong-san',
    '120.000đ / kg',
    'Hợp tác xã Thoại Sơn',
    'Thị trấn Núi Sập, Thoại Sơn, An Giang',
    true,
    NOW() + INTERVAL '7 days',
    false -- tạo ở trạng thái ẩn để kiểm tra Admin vẫn SELECT & UPDATE được
  )
  RETURNING id, name, is_active, is_featured
)
SELECT * FROM inserted;

-- ✅ EXPECT: Admin vẫn đọc được mục có is_active = false vừa tạo
SELECT id, name, is_active, is_featured, featured_until
FROM public.specialties
WHERE name = 'Đặc sản Test Admin RLS';

-- ✅ EXPECT: Admin cập nhật và xóa thành công
UPDATE public.specialties
SET is_active = true, price_range = '130.000đ / kg'
WHERE name = 'Đặc sản Test Admin RLS'
RETURNING id, name, price_range, is_active, updated_at;

DELETE FROM public.specialties
WHERE name = 'Đặc sản Test Admin RLS'
RETURNING id, name;

ROLLBACK;


-- ============================================================
-- TEST BLOCK 5: KIỂM TRA TỔNG THỂ CẤU HÌNH HỆ THỐNG (METADATA)
-- ============================================================

-- 1. Kiểm tra hàm helper get_my_role()
SELECT public.get_my_role();

-- 2. Kiểm tra RLS đã bật (rowsecurity = true) trên tất cả các bảng trọng yếu (bao gồm specialties)
SELECT schemaname, tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles',
    'categories',
    'locations',
    'reviews',
    'user_bookmarks',
    'price_items',
    'community_price_reports',
    'price_discrepancy_reports',
    'specialties'
  )
ORDER BY tablename;

-- 3. Kiểm tra danh sách RLS policies hiện hành (bao gồm 2 policies trên bảng specialties)
SELECT schemaname, tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, cmd;

-- 4. Kiểm tra các hàm RPC bảo mật của Đặc sản đã được tạo (SECURITY DEFINER)
SELECT routine_name, security_type, data_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'get_my_role',
    'increment_specialty_view',
    'increment_specialty_click'
  )
ORDER BY routine_name;

-- 5. Kiểm tra triggers đã tạo (bao gồm trg_specialties_updated_at & trg_prevent_sponsored_self_update)
SELECT trigger_name, event_object_table, action_timing, event_manipulation
FROM information_schema.triggers
WHERE trigger_schema = 'public'
ORDER BY event_object_table, trigger_name;

-- ============================================================
-- KẾT THÚC TEST QUERIES
-- ============================================================
