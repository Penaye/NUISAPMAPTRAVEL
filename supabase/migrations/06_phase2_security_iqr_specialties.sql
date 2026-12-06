-- ============================================================
--  NUISAP MAP – GIAI ĐOẠN 2:
--    1. GPS Geofencing (<= 300m), Trust Weight & DB Rate Limit
--    2. PostgreSQL IQR + Weighted Median RPC (100k+ rows ready)
--    3. Chống spam lượt xem đặc sản (DB Cooldown + localStorage)
--  File: supabase/migrations/06_phase2_security_iqr_specialties.sql
--  Chạy trên Supabase SQL Editor (an toàn khi chạy lại nhiều lần)
-- ============================================================

-- ============================================================
-- PHẦN 1: CỘT GPS / TRUST WEIGHT & HÀM HAVERSINE
-- ============================================================
ALTER TABLE public.community_price_reports
  ADD COLUMN IF NOT EXISTS user_lat double precision,
  ADD COLUMN IF NOT EXISTS user_lng double precision,
  ADD COLUMN IF NOT EXISTS distance_meters integer,
  ADD COLUMN IF NOT EXISTS is_on_site boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS trust_weight numeric(3,1) NOT NULL DEFAULT 1.0;

-- Hàm tính khoảng cách Haversine giữa 2 tọa độ (trả về mét)
CREATE OR REPLACE FUNCTION public.haversine_meters(
  lat1 double precision,
  lng1 double precision,
  lat2 double precision,
  lng2 double precision
)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT 6371000.0 * 2.0 * asin(
    sqrt(
      LEAST(
        1.0,
        GREATEST(
          0.0,
          power(sin(radians(lat2 - lat1) / 2.0), 2)
          + cos(radians(lat1)) * cos(radians(lat2))
            * power(sin(radians(lng2 - lng1) / 2.0), 2)
        )
      )
    )
  );
$$;

GRANT EXECUTE ON FUNCTION public.haversine_meters(double precision, double precision, double precision, double precision) TO anon, authenticated;

-- ============================================================
-- PHẦN 2: TRIGGER GEOFENCING (<= 300m) + RATE LIMIT (3/ngày, 1/dịch vụ/ngày)
-- ============================================================
CREATE OR REPLACE FUNCTION public.trg_fn_cpr_geofence_and_rate_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.get_my_role();
  v_daily_count integer := 0;
  v_recent_same_service boolean := false;
  v_loc_lat double precision;
  v_loc_lng double precision;
  v_dist_m integer;
BEGIN
  -- 1. Luôn khóa chặt user_id & các cờ bảo mật ở server (KHÔNG tin Client)
  IF v_uid IS NOT NULL THEN
    NEW.user_id := v_uid;
  END IF;

  NEW.is_on_site := false;
  NEW.trust_weight := 1.0;
  NEW.distance_meters := NULL;

  -- Chỉ Admin mới được đặt trực tiếp moderation_status / is_test_data
  IF COALESCE(v_role, 'user') <> 'admin' THEN
    NEW.moderation_status := 'pending';
    NEW.is_test_data := false;
  END IF;

  -- 2. Kiểm tra Rate Limit ở tầng Database (bỏ qua nếu Admin hoặc dữ liệu test)
  IF COALESCE(v_role, 'user') <> 'admin'
     AND COALESCE(NEW.is_test_data, false) = false
     AND NEW.user_id IS NOT NULL THEN

    -- 2a. Tối đa 3 báo cáo giá / ngày (24 giờ gần nhất)
    SELECT COUNT(*)
      INTO v_daily_count
    FROM public.community_price_reports
    WHERE user_id = NEW.user_id
      AND COALESCE(is_test_data, false) = false
      AND created_at >= (now() - interval '1 day');

    IF v_daily_count >= 3 THEN
      RAISE EXCEPTION 'RATE_LIMIT_DAILY: Bạn đã đạt giới hạn tối đa 3 báo cáo giá mỗi ngày. Vui lòng thử lại sau 24 giờ.'
        USING ERRCODE = 'P0001';
    END IF;

    -- 2b. Tối đa 1 báo cáo / ngày (24 giờ) cho cùng 1 dịch vụ tại cùng 1 địa điểm
    -- (Vẫn cho phép báo nhiều dịch vụ khác nhau trong cùng quán và báo lại vào ngày hôm sau nếu giá đổi)
    SELECT EXISTS (
      SELECT 1
      FROM public.community_price_reports
      WHERE user_id = NEW.user_id
        AND location_id = NEW.location_id
        AND COALESCE(is_test_data, false) = false
        AND created_at >= (now() - interval '1 day')
        AND (
          (NEW.price_item_id IS NOT NULL AND price_item_id = NEW.price_item_id)
          OR lower(trim(COALESCE(service_name, ''))) = lower(trim(COALESCE(NEW.service_name, '')))
        )
    )
      INTO v_recent_same_service;

    IF v_recent_same_service THEN
      RAISE EXCEPTION 'RATE_LIMIT_SERVICE_DAILY: Bạn đã gửi báo cáo giá cho dịch vụ này trong 24 giờ qua. Vui lòng thử lại vào ngày mai.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- 3. Proof-of-Presence (GPS Geofencing <= 300m)
  IF NEW.user_lat IS NOT NULL AND NEW.user_lng IS NOT NULL THEN
    IF NEW.user_lat < -90 OR NEW.user_lat > 90 OR NEW.user_lng < -180 OR NEW.user_lng > 180 THEN
      -- Tọa độ không hợp lệ -> hủy bỏ GPS nhưng vẫn cho phép lưu báo cáo bình thường
      NEW.user_lat := NULL;
      NEW.user_lng := NULL;
    ELSE
      SELECT l.lat, l.lng
        INTO v_loc_lat, v_loc_lng
      FROM public.locations l
      WHERE l.id = NEW.location_id;

      IF v_loc_lat IS NOT NULL AND v_loc_lng IS NOT NULL THEN
        v_dist_m := round(public.haversine_meters(NEW.user_lat, NEW.user_lng, v_loc_lat, v_loc_lng))::integer;
        NEW.distance_meters := v_dist_m;
        IF v_dist_m <= 300 THEN
          NEW.is_on_site := true;
          NEW.trust_weight := 2.0;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cpr_geofence_and_rate_limit ON public.community_price_reports;
CREATE TRIGGER trg_cpr_geofence_and_rate_limit
  BEFORE INSERT ON public.community_price_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_cpr_geofence_and_rate_limit();

-- ============================================================
-- PHẦN 3: INDEX TỐI ƯU CHO 100.000+ BẢN GHI & SIẾT RLS BẢO MẬT
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_cpr_rate_limit_user_created
  ON public.community_price_reports (user_id, created_at DESC)
  WHERE is_test_data = false;

CREATE INDEX IF NOT EXISTS idx_cpr_rate_limit_user_loc_created
  ON public.community_price_reports (user_id, location_id, created_at DESC)
  WHERE is_test_data = false;

CREATE INDEX IF NOT EXISTS idx_cpr_iqr_stats
  ON public.community_price_reports (location_id, moderation_status, condition_type, transaction_date DESC)
  WHERE is_test_data = false;

-- Siết RLS: Không cho public đọc raw rows (tránh lộ user_id, user_lat, user_lng, receipt_url)
-- Du khách chỉ đọc số liệu tổng hợp đã ẩn danh thông qua RPC get_location_price_stats()
DROP POLICY IF EXISTS "cpr: public SELECT" ON public.community_price_reports;
DROP POLICY IF EXISTS "cpr: owner or admin/manager SELECT" ON public.community_price_reports;
CREATE POLICY "cpr: owner or admin/manager SELECT"
  ON public.community_price_reports FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.get_my_role() IN ('admin', 'manager')
  );

-- ============================================================
-- PHẦN 4: RPC TÍNH IQR + WEIGHTED MEDIAN TRÊN POSTGRESQL
-- ============================================================
DROP FUNCTION IF EXISTS public.get_location_price_stats(bigint, integer);

CREATE OR REPLACE FUNCTION public.get_location_price_stats(
  p_location_id bigint,
  p_lookback_days integer DEFAULT 90
)
RETURNS TABLE (
  price_item_id bigint,
  service_key text,
  unit_key text,
  condition_group text,
  sample_count integer,
  raw_approved_count integer,
  pending_count integer,
  outliers_removed integer,
  on_site_count integer,
  on_site_ratio numeric(5,2),
  median_price numeric,
  q1 numeric,
  q3 numeric,
  iqr numeric,
  min_price numeric,
  max_price numeric,
  oldest_date date,
  newest_date date,
  is_verified boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT
      r.price_item_id::bigint AS price_item_id,
      lower(trim(COALESCE(r.service_name, ''))) AS service_key,
      lower(trim(COALESCE(r.unit, ''))) AS unit_key,
      CASE
        WHEN lower(trim(COALESCE(r.condition_type, ''))) IN ('', 'normal', 'weekday') THEN 'normal'
        ELSE lower(trim(r.condition_type))
      END AS condition_group,
      r.actual_price::numeric AS actual_price,
      COALESCE(r.trust_weight, 1.0)::numeric AS trust_weight,
      COALESCE(r.is_on_site, false) AS is_on_site,
      r.moderation_status,
      COALESCE(r.transaction_date::date, r.created_at::date) AS report_date
    FROM public.community_price_reports r
    WHERE r.location_id = p_location_id
      AND COALESCE(r.is_test_data, false) = false
      AND r.actual_price IS NOT NULL
      AND r.actual_price >= 0
      AND COALESCE(r.transaction_date::timestamptz, r.created_at)
            >= (now() - make_interval(days => GREATEST(1, LEAST(COALESCE(p_lookback_days, 90), 365))))
  ),
  all_groups AS (
    SELECT
      price_item_id,
      service_key,
      unit_key,
      condition_group,
      COUNT(*) FILTER (WHERE moderation_status = 'pending')::integer AS pending_count
    FROM scoped
    WHERE moderation_status IN ('approved', 'pending')
    GROUP BY price_item_id, service_key, unit_key, condition_group
  ),
  approved_rows AS (
    SELECT * FROM scoped WHERE moderation_status = 'approved'
  ),
  base_quartiles AS (
    SELECT
      price_item_id,
      service_key,
      unit_key,
      condition_group,
      COUNT(*)::integer AS raw_approved_count,
      PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY actual_price) AS raw_q1,
      PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY actual_price) AS raw_median,
      PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY actual_price) AS raw_q3,
      (
        PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY actual_price)
        - PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY actual_price)
      ) AS raw_iqr
    FROM approved_rows
    GROUP BY price_item_id, service_key, unit_key, condition_group
  ),
  -- Lọc ngoại lai IQR: giữ nguyên toàn bộ mẫu khi n < 4 hoặc IQR = 0 (tất cả giá bằng nhau)
  inliers AS (
    SELECT
      a.price_item_id,
      a.service_key,
      a.unit_key,
      a.condition_group,
      a.actual_price,
      a.trust_weight,
      a.is_on_site,
      a.report_date,
      b.raw_approved_count
    FROM approved_rows a
    JOIN base_quartiles b
      ON a.price_item_id IS NOT DISTINCT FROM b.price_item_id
     AND a.service_key = b.service_key
     AND a.unit_key = b.unit_key
     AND a.condition_group = b.condition_group
    WHERE b.raw_approved_count < 4
       OR b.raw_iqr = 0
       OR (
         a.actual_price >= (b.raw_q1 - 1.5 * b.raw_iqr)
         AND a.actual_price <= (b.raw_q3 + 1.5 * b.raw_iqr)
       )
  ),
  -- Tính Weighted Median dựa trên trust_weight (is_on_site = 2.0, mặc định = 1.0)
  weighted_ordered AS (
    SELECT
      price_item_id,
      service_key,
      unit_key,
      condition_group,
      actual_price,
      SUM(trust_weight) OVER (
        PARTITION BY price_item_id, service_key, unit_key, condition_group
        ORDER BY actual_price ASC, report_date DESC
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
      ) AS cum_weight,
      SUM(trust_weight) OVER (
        PARTITION BY price_item_id, service_key, unit_key, condition_group
      ) AS total_weight
    FROM inliers
  ),
  weighted_medians AS (
    SELECT DISTINCT ON (price_item_id, service_key, unit_key, condition_group)
      price_item_id,
      service_key,
      unit_key,
      condition_group,
      round(actual_price) AS weighted_median
    FROM weighted_ordered
    WHERE cum_weight >= (total_weight / 2.0)
    ORDER BY price_item_id, service_key, unit_key, condition_group, cum_weight ASC, actual_price ASC
  ),
  inlier_stats AS (
    SELECT
      i.price_item_id,
      i.service_key,
      i.unit_key,
      i.condition_group,
      COUNT(*)::integer AS sample_count,
      MAX(i.raw_approved_count)::integer AS raw_approved_count,
      (MAX(i.raw_approved_count) - COUNT(*))::integer AS outliers_removed,
      COUNT(*) FILTER (WHERE i.is_on_site = true)::integer AS on_site_count,
      round(
        (COUNT(*) FILTER (WHERE i.is_on_site = true)::numeric * 100.0) / GREATEST(COUNT(*), 1),
        2
      )::numeric(5,2) AS on_site_ratio,
      round(PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY i.actual_price)::numeric) AS q1,
      round(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY i.actual_price)::numeric) AS unweighted_median,
      round(PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY i.actual_price)::numeric) AS q3,
      round(
        (
          PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY i.actual_price)
          - PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY i.actual_price)
        )::numeric
      ) AS iqr,
      MIN(i.actual_price) AS min_price,
      MAX(i.actual_price) AS max_price,
      MIN(i.report_date) AS oldest_date,
      MAX(i.report_date) AS newest_date
    FROM inliers i
    GROUP BY i.price_item_id, i.service_key, i.unit_key, i.condition_group
  )
  SELECT
    g.price_item_id,
    g.service_key,
    g.unit_key,
    g.condition_group,
    COALESCE(s.sample_count, 0)::integer AS sample_count,
    COALESCE(s.raw_approved_count, 0)::integer AS raw_approved_count,
    g.pending_count,
    COALESCE(s.outliers_removed, 0)::integer AS outliers_removed,
    COALESCE(s.on_site_count, 0)::integer AS on_site_count,
    COALESCE(s.on_site_ratio, 0)::numeric(5,2) AS on_site_ratio,
    COALESCE(wm.weighted_median, s.unweighted_median) AS median_price,
    s.q1,
    s.q3,
    s.iqr,
    s.min_price,
    s.max_price,
    s.oldest_date,
    s.newest_date,
    (COALESCE(s.sample_count, 0) >= 3) AS is_verified
  FROM all_groups g
  LEFT JOIN inlier_stats s
    ON g.price_item_id IS NOT DISTINCT FROM s.price_item_id
   AND g.service_key = s.service_key
   AND g.unit_key = s.unit_key
   AND g.condition_group = s.condition_group
  LEFT JOIN weighted_medians wm
    ON g.price_item_id IS NOT DISTINCT FROM wm.price_item_id
   AND g.service_key = wm.service_key
   AND g.unit_key = wm.unit_key
   AND g.condition_group = wm.condition_group;
$$;

GRANT EXECUTE ON FUNCTION public.get_location_price_stats(bigint, integer) TO anon, authenticated;

-- ============================================================
-- PHẦN 5: CHỐNG SPAM LƯỢT XEM ĐẶC SẢN (DB COOLDOWN 30 PHÚT)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.specialty_view_logs (
  specialty_id uuid NOT NULL REFERENCES public.specialties(id) ON DELETE CASCADE,
  viewer_key text NOT NULL,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (specialty_id, viewer_key)
);

CREATE INDEX IF NOT EXISTS idx_specialty_view_logs_viewed_at
  ON public.specialty_view_logs (viewed_at);

-- Bật RLS và không mở policy nào cho anon/authenticated -> chỉ SECURITY DEFINER RPC truy cập được
ALTER TABLE public.specialty_view_logs ENABLE ROW LEVEL SECURITY;

DROP FUNCTION IF EXISTS public.increment_specialty_view(uuid);
DROP FUNCTION IF EXISTS public.increment_specialty_view(uuid, text);

CREATE OR REPLACE FUNCTION public.increment_specialty_view(
  specialty_id uuid,
  p_viewer_key text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text;
  v_last_viewed timestamptz;
  v_active boolean;
BEGIN
  -- Kiểm tra đặc sản tồn tại và đang hiển thị
  SELECT s.is_active
    INTO v_active
  FROM public.specialties s
  WHERE s.id = increment_specialty_view.specialty_id;

  IF NOT FOUND OR v_active IS DISTINCT FROM true THEN
    RETURN false;
  END IF;

  -- Xác định định danh người xem: ưu tiên user đăng nhập, fallback sang viewer_key từ localStorage
  v_key := COALESCE(
    CASE WHEN auth.uid() IS NOT NULL THEN 'u:' || auth.uid()::text ELSE NULL END,
    NULLIF(left(trim(COALESCE(p_viewer_key, '')), 80), '')
  );

  IF v_key IS NOT NULL THEN
    SELECT l.viewed_at
      INTO v_last_viewed
    FROM public.specialty_view_logs l
    WHERE l.specialty_id = increment_specialty_view.specialty_id
      AND l.viewer_key = v_key;

    -- Chặn cộng dồn nếu đã xem trong vòng 30 phút
    IF v_last_viewed IS NOT NULL AND v_last_viewed > (now() - interval '30 minutes') THEN
      RETURN false;
    END IF;

    INSERT INTO public.specialty_view_logs (specialty_id, viewer_key, viewed_at)
    VALUES (increment_specialty_view.specialty_id, v_key, now())
    ON CONFLICT (specialty_id, viewer_key)
    DO UPDATE SET viewed_at = now();
  END IF;

  UPDATE public.specialties
  SET view_count = view_count + 1
  WHERE id = increment_specialty_view.specialty_id
    AND is_active = true;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_specialty_view(uuid, text) TO anon, authenticated;
