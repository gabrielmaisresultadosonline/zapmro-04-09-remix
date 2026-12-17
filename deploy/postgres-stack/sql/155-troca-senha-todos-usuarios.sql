-- ============================================================
-- 155 - Troca de senha obrigatória para todos os usuários
-- ------------------------------------------------------------
-- O AdminCentral marca todas as contas existentes. O navegador só
-- consulta a situação pela função autenticada; não pode apagar a
-- exigência diretamente. Cadastros criados depois não são marcados.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.crm_password_reset_requirements (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_at timestamp with time zone NOT NULL DEFAULT now(),
  requested_by text NOT NULL DEFAULT 'admincentral'
);

GRANT ALL ON public.crm_password_reset_requirements TO service_role;
ALTER TABLE public.crm_password_reset_requirements ENABLE ROW LEVEL SECURITY;
-- Sem política para anon/authenticated: somente a service_role lê e escreve.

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
  SELECT id, now(), 'admincentral'
  FROM auth.users
  ON CONFLICT (user_id) DO UPDATE
    SET requested_at = EXCLUDED.requested_at,
        requested_by = EXCLUDED.requested_by;

  GET DIAGNOSTICS affected_count = ROW_COUNT;
  RETURN affected_count;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_admin_force_password_change_all() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.crm_admin_force_password_change_all() FROM anon;
REVOKE ALL ON FUNCTION public.crm_admin_force_password_change_all() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.crm_admin_force_password_change_all() TO service_role;
