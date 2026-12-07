import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { buildBusinessMessagingPurchaseEvent, normalizeSaleAmount, purchaseEligibility, sendSaleConversion } from './sales-conversions.ts';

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
