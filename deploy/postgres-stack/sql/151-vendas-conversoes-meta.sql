-- Registro comercial e Conversions API for Business Messaging, sem alterar o Kanban ou os fluxos.
CREATE TABLE IF NOT EXISTS public.crm_meta_conversion_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  dataset_id text,
  access_token text,
  waba_id text,
  graph_api_version text NOT NULL DEFAULT 'v25.0',
  enabled boolean NOT NULL DEFAULT false,
  last_test_status text,
  last_test_error text,
  last_tested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.crm_meta_conversion_settings TO service_role;
ALTER TABLE public.crm_meta_conversion_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.crm_contact_ad_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  whatsapp_number_id uuid REFERENCES public.crm_whatsapp_numbers(id) ON DELETE SET NULL,
  message_id uuid REFERENCES public.crm_messages(id) ON DELETE SET NULL,
  ctwa_clid text,
  source_id text,
  source_type text,
  source_url text,
  headline text,
  body text,
  referral jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.crm_contact_ad_attributions TO service_role;
ALTER TABLE public.crm_contact_ad_attributions ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX IF NOT EXISTS crm_ad_attribution_message_uidx ON public.crm_contact_ad_attributions(message_id) WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_ad_attribution_contact_idx ON public.crm_contact_ad_attributions(contact_id, occurred_at, created_at);
CREATE INDEX IF NOT EXISTS crm_ad_attribution_report_idx ON public.crm_contact_ad_attributions(user_id, source_id, occurred_at);

CREATE TABLE IF NOT EXISTS public.crm_sales (
  id uuid PRIMARY KEY,
  event_id text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  attribution_id uuid REFERENCES public.crm_contact_ad_attributions(id) ON DELETE SET NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
  purchased_at timestamptz NOT NULL,
  notes text,
  meta_status text NOT NULL DEFAULT 'pending' CHECK (meta_status IN ('pending','processing','sent','failed','not_eligible')),
  meta_attempts integer NOT NULL DEFAULT 0,
  meta_response jsonb,
  meta_error text,
  meta_sent_at timestamptz,
  processing_started_at timestamptz,
  confirmed_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.crm_sales TO service_role;
ALTER TABLE public.crm_sales ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS crm_sales_contact_idx ON public.crm_sales(contact_id, purchased_at DESC);
CREATE INDEX IF NOT EXISTS crm_sales_report_idx ON public.crm_sales(user_id, purchased_at, attribution_id);
CREATE INDEX IF NOT EXISTS crm_sales_meta_pending_idx ON public.crm_sales(meta_status, processing_started_at) WHERE meta_status IN ('pending','failed','processing');

CREATE TABLE IF NOT EXISTS public.crm_contact_commercial_status (
  contact_id uuid PRIMARY KEY REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'new_lead' CHECK (status IN ('new_lead','negotiating','awaiting_payment','purchase_approved','purchase_not_completed')),
  latest_sale_id uuid REFERENCES public.crm_sales(id) ON DELETE SET NULL,
  updated_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.crm_contact_commercial_status TO service_role;
ALTER TABLE public.crm_contact_commercial_status ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS crm_commercial_status_report_idx ON public.crm_contact_commercial_status(user_id, status, updated_at);

CREATE TABLE IF NOT EXISTS public.crm_commercial_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  sale_id uuid REFERENCES public.crm_sales(id) ON DELETE SET NULL,
  previous_status text,
  new_status text NOT NULL,
  changed_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.crm_commercial_status_history TO service_role;
ALTER TABLE public.crm_commercial_status_history ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS crm_commercial_history_contact_idx ON public.crm_commercial_status_history(contact_id, created_at DESC);

-- Recupera as origens que já estavam preservadas nas mensagens antigas.
INSERT INTO public.crm_contact_ad_attributions (
  user_id, contact_id, whatsapp_number_id, message_id, ctwa_clid,
  source_id, source_type, source_url, headline, body, referral, occurred_at
)
SELECT
  m.user_id, m.contact_id, m.whatsapp_number_id, m.id,
  NULLIF(BTRIM(ref.referral->>'ctwa_clid'), ''),
  NULLIF(BTRIM(ref.referral->>'source_id'), ''),
  NULLIF(BTRIM(ref.referral->>'source_type'), ''),
  NULLIF(BTRIM(ref.referral->>'source_url'), ''),
  NULLIF(BTRIM(ref.referral->>'headline'), ''),
  NULLIF(BTRIM(ref.referral->>'body'), ''),
  ref.referral, m.created_at
FROM public.crm_messages m
CROSS JOIN LATERAL (
  SELECT COALESCE(m.metadata->'ad_referral', m.metadata->'referral', m.metadata->'raw'->'referral') AS referral
) ref
WHERE m.direction = 'inbound'
  AND jsonb_typeof(ref.referral) = 'object'
  AND (ref.referral ? 'ctwa_clid' OR ref.referral ? 'source_id')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.crm_set_contact_commercial_status(
  p_user_id uuid, p_contact_id uuid, p_status text
) RETURNS public.crm_contact_commercial_status
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_previous text;
  v_row public.crm_contact_commercial_status;
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.crm_contacts WHERE id = p_contact_id AND user_id = p_user_id) THEN
    RAISE EXCEPTION 'Contato não encontrado neste cadastro';
  END IF;
  IF p_status NOT IN ('new_lead','negotiating','awaiting_payment','purchase_not_completed') THEN
    RAISE EXCEPTION 'Compra aprovada exige valor e confirmação da venda';
  END IF;
  SELECT status INTO v_previous FROM public.crm_contact_commercial_status WHERE contact_id = p_contact_id;
  INSERT INTO public.crm_contact_commercial_status (contact_id, user_id, status, updated_by, updated_at)
  VALUES (p_contact_id, p_user_id, p_status, p_user_id, now())
  ON CONFLICT (contact_id) DO UPDATE SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_at = now()
  RETURNING * INTO v_row;
  IF v_previous IS DISTINCT FROM p_status THEN
    INSERT INTO public.crm_commercial_status_history (user_id, contact_id, previous_status, new_status, changed_by)
    VALUES (p_user_id, p_contact_id, v_previous, p_status, p_user_id);
  END IF;
  RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION public.crm_set_contact_commercial_status(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_set_contact_commercial_status(uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.crm_confirm_contact_sale(
  p_user_id uuid, p_contact_id uuid, p_sale_id uuid, p_amount numeric,
  p_purchased_at timestamptz, p_notes text
) RETURNS public.crm_sales
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_sale public.crm_sales;
  v_attribution_id uuid;
  v_previous text;
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.crm_contacts WHERE id = p_contact_id AND user_id = p_user_id) THEN
    RAISE EXCEPTION 'Contato não encontrado neste cadastro';
  END IF;
  IF p_sale_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount > 9999999999.99 THEN
    RAISE EXCEPTION 'Informe um valor de venda válido';
  END IF;
  IF p_purchased_at IS NULL OR p_purchased_at > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'Informe uma data de compra válida';
  END IF;

  INSERT INTO public.crm_sales (id, event_id, user_id, contact_id, amount, purchased_at, notes, confirmed_by)
  VALUES (p_sale_id, p_sale_id::text, p_user_id, p_contact_id, round(p_amount, 2), p_purchased_at, NULLIF(BTRIM(p_notes), ''), p_user_id)
  ON CONFLICT (id) DO NOTHING RETURNING * INTO v_sale;
  IF v_sale.id IS NULL THEN
    SELECT * INTO v_sale FROM public.crm_sales WHERE id = p_sale_id;
    IF v_sale.id IS NULL OR v_sale.user_id <> p_user_id OR v_sale.contact_id <> p_contact_id
      OR v_sale.amount <> round(p_amount, 2) OR v_sale.purchased_at <> p_purchased_at THEN
      RAISE EXCEPTION 'Esta confirmação já foi utilizada para outra venda';
    END IF;
    RETURN v_sale;
  END IF;

  SELECT id INTO v_attribution_id
  FROM public.crm_contact_ad_attributions
  WHERE contact_id = p_contact_id AND user_id = p_user_id AND NULLIF(BTRIM(ctwa_clid), '') IS NOT NULL
  ORDER BY occurred_at ASC, created_at ASC LIMIT 1;
  UPDATE public.crm_sales SET attribution_id = v_attribution_id WHERE id = v_sale.id;
  v_sale.attribution_id := v_attribution_id;

  SELECT status INTO v_previous FROM public.crm_contact_commercial_status WHERE contact_id = p_contact_id;
  INSERT INTO public.crm_contact_commercial_status (contact_id, user_id, status, latest_sale_id, updated_by, updated_at)
  VALUES (p_contact_id, p_user_id, 'purchase_approved', v_sale.id, p_user_id, now())
  ON CONFLICT (contact_id) DO UPDATE SET status = 'purchase_approved', latest_sale_id = EXCLUDED.latest_sale_id, updated_by = EXCLUDED.updated_by, updated_at = now();
  INSERT INTO public.crm_commercial_status_history (user_id, contact_id, sale_id, previous_status, new_status, changed_by)
  VALUES (p_user_id, p_contact_id, v_sale.id, v_previous, 'purchase_approved', p_user_id);
  RETURN v_sale;
END $$;
REVOKE ALL ON FUNCTION public.crm_confirm_contact_sale(uuid,uuid,uuid,numeric,timestamptz,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_confirm_contact_sale(uuid,uuid,uuid,numeric,timestamptz,text) TO service_role;

NOTIFY pgrst, 'reload schema';
