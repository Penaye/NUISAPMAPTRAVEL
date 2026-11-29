-- ============================================================
--  NUISAP MAP – ĐẶC SẢN THOẠI SƠN, AN GIANG (FEATURED LISTING)
--  File: supabase/migrations/03_specialties.sql
--  Chạy trên Supabase SQL Editor (đồng bộ RLS với 01_enable_strict_rls.sql)
-- ============================================================

-- Đảm bảo hàm helper phân quyền get_my_role() luôn tồn tại (an toàn khi chạy độc lập)
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = auth.uid()
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;

-- 1. BẢNG ĐẶC SẢN (specialties)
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

CREATE INDEX IF NOT EXISTS idx_specialties_featured_active
  ON public.specialties (is_active, is_featured, featured_until, created_at DESC);

-- Trigger tự động cập nhật updated_at khi chỉnh sửa
CREATE OR REPLACE FUNCTION public.set_specialties_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_specialties_updated_at ON public.specialties;
CREATE TRIGGER trg_specialties_updated_at
  BEFORE UPDATE ON public.specialties
  FOR EACH ROW
  EXECUTE FUNCTION public.set_specialties_updated_at();

-- 2. ROW LEVEL SECURITY (RLS)
ALTER TABLE public.specialties ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active specialties" ON public.specialties;
CREATE POLICY "Public read active specialties"
  ON public.specialties FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

-- Đồng bộ với cơ chế phân quyền Admin của dự án (public.get_my_role() = 'admin')
DROP POLICY IF EXISTS "Admin full access specialties" ON public.specialties;
CREATE POLICY "Admin full access specialties"
  ON public.specialties FOR ALL
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

-- 3. RPC ĐẾM LƯỢT XEM & LƯỢT BẤM MUA AN TOÀN
CREATE OR REPLACE FUNCTION public.increment_specialty_view(specialty_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.specialties
  SET view_count = view_count + 1
  WHERE id = specialty_id AND is_active = true;
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_specialty_click(specialty_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.specialties
  SET click_count = click_count + 1
  WHERE id = specialty_id AND is_active = true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_specialty_view(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_specialty_click(uuid) TO anon, authenticated;

-- 4. DỮ LIỆU MẪU (CHỈ 1 MỤC DUY NHẤT - chống trùng lặp nếu chạy lại script)
INSERT INTO public.specialties (
  name, category, price_range, description, image_url,
  seller_name, address, lat, lng, contact_link,
  is_featured, featured_until, is_active
)
SELECT
  'Bánh phồng tôm Thoại Sơn',
  'qua-bieu',
  '85.000đ - 110.000đ / hộp 500g',
  'Làm thủ công từ tôm đất tươi vùng Thoại Sơn, vị béo bùi, chiên lên nở giòn rụm, thích hợp mua làm quà biếu.',
  'https://placehold.co/600x400?text=Banh+Phong+Tom+Thoai+Son',
  'Cơ sở Đặc sản Cô Ba Núi Sập',
  'Đường Nguyễn Huệ, Thị trấn Núi Sập, Thoại Sơn, An Giang',
  10.2589,
  105.2681,
  'https://zalo.me/0901234567',
  true,
  now() + interval '30 days',
  true
WHERE NOT EXISTS (
  SELECT 1 FROM public.specialties WHERE name = 'Bánh phồng tôm Thoại Sơn'
);
