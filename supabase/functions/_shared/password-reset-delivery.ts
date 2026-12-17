import { generateResetToken, hashResetToken, RESET_LINK_HOURS } from "./password-reset-rules.ts";
import { revokeUserSessions, setUserPassword } from "./password-reset.ts";
import { sendCrmPasswordResetEmail } from "./zapmro-sales-email.ts";

export type PasswordResetClaim = {
  user_id: string;
  email: string;
  full_name?: string | null;
  needs_invalidation: boolean;
  email_attempts?: number | null;
};

const TABLE = "crm_password_reset_requirements";

function appBaseUrl(): string {
  return (Deno.env.get("APP_BASE_URL") || Deno.env.get("SITE_URL") || "https://zapmro.com.br").replace(/\/+$/, "");
}

/**
 * Entrega o link de troca a UM cadastro já reservado pelo banco:
 * 1) invalida a senha antiga (uma única vez) e encerra as sessões;
 * 2) grava só o hash do link, com validade;
 * 3) envia o e-mail. Qualquer falha é devolvida ao chamador, sem repetição aqui.
 */
export async function deliverPasswordResetLink(supabase: any, claim: PasswordResetClaim): Promise<"sent" | "not_pending"> {
  try {
    // A pessoa pode ter concluído a troca depois da reserva. Como a conclusão
    // remove a linha, esse cadastro não deve receber nem ter a senha invalidada.
    const { data: pending, error: pendingError } = await supabase.from(TABLE)
      .select("user_id").eq("user_id", claim.user_id).maybeSingle();
    if (pendingError) throw new Error(pendingError.message);
    if (!pending?.user_id) return "not_pending";

    if (claim.needs_invalidation) {
      // Senha aleatória que ninguém conhece: a antiga deixa de abrir a conta.
      await setUserPassword(claim.user_id, `${generateResetToken()}Aa1`);
      const { error } = await supabase.from(TABLE)
        .update({ password_invalidated_at: new Date().toISOString() })
        .eq("user_id", claim.user_id);
      if (error) throw new Error(error.message);
      try {
        await revokeUserSessions(claim.user_id);
      } catch (revokeError) {
        console.error("[PASSWORD-RESET] Sessões antigas não confirmadas:", (revokeError as Error).message);
      }
    }

    const token = generateResetToken();
    const { data: tokenRows, error: tokenError } = await supabase.from(TABLE)
      .update({
        email_token_hash: await hashResetToken(token),
        email_token_expires_at: new Date(Date.now() + RESET_LINK_HOURS * 3600 * 1000).toISOString(),
      })
      .eq("user_id", claim.user_id)
      .select("user_id");
    if (tokenError) throw new Error(tokenError.message);
    if (!tokenRows?.length) return "not_pending";

    await sendCrmPasswordResetEmail({
      to: claim.email,
      fullName: claim.full_name || "",
      link: `${appBaseUrl()}/crm/nova-senha?token=${token}`,
      validHours: RESET_LINK_HOURS,
    });

    await supabase.from(TABLE)
      .update({ email_sent_at: new Date().toISOString(), email_last_error: null })
      .eq("user_id", claim.user_id);
    return "sent";
  } catch (error) {
    await supabase.from(TABLE)
      .update({
        email_attempts: Number(claim.email_attempts || 0) + 1,
        email_last_error: String((error as Error)?.message || error).slice(0, 300),
      })
      .eq("user_id", claim.user_id);
    throw error;
  }
}

/** Devolve a reserva de quem não chegou a ser processado neste lote. */
export async function releasePasswordResetClaims(supabase: any, userIds: string[]): Promise<void> {
  if (!userIds.length) return;
  await supabase.from(TABLE).update({ email_claimed_at: null }).in("user_id", userIds).is("email_sent_at", null);
}
