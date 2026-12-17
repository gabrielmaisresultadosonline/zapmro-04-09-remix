import { describe, expect, it } from "bun:test";
import { deliverPasswordResetLink } from "./password-reset-delivery.ts";

describe("reenvio depois da conclusão", () => {
  it("interrompe um envio reservado quando a pendência já foi removida", async () => {
    const client = {
      from: (table: string) => {
        expect(table).toBe("crm_password_reset_requirements");
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        };
      },
    };

    await expect(deliverPasswordResetLink(client as any, {
      user_id: "00000000-0000-4000-8000-000000000001",
      email: "concluido@example.com",
      needs_invalidation: true,
    })).resolves.toBe("not_pending");
  });
});
