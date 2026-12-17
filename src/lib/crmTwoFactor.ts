import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isCrmTwoFactorPromptOpen, isCrmTwoFactorUnlocked, subscribeCrmTwoFactor } from "@/lib/crmTwoFactorSession";

export type CrmTwoFactorStep =
  | { step: "enroll"; secret: string; otpauthUrl: string }
  | { step: "code" }
  | { step: "done"; token: string };

async function call(body: Record<string, unknown>): Promise<CrmTwoFactorStep> {
  const { data, error } = await supabase.functions.invoke("crm-two-factor", { body });
  if (error) {
    let message = "Não foi possível falar com o servidor. Tente novamente.";
    try {
      const details = await (error as { context?: Response }).context?.json();
      if (typeof details?.error === "string" && details.error) message = details.error;
    } catch {
      /* resposta sem corpo legível: mantém a mensagem padrão */
    }
    throw new Error(message);
  }
  if (!data?.success) throw new Error(data?.error || "Não foi possível verificar o autenticador.");
  return data as CrmTwoFactorStep;
}

/** Primeiro passo: QR Code (cadastro ainda sem autenticador) ou pedido do código. */
export const startCrmTwoFactor = () => call({ action: "start" });
/** Confere o código de 6 números e devolve a liberação desta página. */
export const verifyCrmTwoFactor = (code: string) => call({ action: "verify", code });

export function useCrmTwoFactorUnlocked(): boolean {
  return useSyncExternalStore(subscribeCrmTwoFactor, isCrmTwoFactorUnlocked, () => false);
}
export function useCrmTwoFactorPromptOpen(): boolean {
  return useSyncExternalStore(subscribeCrmTwoFactor, isCrmTwoFactorPromptOpen, () => false);
}
