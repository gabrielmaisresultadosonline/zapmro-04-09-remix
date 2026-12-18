import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "@/integrations/supabase/client";
import { searchConversationMessages } from "./conversationKeywordSearch";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

type QueryChain = {
  select: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  or: ReturnType<typeof vi.fn>;
  ilike: ReturnType<typeof vi.fn>;
  order: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
};

let chain: QueryChain;

beforeEach(() => {
  chain = {
    select: vi.fn(),
    eq: vi.fn(),
    or: vi.fn(),
    ilike: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
  };
  chain.select.mockReturnValue(chain);
  chain.eq.mockReturnValue(chain);
  chain.or.mockReturnValue(chain);
  chain.ilike.mockReturnValue(chain);
  chain.order.mockReturnValue(chain);
  chain.limit.mockResolvedValue({ data: [], error: null });
  vi.mocked(supabase.from).mockReturnValue(chain as never);
});

describe("consulta da pesquisa nas conversas", () => {
  it("procura o texto literal somente no cadastro e no WhatsApp principal aberto", async () => {
    await searchConversationMessages({
      query: "100%_",
      userId: "usuario-1",
      activeNumberId: "principal",
      primaryNumberId: "principal",
    });

    expect(supabase.from).toHaveBeenCalledWith("crm_messages");
    expect(chain.eq).toHaveBeenCalledWith("user_id", "usuario-1");
    expect(chain.ilike).toHaveBeenCalledWith("content", "%100\\%\\_%");
    expect(chain.or).toHaveBeenCalledWith("is_deleted.is.null,is_deleted.eq.false");
    expect(chain.or).toHaveBeenCalledWith("whatsapp_number_id.eq.principal,whatsapp_number_id.is.null");
  });

  it("não inclui mensagens antigas sem número quando outro WhatsApp está aberto", async () => {
    await searchConversationMessages({
      query: "pagamento",
      userId: "usuario-1",
      activeNumberId: "secundario",
      primaryNumberId: "principal",
    });

    expect(chain.eq).toHaveBeenCalledWith("whatsapp_number_id", "secundario");
    expect(chain.or).toHaveBeenCalledTimes(1);
  });
});
