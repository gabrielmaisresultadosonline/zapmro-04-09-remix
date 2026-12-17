/**
 * Entrada do /admincentral em duas etapas: senha + Google Authenticator.
 *
 * Porquê: a senha já vazou uma vez. Agora ela sozinha não abre nada: sem o
 * código de 6 dígitos do celular do dono, nenhuma sessão é emitida — e as
 * funções administrativas só aceitam sessão (ver admin-central-auth.ts).
 *
 * - O segredo do autenticador fica em crm_admin_central_totp (só service_role)
 *   e é mostrado uma única vez: enquanto a configuração não foi confirmada com
 *   um código válido. Depois disso nunca mais sai do servidor.
 * - Cada tentativa é reservada no banco ANTES de conferir (5 por janela, depois
 *   15 min de bloqueio) e um código aceito não vale de novo, mesmo em chamadas
 *   simultâneas.
 * - Sem a tabela (servidor desatualizado) ninguém entra: a falha fecha a porta.
 * - Perdeu o celular: deploy/redefinir-autenticador-admin.sh, só na VPS.
 */
import { generateTotpSecret, totpAuthUrl, verifyTotp } from "./admin-central-totp.ts";

export type TotpStore = {
  /** Cria a configuração pendente se ainda não existir e devolve o estado. */
  enroll(candidateSecret: string): Promise<{ confirmed: boolean; secret: string | null }>;
  /** Reserva uma tentativa (conta antes de conferir). */
  begin(): Promise<{ state: "ok"; secret: string } | { state: "locked" } | { state: "missing" }>;
  /** Marca o código como usado; false quando ele já tinha sido usado. */
  accept(counter: number): Promise<boolean>;
};

export type LoginDeps = {
  checkPassword(email: string, password: string): Promise<boolean>;
  issueSession(): Promise<{ token: string; expiresAt: number } | null>;
  store: TotpStore;
  now(): number;
};

export type LoginResult = { status: number; body: Record<string, unknown> };

const fail = (status: number, error: string): LoginResult => ({ status, body: { success: false, error } });

export const TOTP_UNAVAILABLE_MESSAGE =
  "A verificação em duas etapas não está disponível no servidor. Atualize a VPS (deploy/atualizar.sh) e tente de novo.";

/** Regra pura da entrada (testada com banco simulado). */
export async function adminCentralLogin(
  input: { email: unknown; password: unknown; code?: unknown },
  deps: LoginDeps,
): Promise<LoginResult> {
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!email || !password || email.length > 254 || password.length > 128) return fail(401, "Credenciais inválidas");
  if (!(await deps.checkPassword(email, password))) return fail(401, "Credenciais inválidas");

  const hasCode = input.code !== undefined && input.code !== null && input.code !== "";
  try {
    if (!hasCode) {
      const state = await deps.store.enroll(generateTotpSecret());
      if (state.confirmed || !state.secret) return { status: 200, body: { success: true, step: "code" } };
      return {
        status: 200,
        body: { success: true, step: "enroll", secret: state.secret, otpauthUrl: totpAuthUrl(state.secret, email) },
      };
    }

    const code = typeof input.code === "string" ? input.code.replace(/\s/g, "") : "";
    if (!/^\d{6}$/.test(code)) return fail(401, "Código inválido. Digite os 6 números do autenticador.");

    const attempt = await deps.store.begin();
    if (attempt.state === "missing") return fail(409, "O autenticador ainda não foi configurado. Entre de novo para configurar.");
    if (attempt.state === "locked") return fail(429, "Muitas tentativas. Aguarde 15 minutos e tente de novo.");

    const counter = await verifyTotp(attempt.secret, code, deps.now());
    if (counter === null) return fail(401, "Código incorreto ou vencido. Confira o autenticador e a hora do celular.");
    if (!(await deps.store.accept(counter))) return fail(401, "Este código já foi usado. Aguarde o próximo aparecer no autenticador.");

    const session = await deps.issueSession();
    if (!session) return fail(503, TOTP_UNAVAILABLE_MESSAGE);
    return { status: 200, body: { success: true, step: "done", session: session.token, expiresAt: session.expiresAt } };
  } catch (error) {
    console.error("[admin-central-2fa] falha ao consultar o autenticador:", (error as Error)?.message);
    return fail(503, TOTP_UNAVAILABLE_MESSAGE);
  }
}

/** Banco real, por chamada direta à API interna (sem pacote externo no boot). */
export function postgresTotpStore(baseUrl: string, serviceRoleKey: string): TotpStore {
  async function rpc(name: string, args: Record<string, unknown>): Promise<any> {
    if (!baseUrl || serviceRoleKey.length < 20) throw new Error("servidor sem configuração interna");
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
      body: JSON.stringify(args),
    });
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    return await response.json();
  }
  return {
    async enroll(candidateSecret) {
      const row = await rpc("crm_admin_central_totp_enroll", { p_secret: candidateSecret });
      return { confirmed: row?.confirmed === true, secret: typeof row?.secret === "string" ? row.secret : null };
    },
    async begin() {
      const row = await rpc("crm_admin_central_totp_begin", {});
      if (row?.state === "ok" && typeof row.secret === "string") return { state: "ok", secret: row.secret };
      if (row?.state === "locked") return { state: "locked" };
      if (row?.state === "missing") return { state: "missing" };
      throw new Error("resposta inesperada do banco");
    },
    async accept(counter) {
      return (await rpc("crm_admin_central_totp_accept", { p_counter: counter })) === true;
    },
  };
}
