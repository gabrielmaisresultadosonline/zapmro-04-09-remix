/**
 * Confere a assinatura que a Meta envia em todo webhook (X-Hub-Signature-256 =
 * "sha256=" + HMAC-SHA256 do corpo bruto com o segredo do app).
 * Sem segredo configurado ou sem assinatura válida, a mensagem é recusada:
 * assim ninguém consegue fingir ser a Meta e gravar dados na conta de um cliente.
 */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** true só quando a assinatura confere com pelo menos um dos segredos informados. */
export async function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secrets: Array<string | null | undefined>,
): Promise<boolean> {
  const header = String(signatureHeader ?? "").trim().toLowerCase();
  if (!header.startsWith("sha256=")) return false;
  const given = header.slice(7);
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  for (const candidate of secrets) {
    const secret = String(candidate ?? "").trim();
    if (!secret) continue;
    if (safeEqual(given, await hmacHex(secret, rawBody))) return true;
  }
  return false;
}
