export const PASSWORD_CHANGE_REQUIRED_CODE = "PASSWORD_CHANGE_REQUIRED";
export const PASSWORD_CHANGE_REQUIRED_MESSAGE = "Por segurança, crie uma nova senha para continuar usando o CRM.";
export { validateNewPassword } from "./password-reset-rules.ts";

export async function isPasswordChangeRequired(supabase: any, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("crm_password_reset_requirements")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    // Uma instalação antiga sem a migração não pode ficar fora do ar. Depois da
    // migração, a exigência passa a valer imediatamente para cada usuário marcado.
    console.error("[PASSWORD-RESET] Falha ao consultar exigência:", error.message);
    return false;
  }
  return Boolean(data?.user_id);
}

/** Grava uma senha direto no serviço de autenticação (sem repetição automática). */
export async function setUserPassword(userId: string, password: string): Promise<void> {
  const env = (globalThis as any).Deno?.env;
  const base = (env?.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const key = env?.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!base || !key) throw new Error("Servidor de autenticação não configurado.");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: "PUT",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(detail || `HTTP ${response.status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** Encerra todas as sessões de um usuário sem alterar seus dados ou conexões. */
export async function revokeUserSessions(userId: string): Promise<void> {
  const env = (globalThis as any).Deno?.env;
  const base = (env?.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const key = env?.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!base || !key) throw new Error("Servidor de autenticação não configurado.");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(userId)}/logout`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "global" }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(detail || `HTTP ${response.status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** Revoga em pequenos grupos para não sobrecarregar o GoTrue da VPS. */
export async function revokeManyUserSessions(userIds: string[]): Promise<{ revoked: number; failed: number }> {
  let revoked = 0;
  let failed = 0;
  for (let offset = 0; offset < userIds.length; offset += 10) {
    const results = await Promise.allSettled(userIds.slice(offset, offset + 10).map(revokeUserSessions));
    for (const result of results) {
      if (result.status === "fulfilled") revoked += 1;
      else {
        failed += 1;
        console.error("[PASSWORD-RESET] Falha ao encerrar sessões:", result.reason?.message || result.reason);
      }
    }
  }
  return { revoked, failed };
}
