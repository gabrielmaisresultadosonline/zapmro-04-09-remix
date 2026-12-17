import { describe, expect, it } from "vitest";
import { checkAdminCredentials, sha256Hex } from "../../supabase/functions/_shared/admin-central-auth";

describe("entrada no Admin Central", () => {
  it("ninguém entra enquanto o servidor não tem senha definida", async () => {
    expect(await checkAdminCredentials({ email: "a@b.com", password: "qualquer" }, null)).toBe(false);
    expect(await checkAdminCredentials({ email: "a@b.com", password: "" }, { email: "a@b.com", passwordSha256: "" })).toBe(false);
    expect(await checkAdminCredentials({ email: "a@b.com", password: "x" }, { email: "a@b.com", passwordSha256: "x" })).toBe(false);
  });

  it("só entra com o e-mail e a senha definidos no servidor", async () => {
    const secret = { email: "dono@site.com", passwordSha256: await sha256Hex("Senha-Nova-Forte-2026") };
    expect(await checkAdminCredentials({ email: " Dono@Site.com ", password: "Senha-Nova-Forte-2026" }, secret)).toBe(true);
    expect(await checkAdminCredentials({ email: "dono@site.com", password: "senha-antiga" }, secret)).toBe(false);
    expect(await checkAdminCredentials({ email: "outro@site.com", password: "Senha-Nova-Forte-2026" }, secret)).toBe(false);
    expect(await checkAdminCredentials({ password: "Senha-Nova-Forte-2026" }, secret)).toBe(false);
  });

  it("scripts de migração entram só com a senha certa", async () => {
    const secret = { email: "dono@site.com", passwordSha256: await sha256Hex("Senha-Nova-Forte-2026") };
    expect(await checkAdminCredentials({ password: "Senha-Nova-Forte-2026", requireEmail: false }, secret)).toBe(true);
    expect(await checkAdminCredentials({ password: "errada", requireEmail: false }, secret)).toBe(false);
  });
});
