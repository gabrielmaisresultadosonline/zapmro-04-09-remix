-- 148 — Conteúdo da tela inicial do CRM e tarja de atualização.
-- Clientes autenticados apenas leem; todo envio e alteração passa pelo AdminCentral
-- autenticado no servidor com service_role.

CREATE TABLE IF NOT EXISTS public.sales_onboarding_settings (
  id text PRIMARY KEY DEFAULT 'onboarding' CHECK (id = 'onboarding'),
  welcome_video_url text,
  welcome_storage_path text,
  welcome_file_name text,
  welcome_file_size bigint,
  welcome_updated_at timestamptz,
  connection_video_url text,
  connection_storage_path text,
  connection_file_name text,
  connection_file_size bigint,
  connection_updated_at timestamptz,
  connection_explanation text NOT NULL DEFAULT 'Assista ao vídeo e siga o passo a passo para conectar seu WhatsApp oficial. Depois da conexão, o número aparecerá nesta tela para você abrir as conversas.',
  banner_enabled boolean NOT NULL DEFAULT false,
  banner_text text NOT NULL DEFAULT 'Estamos passando por algumas atualizações visuais na página, então caso não encontre algum vídeo, estamos atualizando.',
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

GRANT SELECT ON public.sales_onboarding_settings TO authenticated;
GRANT ALL ON public.sales_onboarding_settings TO service_role;
REVOKE ALL ON public.sales_onboarding_settings FROM anon;
ALTER TABLE public.sales_onboarding_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read onboarding" ON public.sales_onboarding_settings;
CREATE POLICY "Authenticated users can read onboarding"
  ON public.sales_onboarding_settings FOR SELECT TO authenticated
  USING (id = 'onboarding' AND auth.uid() IS NOT NULL);

INSERT INTO public.sales_onboarding_settings (id) VALUES ('onboarding')
ON CONFLICT (id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
