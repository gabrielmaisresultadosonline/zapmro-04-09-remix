import { describe, expect, it, vi } from "vitest";
import { approveCrmSalesOrder } from "../../supabase/functions/_shared/crm-sales-approval";

/** Banco de mentira com um único pedido, respeitando o filtro de situação. */
function fakeDb(order: { id: string; status: string; plan: string; email: string }) {
  const rpc = vi.fn(async () => ({ data: true, error: null as unknown }));
  const from = () => {
    let patch: Record<string, unknown> = {};
    let allowed: string[] | null = null;
    const chain: any = {
      update: (p: Record<string, unknown>) => { patch = p; return chain; },
      eq: (col: string, value: string) => { if (col === "status") allowed = [value]; return chain; },
      in: (_col: string, values: string[]) => { allowed = values; return chain; },
      select: () => chain,
      maybeSingle: async () => {
        if (allowed && !allowed.includes(order.status)) return { data: null, error: null };
        Object.assign(order, patch);
        return { data: { ...order, full_name: "Cliente", plan_label: null, amount: 97 }, error: null };
      },
      then: (resolve: (v: unknown) => void) => {
        if (!allowed || allowed.includes(order.status)) Object.assign(order, patch);
        resolve({ data: null, error: null });
      },
    };
    return chain;
  };
  return { db: { from, rpc }, rpc };
}

describe("aprovação do pedido de plano", () => {
  it("libera o plano uma única vez mesmo com duas confirmações", async () => {
    const order = { id: "1", status: "pending", plan: "mensal", email: "cliente@example.com" };
    const { db, rpc } = fakeDb(order);
    expect(await approveCrmSalesOrder(db, "1")).not.toBeNull();
    expect(await approveCrmSalesOrder(db, "1")).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("grant_crm_access", { p_email: "cliente@example.com", p_plan: "mensal", p_days: 30 });
  });

  it("libera 365 dias no anual, mesmo se o tempo da tela já tinha esgotado", async () => {
    const order = { id: "1", status: "expired", plan: "anual", email: "c@example.com" };
    const { db, rpc } = fakeDb(order);
    await approveCrmSalesOrder(db, "1");
    expect(rpc).toHaveBeenCalledWith("grant_crm_access", expect.objectContaining({ p_days: 365 }));
    expect(order.status).toBe("approved");
  });

  it("volta o pedido para a fila quando a liberação falha", async () => {
    const order = { id: "1", status: "pending", plan: "mensal", email: "c@example.com" };
    const { db, rpc } = fakeDb(order);
    rpc.mockResolvedValueOnce({ data: null, error: new Error("fora do ar") });
    expect(await approveCrmSalesOrder(db, "1")).toBeNull();
    expect(order.status).toBe("pending");
  });
});
