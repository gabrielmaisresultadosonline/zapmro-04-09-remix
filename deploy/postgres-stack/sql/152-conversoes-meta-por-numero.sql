BEGIN;

-- Cada usuário configura uma integração independente para cada número.
ALTER TABLE public.crm_meta_conversion_settings
  ADD COLUMN IF NOT EXISTS id uuid,
  ADD COLUMN IF NOT EXISTS whatsapp_number_id uuid REFERENCES public.crm_whatsapp_numbers(id) ON DELETE CASCADE;
UPDATE public.crm_meta_conversion_settings SET id = gen_random_uuid() WHERE id IS NULL;
ALTER TABLE public.crm_meta_conversion_settings
  ALTER COLUMN id SET DEFAULT gen_random_uuid(),
  ALTER COLUMN id SET NOT NULL;
ALTER TABLE public.crm_meta_conversion_settings DROP CONSTRAINT IF EXISTS crm_meta_conversion_settings_pkey;
ALTER TABLE public.crm_meta_conversion_settings ADD PRIMARY KEY (id);
CREATE UNIQUE INDEX IF NOT EXISTS crm_meta_conversion_settings_user_number_uidx
  ON public.crm_meta_conversion_settings(user_id, whatsapp_number_id)
  WHERE whatsapp_number_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS crm_meta_conversion_settings_user_legacy_uidx
  ON public.crm_meta_conversion_settings(user_id)
  WHERE whatsapp_number_id IS NULL;

-- A venda conserva o número em que aconteceu, mesmo se o contato for transferido.
ALTER TABLE public.crm_sales
  ADD COLUMN IF NOT EXISTS whatsapp_number_id uuid REFERENCES public.crm_whatsapp_numbers(id) ON DELETE SET NULL;
UPDATE public.crm_sales s
SET whatsapp_number_id = c.whatsapp_number_id
FROM public.crm_contacts c
WHERE c.id = s.contact_id AND s.whatsapp_number_id IS NULL;
CREATE INDEX IF NOT EXISTS crm_sales_number_created_idx
  ON public.crm_sales(whatsapp_number_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.crm_confirm_contact_sale(
  p_user_id uuid, p_contact_id uuid, p_sale_id uuid, p_amount numeric,
  p_purchased_at timestamptz, p_notes text
) RETURNS public.crm_sales
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_sale public.crm_sales;
  v_attribution_id uuid;
  v_whatsapp_number_id uuid;
  v_previous text;
BEGIN
  SELECT whatsapp_number_id INTO v_whatsapp_number_id
  FROM public.crm_contacts WHERE id = p_contact_id AND user_id = p_user_id;
  IF p_user_id IS NULL OR NOT FOUND THEN
    RAISE EXCEPTION 'Contato não encontrado neste cadastro';
  END IF;
  IF p_sale_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount > 9999999999.99 THEN
    RAISE EXCEPTION 'Informe um valor de venda válido';
  END IF;
  IF p_purchased_at IS NULL OR p_purchased_at > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'Informe uma data de compra válida';
  END IF;

  INSERT INTO public.crm_sales (
    id, event_id, user_id, contact_id, whatsapp_number_id,
    amount, purchased_at, notes, confirmed_by
  )
  VALUES (
    p_sale_id, p_sale_id::text, p_user_id, p_contact_id, v_whatsapp_number_id,
    round(p_amount, 2), p_purchased_at, NULLIF(BTRIM(p_notes), ''), p_user_id
  )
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
COMMIT;
