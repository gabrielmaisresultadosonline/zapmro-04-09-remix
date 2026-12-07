import { z } from 'npm:zod@3.25.76';

export const COMMERCIAL_STATUSES = ['new_lead', 'negotiating', 'awaiting_payment', 'purchase_approved', 'purchase_not_completed'] as const;
export const META_EVENT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const UUID = z.string().uuid();

export function normalizeSaleAmount(value: unknown): number | null {
  let parsed: number;
  if (typeof value === 'number') parsed = value;
  else if (typeof value === 'string') {
    let text = value.trim().replace(/[R$\s]/g, '');
    if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
    parsed = Number(text);
  } else return null;
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 9_999_999_999.99) return null;
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

export function purchaseEligibility(purchasedAt: string, ctwaClid: string | null | undefined, now = Date.now()) {
  const eventTime = Date.parse(purchasedAt);
  if (!Number.isFinite(eventTime)) return { eligible: false, code: 'invalid_date', message: 'Data da compra inválida.' };
  if (eventTime > now + 5 * 60 * 1000) return { eligible: false, code: 'future_date', message: 'A data da compra não pode estar no futuro.' };
  if (!ctwaClid?.trim()) return { eligible: false, code: 'missing_ctwa', message: 'Conversão não elegível: esta conversa não tem um identificador de anúncio Click-to-WhatsApp.' };
  if (now - eventTime > META_EVENT_MAX_AGE_MS) return { eligible: false, code: 'event_too_old', message: 'Conversão não elegível: a Meta aceita eventos de mensagens com até 7 dias.' };
  return { eligible: true, code: 'eligible', message: '' };
}

export function buildBusinessMessagingPurchaseEvent(input: {
  datasetId: string; graphVersion: string; wabaId: string; ctwaClid: string;
  saleId: string; purchasedAt: string; amount: number;
}) {
  return {
    url: `https://graph.facebook.com/${input.graphVersion}/${input.datasetId}/events`,
    body: {
      data: [{
        event_name: 'Purchase',
        event_time: Math.floor(Date.parse(input.purchasedAt) / 1000),
        event_id: input.saleId,
        action_source: 'business_messaging',
        messaging_channel: 'whatsapp',
        user_data: {
          whatsapp_business_account_id: input.wabaId,
          ctwa_clid: input.ctwaClid,
        },
        custom_data: { currency: 'BRL', value: input.amount },
      }],
      partner_agent: 'ZAPMRO',
    },
  };
}

const SettingsSchema = z.object({
  datasetId: z.string().trim().regex(/^\d{5,30}$/, 'Dataset ID inválido').nullable().optional(),
  wabaId: z.string().trim().regex(/^\d{5,30}$/, 'WABA ID inválido').nullable().optional(),
  graphApiVersion: z.string().trim().regex(/^v\d{1,2}\.\d$/).default('v25.0'),
  accessToken: z.string().trim().max(4096).optional(),
  enabled: z.boolean().default(false),
});

function publicSale(row: any) {
  if (!row) return null;
  return {
    id: row.id, contact_id: row.contact_id, attribution_id: row.attribution_id,
    amount: Number(row.amount), currency: row.currency, purchased_at: row.purchased_at,
    notes: row.notes, meta_status: row.meta_status, meta_attempts: row.meta_attempts,
    meta_error: row.meta_error, meta_sent_at: row.meta_sent_at, created_at: row.created_at,
  };
}

async function ownedContact(supabase: any, userId: string, contactId: string) {
  const { data, error } = await supabase.from('crm_contacts').select('id,user_id,wa_id,name,whatsapp_number_id').eq('id', contactId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Contato não encontrado neste cadastro.');
  return data;
}

export async function getContactSalesSummary(supabase: any, userId: string, contactId: string) {
  await ownedContact(supabase, userId, contactId);
  const [statusRes, originsRes, salesRes, historyRes] = await Promise.all([
    supabase.from('crm_contact_commercial_status').select('*').eq('contact_id', contactId).eq('user_id', userId).maybeSingle(),
    supabase.from('crm_contact_ad_attributions').select('id,source_id,source_type,source_url,headline,body,occurred_at').eq('contact_id', contactId).eq('user_id', userId).order('occurred_at', { ascending: true }),
    supabase.from('crm_sales').select('*').eq('contact_id', contactId).eq('user_id', userId).order('purchased_at', { ascending: false }).limit(20),
    supabase.from('crm_commercial_status_history').select('id,sale_id,previous_status,new_status,created_at').eq('contact_id', contactId).eq('user_id', userId).order('created_at', { ascending: false }).limit(30),
  ]);
  for (const result of [statusRes, originsRes, salesRes, historyRes]) if (result.error) throw result.error;
  return {
    status: statusRes.data?.status || 'new_lead',
    latestSaleId: statusRes.data?.latest_sale_id || null,
    origins: originsRes.data || [],
    sales: (salesRes.data || []).map(publicSale),
    currentSale: publicSale(salesRes.data?.[0]),
    history: historyRes.data || [],
  };
}

export async function recordContactAdAttribution(supabase: any, input: {
  userId: string; contactId: string; whatsappNumberId?: string | null; messageId?: string | null;
  referral: any; occurredAt: string;
}) {
  const referral = input.referral;
  if (!referral || typeof referral !== 'object' || (!referral.ctwa_clid && !referral.source_id)) return;
  const { error } = await supabase.from('crm_contact_ad_attributions').insert({
    user_id: input.userId, contact_id: input.contactId,
    whatsapp_number_id: input.whatsappNumberId || null, message_id: input.messageId || null,
    ctwa_clid: referral.ctwa_clid || null, source_id: referral.source_id || null,
    source_type: referral.source_type || null, source_url: referral.source_url || null,
    headline: referral.headline || null, body: referral.body || null,
    referral, occurred_at: input.occurredAt,
  });
  // O índice da mensagem torna uma entrega repetida do webhook inócua.
  if (error && error.code !== '23505') throw error;
}

async function getSettings(supabase: any, userId: string, whatsappNumberId: string | null) {
  let query = supabase.from('crm_meta_conversion_settings').select('*').eq('user_id', userId);
  query = whatsappNumberId ? query.eq('whatsapp_number_id', whatsappNumberId) : query.is('whatsapp_number_id', null);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data;
}

async function numberWabaId(supabase: any, userId: string, whatsappNumberId: string | null) {
  if (!whatsappNumberId) return null;
  const { data } = await supabase.from('crm_whatsapp_numbers').select('meta_waba_id').eq('id', whatsappNumberId).eq('user_id', userId).maybeSingle();
  return data?.meta_waba_id ? String(data.meta_waba_id) : null;
}

async function numberAccessToken(supabase: any, userId: string, whatsappNumberId: string | null) {
  if (!whatsappNumberId) return null;
  const { data } = await supabase.from('crm_whatsapp_numbers').select('meta_access_token').eq('id', whatsappNumberId).eq('user_id', userId).maybeSingle();
  return data?.meta_access_token ? String(data.meta_access_token) : null;
}

/** Token do número conectado (salvo ao conectar o WhatsApp) primeiro; o token colado nos Ajustes é só alternativa opcional. */
export function candidateTokens(...tokens: Array<string | null | undefined>) {
  return [...new Set(tokens.map((t) => String(t || '').trim()).filter(Boolean))];
}

/** Recusa explícita por falta de permissão ou token inválido: tentar outro token não duplica nada. */
export function isPermissionError(body: any) {
  const error = body?.error;
  if (!error) return false;
  const code = Number(error.code);
  const text = String(error.message || '').toLowerCase();
  return code === 10 || code === 190 || (code >= 200 && code < 300) || (code === 100 && text.includes('permission'));
}

const PERMISSION_HELP = 'O token não tem permissão para a conta WhatsApp deste número. O token gerado no Pixel (API de Conversões) só serve para o site. Gere um token de Usuário do sistema no Gerenciador de Negócios com a conta WhatsApp e o Pixel como ativos e as permissões whatsapp_business_management e whatsapp_business_manage_events, ou reconecte o número dando essa permissão.';

async function assertOwnedNumber(supabase: any, userId: string, whatsappNumberId: string) {
  const { data, error } = await supabase.from('crm_whatsapp_numbers').select('id').eq('id', whatsappNumberId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Número de WhatsApp não encontrado neste cadastro.');
}

function publicSettings(row: any) {
  return {
    datasetId: row?.dataset_id || '', wabaId: row?.waba_id || '',
    graphApiVersion: row?.graph_api_version || 'v25.0', enabled: row?.enabled === true,
    hasAccessToken: Boolean(row?.access_token), lastTestStatus: row?.last_test_status || null,
    lastTestError: row?.last_test_error || null, lastTestedAt: row?.last_tested_at || null,
  };
}

function metaError(payload: any, fallback: string) {
  const error = payload?.error;
  return String(error?.error_user_msg || error?.message || fallback).slice(0, 700);
}

export function isDatasetNotLinkedError(body: any) {
  const text = JSON.stringify(body?.error || '').toLowerCase();
  return text.includes('whatsapp_business_account_id') || (text.includes('/dataset') && text.includes('whatsapp'));
}

export async function resolveWabaDatasetWithTokens(fetchImpl: typeof fetch, graphVersion: string, wabaId: string, tokens: string[]) {
  let lastPayload: any = null;
  let lastStatus = 0;
  for (const token of tokens) {
    const response = await fetchImpl(`https://graph.facebook.com/${graphVersion}/${wabaId}/dataset`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000),
    });
    const payload = await response.json().catch(() => null);
    if (response.ok && payload?.id) return { datasetId: String(payload.id), token };
    lastPayload = payload; lastStatus = response.status;
    if (!isPermissionError(payload)) break;
  }
  if (isPermissionError(lastPayload)) throw new Error(`${metaError(lastPayload, 'Sem permissão')} — ${PERMISSION_HELP}`);
  throw new Error(metaError(lastPayload, `A Meta não devolveu o Pixel do WhatsApp (HTTP ${lastStatus}).`));
}

export async function resolveWabaDataset(fetchImpl: typeof fetch, graphVersion: string, wabaId: string, token: string) {
  return (await resolveWabaDatasetWithTokens(fetchImpl, graphVersion, wabaId, [token])).datasetId;
}

export async function sendSaleConversion(supabase: any, userId: string, saleId: string, allowRetry: boolean, fetchImpl: typeof fetch) {
  const { data: sale, error: saleError } = await supabase.from('crm_sales').select('*').eq('id', saleId).eq('user_id', userId).maybeSingle();
  if (saleError) throw saleError;
  if (!sale) throw new Error('Venda não encontrada.');
  if (sale.meta_status === 'sent') return { sale: publicSale(sale), attempted: false };
  if (sale.meta_status === 'processing' && Date.now() - Date.parse(sale.processing_started_at || sale.updated_at) < 15 * 60 * 1000) {
    return { sale: publicSale(sale), attempted: false };
  }
  if (!allowRetry && sale.meta_status !== 'pending') return { sale: publicSale(sale), attempted: false };
  if (allowRetry && !['pending', 'failed', 'processing', 'not_eligible'].includes(sale.meta_status)) return { sale: publicSale(sale), attempted: false };

  const { data: attribution } = sale.attribution_id
    ? await supabase.from('crm_contact_ad_attributions').select('*').eq('id', sale.attribution_id).eq('user_id', userId).maybeSingle()
    : { data: null };
  const eligibility = purchaseEligibility(sale.purchased_at, attribution?.ctwa_clid);
  if (!eligibility.eligible) {
    const { data: updated, error } = await supabase.from('crm_sales').update({ meta_status: 'not_eligible', meta_error: eligibility.message, processing_started_at: null, updated_at: new Date().toISOString() }).eq('id', sale.id).select('*').single();
    if (error) throw error;
    return { sale: publicSale(updated), attempted: false };
  }

  const storedConfig = await getSettings(supabase, userId, sale.whatsapp_number_id || null);
  const config = storedConfig ? { ...storedConfig, waba_id: (await numberWabaId(supabase, userId, sale.whatsapp_number_id || null)) || storedConfig.waba_id } : null;
  const tokens = candidateTokens(await numberAccessToken(supabase, userId, sale.whatsapp_number_id || null), config?.access_token);
  if (!config?.enabled || !config?.dataset_id || !config?.waba_id || tokens.length === 0) {
    const message = 'Venda registrada. Configure e ative Pixel e conversões Meta para este número nos Ajustes.';
    const { data: updated, error } = await supabase.from('crm_sales').update({ meta_status: 'pending', meta_error: message, processing_started_at: null, updated_at: new Date().toISOString() }).eq('id', sale.id).select('*').single();
    if (error) throw error;
    return { sale: publicSale(updated), attempted: false };
  }

  const claimStatuses = allowRetry ? ['pending', 'failed', 'processing', 'not_eligible'] : ['pending'];
  const { data: claimed, error: claimError } = await supabase.from('crm_sales').update({
    meta_status: 'processing', meta_attempts: Number(sale.meta_attempts || 0) + 1,
    meta_error: null, processing_started_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq('id', sale.id).eq('user_id', userId).in('meta_status', claimStatuses).select('*').maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return { sale: publicSale(sale), attempted: false };

  const postEvent = async (datasetId: string, token: string) => {
    const event = buildBusinessMessagingPurchaseEvent({
      datasetId, graphVersion: config.graph_api_version || 'v25.0', wabaId: config.waba_id,
      ctwaClid: attribution.ctwa_clid, saleId: sale.id, purchasedAt: sale.purchased_at, amount: Number(sale.amount),
    });
    const response = await fetchImpl(event.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(event.body), signal: AbortSignal.timeout(20_000),
    });
    const body = await response.json().catch(() => null);
    return { response, body, ok: response.ok && !body?.error && Number(body?.events_received ?? 1) > 0 };
  };
  let responseStatus = 'failed';
  let responseBody: any = null;
  let errorMessage = '';
  try {
    // Recusas explícitas (permissão ou token) não são ambíguas: tentar o próximo token não duplica a compra.
    let result = await postEvent(config.dataset_id, tokens[0]);
    for (let i = 1; i < tokens.length && !result.ok && isPermissionError(result.body); i++) result = await postEvent(config.dataset_id, tokens[i]);
    // Recusa definitiva porque o Pixel não está ligado à WABA: a Meta manda usar o Dataset de POST /{waba}/dataset.
    // Uma recusa explícita não é ambígua, então reenviar uma vez para o Dataset correto não duplica a compra.
    if (!result.ok && result.body?.error && isDatasetNotLinkedError(result.body)) {
      const linked = await resolveWabaDatasetWithTokens(fetchImpl, config.graph_api_version || 'v25.0', config.waba_id, tokens);
      if (linked.datasetId !== String(config.dataset_id)) {
        await supabase.from('crm_meta_conversion_settings').update({ dataset_id: linked.datasetId, updated_at: new Date().toISOString() }).eq('id', config.id).eq('user_id', userId);
      }
      result = await postEvent(linked.datasetId, linked.token);
    }
    if (!result.ok && isPermissionError(result.body)) {
      responseBody = result.body;
      throw new Error(`${metaError(result.body, 'Sem permissão')} — ${PERMISSION_HELP}`);
    }
    responseBody = result.body;
    if (result.ok) responseStatus = 'sent';
    else errorMessage = metaError(responseBody, `A Meta recusou a conversão (HTTP ${result.response.status}).`);
  } catch (error: any) {
    // Nenhuma repetição automática: uma resposta ambígua exige reprocessamento manual.
    errorMessage = String(error?.message || 'Falha de comunicação com a Meta.').slice(0, 700);
  }
  const { data: finished, error: finishError } = await supabase.from('crm_sales').update({
    meta_status: responseStatus, meta_response: responseBody,
    meta_error: responseStatus === 'sent' ? null : errorMessage,
    meta_sent_at: responseStatus === 'sent' ? new Date().toISOString() : null,
    processing_started_at: null, updated_at: new Date().toISOString(),
  }).eq('id', sale.id).eq('meta_status', 'processing').select('*').single();
  if (finishError) throw finishError;
  return { sale: publicSale(finished), attempted: true };
}

export async function handleSalesConversionsAction(supabase: any, userId: string, action: string, params: any, fetchImpl: typeof fetch = fetch) {
  if (action === 'getMetaConversionSettings') {
    const whatsappNumberId = UUID.parse(params.whatsappNumberId);
    await assertOwnedNumber(supabase, userId, whatsappNumberId);
    return { status: 200, body: { success: true, settings: { ...publicSettings(await getSettings(supabase, userId, whatsappNumberId)), numberWabaId: await numberWabaId(supabase, userId, whatsappNumberId) } } };
  }
  if (action === 'getContactSales') {
    const contactId = UUID.parse(params.contactId);
    return { status: 200, body: { success: true, summary: await getContactSalesSummary(supabase, userId, contactId) } };
  }
  if (action === 'setContactCommercialStatus') {
    const contactId = UUID.parse(params.contactId);
    const status = z.enum(['new_lead', 'negotiating', 'awaiting_payment', 'purchase_not_completed']).parse(params.status);
    await ownedContact(supabase, userId, contactId);
    const { error } = await supabase.rpc('crm_set_contact_commercial_status', { p_user_id: userId, p_contact_id: contactId, p_status: status });
    if (error) throw error;
    return { status: 200, body: { success: true, summary: await getContactSalesSummary(supabase, userId, contactId) } };
  }
  if (action === 'confirmContactSale') {
    const contactId = UUID.parse(params.contactId);
    const saleId = UUID.parse(params.saleId);
    const amount = normalizeSaleAmount(params.amount);
    if (!amount) throw new Error('Informe um valor de venda maior que zero.');
    const purchasedAt = new Date(z.string().datetime({ offset: true }).parse(params.purchasedAt)).toISOString();
    if (!purchaseEligibility(purchasedAt, 'validation-only').eligible && Date.parse(purchasedAt) > Date.now() + 5 * 60 * 1000) throw new Error('A data da compra não pode estar no futuro.');
    const notes = z.string().max(2000).optional().parse(params.notes || undefined) || null;
    const { error } = await supabase.rpc('crm_confirm_contact_sale', {
      p_user_id: userId, p_contact_id: contactId, p_sale_id: saleId, p_amount: amount,
      p_purchased_at: purchasedAt, p_notes: notes,
    });
    if (error) throw error;
    const conversion = await sendSaleConversion(supabase, userId, saleId, false, fetchImpl);
    const summary = await getContactSalesSummary(supabase, userId, contactId);
    return { status: 200, body: { success: true, sale: conversion.sale, summary } };
  }
  if (action === 'retryContactSaleConversion') {
    const saleId = UUID.parse(params.saleId);
    const conversion = await sendSaleConversion(supabase, userId, saleId, true, fetchImpl);
    const { data: sale } = await supabase.from('crm_sales').select('contact_id').eq('id', saleId).eq('user_id', userId).maybeSingle();
    return { status: 200, body: { success: true, sale: conversion.sale, summary: sale ? await getContactSalesSummary(supabase, userId, sale.contact_id) : null } };
  }
  if (action === 'saveMetaConversionSettings') {
    const whatsappNumberId = UUID.parse(params.whatsappNumberId);
    await assertOwnedNumber(supabase, userId, whatsappNumberId);
    const parsed = SettingsSchema.parse(params.settings);
    const current = await getSettings(supabase, userId, whatsappNumberId);
    const accessToken = parsed.accessToken || current?.access_token || null;
    const autoWaba = await numberWabaId(supabase, userId, whatsappNumberId);
    if (autoWaba) parsed.wabaId = autoWaba;
    if (parsed.enabled && !parsed.wabaId) throw new Error('Este número ainda não tem a conta WhatsApp Business identificada. Reconecte o número e tente de novo.');
    const hasNumberToken = Boolean(await numberAccessToken(supabase, userId, whatsappNumberId));
    if (parsed.enabled && (!parsed.datasetId || (!accessToken && !hasNumberToken))) throw new Error('Para ativar, informe o Pixel ID (ou clique em Buscar Pixel) e mantenha o WhatsApp deste número conectado.');
    const row = {
      user_id: userId, whatsapp_number_id: whatsappNumberId, dataset_id: parsed.datasetId || null, waba_id: parsed.wabaId || null,
      graph_api_version: parsed.graphApiVersion, enabled: parsed.enabled,
      last_test_status: null, last_test_error: null, last_tested_at: null,
      ...(parsed.accessToken ? { access_token: accessToken } : {}), updated_at: new Date().toISOString(),
    };
    const { error } = current?.id
      ? await supabase.from('crm_meta_conversion_settings').update(row).eq('id', current.id).eq('user_id', userId)
      : await supabase.from('crm_meta_conversion_settings').insert(row);
    if (error) throw error;
    return { status: 200, body: { success: true, settings: { ...publicSettings({ ...(current || {}), ...row, access_token: accessToken }), numberWabaId: autoWaba } } };
  }
  if (action === 'listMetaConversionEvents') {
    const whatsappNumberId = UUID.parse(params.whatsappNumberId);
    await assertOwnedNumber(supabase, userId, whatsappNumberId);
    const status = z.enum(['all', 'sent', 'failed', 'pending', 'not_eligible', 'processing']).default('all').parse(params.status || 'all');
    let query = supabase.from('crm_sales').select('*').eq('user_id', userId).eq('whatsapp_number_id', whatsappNumberId).order('created_at', { ascending: false }).limit(200);
    if (status !== 'all') query = query.eq('meta_status', status);
    const { data: sales, error } = await query;
    if (error) throw error;
    const ids = [...new Set((sales || []).map((row: any) => row.contact_id).filter(Boolean))];
    const { data: contacts } = ids.length
      ? await supabase.from('crm_contacts').select('id, name, wa_id').eq('user_id', userId).in('id', ids)
      : { data: [] };
    const byId = new Map<string, any>((contacts || []).map((c: any) => [c.id, c]));
    const events = (sales || []).map((row: any) => ({ ...publicSale(row), contact_name: byId.get(row.contact_id)?.name || null, contact_wa_id: byId.get(row.contact_id)?.wa_id || null }));
    return { status: 200, body: { success: true, events } };
  }
  if (action === 'linkMetaDatasetToWaba') {
    // A Meta só aceita compras do WhatsApp no Dataset associado à WABA; POST /{waba}/dataset devolve o existente ou cria um.
    const whatsappNumberId = UUID.parse(params.whatsappNumberId);
    await assertOwnedNumber(supabase, userId, whatsappNumberId);
    const config = await getSettings(supabase, userId, whatsappNumberId);
    const wabaId = (await numberWabaId(supabase, userId, whatsappNumberId)) || config?.waba_id;
    const tokens = candidateTokens(await numberAccessToken(supabase, userId, whatsappNumberId), config?.access_token);
    if (tokens.length === 0) throw new Error('Este número não tem o token da conexão com o WhatsApp. Reconecte o número.');
    if (!wabaId) throw new Error('Este número ainda não tem a conta WhatsApp Business identificada. Reconecte o número.');
    const graphVersion = config?.graph_api_version || 'v25.0';
    const { datasetId } = await resolveWabaDatasetWithTokens(fetchImpl, graphVersion, wabaId, tokens);
    const update = { dataset_id: datasetId, waba_id: wabaId, last_test_status: 'connected', last_test_error: null, last_tested_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    const { error } = config?.id
      ? await supabase.from('crm_meta_conversion_settings').update(update).eq('id', config.id).eq('user_id', userId)
      : await supabase.from('crm_meta_conversion_settings').insert({ ...update, user_id: userId, whatsapp_number_id: whatsappNumberId, graph_api_version: graphVersion, enabled: false });
    if (error) throw error;
    return { status: 200, body: { success: true, settings: { ...publicSettings({ ...(config || { graph_api_version: graphVersion, enabled: false }), ...update }), numberWabaId: wabaId }, previousDatasetId: config?.dataset_id || null } };
  }
  if (action === 'testMetaConversionConnection') {
    const whatsappNumberId = UUID.parse(params.whatsappNumberId);
    await assertOwnedNumber(supabase, userId, whatsappNumberId);
    const config = await getSettings(supabase, userId, whatsappNumberId);
    const tokens = candidateTokens(await numberAccessToken(supabase, userId, whatsappNumberId), config?.access_token);
    if (!config?.id || tokens.length === 0) throw new Error('Salve a integração deste número antes de testar.');
    const wabaId = (await numberWabaId(supabase, userId, whatsappNumberId)) || config.waba_id;
    let status = 'failed';
    let message = '';
    let datasetId = config.dataset_id ? String(config.dataset_id) : '';
    let changed = false;
    try {
      if (!wabaId) throw new Error('Este número ainda não tem a conta WhatsApp Business identificada. Reconecte o número.');
      // A compra do WhatsApp só é aceita no Dataset ligado à WABA deste número; ele passa a ser o Pixel salvo.
      const linked = await resolveWabaDatasetWithTokens(fetchImpl, config.graph_api_version || 'v25.0', wabaId, tokens);
      changed = linked.datasetId !== datasetId;
      datasetId = linked.datasetId;
      status = 'connected';
    } catch (error: any) {
      message = String(error?.message || 'Falha de comunicação com a Meta.').slice(0, 900);
    }
    const update: Record<string, unknown> = { last_test_status: status, last_test_error: status === 'connected' ? null : message, last_tested_at: new Date().toISOString() };
    if (status === 'connected' && changed) Object.assign(update, { dataset_id: datasetId, waba_id: wabaId, updated_at: new Date().toISOString() });
    await supabase.from('crm_meta_conversion_settings').update(update).eq('id', config.id).eq('user_id', userId);
    const okMessage = changed
      ? `Conectado. O Pixel ligado ao WhatsApp deste número é ${datasetId} e foi salvo no lugar do anterior. Reenvie as vendas com falha.`
      : 'Conectado: o Pixel está ligado à conta WhatsApp deste número. Uma venda real confirma o envio do Purchase.';
    return { status: 200, body: { success: status === 'connected', status, datasetId: status === 'connected' ? datasetId : undefined, error: status === 'connected' ? null : message, message: status === 'connected' ? okMessage : undefined } };
  }
  return null;
}

export const SALES_CONVERSION_ACTIONS = ['getMetaConversionSettings', 'getContactSales', 'setContactCommercialStatus', 'confirmContactSale', 'retryContactSaleConversion', 'saveMetaConversionSettings', 'testMetaConversionConnection', 'linkMetaDatasetToWaba', 'listMetaConversionEvents'];
