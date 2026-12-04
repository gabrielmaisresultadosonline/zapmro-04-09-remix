import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getHomeVisitorId, trackHomePageVisit, trackHomeVideoProgress } from "@/lib/homeAnalytics";

type HomeVideo = { video_url: string | null; is_active: boolean };

export default function HomeHeroVideo() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastSentAt = useRef(0);
  const visitorId = useRef("");
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    visitorId.current = getHomeVisitorId();
    trackHomePageVisit(visitorId.current);
    let active = true;
    (async () => {
      // A tabela foi criada na migração 147; o cast evita depender de tipos gerados.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any).from("sales_homepage_settings")
        .select("video_url, is_active")
        .eq("id", "home")
        .eq("is_active", true)
        .maybeSingle();
      if (active) {
        const config = data as HomeVideo | null;
        setVideoUrl(config?.video_url || null);
        setLoaded(true);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const flush = () => {
      const video = videoRef.current;
      if (!engaged || !video || !Number.isFinite(video.duration) || video.duration <= 0) return;
      trackHomeVideoProgress(visitorId.current, video.currentTime, video.duration, false, true);
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [engaged]);

  if (!loaded || !videoUrl) return null;

  const sendProgress = (completed = false) => {
    const video = videoRef.current;
    if (!engaged || !video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const now = Date.now();
    if (!completed && now - lastSentAt.current < 5000) return;
    lastSentAt.current = now;
    trackHomeVideoProgress(visitorId.current, video.currentTime, video.duration, completed, completed);
  };

  const startWatching = async () => {
    const video = videoRef.current;
    if (!video) return;
    setEngaged(true);
    video.loop = false;
    video.muted = false;
    setMuted(false);
    try {
      await video.play();
    } catch {
      setPlaying(false);
    }
  };

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      try { await video.play(); } catch { setPlaying(false); }
    } else {
      video.pause();
    }
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  const restart = async () => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    setEngaged(true);
    video.loop = false;
    try { await video.play(); } catch { setPlaying(false); }
  };

  return (
    <div className="relative mx-auto mb-10 aspect-video w-full max-w-5xl overflow-hidden rounded-[1.5rem] border border-green-100 bg-slate-950 shadow-2xl shadow-green-900/10 md:rounded-[2rem]">
      <video
        ref={videoRef}
        src={videoUrl}
        className="absolute inset-0 h-full w-full object-cover"
        autoPlay
        muted
        loop={!engaged}
        playsInline
        preload="metadata"
        controls={false}
        controlsList="nodownload noplaybackrate noremoteplayback"
        disablePictureInPicture
        aria-label="Vídeo de apresentação do ZAPMRO"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={() => sendProgress(false)}
        onEnded={() => {
          setPlaying(false);
          sendProgress(true);
        }}
      />

      {!engaged && (
        <button
          type="button"
          onClick={startWatching}
          className="absolute inset-0 z-10 flex w-full flex-col items-center justify-center gap-4 bg-slate-950/35 px-4 text-white backdrop-blur-[1px] transition hover:bg-slate-950/25 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-green-400"
          aria-label="Clique para assistir ao vídeo com som"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-white/50 bg-white/15 shadow-xl backdrop-blur-md transition group-hover:scale-105 md:h-20 md:w-20">
            <Play className="ml-1 h-8 w-8 fill-current md:h-10 md:w-10" />
          </span>
          <span className="text-base font-black tracking-[0.16em] drop-shadow-lg sm:text-xl md:text-2xl">CLIQUE PARA ASSISTIR</span>
        </button>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-end bg-gradient-to-t from-slate-950/75 to-transparent p-3 pt-10 md:p-4 md:pt-12">
        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/15 bg-slate-950/55 p-1.5 text-white shadow-lg backdrop-blur-md">
          <button type="button" onClick={togglePlay} className="rounded-full p-2 transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-400" aria-label={playing ? "Pausar vídeo" : "Reproduzir vídeo"}>
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button type="button" onClick={toggleMute} className="rounded-full p-2 transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-400" aria-label={muted ? "Ativar som" : "Silenciar vídeo"}>
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button type="button" onClick={restart} className="rounded-full p-2 transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-400" aria-label="Reiniciar vídeo">
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
