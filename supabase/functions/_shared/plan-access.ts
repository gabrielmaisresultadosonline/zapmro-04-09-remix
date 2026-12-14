import {
  requiresPaidPlan,
  resolveCommercialAccess,
  type CommercialAccess,
  type CommercialProfile,
} from "./commercial-access.ts";

const accessCache = new Map<string, { access: CommercialAccess; at: number }>();
const TTL_MS = 30_000;
let settingsCache: { enabled: boolean; at: number } | null = null;

/** Desativado por padrão, inclusive se a migração ainda não foi aplicada. */
export async function isFreeTrialEnabled(supabase: any): Promise<boolean> {
  if (settingsCache && Date.now() - settingsCache.at < TTL_MS) return settingsCache.enabled;
  try {
    const { data, error } = await supabase
      .from("sales_commercial_settings")
      .select("free_trial_enabled")
      .eq("id", "global")
      .maybeSingle();
    const enabled = !error && data?.free_trial_enabled === true;
    settingsCache = { enabled, at: Date.now() };
    return enabled;
  } catch {
    return false;
  }
}

async function getCommercialAccess(supabase: any, userId: string): Promise<CommercialAccess> {
  const hit = accessCache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.access;

  const freeTrialEnabled = await isFreeTrialEnabled(supabase);
  let profile: CommercialProfile | null = null;
  try {
    const { data } = await supabase
      .from("crm_profiles")
      .select("role, trial_ends_at, access_until, is_paid")
      .eq("user_id", userId)
      .maybeSingle();
    profile = data || null;
  } catch {}

  // O envio só acontece com uma conexão. Sem perfil confirmado, falha fechada.
  const access = profile
    ? resolveCommercialAccess(profile, freeTrialEnabled, true)
    : { allowed: false, mode: "blocked", reason: "plan_required" } as const;
  accessCache.set(userId, { access, at: Date.now() });
  return access;
}

/** Disparador, templates, Agente I.A. e tradução exigem plano pago até durante o teste. */
export async function isTrialOnlyUser(supabase: any, userId?: string | null): Promise<boolean> {
  if (!userId) return false;
  return requiresPaidPlan(await getCommercialAccess(supabase, userId));
}

/** Bloqueio geral de uso quando o teste está desativado ou expirado. */
export async function commercialUsageBlock(supabase: any, userId?: string | null): Promise<string | null> {
  if (!userId) return "Cadastro não identificado. Entre novamente para utilizar o CRM.";
  const access = await getCommercialAccess(supabase, userId);
  if (access.mode === "admin" || access.mode === "paid" || access.mode === "trial") return null;
  if (access.mode === "blocked" && access.reason === "paid") return "Seu plano venceu. Renove o plano ou fale com nosso suporte.";
  if (access.mode === "blocked" && access.reason === "trial") return "Seus 2 dias de teste grátis terminaram. Compre um plano ou fale com nosso suporte.";
  return "Compre um plano ou fale com nosso suporte para utilizar o CRM.";
}

/** Inicia dois dias uma única vez, somente com a opção global ativa. */
export async function startFreeTrialIfEnabled(supabase: any, userId?: string | null): Promise<boolean> {
  if (!userId || !(await isFreeTrialEnabled(supabase))) return false;
  const { data: profile } = await supabase
    .from("crm_profiles")
    .select("role, trial_ends_at, is_paid")
    .eq("user_id", userId)
    .maybeSingle();
  if (!profile || profile.role === "admin" || profile.role === "super_admin" || profile.is_paid === true || profile.trial_ends_at) return false;

  const trialEnds = new Date(Date.now() + 2 * 86400000).toISOString();
  const { data, error } = await supabase
    .from("crm_profiles")
    .update({ trial_ends_at: trialEnds, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("trial_ends_at", null)
    .or("is_paid.is.false,is_paid.is.null")
    .select("user_id");
  accessCache.delete(userId);
  return !error && Boolean(data?.length);
}

export function clearCommercialAccessCache(userId?: string): void {
  settingsCache = null;
  if (userId) accessCache.delete(userId);
  else accessCache.clear();
}

export const PAID_ONLY_MESSAGE = "Disponível apenas nos planos pagos. Compre um plano ou fale com nosso suporte.";
