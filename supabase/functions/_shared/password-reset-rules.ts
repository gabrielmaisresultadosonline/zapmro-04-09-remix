/** Regras puras da troca de senha por e-mail; o servidor sempre repete a validação. */

export const RESET_LINK_HOURS = 24;

export function validateNewPassword(newPassword: unknown): string | null {
  if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 128) {
    return "A nova senha precisa ter entre 8 e 128 caracteres.";
  }
  if (!/\p{L}/u.test(newPassword) || !/\p{N}/u.test(newPassword)) {
    return "A nova senha precisa ter pelo menos uma letra e um número.";
  }
  return null;
}

/** O link carrega 32 bytes aleatórios em hexadecimal. */
export function isResetTokenFormat(token: unknown): token is string {
  return typeof token === "string" && /^[a-f0-9]{64}$/.test(token);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function generateResetToken(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

/** Só o hash fica no banco: quem lê a tabela não consegue montar o link. */
export async function hashResetToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return toHex(new Uint8Array(digest));
}

/** Mostra o destino do e-mail sem expor o endereço inteiro na tela. */
export function maskEmail(email: unknown): string {
  if (typeof email !== "string" || !email.includes("@")) return "seu e-mail";
  const [name, domain] = email.split("@");
  const visible = name.slice(0, Math.min(2, Math.max(1, name.length - 1)));
  return `${visible}${"*".repeat(Math.max(3, name.length - visible.length))}@${domain}`;
}
