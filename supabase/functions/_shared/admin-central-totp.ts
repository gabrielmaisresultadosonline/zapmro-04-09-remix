/**
 * Códigos do Google Authenticator (TOTP, RFC 6238: SHA-1, 6 dígitos, 30 s).
 *
 * Porquê: a senha do /admincentral sozinha não pode abrir o painel. Este
 * módulo é puro (sem banco, sem rede, sem pacote externo) para ser testado e
 * para não atrasar o boot frio da função de entrada.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_SECRET_RE = /^[A-Z2-7]{32}$/;

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Uint8Array {
  const clean = String(text ?? "").toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error("segredo inválido");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** 160 bits aleatórios → 32 caracteres, o formato que os aplicativos aceitam. */
export function generateTotpSecret(): string {
  return base32Encode(crypto.getRandomValues(new Uint8Array(20)));
}

export async function hotp(secret: Uint8Array, counter: number): Promise<string> {
  const message = new Uint8Array(8);
  const view = new DataView(message.buffer);
  view.setUint32(0, Math.floor(counter / 2 ** 32));
  view.setUint32(4, counter >>> 0);
  const key = await crypto.subtle.importKey("raw", secret as unknown as ArrayBuffer, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const offset = mac[mac.length - 1] & 15;
  const binary = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(binary % 1_000_000).padStart(6, "0");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Devolve o contador (janela de 30 s) em que o código vale, ou null.
 * Aceita uma janela antes/depois para tolerar relógio do celular adiantado ou
 * atrasado. Quem chama guarda o contador para o mesmo código não valer 2 vezes.
 */
export async function verifyTotp(secret: string, code: unknown, nowMs: number, window = 1): Promise<number | null> {
  const digits = typeof code === "string" ? code.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(digits) || !TOTP_SECRET_RE.test(secret)) return null;
  const key = base32Decode(secret);
  const current = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  let matched: number | null = null;
  for (let step = -window; step <= window; step++) {
    const counter = current + step;
    if (counter < 0) continue;
    if (safeEqual(await hotp(key, counter), digits) && matched === null) matched = counter;
  }
  return matched;
}

/** Endereço lido pelo QR Code do aplicativo autenticador. */
export function totpAuthUrl(secret: string, account: string, issuer = "ZAPMRO Admin Central"): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${TOTP_PERIOD_SECONDS}`;
}
