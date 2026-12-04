import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { resolveMediaUrl } from "@/lib/mediaUrl";

export type SiteVideoKey = "home" | "onboarding_welcome" | "onboarding_connection" | "onboarding_cloud_api";
export type SiteVideoTranscode = {
  video_key: SiteVideoKey;
  hls_url: string | null;
  transcode_status: string;
  transcode_step: string | null;
  transcode_progress: number;
  transcode_error: string | null;
};

/** Envia ao link assinado do Storage mostrando o progresso real dos bytes. */
export function uploadSignedWithProgress(
  path: string,
  token: string,
  file: File,
  onProgress: (percent: number) => void,
): Promise<void> {
  const base = String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const anonKey = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "");
  const url = `${base}/storage/v1/object/upload/sign/assets/${path}?token=${encodeURIComponent(token)}`;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    if (anonKey) xhr.setRequestHeader("apikey", anonKey);
    xhr.setRequestHeader("Content-Type", "video/mp4");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { onProgress(100); resolve(); }
      else reject(new Error(xhr.status === 413 ? "O servidor recusou o tamanho do arquivo." : `Falha no envio (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("A conexão caiu durante o envio do vídeo."));
    xhr.send(file);
  });
}

/** Playlist HLS pronta de um vídeo do site, ou null (o player usa o MP4). */
export function useSiteVideoHls(key: SiteVideoKey, sourceUrl: string | null | undefined): string | null {
  const [hls, setHls] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setHls(null);
    if (!sourceUrl) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    void (supabase as any).from("sales_video_transcodes")
      .select("hls_url, transcode_status, source_url").eq("video_key", key).maybeSingle()
      .then(({ data }: { data: { hls_url: string | null; transcode_status: string; source_url: string } | null }) => {
        if (active && data?.transcode_status === "ready" && data.hls_url && data.source_url === sourceUrl) {
          setHls(resolveMediaUrl(data.hls_url));
        }
      });
    return () => { active = false; };
  }, [key, sourceUrl]);
  return hls;
}

export function transcodeLabel(t: SiteVideoTranscode | undefined): string {
  if (!t) return "";
  if (t.transcode_status === "ready") return "Streaming adaptativo pronto";
  if (t.transcode_status === "error") return `Erro na transcodificação: ${t.transcode_error || "tente enviar de novo"} (o MP4 continua tocando)`;
  if (t.transcode_status === "processing") return `Transcodificando: ${t.transcode_step || "processando"}`;
  return "Na fila para transcodificar";
}
