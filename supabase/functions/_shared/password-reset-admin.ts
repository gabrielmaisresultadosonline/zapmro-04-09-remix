const TABLE = "crm_password_reset_requirements";

/**
 * Prepara uma nova rodada somente para cadastros que ainda estão nesta tabela.
 * Quem concluiu a troca tem a linha removida e, portanto, nunca entra no lote.
 * A reserva recente é preservada para não duplicar um envio ainda em andamento.
 */
export async function preparePendingPasswordResetResend(supabase: any): Promise<void> {
  const { error: sentError } = await supabase.from(TABLE)
    .update({ email_sent_at: null, email_attempts: 0, email_last_error: null })
    .not("email_sent_at", "is", null);
  if (sentError) throw new Error(sentError.message);

  const { error: exhaustedError } = await supabase.from(TABLE)
    .update({ email_attempts: 0, email_claimed_at: null })
    .is("email_sent_at", null)
    .gte("email_attempts", 3);
  if (exhaustedError) throw new Error(exhaustedError.message);
}
