import { useSiteVideoHls, type SiteVideoKey } from "@/lib/siteVideos";
import { useEffect, useState } from "react";
import { ChevronDown, Film, HelpCircle, Minimize2, Play, X } from "lucide-react";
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
 * Larguras da coluna de boas-vindas. O vídeo começa pequeno e cresce ao
 * clique; a cascata de ajuda usa sempre a mesma largura, nunca maior.
 */
const COLUMN_COLLAPSED = "max-w-sm";
const COLUMN_EXPANDED = "max-w-xl";

function VideoFrame({ src, label, videoKey }: { src: string | null; label: string; videoKey: SiteVideoKey }) {
  const hls = useSiteVideoHls(videoKey, src);
  return (
    <div className="onboarding-card overflow-hidden rounded-2xl">
      {src ? (
        <SmoothVideo
          src={resolveMediaUrl(src)}
          hlsSrc={hls}
          controls
          playsInline
          controlsList="nodownload"
          preload="metadata"
          className="aspect-video h-auto w-full bg-onboarding-surface object-contain"
          aria-label={label}
        />
      ) : (
        <div className="flex aspect-video w-full flex-col items-center justify-center px-5 text-center text-onboarding-muted">
          <Film className="mb-3 h-9 w-9" aria-hidden="true" />
          <p className="text-sm">Este vídeo será publicado em breve.</p>
        </div>
      )}
    </div>
  );
}

export function OnboardingWelcome({ userId, userName, settings }: Props) {
  // A cascata sempre começa fechada; a pessoa abre quando precisar.
  const [helpOpen, setHelpOpen] = useState(false);
  // O vídeo de boas-vindas começa pequeno e cresce ao clique.
  const [videoExpanded, setVideoExpanded] = useState(false);

  useEffect(() => {
    setHelpOpen(false);
  }, [userId]);

  useEffect(() => {
    setVideoExpanded(false);
  }, [userId]);

  const setConnectionHelp = (open: boolean) => {
    setHelpOpen(open);
    writeConnectionHelpClosed(window.localStorage, userId, !open);
  };

  const columnWidth = videoExpanded ? COLUMN_EXPANDED : COLUMN_COLLAPSED;

  return (
    <div className="mx-auto mb-6 w-full max-w-4xl space-y-5">
      <section className="text-center" aria-labelledby="onboarding-welcome-title">
        <p className="mb-3 inline-block rounded-full onboarding-btn-green px-3 py-1 text-xs font-bold uppercase tracking-[0.2em]">
          Entenda tudo!
        </p>
        <h1 id="onboarding-welcome-title" className="text-2xl font-extrabold tracking-tight text-onboarding-foreground sm:text-4xl">
          {welcomeGreeting(userName)}
        </h1>
        <p className="mx-auto mt-2 max-w-2xl text-sm leading-relaxed text-onboarding-muted">
          Assista ao vídeo principal e depois escolha um WhatsApp para acessar suas conversas.
        </p>
        <div className={cn("mx-auto mt-4 w-full transition-[max-width] duration-300 ease-out", columnWidth)}>
          <div className="relative">
            <VideoFrame src={settings?.welcome_video_url || null} label="Vídeo principal de boas-vindas" videoKey="onboarding_welcome" />
            {!videoExpanded && (
              <button
                type="button"
                onClick={() => setVideoExpanded(true)}
                aria-label="Ampliar o vídeo de boas-vindas"
                className="group absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-2xl bg-onboarding-surface/45 backdrop-blur-[1px] transition hover:bg-onboarding-surface/25"
              >
                <span className="onboarding-btn-green flex h-11 w-11 items-center justify-center rounded-full text-onboarding-surface transition group-hover:scale-110">
                  <Play className="h-5 w-5 translate-x-[1px] fill-current" aria-hidden="true" />
                </span>
                <span className="rounded-full bg-onboarding-surface/90 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-onboarding-foreground shadow-sm">
                  Clique para ampliar
                </span>
              </button>
            )}
          </div>
          {videoExpanded && (
            <button
              type="button"
              onClick={() => setVideoExpanded(false)}
              className="mx-auto mt-2 flex items-center gap-1.5 text-xs font-semibold text-onboarding-muted underline underline-offset-4 transition hover:text-onboarding-foreground"
            >
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              Recolher o vídeo
            </button>
          )}
        </div>
      </section>

      <section
        className={cn(
          "onboarding-card mx-auto w-full overflow-hidden rounded-2xl transition-[max-width] duration-300 ease-out",
          columnWidth
        )}
      >
        <button
          type="button"
          aria-expanded={helpOpen}
          aria-controls="connection-help-content"
          onClick={() => setConnectionHelp(!helpOpen)}
          className="group flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-onboarding-foreground transition hover:bg-onboarding-border/40 sm:px-5"
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <HelpCircle className="h-5 w-5 shrink-0 text-onboarding-accent" aria-hidden="true" />
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              Precisa conectar um número? Clique e veja{" "}
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                como.
                <span
                  aria-hidden="true"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-600 align-middle text-white shadow-[0_4px_12px_-4px_rgba(220,38,38,0.9)] transition group-hover:scale-110"
                >
                  <Play className="h-3 w-3 translate-x-[1px] fill-current" />
                </span>
              </span>
            </span>
          </span>
          <ChevronDown className={cn("h-5 w-5 shrink-0 transition-transform", helpOpen && "rotate-180")} aria-hidden="true" />
        </button>

        {helpOpen && (
          <div id="connection-help-content" className="space-y-4 border-t border-onboarding-border p-4 sm:p-5">
            <VideoFrame src={settings?.connection_video_url || null} label="Vídeo explicando como conectar um número" videoKey="onboarding_connection" />
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-onboarding-muted">
              {settings?.connection_explanation || DEFAULT_CONNECTION_EXPLANATION}
            </p>
            <button
              type="button"
              onClick={() => setConnectionHelp(false)}
              className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-onboarding-muted underline underline-offset-4 transition hover:text-onboarding-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Fechar e manter fechado
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
