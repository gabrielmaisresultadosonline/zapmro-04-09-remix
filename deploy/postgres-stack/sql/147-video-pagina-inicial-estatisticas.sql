-- 147 — Vídeo da página inicial e estatísticas públicas de audiência.
-- O visitante grava apenas eventos pela função pública; IP, região e totais
-- ficam disponíveis exclusivamente para o service_role usado pelo AdminCentral.

CREATE TABLE IF NOT EXISTS public.sales_homepage_settings (
  id text PRIMARY KEY DEFAULT 'home' CHECK (id = 'home'),
  video_url text,
  storage_path text,
  file_name text,
  file_size bigint,
  mime_type text,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
GRANT SELECT ON public.sales_homepage_settings TO anon, authenticated;
GRANT ALL ON public.sales_homepage_settings TO service_role;
ALTER TABLE public.sales_homepage_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public can read active homepage video" ON public.sales_homepage_settings;
CREATE POLICY "Public can read active homepage video"
  ON public.sales_homepage_settings FOR SELECT TO anon, authenticated
  USING (id = 'home' AND is_active = true);
INSERT INTO public.sales_homepage_settings (id) VALUES ('home') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.sales_homepage_visitors (
  visitor_id uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  page_views integer NOT NULL DEFAULT 0 CHECK (page_views >= 0),
  country text,
  region text,
  city text,
  started_at timestamptz,
  reached_50_at timestamptz,
  completed_at timestamptz,
  max_progress numeric(5,2) NOT NULL DEFAULT 0 CHECK (max_progress BETWEEN 0 AND 100),
  max_position_seconds numeric(10,2) NOT NULL DEFAULT 0 CHECK (max_position_seconds >= 0),
  duration_seconds numeric(10,2) CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  last_video_event_at timestamptz
);
GRANT ALL ON public.sales_homepage_visitors TO service_role;
REVOKE ALL ON public.sales_homepage_visitors FROM anon, authenticated;
ALTER TABLE public.sales_homepage_visitors ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS sales_homepage_visitors_last_seen_idx
  ON public.sales_homepage_visitors (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS sales_homepage_visitors_region_idx
  ON public.sales_homepage_visitors (country, region, city);

CREATE OR REPLACE FUNCTION public.sales_homepage_track_visit(
  p_visitor_id uuid,
  p_country text DEFAULT NULL,
  p_region text DEFAULT NULL,
  p_city text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.sales_homepage_visitors (
    visitor_id, page_views, country, region, city
  ) VALUES (
    p_visitor_id, 1,
    NULLIF(LEFT(p_country, 120), ''), NULLIF(LEFT(p_region, 120), ''), NULLIF(LEFT(p_city, 120), '')
  )
  ON CONFLICT (visitor_id) DO UPDATE SET
    page_views = public.sales_homepage_visitors.page_views + 1,
    last_seen_at = clock_timestamp(),
    country = COALESCE(public.sales_homepage_visitors.country, EXCLUDED.country),
    region = COALESCE(public.sales_homepage_visitors.region, EXCLUDED.region),
    city = COALESCE(public.sales_homepage_visitors.city, EXCLUDED.city);
END $$;
REVOKE ALL ON FUNCTION public.sales_homepage_track_visit(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sales_homepage_track_visit(uuid,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.sales_homepage_track_video(
  p_visitor_id uuid,
  p_position_seconds numeric,
  p_duration_seconds numeric,
  p_completed boolean DEFAULT false
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_progress numeric(5,2);
  v_position numeric(10,2);
  v_duration numeric(10,2);
BEGIN
  IF p_duration_seconds IS NULL OR p_duration_seconds <= 0 OR p_duration_seconds > 86400
     OR p_position_seconds IS NULL OR p_position_seconds < 0 THEN
    RAISE EXCEPTION 'Progresso de vídeo inválido';
  END IF;
  v_duration := ROUND(p_duration_seconds, 2);
  v_position := ROUND(LEAST(p_position_seconds, p_duration_seconds), 2);
  v_progress := ROUND(LEAST(100, GREATEST(0, (v_position / v_duration) * 100)), 2);

  INSERT INTO public.sales_homepage_visitors (
    visitor_id, page_views, started_at, reached_50_at, completed_at,
    max_progress, max_position_seconds, duration_seconds, last_video_event_at
  ) VALUES (
    p_visitor_id, 0, clock_timestamp(),
    CASE WHEN v_progress >= 50 THEN clock_timestamp() END,
    CASE WHEN p_completed AND v_progress >= 95 THEN clock_timestamp() END,
    v_progress, v_position, v_duration, clock_timestamp()
  )
  ON CONFLICT (visitor_id) DO UPDATE SET
    last_seen_at = clock_timestamp(),
    started_at = COALESCE(public.sales_homepage_visitors.started_at, clock_timestamp()),
    reached_50_at = CASE
      WHEN GREATEST(public.sales_homepage_visitors.max_progress, v_progress) >= 50
      THEN COALESCE(public.sales_homepage_visitors.reached_50_at, clock_timestamp())
      ELSE public.sales_homepage_visitors.reached_50_at
    END,
    completed_at = CASE
      WHEN p_completed AND v_progress >= 95
      THEN COALESCE(public.sales_homepage_visitors.completed_at, clock_timestamp())
      ELSE public.sales_homepage_visitors.completed_at
    END,
    max_progress = GREATEST(public.sales_homepage_visitors.max_progress, v_progress),
    max_position_seconds = GREATEST(public.sales_homepage_visitors.max_position_seconds, v_position),
    duration_seconds = v_duration,
    last_video_event_at = clock_timestamp();
END $$;
REVOKE ALL ON FUNCTION public.sales_homepage_track_video(uuid,numeric,numeric,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sales_homepage_track_video(uuid,numeric,numeric,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.sales_homepage_admin_stats()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH regional AS (
    SELECT
      COALESCE(NULLIF(country, ''), 'Não identificada') AS country,
      COALESCE(NULLIF(region, ''), '') AS region,
      COALESCE(NULLIF(city, ''), '') AS city,
      count(*)::integer AS visitors
    FROM public.sales_homepage_visitors
    GROUP BY 1, 2, 3
    ORDER BY visitors DESC, country, region, city
    LIMIT 100
  )
  SELECT jsonb_build_object(
    'pageViews', COALESCE(sum(v.page_views), 0),
    'uniqueVisitors', count(v.visitor_id),
    'started', count(v.started_at),
    'fiftyPercent', count(v.reached_50_at),
    'completed', count(v.completed_at),
    'regions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'country', r.country, 'region', r.region, 'city', r.city, 'visitors', r.visitors
      ) ORDER BY r.visitors DESC, r.country, r.region, r.city)
      FROM regional r
    ), '[]'::jsonb)
  )
  FROM public.sales_homepage_visitors v;
$$;
REVOKE ALL ON FUNCTION public.sales_homepage_admin_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sales_homepage_admin_stats() TO service_role;
NOTIFY pgrst, 'reload schema';
