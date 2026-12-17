-- Troca de senha obrigatória passa a acontecer SOMENTE pelo link enviado ao
-- e-mail do cadastro. A senha antiga é invalidada: quem a conhece não entra
-- nem consegue escolher a senha nova. Contas, conexões e conversas ficam intactas.

ALTER TABLE public.crm_password_reset_requirements
  ADD COLUMN IF NOT EXISTS password_invalidated_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_token_hash text,
  ADD COLUMN IF NOT EXISTS email_token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS email_last_error text;

CREATE UNIQUE INDEX IF NOT EXISTS crm_password_reset_token_hash_idx
  ON public.crm_password_reset_requirements (email_token_hash)
  WHERE email_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS crm_password_reset_email_pending_idx
  ON public.crm_password_reset_requirements (email_attempts, requested_at)
  WHERE email_sent_at IS NULL;

-- Um novo clique reinicia tudo: senha invalidada de novo, link novo, e-mail novo.
CREATE OR REPLACE FUNCTION public.crm_admin_force_password_change_all()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  affected_count integer;
BEGIN
  INSERT INTO public.crm_password_reset_requirements (user_id, requested_at, requested_by)
  SELECT id, now(), 'admincentral' FROM auth.users
  ON CONFLICT (user_id) DO UPDATE SET
    requested_at = EXCLUDED.requested_at,
    requested_by = EXCLUDED.requested_by,
    password_invalidated_at = NULL,
    email_token_hash = NULL,
    email_token_expires_at = NULL,
    email_sent_at = NULL,
    email_claimed_at = NULL,
    email_attempts = 0,
    email_last_error = NULL;
  GET DIAGNOSTICS affected_count = ROW_COUNT;
  RETURN affected_count;
END;
$$;

-- Reserva atômica de um lote de e-mails ainda não enviados. Duas chamadas
-- simultâneas nunca pegam o mesmo cadastro; reserva travada volta após 10 min.
CREATE OR REPLACE FUNCTION public.crm_password_reset_claim_email_batch(p_limit integer DEFAULT 8)
RETURNS TABLE (user_id uuid, email text, full_name text, needs_invalidation boolean, email_attempts integer)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH due AS (
    SELECT r.user_id AS uid
    FROM public.crm_password_reset_requirements r
    JOIN auth.users u ON u.id = r.user_id
    WHERE r.email_sent_at IS NULL
      AND r.email_attempts < 3
      AND u.email IS NOT NULL AND btrim(u.email) <> ''
      AND (r.email_claimed_at IS NULL OR r.email_claimed_at < now() - interval '10 minutes')
    ORDER BY r.email_attempts, r.requested_at, r.user_id
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 8), 25))
    FOR UPDATE OF r SKIP LOCKED
  ), claimed AS (
    UPDATE public.crm_password_reset_requirements r
    SET email_claimed_at = now()
    FROM due
    WHERE r.user_id = due.uid
    RETURNING r.user_id AS uid, r.password_invalidated_at AS invalidated_at, r.email_attempts AS attempts
  )
  SELECT c.uid, u.email::text,
         COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')::text,
         (c.invalidated_at IS NULL), c.attempts
  FROM claimed c
  JOIN auth.users u ON u.id = c.uid;
$$;

-- Reenvio pedido pelo próprio cliente (tela de login ou aviso): só para quem tem
-- troca pendente e no máximo um e-mail a cada 2 minutos por cadastro.
CREATE OR REPLACE FUNCTION public.crm_password_reset_claim_resend(p_user_id uuid DEFAULT NULL, p_email text DEFAULT NULL)
RETURNS TABLE (user_id uuid, email text, full_name text, needs_invalidation boolean, email_attempts integer)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH target AS (
    SELECT r.user_id AS uid
    FROM public.crm_password_reset_requirements r
    JOIN auth.users u ON u.id = r.user_id
    WHERE u.email IS NOT NULL AND btrim(u.email) <> ''
      AND (
        (p_user_id IS NOT NULL AND r.user_id = p_user_id)
        OR (p_user_id IS NULL AND p_email IS NOT NULL AND lower(u.email) = lower(btrim(p_email)))
      )
      AND (r.email_claimed_at IS NULL OR r.email_claimed_at < now() - interval '2 minutes')
    LIMIT 1
    FOR UPDATE OF r SKIP LOCKED
  ), claimed AS (
    UPDATE public.crm_password_reset_requirements r
    SET email_claimed_at = now()
    FROM target
    WHERE r.user_id = target.uid
    RETURNING r.user_id AS uid, r.password_invalidated_at AS invalidated_at, r.email_attempts AS attempts
  )
  SELECT c.uid, u.email::text,
         COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')::text,
         (c.invalidated_at IS NULL), c.attempts
  FROM claimed c
  JOIN auth.users u ON u.id = c.uid;
$$;

REVOKE ALL ON FUNCTION public.crm_admin_force_password_change_all() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_password_reset_claim_email_batch(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_password_reset_claim_resend(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_admin_force_password_change_all() TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_password_reset_claim_email_batch(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_password_reset_claim_resend(uuid, text) TO service_role;
