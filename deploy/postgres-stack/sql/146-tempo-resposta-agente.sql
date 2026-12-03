-- Espera persistente do agente: independente de abas abertas e dos timers dos fluxos.
ALTER TABLE public.crm_settings
  ADD COLUMN IF NOT EXISTS ai_response_delay_mode text NOT NULL DEFAULT 'default',
  ADD COLUMN IF NOT EXISTS ai_response_delay_seconds integer NOT NULL DEFAULT 15;

CREATE TABLE IF NOT EXISTS public.crm_ai_response_queue (
  contact_id uuid PRIMARY KEY REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  source_message_id text NOT NULL,
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'failed')),
  claim_token uuid,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
GRANT ALL ON public.crm_ai_response_queue TO service_role;
REVOKE ALL ON public.crm_ai_response_queue FROM anon, authenticated;
ALTER TABLE public.crm_ai_response_queue ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS crm_ai_response_queue_due_idx ON public.crm_ai_response_queue(due_at) WHERE status = 'pending';

CREATE OR REPLACE FUNCTION public.crm_enqueue_ai_response(p_contact_id uuid, p_source_message_id text, p_initial_seconds integer, p_renewal_seconds integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_existing public.crm_ai_response_queue%ROWTYPE; v_latest text; v_due timestamptz;
BEGIN
  IF p_initial_seconds NOT BETWEEN 1 AND 86400 OR p_renewal_seconds NOT BETWEEN 1 AND 86400
     OR p_initial_seconds IS NULL OR p_renewal_seconds IS NULL THEN
    RAISE EXCEPTION 'Tempo inválido';
  END IF;
  -- Serializa inclusive o primeiro agendamento de duas mensagens simultâneas.
  PERFORM 1 FROM public.crm_contacts WHERE id = p_contact_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('skipped', 'contact_missing'); END IF;
  SELECT meta_message_id INTO v_latest FROM public.crm_messages
    WHERE contact_id = p_contact_id AND direction = 'inbound'
    ORDER BY created_at DESC, id DESC LIMIT 1;
  IF v_latest IS DISTINCT FROM p_source_message_id THEN
    RETURN jsonb_build_object('skipped', 'newer_message');
  END IF;
  SELECT * INTO v_existing FROM public.crm_ai_response_queue WHERE contact_id = p_contact_id;
  IF v_existing.source_message_id = p_source_message_id THEN
    RETURN jsonb_build_object('skipped', 'already_queued', 'due_at', v_existing.due_at);
  END IF;
  v_due := clock_timestamp() + make_interval(secs => CASE
    WHEN v_existing.contact_id IS NOT NULL AND v_existing.status <> 'failed' THEN p_renewal_seconds ELSE p_initial_seconds END);
  INSERT INTO public.crm_ai_response_queue(contact_id, source_message_id, due_at)
    VALUES(p_contact_id, p_source_message_id, v_due)
    ON CONFLICT(contact_id) DO UPDATE SET source_message_id = EXCLUDED.source_message_id,
      due_at = EXCLUDED.due_at, status = 'pending', claim_token = NULL, updated_at = clock_timestamp();
  RETURN jsonb_build_object('queued', true, 'due_at', v_due);
END $$;
REVOKE ALL ON FUNCTION public.crm_enqueue_ai_response(uuid,text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_enqueue_ai_response(uuid,text,integer,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.crm_claim_ai_responses(p_limit integer DEFAULT 5)
RETURNS SETOF public.crm_ai_response_queue LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Uma execução abandonada não é reenviada automaticamente (risco de duplicidade).
  UPDATE public.crm_ai_response_queue SET status = 'failed'
    WHERE status = 'processing' AND updated_at < clock_timestamp() - interval '10 minutes';
  RETURN QUERY WITH ready AS (
    SELECT contact_id FROM public.crm_ai_response_queue
      WHERE status = 'pending' AND due_at <= clock_timestamp()
      ORDER BY due_at LIMIT greatest(1, least(coalesce(p_limit,5),20)) FOR UPDATE SKIP LOCKED
  ) UPDATE public.crm_ai_response_queue q SET status = 'processing', claim_token = gen_random_uuid(), updated_at = clock_timestamp()
    FROM ready WHERE q.contact_id = ready.contact_id RETURNING q.*;
END $$;
REVOKE ALL ON FUNCTION public.crm_claim_ai_responses(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_claim_ai_responses(integer) TO service_role;
NOTIFY pgrst, 'reload schema';