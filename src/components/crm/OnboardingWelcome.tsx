import { useSiteVideoHls, type SiteVideoKey } from "@/lib/siteVideos";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Film, HelpCircle, Maximize, Minimize, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import SmoothVideo from "@/components/media/SmoothVideo";
import { cn } from "@/lib/utils";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import {
  DEFAULT_CONNECTION_EXPLANATION,
  welcomeGreeting,
  writeConnectionHelpClosed,
  type OnboardingSettings,
} from "@/lib/onboarding";

type Props = {
  userId: string;
  userName: string;
  settings: OnboardingSettings | null;
};

/**
 * As duas áreas ficam lado a lado, cada uma na sua coluna com borda:
 * boas-vindas de um lado e ajuda de conexão do outro.
 * Continua o abre-e-fecha: abrir um lado recolhe o outro, então a tela fica curta.
 */
type OpenSection = "welcome" | "connection";

function VideoFrame({ src, label, videoKey, compact = false, onExpand }: { src: string | null; label: string; videoKey: SiteVideoKey; compact?: boolean; onExpand?: () => void }) {
  const hls = useSiteVideoHls(videoKey, src);
  const frame = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const toggleFullscreen = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    const element = frame.current;
    if (!element) return;
    try {
      if (element.requestFullscreen) await element.requestFullscreen();
      else {
        const video = element.querySelector("video") as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
        video?.webkitEnterFullscreen?.();
      }
    } catch {
      // Os controles nativos continuam disponíveis se o navegador recusar.
    }
  };
  return (
    <div ref={frame} className="onboarding-video-frame relative overflow-hidden rounded-lg border border-onboarding-border bg-onboarding-surface">
      {src ? (
        <SmoothVideo
          src={resolveMediaUrl(src)}
          hlsSrc={hls}
          controls={!compact}
          playsInline
          controlsList="nodownload"
          preload="metadata"
          className="onboarding-video aspect-video h-auto w-full bg-onboarding-surface object-contain"
          aria-label={label}
        />
      ) : (
        <div className="flex aspect-video w-full flex-col items-center justify-center px-5 text-center text-onboarding-muted">
          <Film className="mb-3 h-9 w-9" aria-hidden="true" />
          <p className="text-sm">Este vídeo será publicado em breve.</p>
        </div>
      )}
      {compact && onExpand ? (
        <Button variant="ghost" onClick={onExpand} aria-label="Ampliar vídeo de boas-vindas" className="absolute inset-0 z-20 h-full w-full rounded-none bg-transparent hover:bg-onboarding-border/20">
          <span className="onboarding-btn-green inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs font-bold"><Play className="fill-current" /> Clique para assistir</span>
        </Button>
      ) : src ? (
        <Button variant="secondary" size="icon" onClick={() => void toggleFullscreen()} aria-label={fullscreen ? "Sair da tela cheia" : "Expandir em tela cheia"} title={fullscreen ? "Sair da tela cheia" : "Expandir em tela cheia"} className="absolute right-2 top-2 z-20 h-8 w-8 bg-onboarding-surface/90 text-onboarding-foreground">
          {fullscreen ? <Minimize /> : <Maximize />}
        </Button>
      ) : null}
    </div>
  );
}

export function OnboardingWelcome({ userId, userName, settings }: Props) {
  // Só uma das duas colunas fica aberta; o boas-vindas começa aberto.
  const [openSection, setOpenSection] = useState<OpenSection>("welcome");
  const [videoExpanded, setVideoExpanded] = useState(false);

  useEffect(() => {
    setOpenSection("welcome");
    setVideoExpanded(false);
  }, [userId]);

  const setConnectionHelp = (open: boolean) => {
    setOpenSection(open ? "connection" : "welcome");
    writeConnectionHelpClosed(window.localStorage, userId, !open);
  };

  const welcomeOpen = openSection === "welcome";

  return (
    <div className="onboarding-intro mx-auto w-full max-w-5xl">
      <header className="mb-6 text-center">
        <p className="mb-2 text-xs font-bold uppercase">Entenda tudo!</p>
        <h1 className="text-xl font-extrabold sm:text-3xl">{welcomeGreeting(userName)}</h1>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed">
          Assista ao vídeo principal e depois escolha um WhatsApp para acessar suas conversas.
        </p>
      </header>
      <div className="grid items-start gap-4 md:grid-cols-2 md:gap-5">
        <section className="onboarding-panel onboarding-panel-welcome" aria-labelledby="onboarding-welcome-title">
          <Button variant="ghost" type="button" id="onboarding-welcome-title"
            onClick={() => { setOpenSection("welcome"); if (!welcomeOpen) setVideoExpanded(true); }}
            aria-controls="welcome-video-content" aria-expanded={welcomeOpen}
            className="group flex h-auto w-full items-center justify-between gap-3 whitespace-normal px-1 py-1 text-left hover:bg-onboarding-border/30">
            <span className="flex min-w-0 items-center gap-2 text-sm font-bold">
              <Play className="h-5 w-5 shrink-0 text-onboarding-accent" aria-hidden="true" />
              Assista às boas-vindas
            </span>
            <ChevronDown className={cn("h-5 w-5 shrink-0 transition-transform", welcomeOpen && "rotate-180")} aria-hidden="true" />
          </Button>
          {welcomeOpen && (
            <div id="welcome-video-content" className="mt-3 border-t border-onboarding-border pt-4">
              <div className={cn("mx-auto w-full transition-[max-width] duration-300 motion-reduce:transition-none", videoExpanded ? "max-w-full" : "max-w-[13rem]")}>
                <VideoFrame src={settings?.welcome_video_url || null} label="Vídeo principal de boas-vindas" videoKey="onboarding_welcome" compact={!videoExpanded} onExpand={() => setVideoExpanded(true)} />
                {videoExpanded && (
                  <Button variant="ghost" size="sm" onClick={() => setVideoExpanded(false)} className="mt-2"><Minimize /> Recolher o vídeo</Button>
                )}
              </div>
            </div>
          )}
        </section>
        <section className="onboarding-panel onboarding-panel-help" aria-labelledby="onboarding-connection-title">
          <Button variant="ghost" type="button" id="onboarding-connection-title"
            aria-expanded={!welcomeOpen} aria-controls="connection-help-content"
            onClick={() => setConnectionHelp(welcomeOpen)}
            className="group flex h-auto w-full items-center justify-between gap-3 whitespace-normal px-1 py-1 text-left hover:bg-onboarding-border/30">
            <span className="flex min-w-0 items-center gap-2 text-sm font-bold">
              <HelpCircle className="h-5 w-5 shrink-0 text-onboarding-accent" aria-hidden="true" />
              <span>Saiba como conectar seu número!</span>
              <span aria-hidden="true" className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-destructive text-destructive-foreground">
                <Play className="h-3 w-3 fill-current" />
              </span>
            </span>
            <ChevronDown className={cn("h-5 w-5 shrink-0 transition-transform", !welcomeOpen && "rotate-180")} aria-hidden="true" />
          </Button>
          {!welcomeOpen && (
            <div id="connection-help-content" className="mt-3 space-y-4 border-t border-onboarding-border pt-4">
              <VideoFrame src={settings?.connection_video_url || null} label="Vídeo explicando como conectar um número" videoKey="onboarding_connection" />
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{settings?.connection_explanation || DEFAULT_CONNECTION_EXPLANATION}</p>
              <Button variant="link" size="sm" type="button" onClick={() => setConnectionHelp(false)} className="ml-auto flex h-auto items-center gap-1.5 text-xs font-semibold underline underline-offset-4">
                <X className="h-3.5 w-3.5" aria-hidden="true" /> Fechar e manter fechado
              </Button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
