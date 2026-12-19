-- ============================================================
-- 161 - Copiar contatos de um WhatsApp para outro do cadastro
-- ------------------------------------------------------------
-- Cria no número de destino uma cópia dos contatos salvos no
-- número de origem (conectado ou desconectado): nome, etiquetas,
-- situação e dados do contato. Nada é removido da origem.
-- Quem já existe no destino é mantido como está (sem duplicar).
-- O histórico de mensagens, o andamento de fluxos e a janela de
-- atendimento NÃO são copiados: pertencem à conversa com o número
-- de origem, e a janela de 24h só abre quando o cliente escrever
-- para o novo número.
-- Aditiva e idempotente.
-- ============================================================

CREATE OR REPLACE FUNCTION public.crm_copy_contacts_to_number(
  p_user_id uuid,
  p_source_number_id uuid,
  p_target_number_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_total integer := 0;
  v_copied integer := 0;
BEGIN
  IF v_caller_id IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Sem permissão para copiar estes contatos';
  END IF;
  IF p_source_number_id IS NULL OR p_target_number_id IS NULL
     OR p_source_number_id = p_target_number_id THEN
    RAISE EXCEPTION 'Escolha um WhatsApp de destino diferente da origem';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.crm_whatsapp_numbers
     WHERE id = p_source_number_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'O WhatsApp de origem não pertence a este cadastro';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.crm_whatsapp_numbers
     WHERE id = p_target_number_id
       AND user_id = p_user_id
       AND meta_access_token IS NOT NULL
       AND meta_phone_number_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'O WhatsApp de destino não está conectado';
  END IF;

  SELECT count(DISTINCT public.crm_canon_wa_id(wa_id)) INTO v_total
    FROM public.crm_contacts
   WHERE user_id = p_user_id AND whatsapp_number_id = p_source_number_id;

  WITH origem AS (
    -- Uma linha por telefone (a mais recente), caso existam variações antigas.
    SELECT DISTINCT ON (public.crm_canon_wa_id(c.wa_id)) c.*
      FROM public.crm_contacts c
     WHERE c.user_id = p_user_id
       AND c.whatsapp_number_id = p_source_number_id
     ORDER BY public.crm_canon_wa_id(c.wa_id), c.updated_at DESC NULLS LAST, c.id
  ), inseridos AS (
    INSERT INTO public.crm_contacts (
      user_id, whatsapp_number_id, wa_id, name, custom_labels, status,
      is_qualified, sale_closed, source_type, metadata, last_interaction,
      created_at, updated_at
    )
    SELECT p_user_id, p_target_number_id, o.wa_id, o.name, o.custom_labels, o.status,
           o.is_qualified, o.sale_closed, o.source_type, o.metadata, o.last_interaction,
           now(), now()
      FROM origem o
     WHERE NOT EXISTS (
       SELECT 1 FROM public.crm_contacts d
        WHERE d.user_id = p_user_id
          AND d.whatsapp_number_id = p_target_number_id
          AND public.crm_canon_wa_id(d.wa_id) = public.crm_canon_wa_id(o.wa_id)
     )
    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_copied FROM inseridos;

  RETURN jsonb_build_object(
    'success', true,
    'copied', v_copied,
    'skipped', GREATEST(v_total - v_copied, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.crm_copy_contacts_to_number(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_copy_contacts_to_number(uuid, uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
