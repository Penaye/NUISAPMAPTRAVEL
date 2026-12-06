-- ============================================================
--  NUISAP MAP – GIAI ĐOẠN 3:
--    1. Liên tuyến tam giác du lịch Thoại Sơn (zone) & Đa ngôn ngữ (VI/EN)
--    2. Cổng Tiểu thương tự phục vụ (merchant_applications)
--    3. Đơn gói Ghim nổi bật VietQR & Duyệt 1 chạm nguyên tử (sponsorship_orders)
--  File: supabase/migrations/07_phase3_b2b_zones_i18n.sql
--  Chạy trên Supabase SQL Editor (an toàn khi chạy lại nhiều lần)
-- ============================================================

-- Đảm bảo hàm get_my_role() luôn sẵn sàng
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

-- ============================================================
-- PHẦN 1: MỞ RỘNG BẢNG locations & specialties (ZONE + I18N + OWNER)
-- Các khu vực nằm trọn trong ranh giới hành chính xã Thoại Sơn:
--   - ho_ong_thoai : Khu Hồ Ông Thoại – Đền thờ Thoại Ngọc Hầu
--   - truc_lam     : Khu Thiền viện Trúc Lâm An Giang
--   - trung_tam    : Trung tâm Núi Sập – Đồi Mộng Mơ
-- ============================================================
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS zone text NOT NULL DEFAULT 'ho_ong_thoai',
  ADD COLUMN IF NOT EXISTS name_en text,
  ADD COLUMN IF NOT EXISTS description_en text;

ALTER TABLE public.locations DROP CONSTRAINT IF EXISTS locations_zone_check;
UPDATE public.locations SET zone = 'ho_ong_thoai' WHERE zone NOT IN ('ho_ong_thoai', 'truc_lam', 'trung_tam');
ALTER TABLE public.locations
  ADD CONSTRAINT locations_zone_check
  CHECK (zone IN ('ho_ong_thoai', 'truc_lam', 'trung_tam'));

CREATE INDEX IF NOT EXISTS idx_locations_zone
  ON public.locations (status, zone);

ALTER TABLE public.specialties
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS zone text NOT NULL DEFAULT 'ho_ong_thoai',
  ADD COLUMN IF NOT EXISTS name_en text,
  ADD COLUMN IF NOT EXISTS description_en text,
  ADD COLUMN IF NOT EXISTS price_range_en text;

ALTER TABLE public.specialties DROP CONSTRAINT IF EXISTS specialties_zone_check;
UPDATE public.specialties SET zone = 'ho_ong_thoai' WHERE zone NOT IN ('ho_ong_thoai', 'truc_lam', 'trung_tam');
ALTER TABLE public.specialties
  ADD CONSTRAINT specialties_zone_check
  CHECK (zone IN ('ho_ong_thoai', 'truc_lam', 'trung_tam'));

CREATE INDEX IF NOT EXISTS idx_specialties_zone
  ON public.specialties (is_active, zone);

CREATE INDEX IF NOT EXISTS idx_specialties_owner
  ON public.specialties (owner_id);

-- Chặn Tiểu thương/User tự sửa cờ is_featured, featured_until, is_active trên specialties
CREATE OR REPLACE FUNCTION public.prevent_specialty_featured_self_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(public.get_my_role(), 'user') <> 'admin' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_featured := false;
      NEW.featured_until := NULL;
      NEW.is_active := false; -- Phải qua Admin duyệt nếu tạo trực tiếp
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.is_featured IS DISTINCT FROM OLD.is_featured THEN
        RAISE EXCEPTION 'Chỉ Admin mới được thay đổi trạng thái Ghim nổi bật (is_featured).';
      END IF;
      IF NEW.featured_until IS DISTINCT FROM OLD.featured_until THEN
        RAISE EXCEPTION 'Chỉ Admin mới được thay đổi thời hạn Ghim nổi bật (featured_until).';
      END IF;
      IF NEW.is_active IS DISTINCT FROM OLD.is_active AND NEW.is_active = true THEN
        RAISE EXCEPTION 'Chỉ Admin mới được kích hoạt hiển thị công khai.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_specialty_featured_self_update ON public.specialties;
CREATE TRIGGER trg_prevent_specialty_featured_self_update
  BEFORE INSERT OR UPDATE ON public.specialties
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_specialty_featured_self_update();

-- Cho phép chủ sở hữu xem và cập nhật thông tin mô tả/giá đặc sản của chính mình
DROP POLICY IF EXISTS "Owner read own specialties" ON public.specialties;
CREATE POLICY "Owner read own specialties"
  ON public.specialties FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid() OR public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "Owner update own specialties" ON public.specialties;
CREATE POLICY "Owner update own specialties"
  ON public.specialties FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- Tự động phân cụm cho dữ liệu hiện có trong xã Thoại Sơn
UPDATE public.locations
SET zone = 'truc_lam'
WHERE zone = 'ho_ong_thoai'
  AND (name ILIKE '%Trúc Lâm%' OR description ILIKE '%Thiền viện Trúc Lâm%');

UPDATE public.locations
SET zone = 'trung_tam'
WHERE zone = 'ho_ong_thoai'
  AND (
    name ILIKE '%Đồi Mộng Mơ%'
    OR name ILIKE '%Chợ Núi Sập%'
    OR description ILIKE '%Nguyễn Huệ%'
  );

-- Bổ sung bản dịch tiếng Anh cho các địa danh tiêu biểu thuộc xã Thoại Sơn (nếu chưa có name_en)
UPDATE public.locations
SET
  name_en = COALESCE(name_en, 'Thoai Ngoc Hau Temple'),
  description_en = COALESCE(
    description_en,
    'Historic temple honoring Mandarin Thoai Ngoc Hau (1761–1829), pioneer of the Thoai Ha and Vinh Te canals in An Giang.'
  )
WHERE name ILIKE '%Thoại Ngọc Hầu%' AND name_en IS NULL;

UPDATE public.locations
SET
  name_en = COALESCE(name_en, 'Ong Thoai Lake (Nui Sap Tourist Area)'),
  description_en = COALESCE(
    description_en,
    'Scenic emerald lake surrounded by granite hills, featuring pedal boats, suspension bridges, and Thoai Ngoc Hau statue.'
  )
WHERE (name ILIKE '%Hồ Ông Thoại%' OR name ILIKE '%Lòng hồ Núi Sập%') AND name_en IS NULL;

UPDATE public.locations
SET
  name_en = COALESCE(name_en, 'Truc Lam An Giang Zen Monastery'),
  description_en = COALESCE(
    description_en,
    'Peaceful traditional Vietnamese Zen monastery nestled between rocky hills and lakeside landscapes in Nui Sap.'
  )
WHERE name ILIKE '%Trúc Lâm%' AND name_en IS NULL;

UPDATE public.locations
SET
  name_en = COALESCE(name_en, 'Dreamy Hill (Doi Mong Mo) – Nui Sap'),
  description_en = COALESCE(
    description_en,
    'Hilltop scenic viewpoint and check-in spot overlooking Nui Sap town and surrounding green rice paddies in Thoai Son Commune.'
  )
WHERE name ILIKE '%Mộng Mơ%' AND name_en IS NULL;

-- Cập nhật tiếng Anh cho đặc sản mẫu thuộc xã Thoại Sơn
UPDATE public.specialties
SET
  zone = 'trung_tam',
  name_en = COALESCE(name_en, 'Thoai Son Artisanal Shrimp Crackers'),
  price_range_en = COALESCE(price_range_en, '85,000 - 110,000 VND / 500g box'),
  description_en = COALESCE(
    description_en,
    'Handcrafted from fresh local river shrimp in Thoai Son; crispy, rich flavor, ideal as a specialty gift.'
  )
WHERE name ILIKE '%Bánh phồng tôm%' AND name_en IS NULL;

-- ============================================================
-- PHẦN 2: BẢNG merchant_applications (HỒ SƠ ĐĂNG KÝ TIỂU THƯƠNG)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.merchant_applications (
  id bigserial PRIMARY KEY,
  applicant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('location', 'specialty')),
  business_name text NOT NULL,
  business_name_en text,
  category_label text NOT NULL,
  zone text NOT NULL DEFAULT 'ho_ong_thoai' CHECK (zone IN ('ho_ong_thoai', 'truc_lam', 'trung_tam')),
  address text NOT NULL,
  lat double precision,
  lng double precision,
  phone text NOT NULL,
  price_hint text,
  description text,
  description_en text,
  image_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note text,
  created_target_id text,
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_merchant_apps_applicant
  ON public.merchant_applications (applicant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_merchant_apps_status
  ON public.merchant_applications (status, created_at DESC);

CREATE OR REPLACE FUNCTION public.trg_fn_merchant_applications_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.applicant_id := auth.uid();
    END IF;
    NEW.status := 'pending';
    NEW.created_target_id := NULL;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.admin_note := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    IF COALESCE(public.get_my_role(), 'user') <> 'admin' THEN
      RAISE EXCEPTION 'Chỉ Admin mới có quyền cập nhật hoặc xét duyệt hồ sơ tiểu thương.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_merchant_applications_guard ON public.merchant_applications;
CREATE TRIGGER trg_merchant_applications_guard
  BEFORE INSERT OR UPDATE ON public.merchant_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_merchant_applications_guard();

ALTER TABLE public.merchant_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "merchant_apps: applicant or admin SELECT" ON public.merchant_applications;
CREATE POLICY "merchant_apps: applicant or admin SELECT"
  ON public.merchant_applications FOR SELECT
  TO authenticated
  USING (applicant_id = auth.uid() OR public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "merchant_apps: authenticated INSERT own" ON public.merchant_applications;
CREATE POLICY "merchant_apps: authenticated INSERT own"
  ON public.merchant_applications FOR INSERT
  TO authenticated
  WITH CHECK (applicant_id = auth.uid());

DROP POLICY IF EXISTS "merchant_apps: admin UPDATE" ON public.merchant_applications;
CREATE POLICY "merchant_apps: admin UPDATE"
  ON public.merchant_applications FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "merchant_apps: admin DELETE" ON public.merchant_applications;
CREATE POLICY "merchant_apps: admin DELETE"
  ON public.merchant_applications FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin');

-- ============================================================
-- PHẦN 3: BẢNG sponsorship_orders (ĐƠN GÓI GHIM NỔI BẬT VIETQR)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.sponsorship_orders (
  id bigserial PRIMARY KEY,
  merchant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('location', 'specialty')),
  target_id text NOT NULL,
  target_name text NOT NULL,
  package_days integer NOT NULL CHECK (package_days IN (7, 30, 90, 180, 365)),
  amount integer NOT NULL CHECK (amount > 0),
  transfer_content text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note text,
  approved_by uuid REFERENCES auth.users(id),
  approved_at timestamptz,
  expires_at_after timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sponsorship_orders_merchant
  ON public.sponsorship_orders (merchant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sponsorship_orders_status
  ON public.sponsorship_orders (status, created_at DESC);

CREATE OR REPLACE FUNCTION public.trg_fn_sponsorship_orders_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := COALESCE(public.get_my_role(), 'user');
  v_owns boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.merchant_id := auth.uid();
    END IF;

    -- Kiểm tra quyền sở hữu cơ sở/đặc sản nếu người tạo không phải Admin
    IF v_role <> 'admin' THEN
      IF NEW.target_type = 'location' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.locations l
          WHERE l.id::text = NEW.target_id AND l.owner_id = NEW.merchant_id
        ) INTO v_owns;
      ELSIF NEW.target_type = 'specialty' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.specialties s
          WHERE s.id::text = NEW.target_id AND s.owner_id = NEW.merchant_id
        ) INTO v_owns;
      END IF;

      IF NOT v_owns THEN
        RAISE EXCEPTION 'OWNERSHIP_DENIED: Bạn chỉ có thể đăng ký gói Ghim nổi bật cho địa điểm/đặc sản thuộc quyền quản lý của mình.';
      END IF;
    END IF;

    -- Sinh ID từ sequence nếu chưa có và tạo mã chuyển khoản duy nhất NSTV-<ID>-<4 số>
    IF NEW.id IS NULL THEN
      NEW.id := nextval(pg_get_serial_sequence('public.sponsorship_orders', 'id'));
    END IF;

    NEW.transfer_content :=
      'NSTV-' || NEW.id::text || '-' || lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');

    -- Chặn tuyệt đối việc client tự gán trạng thái approved
    NEW.status := 'pending';
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    NEW.expires_at_after := NULL;
    NEW.admin_note := NULL;

  ELSIF TG_OP = 'UPDATE' THEN
    IF v_role <> 'admin' THEN
      RAISE EXCEPTION 'Chỉ Admin mới có quyền xác nhận hoặc từ chối đơn thanh toán.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sponsorship_orders_guard ON public.sponsorship_orders;
CREATE TRIGGER trg_sponsorship_orders_guard
  BEFORE INSERT OR UPDATE ON public.sponsorship_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sponsorship_orders_guard();

ALTER TABLE public.sponsorship_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sponsorship_orders: merchant or admin SELECT" ON public.sponsorship_orders;
CREATE POLICY "sponsorship_orders: merchant or admin SELECT"
  ON public.sponsorship_orders FOR SELECT
  TO authenticated
  USING (merchant_id = auth.uid() OR public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "sponsorship_orders: authenticated INSERT own" ON public.sponsorship_orders;
CREATE POLICY "sponsorship_orders: authenticated INSERT own"
  ON public.sponsorship_orders FOR INSERT
  TO authenticated
  WITH CHECK (merchant_id = auth.uid());

DROP POLICY IF EXISTS "sponsorship_orders: admin UPDATE" ON public.sponsorship_orders;
CREATE POLICY "sponsorship_orders: admin UPDATE"
  ON public.sponsorship_orders FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "sponsorship_orders: admin DELETE" ON public.sponsorship_orders;
CREATE POLICY "sponsorship_orders: admin DELETE"
  ON public.sponsorship_orders FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin');

-- ============================================================
-- PHẦN 4: RPC DUYỆT 1 CHẠM NGUYÊN TỬ (ATOMIC SECURITY DEFINER)
-- ============================================================

-- 4A. Admin bấm "Xác nhận đã nhận tiền" (hoặc Từ chối) cho đơn gói Ghim nổi bật
CREATE OR REPLACE FUNCTION public.review_sponsorship_order(
  p_order_id bigint,
  p_action text DEFAULT 'approved',
  p_admin_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.sponsorship_orders%ROWTYPE;
  v_new_expiry timestamptz := NULL;
BEGIN
  IF COALESCE(public.get_my_role(), 'user') <> 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN: Chỉ Admin mới có quyền duyệt đơn thanh toán.';
  END IF;

  IF p_action NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'INVALID_ACTION: p_action chỉ nhận approved hoặc rejected.';
  END IF;

  -- Khóa dòng đơn hàng để chống click đúp cộng dồn 2 lần
  SELECT *
    INTO v_order
  FROM public.sponsorship_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Không tìm thấy đơn hàng #%.', p_order_id;
  END IF;

  IF v_order.status <> 'pending' THEN
    RAISE EXCEPTION 'ALREADY_PROCESSED: Đơn hàng #% đã được xử lý trước đó (trạng thái: %).', p_order_id, v_order.status;
  END IF;

  IF p_action = 'approved' THEN
    IF v_order.target_type = 'location' THEN
      UPDATE public.locations
      SET
        is_sponsored = true,
        sponsored_until = GREATEST(COALESCE(sponsored_until, now()), now())
                          + make_interval(days => v_order.package_days)
      WHERE id = v_order.target_id::bigint
      RETURNING sponsored_until INTO v_new_expiry;

      IF v_new_expiry IS NULL THEN
        RAISE EXCEPTION 'TARGET_NOT_FOUND: Không tìm thấy địa điểm ID %.', v_order.target_id;
      END IF;

    ELSIF v_order.target_type = 'specialty' THEN
      UPDATE public.specialties
      SET
        is_featured = true,
        featured_until = GREATEST(COALESCE(featured_until, now()), now())
                         + make_interval(days => v_order.package_days)
      WHERE id = v_order.target_id::uuid
      RETURNING featured_until INTO v_new_expiry;

      IF v_new_expiry IS NULL THEN
        RAISE EXCEPTION 'TARGET_NOT_FOUND: Không tìm thấy đặc sản ID %.', v_order.target_id;
      END IF;
    END IF;
  END IF;

  UPDATE public.sponsorship_orders
  SET
    status = p_action,
    admin_note = COALESCE(p_admin_note, admin_note),
    approved_by = auth.uid(),
    approved_at = now(),
    expires_at_after = v_new_expiry
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'order_id', p_order_id,
    'status', p_action,
    'target_type', v_order.target_type,
    'target_id', v_order.target_id,
    'expires_at', v_new_expiry
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.review_sponsorship_order(bigint, text, text) TO authenticated;

-- 4B. Admin duyệt 1 chạm hồ sơ đăng ký cơ sở mới của Tiểu thương
CREATE OR REPLACE FUNCTION public.review_merchant_application(
  p_app_id bigint,
  p_action text DEFAULT 'approved',
  p_admin_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.merchant_applications%ROWTYPE;
  v_cat_id bigint;
  v_loc_id bigint;
  v_spec_id uuid;
  v_created_id text := NULL;
  v_spec_cat text;
BEGIN
  IF COALESCE(public.get_my_role(), 'user') <> 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN: Chỉ Admin mới có quyền xét duyệt hồ sơ tiểu thương.';
  END IF;

  IF p_action NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'INVALID_ACTION: p_action chỉ nhận approved hoặc rejected.';
  END IF;

  SELECT *
    INTO v_app
  FROM public.merchant_applications
  WHERE id = p_app_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Không tìm thấy hồ sơ #%.', p_app_id;
  END IF;

  IF v_app.status <> 'pending' THEN
    RAISE EXCEPTION 'ALREADY_PROCESSED: Hồ sơ #% đã được xử lý trước đó.', p_app_id;
  END IF;

  IF p_action = 'approved' THEN
    IF v_app.target_type = 'location' THEN
      SELECT id INTO v_cat_id
      FROM public.categories
      WHERE lower(trim(name)) = lower(trim(v_app.category_label))
      LIMIT 1;

      IF v_cat_id IS NULL THEN
        SELECT id INTO v_cat_id FROM public.categories ORDER BY id ASC LIMIT 1;
      END IF;

      INSERT INTO public.locations (
        name, name_en, category_id, zone,
        lat, lng, phone, description, description_en,
        image_url, owner_id, status
      )
      VALUES (
        v_app.business_name,
        NULLIF(trim(COALESCE(v_app.business_name_en, '')), ''),
        v_cat_id,
        v_app.zone,
        COALESCE(v_app.lat, 10.262644),
        COALESCE(v_app.lng, 105.267768),
        v_app.phone,
        COALESCE(v_app.description, v_app.address),
        NULLIF(trim(COALESCE(v_app.description_en, '')), ''),
        v_app.image_url,
        v_app.applicant_id,
        'active'
      )
      RETURNING id INTO v_loc_id;

      v_created_id := v_loc_id::text;

    ELSIF v_app.target_type = 'specialty' THEN
      v_spec_cat := CASE
        WHEN v_app.category_label IN ('an-vat', 'qua-bieu', 'nong-san', 'khac') THEN v_app.category_label
        ELSE 'qua-bieu'
      END;

      INSERT INTO public.specialties (
        name, name_en, category, zone,
        price_range, description, description_en,
        image_url, seller_name, address,
        lat, lng, contact_link, owner_id, is_active
      )
      VALUES (
        v_app.business_name,
        NULLIF(trim(COALESCE(v_app.business_name_en, '')), ''),
        v_spec_cat,
        v_app.zone,
        COALESCE(NULLIF(trim(COALESCE(v_app.price_hint, '')), ''), 'Liên hệ'),
        v_app.description,
        NULLIF(trim(COALESCE(v_app.description_en, '')), ''),
        v_app.image_url,
        v_app.business_name,
        v_app.address,
        v_app.lat,
        v_app.lng,
        'tel:' || regexp_replace(COALESCE(v_app.phone, ''), '[^0-9+]', '', 'g'),
        v_app.applicant_id,
        true
      )
      RETURNING id INTO v_spec_id;

      v_created_id := v_spec_id::text;
    END IF;

    -- Nâng role tài khoản từ user lên manager để tiểu thương quản lý cơ sở
    UPDATE public.profiles
    SET role = 'manager'
    WHERE id = v_app.applicant_id
      AND role = 'user';
  END IF;

  UPDATE public.merchant_applications
  SET
    status = p_action,
    admin_note = COALESCE(p_admin_note, admin_note),
    created_target_id = v_created_id,
    reviewed_by = auth.uid(),
    reviewed_at = now()
  WHERE id = p_app_id;

  RETURN jsonb_build_object(
    'ok', true,
    'app_id', p_app_id,
    'status', p_action,
    'created_target_id', v_created_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.review_merchant_application(bigint, text, text) TO authenticated;
