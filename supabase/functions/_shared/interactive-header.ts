export type LinkedInteractiveHeader = {
  type: "image" | "video";
  url: string;
};

export function getLinkedInteractiveHeader(interactive: any): LinkedInteractiveHeader | null {
  const type = interactive?.header?.type;
  if (type !== "image" && type !== "video") return null;
  const media = interactive.header[type];
  if (media?.id) return null;
  const url = String(media?.link || "").trim();
  if (!/^https?:\/\//i.test(url)) return null;
  return { type, url };
}

/**
 * Substitui somente o link do cabeçalho pelo ID recém-enviado à Meta.
 * Texto, botões e o objeto original permanecem intactos.
 */
export async function uploadLinkedInteractiveHeader(
  interactive: any,
  upload: (header: LinkedInteractiveHeader) => Promise<string>,
): Promise<any> {
  const linked = getLinkedInteractiveHeader(interactive);
  if (!linked) return interactive;

  const mediaId = String(await upload(linked) || "").trim();
  if (!mediaId) throw new Error("A Meta não confirmou o cadastro da mídia.");

  return {
    ...interactive,
    header: {
      type: linked.type,
      [linked.type]: { id: mediaId },
    },
  };
}
