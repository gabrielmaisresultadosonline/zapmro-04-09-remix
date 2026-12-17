import { describe, expect, it } from "vitest";
import {
  generateResetToken,
  hashResetToken,
  isResetTokenFormat,
  maskEmail,
  validateNewPassword,
} from "../../supabase/functions/_shared/password-reset-rules";
import { isPasswordChangeRequired } from "../../supabase/functions/_shared/password-reset";

describe("senha nova criada pelo link do e-mail", () => {
  it("exige pelo menos 8 caracteres", () => {
    expect(validateNewPassword("abc1")).toContain("8");
  });

  it("exige letra e número", () => {
    expect(validateNewPassword("abcdefgh")).toContain("letra e um número");
    expect(validateNewPassword("12345678")).toContain("letra e um número");
  });

  it("aceita uma senha válida sem pedir a senha antiga", () => {
    expect(validateNewPassword("Nova senha 2026")).toBeNull();
  });
});

describe("link de uso único", () => {
  it("gera links diferentes e no formato aceito", () => {
    const first = generateResetToken();
    const second = generateResetToken();
    expect(first).not.toBe(second);
    expect(isResetTokenFormat(first)).toBe(true);
  });

  it("recusa links incompletos ou adulterados", () => {
    expect(isResetTokenFormat("")).toBe(false);
    expect(isResetTokenFormat("abc")).toBe(false);
    expect(isResetTokenFormat(`${generateResetToken()}0`)).toBe(false);
    expect(isResetTokenFormat(generateResetToken().toUpperCase().replace(/[0-9]/g, "G"))).toBe(false);
  });

  it("guarda apenas o hash, sempre igual para o mesmo link e nunca o próprio link", async () => {
    const token = generateResetToken();
    const hash = await hashResetToken(token);
    expect(hash).toBe(await hashResetToken(token));
    expect(hash).not.toBe(token);
    expect(hash).not.toBe(await hashResetToken(generateResetToken()));
  });

  it("mostra o e-mail de destino sem expor o endereço inteiro", () => {
    expect(maskEmail("joao.silva@gmail.com")).toBe("jo********@gmail.com");
    expect(maskEmail(undefined)).toBe("seu e-mail");
  });
});

describe("bloqueio enquanto a troca estiver pendente", () => {
  function clientWithRequirement(userId: string | null) {
    return {
      from: (table: string) => {
        expect(table).toBe("crm_password_reset_requirements");
        return {
          select: () => ({
            eq: (_column: string, value: string) => ({
              maybeSingle: async () => ({ data: userId && value === userId ? { user_id: userId } : null, error: null }),
            }),
          }),
        };
      },
    };
  }

  it("bloqueia somente o usuário marcado pelo AdminCentral", async () => {
    await expect(isPasswordChangeRequired(clientWithRequirement("usuario-1") as any, "usuario-1")).resolves.toBe(true);
    await expect(isPasswordChangeRequired(clientWithRequirement(null) as any, "usuario-2")).resolves.toBe(false);
  });
});
