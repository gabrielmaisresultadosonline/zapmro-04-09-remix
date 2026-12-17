import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, ExternalLink, Loader2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { requestCommercialAccessRecheck } from "@/lib/commercialAccess";
import type { RenewPlanKey } from "@/lib/planAccess";

export const RENEW_PLANS: Array<{ key: RenewPlanKey; name: string; price: string; per: string; badge?: string }> = [
  { key: "mensal", name: "Mensal", price: "R$ 97", per: "/mês" },
  { key: "semestral", name: "6 Meses", price: "R$ 447", per: "/6 meses", badge: "Mais popular" },
  { key: "anual", name: "Anual", price: "R$ 597", per: "/ano" },
];

type Step =
  | { kind: "choose" }
  | { kind: "creating" }
  | { kind: "waiting"; orderId: string; link: string; expiresAt: number }
  | { kind: "approved" }
  | { kind: "expired" }
  | { kind: "error"; message: string };

/**
 * Pagamento do plano sem sair do CRM: gera o link para o cadastro que está
 * logado e confere o pagamento em tempo real; ao aprovar, a tela é liberada.
 * Fica acima do aviso de acesso travado (por isso não usa o Dialog padrão).
 */
export default function PlanPaymentLightbox({ open, plan, onClose }: { open: boolean; plan?: RenewPlanKey; onClose: () => void }) {
  const [selected, setSelected] = useState<RenewPlanKey | undefined>(plan);
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const [remaining, setRemaining] = useState(900);

  async function start(key: RenewPlanKey) {
    setSelected(key);
    setStep({ kind: "creating" });
    try {
      const { data, error } = await supabase.functions.invoke("crm-sales-checkout", { body: { plan: key, renew: true } });
      if (error || !data?.success) {
        let message = data?.error || "Não foi possível gerar o pagamento. Tente novamente.";
        try {
          const details = await (error as { context?: Response } | null)?.context?.json();
          if (typeof details?.error === "string") message = details.error;
        } catch { /* mantém a mensagem padrão */ }
        setStep({ kind: "error", message });
        return;
      }
      setStep({ kind: "waiting", orderId: data.order_id, link: data.payment_link, expiresAt: new Date(data.expires_at).getTime() });
      window.open(data.payment_link, "_blank", "noopener");
    } catch {
      setStep({ kind: "error", message: "Não foi possível gerar o pagamento. Tente novamente." });
    }
  }

  useEffect(() => {
    if (!open) return;
    setRemaining(900);
    if (plan) void start(plan);
    else { setSelected(undefined); setStep({ kind: "choose" }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plan]);

  useEffect(() => {
    if (!open || step.kind !== "waiting") return;
    const { orderId, expiresAt } = step;
    let active = true;
    const tick = window.setInterval(() => setRemaining(Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))), 1000);
    const verify = async () => {
      try {
        const { data } = await supabase.functions.invoke("crm-sales-verify", { body: { order_id: orderId } });
        if (!active) return;
        if (data?.status === "approved") {
          setStep({ kind: "approved" });
          requestCommercialAccessRecheck();
        } else if (data?.status === "expired") {
          setStep({ kind: "expired" });
        }
      } catch { /* tenta de novo na próxima conferência */ }
    };
    void verify();
    const poll = window.setInterval(verify, 5000);
    return () => { active = false; window.clearInterval(tick); window.clearInterval(poll); };
  }, [open, step]);

  if (!open) return null;
  const info = RENEW_PLANS.find((p) => p.key === selected);
  const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
  const ss = String(remaining % 60).padStart(2, "0");

  return (
    <div className="fixed inset-0 z-[10050] flex items-center justify-center overflow-y-auto bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Pagamento do plano">
      <div className="relative my-8 w-full max-w-md rounded-3xl bg-white p-6 text-slate-900 shadow-2xl">
        <button onClick={onClose} aria-label="Fechar" className="absolute right-4 top-4 text-slate-400 hover:text-slate-700">
          <X className="h-5 w-5" />
        </button>

        {step.kind === "choose" && (
          <div className="space-y-4">
            <div>
              <h2 className="text-xl font-black">Escolha seu plano</h2>
              <p className="text-sm text-slate-600">O pagamento é para o cadastro em que você está logado.</p>
            </div>
            <div className="space-y-2">
              {RENEW_PLANS.map((p) => (
                <button
                  key={p.key}
                  onClick={() => void start(p.key)}
                  className={`flex w-full items-center justify-between rounded-2xl border-2 p-4 text-left transition hover:border-green-500 ${p.badge ? "border-green-500 bg-green-50" : "border-slate-200"}`}
                >
                  <span className="font-bold">
                    {p.name}
                    {p.badge && <span className="ml-2 rounded-full bg-green-600 px-2 py-0.5 text-[10px] font-bold text-white">{p.badge}</span>}
                  </span>
                  <span><span className="text-lg font-black">{p.price}</span><span className="text-xs text-slate-500">{p.per}</span></span>
                </button>
              ))}
            </div>
            <p className="text-center text-xs text-slate-500">Pagamento processado via InfinitePay</p>
          </div>
        )}

        {step.kind === "creating" && (
          <div className="space-y-3 py-8 text-center">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-green-600" />
            <p className="text-sm text-slate-600">Gerando o pagamento do plano {info?.name}…</p>
          </div>
        )}

        {step.kind === "waiting" && (
          <div className="space-y-4 py-2 text-center">
            <div className="mx-auto inline-flex h-16 w-16 items-center justify-center rounded-full bg-blue-100">
              <Clock className="h-8 w-8 animate-pulse text-blue-600" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Aguardando pagamento</h2>
              <p className="text-sm text-slate-600">Plano {info?.name} — {info?.price}. Estamos verificando seu pagamento em tempo real.</p>
            </div>
            <div className="text-3xl font-bold tabular-nums text-blue-600">{mm}:{ss}</div>
            <a href={step.link} target="_blank" rel="noopener" className="flex w-full items-center justify-center gap-2 rounded-md bg-green-600 py-3 font-bold text-white hover:bg-green-700">
              <ExternalLink className="h-4 w-4" /> Abrir página de pagamento
            </a>
            <p className="text-xs text-slate-500">Deixe esta janela aberta: assim que o pagamento for aprovado, o CRM é liberado sozinho.</p>
          </div>
        )}

        {step.kind === "approved" && (
          <div className="space-y-3 py-6 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-green-600" />
            <h2 className="text-lg font-bold">Pagamento aprovado!</h2>
            <p className="text-sm text-slate-600">Seu plano foi liberado. O CRM já pode ser usado.</p>
            <Button onClick={onClose} className="bg-green-600 text-white hover:bg-green-700">Continuar</Button>
          </div>
        )}

        {(step.kind === "expired" || step.kind === "error") && (
          <div className="space-y-3 py-6 text-center">
            <AlertCircle className="mx-auto h-14 w-14 text-red-600" />
            <h2 className="text-lg font-bold">{step.kind === "expired" ? "Tempo esgotado" : "Pagamento não gerado"}</h2>
            <p className="text-sm text-slate-600">{step.kind === "expired" ? "O link expirou. Gere um novo para concluir a compra." : step.message}</p>
            <Button onClick={() => (selected ? void start(selected) : setStep({ kind: "choose" }))} className="bg-green-600 text-white hover:bg-green-700">Tentar novamente</Button>
          </div>
        )}
      </div>
    </div>
  );
}
