/**
 * Liberação das áreas protegidas do CRM (Google Authenticator do cadastro).
 *
 * Porquê: o token da liberação fica SÓ na memória desta página — nunca em
 * localStorage/sessionStorage. Atualizou a página, o CRM pede o código de novo;
 * e quem copiar a sessão do navegador não leva a liberação junto.
 *
 * Este módulo não importa o cliente do servidor (é ele que nos importa).
 */
export const CRM_TWO_FACTOR_HEADER = "x-crm-2fa";
export const CRM_TWO_FACTOR_REQUIRED_CODE = "TWO_FACTOR_REQUIRED";

let token: string | null = null;
let promptOpen = false;
let waiters: Array<(unlocked: boolean) => void> = [];
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

export function subscribeCrmTwoFactor(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getCrmTwoFactorToken = () => token;
export const isCrmTwoFactorUnlocked = () => token !== null;
export const isCrmTwoFactorPromptOpen = () => promptOpen;

export function setCrmTwoFactorToken(next: string | null) {
  token = next && /^[0-9a-f]{64}$/.test(next) ? next : null;
  emit();
}

/** Abre a janela do código (se preciso) e resolve true quando a área foi ativada. */
export function requestCrmTwoFactor(): Promise<boolean> {
  if (token) return Promise.resolve(true);
  return new Promise((resolve) => {
    waiters.push(resolve);
    if (!promptOpen) {
      promptOpen = true;
      emit();
    }
  });
}

/** Chamado pela janela do código ao concluir ou ser fechada. */
export function settleCrmTwoFactorPrompt(unlocked: boolean) {
  promptOpen = false;
  const pending = waiters;
  waiters = [];
  pending.forEach((resolve) => resolve(unlocked));
  emit();
}

function isGuardedUrl(input: RequestInfo | URL): boolean {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return url.includes("/rest/v1/") || url.includes("/functions/v1/");
}

/**
 * `fetch` do cliente do servidor: envia a liberação nos pedidos de dados e de
 * funções, e reabre a janela do código quando o servidor avisa que ela falta
 * ou venceu.
 */
export async function crmTwoFactorFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const guarded = isGuardedUrl(input);
  const sent = guarded ? token : null;
  let finalInit = init;
  if (sent) {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set(CRM_TWO_FACTOR_HEADER, sent);
    finalInit = { ...init, headers };
  }
  const response = await fetch(input, finalInit);
  if (guarded && response.status === 403) {
    const text = await response.clone().text().catch(() => "");
    if (text.includes(CRM_TWO_FACTOR_REQUIRED_CODE)) {
      // A liberação enviada não vale mais (venceu ou o autenticador foi redefinido).
      if (sent && token === sent) setCrmTwoFactorToken(null);
      void requestCrmTwoFactor();
    }
  }
  return response;
}
