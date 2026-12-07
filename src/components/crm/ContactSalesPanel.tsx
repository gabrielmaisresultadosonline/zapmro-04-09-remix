import { functionError } from '@/lib/functionError';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { AlertCircle, CheckCircle2, Loader2, Megaphone, RefreshCcw, ShoppingBag } from 'lucide-react';

const STATUS_LABELS: Record<string, string> = {
  new_lead: 'Novo lead', negotiating: 'Em negociação', awaiting_payment: 'Aguardando pagamento',
  purchase_approved: 'Compra aprovada', purchase_not_completed: 'Compra não realizada',
};

function localDateTimeValue(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function money(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

function metaLabel(sale: any) {
  if (!sale) return '';
  if (sale.meta_status === 'sent') return 'Conversão enviada para Meta.';
  if (sale.meta_status === 'processing') return 'Aguardando processamento.';
  if (sale.meta_status === 'failed') return 'Falha no envio.';
  if (sale.meta_status === 'not_eligible') return 'Conversão não elegível para atribuição.';
  if (String(sale.meta_error || '').includes('Configure')) return 'Aguardando configuração da Meta.';
  return 'Aguardando processamento.';
}

export function ContactSalesPanel({ contactId, onSummaryChange }: { contactId: string; onSummaryChange?: (summary: any) => void }) {
  const { toast } = useToast();
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [savingStatus, setSavingStatus] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [saleId, setSaleId] = useState('');
  const [amount, setAmount] = useState('');
  const [purchasedAt, setPurchasedAt] = useState(localDateTimeValue());
  const [notes, setNotes] = useState('');

  const applySummary = useCallback((next: any) => {
    setSummary(next);
    onSummaryChange?.(next);
  }, [onSummaryChange]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', { body: { action: 'getContactSales', contactId } });
      if (error) throw await functionError(error);
      if (!data?.success) throw new Error(data?.error || 'Não foi possível carregar a venda.');
      applySummary(data.summary);
    } catch (error: any) {
      toast({ title: 'Erro ao carregar status da venda', description: error?.message || String(error), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [contactId, applySummary, toast]);

  useEffect(() => { setSummary(null); void load(); }, [load]);

  const openConfirmation = () => {
    setSaleId(crypto.randomUUID());
    setAmount('');
    setPurchasedAt(localDateTimeValue());
    setNotes('');
    setConfirmOpen(true);
  };

  const changeStatus = async (status: string) => {
    if (status === 'purchase_approved') { openConfirmation(); return; }
    setSavingStatus(true);
    try {
      const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', { body: { action: 'setContactCommercialStatus', contactId, status } });
      if (error) throw await functionError(error);
      if (!data?.success) throw new Error(data?.error || 'Não foi possível alterar o status.');
      applySummary(data.summary);
      toast({ title: 'Status da venda atualizado' });
    } catch (error: any) {
      toast({ title: 'Não foi possível alterar o status', description: error?.message || String(error), variant: 'destructive' });
      await load();
    } finally {
      setSavingStatus(false);
    }
  };

  const confirmSale = async () => {
    if (!amount.trim()) {
      toast({ title: 'Informe o valor da venda', variant: 'destructive' });
      return;
    }
    setConfirming(true);
    try {
      const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', {
        body: { action: 'confirmContactSale', contactId, saleId, amount, purchasedAt: new Date(purchasedAt).toISOString(), notes },
      });
      if (error) throw await functionError(error);
      if (!data?.success) throw new Error(data?.error || 'Não foi possível confirmar a venda.');
      applySummary(data.summary);
      setConfirmOpen(false);
      toast({
        title: 'Compra aprovada registrada',
        description: data.sale?.meta_status === 'sent' ? 'A Meta confirmou o recebimento da conversão.' : metaLabel(data.sale),
        variant: data.sale?.meta_status === 'failed' ? 'destructive' : 'default',
      });
    } catch (error: any) {
      toast({ title: 'Não foi possível confirmar a venda', description: error?.message || String(error), variant: 'destructive' });
    } finally {
      setConfirming(false);
    }
  };

  const retry = async () => {
    if (!summary?.currentSale?.id) return;
    setRetrying(true);
    try {
      const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', { body: { action: 'retryContactSaleConversion', saleId: summary.currentSale.id } });
      if (error) throw await functionError(error);
      if (!data?.success) throw new Error(data?.error || 'Não foi possível reprocessar.');
      applySummary(data.summary);
      toast({ title: metaLabel(data.sale), description: data.sale?.meta_status === 'sent' ? 'Resposta positiva registrada.' : data.sale?.meta_error || undefined, variant: data.sale?.meta_status === 'failed' ? 'destructive' : 'default' });
    } catch (error: any) {
      toast({ title: 'Falha ao reprocessar', description: error?.message || String(error), variant: 'destructive' });
    } finally {
      setRetrying(false);
    }
  };

  const sale = summary?.currentSale;
  const origin = summary?.origins?.find((item: any) => item.id === sale?.attribution_id) || summary?.origins?.[0];

  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm" aria-labelledby={`sale-status-${contactId}`}>
      <div className="mb-3 flex items-center gap-2">
        <ShoppingBag className="h-4 w-4 text-primary" aria-hidden="true" />
        <h3 id={`sale-status-${contactId}`} className="text-xs font-bold uppercase tracking-wider">Status da venda</h3>
      </div>
      {loading && !summary ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando...</div>
      ) : (
        <div className="space-y-3">
          <Select value={summary?.status || 'new_lead'} onValueChange={changeStatus} disabled={savingStatus || confirming}>
            <SelectTrigger aria-label="Status da venda"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(STATUS_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>

          {sale && (
            <div className="space-y-2 rounded-xl border bg-muted/30 p-3 text-xs">
              <Badge variant={sale.meta_status === 'failed' || sale.meta_status === 'not_eligible' ? 'destructive' : 'default'} className="font-bold">COMPRA APROVADA</Badge>
              <div className="grid grid-cols-2 gap-2">
                <div><span className="block text-muted-foreground">Valor</span><strong className="text-sm">{money(sale.amount)}</strong></div>
                <div><span className="block text-muted-foreground">Data da compra</span><strong>{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(sale.purchased_at))}</strong></div>
              </div>
              <div>
                <span className="text-muted-foreground">Origem do cliente</span>
                <p className="mt-0.5 flex items-start gap-1.5 font-medium"><Megaphone className="mt-0.5 h-3.5 w-3.5 shrink-0" />{origin?.headline || (origin ? `Anúncio ${origin.source_id || 'identificado'}` : 'Nenhum anúncio identificado')}</p>
              </div>
              <div className="flex items-start gap-1.5">
                {sale.meta_status === 'sent' ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" /> : <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                <div><strong>{metaLabel(sale)}</strong>{sale.meta_error && <p className="mt-1 leading-relaxed text-muted-foreground">{sale.meta_error}</p>}</div>
              </div>
              {(sale.meta_status === 'failed' || sale.meta_status === 'pending') && (
                <Button type="button" variant="outline" size="sm" onClick={retry} disabled={retrying} className="w-full">
                  {retrying ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="mr-2 h-3.5 w-3.5" />}Reprocessar envio
                </Button>
              )}
            </div>
          )}

          {!!summary?.history?.length && (
            <details className="text-xs">
              <summary className="cursor-pointer font-semibold text-muted-foreground">Histórico comercial ({summary.history.length})</summary>
              <ul className="mt-2 space-y-1.5 border-l pl-3">
                {summary.history.slice(0, 8).map((item: any) => <li key={item.id}><strong>{STATUS_LABELS[item.new_status] || item.new_status}</strong><span className="block text-muted-foreground">{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.created_at))}</span></li>)}
              </ul>
            </details>
          )}
        </div>
      )}

      <Dialog open={confirmOpen} onOpenChange={(open) => { if (!confirming) setConfirmOpen(open); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Confirmar compra aprovada</DialogTitle>
            <DialogDescription>Registre somente após a confirmação real do pagamento. O evento usará a origem de anúncio já identificada.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="sale-amount">Valor da venda (obrigatório)</Label><Input id="sale-amount" autoFocus inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Ex.: 397,00" /></div>
            <div className="space-y-1.5"><Label htmlFor="sale-date">Data da compra</Label><Input id="sale-date" type="datetime-local" value={purchasedAt} onChange={(event) => setPurchasedAt(event.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="sale-notes">Observação interna (opcional)</Label><Textarea id="sale-notes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} placeholder="Detalhes visíveis somente neste cadastro" /></div>
            <p className="text-xs leading-relaxed text-muted-foreground">A Meta aceita eventos de Business Messaging com até 7 dias. Vendas mais antigas ficam registradas, mas não são enviadas.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setConfirmOpen(false)} disabled={confirming}>Cancelar</Button>
            <Button type="button" onClick={confirmSale} disabled={confirming}>{confirming ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}CONFIRMAR VENDA</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default ContactSalesPanel;
