/**
 * Única porta de entrada do /admincentral e das funções administrativas.
 *
 * Porquê: a senha ficava escrita no código (e ia junto para o navegador), então
 * qualquer pessoa podia lê-la. Agora ela existe só no servidor, como hash
 * SHA-256 em ADMIN_CENTRAL_PASSWORD_SHA256 (definido por
 * deploy/trocar-senha-admin.sh). Sem essa variável, NINGUÉM entra.
 */

export type AdminCentralSecret = { email: string; passwordSha256: string };

const HASH_RE = /^[0-9a-f]{64}$/;

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparação em tempo constante (não revela quantos caracteres bateram). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Regra pura: fecha a porta quando o servidor não tem senha configurada. */
export async function checkAdminCredentials(
  given: { email?: unknown; password?: unknown; requireEmail?: boolean },
  secret: Partial<AdminCentralSecret> | null,
): Promise<boolean> {
  const expectedHash = String(secret?.passwordSha256 ?? "").trim().toLowerCase();
  const expectedEmail = String(secret?.email ?? "").trim().toLowerCase();
  if (!HASH_RE.test(expectedHash)) return false;

  const password = typeof given.password === "string" ? given.password : "";
  if (!password || password.length > 256) return false;

  if (given.requireEmail !== false) {
    const email = typeof given.email === "string" ? given.email.trim().toLowerCase() : "";
    if (!expectedEmail || !safeEqual(await sha256Hex(email), await sha256Hex(expectedEmail))) return false;
  }
  return safeEqual(await sha256Hex(password), expectedHash);
}

function env(name: string): string {
  return String((globalThis as any).Deno?.env?.get?.(name) ?? "").trim();
}

export function adminCentralSecret(): AdminCentralSecret {
  return {
    email: env("ADMIN_CENTRAL_EMAIL").toLowerCase(),
    passwordSha256: env("ADMIN_CENTRAL_PASSWORD_SHA256").toLowerCase(),
  };
}

export function isAdminCentralConfigured(): boolean {
  const s = adminCentralSecret();
  return !!s.email && HASH_RE.test(s.passwordSha256);
}

export const ADMIN_NOT_CONFIGURED_MESSAGE =
  "Admin Central bloqueado: a senha ainda não foi definida no servidor. Rode deploy/trocar-senha-admin.sh na VPS.";

/** E-mail + senha (painel). */
export function verifyAdminCentral(email: unknown, password: unknown): Promise<boolean> {
  return checkAdminCredentials({ email, password }, adminCentralSecret());
}

/** Só a senha (scripts de migração que nunca enviaram e-mail). */
export function verifyAdminCentralPassword(password: unknown): Promise<boolean> {
  return checkAdminCredentials({ password, requireEmail: false }, adminCentralSecret());
}
