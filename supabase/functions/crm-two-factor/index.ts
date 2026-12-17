/**
 * Ativação das áreas protegidas do CRM com o Google Authenticator do cadastro.
 * Ver _shared/user-two-factor.ts. Sem pacote externo: sobe na hora.
 */
import { corsHeaders } from "../_shared/cors.ts";
import {
  hasTwoFactorSession,
  serviceRpc,
  TWO_FACTOR_HEADER,
  userTwoFactor,
  userTwoFactorDeps,
} from "../_shared/user-two-factor.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Confere a sessão do CRM direto no serviço de contas. */
async function currentUser(baseUrl: string, serviceKey: string, bearer: string): Promise<{ id: string; email: string } | null> {
  if (!bearer || bearer === serviceKey) return null;
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/auth/v1/user`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${bearer}` },
    });
    if (!response.ok) return null;
    const user = await response.json();
    return typeof user?.id === "string" ? { id: user.id, email: typeof user.email === "string" ? user.email : "" } : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido" }, 405);

  const baseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const user = await currentUser(baseUrl, serviceKey, bearer);
  if (!user) return json({ success: false, error: "Entre no seu cadastro para continuar." }, 401);

  const body = await req.json().catch(() => ({})) as { action?: unknown; code?: unknown };
  const rpc = serviceRpc(baseUrl, serviceKey);

  if (body.action === "check") {
    return json({ success: true, active: await hasTwoFactorSession(rpc, user.id, req.headers.get(TWO_FACTOR_HEADER)) });
  }

  const result = await userTwoFactor({ action: body.action, email: user.email, code: body.code }, userTwoFactorDeps(rpc, user.id));
  return json(result.body, result.status);
});
