import { describe, expect, it, vi } from "vitest";
import { appSecretProof, createSecureMetaFetch, extractAccessToken } from "../../supabase/functions/_shared/meta-secure-fetch";

const SECRET = "segredo-do-app";
const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
const proofError = () =>
  new Response(JSON.stringify({ error: { message: "Invalid appsecret_proof provided in the API argument", code: 100 } }), { status: 400 });
const proofOf = (call: unknown[]) => new URL(String(call[0])).searchParams.get("appsecret_proof");

describe("prova do segredo do app nas chamadas à Meta", () => {
  it("calcula a prova como HMAC-SHA256 da chave com o segredo", async () => {
    // Vetor conferido com: printf 'token' | openssl dgst -sha256 -hmac 'secret'
    expect(await appSecretProof("token", "secret")).toBe("e941110e3d2bfe82621f0e3e1434730d7305d106c5f68c87165d0b27a4611a4a");
    expect(await appSecretProof("token", "secret")).not.toBe(await appSecretProof("token", "outro"));
  });

  it("acha a chave no endereço, no cabeçalho e no corpo", () => {
    const h = new Headers();
    expect(extractAccessToken(new URL("https://graph.facebook.com/v1/x?access_token=A"), h, null)).toBe("A");
    expect(extractAccessToken(new URL("https://graph.facebook.com/v1/x"), new Headers({ Authorization: "Bearer B" }), null)).toBe("B");
    expect(extractAccessToken(new URL("https://graph.facebook.com/v1/x"), h, JSON.stringify({ access_token: "C" }))).toBe("C");
    const form = new FormData();
    form.set("access_token", "D");
    expect(extractAccessToken(new URL("https://graph.facebook.com/v1/x"), h, form)).toBe("D");
    expect(extractAccessToken(new URL("https://graph.facebook.com/v1/x"), h, "{}")).toBeNull();
  });

  it("assina chamadas à Meta e não toca em outros endereços", async () => {
    const base = vi.fn(async (..._args: unknown[]) => ok());
    const f = createSecureMetaFetch(base, () => SECRET);
    await f("https://graph.facebook.com/v25.0/123/messages", { method: "POST", headers: { Authorization: "Bearer TOK" }, body: "{}" });
    expect(proofOf(base.mock.calls[0])).toBe(await appSecretProof("TOK", SECRET));
    await f("https://api.openai.com/v1/chat", { headers: { Authorization: "Bearer sk" } });
    expect(base.mock.calls[1][0]).toBe("https://api.openai.com/v1/chat");
  });

  it("sem segredo no servidor, nada muda", async () => {
    const base = vi.fn(async (..._args: unknown[]) => ok());
    await createSecureMetaFetch(base, () => "")("https://graph.facebook.com/v1/x?access_token=T");
    expect(base.mock.calls[0][0]).toBe("https://graph.facebook.com/v1/x?access_token=T");
  });

  it("chave de outro aplicativo: repete sem a prova uma vez e depois não assina mais", async () => {
    const base = vi.fn()
      .mockResolvedValueOnce(proofError())
      .mockResolvedValue(ok());
    const f = createSecureMetaFetch(base, () => SECRET);
    const url = "https://graph.facebook.com/v1/x?access_token=FORA";
    expect((await f(url)).status).toBe(200);
    expect(base).toHaveBeenCalledTimes(2);
    expect(proofOf(base.mock.calls[1])).toBeNull();
    await f(url);
    expect(base).toHaveBeenCalledTimes(3);
    expect(proofOf(base.mock.calls[2])).toBeNull();
  });

  it("segredo desatualizado com a trava ligada: devolve o erro e continua assinando", async () => {
    const base = vi.fn(async () => proofError());
    const f = createSecureMetaFetch(base, () => SECRET);
    const url = "https://graph.facebook.com/v1/x?access_token=T";
    expect((await f(url)).status).toBe(400);
    await f(url);
    expect(proofOf(base.mock.calls[2])).not.toBeNull();
  });

  it("um erro comum da Meta não é repetido (não duplica envio)", async () => {
    const base = vi.fn(async () => new Response(JSON.stringify({ error: { message: "(#131000) Something went wrong" } }), { status: 500 }));
    await createSecureMetaFetch(base, () => SECRET)("https://graph.facebook.com/v1/1/messages", { method: "POST", headers: { Authorization: "Bearer T" }, body: "{}" });
    expect(base).toHaveBeenCalledTimes(1);
  });

  it("download de mídia: tenta como antes e só usa a prova se falhar", async () => {
    const base = vi.fn(async (..._args: unknown[]) => ok());
    const f = createSecureMetaFetch(base, () => SECRET);
    const url = "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1&hash=abc";
    await f(url, { headers: { Authorization: "Bearer T" } });
    expect(base).toHaveBeenCalledTimes(1);
    expect(base.mock.calls[0][0]).toBe(url);

    const failing = vi.fn().mockResolvedValueOnce(new Response("no", { status: 401 })).mockResolvedValue(ok());
    const res = await createSecureMetaFetch(failing, () => SECRET)(url, { headers: { Authorization: "Bearer T" } });
    expect(res.status).toBe(200);
    expect(proofOf(failing.mock.calls[1])).toBe(await appSecretProof("T", SECRET));
  });
});
