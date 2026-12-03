import { beforeEach, describe, expect, it } from "bun:test";
import { executeVisualNode } from "./flow-executor";

const IMAGE_URL = "https://api.exemplo.test/storage/v1/object/public/crm-media/flows/imagem.jpg";
const contactId = "contact-1";
const flow = { id: "flow-1", user_id: "user-1", nodes: [], edges: [] };
const node = {
  id: "node-1",
  type: "message",
  data: {
    text: "Mensagem com imagem",
    imageUrl: IMAGE_URL,
    buttons: [{ id: "ok", text: "Continuar" }],
  },
};

function mockSupabase(invoke: (body: any) => Promise<any>) {
  const query = (table: string) => {
    let selected = "";
    const builder: any = {
      select(fields: string) { selected = fields; return builder; },
      eq() { return builder; },
      update() { return builder; },
      maybeSingle() {
        if (table === "crm_contacts" && selected.includes("current_flow_id")) {
          return Promise.resolve({ data: { current_flow_id: flow.id, flow_state: "running" }, error: null });
        }
        if (table === "crm_contacts") {
          return Promise.resolve({ data: { whatsapp_number_id: "number-1" }, error: null });
        }
        if (table === "crm_whatsapp_numbers") {
          return Promise.resolve({
            data: { meta_phone_number_id: "phone-1", meta_access_token: "token-1", user_id: "user-1" },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      },
      then(resolve: (value: any) => any) { return Promise.resolve({ error: null }).then(resolve); },
    };
    return builder;
  };

  return {
    from: query,
    functions: {
      invoke: async (_name: string, options: any) => invoke(options.body),
    },
  };
}

beforeEach(() => {
  (globalThis as any).Deno = { env: { get: () => "service-key" } };
});

describe("falha de mensagem interativa com imagem", () => {
  it("envia uma só vez e preserva a imagem quando a Meta confirma", async () => {
    const calls: any[] = [];
    const supabase = mockSupabase(async (body) => {
      calls.push(body);
      return { data: { success: true, messageId: "first-message" }, error: null };
    });

    await expect(executeVisualNode(supabase, flow, node, contactId, "5511999999999"))
      .resolves.toMatchObject({ success: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].interactive.header.image.link).toBe(IMAGE_URL);
    expect(calls[0].interactive.body.text).toBe("Mensagem com imagem");
  });

  it("não reenvia sem imagem quando a Meta recusa a primeira tentativa", async () => {
    const calls: any[] = [];
    const supabase = mockSupabase(async (body) => {
      calls.push(body);
      if (calls.length === 1) {
        return { data: { success: false, error: "(#131000) Something went wrong", metaError: { code: 131000 } }, error: null };
      }
      return { data: { success: true, messageId: "second-message" }, error: null };
    });

    await expect(executeVisualNode(supabase, flow, node, contactId, "5511999999999"))
      .rejects.toThrow("131000");
    expect(calls).toHaveLength(1);
    expect(calls[0].interactive.header.image.link).toBe(IMAGE_URL);
  });

  it("não repete um envio cuja resposta foi perdida", async () => {
    const calls: any[] = [];
    const supabase = mockSupabase(async (body) => {
      calls.push(body);
      return { data: null, error: new Error("tempo esgotado") };
    });

    await expect(executeVisualNode(supabase, flow, node, contactId, "5511999999999"))
      .rejects.toThrow("tempo esgotado");
    expect(calls).toHaveLength(1);
  });

  it("interrompe o bloco quando o botão de link falha", async () => {
    const calls: any[] = [];
    const linkNode = {
      id: "node-link",
      type: "message",
      data: { text: "Abra o link", buttons: [{ text: "Abrir", url: "https://exemplo.test" }] },
    };
    const supabase = mockSupabase(async (body) => {
      calls.push(body);
      return { data: { success: false, error: "Meta recusou o botão" }, error: null };
    });

    await expect(executeVisualNode(supabase, flow, linkNode, contactId, "5511999999999"))
      .rejects.toThrow("Meta recusou o botão");
    expect(calls).toHaveLength(1);
  });
});
