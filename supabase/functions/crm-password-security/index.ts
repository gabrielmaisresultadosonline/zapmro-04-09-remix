import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { z } from "https://esm.sh/zod@3.25.76";
import { revokeUserSessions, validateForcedNewPassword } from "../_shared/password-reset.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const BodySchema = z.object({
  action: z.enum(["status", "change_password"]),
  currentPassword: z.string().max(256).optional(),
  newPassword: z.string().max(128).optional(),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido" }, 405);

  try {
    const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ success: false, error: "Dados inválidos." }, 400);

    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "").trim() || "";
    if (!token) return json({ success: false, error: "Entre na sua conta para continuar." }, 401);

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return json({ success: false, error: "Sua sessão expirou. Entre novamente." }, 401);

    const { data: requirement, error: requirementError } = await supabase
      .from("crm_password_reset_requirements")
      .select("requested_at")
      .eq("user_id", user.id)
      .maybeSingle();
    if (requirementError) return json({ success: false, error: "Não foi possível verificar a segurança da conta." }, 500);

    if (parsed.data.action === "status") {
      return json({ success: true, required: Boolean(requirement), requestedAt: requirement?.requested_at || null });
    }

    if (!requirement) return json({ success: true, required: false });
    if (!user.email || !anonKey) return json({ success: false, error: "Servidor de autenticação não configurado." }, 500);

    const currentPassword = parsed.data.currentPassword || "";
    const newPassword = parsed.data.newPassword || "";
    const validationError = validateForcedNewPassword(currentPassword, newPassword);
    if (validationError) return json({ success: false, error: validationError }, 400);
    if (!currentPassword) return json({ success: false, error: "Informe sua senha atual." }, 400);

    // A senha atual é conferida pelo próprio serviço de autenticação. Assim,
    // ninguém libera o cadastro apenas apagando uma marcação no banco.
    const verifier = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: passwordError } = await verifier.auth.signInWithPassword({ email: user.email, password: currentPassword });
    if (passwordError) return json({ success: false, error: "A senha atual não confere." }, 400);

    const base = url.replace(/\/+$/, "");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let updateResponse: Response;
    try {
      updateResponse = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify({ password: newPassword }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!updateResponse.ok) {
      await updateResponse.text().catch(() => "");
      return json({ success: false, error: "Não foi possível salvar a nova senha. Tente novamente." }, 500);
    }

    const { error: clearError } = await supabase
      .from("crm_password_reset_requirements")
      .delete()
      .eq("user_id", user.id);
    if (clearError) {
      // A senha já mudou: nunca peça outra troca como se nada tivesse acontecido.
      return json({ success: false, passwordChanged: true, error: "Sua senha foi alterada, mas a liberação não foi confirmada. Entre novamente com a senha nova." }, 500);
    }

    let sessionsRevoked = true;
    try {
      await revokeUserSessions(user.id);
    } catch (error) {
      sessionsRevoked = false;
      console.error("[PASSWORD-RESET] Senha salva; sessões antigas não confirmadas:", (error as Error).message);
    }
    return json({ success: true, required: false, passwordChanged: true, sessionsRevoked });
  } catch (error) {
    console.error("[PASSWORD-RESET] Erro:", (error as Error)?.message || error);
    return json({ success: false, error: "Não foi possível concluir a troca de senha." }, 500);
  }
});
