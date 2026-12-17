import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { ADMIN_NOT_CONFIGURED_MESSAGE, isAdminCentralConfigured, verifyAdminCentral, verifyAdminCentralPassword } from "../_shared/admin-central-auth.ts";


type LoginBody = {
  adminEmail?: unknown;
  adminPassword?: unknown;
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
    const email = typeof body.adminEmail === "string"
      ? body.adminEmail.trim().toLowerCase()
      : "";
    const password = typeof body.adminPassword === "string"
      ? body.adminPassword
      : "";

    if (!email || !password || email.length > 254 || password.length > 128) {
      return json({ success: false, error: "Credenciais inválidas" }, 401);
    }

    if (!isAdminCentralConfigured()) {
      return json({ success: false, error: ADMIN_NOT_CONFIGURED_MESSAGE }, 401);
    }

    if (!(await verifyAdminCentral(email, password))) {
      return json({ success: false, error: "Credenciais inválidas" }, 401);
    }

    return json({ success: true });
  } catch (error) {
    console.error("[crm-central-admin-login] Invalid request:", error);
    return json({ success: false, error: "Requisição inválida" }, 400);
  }
});