import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { z } from "https://esm.sh/zod@3.25.76";
import { revokeUserSessions, setUserPassword } from "../_shared/password-reset.ts";
import { hashResetToken, isResetTokenFormat, maskEmail, validateNewPassword } from "../_shared/password-reset-rules.ts";
import { deliverPasswordResetLink, type PasswordResetClaim } from "../_shared/password-reset-delivery.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const BodySchema = z.object({
  action: z.enum(["status", "request_link", "check_token", "reset_with_token"]),
  email: z.string().trim().email().max(255).optional(),
  token: z.string().max(128).optional(),
  newPassword: z.string().max(128).optional(),
});

const INVALID_LINK = "Este link não é válido ou já foi usado. Peça um novo link na tela de entrada.";

/** Reserva (com intervalo mínimo) e envia o link; nunca revela se o cadastro existe. */
async function sendLinkIfPending(supabase: any, args: { userId?: string; email?: string }): Promise<boolean> {
  const { data, error } = await supabase.rpc("crm_password_reset_claim_resend", {
    p_user_id: args.userId ?? null,
    p_email: args.userId ? null : args.email ?? null,
  });
  if (error) {
    console.error("[PASSWORD-RESET] Falha ao reservar reenvio:", error.message);
    return false;
  }
  const claim = (Array.isArray(data) ? data[0] : data) as PasswordResetClaim | undefined;
  if (!claim?.user_id) return false;
  try {
    await deliverPasswordResetLink(supabase, claim);
    return true;
  } catch (deliverError) {
    console.error("[PASSWORD-RESET] Falha ao enviar link:", (deliverError as Error).message);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido" }, 405);

  try {
    const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ success: false, error: "Dados inválidos." }, 400);
    const { action } = parsed.data;

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    // ---- Pedido de link pela tela de entrada (sem sessão). Resposta sempre igual.
    if (action === "request_link") {
      if (!parsed.data.email) return json({ success: false, error: "Informe seu e-mail." }, 400);
      await sendLinkIfPending(supabase, { email: parsed.data.email });
      return json({ success: true });
    }

    // ---- Ações do link recebido por e-mail: quem autentica é o próprio link.
    if (action === "check_token" || action === "reset_with_token") {
      if (!isResetTokenFormat(parsed.data.token)) return json({ success: false, valid: false, error: INVALID_LINK }, 400);
      const tokenHash = await hashResetToken(parsed.data.token);
      const { data: row, error: rowError } = await supabase
        .from("crm_password_reset_requirements")
        .select("user_id, email_token_expires_at")
        .eq("email_token_hash", tokenHash)
        .maybeSingle();
      if (rowError) return json({ success: false, error: "Não foi possível verificar o link. Tente novamente." }, 500);
      if (!row?.user_id) return json({ success: false, valid: false, error: INVALID_LINK }, 400);
      if (!row.email_token_expires_at || new Date(row.email_token_expires_at).getTime() <= Date.now()) {
        return json({ success: false, valid: false, expired: true, error: "Este link venceu. Peça um novo link na tela de entrada." }, 400);
      }
      if (action === "check_token") return json({ success: true, valid: true });

      const validationError = validateNewPassword(parsed.data.newPassword);
      if (validationError) return json({ success: false, error: validationError }, 400);

      try {
        await setUserPassword(row.user_id, parsed.data.newPassword as string);
      } catch (passwordError) {
        console.error("[PASSWORD-RESET] Falha ao gravar senha:", (passwordError as Error).message);
        return json({ success: false, error: "Não foi possível salvar a nova senha. Tente novamente." }, 500);
      }

      const { error: clearError } = await supabase
        .from("crm_password_reset_requirements")
        .delete()
        .eq("user_id", row.user_id)
        .eq("email_token_hash", tokenHash);
      if (clearError) {
        // A senha já mudou: nunca peça outra troca como se nada tivesse acontecido.
        return json({ success: false, passwordChanged: true, error: "Sua senha foi alterada, mas a liberação não foi confirmada. Entre com a senha nova; se o aviso continuar, fale com o suporte." }, 500);
      }

      try {
        await revokeUserSessions(row.user_id);
      } catch (revokeError) {
        console.error("[PASSWORD-RESET] Senha salva; sessões antigas não confirmadas:", (revokeError as Error).message);
      }
      return json({ success: true, passwordChanged: true });
    }

    // ---- status: precisa de sessão.
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "").trim() || "";
    if (!token) return json({ success: false, error: "Entre na sua conta para continuar." }, 401);
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return json({ success: false, error: "Sua sessão expirou. Entre novamente." }, 401);

    const { data: requirement, error: requirementError } = await supabase
      .from("crm_password_reset_requirements")
      .select("requested_at, email_sent_at")
      .eq("user_id", user.id)
      .maybeSingle();
    if (requirementError) return json({ success: false, error: "Não foi possível verificar a segurança da conta." }, 500);
    if (!requirement) return json({ success: true, required: false });

    // Quem entrou antes de o e-mail sair (inclusive com a senha antiga) dispara
    // aqui a invalidação da senha e o envio do link ao dono do e-mail.
    let emailSent = Boolean(requirement.email_sent_at);
    if (!emailSent) emailSent = await sendLinkIfPending(supabase, { userId: user.id });

    return json({ success: true, required: true, emailSent, emailHint: maskEmail(user.email) });
  } catch (error) {
    console.error("[PASSWORD-RESET] Erro:", (error as Error)?.message || error);
    return json({ success: false, error: "Não foi possível concluir. Tente novamente." }, 500);
  }
});
