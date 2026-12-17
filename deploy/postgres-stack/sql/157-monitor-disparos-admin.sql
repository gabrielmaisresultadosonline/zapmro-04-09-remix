-- 157 - Leitura consolidada das filas de envio para o AdminCentral.
-- Somente leitura: não pausa, cancela, agenda ou reenvia nada.
-- Não retorna conteúdo de mensagens, destinatários, tokens ou credenciais.

CREATE OR REPLACE FUNCTION public.crm_admin_dispatch_activity()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'generated_at', clock_timestamp(),

    'broadcasts', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', q.id,
          'user_id', q.user_id,
          'full_name', q.full_name,
          'whatsapp_number_id', q.whatsapp_number_id,
          'display_phone_number', q.display_phone_number,
          'number_label', q.number_label,
          'verified_name', q.verified_name,
          'name', q.name,
          'status', q.status,
          'type', q.type,
          'total_count', q.total_count,
          'queued_count', q.queued_count,
          'processing_count', q.processing_count,
          'stale_processing_count', q.stale_processing_count,
          'sent_count', q.sent_count,
          'failed_count', q.failed_count,
          'skipped_count', q.skipped_count,
          'next_run_at', q.next_run_at,
          'last_heartbeat_at', q.last_heartbeat_at,
          'last_activity_at', q.last_activity_at,
          'created_at', q.created_at,
          'last_error', q.last_error
        )
        ORDER BY q.status_order, q.next_run_at ASC NULLS LAST, q.created_at DESC
      )
      FROM (
        SELECT
          b.id, b.user_id, b.whatsapp_number_id, b.name, b.status, b.type,
          b.next_run_at, b.last_heartbeat_at, b.created_at, b.last_error,
          CASE b.status WHEN 'running' THEN 0 WHEN 'sending' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END AS status_order,
          GREATEST(COALESCE(b.total_contacts, 0), COALESCE(i.total_count, 0))::integer AS total_count,
          COALESCE(i.queued_count, 0)::integer AS queued_count,
          COALESCE(i.processing_count, 0)::integer AS processing_count,
          COALESCE(i.stale_processing_count, 0)::integer AS stale_processing_count,
          COALESCE(i.sent_count, 0)::integer AS sent_count,
          COALESCE(i.failed_count, 0)::integer AS failed_count,
          COALESCE(i.skipped_count, 0)::integer AS skipped_count,
          GREATEST(i.last_item_at, b.updated_at, b.last_heartbeat_at, b.created_at) AS last_activity_at,
          p.full_name,
          COALESCE(n.meta_display_phone_number, s.meta_display_phone_number) AS display_phone_number,
          n.label AS number_label,
          COALESCE(n.meta_verified_name, s.meta_verified_name) AS verified_name
        FROM public.crm_broadcasts b
        LEFT JOIN LATERAL (
          SELECT
            count(*)::integer AS total_count,
            count(*) FILTER (WHERE i.status = 'queued')::integer AS queued_count,
            count(*) FILTER (WHERE i.status = 'processing')::integer AS processing_count,
            count(*) FILTER (WHERE i.status = 'processing' AND i.locked_at < clock_timestamp() - interval '10 minutes')::integer AS stale_processing_count,
            count(*) FILTER (WHERE i.status = 'sent')::integer AS sent_count,
            count(*) FILTER (WHERE i.status = 'failed')::integer AS failed_count,
            count(*) FILTER (WHERE i.status = 'skipped')::integer AS skipped_count,
            max(i.updated_at) AS last_item_at
          FROM public.crm_broadcast_items i
          WHERE i.broadcast_id = b.id
        ) i ON true
        LEFT JOIN public.crm_profiles p ON p.user_id = b.user_id
        LEFT JOIN public.crm_whatsapp_numbers n ON n.id = b.whatsapp_number_id
        LEFT JOIN public.crm_settings s ON s.user_id = b.user_id AND b.whatsapp_number_id IS NULL
        WHERE b.status IN ('pending', 'running', 'sending', 'paused')
      ) q
    ), '[]'::jsonb),

    'scheduled_messages', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'user_id', q.user_id,
          'full_name', q.full_name,
          'whatsapp_number_id', q.whatsapp_number_id,
          'display_phone_number', q.display_phone_number,
          'number_label', q.number_label,
          'verified_name', q.verified_name,
          'action', q.action,
          'pending_count', q.pending_count,
          'processing_count', q.processing_count,
          'next_at', q.next_at,
          'last_updated_at', q.last_updated_at
        ) ORDER BY q.next_at ASC NULLS LAST, q.last_updated_at DESC
      )
      FROM (
        WITH grouped AS (
          SELECT
            m.user_id, m.whatsapp_number_id,
            COALESCE(NULLIF(m.message_data->>'action', ''), 'sendMessage') AS action,
            count(*) FILTER (WHERE m.status = 'pending')::integer AS pending_count,
            count(*) FILTER (WHERE m.status = 'processing')::integer AS processing_count,
            min(m.scheduled_for) FILTER (WHERE m.status = 'pending') AS next_at,
            max(COALESCE(m.processed_at, m.created_at)) AS last_updated_at
          FROM public.crm_scheduled_messages m
          WHERE m.status IN ('pending', 'processing')
          GROUP BY m.user_id, m.whatsapp_number_id, COALESCE(NULLIF(m.message_data->>'action', ''), 'sendMessage')
        )
        SELECT
          g.*, p.full_name,
          COALESCE(n.meta_display_phone_number, s.meta_display_phone_number) AS display_phone_number,
          n.label AS number_label,
          COALESCE(n.meta_verified_name, s.meta_verified_name) AS verified_name
        FROM grouped g
        LEFT JOIN public.crm_profiles p ON p.user_id = g.user_id
        LEFT JOIN public.crm_whatsapp_numbers n ON n.id = g.whatsapp_number_id
        LEFT JOIN public.crm_settings s ON s.user_id = g.user_id AND g.whatsapp_number_id IS NULL
      ) q
    ), '[]'::jsonb),

    'ai_replies', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'user_id', q.user_id,
          'full_name', q.full_name,
          'whatsapp_number_id', q.whatsapp_number_id,
          'display_phone_number', q.display_phone_number,
          'number_label', q.number_label,
          'verified_name', q.verified_name,
          'pending_count', q.pending_count,
          'processing_count', q.processing_count,
          'next_at', q.next_at,
          'last_updated_at', q.last_updated_at
        ) ORDER BY q.next_at ASC NULLS LAST, q.last_updated_at DESC
      )
      FROM (
        WITH grouped AS (
          SELECT
            c.user_id, c.whatsapp_number_id,
            count(*) FILTER (WHERE r.status = 'pending')::integer AS pending_count,
            count(*) FILTER (WHERE r.status = 'processing')::integer AS processing_count,
            min(r.due_at) FILTER (WHERE r.status = 'pending') AS next_at,
            max(r.updated_at) AS last_updated_at
          FROM public.crm_ai_response_queue r
          JOIN public.crm_contacts c ON c.id = r.contact_id
          WHERE r.status IN ('pending', 'processing')
          GROUP BY c.user_id, c.whatsapp_number_id
        )
        SELECT
          g.*, p.full_name,
          COALESCE(n.meta_display_phone_number, s.meta_display_phone_number) AS display_phone_number,
          n.label AS number_label,
          COALESCE(n.meta_verified_name, s.meta_verified_name) AS verified_name
        FROM grouped g
        LEFT JOIN public.crm_profiles p ON p.user_id = g.user_id
        LEFT JOIN public.crm_whatsapp_numbers n ON n.id = g.whatsapp_number_id
        LEFT JOIN public.crm_settings s ON s.user_id = g.user_id AND g.whatsapp_number_id IS NULL
      ) q
    ), '[]'::jsonb),

    'flow_waits', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'user_id', q.user_id,
          'full_name', q.full_name,
          'whatsapp_number_id', q.whatsapp_number_id,
          'display_phone_number', q.display_phone_number,
          'number_label', q.number_label,
          'verified_name', q.verified_name,
          'flow_id', q.flow_id,
          'flow_name', q.flow_name,
          'wait_type', q.wait_type,
          'contact_count', q.contact_count,
          'next_at', q.next_at,
          'last_updated_at', q.last_updated_at
        ) ORDER BY q.next_at ASC NULLS LAST, q.last_updated_at DESC
      )
      FROM (
        WITH grouped AS (
          SELECT
            c.user_id, c.whatsapp_number_id, c.current_flow_id AS flow_id,
            f.name AS flow_name,
            CASE WHEN c.flow_state = 'waiting_response' THEN 'timeout' ELSE 'delay' END AS wait_type,
            count(*)::integer AS contact_count,
            min(
              CASE
                WHEN c.flow_state = 'waiting_response'
                  THEN c.last_flow_interaction + make_interval(mins => c.flow_timeout_minutes)
                ELSE c.next_execution_time
              END
            ) AS next_at,
            max(COALESCE(c.updated_at, c.last_flow_interaction)) AS last_updated_at
          FROM public.crm_contacts c
          LEFT JOIN public.crm_flows f ON f.id = c.current_flow_id AND f.user_id = c.user_id
          WHERE c.current_flow_id IS NOT NULL
            AND (
              (
                c.flow_state = 'waiting_response'
                AND c.flow_timeout_node_id IS NOT NULL
                AND c.flow_timeout_minutes > 0
                AND c.last_flow_interaction IS NOT NULL
                AND (c.last_message_received_at IS NULL OR c.last_message_received_at > clock_timestamp() - interval '24 hours')
              )
              OR (
                c.flow_state IS DISTINCT FROM 'idle'
                AND c.flow_state IS DISTINCT FROM 'waiting_response'
                AND c.next_execution_time IS NOT NULL
              )
            )
          GROUP BY
            c.user_id, c.whatsapp_number_id, c.current_flow_id, f.name,
            CASE WHEN c.flow_state = 'waiting_response' THEN 'timeout' ELSE 'delay' END
        )
        SELECT
          g.*, p.full_name,
          COALESCE(n.meta_display_phone_number, s.meta_display_phone_number) AS display_phone_number,
          n.label AS number_label,
          COALESCE(n.meta_verified_name, s.meta_verified_name) AS verified_name
        FROM grouped g
        LEFT JOIN public.crm_profiles p ON p.user_id = g.user_id
        LEFT JOIN public.crm_whatsapp_numbers n ON n.id = g.whatsapp_number_id
        LEFT JOIN public.crm_settings s ON s.user_id = g.user_id AND g.whatsapp_number_id IS NULL
      ) q
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.crm_admin_dispatch_activity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_admin_dispatch_activity() TO service_role;

NOTIFY pgrst, 'reload schema';
