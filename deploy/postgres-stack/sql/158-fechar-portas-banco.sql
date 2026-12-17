-- 158 - Fecha as portas do banco apontadas na revisão de segurança.
-- Tudo aqui é idempotente e só restringe acesso: nenhum dado de cliente é apagado.
--
--  1) Rotinas internas (liberar plano, contadores) deixam de ser chamáveis pela internet.
--  2) Consultar se OUTRA pessoa é administradora deixa de ser possível.
--  3) O próprio usuário não consegue mais se dar plano pago, cargo de administrador
--     ou destravar o próprio acesso editando o cadastro.
--  4) Regras antigas que confiavam em um e-mail fixo ou aceitavam gravação anônima saem.
--  5) Senhas e segredos que vieram escritos no código dos módulos antigos são trocados
--     por valores aleatórios (esses módulos ficam trancados no servidor).

-- ------------------------------------------------------------------ 1) rotinas
DO $$
DECLARE
  sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'public.grant_crm_access(text, text, integer)',
    'public.increment_broadcast_sent(uuid)',
    'public.increment_broadcast_failed(uuid)',
    'public.increment_crm_metric(text)',
    'public.increment_corretor_corrections(uuid)'
  ] LOOP
    IF to_regprocedure(sig) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', sig);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', sig);
    END IF;
  END LOOP;
END $$;

-- ------------------------------------------------- 2) consultas de administrador
-- As regras de acesso das tabelas chamam estas funções com o próprio usuário, então
-- elas continuam executáveis; o que muda é que perguntar sobre OUTRO usuário pela
-- API devolve sempre "não". O servidor (service_role) e scripts locais seguem livres.
CREATE OR REPLACE FUNCTION public.crm_is_super_admin(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.crm_profiles
    WHERE user_id = _user_id
      AND role = 'super_admin'
  )
  AND (
    COALESCE(_user_id = auth.uid(), false)
    OR COALESCE(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated')
  )
$function$;

DO $$
BEGIN
  IF to_regtype('public.app_role') IS NOT NULL AND to_regclass('public.user_roles') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
       RETURNS boolean
       LANGUAGE sql
       STABLE SECURITY DEFINER
       SET search_path TO 'public'
      AS $body$
        SELECT EXISTS (
          SELECT 1
          FROM public.user_roles
          WHERE user_id = _user_id
            AND role = _role
        )
        AND (
          COALESCE(_user_id = auth.uid(), false)
          OR COALESCE(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated')
        )
      $body$
    $fn$;
  END IF;
END $$;

-- ------------------------------------------- 3) cadastro: campos que valem dinheiro
CREATE OR REPLACE FUNCTION public.crm_profiles_protect_access_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Servidor, Admin Central e rotinas internas não passam por aqui como
  -- anon/authenticated; administradores do CRM continuam podendo gerenciar.
  IF current_user NOT IN ('anon', 'authenticated') OR public.crm_is_super_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.user_id := OLD.user_id;
    NEW.role := OLD.role;
    NEW.is_paid := OLD.is_paid;
    NEW.plan := OLD.plan;
    NEW.access_until := OLD.access_until;
    NEW.trial_ends_at := OLD.trial_ends_at;
    NEW.access_locked := OLD.access_locked;
    NEW.access_lock_reason := OLD.access_lock_reason;
    NEW.access_locked_at := OLD.access_locked_at;
    NEW.max_whatsapp_numbers := OLD.max_whatsapp_numbers;
  ELSE
    NEW.role := 'user';
    NEW.is_paid := false;
    NEW.plan := NULL;
    NEW.access_until := NULL;
    NEW.access_locked := false;
    NEW.access_lock_reason := NULL;
    NEW.access_locked_at := NULL;
    NEW.max_whatsapp_numbers := 1;
    IF NEW.trial_ends_at IS NOT NULL AND NEW.trial_ends_at > now() + interval '2 days' THEN
      NEW.trial_ends_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS crm_profiles_protect_access_fields ON public.crm_profiles;
CREATE TRIGGER crm_profiles_protect_access_fields
  BEFORE INSERT OR UPDATE ON public.crm_profiles
  FOR EACH ROW EXECUTE FUNCTION public.crm_profiles_protect_access_fields();

-- --------------------------------------------------------- 4) regras antigas
DO $$
BEGIN
  -- Qualquer pessoa podia se cadastrar com o e-mail fixo e virar "admin" desta tabela.
  IF to_regclass('public.mro_settings') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Admins can update settings" ON public.mro_settings;
  END IF;

  -- Pedido "pago" criado direto pelo navegador liberava acesso sem pagamento.
  IF to_regclass('public.prompts_mro_orders') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Anyone can create prompts order" ON public.prompts_mro_orders;
    REVOKE INSERT, UPDATE, DELETE ON public.prompts_mro_orders FROM anon, authenticated;
  END IF;

  -- Links curtos: só quem está logado no CRM cria, sempre em seu próprio nome e
  -- apontando para um endereço http(s). Abrir o link continua público.
  IF to_regclass('public.short_links') IS NOT NULL THEN
    DROP POLICY IF EXISTS "short_links criacao" ON public.short_links;
    CREATE POLICY "short_links criacao"
      ON public.short_links FOR INSERT
      TO authenticated
      WITH CHECK (user_id = auth.uid() AND target_url ~* '^https?://[^[:space:]]+$');
    REVOKE INSERT ON public.short_links FROM anon;
  END IF;
END $$;

-- ------------------------------------------- 5) senhas que vieram no código
DO $$
DECLARE
  item record;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('license_settings', 'admin_password'),
      ('renda_extra_v2_settings', 'admin_password'),
      ('rendaext_settings', 'admin_password'),
      ('rendaext_settings', 'session_secret'),
      ('whatsapp_page_settings', 'admin_password'),
      ('whatsapp_page_settings', 'session_secret'),
      ('metodo_seguidor_admins', 'password')
    ) AS t(tbl, col)
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = item.tbl AND column_name = item.col
    ) THEN
      EXECUTE format(
        'UPDATE public.%I SET %I = replace(gen_random_uuid()::text || gen_random_uuid()::text, ''-'', '''')',
        item.tbl, item.col
      );
      IF item.col <> 'password' THEN
        EXECUTE format(
          'ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, ''-'', '''')',
          item.tbl, item.col
        );
      END IF;
    END IF;
  END LOOP;
END $$;
