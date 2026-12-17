-- Base mínima para testar 158-fechar-portas-banco.sql em um banco descartável.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
DROP SCHEMA IF EXISTS auth CASCADE;
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT ((nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'sub')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.crm_profiles (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE,
  full_name text,
  whatsapp_number text,
  role text DEFAULT 'user',
  trial_ends_at timestamptz DEFAULT (now() + interval '2 days'),
  access_until timestamptz,
  is_paid boolean DEFAULT false NOT NULL,
  plan text,
  access_locked boolean NOT NULL DEFAULT false,
  access_lock_reason text,
  access_locked_at timestamptz,
  max_whatsapp_numbers integer NOT NULL DEFAULT 1
);

-- Definições originais (030-funcoes.sql), sem nenhuma restrição.
CREATE FUNCTION public.crm_is_super_admin(_user_id uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS
 $$ SELECT EXISTS (SELECT 1 FROM public.crm_profiles WHERE user_id = _user_id AND role = 'super_admin') $$;
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS
 $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE FUNCTION public.grant_crm_access(p_email text, p_plan text, p_days integer) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS
 $$ BEGIN UPDATE public.crm_profiles SET is_paid = true, plan = p_plan, access_until = now() + make_interval(days => p_days) WHERE full_name = p_email; RETURN FOUND; END $$;
CREATE FUNCTION public.increment_broadcast_sent(b_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;
CREATE FUNCTION public.increment_broadcast_failed(b_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;
CREATE FUNCTION public.increment_crm_metric(metric_column text) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;

ALTER TABLE public.crm_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Super admins can manage all profiles" ON public.crm_profiles FOR ALL TO public
  USING (crm_is_super_admin(auth.uid())) WITH CHECK (crm_is_super_admin(auth.uid()));
CREATE POLICY "Users can update their own profile" ON public.crm_profiles FOR UPDATE TO public USING (auth.uid() = user_id);
CREATE POLICY "Users can view their own profile" ON public.crm_profiles FOR SELECT TO public
  USING (auth.uid() = user_id OR crm_is_super_admin(auth.uid()));
CREATE POLICY "fixture insert" ON public.crm_profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_profiles TO anon, authenticated, service_role;

CREATE TABLE public.short_links (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY, code text UNIQUE NOT NULL,
  target_url text NOT NULL, user_id uuid, clicks integer DEFAULT 0
);
ALTER TABLE public.short_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "short_links leitura publica" ON public.short_links FOR SELECT USING (true);
CREATE POLICY "short_links criacao" ON public.short_links FOR INSERT WITH CHECK (true);
GRANT SELECT, INSERT ON public.short_links TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.short_links TO authenticated;

CREATE TABLE public.prompts_mro_orders (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, status text);
ALTER TABLE public.prompts_mro_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can create prompts order" ON public.prompts_mro_orders FOR INSERT TO public WITH CHECK (true);
GRANT SELECT, INSERT ON public.prompts_mro_orders TO anon, authenticated;

CREATE TABLE public.license_settings (id int PRIMARY KEY, admin_password text DEFAULT 'senha-conhecida' NOT NULL);
INSERT INTO public.license_settings VALUES (1, 'senha-conhecida');
CREATE TABLE public.whatsapp_page_settings (id int PRIMARY KEY, admin_password text DEFAULT 'senha-conhecida' NOT NULL, session_secret text);
INSERT INTO public.whatsapp_page_settings VALUES (1, 'senha-conhecida', 'segredo-conhecido');
