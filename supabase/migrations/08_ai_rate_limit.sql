-- ============================================================
--  NUISAP MAP – CHỐNG SPAM & BẢO VỆ QUOTA AI CHATBOT (SERVER-SIDE)
--  File: supabase/migrations/08_ai_rate_limit.sql
--  Chạy trên Supabase SQL Editor (an toàn khi chạy lại nhiều lần)
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ai_rate_limits (
  client_key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  window_count integer NOT NULL DEFAULT 1,
  day_start timestamptz NOT NULL DEFAULT now(),
  day_count integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_rate_limits_updated_at
  ON public.ai_rate_limits (updated_at);

-- Bật RLS và KHÔNG mở bất kỳ policy nào cho anon/authenticated
-- Chỉ Edge Function gọi qua hàm SECURITY DEFINER bên dưới
ALTER TABLE public.ai_rate_limits ENABLE ROW LEVEL SECURITY;

DROP FUNCTION IF EXISTS public.check_ai_rate_limit(text, integer, integer);

CREATE OR REPLACE FUNCTION public.check_ai_rate_limit(
  p_client_key text,
  p_max_per_10m integer DEFAULT 12,
  p_max_per_day integer DEFAULT 40
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := left(trim(COALESCE(p_client_key, '')), 120);
  v_now timestamptz := now();
  v_row public.ai_rate_limits%ROWTYPE;
  v_win_count integer;
  v_day_count integer;
  v_win_start timestamptz;
  v_day_start timestamptz;
BEGIN
  IF v_key = '' THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'INVALID_CLIENT_KEY');
  END IF;

  -- Dọn ngẫu nhiên ~2% số lần gọi để bảng luôn gọn nhẹ, không phình dung lượng
  IF random() < 0.02 THEN
    DELETE FROM public.ai_rate_limits
    WHERE updated_at < (v_now - interval '2 days');
  END IF;

  SELECT *
    INTO v_row
  FROM public.ai_rate_limits
  WHERE client_key = v_key
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.ai_rate_limits (
      client_key, window_start, window_count, day_start, day_count, updated_at
    )
    VALUES (v_key, v_now, 1, v_now, 1, v_now);

    RETURN jsonb_build_object(
      'allowed', true,
      'remaining_10m', GREATEST(0, p_max_per_10m - 1),
      'remaining_day', GREATEST(0, p_max_per_day - 1)
    );
  END IF;

  -- Tính cửa sổ 10 phút
  IF v_row.window_start <= (v_now - interval '10 minutes') THEN
    v_win_start := v_now;
    v_win_count := 1;
  ELSE
    v_win_start := v_row.window_start;
    v_win_count := v_row.window_count + 1;
  END IF;

  -- Tính cửa sổ 24 giờ
  IF v_row.day_start <= (v_now - interval '24 hours') THEN
    v_day_start := v_now;
    v_day_count := 1;
  ELSE
    v_day_start := v_row.day_start;
    v_day_count := v_row.day_count + 1;
  END IF;

  IF v_win_count > p_max_per_10m THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'RATE_LIMIT_10M',
      'retry_after_sec', GREATEST(10, EXTRACT(EPOCH FROM ((v_row.window_start + interval '10 minutes') - v_now))::int)
    );
  END IF;

  IF v_day_count > p_max_per_day THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'RATE_LIMIT_DAY',
      'retry_after_sec', GREATEST(60, EXTRACT(EPOCH FROM ((v_row.day_start + interval '24 hours') - v_now))::int)
    );
  END IF;

  UPDATE public.ai_rate_limits
  SET
    window_start = v_win_start,
    window_count = v_win_count,
    day_start = v_day_start,
    day_count = v_day_count,
    updated_at = v_now
  WHERE client_key = v_key;

  RETURN jsonb_build_object(
    'allowed', true,
    'remaining_10m', GREATEST(0, p_max_per_10m - v_win_count),
    'remaining_day', GREATEST(0, p_max_per_day - v_day_count)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_ai_rate_limit(text, integer, integer) TO anon, authenticated, service_role;
