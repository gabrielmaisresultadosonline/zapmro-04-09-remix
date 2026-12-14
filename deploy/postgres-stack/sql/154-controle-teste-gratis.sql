-- 154 — Teste grátis do CRM desativado por padrão e controlado pelo AdminCentral.
-- A configuração é pública somente para leitura; alterações passam pelo AdminCentral
-- autenticado no servidor com service_role.

CREATE TABLE IF NOT EXISTS public.sales_commercial_settings (
  id text PRIMARY KEY DEFAULT 'global' CHECK (id = 'global'),
  free_trial_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

GRANT SELECT ON public.sales_commercial_settings TO anon, authenticated;
GRANT ALL ON public.sales_commercial_settings TO service_role;
ALTER TABLE public.sales_commercial_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read commercial settings" ON public.sales_commercial_settings;
CREATE POLICY "Public can read commercial settings"
  ON public.sales_commercial_settings FOR SELECT TO anon, authenticated
  USING (id = 'global');

INSERT INTO public.sales_commercial_settings (id, free_trial_enabled)
VALUES ('global', false)
ON CONFLICT (id) DO NOTHING;

-- Novos perfis não recebem dois dias implicitamente pela definição antiga da tabela.
-- Quando a opção estiver ativa, a conexão do WhatsApp inicia o teste explicitamente.
ALTER TABLE public.crm_profiles
  ALTER COLUMN trial_ends_at DROP DEFAULT;

NOTIFY pgrst, 'reload schema';
