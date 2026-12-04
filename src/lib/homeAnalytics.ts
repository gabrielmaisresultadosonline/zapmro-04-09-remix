const VISITOR_KEY = "zapmro_home_visitor_v1";
const VISIT_KEY = "zapmro_home_visit_recorded_v1";

function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
      const value = Math.floor(Math.random() * 16);
      return (char === "x" ? value : (value & 0x3) | 0x8).toString(16);
    });
  }
}

export function getHomeVisitorId(): string {
  try {
    const saved = localStorage.getItem(VISITOR_KEY);
    if (saved) return saved;
    const created = randomId();
    localStorage.setItem(VISITOR_KEY, created);
    return created;
  } catch {
    return randomId();
  }
}

async function post(payload: Record<string, unknown>, keepalive = false): Promise<void> {
  const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, "");
  if (!base) return;
  const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  try {
    await fetch(`${base}/functions/v1/sales-home-analytics`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(anonKey ? { apikey: anonKey, Authorization: `Bearer ${anonKey}` } : {}),
      },
      body: JSON.stringify(payload),
      keepalive,
    });
  } catch {
    // Estatística nunca pode impedir a página ou o vídeo de funcionar.
  }
}

export function trackHomePageVisit(visitorId: string): void {
  try {
    if (sessionStorage.getItem(VISIT_KEY)) return;
    sessionStorage.setItem(VISIT_KEY, "1");
  } catch {
    // Sem armazenamento, cada montagem conta como um acesso da sessão atual.
  }
  void post({ action: "visit", visitorId });
}

export function trackHomeVideoProgress(
  visitorId: string,
  positionSeconds: number,
  durationSeconds: number,
  completed = false,
  keepalive = false,
): void {
  void post({
    action: "video_progress",
    visitorId,
    positionSeconds,
    durationSeconds,
    completed,
  }, keepalive);
}
