import { CalendarClock, ShieldAlert, ShieldCheck, User } from "lucide-react";
import { useCrmTwoFactorUnlocked } from "@/lib/crmTwoFactor";
import { requestCrmTwoFactor } from "@/lib/crmTwoFactorSession";
import { planExpiryLabel, usePlanAccessInfo, usePlanMode } from "@/lib/planAccess";
import { cn } from "@/lib/utils";

/** Topo do CRM: quem está logado, quanto falta para o plano vencer e se o autenticador está ativo nesta página. */
export default function AccountStatusChip({ userName }: { userName: string }) {
  const mode = usePlanMode();
  const { daysLeft, openPlans } = usePlanAccessInfo();
  const unlocked = useCrmTwoFactorUnlocked();
  const expiry = planExpiryLabel(mode, daysLeft);
  const canPay = mode !== "admin" && mode !== "unknown";
  const urgent = mode === "unpaid" || (daysLeft !== undefined && daysLeft <= 3);

  return (
    <div className="ml-auto flex items-center gap-1.5 text-[10px] md:text-xs font-semibold">
      {userName && (
        <span className="hidden sm:flex max-w-[160px] items-center gap-1 rounded-full bg-white px-2.5 py-1.5 text-foreground shadow-sm dark:bg-[#111b21]" title={userName}>
          <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{userName}</span>
        </span>
      )}
      {expiry && (
        <button
          type="button"
          disabled={!canPay}
          onClick={() => openPlans()}
          title={canPay ? "Renovar ou comprar plano" : undefined}
          className={cn(
            "flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 shadow-sm",
            urgent ? "bg-orange-500 text-white" : "bg-white text-foreground dark:bg-[#111b21]",
            canPay && "hover:opacity-80",
          )}
        >
          <CalendarClock className="h-3.5 w-3.5 shrink-0" /> {expiry}
        </button>
      )}
      <button
        type="button"
        onClick={() => { if (!unlocked) void requestCrmTwoFactor(); }}
        aria-label={unlocked ? "Google Authenticator ativo" : "Google Authenticator: ativar com o código"}
        title={unlocked
          ? "Google Authenticator ativo nesta página. Ao atualizar a página, o código é pedido de novo."
          : "Google Authenticator não ativado. Clique e digite o código para liberar envios, templates, disparo e as chaves."}
        className={cn(
          "flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-white shadow-sm",
          unlocked ? "cursor-default bg-green-600" : "bg-red-600 hover:bg-red-700",
        )}
      >
        {unlocked ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
        <span className="hidden md:inline">{unlocked ? "Autenticador ativo" : "Ativar autenticador"}</span>
      </button>
    </div>
  );
}
