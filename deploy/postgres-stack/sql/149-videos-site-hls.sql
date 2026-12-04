-- 149 — Transcodificação HLS dos vídeos do site (página inicial e cadastro inicial).
-- Fila própria, consumida pelo mesmo serviço zapmro-tutorial-transcoder.
-- O MP4 original continua sendo a reserva do player.

CREATE TABLE IF NOT EXISTS public.sales_video_transcodes (
  video_key text PRIMARY KEY CHECK (video_key IN ('home','onboarding_welcome','onboarding_connection')),
  source_url text NOT NULL,
  hls_url text,
  transcode_status text NOT NULL DEFAULT 'pending',
  transcode_step text,
  transcode_progress integer NOT NULL DEFAULT 0,
  transcode_error text,
  transcode_started_at timestamptz,
  transcoded_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.sales_video_transcodes TO anon, authenticated;
GRANT ALL ON public.sales_video_transcodes TO service_role;
ALTER TABLE public.sales_video_transcodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Vídeos do site são públicos" ON public.sales_video_transcodes;
CREATE POLICY "Vídeos do site são públicos" ON public.sales_video_transcodes
  FOR SELECT TO anon, authenticated USING (true);

-- Vídeo trocado => volta para a fila.
CREATE OR REPLACE FUNCTION public.sales_video_transcodes_queue()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.source_url IS DISTINCT FROM OLD.source_url THEN
    NEW.transcode_status := 'pending';
    NEW.transcode_progress := 0;
    NEW.transcode_step := 'na fila';
    NEW.transcode_error := NULL;
    NEW.transcoded_at := NULL;
    NEW.updated_at := now();
    NEW.hls_url := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS sales_video_transcodes_queue ON public.sales_video_transcodes;
CREATE TRIGGER sales_video_transcodes_queue
  BEFORE INSERT OR UPDATE OF source_url ON public.sales_video_transcodes
  FOR EACH ROW EXECUTE FUNCTION public.sales_video_transcodes_queue();

-- Vídeos já publicados entram na fila.
INSERT INTO public.sales_video_transcodes (video_key, source_url)
SELECT 'home', video_url FROM public.sales_homepage_settings WHERE id = 'home' AND video_url IS NOT NULL
ON CONFLICT (video_key) DO NOTHING;
INSERT INTO public.sales_video_transcodes (video_key, source_url)
SELECT 'onboarding_welcome', welcome_video_url FROM public.sales_onboarding_settings WHERE id = 'onboarding' AND welcome_video_url IS NOT NULL
ON CONFLICT (video_key) DO NOTHING;
INSERT INTO public.sales_video_transcodes (video_key, source_url)
SELECT 'onboarding_connection', connection_video_url FROM public.sales_onboarding_settings WHERE id = 'onboarding' AND connection_video_url IS NOT NULL
ON CONFLICT (video_key) DO NOTHING;
