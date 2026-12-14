import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export {
  resolveCommercialAccess,
  requiresPaidPlan,
  type CommercialAccess,
  type CommercialProfile,
} from "../../supabase/functions/_shared/commercial-access";

export const COMMERCIAL_ACCESS_RECHECK_EVENT = "crm-commercial-access-recheck";

/** Falha de leitura mantém a opção desativada, nunca cria teste por acidente. */
export async function readFreeTrialEnabled(): Promise<boolean> {
  try {
    const { data, error } = await (supabase as any)
      .from("sales_commercial_settings")
      .select("free_trial_enabled")
      .eq("id", "global")
      .maybeSingle();
    return !error && data?.free_trial_enabled === true;
  } catch {
    return false;
  }
}

export function useFreeTrialEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let mounted = true;
    void readFreeTrialEnabled().then((value) => {
      if (mounted) setEnabled(value);
    });
    return () => { mounted = false; };
  }, []);
  return enabled;
}

export function requestCommercialAccessRecheck(): void {
  window.dispatchEvent(new Event(COMMERCIAL_ACCESS_RECHECK_EVENT));
}
