-- =============================================================================
-- 160 — Google Authenticator em cada cadastro do CRM
--
-- Porquê: depois da invasão, o dono decidiu que senha ou sessão copiada não
-- bastam para enviar mensagem, criar template, disparar ou agendar. Cada
-- cadastro configura o próprio autenticador e, a cada abertura da página,
-- libera essas áreas com o código de 6 números.
--
-- Como a regra é garantida:
--   * O segredo e as liberações ficam aqui, fora do alcance do navegador
--     (só service_role).
--   * A liberação é um token aleatório guardado só na memória da página; o
--     banco guarda apenas o SHA-256 dele, com validade.
--   * As funções do servidor conferem o token antes de enviar/criar template.
--   * Gravações feitas direto pelo navegador (agendamentos, disparos,
--     integrações, templates) passam pelo gatilho crm_require_two_factor, que
--     lê o cabeçalho x-crm-2fa do pedido. Parar/cancelar/apagar nunca exige
--     código: interromper um envio tem de ser sempre possível.
--   * Rotinas do servidor (service_role, cron) não são afetadas.
--
-- Esqueceu o celular: só o /admincentral (que também exige autenticador)
-- chama crm_user_totp_reset.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.crm_user_totp (
  user_id uuid PRIMARY KEY,
  secret text NOT NULL CHECK (secret ~ '^[A-Z2-7]{32}$'),
  confirmed_at timestamptz,
  last_counter bigint NOT NULL DEFAULT 0,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_user_totp_sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_user_totp_sessions_user_idx ON public.crm_user_totp_sessions (user_id);

ALTER TABLE public.crm_user_totp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_user_totp_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_user_totp FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.crm_user_totp_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.crm_user_totp TO service_role;
GRANT ALL ON TABLE public.crm_user_totp_sessions TO service_role;

-- Cria a configuração pendente (se não houver) e devolve o segredo SOMENTE
-- enquanto ela não foi confirmada com um código válido.
CREATE OR REPLACE FUNCTION public.crm_user_totp_enroll(p_user_id uuid, p_secret text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.crm_user_totp%ROWTYPE;
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'cadastro obrigatório'; END IF;
  INSERT INTO public.crm_user_totp (user_id, secret)
  VALUES (p_user_id, p_secret)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO r FROM public.crm_user_totp WHERE user_id = p_user_id;
  IF r.confirmed_at IS NOT NULL THEN
    RETURN jsonb_build_object('confirmed', true);
  END IF;
  RETURN jsonb_build_object('confirmed', false, 'secret', r.secret);
END;
$$;

-- Reserva uma tentativa ANTES da conferência: a 5ª seguida bloqueia por 15 min.
CREATE OR REPLACE FUNCTION public.crm_user_totp_begin(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.crm_user_totp%ROWTYPE;
BEGIN
  UPDATE public.crm_user_totp t SET
    failed_attempts = CASE WHEN t.locked_until IS NOT NULL THEN 1 ELSE t.failed_attempts + 1 END,
    locked_until = CASE
      WHEN t.locked_until IS NULL AND t.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
      ELSE NULL
    END,
    updated_at = now()
  WHERE t.user_id = p_user_id AND (t.locked_until IS NULL OR t.locked_until <= now())
  RETURNING * INTO r;

  IF FOUND THEN
    RETURN jsonb_build_object('state', 'ok', 'secret', r.secret);
  END IF;
  IF EXISTS (SELECT 1 FROM public.crm_user_totp WHERE user_id = p_user_id) THEN
    RETURN jsonb_build_object('state', 'locked');
  END IF;
  RETURN jsonb_build_object('state', 'missing');
END;
$$;

-- Aceita o código uma única vez, confirma a configuração e zera as tentativas.
CREATE OR REPLACE FUNCTION public.crm_user_totp_accept(p_user_id uuid, p_counter bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.crm_user_totp t SET
    last_counter = p_counter,
    confirmed_at = COALESCE(t.confirmed_at, now()),
    failed_attempts = 0,
    locked_until = NULL,
    updated_at = now()
  WHERE t.user_id = p_user_id AND t.last_counter < p_counter;
  RETURN FOUND;
END;
$$;

-- Abre uma liberação (só depois de um código aceito). Guarda apenas o hash.
CREATE OR REPLACE FUNCTION public.crm_user_totp_open_session(p_user_id uuid, p_token_hash text, p_ttl_seconds integer DEFAULT 43200)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expires timestamptz := now() + make_interval(secs => LEAST(GREATEST(COALESCE(p_ttl_seconds, 43200), 60), 86400));
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.crm_user_totp WHERE user_id = p_user_id AND confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'autenticador não configurado';
  END IF;
  DELETE FROM public.crm_user_totp_sessions WHERE expires_at <= now();
  INSERT INTO public.crm_user_totp_sessions (token_hash, user_id, expires_at)
  VALUES (p_token_hash, p_user_id, v_expires);
  RETURN v_expires;
END;
$$;

-- A liberação vale? (token em texto; aqui vira hash para comparar)
CREATE OR REPLACE FUNCTION public.crm_user_totp_session_ok(p_user_id uuid, p_token text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NOT NULL
    AND COALESCE(p_token ~ '^[0-9a-f]{64}$', false)
    AND EXISTS (
      SELECT 1
      FROM public.crm_user_totp_sessions s
      JOIN public.crm_user_totp t ON t.user_id = s.user_id AND t.confirmed_at IS NOT NULL
      WHERE s.user_id = p_user_id
        AND s.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
        AND s.expires_at > now()
    );
$$;

-- Admin Central: apaga o autenticador e todas as liberações do cadastro.
CREATE OR REPLACE FUNCTION public.crm_user_totp_reset(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_found boolean;
BEGIN
  DELETE FROM public.crm_user_totp_sessions WHERE user_id = p_user_id;
  DELETE FROM public.crm_user_totp WHERE user_id = p_user_id;
  v_found := FOUND;
  RETURN v_found;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_user_totp_enroll(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_user_totp_begin(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_user_totp_accept(uuid, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_user_totp_open_session(uuid, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_user_totp_session_ok(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_user_totp_reset(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_user_totp_enroll(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_user_totp_begin(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_user_totp_accept(uuid, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_user_totp_open_session(uuid, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_user_totp_session_ok(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_user_totp_reset(uuid) TO service_role;

-- -----------------------------------------------------------------------------
-- Gatilho das gravações feitas direto pelo navegador.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_require_two_factor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := COALESCE(current_setting('role', true), 'none');
  v_headers text := current_setting('request.headers', true);
  v_claims text := current_setting('request.jwt.claims', true);
  v_token text;
  v_user uuid;
  v_new jsonb := to_jsonb(NEW);
  v_stopping boolean := false;
  v_state_keys text[] := ARRAY['status', 'paused_at', 'stopped_at', 'processed_at', 'updated_at', 'reply_flow_cancelled_at'];
BEGIN
  -- Servidor (service_role, cron, manutenção) não usa autenticador.
  IF v_role NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  -- Parar, pausar ou cancelar nunca exige código — desde que o pedido mude
  -- SOMENTE o estado: assim ninguém troca o conteúdo "aproveitando" uma pausa.
  IF TG_OP = 'UPDATE' THEN
    IF TG_TABLE_NAME IN ('crm_scheduled_messages', 'crm_broadcasts', 'crm_broadcast_items') THEN
      v_stopping := (v_new - v_state_keys) = (to_jsonb(OLD) - v_state_keys)
        AND (
          COALESCE(v_new->>'status', '') IN ('paused', 'canceled', 'cancelled', 'skipped')
          OR (v_new->>'status') IS NOT DISTINCT FROM (to_jsonb(OLD)->>'status')
        );
    ELSIF TG_TABLE_NAME = 'crm_webhooks' THEN
      v_stopping := COALESCE(v_new->>'is_active', '') = 'false'
        AND (v_new - ARRAY['is_active', 'updated_at']) = (to_jsonb(OLD) - ARRAY['is_active', 'updated_at']);
    END IF;
    IF v_stopping THEN RETURN NEW; END IF;
  END IF;

  BEGIN
    v_token := NULLIF(v_headers, '')::jsonb->>'x-crm-2fa';
    v_user := (NULLIF(v_claims, '')::jsonb->>'sub')::uuid;
  EXCEPTION WHEN others THEN
    v_token := NULL;
    v_user := NULL;
  END;

  IF NOT public.crm_user_totp_session_ok(v_user, v_token) THEN
    RAISE EXCEPTION 'TWO_FACTOR_REQUIRED'
      USING ERRCODE = '42501',
            HINT = 'Ative esta área com o código do Google Authenticator do seu cadastro.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_require_two_factor() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['crm_scheduled_messages', 'crm_broadcasts', 'crm_broadcast_items', 'crm_webhooks', 'crm_templates'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS crm_require_two_factor ON public.%I', t);
      EXECUTE format(
        'CREATE TRIGGER crm_require_two_factor BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.crm_require_two_factor()',
        t
      );
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
