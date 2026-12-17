import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Lock, Sparkles, Check, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import AccessLockOverlay from "@/components/crm/AccessLockOverlay";
import { PlanAccessInfoContext, PlanModeContext, type RenewPlanKey } from "@/lib/planAccess";
import PlanPaymentLightbox, { RENEW_PLANS } from "@/components/crm/PlanPaymentLightbox";
import OnlinePresence from "@/components/crm/OnlinePresence";
import {
  COMMERCIAL_ACCESS_RECHECK_EVENT,
  readFreeTrialEnabled,
  resolveCommercialAccess,
  type CommercialProfile,
} from "@/lib/commercialAccess";

type Status =
  | { kind: "loading" }
  | { kind: "no-auth" }
  | { kind: "allowed"; mode: "admin" | "paid" | "trial" | "unpaid"; daysLeft?: number }
  | { kind: "blocked"; reason: "trial" | "paid" | "plan_required" };

async function hasConnectedWhatsapp(userId: string): Promise<boolean> {
  try {
    const { data: numbers, error } = await (supabase as any)
      .from("crm_whatsapp_numbers")
      .select("id")
      .eq("user_id", userId)
      .not("meta_access_token", "is", null)
      .not("meta_phone_number_id", "is", null)
      .neq("meta_access_token", "")
      .neq("meta_phone_number_id", "")
      .limit(1);
    if (!error && numbers?.length) return true;

    // Compatibilidade com conexões antigas que ainda não foram copiadas para a lista.
    const { data: legacy } = await supabase
      .from("crm_settings")
      .select("meta_access_token, meta_phone_number_id")
      .eq("user_id", userId)
      .maybeSingle();
    return Boolean(legacy?.meta_access_token && legacy?.meta_phone_number_id);
  } catch {
    // Em falha de leitura, a tela de conexão continua disponível. O servidor
    // também verifica o plano antes de qualquer envio.
    return false;
  }
}

export default function AccessGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>(() => {
    const hasAdminToken = new URLSearchParams(window.location.search).has("admin_token");
    if (hasAdminToken) return { kind: "loading" };
    try {
      const cached = localStorage.getItem("crm_access_status");
      if (cached) {
        const parsed = JSON.parse(cached) as Status;
        if (parsed.kind === "allowed" || parsed.kind === "blocked") return parsed;
      }
    } catch {}
    return { kind: "loading" };
  });

  const [payment, setPayment] = useState<{ open: boolean; plan?: RenewPlanKey }>({ open: false });
  const openPlans = (plan?: RenewPlanKey) => setPayment({ open: true, plan });
  const paymentLightbox = (
    <PlanPaymentLightbox open={payment.open} plan={payment.plan} onClose={() => setPayment({ open: false })} />
  );

  useEffect(() => {
    try {
      if (status.kind === "allowed" || status.kind === "blocked") {
        localStorage.setItem("crm_access_status", JSON.stringify(status));
      } else {
        localStorage.removeItem("crm_access_status");
      }
    } catch {}
  }, [status]);

  useEffect(() => {
    let cancelled = false;
    let sequence = 0;

    async function check() {
      const currentSequence = ++sequence;
      try {
        const params = new URLSearchParams(window.location.search);
        const adminToken = params.get("admin_token");
        if (adminToken) {
          await supabase.auth.signOut({ scope: "local" });
          let verification = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: adminToken });
          if (verification.error) {
            verification = await supabase.auth.verifyOtp({ type: "email", token_hash: adminToken });
          }
          if (verification.error || !verification.data.session) {
            throw verification.error || new Error("Sessão administrativa não foi criada");
          }
          params.delete("admin_token");
          const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
          window.history.replaceState({}, "", cleanUrl);
        }

        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        if (!user) {
          if (!cancelled) setStatus({ kind: "no-auth" });
          return;
        }

        const profileRequest = Promise.race([
          supabase
            .from("crm_profiles")
            .select("role, trial_ends_at, access_until, is_paid")
            .eq("user_id", user.id)
            .maybeSingle(),
          new Promise<{ data: null; error: { message: string } }>((resolve) => {
            window.setTimeout(() => resolve({ data: null, error: { message: "timeout" } }), 8000);
          }),
        ]);
        const [profileResult, freeTrialEnabled] = await Promise.all([
          profileRequest,
          readFreeTrialEnabled(),
        ]);
        const { data: profile, error: profileError } = profileResult;
        const connected = freeTrialEnabled ? false : await hasConnectedWhatsapp(user.id);
        if (cancelled || currentSequence !== sequence) return;

        console.info("[AccessGate] plano:", {
          role: profile?.role,
          is_paid: profile?.is_paid,
          access_until: profile?.access_until,
          trial_ends_at: profile?.trial_ends_at,
          teste_gratis_ativo: freeTrialEnabled,
          whatsapp_conectado: connected,
          erro: profileError?.message,
        });
        if (profileError) console.error("[AccessGate] Erro ao carregar perfil:", profileError);

        const access = resolveCommercialAccess(
          (profile || null) as CommercialProfile | null,
          freeTrialEnabled,
          connected,
        );
        if (access.mode !== "blocked") {
          setStatus({ kind: "allowed", mode: access.mode, daysLeft: access.daysLeft });
        } else {
          setStatus({ kind: "blocked", reason: access.reason });
        }
      } catch (err) {
        console.error("[AccessGate] Erro crítico no check:", err);
        if (!cancelled && currentSequence === sequence) setStatus({ kind: "no-auth" });
      }
    }

    void check();
    const recheck = () => { void check(); };
    window.addEventListener(COMMERCIAL_ACCESS_RECHECK_EVENT, recheck);
    const interval = window.setInterval(recheck, 30000);
    return () => {
      cancelled = true;
      window.removeEventListener(COMMERCIAL_ACCESS_RECHECK_EVENT, recheck);
      window.clearInterval(interval);
    };
  }, []);

  if (status.kind === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F0FDF4]">
        <Loader2 className="h-8 w-8 animate-spin text-green-600" />
      </div>
    );
  }

  if (status.kind === "no-auth") {
    if (typeof window !== "undefined") window.location.replace("/crm/login");
    return null;
  }

  if (status.kind === "blocked") {
    const plans = RENEW_PLANS.map((p) => ({ ...p, highlight: Boolean(p.badge) }));
    return (
      <div className="relative min-h-screen">
        <div aria-hidden className="pointer-events-none select-none" style={{ filter: "blur(10px) brightness(0.35)" }}>
          {children}
        </div>
        <div className="fixed inset-0 z-[9998] bg-black/80 backdrop-blur-md" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.preventDefault()} />
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl border-2 border-red-200 my-8 overflow-hidden">
            <div className="bg-gradient-to-r from-red-600 to-orange-500 text-white p-6 text-center">
              <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-white/20 backdrop-blur mb-3">
                <Lock className="h-8 w-8 text-white" />
              </div>
              <h1 className="text-2xl md:text-3xl font-black mb-1">
                {status.reason === "plan_required" ? "Compre um plano para usar o CRM" : "Seu acesso foi travado"}
              </h1>
              <p className="text-white/90 text-sm md:text-base">
                {status.reason === "trial" && "Seus 2 dias de teste grátis terminaram. "}
                {status.reason === "paid" && "Seu plano venceu. "}
                {status.reason === "plan_required" && "Seu cadastro e sua conexão continuam salvos. Para utilizar, compre um plano ou fale com nosso suporte. "}
                {status.reason !== "plan_required" && "Para continuar usando o CRM, escolha um plano abaixo ou fale com nosso suporte."}
              </p>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {plans.map((p) => (
                  <button
                    type="button"
                    key={p.key}
                    onClick={() => openPlans(p.key)}
                    aria-label={`Pagar plano ${p.name}`}
                    className={`relative rounded-2xl border-2 p-4 text-center transition hover:scale-[1.02] ${p.highlight ? "border-green-500 bg-green-50 shadow-lg" : "border-slate-200 bg-white hover:border-green-400"}`}
                  >
                    {p.badge && (
                      <span className="absolute -top-2 left-1/2 -translate-x-1/2 bg-green-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap">{p.badge}</span>
                    )}
                    <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{p.name}</div>
                    <div className="mt-1">
                      <span className="text-2xl font-black text-slate-900">{p.price}</span>
                      <span className="text-xs text-slate-500">{p.per}</span>
                    </div>
                    <div className="mt-2 text-[11px] text-slate-600 flex items-center justify-center gap-1">
                      <Check className="w-3 h-3 text-green-600" /> API oficial WhatsApp
                    </div>
                    <div className="mt-2 rounded-md bg-green-600 py-1.5 text-xs font-bold text-white">Pagar {p.name}</div>
                  </button>
                ))}
              </div>

              <Button onClick={() => openPlans()} size="lg" className="w-full bg-green-600 hover:bg-green-700 text-white font-bold text-base">
                <Sparkles className="w-5 h-5 mr-2" /> Compre um plano
              </Button>

              <a
                href={`https://wa.me/555192835863?text=${encodeURIComponent("Olá! Já cadastrei e conectei meu WhatsApp no ZAPMRO. Quero comprar um plano ou receber liberação do suporte.")}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-2 w-full text-center rounded-md border-2 border-green-600 text-green-700 hover:bg-green-50 font-semibold py-2.5"
              >
                <MessageCircle className="w-4 h-4" /> Fale com nosso suporte
              </a>

              <button
                onClick={async () => {
                  await supabase.auth.signOut();
                  window.location.href = "/crm/login";
                }}
                className="w-full text-xs text-slate-400 hover:text-slate-600 pt-1"
              >
                Sair da conta
              </button>
              <p className="text-[11px] text-center text-slate-400 pt-1">Já pagou ou recebeu liberação? Aguarde alguns instantes e a tela será liberada automaticamente.</p>
            </div>
          </div>
        </div>
        {paymentLightbox}
      </div>
    );
  }

  const showTopBanner = status.mode === "trial" || (status.mode === "paid" && (status.daysLeft ?? 999) <= 3);
  return (
    <PlanModeContext.Provider value={status.mode}>
      <AccessLockOverlay />
      <OnlinePresence />
      {status.mode === "trial" && (
        <div className="fixed top-0 inset-x-0 z-50 bg-red-600 text-white text-center text-sm font-semibold py-2 px-4 shadow">
          🔒 {status.daysLeft !== undefined
            ? <>Teste grátis: {status.daysLeft} dia{status.daysLeft === 1 ? "" : "s"} restante{status.daysLeft === 1 ? "" : "s"}</>
            : <>Teste grátis: os 2 dias começam quando você conectar o WhatsApp</>}
          {" "}— Disparo em massa, criação de templates e Agente I.A. só nos planos pagos.{" "}
          <button type="button" onClick={() => openPlans()} className="underline">Compre um plano para liberar</button>
        </div>
      )}
      {status.mode === "paid" && status.daysLeft !== undefined && status.daysLeft <= 3 && (
        <div className="fixed top-0 inset-x-0 z-50 bg-orange-500 text-white text-center text-sm font-semibold py-2 px-4 shadow">
          ⚠️ Seu plano vence em {status.daysLeft} dia{status.daysLeft === 1 ? "" : "s"} — <button type="button" onClick={() => openPlans()} className="underline">renove agora</button> para não travar o CRM.
        </div>
      )}
      <PlanAccessInfoContext.Provider value={{ daysLeft: status.daysLeft, openPlans }}>
        <div className={showTopBanner ? "pt-9" : ""}>{children}</div>
      </PlanAccessInfoContext.Provider>
      {paymentLightbox}
    </PlanModeContext.Provider>
  );
}
