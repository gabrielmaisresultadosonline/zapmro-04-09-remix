import { beforeEach, describe, expect, it } from "vitest";
import {
  clearCommercialAccessCache,
  commercialUsageBlock,
  startFreeTrialIfEnabled,
} from "../../supabase/functions/_shared/plan-access";

function settingsDb(enabled: boolean) {
  return {
    from(table: string) {
      if (table !== "sales_commercial_settings") throw new Error(`consulta inesperada: ${table}`);
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { free_trial_enabled: enabled }, error: null }) }) }) };
    },
  };
}

function profileDb(enabled: boolean, profile: Record<string, unknown>) {
  let updates = 0;
  return {
    get updates() { return updates; },
    from(table: string) {
      if (table === "sales_commercial_settings") return settingsDb(enabled).from(table);
      if (table !== "crm_profiles") throw new Error(`consulta inesperada: ${table}`);
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }),
        update: () => ({
          eq: () => ({
            is: () => ({
              or: () => ({
                select: async () => { updates += 1; return { data: [{ user_id: "u1" }], error: null }; },
              }),
            }),
          }),
        }),
      };
    },
  };
}

describe("regra comercial no servidor", () => {
  beforeEach(() => clearCommercialAccessCache());

  it("não cria teste nem consulta perfil quando a opção está desativada", async () => {
    const db = settingsDb(false);
    expect(await startFreeTrialIfEnabled(db, "u1")).toBe(false);
  });

  it("com a opção ativada, inicia o teste de um cadastro sem plano e sem teste anterior", async () => {
    const db = profileDb(true, { role: "user", is_paid: false, trial_ends_at: null });
    expect(await startFreeTrialIfEnabled(db, "u1")).toBe(true);
    expect(db.updates).toBe(1);
  });

  it("não reinicia o teste de quem já teve um período", async () => {
    const db = profileDb(true, { role: "user", is_paid: false, trial_ends_at: "2026-12-01T00:00:00Z" });
    expect(await startFreeTrialIfEnabled(db, "u1")).toBe(false);
    expect(db.updates).toBe(0);
  });

  it("servidor recusa uso conectado sem plano quando o teste está desativado", async () => {
    const db = profileDb(false, { role: "user", is_paid: false, trial_ends_at: null });
    expect(await commercialUsageBlock(db, "u1")).toBe("Compre um plano ou fale com nosso suporte para utilizar o CRM.");
  });

  it("servidor mantém plano pago válido liberado", async () => {
    const db = profileDb(false, { role: "user", is_paid: true, access_until: new Date(Date.now() + 86400000).toISOString() });
    expect(await commercialUsageBlock(db, "u1")).toBeNull();
  });
});
