import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConversationKeywordResults } from "./ConversationKeywordResults";
import { searchConversationMessages } from "@/lib/conversationKeywordSearch";

vi.mock("@/lib/conversationKeywordSearch", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/conversationKeywordSearch")>(),
  searchConversationMessages: vi.fn(),
}));

const contacts = [
  { id: "contato-1", name: "Maria Souza", wa_id: "5511999999999" },
  { id: "contato-2", name: "João Lima", wa_id: "5511888888888" },
];

beforeEach(() => {
  vi.mocked(searchConversationMessages).mockReset();
});

describe("resultados da pesquisa nas conversas", () => {
  it("lista quem tem a palavra e abre diretamente a conversa ao clicar", async () => {
    vi.mocked(searchConversationMessages).mockResolvedValue([
      {
        id: "mensagem-1",
        contact_id: "contato-1",
        content: "Olá!\nQuero pagamento parcelado no cartão, por favor.",
        created_at: "2026-12-17T12:00:00Z",
        direction: "inbound",
      },
      {
        id: "mensagem-2",
        contact_id: "contato-2",
        content: "Já fiz o pagamento.",
        created_at: "2026-12-17T11:00:00Z",
        direction: "inbound",
      },
    ]);
    const onOpenContact = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <ConversationKeywordResults
          query="pagamento"
          userId="usuario-1"
          activeNumberId="numero-1"
          primaryNumberId="numero-1"
          contacts={contacts}
          getContactName={(contact) => String(contact.name || contact.wa_id || "")}
          onOpenContact={onOpenContact}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Quero pagamento parcelado no cartão, por favor.")).toBeInTheDocument();
    expect(screen.getByText("Já fiz o pagamento.")).toBeInTheDocument();
    expect(screen.getByText("2 conversas encontradas")).toBeInTheDocument();
    expect(searchConversationMessages).toHaveBeenCalledWith({
      query: "pagamento",
      userId: "usuario-1",
      activeNumberId: "numero-1",
      primaryNumberId: "numero-1",
    });

    fireEvent.click(screen.getByRole("button", { name: "Abrir conversa com Maria Souza" }));
    expect(onOpenContact).toHaveBeenCalledWith(contacts[0]);
  });
});
