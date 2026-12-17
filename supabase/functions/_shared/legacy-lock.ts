/**
 * Tranca dos módulos antigos (produtos que o site atual não usa mais).
 *
 * Porquê: essas funções vieram do projeto original e continuavam publicadas na
 * VPS aceitando qualquer chamada da internet (ler cadastros, criar acessos,
 * enviar e-mails/WhatsApp, marcar pedidos como pagos). O site atual não chama
 * nenhuma delas, então a regra é negar por padrão: só passa
 *   1) chamada interna do próprio servidor (chave service_role), ou
 *   2) o dono, com o e-mail e a SESSÃO do Admin Central (senha + autenticador) nos cabeçalhos
 *      x-admin-central-email / x-admin-central-password.
 * Para reativar um módulo para o público, ele precisa ganhar autenticação
 * própria; nunca remova esta tranca sem isso.
 */
import { adminCentralSecret, checkAdminSession, type AdminCentralSecret } from "./admin-central-auth.ts";

const JSON_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-admin-central-email, x-admin-central-password",
  "Content-Type": "application/json",
};

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function bearerToken(headers: Headers): string {
  const raw = headers.get("authorization") ?? "";
  return raw.toLowerCase().startsWith("bearer ") ? raw.slice(7).trim() : "";
}

/** Chamada interna: Authorization: Bearer <service_role>. Sem chave configurada, ninguém passa. */
export function isServiceRoleRequest(headers: Headers, serviceRoleKey: string): boolean {
  const key = String(serviceRoleKey ?? "").trim();
  const token = bearerToken(headers);
  return key.length >= 20 && token.length > 0 && safeEqual(token, key);
}

/** Regra pura (testada): quem pode usar um módulo trancado. */
export async function isOperatorRequest(
  headers: Headers,
  config: { serviceRoleKey: string; admin: Partial<AdminCentralSecret> | null },
): Promise<boolean> {
  if (isServiceRoleRequest(headers, config.serviceRoleKey)) return true;
  const email = headers.get("x-admin-central-email");
  // Não é a senha: é a sessão emitida depois da senha + código do autenticador.
  const session = headers.get("x-admin-central-password");
  if (!email || !session) return false;
  return checkAdminSession({ email, token: session }, config.admin, config.serviceRoleKey, Date.now());
}

function env(name: string): string {
  return String((globalThis as any).Deno?.env?.get?.(name) ?? "").trim();
}

/** Só chamadas internas do servidor (tarefas agendadas e funções entre si). */
export function requireServiceRole(req: Request): Response | null {
  if (req.method === "OPTIONS") return null;
  if (isServiceRoleRequest(req.headers, env("SUPABASE_SERVICE_ROLE_KEY"))) return null;
  return new Response(JSON.stringify({ error: "Não autorizado." }), { status: 401, headers: JSON_HEADERS });
}

/**
 * Primeira linha de toda função de módulo antigo:
 *   const locked = await legacyLock(req); if (locked) return locked;
 * Devolve null quando a chamada pode seguir (inclusive o preflight OPTIONS).
 */
export async function legacyLock(req: Request): Promise<Response | null> {
  if (req.method === "OPTIONS") return null;
  const allowed = await isOperatorRequest(req.headers, {
    serviceRoleKey: env("SUPABASE_SERVICE_ROLE_KEY"),
    admin: adminCentralSecret(),
  });
  if (allowed) return null;
  return new Response(
    JSON.stringify({ error: "Módulo desativado. Acesso restrito ao administrador do servidor." }),
    { status: 403, headers: JSON_HEADERS },
  );
}
