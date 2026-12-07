import { useCallback, useEffect, useState } from "react";
import { Film, Loader2, Megaphone, RefreshCw, Save, Upload } from "lucide-react";
import { toast } from "sonner";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { transcodeLabel, uploadSignedWithProgress, type SiteVideoTranscode } from "@/lib/siteVideos";
import { Progress } from "@/components/ui/progress";
import { adminCall, adminErrorMessage, adminRead, isUnconfirmed, type AdminCreds } from "@/lib/adminCentralApi";
import { DEFAULT_CONNECTION_EXPLANATION, DEFAULT_ONBOARDING_BANNER_TEXT, ONBOARDING_VIDEO_SLOTS, onboardingVideoKey, type OnboardingVideoSlot, type OnboardingSettings } from "@/lib/onboarding";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
type VideoSlot = OnboardingVideoSlot;
type SelectedFiles = Record<VideoSlot, File | null>;

const emptySettings: OnboardingSettings = {
  welcome_video_url: null,
  welcome_file_name: null,
  welcome_file_size: null,
  welcome_updated_at: null,
  connection_video_url: null,
  connection_file_name: null,
  connection_file_size: null,
  connection_updated_at: null,
  connection_explanation: DEFAULT_CONNECTION_EXPLANATION,
  banner_enabled: false,
  banner_text: DEFAULT_ONBOARDING_BANNER_TEXT,
};

function formatBytes(value: number | null): string {
  if (!value) return "";
  return `${(value / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

export default function OnboardingAdminPanel({ creds }: { creds: AdminCreds | null }) {
  const [settings, setSettings] = useState<OnboardingSettings>(emptySettings);
  const [files, setFiles] = useState<SelectedFiles>({ welcome: null, connection: null, cloud_api: null });
  const [fileKeys, setFileKeys] = useState<Record<VideoSlot, number>>({ welcome: 0, connection: 0, cloud_api: 0 });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<VideoSlot | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [transcodes, setTranscodes] = useState<SiteVideoTranscode[]>([]);

  const loadTranscodes = useCallback(async () => {
    if (!creds) return;
    try {
      const data = await adminRead<{ transcodes?: SiteVideoTranscode[] }>("site_video_transcodes", creds);
      setTranscodes(data.transcodes || []);
    } catch { /* painel continua funcionando */ }
  }, [creds]);

  useEffect(() => { void loadTranscodes(); }, [loadTranscodes]);
  const [restarting, setRestarting] = useState<string | null>(null);
  const restartTranscode = async (videoKey: string) => {
    if (!creds || restarting) return;
    setRestarting(videoKey);
    try {
      await adminCall("site_video_transcode_restart", creds, { video_key: videoKey }, { timeoutMs: 60000 });
      toast.success("Transcodificação enviada para a fila do servidor.");
    } catch (error) {
      toast.error(adminErrorMessage(error, "Não foi possível iniciar a transcodificação"));
    } finally {
      // Mesmo após timeout a escrita pode ter acontecido: reconcilia com o servidor.
      await loadTranscodes();
      setRestarting(null);
    }
  };
  useEffect(() => {
    if (!transcodes.some((t) => t.video_key !== "home" && ["pending", "processing"].includes(t.transcode_status))) return;
    const timer = window.setInterval(() => void loadTranscodes(), 4000);
    return () => window.clearInterval(timer);
  }, [transcodes, loadTranscodes]);

  const load = useCallback(async () => {
    if (!creds) return;
    setLoading(true);
    try {
      const data = await adminRead<{ settings?: OnboardingSettings | null }>("onboarding_get", creds);
      setSettings({ ...emptySettings, ...(data.settings || {}) });
    } catch (error) {
      toast.error(adminErrorMessage(error, "Não foi possível carregar o cadastro inicial"));
    } finally {
      setLoading(false);
    }
  }, [creds]);

  useEffect(() => { void load(); }, [load]);

  const chooseFile = (slot: VideoSlot, selected: File | null) => {
    if (!selected) {
      setFiles((current) => ({ ...current, [slot]: null }));
      return;
    }
    if (!(selected.type === "video/mp4" || selected.name.toLowerCase().endsWith(".mp4"))) {
      toast.error("Escolha um arquivo MP4.");
      return;
    }
    if (selected.size <= 0 || selected.size > MAX_VIDEO_BYTES) {
      toast.error("O vídeo MP4 deve ter no máximo 500 MB.");
      return;
    }
    setFiles((current) => ({ ...current, [slot]: selected }));
  };

  const saveSettings = async () => {
    if (!creds || saving) return;
    if (!settings.connection_explanation.trim()) {
      toast.error("Escreva a explicação da conexão.");
      return;
    }
    if (settings.banner_enabled && !settings.banner_text.trim()) {
      toast.error("Escreva o texto da tarja ou desative sua exibição.");
      return;
    }
    setSaving(true);
    try {
      const saved = await adminCall<{ settings?: OnboardingSettings }>("onboarding_save", creds, {
        connectionExplanation: settings.connection_explanation.trim(),
        bannerEnabled: settings.banner_enabled,
        bannerText: settings.banner_text.trim(),
      });
      setSettings({ ...emptySettings, ...(saved.settings || {}) });
      toast.success("Textos e tarja do cadastro inicial salvos.");
    } catch (error) {
      if (isUnconfirmed(error)) {
        toast.error("A confirmação demorou. Atualize o painel antes de salvar novamente.");
        await load();
      } else {
        toast.error(adminErrorMessage(error, "Não foi possível salvar o cadastro inicial"));
      }
    } finally {
      setSaving(false);
    }
  };

  const upload = async (slot: VideoSlot) => {
    const file = files[slot];
    if (!creds || !file || uploadingSlot) return;
    setUploadingSlot(slot);
    try {
      const prepared = await adminCall<{ path: string; token: string }>("onboarding_video_prepare_upload", creds, {
        slot,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || "video/mp4",
      });
      setUploadPct(0);
      await uploadSignedWithProgress(prepared.path, prepared.token, file, setUploadPct);

      const saved = await adminCall<{ settings?: OnboardingSettings }>("onboarding_video_save", creds, {
        slot,
        path: prepared.path,
        fileName: file.name,
        fileSize: file.size,
      });
      setSettings({ ...emptySettings, ...(saved.settings || {}) });
      setFiles((current) => ({ ...current, [slot]: null }));
      setFileKeys((current) => ({ ...current, [slot]: current[slot] + 1 }));
      toast.success(slot === "welcome" ? "Vídeo de boas-vindas publicado." : "Vídeo de conexão publicado.");
      await loadTranscodes();
    } catch (error) {
      if (isUnconfirmed(error)) {
        toast.error("A confirmação demorou. Atualize o painel antes de tentar de novo para não repetir o envio.");
        await load();
      } else {
        toast.error(adminErrorMessage(error, "Não foi possível enviar o vídeo"));
      }
    } finally {
      setUploadingSlot(null);
    }
  };

  const videoCard = (slot: VideoSlot) => {
    const titles = { welcome: "Vídeo principal de boas-vindas", connection: "Tutorial de Coexistência", cloud_api: "Tutorial da Cloud API Meta" };
    const title = titles[slot];
    const url = settings[`${slot}_video_url`] || null;
    const fileName = settings[`${slot}_file_name`];
    const fileSize = settings[`${slot}_file_size`];
    const updatedAt = settings[`${slot}_updated_at`];
    const busy = uploadingSlot === slot;
    const transcode = transcodes.find((t) => t.video_key === onboardingVideoKey(slot));

    return (
      <Card className="border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-start gap-3">
          <div className="rounded-lg bg-primary/10 p-2 text-primary"><Film className="h-5 w-5" /></div>
          <div>
            <h3 className="font-bold text-card-foreground">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {slot === "welcome" ? "Vídeo do painel de boas-vindas." : slot === "connection" ? "Abre no card Conectar via Coexistência. O vídeo já publicado é preservado." : "Abre no card Conectar direto na Cloud API Meta."}
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-border bg-muted">
          {url ? (
            <video key={url} src={resolveMediaUrl(url)} controls playsInline preload="metadata" className="aspect-video h-auto w-full object-contain" aria-label={`Prévia: ${title}`} />
          ) : (
            <div className="flex aspect-video items-center justify-center px-4 text-center text-sm text-muted-foreground">Nenhum MP4 publicado neste espaço.</div>
          )}
        </div>
        {fileName && (
          <p className="mt-2 break-words text-[11px] text-muted-foreground">
            {fileName} {fileSize ? `· ${formatBytes(fileSize)}` : ""} {updatedAt ? `· ${new Date(updatedAt).toLocaleString("pt-BR")}` : ""}
          </p>
        )}

        <div className="mt-4 space-y-2">
          <Label htmlFor={`onboarding-${slot}-video`}>Substituir por MP4 (até 500 MB)</Label>
          <Input
            key={fileKeys[slot]}
            id={`onboarding-${slot}-video`}
            type="file"
            accept="video/mp4,.mp4"
            disabled={Boolean(uploadingSlot)}
            onChange={(event) => chooseFile(slot, event.target.files?.[0] || null)}
          />
          {files[slot] && <p className="text-xs text-muted-foreground">Selecionado: <strong>{files[slot]?.name}</strong> · {formatBytes(files[slot]?.size || 0)}</p>}
          <Button onClick={() => void upload(slot)} disabled={!files[slot] || Boolean(uploadingSlot)} className="w-full sm:w-auto">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            {busy ? "Enviando e confirmando..." : "Enviar e publicar"}
          </Button>
          {busy && (
            <div className="space-y-1">
              <Progress value={uploadPct} aria-label="Progresso do envio" />
              <p className="text-xs text-muted-foreground">{uploadPct < 100 ? `Enviando: ${uploadPct}%` : "Confirmando o arquivo no servidor..."} Não feche esta página.</p>
            </div>
          )}
          {transcode && !busy && (
            <div className="space-y-1">
              {transcode.transcode_status !== "ready" && transcode.transcode_status !== "error" && <Progress value={transcode.transcode_progress} aria-label="Progresso da transcodificação" />}
              <p className="text-xs text-muted-foreground">{transcodeLabel(transcode)}{transcode.transcode_status === "processing" ? ` · ${transcode.transcode_progress}%` : ""}</p>
              {transcode.transcode_status !== "processing" && (
                <Button variant="outline" size="sm" disabled={restarting !== null} onClick={() => void restartTranscode(transcode.video_key)}>
                  {restarting === transcode.video_key ? "Enviando…" : transcode.transcode_status === "ready" ? "Transcodificar novamente" : "Iniciar transcodificação"}
                </Button>
              )}
            </div>
          )}
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-card-foreground">Cadastro Inicial</h2>
          <p className="mt-1 text-sm text-muted-foreground">Gerencie os vídeos, a explicação de conexão e a tarja fina exibida no CRM.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading || saving || Boolean(uploadingSlot)}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />Atualizar
        </Button>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        {ONBOARDING_VIDEO_SLOTS.map((slot) => <div key={slot}>{videoCard(slot)}</div>)}
      </div>

      <Card className="border-border bg-card p-4 sm:p-5">
        <Label htmlFor="connection-explanation">Explicação escrita da conexão</Label>
        <Textarea
          id="connection-explanation"
          rows={4}
          value={settings.connection_explanation}
          disabled={loading || saving}
          onChange={(event) => setSettings((current) => ({ ...current, connection_explanation: event.target.value }))}
          className="mt-2"
        />
      </Card>

      <Card className="border-border bg-card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-accent/10 p-2 text-accent"><Megaphone className="h-5 w-5" /></div>
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-card-foreground">Tarja de atualizações visuais</h3>
            <p className="mt-1 text-xs text-muted-foreground">Quando ativada, aparece no topo tanto para quem conecta um número quanto para quem já usa o CRM.</p>
            <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm font-medium text-card-foreground">
              <input
                type="checkbox"
                checked={settings.banner_enabled}
                disabled={loading || saving}
                onChange={(event) => setSettings((current) => ({ ...current, banner_enabled: event.target.checked }))}
                className="h-4 w-4"
              />
              Ativar a tarja laranja fina no CRM
            </label>
            <div className="mt-3 space-y-2">
              <Label htmlFor="onboarding-banner-text">Texto da tarja</Label>
              <Textarea
                id="onboarding-banner-text"
                rows={2}
                value={settings.banner_text}
                disabled={loading || saving}
                onChange={(event) => setSettings((current) => ({ ...current, banner_text: event.target.value }))}
              />
            </div>
          </div>
        </div>
      </Card>

      <Button onClick={() => void saveSettings()} disabled={loading || saving || Boolean(uploadingSlot)}>
        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
        Salvar textos e tarja
      </Button>
    </div>
  );
}
