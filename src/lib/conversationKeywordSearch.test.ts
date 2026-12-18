import { describe, expect, it } from "vitest";
import {
  buildConversationKeywordResults,
  escapeConversationSearchPattern,
  firstLineContainingKeyword,
  type ConversationKeywordMessageRow,
} from "./conversationKeywordSearch";

describe("pesquisa por palavra-chave nas conversas", () => {
  it("mostra a linha inteira que contém a palavra, mesmo quando há outras linhas", () => {
    const content = "Olá, tudo bem?\nO pagamento pode ser parcelado em 12 vezes.\nFico à disposição.";
    expect(firstLineContainingKeyword(content, "PAGAMENTO")).toBe("O pagamento pode ser parcelado em 12 vezes.");
  });

  it("mostra uma conversa uma única vez e usa a mensagem combinada mais recente", () => {
    const rows: ConversationKeywordMessageRow[] = [
      {
        id: "antiga",
        contact_id: "contato-1",
        content: "Qual o prazo de entrega?",
        created_at: "2026-12-17T10:00:00Z",
        direction: "inbound",
      },
      {
        id: "recente",
        contact_id: "contato-1",
        content: "Conseguimos entregar amanhã de manhã.",
        created_at: "2026-12-17T11:00:00Z",
        direction: "outbound",
      },
      {
        id: "outra",
        contact_id: "contato-2",
        content: "Meu pedido chegou no prazo.",
        created_at: "2026-12-17T12:00:00Z",
        direction: "inbound",
      },
    ];

    const results = buildConversationKeywordResults(rows, "prazo", [
      { id: "contato-1", name: "Maria", wa_id: "5511999999999" },
      { id: "contato-2", name: "João", wa_id: "5511888888888" },
    ]);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ messageId: "outra", contactId: "contato-2" });
    expect(results[1]).toMatchObject({ messageId: "antiga", contactId: "contato-1" });
    expect(results[1].contact).toMatchObject({ name: "Maria" });
  });

  it("trata sinais de porcentagem e sublinhado como texto digitado, não como curinga", () => {
    expect(escapeConversationSearchPattern("100%_\\")).toBe("100\\%\\_\\\\");
  });
});
