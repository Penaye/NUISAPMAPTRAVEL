-- ============================================================
--  NUISAP MAP – BẢN VÁ ĐỒNG BỘ QUYỀN THÊM ĐỊA ĐIỂM & ĐẶC SẢN
--  File: supabase/migrations/05_fix_add_location_and_specialty.sql
--  An toàn chạy nhiều lần (Idempotent) trên Supabase SQL Editor
-- ============================================================

-- 1. Đảm bảo đầy đủ cột mở rộng trên bảng locations (phòng trường hợp chưa chạy 02_b2b_sponsored.sql)
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS image_url          TEXT                 DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS image_urls         TEXT[]               DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS is_sponsored       BOOLEAN     NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sponsored_until    TIMESTAMPTZ          DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS sponsored_priority INT         NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS phone              TEXT                 DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS website            TEXT                 DEFAULT NULL;

-- 2. Đảm bảo bảng specialties & các hàm RPC đã tồn tại (phòng trường hợp chưa chạy 03_specialties.sql)
CREATE TABLE IF NOT EXISTS public.specialties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('an-vat', 'qua-bieu', 'nong-san', 'khac')),
  price_range text NOT NULL,
  description text,
  image_url text,
  seller_name text NOT NULL,
  address text NOT NULL,
  lat double precision,
  lng double precision,
  contact_link text,
  is_featured boolean NOT NULL DEFAULT false,
  featured_until timestamptz,
  view_count integer NOT NULL DEFAULT 0,
  click_count integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.specialties ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active specialties" ON public.specialties;
CREATE POLICY "Public read active specialties"
  ON public.specialties FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admin full access specialties" ON public.specialties;
CREATE POLICY "Admin full access specialties"
  ON public.specialties FOR ALL
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

-- 3. CẤP ĐẦY ĐỦ QUYỀN BẢNG & SEQUENCE (Khắc phục lỗi thiếu GRANT INSERT/UPDATE/DELETE trong 01_enable_strict_rls.sql)
GRANT SELECT ON public.specialties TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.locations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.price_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.specialties TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- 4. Đảm bảo cả 2 bucket "location-images" và "specialties-images" tồn tại & mở quyền upload chuẩn
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('location-images', 'location-images', true, 10485760, ARRAY['image/webp', 'image/jpeg', 'image/png', 'image/gif']),
  ('specialties-images', 'specialties-images', true, 524288, ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "specialties-images: public SELECT" ON storage.objects;
CREATE POLICY "specialties-images: public SELECT"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'specialties-images');

DROP POLICY IF EXISTS "specialties-images: admin INSERT" ON storage.objects;
CREATE POLICY "specialties-images: admin INSERT"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'specialties-images' AND public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "specialties-images: admin UPDATE" ON storage.objects;
CREATE POLICY "specialties-images: admin UPDATE"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'specialties-images' AND public.get_my_role() = 'admin')
  WITH CHECK (bucket_id = 'specialties-images' AND public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "specialties-images: admin DELETE" ON storage.objects;
CREATE POLICY "specialties-images: admin DELETE"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'specialties-images' AND public.get_my_role() = 'admin');
