import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NumberContentCopyDialog } from "./NumberContentCopyDialog";
import * as numbersLib from "@/lib/whatsappNumbers";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock("@/lib/crmTwoFactorSession", () => ({ requestCrmTwoFactor: vi.fn().mockResolvedValue(true) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/whatsappNumbers", () => ({
  copyContactsToNumber: vi.fn(),
  copyFlowsToNumber: vi.fn(),
  countNumberContacts: vi.fn(),
  describeNumber: (n: { label: string }) => n.label,
  fetchUserFlows: vi.fn(),
  fetchUserTemplates: vi.fn(),
  isNumberConnected: (n: { connected: boolean }) => n.connected,
}));

const source = { id: "origem", label: "Número antigo", connected: false } as never;
const target = { id: "destino", label: "Número novo", connected: true } as never;

beforeEach(() => {
  vi.mocked(numbersLib.fetchUserFlows).mockResolvedValue([]);
  vi.mocked(numbersLib.fetchUserTemplates).mockResolvedValue([]);
  vi.mocked(numbersLib.countNumberContacts).mockResolvedValue(40);
  vi.mocked(numbersLib.copyContactsToNumber).mockReset();
  vi.mocked(numbersLib.copyContactsToNumber).mockResolvedValue({ success: true, copied: 37, skipped: 3 });
});

describe("copiar conteúdos de um WhatsApp desconectado", () => {
  it("copia os contatos para o WhatsApp conectado escolhido e mostra quantos já existiam", async () => {
    render(<NumberContentCopyDialog userId="usuario-1" source={source} numbers={[source, target]} onClose={() => {}} />);
    const copyButton = screen.getByRole("button", { name: "Copiar selecionados" });
    fireEvent.click(await screen.findByLabelText(/Copiar todos os 40 contatos/));
    fireEvent.click(copyButton);
    await waitFor(() => expect(numbersLib.copyContactsToNumber).toHaveBeenCalledWith("usuario-1", "origem", "destino"));
    expect(await screen.findByText(/37 contato\(s\) copiado\(s\) • 3 já existiam no destino/)).toBeInTheDocument();
  });

  it("não copia contatos quando a opção não foi marcada", async () => {
    render(<NumberContentCopyDialog userId="usuario-1" source={source} numbers={[source, target]} onClose={() => {}} />);
    await screen.findByLabelText(/Copiar todos os 40 contatos/);
    expect(screen.getByRole("button", { name: "Copiar selecionados" })).toBeDisabled();
    expect(numbersLib.copyContactsToNumber).not.toHaveBeenCalled();
  });
});
