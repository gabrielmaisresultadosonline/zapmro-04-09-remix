import { isOnboardingVideoSlot, onboardingVideoKey } from "../_shared/onboarding-videos.ts";
import { clearCommercialAccessCache, isFreeTrialEnabled } from "../_shared/plan-access.ts";
import { ADMIN_NOT_CONFIGURED_MESSAGE, isAdminCentralConfigured, verifyAdminCentral, verifyAdminCentralPassword } from "../_shared/admin-central-auth.ts";
import { revokeManyUserSessions } from "../_shared/password-reset.ts";
import { deliverPasswordResetLink, releasePasswordResetClaims, type PasswordResetClaim } from "../_shared/password-reset-delivery.ts";
import { preparePendingPasswordResetResend } from "../_shared/password-reset-admin.ts";
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import {
  sendCrmSalesApprovedEmail,
  sendCrmSalesRegisteredEmail,
  sendCrmAccessReminderEmail,
} from "../_shared/zapmro-sales-email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-request-id, x-admin-session",
};


function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
    status,
  });
}

/**
 * Executa tarefas lentas (e-mail) FORA do ciclo da resposta.
 *
 * Antes o painel esperava o provedor de e-mail antes de confirmar a operação —
 * quando o envio demorava, o botão ficava carregando até o tempo esgotar mesmo
 * com a gravação já concluída no banco. Agora a resposta sai imediatamente após
 * a escrita crítica e o envio continua em segundo plano.
 */
function background(label: string, task: () => Promise<unknown>) {
  const run = Promise.resolve()
    .then(task)
    .catch((e) => console.error(`[${label}] background error:`, e));
  const runtime = (globalThis as any).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(run);
  return run;
}


serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const { action, adminEmail, adminPassword } = body as any;

    if (!isAdminCentralConfigured()) {
      return json({ success: false, error: ADMIN_NOT_CONFIGURED_MESSAGE }, 401);
    }
    if (!(await verifyAdminCentral(adminEmail, adminPassword))) {
      return json({ success: false, error: "Credenciais inválidas" }, 401);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    // Lê uma tabela inteira em páginas de 1000 linhas, sem lista de IDs na URL
    // (listas longas estouram o limite do nginx com 414 e voltavam vazias).
    const adminLog: string[] = [];
    const loadAll = async (table: string, cols: string): Promise<any[]> => {
      const out: any[] = [];
      for (let from = 0; from < 200000; from += 1000) {
        const { data, error } = await supabase.from(table).select(cols).range(from, from + 999);
        if (error) {
          const msg = `${table}: ERRO ${error.message}`;
          adminLog.push(msg);
          console.error("[ADMIN]", msg);
          break;
        }
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      adminLog.push(`${table}: ${out.length} linhas`);
      return out;
    };
    const loadNumbersMap = async () => {
      const nums = await loadAll("crm_whatsapp_numbers", "id, user_id, label, meta_display_phone_number, meta_verified_name, meta_phone_number_id, meta_access_token, created_at");
      nums.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
      const map = new Map<string, any[]>();
      for (const n of nums) {
        const list = map.get(n.user_id) || [];
        list.push({
          id: n.id,
          label: n.label || null,
          phone: n.meta_display_phone_number || null,
          name: n.meta_verified_name || null,
          connected: !!(n.meta_access_token && n.meta_phone_number_id),
        });
        map.set(n.user_id, list);
      }
      return map;
    };

    if (action === "login") {
      return json({ success: true });
    }

    if (action === "list_dispatch_activity") {
      // A consulta SQL agrega as filas sem expor conteúdo, destinatários ou
      // credenciais. Esta função apenas acrescenta o e-mail do cadastro.
      const { data: activity, error: activityError } = await supabase.rpc("crm_admin_dispatch_activity");
      if (activityError) {
        console.error("[ADMIN] list_dispatch_activity:", activityError.message);
        return json({ success: false, error: "Não foi possível ler as filas de envio. Atualize o servidor para instalar a consulta e tente novamente." }, 500);
      }
      const result = (activity || {}) as Record<string, any>;
      const sections = ["broadcasts", "scheduled_messages", "ai_replies", "flow_waits"];
      const userIds = new Set<string>();
      for (const section of sections) {
        for (const row of (Array.isArray(result[section]) ? result[section] : []) as any[]) {
          if (row.user_id) userIds.add(String(row.user_id));
        }
      }
      const emailByUser = new Map<string, string>();
      if (userIds.size > 0) {
        for (let page = 1; page <= 20; page++) {
          const { data: authPage, error: authError } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
          if (authError) throw authError;
          for (const user of authPage.users || []) {
            if (userIds.has(user.id) && user.email) emailByUser.set(user.id, user.email);
          }
          if (!authPage.users || authPage.users.length < 1000) break;
        }
      }
      const withEmail = (row: any) => ({ ...row, email: emailByUser.get(String(row.user_id)) || null });
      return json({
        success: true,
        generated_at: result.generated_at || new Date().toISOString(),
        broadcasts: (Array.isArray(result.broadcasts) ? result.broadcasts : []).map(withEmail),
        scheduled_messages: (Array.isArray(result.scheduled_messages) ? result.scheduled_messages : []).map(withEmail),
        ai_replies: (Array.isArray(result.ai_replies) ? result.ai_replies : []).map(withEmail),
        flow_waits: (Array.isArray(result.flow_waits) ? result.flow_waits : []).map(withEmail),
      });
    }

    if (action === "send_password_reset_emails") {
      // Lotes pequenos comandados pelo painel: o SMTP nunca recebe tudo de uma vez
      // e um painel fechado no meio não perde nada (o cliente ainda pede o link).
      if ((body as any)?.retryFailed === true) {
        try {
          // Reenvio manual: inclui também quem já teve um envio registrado, mas
          // continua com a troca pendente. Quem concluiu não tem mais linha aqui.
          await preparePendingPasswordResetResend(supabase);
        } catch (prepareError) {
          console.error("[PASSWORD-RESET] Falha ao preparar reenvio:", (prepareError as Error).message);
          return json({ success: false, error: "Não foi possível preparar o reenvio. Nenhuma nova rodada foi confirmada." }, 500);
        }
      }
      const { data: claimedRows, error: claimError } = await supabase.rpc("crm_password_reset_claim_email_batch", { p_limit: 8 });
      if (claimError) {
        console.error("[PASSWORD-RESET] Falha ao reservar e-mails:", claimError.message);
        return json({ success: false, error: "Não foi possível preparar os e-mails. Atualize o servidor e tente novamente." }, 500);
      }
      const claims = (claimedRows || []) as PasswordResetClaim[];
      let sent = 0;
      let failed = 0;
      let consecutiveFailures = 0;
      let halted = false;
      let lastError = "";
      for (let index = 0; index < claims.length; index++) {
        try {
          const delivery = await deliverPasswordResetLink(supabase, claims[index]);
          if (delivery === "not_pending") {
            // A troca foi concluída depois da reserva: não conta como envio.
            consecutiveFailures = 0;
            continue;
          }
          sent += 1;
          consecutiveFailures = 0;
        } catch (deliverError) {
          failed += 1;
          consecutiveFailures += 1;
          lastError = String((deliverError as Error)?.message || deliverError).slice(0, 200);
          console.error("[PASSWORD-RESET] E-mail não enviado:", lastError);
          await releasePasswordResetClaims(supabase, [claims[index].user_id]);
          if (consecutiveFailures >= 3) {
            // O servidor de e-mail está recusando: para aqui em vez de queimar a lista.
            halted = true;
            await releasePasswordResetClaims(supabase, claims.slice(index + 1).map((claim) => claim.user_id));
            break;
          }
        }
      }
      const pendingQuery = () => supabase.from("crm_password_reset_requirements")
        .select("user_id", { count: "exact", head: true }).is("email_sent_at", null);
      const { count: remaining } = await pendingQuery().lt("email_attempts", 3);
      const { count: exhausted } = await pendingQuery().gte("email_attempts", 3);
      return json({ success: true, sent, failed, halted, lastError, remaining: remaining ?? 0, exhausted: exhausted ?? 0 });
    }

    if (action === "resend_password_reset_email") {
      const userId = typeof (body as any)?.userId === "string" ? (body as any).userId : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
        return json({ success: false, error: "Cadastro inválido." }, 400);
      }
      const requirementQuery = () => supabase.from("crm_password_reset_requirements")
        .select("user_id").eq("user_id", userId).maybeSingle();
      const { data: requirement, error: requirementError } = await requirementQuery();
      if (requirementError) return json({ success: false, error: "Não foi possível conferir a troca de senha." }, 500);
      if (!requirement) {
        return json({ success: false, code: "not_pending", error: "Este cadastro não tem troca de senha pendente. Nenhum e-mail foi enviado." }, 409);
      }

      const { data: claimed, error: claimError } = await supabase.rpc("crm_password_reset_claim_resend", {
        p_user_id: userId,
        p_email: null,
      });
      if (claimError) {
        console.error("[PASSWORD-RESET] Falha ao reservar reenvio individual:", claimError.message);
        return json({ success: false, error: "Não foi possível preparar o reenvio." }, 500);
      }
      const claim = (Array.isArray(claimed) ? claimed[0] : claimed) as PasswordResetClaim | undefined;
      if (!claim?.user_id) {
        const { data: stillPending } = await requirementQuery();
        if (!stillPending) {
          return json({ success: false, code: "not_pending", error: "A troca acabou de ser concluída. Nenhum e-mail foi enviado." }, 409);
        }
        return json({ success: false, code: "cooldown", error: "Um link já foi solicitado há menos de 2 minutos. Aguarde um pouco para reenviar." }, 429);
      }

      try {
        const delivery = await deliverPasswordResetLink(supabase, claim);
        if (delivery === "not_pending") {
          return json({ success: false, code: "not_pending", error: "A troca acabou de ser concluída. Nenhum e-mail foi enviado." }, 409);
        }
        return json({ success: true, sentAt: new Date().toISOString() });
      } catch (deliverError) {
        console.error("[PASSWORD-RESET] Reenvio individual não enviado:", (deliverError as Error).message);
        return json({ success: false, error: "O provedor não confirmou o envio. Tente novamente em alguns minutos." }, 502);
      }
    }

    if (action === "force_all_password_changes") {
      const { data: markedCount, error: markError } = await supabase.rpc("crm_admin_force_password_change_all");
      if (markError) {
        console.error("[PASSWORD-RESET] Falha ao marcar contas:", markError.message);
        return json({ success: false, error: "Não foi possível exigir a troca de senha. Nenhuma confirmação foi dada." }, 500);
      }

      const allUsers: any[] = [];
      try {
        for (let page = 1; page <= 100; page++) {
          const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
          if (error) throw error;
          allUsers.push(...(data.users || []));
          if (!data.users || data.users.length < 1000) break;
        }
      } catch (listError) {
        console.error("[PASSWORD-RESET] Contas marcadas; lista para logout falhou:", (listError as Error)?.message);
        return json({
          success: true,
          requiredCount: Number(markedCount || 0),
          sessionsRevoked: 0,
          sessionsFailed: 0,
          sessionWarning: "A troca já é obrigatória, mas o encerramento das sessões antigas não foi confirmado.",
        });
      }

      const sessions = await revokeManyUserSessions(allUsers.map((user) => user.id));
      return json({
        success: true,
        requiredCount: Number(markedCount || 0),
        sessionsRevoked: sessions.revoked,
        sessionsFailed: sessions.failed,
      });
    }

    if (action === "commercial_access_get") {
      const enabled = await isFreeTrialEnabled(supabase);
      return json({ success: true, freeTrialEnabled: enabled });
    }

    if (action === "commercial_access_save") {
      if (typeof body.freeTrialEnabled !== "boolean") {
        return json({ success: false, error: "Informe se o teste grátis deve ficar ativo ou desativado." }, 400);
      }
      const { error } = await supabase
        .from("sales_commercial_settings")
        .upsert({ id: "global", free_trial_enabled: body.freeTrialEnabled, updated_at: new Date().toISOString() });
      if (error) return json({ success: false, error: error.message }, 500);
      clearCommercialAccessCache();
      return json({ success: true, freeTrialEnabled: body.freeTrialEnabled });
    }

    if (action === "homepage_video_prepare_upload") {
      const fileName = String(body.fileName || "").trim();
      const fileType = String(body.fileType || "video/mp4").toLowerCase();
      const fileSize = Number(body.fileSize);
      if (!/\.mp4$/i.test(fileName) || (fileType && fileType !== "video/mp4")) {
        return json({ success: false, error: "O vídeo da página inicial precisa ser um arquivo MP4." }, 400);
      }
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 500 * 1024 * 1024) {
        return json({ success: false, error: "O vídeo MP4 deve ter no máximo 500 MB." }, 400);
      }
      const path = `homepage/${Date.now()}-${crypto.randomUUID()}.mp4`;
      const { data, error } = await supabase.storage.from("assets").createSignedUploadUrl(path);
      if (error || !data?.token) return json({ success: false, error: error?.message || "Não foi possível preparar o upload." }, 500);
      return json({ success: true, path, token: data.token });
    }

    if (action === "homepage_video_save") {
      const path = String(body.path || "");
      const fileName = String(body.fileName || "video-pagina-inicial.mp4").slice(0, 240);
      const fileSize = Number(body.fileSize);
      if (!/^homepage\/[0-9]+-[0-9a-f-]+\.mp4$/i.test(path) || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 500 * 1024 * 1024) {
        return json({ success: false, error: "Arquivo de vídeo inválido." }, 400);
      }
      const { data: publicData } = supabase.storage.from("assets").getPublicUrl(path);
      const videoUrl = publicData.publicUrl;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        // Metadados do Storage podem sobreviver a um arquivo perdido: lê o primeiro
        // byte antes de publicar, sem baixar o MP4 inteiro para a Edge Function.
        const check = await fetch(videoUrl, { headers: { Range: "bytes=0-0" }, signal: controller.signal });
        if (!check.ok || !check.body) throw new Error("O servidor não conseguiu abrir o MP4 enviado.");
        const reader = check.body.getReader();
        const first = await reader.read();
        await reader.cancel();
        if (first.done || !first.value?.byteLength) throw new Error("O MP4 enviado está vazio ou ilegível.");
      } catch (error) {
        return json({ success: false, error: `O upload não foi confirmado: ${(error as Error).message}` }, 500);
      } finally {
        clearTimeout(timer);
      }
      const { data: video, error } = await supabase
        .from("sales_homepage_settings")
        .upsert({
          id: "home", video_url: videoUrl, storage_path: path, file_name: fileName,
          file_size: fileSize, mime_type: "video/mp4", is_active: true, updated_at: new Date().toISOString(),
        })
        .select("video_url, file_name, file_size, updated_at")
        .single();
      if (error) return json({ success: false, error: error.message }, 500);
      await queueSiteVideoTranscode(supabase, "home", videoUrl);
      return json({ success: true, video });
    }

    if (action === "site_video_transcode_restart") {
      const key = String(body?.video_key || "");
      if (!["home", "onboarding_welcome", "onboarding_connection", "onboarding_cloud_api"].includes(key)) {
        return json({ success: false, error: "Vídeo inválido" }, 400);
      }
      const { data, error } = await supabase.from("sales_video_transcodes")
        .update({ transcode_status: "pending", transcode_error: null, transcode_step: null, transcode_progress: 0, transcode_started_at: null, updated_at: new Date().toISOString() })
        .eq("video_key", key).select("video_key");
      if (error) return json({ success: false, error: error.message }, 500);
      if (!data?.length) return json({ success: false, error: "Este vídeo ainda não está na fila. Envie o vídeo novamente para criar a transcodificação." }, 404);
      return json({ success: true });
    }

    if (action === "site_video_transcodes") {
      const { data, error } = await supabase.from("sales_video_transcodes")
        .select("video_key, hls_url, transcode_status, transcode_step, transcode_progress, transcode_error, updated_at");
      if (error) return json({ success: true, transcodes: [] });
      return json({ success: true, transcodes: data || [] });
    }

    if (action === "homepage_video_stats") {
      const [{ data: stats, error: statsError }, { data: video, error: videoError }] = await Promise.all([
        supabase.rpc("sales_homepage_admin_stats"),
        supabase.from("sales_homepage_settings").select("video_url, file_name, file_size, updated_at").eq("id", "home").maybeSingle(),
      ]);
      const error = statsError || videoError;
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, stats: stats || {}, video: video || null });
    }

    if (action === "onboarding_get") {
      const { data: settings, error } = await supabase
        .from("sales_onboarding_settings")
        .select("*")
        .eq("id", "onboarding")
        .maybeSingle();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, settings: settings || null });
    }

    if (action === "onboarding_save") {
      const connectionExplanation = String(body.connectionExplanation || "").trim();
      const bannerText = String(body.bannerText || "").trim();
      const bannerEnabled = body.bannerEnabled === true;
      if (!connectionExplanation || connectionExplanation.length > 10000) {
        return json({ success: false, error: "A explicação da conexão deve ter entre 1 e 10.000 caracteres." }, 400);
      }
      if ((bannerEnabled && !bannerText) || bannerText.length > 500) {
        return json({ success: false, error: "O texto da tarja é obrigatório quando ativa e deve ter no máximo 500 caracteres." }, 400);
      }
      const { data: settings, error } = await supabase
        .from("sales_onboarding_settings")
        .upsert({
          id: "onboarding",
          connection_explanation: connectionExplanation,
          banner_enabled: bannerEnabled,
          banner_text: bannerText || "Estamos passando por algumas atualizações visuais na página, então caso não encontre algum vídeo, estamos atualizando.",
          updated_at: new Date().toISOString(),
        })
        .select("*")
        .single();
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, settings });
    }

    if (action === "onboarding_video_prepare_upload") {
      const slot = String(body.slot || "");
      if (!isOnboardingVideoSlot(slot)) {
        return json({ success: false, error: "Espaço de vídeo inválido." }, 400);
      }
      const fileName = String(body.fileName || "").trim();
      const fileType = String(body.fileType || "video/mp4").toLowerCase();
      const fileSize = Number(body.fileSize);
      if (!/\.mp4$/i.test(fileName) || (fileType && fileType !== "video/mp4")) {
        return json({ success: false, error: "O vídeo precisa ser um arquivo MP4." }, 400);
      }
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 500 * 1024 * 1024) {
        return json({ success: false, error: "O vídeo MP4 deve ter no máximo 500 MB." }, 400);
      }
      const path = `onboarding/${slot}/${Date.now()}-${crypto.randomUUID()}.mp4`;
      const { data, error } = await supabase.storage.from("assets").createSignedUploadUrl(path);
      if (error || !data?.token) return json({ success: false, error: error?.message || "Não foi possível preparar o upload." }, 500);
      return json({ success: true, path, token: data.token });
    }

    if (action === "onboarding_video_save") {
      const slot = String(body.slot || "");
      if (!isOnboardingVideoSlot(slot)) {
        return json({ success: false, error: "Espaço de vídeo inválido." }, 400);
      }
      const path = String(body.path || "");
      const fileName = String(body.fileName || `video-${slot}.mp4`).slice(0, 240);
      const fileSize = Number(body.fileSize);
      const expectedPath = new RegExp(`^onboarding/${slot}/[0-9]+-[0-9a-f-]+\\.mp4$`, "i");
      if (!expectedPath.test(path) || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 500 * 1024 * 1024) {
        return json({ success: false, error: "Arquivo de vídeo inválido." }, 400);
      }
      const { data: publicData } = supabase.storage.from("assets").getPublicUrl(path);
      const videoUrl = publicData.publicUrl;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const check = await fetch(videoUrl, { headers: { Range: "bytes=0-0" }, signal: controller.signal });
        if (!check.ok || !check.body) throw new Error("O servidor não conseguiu abrir o MP4 enviado.");
        const reader = check.body.getReader();
        const first = await reader.read();
        await reader.cancel();
        if (first.done || !first.value?.byteLength) throw new Error("O MP4 enviado está vazio ou ilegível.");
      } catch (error) {
        return json({ success: false, error: `O upload não foi confirmado: ${(error as Error).message}` }, 500);
      } finally {
        clearTimeout(timer);
      }
      const now = new Date().toISOString();
      const payload: Record<string, unknown> = { id: "onboarding", updated_at: now };
      payload[`${slot}_video_url`] = videoUrl;
      payload[`${slot}_storage_path`] = path;
      payload[`${slot}_file_name`] = fileName;
      payload[`${slot}_file_size`] = fileSize;
      payload[`${slot}_updated_at`] = now;
      const { data: settings, error } = await supabase
        .from("sales_onboarding_settings")
        .upsert(payload)
        .select("*")
        .single();
      if (error) return json({ success: false, error: error.message }, 500);
      await queueSiteVideoTranscode(supabase, onboardingVideoKey(slot), videoUrl);
      return json({ success: true, settings });
    }

    if (action === "list_storage") {
      const [storage, vps] = await Promise.all([
        supabase.rpc("crm_admin_storage_overview"),
        supabase.rpc("crm_admin_vps_storage_summary"),
      ]);
      const error = storage.error || vps.error;
      if (error) return json({ success: false, error: error.message }, 500);
      return json({
        success: true,
        entries: storage.data || [],
        vps: vps.data || {},
      });
    }

    if (action === "list_storage_residues") {
      const { data, error } = await supabase.rpc("crm_admin_storage_residues");
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, residues: data || [] });
    }

    if (action === "list_complete_customer_storage") {
      const { data, error } = await supabase.rpc("crm_admin_complete_storage_overview");
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, customers: data || [] });
    }

    if (action === "incoming_media_summary") {
      const { data, error } = await supabase.rpc("crm_admin_incoming_media_summary");
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, summary: data || {} });
    }

    if (action === "expire_incoming_media") {
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
      const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/incoming-media-expire`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify({ batches: 60, force: true }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || result?.success === false) return json({ success: false, error: result?.error || `HTTP ${res.status}` }, 500);
      return json({ success: true, files: Number(result.files || 0), bytes: Number(result.bytes || 0) });
    }

    if (action === "clear_number_storage") {
      const userId = typeof body.userId === "string" ? body.userId : "";
      const numberId = typeof body.numberId === "string" ? body.numberId : "";
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(userId) || !uuidPattern.test(numberId)) {
        return json({ success: false, error: "Cadastro ou número inválido" }, 400);
      }
      const { data, error } = await supabase.rpc("crm_admin_clear_number_storage", {
        p_number_id: numberId,
        p_user_id: userId,
      });
      if (error) return json({ success: false, error: error.message }, 500);
      const result = Array.isArray(data) ? data[0] : data;
      return json({
        success: true,
        deletedMessages: Number(result?.deleted_messages || 0),
        freedBytes: Number(result?.estimated_freed_bytes || 0),
        queuedMedia: Number(result?.queued_media || 0),
      });
    }

    if (action === "clear_residual_storage") {
      const userId = typeof body.userId === "string" ? body.userId : "";
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(userId)) return json({ success: false, error: "Cadastro inválido" }, 400);
      const { data, error } = await supabase.rpc("crm_admin_clear_residual_storage", { p_user_id: userId });
      if (error) return json({ success: false, error: error.message }, 500);
      const result = Array.isArray(data) ? data[0] : data;
      return json({
        success: true,
        deletedMessages: Number(result?.deleted_messages || 0),
        queuedMedia: Number(result?.queued_media || 0),
        freedBytes: Number(result?.estimated_freed_bytes || 0),
      });
    }

    if (action === "request_vps_storage_cleanup") {
      const { data, error } = await supabase
        .from("crm_vps_maintenance_requests")
        .insert({ action: "safe_cleanup" })
        .select("id")
        .single();
      if (error?.code === "23505") return json({ success: true, alreadyPending: true });
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, requestId: data?.id });
    }

    /**
     * Dump em pedaços — evita estourar tempo/memória da edge function.
     * dump_structure: metadados + estrutura (leve)
     * dump_chunk: um bloco de dados por vez (rows/auth/storage)
     */
    if (action === "dump_structure" || action === "dump_chunk") {
      const rpcText = async (fn: string, args: Record<string, unknown> = {}): Promise<string> => {
        const { data, error } = await supabase.rpc(fn, args);
        if (error) throw new Error(`${fn}: ${error.message}`);
        return (data as string) || "";
      };
      const safe = async (fn: string, args: Record<string, unknown> = {}): Promise<string> => {
        try {
          return await rpcText(fn, args);
        } catch (e) {
          return `-- ERRO ao exportar ${fn}: ${(e as Error).message}`;
        }
      };

      if (action === "dump_structure") {
        const { data: tables, error: tErr } = await supabase.rpc("admin_list_public_tables");
        if (tErr) throw tErr;
        let usersCount = 0;
        try {
          const { data: uc } = await supabase.rpc("admin_count_auth_users");
          usersCount = Number(uc || 0);
        } catch (_e) { /* ignore */ }

        const [
          extensions, types, sequences, schema, functions,
          views, fks, indexes, policies, triggers, grants, cron,
        ] = await Promise.all([
          safe("admin_dump_extensions"),
          safe("admin_dump_types"),
          safe("admin_dump_sequences"),
          safe("admin_dump_schema"),
          safe("admin_dump_functions"),
          safe("admin_dump_views"),
          safe("admin_dump_fks"),
          safe("admin_dump_indexes"),
          safe("admin_dump_policies"),
          safe("admin_dump_triggers"),
          safe("admin_dump_grants"),
          safe("admin_dump_cron"),
        ]);

        return json({
          success: true,
          tables: tables || [],
          usersCount,
          sections: { extensions, types, sequences, schema, functions, views, fks, indexes, policies, triggers, grants, cron },
        });
      }

      // dump_chunk
      const { kind, table, offset = 0, limit } = body as any;
      let sql = "";
      if (kind === "rows") {
        sql = await safe("admin_dump_table_rows", {
          p_table: table,
          p_offset: Number(offset) || 0,
          p_limit: Number(limit) || 500,
        });
      } else if (kind === "auth_users") {
        sql = await safe("admin_dump_auth_users", { p_offset: Number(offset) || 0, p_limit: Number(limit) || 500 });
      } else if (kind === "auth_identities") {
        sql = await safe("admin_dump_auth_identities", { p_offset: Number(offset) || 0, p_limit: Number(limit) || 500 });
      } else if (kind === "storage") {
        sql = await safe("admin_dump_storage", { p_offset: Number(offset) || 0, p_limit: Number(limit) || 1000 });
      } else {
        return json({ success: false, error: "kind inválido" });
      }

      // Conta statements reais (valores podem conter quebras de linha)
      const lines = kind === "storage"
        ? (sql.match(/^-- FILE /gm) || []).length
        : sql.split("\n").filter((l) => l.startsWith("INSERT INTO ")).length;
      return json({ success: true, sql, lines });
    }



    if (action === "export_dump_sql") {
      const rpcText = async (fn: string, args: Record<string, unknown> = {}): Promise<string> => {
        const { data, error } = await supabase.rpc(fn, args);
        if (error) throw new Error(`${fn}: ${error.message}`);
        return (data as string) || "";
      };
      const safe = async (fn: string, args: Record<string, unknown> = {}): Promise<string> => {
        try {
          return await rpcText(fn, args);
        } catch (e) {
          return `-- ERRO ao exportar ${fn}: ${(e as Error).message}`;
        }
      };

      // 1) Lista de tabelas
      const { data: tables, error: tErr } = await supabase.rpc("admin_list_public_tables");
      if (tErr) throw tErr;
      const tableList = (tables || []) as { table_name: string; row_count: number }[];

      // 2) Estrutura completa
      const extensionsSql = await safe("admin_dump_extensions");
      const typesSql = await safe("admin_dump_types");
      const sequencesSql = await safe("admin_dump_sequences");
      const schemaSql = await safe("admin_dump_schema");
      const viewsSql = await safe("admin_dump_views");
      const fksSql = await safe("admin_dump_fks");
      const indexesSql = await safe("admin_dump_indexes");
      const functionsSql = await safe("admin_dump_functions");
      const triggersSql = await safe("admin_dump_triggers");
      const policiesSql = await safe("admin_dump_policies");
      const grantsSql = await safe("admin_dump_grants");
      const cronSql = await safe("admin_dump_cron");

      // 3) Dados públicos, em blocos de 1000 linhas por tabela
      let rowsCount = 0;
      const dataParts: string[] = [];
      for (const t of tableList) {
        let offset = 0;
        for (;;) {
          const chunk = await rpcText("admin_dump_table_rows", {
            p_table: t.table_name,
            p_offset: offset,
            p_limit: 1000,
          });
          if (!chunk || !chunk.trim()) break;
          dataParts.push(`-- Tabela: ${t.table_name}\n${chunk}`);
          const lines = chunk.trim().split("\n").length;
          rowsCount += lines;
          if (lines < 1000) break;
          offset += 1000;
        }
      }

      // 4) Auth (usuários + identidades) — hashes de senha preservados
      let usersCount = 0;
      try {
        const { data: uc } = await supabase.rpc("admin_count_auth_users");
        usersCount = Number(uc || 0);
      } catch (_e) { /* ignore */ }

      const authParts: string[] = [];
      for (let off = 0; ; off += 500) {
        const chunk = await safe("admin_dump_auth_users", { p_offset: off, p_limit: 500 });
        if (!chunk || !chunk.trim()) break;
        authParts.push(chunk);
        if (chunk.trim().split("\n").length < 500) break;
        if (off > 100000) break;
      }
      const identityParts: string[] = [];
      for (let off = 0; ; off += 500) {
        const chunk = await safe("admin_dump_auth_identities", { p_offset: off, p_limit: 500 });
        if (!chunk || !chunk.trim()) break;
        identityParts.push(chunk);
        if (chunk.trim().split("\n").length < 500) break;
        if (off > 100000) break;
      }

      // 5) Storage: buckets + inventário de arquivos
      const storageParts: string[] = [];
      let filesCount = 0;
      for (let off = 0; ; off += 2000) {
        const chunk = await safe("admin_dump_storage", { p_offset: off, p_limit: 2000 });
        if (!chunk || !chunk.trim()) break;
        storageParts.push(chunk);
        const fileLines = (chunk.match(/^-- FILE /gm) || []).length;
        filesCount += fileLines;
        if (fileLines < 2000) break;
        if (off > 200000) break;
      }

      const generatedAt = new Date().toISOString();

      const header = [
        `-- ============================================================`,
        `-- MRO / ZAPMRO — DUMP COMPLETO DO BANCO`,
        `-- Gerado em: ${generatedAt}`,
        `-- Tabelas: ${tableList.length} | Linhas: ${rowsCount} | Usuarios Auth: ${usersCount} | Arquivos storage: ${filesCount}`,
        `-- Inclui: extensions, types/enums, sequences, tabelas, views, dados,`,
        `--         funcoes, triggers, RLS, indices, FKs, grants, cron, auth.users`,
        `-- Ordem de restauracao ja esta correta: basta rodar este arquivo inteiro.`,
        `-- ============================================================`,
        ``,
        `BEGIN;`,
        `SET session_replication_role = replica;`,
        ``,
      ].join("\n");

      const sql = [
        header,
        `-- ============ 1. EXTENSIONS ============`,
        extensionsSql,
        `-- ============ 2. TYPES / ENUMS / DOMAINS ============`,
        typesSql,
        `-- ============ 3. SEQUENCES ============`,
        sequencesSql,
        `-- ============ 4. ESTRUTURA (TABELAS) ============`,
        schemaSql,
        `-- ============ 5. FUNCOES POSTGRESQL ============`,
        functionsSql,
        `-- ============ 6. DADOS (SCHEMA PUBLIC) ============`,
        dataParts.join("\n\n"),
        ``,
        `-- ============ 7. AUTH — USUARIOS (senhas hash preservadas) ============`,
        authParts.join("\n"),
        ``,
        `-- ============ 8. AUTH — IDENTIDADES (Google/Facebook/email) ============`,
        identityParts.join("\n"),
        ``,
        `-- ============ 9. STORAGE — BUCKETS + INVENTARIO DE ARQUIVOS ============`,
        storageParts.join("\n"),
        ``,
        `-- ============ 10. VIEWS ============`,
        viewsSql,
        `-- ============ 11. RELACIONAMENTOS (FKs) ============`,
        fksSql,
        `-- ============ 12. INDICES ============`,
        indexesSql,
        `-- ============ 13. POLITICAS RLS ============`,
        policiesSql,
        `-- ============ 14. TRIGGERS ============`,
        triggersSql,
        `-- ============ 15. PERMISSOES (GRANTS) ============`,
        grantsSql,
        `-- ============ 16. CRON JOBS ============`,
        cronSql,
        ``,
        `SET session_replication_role = DEFAULT;`,
        `COMMIT;`,
      ].join("\n");

      const readme = [
        `# MIGRACAO ZAPMRO — COMO IMPORTAR NO NOVO BANCO`,
        ``,
        `Gerado em: ${generatedAt}`,
        `Tabelas: ${tableList.length} | Linhas: ${rowsCount} | Usuarios Auth: ${usersCount} | Arquivos storage: ${filesCount}`,
        ``,
        `## 1. O que o arquivo .sql ja contem (tudo automatico)`,
        `- Extensions (pgcrypto, pg_net, pg_cron, etc.)`,
        `- Types / Enums (ex: app_role) e domains`,
        `- Sequences com valor atual (setval)`,
        `- Todas as tabelas do schema public (colunas, defaults, NOT NULL, PK)`,
        `- Todos os dados (INSERT ... ON CONFLICT DO NOTHING)`,
        `- Usuarios do Auth (auth.users) com hash de senha + auth.identities`,
        `- Buckets do Storage + inventario completo dos arquivos (linhas "-- FILE bucket/caminho")`,
        `- Views e materialized views`,
        `- Foreign keys, indices, funcoes, triggers, politicas RLS, grants`,
        `- Cron jobs (comandos cron.schedule)`,
        ``,
        `## 2. Passo a passo da importacao`,
        `1. Crie o novo projeto Supabase (ou Postgres) e anote a connection string.`,
        `2. Rode o dump:`,
        `   psql "postgres://postgres:SENHA@HOST:5432/postgres" -f mro_backup_AAAA-MM-DD.sql`,
        `   (ou cole o conteudo no SQL Editor, em partes se for muito grande)`,
        `3. Se alguma extension nao existir no destino, comente a linha e rode de novo.`,
        `4. Confira: select count(*) from crm_contacts; select count(*) from auth.users;`,
        ``,
        `## 3. Arquivos do Storage (binarios)`,
        `O SQL recria os buckets e lista todos os arquivos, mas os binarios precisam ser copiados.`,
        `Use o script abaixo (Node) com as chaves dos dois projetos:`,
        ``,
        '```js',
        `import { createClient } from "@supabase/supabase-js";`,
        `const src = createClient(OLD_URL, OLD_SERVICE_ROLE);`,
        `const dst = createClient(NEW_URL, NEW_SERVICE_ROLE);`,
        `// para cada linha "-- FILE bucket/caminho" do dump:`,
        `const { data } = await src.storage.from(bucket).download(path);`,
        `await dst.storage.from(bucket).upload(path, data, { upsert: true });`,
        '```',
        ``,
        `## 4. O que NAO entra no SQL (feito fora do banco)`,
        `- Codigo das Edge Functions: ja esta no repositorio (pasta supabase/functions) — redeploy no projeto novo.`,
        `- Secrets/API keys: precisam ser cadastrados novamente no projeto novo (por seguranca nao sao exportaveis).`,
        `- Configuracao de provedores de login social (Google/Facebook) e URLs de redirect.`,
        `- Webhooks da Meta/WhatsApp: reapontar a callback URL para o novo dominio de functions.`,
        ``,
        `## 5. Pos-importacao (checklist)`,
        `- [ ] Rodar o SQL sem erros`,
        `- [ ] Conferir contagem de tabelas, contatos, mensagens e usuarios`,
        `- [ ] Copiar arquivos do storage`,
        `- [ ] Redeploy das edge functions + cadastrar secrets`,
        `- [ ] Reconfigurar provedores de auth e redirect URLs`,
        `- [ ] Reapontar webhooks Meta/InfinitePay`,
        `- [ ] Atualizar VITE_SUPABASE_URL / KEY no frontend`,
        `- [ ] Testar login, recebimento e envio de mensagem`,
        ``,
      ].join("\n");

      return json({
        success: true,
        sql,
        readme,
        tablesCount: tableList.length,
        rowsCount,
        usersCount,
        filesCount,
      });
    }



    if (action === "list_users") {
      // Get all auth users (paginated)
      const allUsers: any[] = [];
      let page = 1;
      while (true) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        allUsers.push(...(data.users || []));
        if (!data.users || data.users.length < 1000) break;
        page++;
        if (page > 20) break;
      }

      const userIds = allUsers.map((u) => u.id);

      const profiles = await loadAll("crm_profiles", "user_id, full_name, whatsapp_number, role, created_at, access_locked, access_lock_reason, access_locked_at");
      const settings = await loadAll("crm_settings", "user_id, meta_phone_number_id, meta_display_phone_number, meta_verified_name, meta_waba_id, meta_access_token");
      const passwordResets = await loadAll("crm_password_reset_requirements", "user_id, requested_at, email_sent_at, email_last_error");
      const passwordResetMap = new Map(passwordResets.map((row) => [row.user_id, row]));
      const numbersMap = await loadNumbersMap();
      const passwordResetError = adminLog.find((l) => l.startsWith("crm_password_reset_requirements: ERRO")) || null;
      const numbersError = adminLog.find((l) => l.includes("ERRO") && !l.startsWith("crm_password_reset_requirements:")) || null;
      adminLog.push(`auth.users: ${allUsers.length}`);
      // Carregado depois dos avisos acima para um erro aqui não virar "erro de números".
      const twoFactorRows = await loadAll("crm_user_totp", "user_id, confirmed_at");
      const twoFactorMap = new Map(twoFactorRows.map((row: any) => [row.user_id, row]));

      const profileMap = new Map((profiles || []).map((p: any) => [p.user_id, p]));
      const settingsMap = new Map((settings || []).map((s: any) => [s.user_id, s]));

      const users = allUsers.map((u) => {
        const s: any = settingsMap.get(u.id) || {};
        const p: any = profileMap.get(u.id) || {};
        const connected = !!(s.meta_access_token && s.meta_phone_number_id);
        // Cadastro antigo sem linha em crm_whatsapp_numbers: mostra a conexão
        // que existe em crm_settings como se fosse o 1º número, para o painel
        // nunca ficar sem os números conectados.
        let numbers = numbersMap.get(u.id) || [];
        if (numbers.length === 0 && (s.meta_phone_number_id || s.meta_display_phone_number)) {
          numbers = [{
            label: s.meta_verified_name || s.meta_display_phone_number || "WhatsApp principal",
            phone: s.meta_display_phone_number || null,
            name: s.meta_verified_name || null,
            connected,
          }];
        }
        return {
          id: u.id,
          email: u.email,
          created_at: u.created_at,
          last_sign_in_at: u.last_sign_in_at,
          full_name: p.full_name || null,
          whatsapp_profile_number: p.whatsapp_number || null,
          role: p.role || "user",
          access_locked: p.access_locked === true,
          access_lock_reason: p.access_lock_reason || null,
          access_locked_at: p.access_locked_at || null,
          two_factor_enabled: !!twoFactorMap.get(u.id)?.confirmed_at,
          two_factor_started: twoFactorMap.has(u.id),
          password_reset_pending: passwordResetMap.has(u.id),
          password_reset_requested_at: passwordResetMap.get(u.id)?.requested_at || null,
          password_reset_email_sent_at: passwordResetMap.get(u.id)?.email_sent_at || null,
          password_reset_email_last_error: passwordResetMap.get(u.id)?.email_last_error || null,
          meta_display_phone_number: s.meta_display_phone_number || null,
          meta_verified_name: s.meta_verified_name || null,
          meta_phone_number_id: s.meta_phone_number_id || null,
          connected: connected || numbers.some((n) => n.connected),
          numbers,
        };

      });

      // Sort newest first
      users.sort((a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );

      adminLog.push(`conectados: ${users.filter((u) => u.connected).length}`);
      console.log("[ADMIN] list_users", adminLog.join(" | "));
      return json({
        success: true,
        users,
        numbers_error: numbersError,
        password_reset_error: passwordResetError ? "Não foi possível ler as trocas de senha pendentes. Recarregue antes de reenviar." : null,
        debug: adminLog,
      });
    }

    // ===== Copiar fluxos entre números de qualquer cadastro =====
    if (action === "list_flow_copy_catalog") {
      const allUsers: any[] = [];
      for (let page = 1; page <= 20; page++) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        allUsers.push(...(data.users || []));
        if (!data.users || data.users.length < 1000) break;
      }
      const [profiles, numbers, flows] = await Promise.all([
        loadAll("crm_profiles", "user_id, full_name"),
        loadAll("crm_whatsapp_numbers", "id, user_id, label, meta_display_phone_number, meta_verified_name, meta_access_token, meta_phone_number_id, created_at"),
        loadAll("crm_flows", "id, user_id, name, is_active, whatsapp_number_id, archived_from_number_id, archived_from_label, created_at"),
      ]);
      const profileMap = new Map(profiles.map((p: any) => [p.user_id, p]));
      const userMap = new Map(allUsers.map((u: any) => [u.id, u]));
      const accountLabel = (userId: string) => {
        const profile: any = profileMap.get(userId);
        const user: any = userMap.get(userId);
        return profile?.full_name || user?.email || "Cadastro removido";
      };
      const numberLabel = (n: any) => n.meta_display_phone_number || n.meta_verified_name || n.label || "WhatsApp";
      const sources = numbers.map((n: any) => ({
        key: n.id,
        userId: n.user_id,
        accountLabel: accountLabel(n.user_id),
        numberLabel: numberLabel(n),
        connected: !!(n.meta_access_token && n.meta_phone_number_id),
        flows: flows.filter((f: any) => f.whatsapp_number_id === n.id).map((f: any) => ({
          id: f.id, name: f.name, is_active: !!f.is_active, created_at: f.created_at,
          archived_from_label: f.archived_from_label,
        })),
      }));
      const userIds = Array.from(new Set([...allUsers.map((u: any) => u.id), ...flows.map((f: any) => f.user_id)]));
      for (const userId of userIds) {
        const unassigned = flows.filter((f: any) => f.user_id === userId && !f.whatsapp_number_id);
        if (unassigned.length) sources.push({
          key: `account:${userId}`, userId, accountLabel: accountLabel(userId),
          numberLabel: "Fluxos sem número / arquivados", connected: false,
          flows: unassigned.map((f: any) => ({ id: f.id, name: f.name, is_active: !!f.is_active, created_at: f.created_at, archived_from_label: f.archived_from_label })),
        });
      }
      sources.sort((a, b) => `${a.accountLabel}${a.numberLabel}`.localeCompare(`${b.accountLabel}${b.numberLabel}`, "pt-BR"));
      const targets = numbers.filter((n: any) => n.meta_access_token && n.meta_phone_number_id).map((n: any) => ({
        id: n.id, userId: n.user_id, accountLabel: accountLabel(n.user_id), numberLabel: numberLabel(n),
      })).sort((a, b) => `${a.accountLabel}${a.numberLabel}`.localeCompare(`${b.accountLabel}${b.numberLabel}`, "pt-BR"));
      return json({ success: true, sources, targets });
    }

    if (action === "copy_flows_between_numbers") {
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const flowIds = Array.isArray(body.flowIds)
        ? Array.from(new Set(body.flowIds.filter((id: unknown) => typeof id === "string" && uuidPattern.test(id)))) as string[]
        : [];
      const targetNumberId = typeof body.targetNumberId === "string" ? body.targetNumberId : "";
      if (!flowIds.length || flowIds.length > 100 || !uuidPattern.test(targetNumberId)) {
        return json({ success: false, error: "Selecione de 1 a 100 fluxos e um número de destino válido" }, 400);
      }
      const { data, error } = await supabase.rpc("crm_admin_copy_flows_between_numbers", {
        p_flow_ids: flowIds,
        p_target_number_id: targetNumberId,
      });
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true, copied: Number(data?.copied || 0), flowIds: data?.flow_ids || [] });
    }

    // ===== Travar / destravar o acesso de um cadastro =====
    // ===== Redefinir o Google Authenticator de um cadastro =====
    // Só chega aqui quem entrou no Admin Central com senha + autenticador.
    // Apaga o autenticador e todas as liberações abertas: o cliente configura
    // um novo (QR Code) na próxima vez que ativar uma área protegida.
    if (action === "reset_user_two_factor") {
      const { userId } = body as any;
      if (typeof userId !== "string" || !/^[0-9a-f-]{36}$/i.test(userId)) {
        return json({ success: false, error: "userId obrigatório" });
      }
      const { data, error } = await supabase.rpc("crm_user_totp_reset", { p_user_id: userId });
      if (error) {
        console.error("[reset_user_two_factor] falhou:", error.message);
        return json({ success: false, error: "Não foi possível redefinir o autenticador. Atualize o servidor e tente de novo." });
      }
      return json({ success: true, had_authenticator: data === true });
    }

    if (action === "lock_user" || action === "unlock_user") {
      const { userId, reason } = body as any;
      if (typeof userId !== "string" || !userId) {
        return json({ success: false, error: "userId obrigatório" });
      }

      const locking = action === "lock_user";
      const cleanReason = typeof reason === "string" ? reason.trim().slice(0, 500) : "";

      const payload = locking
        ? {
            access_locked: true,
            access_lock_reason: cleanReason || "Pendência com a administração",
            access_locked_at: new Date().toISOString(),
          }
        : { access_locked: false, access_lock_reason: null, access_locked_at: null };

      const { error: lockError } = await supabase
        .from("crm_profiles")
        .update(payload)
        .eq("user_id", userId);

      if (lockError) {
        console.error(`[${action}] falhou:`, lockError.message);
        return json({ success: false, error: "Não foi possível atualizar o travamento" });
      }

      return json({ success: true, locked: locking });
    }



    if (action === "user_insights") {
      const { userId } = body as any;
      if (!userId) return json({ success: false, error: "userId obrigatório" });

      // Total messages
      const { count: totalReceived } = await supabase
        .from("crm_messages")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("direction", "inbound");

      const { count: totalSent } = await supabase
        .from("crm_messages")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("direction", "outbound");

      const { count: totalContacts } = await supabase
        .from("crm_contacts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId);

      // Paid conversations: somente as mensagens onde a própria Meta marcou
      // pricing.billable = true no status retornado. Conversas dentro da janela
      // de 24h (free_customer_service) NÃO são cobradas e devem ficar fora.
      const { data: outboundMsgs } = await supabase
        .from("crm_messages")
        .select("contact_id, created_at, metadata")
        .eq("user_id", userId)
        .eq("direction", "outbound")
        .order("created_at", { ascending: true })
        .limit(50000);

      let paidConversations = 0;
      const seenConvKey = new Set<string>();
      for (const m of outboundMsgs || []) {
        const meta: any = (m as any).metadata || {};
        const src = meta.source;
        if (src === "echo_mobile_app" || src === "meta_webhook_echo") continue;

        const pricing = meta.last_meta_status?.pricing || meta.pricing;
        // Sem pricing confirmado pela Meta, não contamos como cobrada.
        if (!pricing) continue;
        // Meta envia billable=false para free_customer_service / free_entry_point.
        const isBillable =
          pricing.billable === true ||
          (pricing.category && pricing.category !== "service" && pricing.category !== "free_customer_service" && pricing.category !== "referral_conversion");
        if (!isBillable) continue;

        // Deduplica por contato + categoria + dia (1 conversa cobrada por janela)
        const day = new Date((m as any).created_at).toISOString().slice(0, 10);
        const key = `${(m as any).contact_id}-${pricing.category || "x"}-${day}`;
        if (seenConvKey.has(key)) continue;
        seenConvKey.add(key);
        paidConversations++;
      }

      return json({
        success: true,
        insights: {
          totalReceived: totalReceived || 0,
          totalSent: totalSent || 0,
          totalContacts: totalContacts || 0,
          paidConversations,
        },
      });
    }

    if (action === "set_password") {
      const { userId, newPassword } = body as any;
      const pwd = typeof newPassword === "string" ? newPassword.trim() : "";
      if (!userId || pwd.length < 6) {
        return json({ success: false, error: "Senha inválida (mínimo 6 caracteres)" });
      }

      // Porquê da ordem invertida: em instalações self-hosted o SDK admin às
      // vezes fica pendurado no proxy interno por dezenas de segundos. O painel
      // abortava por tempo limite e mostrava "não confirmada" mesmo com a senha
      // já trocada. A chamada REST direta ao GoTrue responde em milissegundos,
      // então ela vira a 1ª tentativa — com tempo limite próprio.
      const base = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
      let restError: string | null = null;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        let res: Response;
        try {
          res = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              apikey: key,
              Authorization: `Bearer ${key}`,
            },
            body: JSON.stringify({ password: pwd }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        const raw = await res.text();
        if (res.ok) {
          // Senha definida pelo suporte libera o cadastro sem depender do e-mail.
          await supabase.from("crm_password_reset_requirements").delete().eq("user_id", userId);
          return json({ success: true });
        }

        let detail = raw;
        try {
          const parsed = JSON.parse(raw);
          detail = parsed?.msg || parsed?.message || parsed?.error_description || raw;
        } catch { /* mantém texto cru */ }
        restError = detail || `HTTP ${res.status}`;
        console.error("[set_password] GoTrue falhou:", res.status, restError);
      } catch (e: any) {
        restError = e?.name === "AbortError" ? "GoTrue não respondeu em 8s" : (e?.message || "Falha no GoTrue");
        console.error("[set_password] GoTrue indisponível:", restError);
      }

      // 2ª tentativa: SDK admin, apenas se o caminho direto falhou.
      try {
        const { error } = await supabase.auth.admin.updateUserById(userId, { password: pwd });
        if (!error) {
          await supabase.from("crm_password_reset_requirements").delete().eq("user_id", userId);
          return json({ success: true });
        }
        console.error("[set_password] SDK falhou:", error.message);
        return json({
          success: false,
          error: `Não foi possível trocar a senha: ${error.message || restError}`,
        });
      } catch (e: any) {
        return json({
          success: false,
          error: `Não foi possível trocar a senha: ${e?.message || restError || "erro desconhecido"}`,
        });
      }
    }

    if (action === "impersonate") {
      const { userId } = body as any;
      if (!userId) return json({ success: false, error: "userId obrigatório" });

      const { data: userData, error: userErr } = await supabase.auth.admin.getUserById(userId);
      if (userErr || !userData?.user?.email) {
        return json({ success: false, error: "Usuário não encontrado" });
      }
      // O acesso administrativo deve sempre abrir no domínio oficial, nunca no
      // domínio da prévia ou no link intermediário do provedor de autenticação.
      const APP_BASE_URL = "https://zapmro.com.br";
      const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
        type: "magiclink",
        email: userData.user.email,
        options: { redirectTo: `${APP_BASE_URL}/crm` },
      });
      if (linkErr) throw linkErr;

      // Enviamos o hash de uso único ao próprio /crm. O AccessGate valida esse
      // token antes de verificar a sessão, evitando retorno indevido a /vendas.
      const props = (linkData as any)?.properties || {};
      const tokenHash = props.hashed_token;
      if (!tokenHash) {
        return json({ success: false, error: "Não foi possível gerar o acesso" }, 500);
      }

      const url = `${APP_BASE_URL}/crm?admin_token=${encodeURIComponent(tokenHash)}`;

      return json({ success: true, url, email: userData.user.email });
    }

    if (action === "send_reset_email" || action === "send_access_reminder") {
      const { email, userId: uidRaw } = body as any;
      if (!email && !uidRaw) return json({ success: false, error: "Email obrigatório" });

      // Find user
      let targetUser: any = null;
      if (uidRaw) {
        const { data } = await supabase.auth.admin.getUserById(uidRaw);
        targetUser = data?.user || null;
      }
      if (!targetUser && email) {
        let page = 1;
        const target = String(email).toLowerCase();
        while (true) {
          const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
          if (error) throw error;
          const found = (data.users || []).find((u: any) => (u.email || "").toLowerCase() === target);
          if (found) { targetUser = found; break; }
          if (!data.users?.length || data.users.length < 1000) break;
          page++;
        }
      }
      if (!targetUser) return json({ success: false, error: "Usuário não encontrado" });

      // Generate a new temporary password
      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
      let tempPwd = "";
      for (let i = 0; i < 10; i++) tempPwd += chars[Math.floor(Math.random() * chars.length)];
      tempPwd += "@1";

      const { error: updErr } = await supabase.auth.admin.updateUserById(targetUser.id, { password: tempPwd });
      if (updErr) throw updErr;
      await supabase.from("crm_password_reset_requirements").delete().eq("user_id", targetUser.id);

      const fullName =
        targetUser.user_metadata?.full_name ||
        targetUser.user_metadata?.name ||
        (targetUser.email || "").split("@")[0];

      // A senha já está trocada (parte crítica). O e-mail segue em segundo plano.
      background("send_access_reminder", () =>
        sendCrmAccessReminderEmail({
          to: targetUser.email,
          fullName,
          password: tempPwd,
        })
      );
      return json({ success: true, emailQueued: true });
    }

    if (action === "delete_user") {
      const { userId } = body as any;
      if (!userId) return json({ success: false, error: "userId obrigatório" });

      // Clean ALL dependent data first (FK to auth.users would block delete)
      const tables = [
        "crm_webhook_delivery_logs",
        "crm_webhooks",
        "crm_scheduled_messages",
        "crm_flow_executions",
        "crm_flow_steps",
        "crm_flows",
        "crm_broadcasts",
        "crm_activities",
        "crm_messages",
        "crm_metrics",
        "crm_statuses",
        "crm_templates",
        "crm_google_tokens",
        "crm_google_accounts",
        "crm_access_logs",
        "crm_contacts",
        "crm_settings",
        "crm_profiles",
        "mro_images",
        "mro_schedules",
        "mro_strategies",
        "mro_profiles",
        "user_roles",
      ];
      for (const t of tables) {
        const { error: delErr } = await supabase.from(t).delete().eq("user_id", userId);
        if (delErr) console.warn(`[delete_user] cleanup ${t}:`, delErr.message);
      }

      const { error } = await supabase.auth.admin.deleteUser(userId);
      if (error) {
        console.error("[delete_user] auth.admin.deleteUser failed:", error);
        return json({
          success: false,
          error: `Falha ao excluir usuário: ${error.message}`,
        }, 500);
      }
      return json({ success: true });
    }

    if (action === "disconnect_whatsapp") {
      const { userId } = body as any;
      if (!userId) return json({ success: false, error: "userId obrigatório" });
      const { data: settings, error: settingsError } = await supabase
        .from("crm_settings")
        .select("meta_phone_number_id")
        .eq("user_id", userId)
        .maybeSingle();
      if (settingsError) throw settingsError;

      const phoneId = settings?.meta_phone_number_id;
      const { data: number, error: numberError } = phoneId
        ? await supabase
            .from("crm_whatsapp_numbers")
            .select("id")
            .eq("user_id", userId)
            .eq("meta_phone_number_id", phoneId)
            .maybeSingle()
        : { data: null, error: null };
      if (numberError) throw numberError;

      if (number?.id) {
        const { data, error } = await supabase.rpc("crm_disconnect_whatsapp_number", {
          p_number_id: number.id,
          p_user_id: userId,
        });
        if (error) throw error;
        console.log("[disconnect_whatsapp] caixa preservada e credenciais removidas", { userId, numberId: number.id });
        return json({ success: true, result: data });
      }

      const { error } = await supabase.from("crm_settings").update({
        meta_access_token: null,
        meta_phone_number_id: null,
        meta_waba_id: null,
        meta_app_id: null,
        meta_app_secret: null,
        meta_display_phone_number: null,
        meta_verified_name: null,
      }).eq("user_id", userId);
      if (error) throw error;
      return json({ success: true, result: { remaining: 0 } });
    }

    /* ===================== Multi WhatsApp por cadastro ===================== */

    if (action === "list_user_numbers") {
      const { userId } = body as any;
      if (!userId) return json({ success: false, error: "userId obrigatório" });

      const { data: profile } = await supabase
        .from("crm_profiles")
        .select("max_whatsapp_numbers")
        .eq("user_id", userId)
        .maybeSingle();

      const { data: numbers, error } = await supabase
        .from("crm_whatsapp_numbers")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: true });
      if (error) return json({ success: false, error: error.message });

      return json({
        success: true,
        maxNumbers: Number((profile as any)?.max_whatsapp_numbers ?? 1) || 1,
        numbers: numbers || [],
      });
    }

    if (action === "set_max_numbers") {
      const { userId, maxNumbers } = body as any;
      if (!userId) return json({ success: false, error: "userId obrigatório" });
      const value = Math.max(1, Math.min(20, Number(maxNumbers) || 1));

      const { data: existing } = await supabase
        .from("crm_profiles")
        .select("user_id")
        .eq("user_id", userId)
        .maybeSingle();

      const { error } = existing
        ? await supabase
            .from("crm_profiles")
            .update({ max_whatsapp_numbers: value })
            .eq("user_id", userId)
        : await supabase
            .from("crm_profiles")
            .insert({ user_id: userId, max_whatsapp_numbers: value });

      if (error) return json({ success: false, error: error.message });
      return json({ success: true, maxNumbers: value });
    }

    if (action === "update_user_number") {
      const { numberId, label, accessPin } = body as any;
      if (!numberId) return json({ success: false, error: "numberId obrigatório" });
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (label !== undefined) patch.label = label || null;
      if (accessPin !== undefined) {
        patch.access_pin = accessPin && String(accessPin).trim() ? String(accessPin).trim() : null;
      }
      const { error } = await supabase
        .from("crm_whatsapp_numbers")
        .update(patch)
        .eq("id", numberId);
      if (error) return json({ success: false, error: error.message });
      return json({ success: true });
    }

    if (action === "delete_user_number") {
      const { numberId, userId } = body as any;
      if (!numberId || !userId) {
        return json({ success: false, error: "numberId e userId são obrigatórios" });
      }
      const { data, error } = await supabase.rpc("crm_admin_delete_whatsapp_number", {
        p_number_id: numberId,
        p_user_id: userId,
      });
      if (error) return json({ success: false, error: error.message });
      console.log("[delete_user_number] caixa removida com segurança", { userId, numberId });
      return json({ success: true, result: data });
    }

    if (action === "list_announcements") {
      const { data, error } = await supabase
        .from("admin_announcements")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return json({ success: true, announcements: data || [] });
    }

    if (action === "create_announcement") {
      const { title, message, frequency, start_date, end_date, active } = body as any;
      if (!title || !message) return json({ success: false, error: "Título e mensagem são obrigatórios" });
      const { data, error } = await supabase.from("admin_announcements").insert({
        title,
        message,
        frequency: frequency || "once",
        start_date: start_date || null,
        end_date: end_date || null,
        active: active !== false,
      }).select().single();
      if (error) throw error;
      return json({ success: true, announcement: data });
    }

    if (action === "update_announcement") {
      const { id, ...rest } = body as any;
      if (!id) return json({ success: false, error: "id obrigatório" });
      const patch: any = {};
      for (const k of ["title","message","frequency","start_date","end_date","active"]) {
        if (k in rest) patch[k] = rest[k];
      }
      const { error } = await supabase.from("admin_announcements").update(patch).eq("id", id);
      if (error) throw error;
      return json({ success: true });
    }

    if (action === "delete_announcement") {
      const { id } = body as any;
      if (!id) return json({ success: false, error: "id obrigatório" });
      const { error } = await supabase.from("admin_announcements").delete().eq("id", id);
      if (error) throw error;
      return json({ success: true });
    }

    if (action === "list_sales_orders") {
      // Auto-expire stale pendings
      await supabase
        .from("crm_sales_orders")
        .update({ status: "expired" })
        .eq("status", "pending")
        .lt("expires_at", new Date().toISOString());

      const { data, error } = await supabase
        .from("crm_sales_orders")
        .select("id, full_name, email, whatsapp, plan, plan_label, amount, nsu_order, infinitepay_link, status, expires_at, paid_at, created_at")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return json({ success: true, orders: data || [] });
    }

    if (action === "delete_sales_order") {
      const { id } = body as any;
      if (!id) return json({ success: false, error: "id obrigatório" });
      const { error } = await supabase.from("crm_sales_orders").delete().eq("id", id);
      if (error) throw error;
      return json({ success: true });
    }

    if (action === "approve_sales_order") {
      const { id, plan } = body as any;
      if (!id) return json({ success: false, error: "id obrigatório" });
      const PLANS: Record<string, { label: string; amount: number; days: number }> = {
        mensal: { label: "Plano Mensal", amount: 137, days: 30 },
        semestral: { label: "Plano 6 Meses", amount: 397, days: 180 },
        anual: { label: "Plano Anual (1 ano)", amount: 597, days: 365 },
      };
      const upd: any = {
        status: "approved",
        paid_at: new Date().toISOString(),
      };
      if (plan && PLANS[plan]) {
        upd.plan = plan;
        upd.plan_label = PLANS[plan].label;
        upd.amount = PLANS[plan].amount;
      }
      const { error } = await supabase.from("crm_sales_orders").update(upd).eq("id", id);
      if (error) return json({ success: false, error: `Falha ao aprovar o pedido: ${error.message}` });

      // Liberação do acesso é crítica: fica no caminho da resposta.
      const { data: order } = await supabase
        .from("crm_sales_orders")
        .select("email, full_name, plan_label, plan, amount")
        .eq("id", id).maybeSingle();

      let accessGranted = false;
      if (order?.email) {
        const days = PLANS[order.plan]?.days ?? 30;
        const { error: grantErr } = await supabase.rpc("grant_crm_access", {
          p_email: order.email,
          p_plan: order.plan,
          p_days: days,
        });
        if (grantErr) console.error("[approve_sales_order] grant_crm_access error:", grantErr);
        else accessGranted = true;

        // E-mail de boas-vindas em segundo plano: não atrasa a confirmação.
        background("approve_sales_order", () =>
          sendCrmSalesApprovedEmail({
            to: order.email,
            fullName: order.full_name,
            planLabel: order.plan_label || order.plan,
            amount: Number(order.amount) || 0,
          })
        );
      }
      return json({ success: true, status: "approved", accessGranted, emailQueued: !!order?.email });
    }

    if (action === "migrate_sales_order_plan") {
      const { id, plan } = body as any;
      if (!id || !plan) return json({ success: false, error: "id e plan obrigatórios" });
      const PLANS: Record<string, { label: string; amount: number }> = {
        mensal: { label: "Plano Mensal", amount: 137 },
        semestral: { label: "Plano 6 Meses", amount: 397 },
        anual: { label: "Plano Anual (1 ano)", amount: 597 },
      };
      if (!PLANS[plan]) return json({ success: false, error: "Plano inválido" });
      const { error } = await supabase.from("crm_sales_orders").update({
        plan,
        plan_label: PLANS[plan].label,
        amount: PLANS[plan].amount,
      }).eq("id", id);
      if (error) throw error;
      return json({ success: true });
    }

    if (action === "reload_clients") {
      const target = typeof (body as any).userId === "string" && (body as any).userId ? (body as any).userId : null;
      const { error } = await supabase
        .from("crm_client_reload_signals")
        .insert({ target_user_id: target, reason: target ? "admin_reload_user" : "admin_reload_all" });
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "list_trials") {
      const freeTrialEnabled = await isFreeTrialEnabled(supabase);
      // Fetch all auth users (paginated)
      const allUsers: any[] = [];
      let page = 1;
      while (true) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        allUsers.push(...(data.users || []));
        if (!data.users || data.users.length < 1000) break;
        page++;
        if (page > 20) break;
      }
      const userIds = allUsers.map((u) => u.id);
      const profiles = await loadAll("crm_profiles", "user_id, full_name, whatsapp_number, trial_ends_at, access_until, is_paid, plan, created_at");
      const pMap = new Map((profiles || []).map((p: any) => [p.user_id, p]));
      const settings = await loadAll("crm_settings", "user_id, meta_phone_number_id, meta_display_phone_number, meta_verified_name, meta_access_token, meta_waba_id, updated_at, created_at");
      const trialNumbersMap = await loadNumbersMap();
      const sMap = new Map(
        (settings || []).map((s: any) => [s.user_id, s])
      );
      const backfills: { user_id: string; trial_ends_at: string }[] = [];
      for (const u of allUsers) {
        const p: any = pMap.get(u.id) || {};
        const s: any = sMap.get(u.id);
        const connected = !!(s && s.meta_phone_number_id && s.meta_access_token) ||
          (trialNumbersMap.get(u.id) || []).some((n) => n.connected);
        const nowMs = Date.now();
        const accessUntilMs = p.access_until ? new Date(p.access_until).getTime() : 0;
        const isPaidActive = !!p.is_paid && accessUntilMs > nowMs;
        if (freeTrialEnabled && connected && !p.trial_ends_at && !isPaidActive) {
          const base = s?.updated_at ? new Date(s.updated_at).getTime() : nowMs;
          const trialEnds = new Date(base + 2 * 86400000).toISOString();
          backfills.push({ user_id: u.id, trial_ends_at: trialEnds });
          // atualiza mapa local para refletir imediatamente
          pMap.set(u.id, { ...p, trial_ends_at: trialEnds });
        }
      }
      if (backfills.length) {
        await Promise.all(
          backfills.map((b) =>
            supabase
              .from("crm_profiles")
              .upsert(
                { user_id: b.user_id, trial_ends_at: b.trial_ends_at },
                { onConflict: "user_id" }
              )
          )
        );
      }
      const now = Date.now();
      const trials = allUsers.map((u) => {
        const p: any = pMap.get(u.id) || {};
        const s: any = sMap.get(u.id);
        let numbers = trialNumbersMap.get(u.id) || [];
        const legacyConnected = !!(s && s.meta_phone_number_id && s.meta_access_token);
        if (numbers.length === 0 && s && (s.meta_phone_number_id || s.meta_display_phone_number)) {
          numbers = [{ id: null, label: "WhatsApp principal", phone: s.meta_display_phone_number || null, name: s.meta_verified_name || null, connected: legacyConnected }];
        }
        const connected = legacyConnected || numbers.some((n) => n.connected);
        const trialEnds = p.trial_ends_at ? new Date(p.trial_ends_at).getTime() : null;
        const accessUntil = p.access_until ? new Date(p.access_until).getTime() : null;
        const isPaid = !!p.is_paid && accessUntil && accessUntil > now;
        const trialActive = freeTrialEnabled && !isPaid && trialEnds && trialEnds > now;
        const trialExpired = !isPaid && ((!freeTrialEnabled && connected) || (trialEnds && trialEnds <= now));
        let status: string;
        if (isPaid) status = "paid";
        else if (trialActive) status = "trial_active";
        else if (trialExpired) status = "trial_expired";
        else status = "no_trial";
        const msLeft = trialActive ? trialEnds! - now : 0;
        return {
          id: u.id,
          email: u.email,
          created_at: u.created_at,
          full_name: p.full_name || null,
          whatsapp_number: p.whatsapp_number || null,
          trial_ends_at: p.trial_ends_at || null,
          access_until: p.access_until || null,
          is_paid: !!p.is_paid,
          plan: p.plan || null,
          status,
          hours_left: Math.max(0, Math.floor(msLeft / 3600000)),
          whatsapp_connected: connected,
          numbers,
        };
      });
      trials.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      adminLog.push(`auth.users: ${allUsers.length}`, `conectados: ${trials.filter((t) => t.whatsapp_connected).length}`);
      console.log("[ADMIN] list_trials", adminLog.join(" | "));
      return json({ success: true, trials, debug: adminLog });
    }

    if (action === "grant_access") {
      const { email, plan, days, resetPassword, fromTrialStart } = body as any;
      if (!email || !plan) return json({ success: false, error: "email e plan obrigatórios" });
      const PLANS: Record<string, { label: string; amount: number; days: number }> = {
        mensal: { label: "Plano Mensal", amount: 97, days: 30 },
        semestral: { label: "Plano 6 Meses", amount: 397, days: 180 },
        anual: { label: "Plano Anual (1 ano)", amount: 597, days: 365 },
      };
      if (!PLANS[plan]) return json({ success: false, error: "Plano inválido" });
      const d = Number(days) || PLANS[plan].days;
      const cleanEmailGrant = String(email).trim().toLowerCase();
      const { data: ok, error } = await supabase.rpc("grant_crm_access", {
        p_email: cleanEmailGrant,
        p_plan: plan,
        p_days: d,
      });
      if (error) {
        console.error("[grant_access] rpc error:", error);
        return json({ success: false, error: `Falha ao liberar acesso: ${error.message}` });
      }
      if (ok === false) {
        return json({
          success: false,
          error: `Nenhuma conta cadastrada com o e-mail ${cleanEmailGrant}. Confira o e-mail usado no cadastro.`,
        });
      }


      // Localiza o usuário para pegar nome, data de expiração e (opcionalmente)
      // gerar uma senha temporária que vai junto no email de liberação.
      let grantUserId: string | null = null;
      let grantFullName = "";
      let grantAccessUntil: string | undefined;
      let grantPassword: string | undefined;
      try {
        let page = 1;
        while (!grantUserId && page <= 20) {
          const { data } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
          const found = (data?.users || []).find(
            (u: any) => (u.email || "").toLowerCase() === cleanEmailGrant
          );
          if (found) grantUserId = found.id;
          if (!data?.users || data.users.length < 1000) break;
          page++;
        }
        if (grantUserId) {
          const { data: prof } = await supabase
            .from("crm_profiles")
            .select("full_name, access_until")
            .eq("user_id", grantUserId)
            .maybeSingle();
          grantFullName = prof?.full_name || "";
          grantAccessUntil = prof?.access_until || undefined;

          // Personalizado: o prazo é exato a partir do início do teste e
          // substitui (nunca soma) o vencimento anterior.
          if (fromTrialStart === true && Number(days) > 0) {
            const { data: p2 } = await supabase
              .from("crm_profiles")
              .select("created_at, trial_ends_at")
              .eq("user_id", grantUserId)
              .maybeSingle();
            const start = p2?.created_at
              ? new Date(p2.created_at)
              : p2?.trial_ends_at
                ? new Date(new Date(p2.trial_ends_at).getTime() - 2 * 86400000)
                : new Date();
            const fixedUntil = new Date(start.getTime() + Number(days) * 86400000).toISOString();
            const { error: fixErr } = await supabase
              .from("crm_profiles")
              .update({ access_until: fixedUntil })
              .eq("user_id", grantUserId);
            if (fixErr) console.error("[grant_access] fixed days error:", fixErr);
            else grantAccessUntil = fixedUntil;
          }

          // Porquê: liberar plano NÃO deve mexer na senha do cliente. Antes o
          // padrão era resetar (`!== false`), então quem já tinha cadastro
          // perdia o acesso ao ativar o plano. Agora só reseta se o painel
          // pedir explicitamente `resetPassword: true`.
          if (resetPassword === true) {
            grantPassword = `Zap${Math.random().toString(36).slice(2, 8)}${Math.floor(
              10 + Math.random() * 89
            )}`;
            const { error: pwErr } = await supabase.auth.admin.updateUserById(grantUserId, {
              password: grantPassword,
            });
            if (pwErr) {
              console.error("[grant_access] password reset error:", pwErr);
              grantPassword = undefined;
            }
          }
        }
      } catch (e) {
        console.error("[grant_access] lookup error:", e);
      }

      // Acesso já liberado no banco — o e-mail vai em segundo plano para que o
      // painel confirme a liberação na hora.
      background("grant_access", () =>
        sendCrmSalesApprovedEmail({
          to: cleanEmailGrant,
          fullName: grantFullName,
          planLabel: PLANS[plan].label,
          amount: PLANS[plan].amount,
          days: d,
          accessUntil: grantAccessUntil,
          password: grantPassword,
        })
      );
      return json({
        success: true,
        accessUntil: grantAccessUntil ?? null,
        plan,
        days: d,
        emailQueued: true,
      });
    }

    if (action === "cancel_access") {
      const { email } = body as any;
      if (!email) return json({ success: false, error: "email obrigatório" });
      const cleanEmail = String(email).trim().toLowerCase();

      // Localiza o usuário pelo email (paginado)
      let targetId: string | null = null;
      let page = 1;
      while (!targetId) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        const found = (data.users || []).find(
          (u: any) => (u.email || "").toLowerCase() === cleanEmail
        );
        if (found) targetId = found.id;
        if (!data.users || data.users.length < 1000) break;
        page++;
        if (page > 20) break;
      }
      if (!targetId) return json({ success: false, error: "Usuário não encontrado" });

      const nowIso = new Date().toISOString();
      // Cancela o plano: acesso expirado imediatamente e teste também encerrado,
      // então o CRM mostra o popup de bloqueio pedindo pagamento.
      // Nada é desconectado — a conexão do WhatsApp permanece intacta.
      const { error } = await supabase
        .from("crm_profiles")
        .upsert(
          {
            user_id: targetId,
            is_paid: false,
            plan: null,
            access_until: nowIso,
            trial_ends_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: "user_id" }
        );
      if (error) throw error;
      return json({ success: true });
    }

    if (action === "resend_access_email") {

      const { email } = body as any;
      if (!email) return json({ success: false, error: "email obrigatório" });
      const cleanEmail = String(email).trim().toLowerCase();

      // Latest sales order for this email (to reuse plan/label/link)
      const { data: order } = await supabase
        .from("crm_sales_orders")
        .select("full_name, plan, plan_label, amount, status, infinitepay_link")
        .eq("email", cleanEmail)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      // Profile to know if user is already paid
      const { data: authUser } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const found = (authUser?.users || []).find(
        (u: any) => (u.email || "").toLowerCase() === cleanEmail
      );
      let isPaid = false;
      let fullName = order?.full_name || "";
      if (found) {
        const { data: prof } = await supabase
          .from("crm_profiles")
          .select("full_name, is_paid, access_until, plan")
          .eq("user_id", found.id)
          .maybeSingle();
        if (prof) {
          fullName = fullName || prof.full_name || "";
          const accessUntil = prof.access_until ? new Date(prof.access_until).getTime() : 0;
          isPaid = !!prof.is_paid && accessUntil > Date.now();
        }
      }

      // Envio em segundo plano: o painel confirma o reenvio sem esperar o provedor.
      background("resend_access_email", async () => {
        if (isPaid || order?.status === "approved") {
          await sendCrmSalesApprovedEmail({
            to: cleanEmail,
            fullName,
            planLabel: order?.plan_label || "Plano ZapMRO CRM",
            amount: Number(order?.amount) || 0,
          });
        } else if (order?.infinitepay_link) {
          await sendCrmSalesRegisteredEmail({
            to: cleanEmail,
            fullName,
            planLabel: order?.plan_label || "Plano ZapMRO CRM",
            amount: Number(order?.amount) || 0,
            password: "(a senha que você criou no cadastro — use 'Esqueci minha senha' no login se precisar redefinir)",
            paymentLink: order.infinitepay_link,
          });
        } else {
          // No order info — fall back to the approved-style access email
          await sendCrmSalesApprovedEmail({
            to: cleanEmail,
            fullName,
            planLabel: "Plano ZapMRO CRM",
            amount: 0,
          });
        }
      });
      return json({ success: true, emailQueued: true });
    }

    return json({ success: false, error: `Ação inválida: ${action}` });
  } catch (e: any) {
    console.error("[crm-central-admin] error:", e);
    return json({ success: false, error: e.message || "Erro interno" }, 500);
  }
});


// Coloca o vídeo do site na fila HLS (migração 149). Best-effort: sem a
// tabela, o MP4 continua tocando normalmente.
// deno-lint-ignore no-explicit-any
async function queueSiteVideoTranscode(supabase: any, key: string, sourceUrl: string) {
  const { error } = await supabase.from("sales_video_transcodes")
    .upsert({ video_key: key, source_url: sourceUrl, updated_at: new Date().toISOString() });
  if (error) console.warn("[crm-central-admin] fila HLS indisponível:", error.message);
}
