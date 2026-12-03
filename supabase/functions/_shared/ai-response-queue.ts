/** Claims are retained while generating, so an inbound message can supersede them. */
export async function dispatchAiResponses(supabase: any, respond: (contact: any, sourceId: string, token: string) => Promise<any>) {
  const { data: jobs, error } = await supabase.rpc('crm_claim_ai_responses', { p_limit: 5 });
  if (error) throw new Error(error.message);
  await Promise.all((jobs || []).map(async (job: any) => {
    try {
      const { data: contact, error: contactError } = await supabase.from('crm_contacts').select('*').eq('id', job.contact_id).maybeSingle();
      if (contactError) throw new Error(contactError.message);
      const result = contact ? await respond(contact, job.source_message_id, job.claim_token) : { success: true };
      // Preserve the burst until the newer webhook enqueues its generation;
      // otherwise a slow media webhook would incorrectly restart at 15s.
      if (result?.skipped === 'superseded_response' || result?.skipped === 'newer_message_waiting') return;
      const query = supabase.from('crm_ai_response_queue');
      const finish = result?.success === false
        ? query.update({ status: 'failed' })
        : query.delete();
      const { error: finishError } = await finish.eq('contact_id', job.contact_id).eq('claim_token', job.claim_token).eq('source_message_id', job.source_message_id);
      if (finishError) throw new Error(finishError.message);
    } catch (err) {
      // Never retry ambiguous sends. A new inbound message creates a fresh generation.
      await supabase.from('crm_ai_response_queue').update({ status: 'failed' }).eq('contact_id', job.contact_id).eq('claim_token', job.claim_token);
      console.error('[AI-TIMING] Resposta falhou:', job.contact_id, err instanceof Error ? err.message : String(err));
    }
  }));
}

export async function isAiResponseCurrent(supabase: any, contactId: string, sourceId: string, token: string) {
  const { data: job, error } = await supabase.from('crm_ai_response_queue').select('source_message_id, claim_token, status').eq('contact_id', contactId).maybeSingle();
  if (error) throw new Error(error.message);
  if (job?.source_message_id !== sourceId || job?.claim_token !== token || job?.status !== 'processing') return false;
  const { data: latest, error: messageError } = await supabase.from('crm_messages').select('meta_message_id').eq('contact_id', contactId).eq('direction', 'inbound').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
  if (messageError) throw new Error(messageError.message);
  return latest?.meta_message_id === sourceId;
}