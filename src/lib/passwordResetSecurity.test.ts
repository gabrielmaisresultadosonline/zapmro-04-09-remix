import { describe, expect, it } from "vitest";
import { validateForcedNewPassword } from "../../supabase/functions/_shared/password-reset-rules";
import { isPasswordChangeRequired } from "../../supabase/functions/_shared/password-reset";

describe("troca de senha obrigatória", () => {
  it("exige uma senha nova com pelo menos 8 caracteres", () => {
    expect(validateForcedNewPassword("antiga123", "abc1")).toContain("8");
  });

  it("exige letra e número", () => {
    expect(validateForcedNewPassword("antiga123", "abcdefgh")).toContain("letra e um número");
    expect(validateForcedNewPassword("antiga123", "12345678")).toContain("letra e um número");
  });

  it("não aceita repetir a senha atual", () => {
    expect(validateForcedNewPassword("mesma123", "mesma123")).toContain("diferente");
  });

  it("aceita uma senha nova válida sem alterar espaços internos", () => {
    expect(validateForcedNewPassword("antiga123", "Nova senha 2026")).toBeNull();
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
