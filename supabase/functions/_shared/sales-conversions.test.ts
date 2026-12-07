import { assertEquals, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { isDatasetNotLinkedError, resolveWabaDataset, buildBusinessMessagingPurchaseEvent, handleSalesConversionsAction, normalizeSaleAmount, purchaseEligibility, sendSaleConversion } from './sales-conversions.ts';

Deno.test('aceita valores em reais no formato brasileiro', () => {
  assertEquals(normalizeSaleAmount('R$ 1.234,56'), 1234.56);
  assertEquals(normalizeSaleAmount('39,90'), 39.9);
});

Deno.test('recusa valor zero, negativo ou inválido', () => {
  assertEquals(normalizeSaleAmount('0'), null);
  assertEquals(normalizeSaleAmount(-10), null);
  assertEquals(normalizeSaleAmount('abc'), null);
});

Deno.test('venda sem ctwa_clid não é elegível', () => {
  assertEquals(purchaseEligibility(new Date().toISOString(), null).code, 'missing_ctwa');
});

Deno.test('venda com mais de sete dias não é enviada', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  assertEquals(purchaseEligibility('2026-11-30T11:59:59Z', 'click-id', now).code, 'event_too_old');
  assertEquals(purchaseEligibility('2026-12-01T12:00:00Z', 'click-id', now).eligible, true);
});

Deno.test('data futura não é aceita', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  assertEquals(purchaseEligibility('2026-12-07T12:06:00Z', 'click-id', now).code, 'future_date');
});

Deno.test('Purchase usa identificador estável e dados de Business Messaging', () => {
  const event = buildBusinessMessagingPurchaseEvent({
    datasetId: '123456', graphVersion: 'v25.0', wabaId: '987654', ctwaClid: 'click-id',
    saleId: '0e4a77c5-c02f-4f41-b794-f8f31f443dc3', purchasedAt: '2026-12-06T12:00:00Z', amount: 397.9,
  });
  assertEquals(event.url, 'https://graph.facebook.com/v25.0/123456/events');
  assertEquals(event.body.partner_agent, 'ZAPMRO');
  assertEquals(event.body.data[0], {
    event_name: 'Purchase', event_time: 1796558400, event_id: '0e4a77c5-c02f-4f41-b794-f8f31f443dc3',
    action_source: 'business_messaging', messaging_channel: 'whatsapp',
    user_data: { whatsapp_business_account_id: '987654', ctwa_clid: 'click-id' },
    custom_data: { currency: 'BRL', value: 397.9 },
  });
});

Deno.test('venda já enviada nunca gera outro Purchase no reprocessamento', async () => {
  const sentSale = {
    id: '0e4a77c5-c02f-4f41-b794-f8f31f443dc3', contact_id: 'contact', attribution_id: null,
    amount: 100, currency: 'BRL', purchased_at: '2026-12-06T12:00:00Z', notes: null,
    meta_status: 'sent', meta_attempts: 1, meta_error: null, meta_sent_at: '2026-12-06T12:01:00Z', created_at: '2026-12-06T12:00:00Z',
  };
  const supabase = {
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: sentSale, error: null }) }) }) }),
    }),
  };
  let requests = 0;
  const fetchStub = (async () => { requests += 1; throw new Error('não deveria chamar a Meta'); }) as typeof fetch;
  const result = await sendSaleConversion(supabase, 'user', sentSale.id, true, fetchStub);
  assertEquals(requests, 0);
  assertEquals(result.attempted, false);
  assertEquals(result.sale?.meta_status, 'sent');
});

Deno.test('Dataset e token são consultados somente para o usuário e número selecionados', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const numberId = '22222222-2222-4222-8222-222222222222';
  const filters: Array<{ table: string; field: string; value: unknown }> = [];
  const supabase = {
    from: (table: string) => {
      const query: any = {
        select: () => query,
        eq: (field: string, value: unknown) => { filters.push({ table, field, value }); return query; },
        maybeSingle: async () => ({ data: table === 'crm_whatsapp_numbers' ? { id: numberId } : null, error: null }),
      };
      return query;
    },
  };
  const result = await handleSalesConversionsAction(supabase, userId, 'getMetaConversionSettings', { whatsappNumberId: numberId }, fetch);
  assertEquals(result?.status, 200);
  assertEquals(filters.filter((item) => item.table === 'crm_meta_conversion_settings'), [
    { table: 'crm_meta_conversion_settings', field: 'user_id', value: userId },
    { table: 'crm_meta_conversion_settings', field: 'whatsapp_number_id', value: numberId },
  ]);
});

Deno.test('um usuário não pode configurar o número de outro cadastro', async () => {
  const supabase = {
    from: () => {
      const query: any = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return query;
    },
  };
  await assertRejects(() => handleSalesConversionsAction(
    supabase, '11111111-1111-4111-8111-111111111111', 'getMetaConversionSettings',
    { whatsappNumberId: '33333333-3333-4333-8333-333333333333' }, fetch,
  ));
});

Deno.test('reconhece a recusa de Pixel sem WhatsApp associado e busca o Dataset da WABA', async () => {
  const meta = { error: { message: 'Enviaste "whatsapp_business_account_id" em user_data, mas o conjunto de dados não tem uma conta do WhatsApp Business associada.' } };
  assertEquals(isDatasetNotLinkedError(meta), true);
  assertEquals(isDatasetNotLinkedError({ error: { message: 'Invalid OAuth access token' } }), false);
  let url = '';
  const stub = (async (u: string) => { url = u; return new Response(JSON.stringify({ id: '999888777' }), { status: 200 }); }) as unknown as typeof fetch;
  assertEquals(await resolveWabaDataset(stub, 'v25.0', '123', 'tok'), '999888777');
  assertEquals(url, 'https://graph.facebook.com/v25.0/123/dataset');
});

Deno.test('sem permissão no token colado, usa o token do número para buscar o Pixel do WhatsApp', async () => {
  const { resolveWabaDatasetWithTokens, isPermissionError } = await import('./sales-conversions.ts');
  const denied = { error: { message: '(#100) Missing Permission', code: 100 } };
  assertEquals(isPermissionError(denied), true);
  assertEquals(isPermissionError({ error: { message: 'Invalid parameter', code: 100 } }), false);
  const used: string[] = [];
  const stub = (async (_url: string, init: any) => {
    const token = String(init.headers.Authorization).replace('Bearer ', '');
    used.push(token);
    return new Response(JSON.stringify(token === 'numero' ? { id: '555' } : denied), { status: token === 'numero' ? 200 : 403 });
  }) as unknown as typeof fetch;
  const result = await resolveWabaDatasetWithTokens(stub, 'v25.0', '123', ['pixel', 'numero']);
  assertEquals(result, { datasetId: '555', token: 'numero' });
  assertEquals(used, ['pixel', 'numero']);
});
