import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "@/integrations/supabase/client";
import { copyContactsToNumber } from "./whatsappNumbers";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

const rpc = () => vi.mocked((supabase as any).rpc);

beforeEach(() => {
  rpc().mockReset();
});

describe("cópia de contatos entre WhatsApps", () => {
  it("copia do WhatsApp de origem para o de destino do mesmo cadastro e informa quem já existia", async () => {
    rpc().mockResolvedValue({ data: { success: true, copied: 12, skipped: 3 }, error: null });
    const result = await copyContactsToNumber("usuario-1", "origem", "destino");
    expect(rpc()).toHaveBeenCalledWith("crm_copy_contacts_to_number", {
      p_user_id: "usuario-1",
      p_source_number_id: "origem",
      p_target_number_id: "destino",
    });
    expect(result).toEqual({ success: true, copied: 12, skipped: 3 });
  });

  it("não copia quando origem e destino são o mesmo WhatsApp", async () => {
    const result = await copyContactsToNumber("usuario-1", "origem", "origem");
    expect(result.success).toBe(false);
    expect(rpc()).not.toHaveBeenCalled();
  });

  it("devolve o erro do servidor sem contar contatos copiados", async () => {
    rpc().mockResolvedValue({ data: null, error: { message: "O WhatsApp de destino não está conectado" } });
    const result = await copyContactsToNumber("usuario-1", "origem", "destino");
    expect(result).toEqual({ success: false, copied: 0, skipped: 0, error: "O WhatsApp de destino não está conectado" });
  });
});
