/**
 * Google Authenticator de cada cadastro do CRM.
 *
 * Porquê: senha ou sessão copiada não podem mais enviar mensagem, criar
 * template, disparar ou agendar. Cada cadastro configura o próprio
 * autenticador (QR Code na primeira vez) e, a cada abertura da página, libera
 * essas áreas com o código de 6 números. A liberação é um token aleatório que
 * vive só na memória da página e vai no cabeçalho x-crm-2fa; o banco guarda
 * apenas o hash (sql/160).
 *
 * - Regra pura (userTwoFactor) testada com banco simulado.
 * - Tentativas reservadas antes de conferir; código aceito não vale de novo.
 * - Sem a tabela (servidor desatualizado) nada é liberado: a falha fecha.
 * - Esqueceu o celular: só o Admin Central redefine (crm_user_totp_reset).
 */
import { generateTotpSecret, totpAuthUrl, verifyTotp } from "./admin-central-totp.ts";
import type { TotpStore } from "./admin-central-2fa.ts";

export const TWO_FACTOR_HEADER = "x-crm-2fa";
export const TWO_FACTOR_REQUIRED_CODE = "TWO_FACTOR_REQUIRED";
export const TWO_FACTOR_REQUIRED_MESSAGE =
  "Ative esta área com o código do Google Authenticator do seu cadastro para continuar.";
export const TWO_FACTOR_UNAVAILABLE_MESSAGE =
  "A verificação do autenticador não está disponível no servidor. Tente novamente em instantes.";
export const TWO_FACTOR_ISSUER = "ZAPMRO CRM";
export const TWO_FACTOR_SESSION_SECONDS = 12 * 60 * 60;

/**
 * Ações do CRM que só rodam com a área ativada. Vale apenas para pedidos do
 * próprio usuário: fluxos, Agente I.A. e agendamentos já criados continuam
 * rodando pelo servidor.
 */
export const TWO_FACTOR_ACTIONS: ReadonlySet<string> = new Set([
  "sendMessage",
  "sendTemplate",
  "createTemplate",
  "deleteTemplate",
  "startFlow",
  "continueFlow",
  "processAiAgent",
]);

export function requiresTwoFactor(action: unknown): boolean {
  return typeof action === "string" && TWO_FACTOR_ACTIONS.has(action);
}

const TOKEN_RE = /^[0-9a-f]{64}$/;
export function isTwoFactorTokenFormat(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

export function generateTwoFactorToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hashTwoFactorToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type UserTwoFactorDeps = {
  store: TotpStore;
  /** Grava o hash da liberação e devolve a validade (ms). */
  openSession(tokenHash: string): Promise<number>;
  now(): number;
};

export type UserTwoFactorResult = { status: number; body: Record<string, unknown> };
const fail = (status: number, error: string): UserTwoFactorResult => ({ status, body: { success: false, error } });

/** Regra pura: "start" mostra o QR (só enquanto não confirmado); "verify" libera. */
export async function userTwoFactor(
  input: { action: unknown; email: string; code?: unknown },
  deps: UserTwoFactorDeps,
): Promise<UserTwoFactorResult> {
  try {
    if (input.action === "start") {
      const state = await deps.store.enroll(generateTotpSecret());
      if (state.confirmed || !state.secret) return { status: 200, body: { success: true, step: "code" } };
      return {
        status: 200,
        body: {
          success: true,
          step: "enroll",
          secret: state.secret,
          otpauthUrl: totpAuthUrl(state.secret, input.email || "cadastro", TWO_FACTOR_ISSUER),
        },
      };
    }
    if (input.action !== "verify") return fail(400, "Pedido inválido.");

    const code = typeof input.code === "string" ? input.code.replace(/\s/g, "") : "";
    if (!/^\d{6}$/.test(code)) return fail(401, "Código inválido. Digite os 6 números do autenticador.");

    const attempt = await deps.store.begin();
    if (attempt.state === "missing") return fail(409, "O autenticador ainda não foi configurado. Abra a ativação de novo para configurar.");
    if (attempt.state === "locked") return fail(429, "Muitas tentativas. Aguarde 15 minutos e tente de novo.");

    const counter = await verifyTotp(attempt.secret, code, deps.now());
    if (counter === null) return fail(401, "Código incorreto ou vencido. Confira o autenticador e a hora do celular.");
    if (!(await deps.store.accept(counter))) return fail(401, "Este código já foi usado. Aguarde o próximo aparecer no autenticador.");

    const token = generateTwoFactorToken();
    const expiresAt = await deps.openSession(await hashTwoFactorToken(token));
    return { status: 200, body: { success: true, step: "done", token, expiresAt } };
  } catch (error) {
    console.error("[user-two-factor] falha ao consultar o autenticador:", (error as Error)?.message);
    return fail(503, TWO_FACTOR_UNAVAILABLE_MESSAGE);
  }
}

type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;

/** Chamada direta à API interna do banco (sem pacote externo no boot). */
export function serviceRpc(baseUrl: string, serviceRoleKey: string): Rpc {
  return async (name, args) => {
    if (!baseUrl || serviceRoleKey.length < 20) throw new Error("servidor sem configuração interna");
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
      body: JSON.stringify(args),
    });
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    return await response.json();
  };
}

export function userTwoFactorDeps(rpc: Rpc, userId: string, now: () => number = Date.now): UserTwoFactorDeps {
  return {
    now,
    store: {
      async enroll(candidateSecret) {
        const row = await rpc("crm_user_totp_enroll", { p_user_id: userId, p_secret: candidateSecret }) as any;
        return { confirmed: row?.confirmed === true, secret: typeof row?.secret === "string" ? row.secret : null };
      },
      async begin() {
        const row = await rpc("crm_user_totp_begin", { p_user_id: userId }) as any;
        if (row?.state === "ok" && typeof row.secret === "string") return { state: "ok", secret: row.secret };
        if (row?.state === "locked") return { state: "locked" };
        if (row?.state === "missing") return { state: "missing" };
        throw new Error("resposta inesperada do banco");
      },
      async accept(counter) {
        return (await rpc("crm_user_totp_accept", { p_user_id: userId, p_counter: counter })) === true;
      },
    },
    async openSession(tokenHash) {
      const expires = await rpc("crm_user_totp_open_session", {
        p_user_id: userId,
        p_token_hash: tokenHash,
        p_ttl_seconds: TWO_FACTOR_SESSION_SECONDS,
      });
      const ms = new Date(String(expires)).getTime();
      if (!Number.isFinite(ms)) throw new Error("validade inválida");
      return ms;
    },
  };
}

/** A liberação enviada pelo navegador vale para este cadastro? Erro = não. */
export async function hasTwoFactorSession(rpc: Rpc, userId: string | null | undefined, token: unknown): Promise<boolean> {
  if (!userId || !isTwoFactorTokenFormat(token)) return false;
  try {
    return (await rpc("crm_user_totp_session_ok", { p_user_id: userId, p_token: token })) === true;
  } catch (error) {
    console.error("[user-two-factor] falha ao conferir a liberação:", (error as Error)?.message);
    return false;
  }
}
