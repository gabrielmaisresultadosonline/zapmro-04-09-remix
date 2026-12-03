import { describe, expect, it } from "bun:test";
import { uploadLinkedInteractiveHeader } from "./interactive-header";

describe("cabeçalho de mídia das mensagens interativas", () => {
  it("envia imagem pelo ID da Meta sem retirar texto ou botões", async () => {
    const original = {
      type: "button",
      header: { type: "image", image: { link: "https://exemplo.test/imagem.jpg" } },
      body: { text: "Mensagem" },
      action: { buttons: [{ type: "reply", reply: { id: "ok", title: "Continuar" } }] },
    };

    const prepared = await uploadLinkedInteractiveHeader(original, async header => {
      expect(header).toEqual({ type: "image", url: "https://exemplo.test/imagem.jpg" });
      return "meta-image-id";
    });

    expect(prepared.header).toEqual({ type: "image", image: { id: "meta-image-id" } });
    expect(prepared.body.text).toBe("Mensagem");
    expect(prepared.action.buttons[0].reply.id).toBe("ok");
    expect(original.header.image.link).toBe("https://exemplo.test/imagem.jpg");
  });

  it("também prepara vídeo pelo ID da Meta", async () => {
    const prepared = await uploadLinkedInteractiveHeader(
      { header: { type: "video", video: { link: "https://exemplo.test/video.mp4" } } },
      async () => "meta-video-id",
    );
    expect(prepared.header.video).toEqual({ id: "meta-video-id" });
  });

  it("não repete o upload de uma mídia que já tem ID", async () => {
    let uploads = 0;
    const interactive = { header: { type: "image", image: { id: "existing-id" } } };
    const prepared = await uploadLinkedInteractiveHeader(interactive, async () => {
      uploads++;
      return "new-id";
    });
    expect(prepared).toBe(interactive);
    expect(uploads).toBe(0);
  });

  it("não aceita continuar sem o ID confirmado pela Meta", async () => {
    await expect(uploadLinkedInteractiveHeader(
      { header: { type: "image", image: { link: "https://exemplo.test/imagem.jpg" } } },
      async () => "",
    )).rejects.toThrow("não confirmou");
  });
});
