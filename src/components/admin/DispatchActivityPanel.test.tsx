import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import DispatchActivityPanel from "./DispatchActivityPanel";
import { adminRead } from "@/lib/adminCentralApi";

vi.mock("@/lib/adminCentralApi", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/adminCentralApi")>(),
  adminRead: vi.fn(),
}));

const identity = {
  user_id: "user-1", email: "cliente@example.com", full_name: "Cliente Monitor",
  whatsapp_number_id: "number-1", display_phone_number: "5511888888888",
  number_label: "Principal", verified_name: "Empresa Monitor",
};

const populated = {
  success: true,
  generated_at: "2026-12-17T13:30:00Z",
  broadcasts: [{
    ...identity, id: "broadcast-1", name: "Recuperação de vendas", status: "running", type: "template",
    total_count: 10, queued_count: 6, processing_count: 1, stale_processing_count: 0,
    sent_count: 2, failed_count: 1, skipped_count: 0, next_run_at: "2026-12-17T13:35:00Z",
    last_heartbeat_at: "2026-12-17T13:29:00Z", last_activity_at: "2026-12-17T13:29:00Z",
    created_at: "2026-12-17T12:00:00Z", last_error: null,
  }],
  scheduled_messages: [{ ...identity, action: "sendTemplate", pending_count: 3, processing_count: 1, next_at: "2026-12-17T15:00:00Z", last_updated_at: "2026-12-17T13:00:00Z" }],
  ai_replies: [{ ...identity, pending_count: 2, processing_count: 0, next_at: "2026-12-17T13:31:00Z", last_updated_at: "2026-12-17T13:30:00Z" }],
  flow_waits: [{ ...identity, flow_id: "flow-1", flow_name: "Pós-venda", wait_type: "delay", contact_count: 4, next_at: "2026-12-17T14:00:00Z", last_updated_at: "2026-12-17T13:00:00Z" }],
};

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DispatchActivityPanel creds={{ email: "admin@example.com", password: "ficticia" }} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("DispatchActivityPanel", () => {
  it("shows each internal queue by account and WhatsApp without exposing recipients", async () => {
    vi.mocked(adminRead).mockResolvedValue(populated as unknown as Awaited<ReturnType<typeof adminRead>>);
    renderPanel();

    expect(await screen.findByText("Recuperação de vendas")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Listas de disparo não concluídas" })).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("Em andamento")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Mensagens agendadas por número" })).getByText("Template agendado")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Respostas do Agente I.A. por número" })).toBeInTheDocument();
    expect(screen.getByText("Pós-venda")).toBeInTheDocument();
    expect(screen.getAllByText("5511888888888", { exact: false }).length).toBeGreaterThan(0);
    expect(screen.queryByText("5511999999999")).not.toBeInTheDocument();
    expect(screen.getByText(/Envios feitos por fora/)).toBeInTheDocument();
  });

  it("filters every queue and reports an empty search", async () => {
    vi.mocked(adminRead).mockResolvedValue(populated as unknown as Awaited<ReturnType<typeof adminRead>>);
    renderPanel();
    await screen.findByText("Recuperação de vendas");

    fireEvent.change(screen.getByLabelText("Buscar por cadastro, e-mail, WhatsApp ou nome da lista"), { target: { value: "Pós-venda" } });
    expect(screen.queryByText("Recuperação de vendas")).not.toBeInTheDocument();
    expect(screen.getByText("Pós-venda")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Buscar por cadastro, e-mail, WhatsApp ou nome da lista"), { target: { value: "não existe" } });
    expect(await screen.findByText("Nenhuma atividade encontrada para esta busca.")).toBeInTheDocument();
  });

  it("distinguishes an actually empty monitor from a loading screen", async () => {
    vi.mocked(adminRead).mockResolvedValue({ success: true, generated_at: "2026-12-17T13:30:00Z", broadcasts: [], scheduled_messages: [], ai_replies: [], flow_waits: [] } as unknown as Awaited<ReturnType<typeof adminRead>>);
    renderPanel();
    expect(await screen.findByText("Nenhum envio interno pendente ou em andamento no momento.")).toBeInTheDocument();
    expect(screen.queryByText("Carregando filas de envio…")).not.toBeInTheDocument();
  });
});
