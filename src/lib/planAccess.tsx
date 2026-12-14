import { createContext, useContext } from "react";

/** Modo do plano decidido pelo AccessGate (espelhado em _shared/plan-access.ts). */
export type PlanMode = "admin" | "paid" | "trial" | "unpaid" | "grandfathered" | "unknown";

export const PlanModeContext = createContext<PlanMode>("unknown");

export function usePlanMode(): PlanMode {
  return useContext(PlanModeContext);
}

/** Recursos pagos ficam bloqueados no teste e também quando não há teste ativo. */
export function useIsTrialPlan(): boolean {
  const mode = usePlanMode();
  return mode === "trial" || mode === "unpaid";
}
