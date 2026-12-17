-- Somente para um banco descartável de testes.
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;

CREATE TABLE public.crm_profiles(user_id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.crm_whatsapp_numbers(
  id uuid PRIMARY KEY, user_id uuid, label text, meta_display_phone_number text,
  meta_verified_name text, meta_access_token text
);
CREATE TABLE public.crm_settings(
  user_id uuid PRIMARY KEY, meta_display_phone_number text, meta_verified_name text,
  meta_access_token text
);
CREATE TABLE public.crm_broadcasts(
  id uuid PRIMARY KEY, user_id uuid, whatsapp_number_id uuid, name text, status text,
  type text, total_contacts integer, next_run_at timestamptz, last_heartbeat_at timestamptz,
  created_at timestamptz DEFAULT now(), updated_at timestamptz, last_error text,
  message_text text
);
CREATE TABLE public.crm_broadcast_items(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), broadcast_id uuid, status text,
  locked_at timestamptz, updated_at timestamptz DEFAULT now(), wa_id text
);
CREATE TABLE public.crm_scheduled_messages(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, whatsapp_number_id uuid,
  message_data jsonb, status text, scheduled_for timestamptz, processed_at timestamptz,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.crm_contacts(
  id uuid PRIMARY KEY, user_id uuid, whatsapp_number_id uuid, current_flow_id uuid,
  flow_state text, flow_timeout_node_id text, flow_timeout_minutes integer,
  last_flow_interaction timestamptz, last_message_received_at timestamptz,
  next_execution_time timestamptz, updated_at timestamptz, wa_id text
);
CREATE TABLE public.crm_ai_response_queue(
  contact_id uuid PRIMARY KEY, status text, due_at timestamptz, updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.crm_flows(id uuid PRIMARY KEY, user_id uuid, name text);
