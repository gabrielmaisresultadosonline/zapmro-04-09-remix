import { useSiteVideoHls, type SiteVideoKey } from "@/lib/siteVideos";
import { useEffect, useState } from "react";
import { ChevronDown, Film, HelpCircle, X } from "lucide-react";
import SmoothVideo from "@/components/media/SmoothVideo";
import { cn } from "@/lib/utils";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import {
  DEFAULT_CONNECTION_EXPLANATION,
  readConnectionHelpClosed,
  welcomeGreeting,
  writeConnectionHelpClosed,
  type OnboardingSettings,
} from "@/lib/onboarding";

type Props = {
  userId: string;
  userName: string;
  settings: OnboardingSettings | null;
};

function VideoFrame({ src, label, videoKey }: { src: string | null; label: string; videoKey: SiteVideoKey }) {
  const hls = useSiteVideoHls(videoKey, src);
  return (
    <div className="overflow-hidden rounded-xl border border-onboarding-border bg-onboarding-surface">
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
  const [helpOpen, setHelpOpen] = useState(
    () => !readConnectionHelpClosed(window.localStorage, userId),
  );

  useEffect(() => {
    setHelpOpen(!readConnectionHelpClosed(window.localStorage, userId));
  }, [userId]);

  const setConnectionHelp = (open: boolean) => {
    setHelpOpen(open);
    writeConnectionHelpClosed(window.localStorage, userId, !open);
  };

  return (
    <div className="mx-auto mb-6 w-full max-w-4xl space-y-5">
      <section className="text-center" aria-labelledby="onboarding-welcome-title">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-onboarding-accent">
          Entenda tudo!
        </p>
        <h1 id="onboarding-welcome-title" className="text-2xl font-bold text-onboarding-foreground sm:text-3xl">
          {welcomeGreeting(userName)}
        </h1>
        <p className="mx-auto mt-2 max-w-2xl text-sm leading-relaxed text-onboarding-muted">
          Assista ao vídeo principal e depois escolha um WhatsApp para acessar suas conversas.
        </p>
        <div className="mt-4">
          <VideoFrame src={settings?.welcome_video_url || null} label="Vídeo principal de boas-vindas" videoKey="onboarding_welcome" />
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-onboarding-border bg-onboarding-surface">
        <button
          type="button"
          aria-expanded={helpOpen}
          aria-controls="connection-help-content"
          onClick={() => setConnectionHelp(!helpOpen)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-onboarding-foreground transition hover:bg-onboarding-border/40 sm:px-5"
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <HelpCircle className="h-5 w-5 shrink-0 text-onboarding-accent" aria-hidden="true" />
            Precisa conectar um número? Clique e veja como.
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
