/**
 * Segredo dos webhooks do CRM. Quem conhece o segredo consegue disparar
 * mensagens pelo número do cliente, então ele precisa ser impossível de
 * adivinhar: 32 bytes do gerador criptográfico do navegador, em hexadecimal.
 */
export function generateWebhookSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
