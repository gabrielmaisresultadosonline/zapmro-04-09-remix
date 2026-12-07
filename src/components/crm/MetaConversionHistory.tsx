import { functionError } from '@/lib/functionError';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { Loader2, RefreshCcw, Send } from 'lucide-react';

type Status = 'all' | 'failed' | 'sent' | 'pending' | 'not_eligible' | 'processing';
const LABELS: Record<string, { label: string; tone: 'default' | 'destructive' | 'secondary' | 'outline' }> = {
  sent: { label: 'Enviado', tone: 'default' },
  failed: { label: 'Falhou', tone: 'destructive' },
  pending: { label: 'Pendente', tone: 'secondary' },
  processing: { label: 'Enviando', tone: 'secondary' },
  not_eligible: { label: 'Sem anúncio / fora do prazo', tone: 'outline' },
};
const FILTERS: { key: Status; label: string }[] = [
  { key: 'all', label: 'Todos' }, { key: 'failed', label: 'Com erro' }, { key: 'sent', label: 'Enviados' },
  { key: 'pending', label: 'Pendentes' }, { key: 'not_eligible', label: 'Sem anúncio' },
];
const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const when = (v?: string | null) => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export function MetaConversionHistory({ whatsappNumberId }: { whatsappNumberId: string | null }) {
  const { toast } = useToast();
  const [status, setStatus] = useState<Status>('all');
  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!whatsappNumberId) return;
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', { body: { action: 'listMetaConversionEvents', whatsappNumberId, status } });
      if (error) throw await functionError(error);
      if (!data?.success) throw new Error(data?.error || 'Não foi possível carregar o histórico.');
      setEvents(data.events || []);
    } catch (error: any) {
      toast({ title: 'Histórico indisponível', description: error?.message || String(error), variant: 'destructive' });
    } finally { setLoading(false); }
  }, [whatsappNumberId, status, toast]);

  useEffect(() => { void load(); }, [load]);

  const retry = async (saleId: string) => {
    setRetrying(saleId);
    try {
      const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', { body: { action: 'retryContactSaleConversion', saleId } });
      if (error) throw await functionError(error);
      if (!data?.success) throw new Error(data?.error || 'Falha ao reenviar.');
      const sale = data.sale;
      if (sale?.meta_status === 'sent') toast({ title: 'Compra enviada à Meta' });
      else toast({ title: 'A Meta não aceitou', description: sale?.meta_error || 'Veja o erro no histórico.', variant: 'destructive' });
      await load();
    } catch (error: any) {
      toast({ title: 'Falha ao reenviar', description: error?.message || String(error), variant: 'destructive' });
    } finally { setRetrying(null); }
  };

  if (!whatsappNumberId) return <p className="text-sm text-muted-foreground">Selecione um número de WhatsApp.</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {FILTERS.map((f) => (
            <Button key={f.key} type="button" size="sm" variant={status === f.key ? 'secondary' : 'ghost'} className="h-7 px-3 text-[11px]" onClick={() => setStatus(f.key)}>{f.label}</Button>
          ))}
        </div>
        <Button type="button" size="sm" variant="outline" className="ml-auto h-8" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="mr-1 h-3.5 w-3.5" />}Atualizar
        </Button>
      </div>

      {loading && events.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando eventos...</div>
      ) : events.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Nenhum evento de compra neste filtro.</p>
      ) : (
        <ul className="space-y-2">
          {events.map((ev) => {
            const info = LABELS[ev.meta_status] || { label: ev.meta_status, tone: 'outline' as const };
            const canRetry = ['failed', 'pending', 'not_eligible', 'processing'].includes(ev.meta_status);
            return (
              <li key={ev.id} className="rounded-xl border bg-card p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{ev.contact_name || ev.contact_wa_id || 'Contato'}</p>
                    <p className="text-[11px] text-muted-foreground">{money(ev.amount)} · compra em {when(ev.purchased_at)}{ev.meta_attempts ? ` · ${ev.meta_attempts} tentativa(s)` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={info.tone}>{info.label}</Badge>
                    {canRetry && (
                      <Button type="button" size="sm" className="h-7 px-2 text-[11px]" onClick={() => void retry(ev.id)} disabled={retrying !== null}>
                        {retrying === ev.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Send className="mr-1 h-3 w-3" />}Reenviar
                      </Button>
                    )}
                  </div>
                </div>
                {ev.meta_status === 'sent' && <p className="mt-1 text-[11px] text-primary">Enviado em {when(ev.meta_sent_at)}</p>}
                {ev.meta_error && ev.meta_status !== 'sent' && <p className="mt-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-[11px] leading-relaxed text-destructive">{ev.meta_error}</p>}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">Compras já enviadas nunca são reenviadas, para não contar a mesma venda duas vezes.</p>
    </div>
  );
}

export default MetaConversionHistory;
