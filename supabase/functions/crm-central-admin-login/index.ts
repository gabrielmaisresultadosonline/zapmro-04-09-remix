import { corsHeaders } from "../_shared/cors.ts";
import { ADMIN_NOT_CONFIGURED_MESSAGE, isAdminCentralConfigured, issueAdminCentralSession, verifyAdminCentralPasswordStep } from "../_shared/admin-central-auth.ts";
import { adminCentralLogin, postgresTotpStore } from "../_shared/admin-central-2fa.ts";


type LoginBody = {
  adminEmail?: unknown;
  adminPassword?: unknown;
  /** Código de 6 dígitos do Google Authenticator (segunda etapa). */
  code?: unknown;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ success: false, error: "Método não permitido" }, 405);
  }

  try {
    const body = (await req.json()) as LoginBody;
    if (!isAdminCentralConfigured()) {
      return json({ success: false, error: ADMIN_NOT_CONFIGURED_MESSAGE }, 401);
    }

    // A senha sozinha nunca devolve sessão: só senha + código do autenticador.
    const result = await adminCentralLogin(
      { email: body.adminEmail, password: body.adminPassword, code: body.code },
      {
        checkPassword: verifyAdminCentralPasswordStep,
        issueSession: issueAdminCentralSession,
        store: postgresTotpStore(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""),
        now: () => Date.now(),
      },
    );
    return json(result.body, result.status);
  } catch (error) {
    console.error("[crm-central-admin-login] Invalid request:", error);
    return json({ success: false, error: "Requisição inválida" }, 400);
  }
});