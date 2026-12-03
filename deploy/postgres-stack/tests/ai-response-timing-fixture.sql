-- Use only in a disposable database.
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;
CREATE TABLE public.crm_settings(id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE public.crm_contacts(id uuid PRIMARY KEY);
CREATE TABLE public.crm_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),contact_id uuid NOT NULL,meta_message_id text,direction text,created_at timestamptz DEFAULT clock_timestamp());