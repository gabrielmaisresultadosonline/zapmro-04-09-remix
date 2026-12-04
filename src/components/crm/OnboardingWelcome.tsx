import { useSiteVideoHls, type SiteVideoKey } from "@/lib/siteVideos";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Cloud, Film, Laptop, Maximize, Minimize, Play, QrCode, MessageCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import SmoothVideo from "@/components/media/SmoothVideo";
import { cn } from "@/lib/utils";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { DEFAULT_CONNECTION_EXPLANATION, firstName, onboardingVideoKey, onboardingVideoSource, type OnboardingVideoSlot, type OnboardingSettings } from "@/lib/onboarding";

type Props = { userId: string; userName: string; settings: OnboardingSettings | null };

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
  const [welcomeOpen, setWelcomeOpen] = useState(true);
  const [connectionOpen, setConnectionOpen] = useState(true);
  const [tutorial, setTutorial] = useState<OnboardingVideoSlot | null>(null);
  useEffect(() => { setWelcomeOpen(true); setConnectionOpen(true); setTutorial(null); }, [userId]);
  const name = firstName(userName);
  const tutorialTitle = tutorial === "connection" ? "Conectar via Coexistência" : "Conectar direto na Cloud API Meta";

  return (
    <div className="onboarding-intro mx-auto w-full max-w-5xl">
      <header className="mb-6 text-center sm:mb-7">
        <p className="onboarding-eyebrow mx-auto mb-3 w-fit rounded-full px-5 py-1 text-xs font-bold uppercase">Entenda tudo!</p>
        <h1 className="text-2xl font-extrabold sm:text-4xl">Seja bem-vindo(a){name ? <>, <span className="text-onboarding-accent">{name}!</span></> : "!"}</h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed sm:text-base">
          Assista ao vídeo principal e depois escolha um WhatsApp para acessar suas conversas.
        </p>
      </header>
      <div className="grid items-stretch gap-4 md:grid-cols-2">
        <section className="onboarding-panel onboarding-panel-welcome flex min-w-0 flex-col" aria-labelledby="onboarding-welcome-title">
          <Button variant="ghost" id="onboarding-welcome-title" onClick={() => setWelcomeOpen((open) => !open)} aria-expanded={welcomeOpen} aria-controls="welcome-video-content" className="onboarding-panel-heading h-auto w-full justify-between gap-2 whitespace-normal rounded-none px-4 py-3 text-left">
            <span className="flex items-center gap-2 text-sm font-bold sm:text-base"><Play className="h-5 w-5 shrink-0 fill-current text-onboarding-accent" />Assista às boas-vindas</span>
            <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", welcomeOpen && "rotate-180")} />
          </Button>
          {welcomeOpen && <div id="welcome-video-content" className="flex flex-1 items-center justify-center p-4">
            <div className="w-full max-w-sm"><VideoFrame src={settings?.welcome_video_url || null} label="Vídeo principal de boas-vindas" videoKey="onboarding_welcome" /></div>
          </div>}
        </section>
        <section className="onboarding-panel onboarding-panel-help flex min-w-0 flex-col" aria-labelledby="onboarding-connection-title">
          <Button variant="ghost" id="onboarding-connection-title" onClick={() => setConnectionOpen((open) => !open)} aria-expanded={connectionOpen} aria-controls="connection-help-content" className="onboarding-panel-heading h-auto w-full justify-between gap-2 whitespace-normal rounded-none px-4 py-3 text-left">
            <span className="flex min-w-0 items-center gap-2 text-sm font-bold sm:text-base"><MessageCircle className="h-5 w-5 shrink-0 text-onboarding-accent" /><span>Saiba como conectar seu número!</span><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-destructive text-destructive-foreground"><Play className="h-3 w-3 fill-current" /></span></span>
            <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", connectionOpen && "rotate-180")} />
          </Button>
          {connectionOpen && <div id="connection-help-content" className="grid flex-1 grid-cols-2 gap-3 p-4 max-[359px]:grid-cols-1">
            {(["connection", "cloud_api"] as const).map((slot) => <article key={slot} className="onboarding-tutorial flex min-w-0 flex-col items-center justify-between gap-3 rounded-lg border border-onboarding-border p-3 text-center">
              {slot === "connection" ? <div className="relative flex h-14 w-16 items-center justify-center text-onboarding-accent"><Laptop className="absolute h-14 w-16" /><QrCode className="mb-1 h-6 w-6" /></div> : <div className="relative flex h-14 w-16 items-center justify-center text-onboarding-accent"><Cloud className="h-14 w-16" /><span className="onboarding-meta-symbol absolute text-3xl font-semibold" aria-hidden="true">∞</span></div>}
              <h2 className="flex flex-1 items-center text-sm font-bold leading-snug">{slot === "connection" ? "Conectar via Coexistência" : "Conectar direto na Cloud API Meta"}</h2>
              <Button variant="outline" className="onboarding-tutorial-button h-8 w-full gap-1 rounded-full px-2 text-xs font-bold" onClick={() => setTutorial(slot)} aria-label={`Ver tutorial ${slot === "connection" ? "de Coexistência" : "da Cloud API Meta"}`}><Play className="h-3 w-3 shrink-0 fill-current" />Ver Tutorial</Button>
            </article>)}
          </div>}
        </section>
      </div>
      <Dialog open={tutorial !== null} onOpenChange={(open) => { if (!open) setTutorial(null); }}>
        <DialogContent className="onboarding-intro max-h-[90dvh] overflow-y-auto border-onboarding-border bg-onboarding-surface sm:max-w-3xl">
          <DialogHeader><DialogTitle>{tutorialTitle}</DialogTitle><DialogDescription className="text-onboarding-foreground">Tutorial de conexão do WhatsApp</DialogDescription></DialogHeader>
          {tutorial && <VideoFrame key={tutorial} src={onboardingVideoSource(settings, tutorial)} label={tutorialTitle} videoKey={onboardingVideoKey(tutorial)} />}
          {tutorial === "connection" && <p className="whitespace-pre-wrap text-sm leading-relaxed">{settings?.connection_explanation || DEFAULT_CONNECTION_EXPLANATION}</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
