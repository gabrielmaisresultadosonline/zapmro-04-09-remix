import { describe, expect, it, vi, afterEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));

import AccountStatusChip from "./AccountStatusChip";
import { PlanAccessInfoContext, PlanModeContext } from "@/lib/planAccess";
import { isCrmTwoFactorPromptOpen, setCrmTwoFactorToken, settleCrmTwoFactorPrompt } from "@/lib/crmTwoFactorSession";

afterEach(() => { setCrmTwoFactorToken(null); settleCrmTwoFactorPrompt(false); });

describe("topo do CRM: usuário, vencimento e autenticador", () => {
  it("mostra o nome e os dias, fica vermelho sem o código e verde depois de ativar", () => {
    const openPlans = vi.fn();
    render(
      <PlanModeContext.Provider value="paid">
        <PlanAccessInfoContext.Provider value={{ daysLeft: 12, openPlans }}>
          <AccountStatusChip userName="Maria Souza" />
        </PlanAccessInfoContext.Provider>
      </PlanModeContext.Provider>,
    );
    expect(screen.getByText("Maria Souza")).toBeInTheDocument();
    expect(screen.getByText("Vence em 12 dias")).toBeInTheDocument();

    const locked = screen.getByRole("button", { name: "Google Authenticator: ativar com o código" });
    expect(locked.className).toContain("bg-red-600");
    fireEvent.click(locked);
    expect(isCrmTwoFactorPromptOpen()).toBe(true);

    act(() => setCrmTwoFactorToken("a".repeat(64)));
    expect(screen.getByRole("button", { name: "Google Authenticator ativo" }).className).toContain("bg-green-600");

    fireEvent.click(screen.getByText("Vence em 12 dias"));
    expect(openPlans).toHaveBeenCalled();
  });
});
