-- ============================================================
--  NUISAP MAP – SUPABASE STORAGE BUCKET & RLS FOR SPECIALTIES
--  File: supabase/migrations/04_specialties_storage.sql
--  Chạy trên Supabase SQL Editor sau 03_specialties.sql
-- ============================================================

-- 1. Tạo bucket công khai "specialties-images" (giới hạn file <= 512KB để bảo vệ thêm ở tầng Storage)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'specialties-images',
  'specialties-images',
  true,
  524288,
  ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Xóa các policy cũ nếu chạy lại migration
DROP POLICY IF EXISTS "specialties-images: public SELECT" ON storage.objects;
DROP POLICY IF EXISTS "specialties-images: admin INSERT" ON storage.objects;
DROP POLICY IF EXISTS "specialties-images: admin UPDATE" ON storage.objects;
DROP POLICY IF EXISTS "specialties-images: admin DELETE" ON storage.objects;

-- [SELECT] Public (khách vãng lai & user) được xem ảnh đặc sản
CREATE POLICY "specialties-images: public SELECT"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'specialties-images');

-- [INSERT] Chỉ Admin mới được upload ảnh vào bucket specialties-images
CREATE POLICY "specialties-images: admin INSERT"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'specialties-images'
    AND public.get_my_role() = 'admin'
  );

-- [UPDATE] Chỉ Admin mới được ghi đè/cập nhật metadata ảnh
CREATE POLICY "specialties-images: admin UPDATE"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'specialties-images'
    AND public.get_my_role() = 'admin'
  )
  WITH CHECK (
    bucket_id = 'specialties-images'
    AND public.get_my_role() = 'admin'
  );

-- [DELETE] Chỉ Admin mới được xóa ảnh khỏi bucket specialties-images
CREATE POLICY "specialties-images: admin DELETE"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'specialties-images'
    AND public.get_my_role() = 'admin'
  );
