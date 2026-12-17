/**
 * Única porta de entrada do /admincentral e das funções administrativas.
 *
 * Porquê: a senha ficava escrita no código (e ia junto para o navegador), então
 * qualquer pessoa podia lê-la. Agora ela existe só no servidor, como hash
 * SHA-256 em ADMIN_CENTRAL_PASSWORD_SHA256 (definido por
 * deploy/trocar-senha-admin.sh). Sem essa variável, NINGUÉM entra.
 *
 * Duas etapas: a senha sozinha NÃO autoriza nenhuma função. Ela só serve, junto
 * com o código do Google Authenticator, para a função de entrada emitir uma
 * sessão assinada (ver admin-central-2fa.ts). verifyAdminCentral e
 * verifyAdminCentralPassword aceitam apenas essa sessão, então qualquer função
 * administrativa — nova ou antiga — fica atrás do autenticador sem precisar
 * lembrar de conferi-lo.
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

// ---------------------------------------------------------------------------
// Sessão do painel (emitida só depois da senha + código do autenticador)
// ---------------------------------------------------------------------------

export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_PREFIX = "acs1";

async function hmacHex(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A chave junta um segredo que só o servidor tem com o hash da senha: trocar a
 * senha derruba todas as sessões, e conhecer a senha não permite forjar uma.
 */
function sessionKey(secret: Partial<AdminCentralSecret> | null, serverKey: string): string | null {
  const hash = String(secret?.passwordSha256 ?? "").trim().toLowerCase();
  const email = String(secret?.email ?? "").trim().toLowerCase();
  const key = String(serverKey ?? "").trim();
  if (!HASH_RE.test(hash) || !email || key.length < 20) return null;
  return `${key}|${hash}`;
}

export async function issueAdminSession(
  secret: Partial<AdminCentralSecret> | null,
  serverKey: string,
  nowMs: number,
  ttlMs = ADMIN_SESSION_TTL_MS,
): Promise<{ token: string; expiresAt: number } | null> {
  const key = sessionKey(secret, serverKey);
  if (!key) return null;
  const expiresAt = nowMs + ttlMs;
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16))).map((b) => b.toString(16).padStart(2, "0")).join("");
  const body = `${SESSION_PREFIX}.${expiresAt}.${nonce}`;
  const email = String(secret?.email ?? "").trim().toLowerCase();
  return { token: `${body}.${await hmacHex(key, `${body}.${email}`)}`, expiresAt };
}

/** Regra pura: só passa uma sessão assinada por este servidor e ainda válida. */
export async function checkAdminSession(
  given: { email?: unknown; token?: unknown; requireEmail?: boolean },
  secret: Partial<AdminCentralSecret> | null,
  serverKey: string,
  nowMs: number,
): Promise<boolean> {
  const key = sessionKey(secret, serverKey);
  if (!key) return false;
  const token = typeof given.token === "string" ? given.token : "";
  if (!token || token.length > 256) return false;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== SESSION_PREFIX) return false;
  const expiresAt = Number(parts[1]);
  if (!/^\d{13}$/.test(parts[1]) || !/^[0-9a-f]{32}$/.test(parts[2])) return false;
  if (!(expiresAt > nowMs) || expiresAt > nowMs + ADMIN_SESSION_TTL_MS + 60_000) return false;

  const expectedEmail = String(secret?.email ?? "").trim().toLowerCase();
  if (given.requireEmail !== false) {
    const email = typeof given.email === "string" ? given.email.trim().toLowerCase() : "";
    if (!safeEqual(await sha256Hex(email), await sha256Hex(expectedEmail))) return false;
  }
  const expected = await hmacHex(key, `${parts[0]}.${parts[1]}.${parts[2]}.${expectedEmail}`);
  return safeEqual(parts[3], expected);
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

/** E-mail + sessão emitida depois da senha e do código do autenticador. */
export function verifyAdminCentral(email: unknown, session: unknown): Promise<boolean> {
  return checkAdminSession({ email, token: session }, adminCentralSecret(), env("SUPABASE_SERVICE_ROLE_KEY"), Date.now());
}

/** Só a sessão (rotinas que nunca enviaram e-mail). A senha pura não entra. */
export function verifyAdminCentralPassword(session: unknown): Promise<boolean> {
  return checkAdminSession({ token: session, requireEmail: false }, adminCentralSecret(), env("SUPABASE_SERVICE_ROLE_KEY"), Date.now());
}

/** Primeira etapa da entrada: e-mail + senha digitada. Não autoriza nada sozinha. */
export function verifyAdminCentralPasswordStep(email: unknown, password: unknown): Promise<boolean> {
  return checkAdminCredentials({ email, password }, adminCentralSecret());
}

export function issueAdminCentralSession(): Promise<{ token: string; expiresAt: number } | null> {
  return issueAdminSession(adminCentralSecret(), env("SUPABASE_SERVICE_ROLE_KEY"), Date.now());
}
