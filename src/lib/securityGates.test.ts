import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { issueAdminSession, sha256Hex } from "../../supabase/functions/_shared/admin-central-auth";
import { isOperatorRequest, legacyLock } from "../../supabase/functions/_shared/legacy-lock";
import { verifyMetaSignature } from "../../supabase/functions/_shared/meta-webhook-signature";
import { generateWebhookSecret } from "./webhookSecret";

const SERVICE_KEY = "chave-interna-do-servidor-com-mais-de-vinte-caracteres";

describe("tranca dos módulos antigos", () => {
  it("quem não se identifica não passa", async () => {
    const admin = { email: "dono@site.com", passwordSha256: await sha256Hex("Senha-Forte-2026") };
    const config = { serviceRoleKey: SERVICE_KEY, admin };
    expect(await isOperatorRequest(new Headers(), config)).toBe(false);
    expect(await isOperatorRequest(new Headers({ authorization: "Bearer chave-publica-do-site" }), config)).toBe(false);
    expect(await isOperatorRequest(new Headers({ "x-admin-central-email": "dono@site.com", "x-admin-central-password": "errada" }), config)).toBe(false);
    expect(await isOperatorRequest(new Headers({ "x-admin-central-password": "Senha-Forte-2026" }), config)).toBe(false);
  });

  it("o servidor e o dono do Admin Central passam", async () => {
    const admin = { email: "dono@site.com", passwordSha256: await sha256Hex("Senha-Forte-2026") };
    const config = { serviceRoleKey: SERVICE_KEY, admin };
    expect(await isOperatorRequest(new Headers({ authorization: `Bearer ${SERVICE_KEY}` }), config)).toBe(true);
    // A senha pura não abre mais: só a sessão emitida depois do autenticador.
    expect(await isOperatorRequest(new Headers({ "x-admin-central-email": "dono@site.com", "x-admin-central-password": "Senha-Forte-2026" }), config)).toBe(false);
    const session = await issueAdminSession(admin, SERVICE_KEY, Date.now());
    expect(await isOperatorRequest(new Headers({ "x-admin-central-email": "dono@site.com", "x-admin-central-password": session!.token }), config)).toBe(true);
  });

  it("servidor sem chave ou sem senha configurada nega todo mundo", async () => {
    expect(await isOperatorRequest(new Headers({ authorization: "Bearer " }), { serviceRoleKey: "", admin: null })).toBe(false);
    expect(await isOperatorRequest(new Headers({ authorization: "Bearer undefined" }), { serviceRoleKey: "undefined", admin: null })).toBe(false);
    expect(await isOperatorRequest(new Headers({ "x-admin-central-email": "a@b.com", "x-admin-central-password": "x" }), { serviceRoleKey: SERVICE_KEY, admin: { email: "a@b.com", passwordSha256: "" } })).toBe(false);
  });

  it("uma chamada anônima recebe 403 e o preflight do navegador segue", async () => {
    const denied = await legacyLock(new Request("https://api.exemplo.com/functions/v1/zapi-proxy", { method: "POST", body: "{}" }));
    expect(denied?.status).toBe(403);
    expect(await legacyLock(new Request("https://api.exemplo.com/functions/v1/zapi-proxy", { method: "OPTIONS" }))).toBeNull();
  });
});

describe("assinatura dos avisos da Meta", () => {
  const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: "5511999999999" }] } }] }] });
  const sign = (secret: string, payload = body) => `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;

  it("aceita só o corpo assinado com o segredo do app", async () => {
    expect(await verifyMetaSignature(body, sign("segredo-do-app"), ["segredo-do-app"])).toBe(true);
    expect(await verifyMetaSignature(body, sign("segredo-do-app"), [null, "", "segredo-do-app"])).toBe(true);
  });

  it("recusa mensagem forjada, alterada, sem assinatura ou sem segredo configurado", async () => {
    expect(await verifyMetaSignature(body, sign("segredo-errado"), ["segredo-do-app"])).toBe(false);
    expect(await verifyMetaSignature(body.replace("9999", "8888"), sign("segredo-do-app"), ["segredo-do-app"])).toBe(false);
    expect(await verifyMetaSignature(body, null, ["segredo-do-app"])).toBe(false);
    expect(await verifyMetaSignature(body, "sha256=", ["segredo-do-app"])).toBe(false);
    expect(await verifyMetaSignature(body, sign(""), ["", null, undefined])).toBe(false);
  });
});

describe("segredo dos webhooks do CRM", () => {
  it("tem 64 caracteres hexadecimais e nunca se repete", () => {
    const secrets = new Set(Array.from({ length: 50 }, () => generateWebhookSecret()));
    expect(secrets.size).toBe(50);
    for (const secret of secrets) expect(secret).toMatch(/^[0-9a-f]{64}$/);
  });
});
