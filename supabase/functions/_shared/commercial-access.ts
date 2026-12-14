export type CommercialProfile = {
  role?: string | null;
  trial_ends_at?: string | null;
  access_until?: string | null;
  is_paid?: boolean | null;
};

export type CommercialAccess =
  | { allowed: true; mode: "admin" | "paid" | "trial" | "unpaid"; daysLeft?: number }
  | { allowed: false; mode: "blocked"; reason: "trial" | "paid" | "plan_required" };

function timestamp(value?: string | null): number {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Regra única do CRM: conexão sem plano é permitida; uso conectado depende da opção global. */
export function resolveCommercialAccess(
  profile: CommercialProfile | null | undefined,
  freeTrialEnabled: boolean,
  hasConnectedWhatsapp: boolean,
  now = Date.now(),
): CommercialAccess {
  if (profile?.role === "admin" || profile?.role === "super_admin") {
    return { allowed: true, mode: "admin" };
  }

  const accessUntil = timestamp(profile?.access_until);
  if (profile?.is_paid === true && accessUntil > now) {
    return {
      allowed: true,
      mode: "paid",
      daysLeft: Math.ceil((accessUntil - now) / 86400000),
    };
  }
  if (profile?.is_paid === true && accessUntil > 0 && accessUntil <= now) {
    return { allowed: false, mode: "blocked", reason: "paid" };
  }

  if (!freeTrialEnabled) {
    return hasConnectedWhatsapp
      ? { allowed: false, mode: "blocked", reason: "plan_required" }
      : { allowed: true, mode: "unpaid" };
  }

  const trialEnds = timestamp(profile?.trial_ends_at);
  if (trialEnds > now) {
    return {
      allowed: true,
      mode: "trial",
      daysLeft: Math.ceil((trialEnds - now) / 86400000),
    };
  }
  if (trialEnds > 0) return { allowed: false, mode: "blocked", reason: "trial" };
  return { allowed: true, mode: "trial" };
}

/** Disparador, templates, Agente I.A. e tradução continuam exclusivos de plano pago. */
export function requiresPaidPlan(access: CommercialAccess): boolean {
  return !access.allowed || (access.mode !== "admin" && access.mode !== "paid");
}
