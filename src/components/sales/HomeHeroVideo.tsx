import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { useSiteVideoHls } from "@/lib/siteVideos";
import { getHomeVisitorId, trackHomePageVisit, trackHomeVideoProgress } from "@/lib/homeAnalytics";

type HomeVideo = { video_url: string | null; is_active: boolean };

export default function HomeHeroVideo() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastSentAt = useRef(0);
  const visitorId = useRef("");
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [rawUrl, setRawUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(true);
  const engagedRef = useRef(false);
  engagedRef.current = engaged;
  const hlsUrl = useSiteVideoHls("home", rawUrl);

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
        setRawUrl(config?.video_url || null);
        setVideoUrl(config?.video_url ? resolveMediaUrl(config.video_url) : null);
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

  // Usa o streaming adaptativo quando pronto; o MP4 é a reserva.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !hlsUrl || !videoUrl) return;
    if (el.canPlayType("application/vnd.apple.mpegurl")) { el.src = hlsUrl; void el.play().catch(() => undefined); return; }
    let hls: { destroy: () => void } | null = null;
    let cancelled = false;
    void import("hls.js").then(({ default: Hls }) => {
      if (cancelled || !Hls.isSupported()) return;
      const inst = new Hls({ startLevel: 0, capLevelToPlayerSize: true });
      hls = inst;
      inst.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        inst.destroy(); hls = null; el.src = videoUrl; void el.play().catch(() => undefined);
      });
      inst.loadSource(hlsUrl);
      inst.attachMedia(el);
      inst.on(Hls.Events.MANIFEST_PARSED, () => { if (!el.paused || !engagedRef.current) void el.play().catch(() => undefined); });
    });
    return () => { cancelled = true; hls?.destroy(); };
  }, [hlsUrl, videoUrl]);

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
    <div className="relative mx-auto mb-10 aspect-video w-[86%] max-w-3xl sm:w-full overflow-hidden rounded-[1.5rem] border border-green-100 bg-slate-950 shadow-2xl shadow-green-900/10 md:rounded-[2rem]">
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
          className="absolute inset-0 z-10 flex w-full flex-col items-center justify-center gap-3 bg-slate-950/35 px-4 text-white backdrop-blur-[1px] transition hover:bg-slate-950/25 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-green-400"
          aria-label="Clique para assistir ao vídeo com som"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/50 bg-white/15 shadow-xl backdrop-blur-md transition group-hover:scale-105 md:h-20 md:w-20">
            <Play className="ml-1 h-6 w-6 fill-current md:h-10 md:w-10" />
          </span>
          <span className="rounded-full bg-[#25D366] px-5 py-2 text-sm font-black tracking-[0.12em] text-white shadow-lg shadow-green-900/30 sm:px-7 sm:text-lg md:text-xl">CLIQUE PARA ASSISTIR</span>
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
