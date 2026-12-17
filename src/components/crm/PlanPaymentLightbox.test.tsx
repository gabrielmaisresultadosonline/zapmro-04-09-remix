import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));

import PlanPaymentLightbox from "./PlanPaymentLightbox";
import { COMMERCIAL_ACCESS_RECHECK_EVENT } from "@/lib/commercialAccess";

describe("pagamento do plano dentro do CRM", () => {
  beforeEach(() => {
    invoke.mockReset();
    vi.spyOn(window, "open").mockImplementation(() => null);
  });

  it("gera o pagamento do cadastro logado, confere em tempo real e libera ao aprovar", async () => {
    invoke.mockImplementation(async (name: string) =>
      name === "crm-sales-checkout"
        ? { data: { success: true, order_id: "o1", payment_link: "https://pay.example/x", expires_at: new Date(Date.now() + 900000).toISOString() }, error: null }
        : { data: { status: "approved" }, error: null });
    const recheck = vi.fn();
    window.addEventListener(COMMERCIAL_ACCESS_RECHECK_EVENT, recheck);

    render(<PlanPaymentLightbox open plan="mensal" onClose={() => {}} />);

    await waitFor(() => expect(screen.getByText("Pagamento aprovado!")).toBeInTheDocument());
    expect(invoke).toHaveBeenCalledWith("crm-sales-checkout", { body: { plan: "mensal", renew: true } });
    expect(invoke).toHaveBeenCalledWith("crm-sales-verify", { body: { order_id: "o1" } });
    expect(recheck).toHaveBeenCalled();
    window.removeEventListener(COMMERCIAL_ACCESS_RECHECK_EVENT, recheck);
  });

  it("sem plano escolhido mostra os três planos e só gera o pagamento ao clicar", async () => {
    invoke.mockResolvedValue({ data: { success: false, error: "Entre na sua conta para pagar o plano." }, error: null });
    render(<PlanPaymentLightbox open onClose={() => {}} />);
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Anual/ }));
    await waitFor(() => expect(screen.getByText("Entre na sua conta para pagar o plano.")).toBeInTheDocument());
    expect(invoke).toHaveBeenCalledWith("crm-sales-checkout", { body: { plan: "anual", renew: true } });
  });
});
