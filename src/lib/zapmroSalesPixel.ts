import { supabase } from "@/integrations/supabase/client";

// Pixel do ZapMRO usado na página /vendas e no cadastro do /crm/login.
// O token da API de Conversões fica só no servidor (ZAPMRO_PIXEL_TOKEN).
export const ZAPMRO_PIXEL_ID = "569414052132145";

const genEventId = () => `evt_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;

const getFbCookies = () => {
  let fbc = "", fbp = "";
  for (const c of document.cookie.split(";")) {
    const [n, v] = c.trim().split("=");
    if (n === "_fbc") fbc = v;
    if (n === "_fbp") fbp = v;
  }
  if (!fbc) {
    const fbclid = new URLSearchParams(window.location.search).get("fbclid");
    if (fbclid) fbc = `fb.1.${Date.now()}.${fbclid}`;
  }
  return { fbc, fbp };
};

let initialized = false;
const ensurePixel = () => {
  const w = window as any;
  if (!w.fbq) {
    /* eslint-disable */
    (function (f: any, b: any, e: any, v: any) {
      if (f.fbq) return;
      const n: any = (f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); });
      if (!f._fbq) f._fbq = n;
      n.push = n; n.loaded = true; n.version = "2.0"; n.queue = [];
      const t = b.createElement(e); t.async = true; t.src = v;
      const s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
    })(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
  }
  if (!initialized) {
    w.fbq("init", ZAPMRO_PIXEL_ID);
    initialized = true;
  }
  return w.fbq;
};

export const trackZapmro = async (
  event: "PageView" | "Lead",
  data?: { email?: string; phone?: string; content_name?: string },
) => {
  if (typeof window === "undefined") return;
  const eventId = genEventId();
  try {
    const custom = event === "Lead" ? { content_name: data?.content_name || "Cadastro CRM", currency: "BRL" } : {};
    ensurePixel()("trackSingle", ZAPMRO_PIXEL_ID, event, custom, { eventID: eventId });
  } catch (_) { /* noop */ }
  try {
    const { fbc, fbp } = getFbCookies();
    const payload: Record<string, unknown> = {
      pixel_id: ZAPMRO_PIXEL_ID,
      event_name: event,
      event_id: eventId,
      event_source_url: window.location.href,
      user_agent: navigator.userAgent,
      fbc: fbc || undefined,
      fbp: fbp || undefined,
      email: data?.email || undefined,
      phone: data?.phone ? data.phone.replace(/\D/g, "") : undefined,
      content_name: event === "Lead" ? data?.content_name || "Cadastro CRM" : undefined,
      test_event_code: new URLSearchParams(window.location.search).get("test_event_code") || undefined,
    };
    Object.keys(payload).forEach((k) => payload[k] === undefined && delete payload[k]);
    await supabase.functions.invoke("meta-conversions", { body: payload });
  } catch (_) { /* noop */ }
};
