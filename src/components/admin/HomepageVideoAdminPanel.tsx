import { useCallback, useEffect, useState } from "react";
import { BarChart3, CheckCircle2, Eye, Film, Loader2, MapPin, RefreshCw, Upload, Users, Video } from "lucide-react";
import { toast } from "sonner";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { transcodeLabel, uploadSignedWithProgress, type SiteVideoTranscode } from "@/lib/siteVideos";
import { Progress } from "@/components/ui/progress";
import { adminCall, adminErrorMessage, adminRead, isUnconfirmed, type AdminCreds } from "@/lib/adminCentralApi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

type HomepageVideo = {
  video_url: string | null;
  file_name: string | null;
  file_size: number | null;
  updated_at: string | null;
};

type RegionStat = { country: string; region: string; city: string; visitors: number };
type Stats = {
  pageViews: number;
  uniqueVisitors: number;
  started: number;
  fiftyPercent: number;
  completed: number;
  regions: RegionStat[];
};

const emptyStats: Stats = { pageViews: 0, uniqueVisitors: 0, started: 0, fiftyPercent: 0, completed: 0, regions: [] };

function formatBytes(value: number | null): string {
  if (!value) return "";
  return `${(value / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

export default function HomepageVideoAdminPanel({ creds }: { creds: AdminCreds | null }) {
  const [video, setVideo] = useState<HomepageVideo | null>(null);
  const [stats, setStats] = useState<Stats>(emptyStats);
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [transcode, setTranscode] = useState<SiteVideoTranscode | undefined>();

  const loadTranscode = useCallback(async () => {
    if (!creds) return;
    try {
      const data = await adminRead<{ transcodes?: SiteVideoTranscode[] }>("site_video_transcodes", creds);
      setTranscode((data.transcodes || []).find((t) => t.video_key === "home"));
    } catch { /* painel continua funcionando */ }
  }, [creds]);

  useEffect(() => { void loadTranscode(); }, [loadTranscode]);
  const [restarting, setRestarting] = useState(false);
  const restartTranscode = async () => {
    if (!creds || restarting) return;
    setRestarting(true);
    try {
      await adminCall("site_video_transcode_restart", creds, { video_key: "home" }, { timeoutMs: 60000 });
      toast.success("Transcodificação enviada para a fila do servidor.");
    } catch (error) {
      toast.error(adminErrorMessage(error, "Não foi possível iniciar a transcodificação"));
    } finally {
      await loadTranscode();
      setRestarting(false);
    }
  };
  useEffect(() => {
    if (!transcode || !["pending", "processing"].includes(transcode.transcode_status)) return;
    const timer = window.setInterval(() => void loadTranscode(), 4000);
    return () => window.clearInterval(timer);
  }, [transcode, loadTranscode]);

  const load = useCallback(async () => {
    if (!creds) return;
    setLoading(true);
    try {
      const data = await adminRead<{ stats?: Stats; video?: HomepageVideo | null }>("homepage_video_stats", creds);
      setStats({ ...emptyStats, ...(data.stats || {}) });
      setVideo(data.video || null);
    } catch (error) {
      toast.error(adminErrorMessage(error, "Não foi possível carregar as estatísticas"));
    } finally {
      setLoading(false);
    }
  }, [creds]);

  useEffect(() => { void load(); }, [load]);

  const chooseFile = (selected: File | null) => {
    if (!selected) return setFile(null);
    const isMp4 = selected.type === "video/mp4" || selected.name.toLowerCase().endsWith(".mp4");
    if (!isMp4) {
      toast.error("Escolha um arquivo MP4.");
      return;
    }
    if (selected.size <= 0 || selected.size > MAX_VIDEO_BYTES) {
      toast.error("O vídeo MP4 deve ter no máximo 500 MB.");
      return;
    }
    setFile(selected);
  };

  const upload = async () => {
    if (!creds || !file || uploading) return;
    setUploading(true);
    try {
      const prepared = await adminCall<{ path: string; token: string }>("homepage_video_prepare_upload", creds, {
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || "video/mp4",
      });
      setUploadPct(0);
      await uploadSignedWithProgress(prepared.path, prepared.token, file, setUploadPct);

      const saved = await adminCall<{ video?: HomepageVideo }>("homepage_video_save", creds, {
        path: prepared.path,
        fileName: file.name,
        fileSize: file.size,
        fileType: "video/mp4",
      });
      setVideo(saved.video || null);
      setFile(null);
      setFileKey((value) => value + 1);
      toast.success("Vídeo enviado e publicado na página inicial.");
      await load();
      await loadTranscode();
    } catch (error) {
      if (isUnconfirmed(error)) {
        toast.error("A confirmação demorou. Atualize o painel antes de tentar de novo para não repetir o envio.");
        await load();
      } else {
        toast.error(adminErrorMessage(error, "Não foi possível enviar o vídeo"));
      }
    } finally {
      setUploading(false);
    }
  };

  const cards = [
    { label: "Acessos à página inicial", value: stats.pageViews, icon: Eye, hint: "visitas registradas" },
    { label: "Visitantes únicos", value: stats.uniqueVisitors, icon: Users, hint: "códigos anônimos por navegador" },
    { label: "Começaram a assistir", value: stats.started, icon: Video, hint: "clicaram para assistir" },
    { label: "Assistiram 50%", value: stats.fiftyPercent, icon: BarChart3, hint: "alcançaram metade do vídeo" },
    { label: "Assistiram até o fim", value: stats.completed, icon: CheckCircle2, hint: "chegaram ao encerramento" },
  ];

  return (
    <div className="space-y-5">
      <Card className="border-[#E8F5F1] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-[#25D366]/10 p-2.5 text-[#128C7E]"><Film className="h-6 w-6" /></div>
            <div>
              <h2 className="text-lg font-bold text-[#075E54]">Vídeo da página inicial</h2>
              <p className="mt-1 text-sm text-[#128C7E]/70">Envie o MP4 exibido abaixo do texto principal, acima dos botões de plano e teste grátis.</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={load} disabled={loading || uploading} className="border-[#E8F5F1] bg-white text-[#075E54]">
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />Atualizar
          </Button>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-[#E8F5F1] bg-[#F8FCFA] p-4">
            <Label htmlFor="homepage-video-upload">Novo vídeo MP4 (até 500 MB)</Label>
            <Input
              key={fileKey}
              id="homepage-video-upload"
              type="file"
              accept="video/mp4,.mp4"
              disabled={uploading}
              onChange={(event) => chooseFile(event.target.files?.[0] || null)}
              className="bg-white"
            />
            {file && <p className="text-xs text-slate-600">Selecionado: <strong>{file.name}</strong> · {formatBytes(file.size)}</p>}
            <Button onClick={upload} disabled={!file || uploading} className="bg-[#25D366] text-white hover:bg-[#128C7E]">
              {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              {uploading ? "Enviando e confirmando..." : "Enviar e publicar vídeo"}
            </Button>
            {uploading && (
              <div className="space-y-1">
                <Progress value={uploadPct} aria-label="Progresso do envio" />
                <p className="text-xs text-[#128C7E]">{uploadPct < 100 ? `Enviando: ${uploadPct}%` : "Confirmando o arquivo no servidor..."} Não feche esta página.</p>
              </div>
            )}
            {transcode && !uploading && (
              <div className="space-y-1">
                {transcode.transcode_status !== "ready" && transcode.transcode_status !== "error" && <Progress value={transcode.transcode_progress} aria-label="Progresso da transcodificação" />}
                <p className="text-xs text-[#128C7E]">{transcodeLabel(transcode)}{transcode.transcode_status === "processing" ? ` · ${transcode.transcode_progress}%` : ""}</p>
                {transcode.transcode_status !== "processing" && (
                  <Button variant="outline" size="sm" disabled={restarting} onClick={() => void restartTranscode()}>
                    {restarting ? "Enviando…" : transcode.transcode_status === "ready" ? "Transcodificar novamente" : "Iniciar transcodificação"}
                  </Button>
                )}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-slate-500">Ao substituir, o vídeo anterior deixa de aparecer na página, mas seu arquivo não é apagado automaticamente.</p>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
            {video?.video_url ? (
              <video src={resolveMediaUrl(video.video_url)} controls playsInline preload="metadata" className="aspect-video h-full w-full object-contain" aria-label="Prévia do vídeo atual da página inicial" />
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center px-5 text-center text-white/70">
                <Film className="mb-3 h-10 w-10" />
                <p className="text-sm">Nenhum vídeo publicado ainda.</p>
              </div>
            )}
          </div>
        </div>
        {video?.file_name && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge variant="outline" className="border-[#25D366]/30 text-[#128C7E]">Vídeo atual</Badge>
            <span>{video.file_name}</span><span>·</span><span>{formatBytes(video.file_size)}</span>
            {video.updated_at && <><span>·</span><span>Atualizado em {new Date(video.updated_at).toLocaleString("pt-BR")}</span></>}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {cards.map(({ label, value, icon: Icon, hint }) => (
          <Card key={label} className="border-[#E8F5F1] bg-white p-4">
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-[#25D366]/10 text-[#128C7E]"><Icon className="h-5 w-5" /></div>
            <div className="text-2xl font-bold tabular-nums text-[#075E54]">{Number(value || 0).toLocaleString("pt-BR")}</div>
            <p className="mt-1 text-xs font-semibold text-[#075E54]">{label}</p>
            <p className="mt-1 text-[10px] leading-relaxed text-slate-500">{hint}</p>
          </Card>
        ))}
      </div>

      <Card className="overflow-hidden border-[#E8F5F1] bg-white">
        <div className="flex items-start gap-3 border-b border-[#E8F5F1] p-4">
          <MapPin className="mt-0.5 h-5 w-5 text-[#128C7E]" />
          <div>
            <h3 className="font-bold text-[#075E54]">Região dos visitantes</h3>
            <p className="text-xs text-slate-500">Estimativa aproximada pelo IP. O endereço IP não é salvo nem exibido.</p>
          </div>
        </div>
        {stats.regions.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">As regiões aparecerão depois dos primeiros acessos.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-[#F0FBF7] text-xs uppercase tracking-wide text-[#128C7E]">
                <tr><th className="px-4 py-3">País</th><th className="px-4 py-3">Estado / região</th><th className="px-4 py-3">Cidade</th><th className="px-4 py-3 text-right">Visitantes</th></tr>
              </thead>
              <tbody className="divide-y divide-[#E8F5F1]">
                {stats.regions.map((item, index) => (
                  <tr key={`${item.country}-${item.region}-${item.city}-${index}`}>
                    <td className="px-4 py-3 font-medium text-[#075E54]">{item.country}</td>
                    <td className="px-4 py-3 text-slate-600">{item.region || "Não identificada"}</td>
                    <td className="px-4 py-3 text-slate-600">{item.city || "Não identificada"}</td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-[#075E54]">{item.visitors.toLocaleString("pt-BR")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
