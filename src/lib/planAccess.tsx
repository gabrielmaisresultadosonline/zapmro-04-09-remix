import { createContext, useContext } from "react";

/** Modo do plano decidido pelo AccessGate (espelhado em _shared/plan-access.ts). */
export type PlanMode = "admin" | "paid" | "trial" | "unpaid" | "grandfathered" | "unknown";
export type RenewPlanKey = "mensal" | "semestral" | "anual";

export const PlanModeContext = createContext<PlanMode>("unknown");

export function usePlanMode(): PlanMode {
  return useContext(PlanModeContext);
}

/** Recursos pagos ficam bloqueados no teste e também quando não há teste ativo. */
export function useIsTrialPlan(): boolean {
  const mode = usePlanMode();
  return mode === "trial" || mode === "unpaid";
}

/** Dias restantes do acesso e abertura da janela de pagamento, vindos do AccessGate. */
export type PlanAccessInfo = { daysLeft?: number; openPlans: (plan?: RenewPlanKey) => void };
export const PlanAccessInfoContext = createContext<PlanAccessInfo>({ openPlans: () => {} });
export const usePlanAccessInfo = () => useContext(PlanAccessInfoContext);

/** Texto do vencimento mostrado no topo do CRM. */
export function planExpiryLabel(mode: PlanMode, daysLeft?: number): string {
  const days = (n: number) => `${n} dia${n === 1 ? "" : "s"}`;
  if (mode === "admin") return "Administrador";
  if (mode === "paid") return daysLeft !== undefined ? `Vence em ${days(daysLeft)}` : "Plano ativo";
  if (mode === "trial") return daysLeft !== undefined ? `Teste: ${days(daysLeft)}` : "Teste grátis";
  if (mode === "unpaid") return "Sem plano";
  return "";
}
