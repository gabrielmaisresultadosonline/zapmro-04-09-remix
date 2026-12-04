import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { isUuid, parseHomepageVideoProgress } from "../_shared/homepage-analytics.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function requestIp(req: Request): string | null {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const value = forwarded || req.headers.get("x-real-ip")?.trim() || req.headers.get("cf-connecting-ip")?.trim();
  if (!value || value.length > 80) return null;
  return value;
}

function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  return lower === "::1" || lower.startsWith("127.") || lower.startsWith("10.") ||
    lower.startsWith("192.168.") || lower.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(lower) || lower.startsWith("fc") ||
    lower.startsWith("fd") || lower.startsWith("fe80:") || lower === "localhost";
}

type Geo = { country: string | null; region: string | null; city: string | null };

async function locateIp(req: Request): Promise<Geo> {
  const headerCountry = req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country");
  const fallback = {
    country: headerCountry && !/^(XX|T1)$/i.test(headerCountry) ? headerCountry : null,
    region: req.headers.get("x-vercel-ip-country-region"),
    city: req.headers.get("x-vercel-ip-city"),
  };
  const ip = requestIp(req);
  if (!ip || isPrivateIp(ip) || (fallback.country && fallback.region)) return fallback;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country,region,city`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return fallback;
    const data = await response.json();
    if (!data?.success) return fallback;
    return {
      country: typeof data.country === "string" ? data.country : fallback.country,
      region: typeof data.region === "string" ? data.region : fallback.region,
      city: typeof data.city === "string" ? data.city : fallback.city,
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timeout);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    if (!isUuid(body?.visitorId)) return json({ success: false, error: "Visitante inválido" }, 400);
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    if (body.action === "visit") {
      const { data: existing } = await supabase
        .from("sales_homepage_visitors")
        .select("country, region")
        .eq("visitor_id", body.visitorId)
        .maybeSingle();
      const geo = existing?.country && existing?.region
        ? { country: null, region: null, city: null }
        : await locateIp(req);
      const { error } = await supabase.rpc("sales_homepage_track_visit", {
        p_visitor_id: body.visitorId,
        p_country: geo.country,
        p_region: geo.region,
        p_city: geo.city,
      });
      if (error) throw error;
      return json({ success: true });
    }

    if (body.action === "video_progress") {
      const progress = parseHomepageVideoProgress(body);
      const { error } = await supabase.rpc("sales_homepage_track_video", {
        p_visitor_id: body.visitorId,
        p_position_seconds: progress.positionSeconds,
        p_duration_seconds: progress.durationSeconds,
        p_completed: progress.completed,
      });
      if (error) throw error;
      return json({ success: true });
    }

    return json({ success: false, error: "Ação inválida" }, 400);
  } catch (error) {
    console.error("[sales-home-analytics]", error);
    return json({ success: false, error: "Não foi possível registrar a estatística" }, 500);
  }
});
