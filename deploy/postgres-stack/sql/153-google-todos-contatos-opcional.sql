-- Opt-in por conta Google, preservando todos os contatos do CRM.
ALTER TABLE public.crm_google_accounts
  ADD COLUMN IF NOT EXISTS save_all_contacts boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.claim_crm_contacts_for_google_sync_v2(p_user_id uuid, p_limit integer, p_claim_token uuid, p_account_ids uuid[])
RETURNS SETOF public.crm_contacts
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH candidates AS (
    SELECT c.id FROM public.crm_contacts c
    WHERE c.user_id = p_user_id
      AND NULLIF(btrim(c.wa_id), '') IS NOT NULL
      AND (c.google_sync_account_id IS NULL OR c.metadata->>'google_dirty' = 'true')
      AND EXISTS (
          SELECT 1 FROM public.crm_google_accounts a
          WHERE a.user_id = p_user_id AND a.id = ANY(p_account_ids)
            AND (a.save_all_contacts = true OR (
              c.metadata->>'user_renamed' = 'true'
              AND NULLIF(btrim(c.name), '') IS NOT NULL
              AND btrim(c.name) <> btrim(c.wa_id)))
            AND (c.google_sync_account_id IS NULL OR c.google_sync_account_id = a.id)
            AND (a.share_all_numbers = true OR a.whatsapp_number_id IS NULL
              OR a.whatsapp_number_id = c.whatsapp_number_id)
      )
      AND (c.google_sync_claimed_at IS NULL OR c.google_sync_claimed_at < now() - interval '10 minutes')
    ORDER BY c.created_at ASC, c.id ASC
    FOR UPDATE SKIP LOCKED
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 500)
  )
  UPDATE public.crm_contacts c
  SET google_sync_claim_token = p_claim_token, google_sync_claimed_at = now()
  FROM candidates WHERE c.id = candidates.id RETURNING c.*;
$function$;

REVOKE ALL ON FUNCTION public.claim_crm_contacts_for_google_sync_v2(uuid, integer, uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_crm_contacts_for_google_sync_v2(uuid, integer, uuid, uuid[]) TO service_role;