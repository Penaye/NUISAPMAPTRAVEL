-- ============================================================
--  NUISAP MAP – B2B SPONSORED LOCATIONS MIGRATION
--  File: supabase/migrations/02_b2b_sponsored.sql
--  Chạy SAU 01_enable_strict_rls.sql
-- ============================================================

-- ============================================================
-- PHẦN 1: THÊM CỘT VÀO BẢNG locations
-- ============================================================

-- Trạng thái tài trợ (admin toggle)
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS is_sponsored      BOOLEAN     NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sponsored_until   TIMESTAMPTZ          DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS sponsored_priority INT        NOT NULL DEFAULT 0,
  -- Thông tin liên hệ B2B (manager/admin điền)
  ADD COLUMN IF NOT EXISTS phone             TEXT                 DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS website           TEXT                 DEFAULT NULL;

-- Index để query nhanh các sponsored đang active
CREATE INDEX IF NOT EXISTS idx_locations_sponsored
  ON public.locations (is_sponsored, sponsored_until)
  WHERE is_sponsored = TRUE;

-- Index ưu tiên sắp xếp
CREATE INDEX IF NOT EXISTS idx_locations_priority
  ON public.locations (sponsored_priority DESC, id DESC);

-- ============================================================
-- PHẦN 2: TRIGGER – Chặn manager/user tự bật sponsored fields
-- ============================================================

CREATE OR REPLACE FUNCTION public.prevent_sponsored_self_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _role TEXT;
BEGIN
  _role := public.get_my_role();

  -- Chỉ admin được thay đổi is_sponsored, sponsored_until, sponsored_priority
  IF _role <> 'admin' THEN
    IF NEW.is_sponsored IS DISTINCT FROM OLD.is_sponsored THEN
      RAISE EXCEPTION 'Chỉ admin mới được bật/tắt trạng thái Sponsored.';
    END IF;
    IF NEW.sponsored_until IS DISTINCT FROM OLD.sponsored_until THEN
      RAISE EXCEPTION 'Chỉ admin mới được đặt ngày hết hạn Sponsored.';
    END IF;
    IF NEW.sponsored_priority IS DISTINCT FROM OLD.sponsored_priority THEN
      RAISE EXCEPTION 'Chỉ admin mới được đặt mức ưu tiên Sponsored.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_sponsored_self_update ON public.locations;
CREATE TRIGGER trg_prevent_sponsored_self_update
  BEFORE UPDATE ON public.locations
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_sponsored_self_update();


-- ============================================================
-- PHẦN 3: VIEW TIỆN ÍCH – Danh sách địa điểm đang sponsored
-- (Dùng cho Dashboard stats và API)
-- ============================================================

CREATE OR REPLACE VIEW public.active_sponsored_locations
WITH (security_invoker = true) AS
  SELECT
    l.*,
    c.name AS category_name
  FROM public.locations l
  LEFT JOIN public.categories c ON c.id = l.category_id
  WHERE
    l.is_sponsored = TRUE
    AND l.status    = 'active'
    AND (l.sponsored_until IS NULL OR l.sponsored_until > NOW());


-- ============================================================
-- PHẦN 4: CẬP NHẬT RLS POLICY cho locations
-- (Bổ sung: manager không được UPDATE sponsored fields,
--  đã được bảo vệ bởi trigger bên trên)
-- ============================================================

-- Cập nhật policy UPDATE cho manager: chỉ sửa các cột thông thường
-- Trigger đã chặn sponsored fields → policy giữ nguyên từ migration 01
-- Chỉ cần đảm bảo phone, website được manager cập nhật được

-- ============================================================
-- PHẦN 5: GRANT
-- ============================================================
GRANT SELECT ON public.active_sponsored_locations TO anon, authenticated;

-- ============================================================
-- KẾT THÚC MIGRATION 02
-- Sau khi chạy, verify bằng:
--   SELECT column_name, data_type, column_default
--   FROM information_schema.columns
--   WHERE table_name = 'locations'
--   ORDER BY ordinal_position;
-- ============================================================
