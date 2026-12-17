-- =============================================================================
-- 159 — Google Authenticator obrigatório no /admincentral
--
-- Porquê: a senha do painel já vazou uma vez. O segredo do autenticador e o
-- controle de tentativas ficam aqui, fora do alcance do navegador: só a função
-- de entrada (service_role) usa estas rotinas. Uma linha só (um único dono).
--
-- Perdeu o celular: deploy/redefinir-autenticador-admin.sh apaga a linha e a
-- próxima entrada com a senha configura um autenticador novo.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.crm_admin_central_totp (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  secret text NOT NULL CHECK (secret ~ '^[A-Z2-7]{32}$'),
  confirmed_at timestamptz,
  last_counter bigint NOT NULL DEFAULT 0,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.crm_admin_central_totp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_admin_central_totp FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.crm_admin_central_totp TO service_role;

-- Cria a configuração pendente (se não houver) e devolve o segredo SOMENTE
-- enquanto ela não foi confirmada com um código válido.
CREATE OR REPLACE FUNCTION public.crm_admin_central_totp_enroll(p_secret text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.crm_admin_central_totp%ROWTYPE;
BEGIN
  INSERT INTO public.crm_admin_central_totp (id, secret)
  VALUES (true, p_secret)
  ON CONFLICT (id) DO NOTHING;

  SELECT * INTO r FROM public.crm_admin_central_totp WHERE id;
  IF r.confirmed_at IS NOT NULL THEN
    RETURN jsonb_build_object('confirmed', true);
  END IF;
  RETURN jsonb_build_object('confirmed', false, 'secret', r.secret);
END;
$$;

-- Reserva uma tentativa ANTES da conferência: a 5ª seguida fecha a porta por
-- 15 minutos, mesmo que as tentativas cheguem todas ao mesmo tempo.
CREATE OR REPLACE FUNCTION public.crm_admin_central_totp_begin()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.crm_admin_central_totp%ROWTYPE;
BEGIN
  UPDATE public.crm_admin_central_totp t SET
    failed_attempts = CASE WHEN t.locked_until IS NOT NULL THEN 1 ELSE t.failed_attempts + 1 END,
    locked_until = CASE
      WHEN t.locked_until IS NULL AND t.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
      ELSE NULL
    END,
    updated_at = now()
  WHERE t.id AND (t.locked_until IS NULL OR t.locked_until <= now())
  RETURNING * INTO r;

  IF FOUND THEN
    RETURN jsonb_build_object('state', 'ok', 'secret', r.secret);
  END IF;
  IF EXISTS (SELECT 1 FROM public.crm_admin_central_totp WHERE id) THEN
    RETURN jsonb_build_object('state', 'locked');
  END IF;
  RETURN jsonb_build_object('state', 'missing');
END;
$$;

-- Aceita o código uma única vez (contador sempre crescente), confirma a
-- configuração na primeira vez e zera as tentativas.
CREATE OR REPLACE FUNCTION public.crm_admin_central_totp_accept(p_counter bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.crm_admin_central_totp t SET
    last_counter = p_counter,
    confirmed_at = COALESCE(t.confirmed_at, now()),
    failed_attempts = 0,
    locked_until = NULL,
    updated_at = now()
  WHERE t.id AND t.last_counter < p_counter;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_admin_central_totp_enroll(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_admin_central_totp_begin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_admin_central_totp_accept(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_admin_central_totp_enroll(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_admin_central_totp_begin() TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_admin_central_totp_accept(bigint) TO service_role;

NOTIFY pgrst, 'reload schema';
