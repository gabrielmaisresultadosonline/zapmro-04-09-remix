/**
 * Assina toda chamada à Meta com a "prova do segredo do app" (appsecret_proof).
 *
 * Porquê: as chaves dos números foram copiadas numa invasão. Com a opção
 * "Exigir segredo do app" ligada no aplicativo da Meta, uma chave sozinha não
 * envia nada: é preciso também o segredo, que só existe neste servidor. Para
 * poder ligar essa opção sem derrubar o CRM, todas as chamadas daqui precisam
 * levar a prova — por isso ela é aplicada num único lugar (o fetch), e não em
 * cada uma das dezenas de chamadas.
 *
 * Regras:
 * - prova = HMAC-SHA256(chave de acesso, segredo do app), em hexadecimal;
 * - chave de outro aplicativo (colada à mão) recusa a prova: a chamada é
 *   repetida sem ela e a chave fica marcada, para não repetir toda vez. A
 *   repetição é segura porque a Meta recusou antes de executar qualquer coisa;
 * - download de mídia tenta primeiro como sempre foi e só usa a prova se falhar.
 */

type FetchLike = (input: any, init?: any) => Promise<Response>;

const GRAPH_HOST = "graph.facebook.com";
const MEDIA_HOST_RE = /(^|\.)fbsbx\.com$/i;
const PROOF_ERROR_RE = /appsecret_proof/i;

export async function appSecretProof(token: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(token));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Acha a chave de acesso onde quer que a chamada a tenha colocado. */
export function extractAccessToken(url: URL, headers: Headers, body: unknown): string | null {
  const fromQuery = url.searchParams.get("access_token");
  if (fromQuery) return fromQuery;

  const auth = headers.get("authorization") || "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (bearer?.[1]) return bearer[1].trim();

  try {
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      const v = body.get("access_token");
      return typeof v === "string" && v ? v : null;
    }
    if (body instanceof URLSearchParams) return body.get("access_token") || null;
    if (typeof body === "string" && body.includes("access_token")) {
      const text = body.trim();
      if (text.startsWith("{")) {
        const v = JSON.parse(text)?.access_token;
        return typeof v === "string" && v ? v : null;
      }
      return new URLSearchParams(text).get("access_token") || null;
    }
  } catch {
    // corpo que não é JSON nem formulário: sem chave no corpo
  }
  return null;
}

function isReplayable(input: unknown, init: any): boolean {
  if (typeof input !== "string" && !(input instanceof URL)) return false;
  const body = init?.body;
  return body == null || typeof body === "string" || body instanceof URLSearchParams ||
    (typeof FormData !== "undefined" && body instanceof FormData) ||
    body instanceof ArrayBuffer || ArrayBuffer.isView(body) ||
    (typeof Blob !== "undefined" && body instanceof Blob);
}

async function isProofError(res: Response): Promise<boolean> {
  if (res.status < 400) return false;
  try {
    return PROOF_ERROR_RE.test(await res.clone().text());
  } catch {
    return false;
  }
}

export function createSecureMetaFetch(baseFetch: FetchLike, getSecret: () => string): FetchLike {
  /** Chaves de outro aplicativo: a prova deste app não vale para elas. */
  const foreignTokens = new Set<string>();

  return async (input: any, init?: any) => {
    const secret = getSecret();
    if (!secret) return baseFetch(input, init);

    let url: URL;
    try {
      url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    } catch {
      return baseFetch(input, init);
    }
    const isGraph = url.hostname === GRAPH_HOST;
    const isMedia = MEDIA_HOST_RE.test(url.hostname);
    if (!isGraph && !isMedia) return baseFetch(input, init);
    if (url.searchParams.has("appsecret_proof")) return baseFetch(input, init);

    const isRequest = typeof input !== "string" && !(input instanceof URL);
    const headers = new Headers(init?.headers ?? (isRequest ? input.headers : undefined));
    const token = extractAccessToken(url, headers, init?.body);
    if (!token || foreignTokens.has(token)) return baseFetch(input, init);

    const signed = new URL(url.href);
    signed.searchParams.set("appsecret_proof", await appSecretProof(token, secret));
    const signedInput = isRequest ? new Request(signed.href, input) : signed.href;
    const method = String(init?.method ?? (isRequest ? input.method : "GET")).toUpperCase();

    if (isMedia) {
      // Endereço de download já assinado pela Meta: só mexe nele se falhar.
      if (method !== "GET" || !isReplayable(input, init)) return baseFetch(input, init);
      const plain = await baseFetch(input, init);
      if (plain.ok) return plain;
      const withProof = await baseFetch(signedInput, init);
      if (!withProof.ok) {
        await withProof.body?.cancel().catch(() => {});
        return plain;
      }
      await plain.body?.cancel().catch(() => {});
      return withProof;
    }

    if (!isReplayable(input, init)) return baseFetch(signedInput, init);

    const res = await baseFetch(signedInput, init);
    if (!(await isProofError(res))) return res;

    // A Meta recusou a prova antes de executar: repetir sem ela não duplica nada.
    const retry = await baseFetch(input, init);
    if (await isProofError(retry)) {
      // Sem prova também não passa: o segredo do servidor está desatualizado.
      console.error("[META-SEGURANCA] A Meta recusou a prova do segredo do app. Atualize o segredo com deploy/travar-meta.sh.");
      return retry;
    }
    foreignTokens.add(token);
    return retry;
  };
}

let installed = false;

/** Liga a assinatura neste worker. Chamar uma vez, no topo da função. */
export function installSecureMetaFetch(): void {
  if (installed) return;
  const g = globalThis as any;
  const env = (name: string) => String(g.Deno?.env?.get?.(name) ?? "").trim();
  if (env("META_APPSECRET_PROOF").toLowerCase() === "off") return;
  const base: FetchLike = g.fetch.bind(g);
  g.fetch = createSecureMetaFetch(base, () => env("FACEBOOK_APP_SECRET"));
  installed = true;
}
