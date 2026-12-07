import { functionError } from '@/lib/functionError';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { CheckCircle2, ExternalLink, Loader2, RefreshCcw, Save, ShieldCheck } from 'lucide-react';

const EMPTY = { datasetId: '', wabaId: '', graphApiVersion: 'v25.0', enabled: false, hasAccessToken: false, lastTestStatus: null, lastTestError: null, lastTestedAt: null, numberWabaId: null as string | null };

export function MetaConversionSettings({ whatsappNumberId, numberLabel }: { whatsappNumberId: string | null; numberLabel?: string }) {
  const { toast } = useToast();
  const [settings, setSettings] = useState<any>(EMPTY);
  const [accessToken, setAccessToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    let active = true;
    setSettings(EMPTY);
    setAccessToken('');
    if (!whatsappNumberId) { setLoading(false); return () => { active = false; }; }
    setLoading(true);
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', { body: { action: 'getMetaConversionSettings', whatsappNumberId } });
        if (error) throw await functionError(error);
        if (!data?.success) throw new Error(data?.error || 'Não foi possível carregar a integração.');
        if (active) setSettings({ ...EMPTY, ...data.settings });
      } catch (error: any) {
        toast({ title: 'Erro ao carregar Pixel e conversões', description: error?.message || String(error), variant: 'destructive' });
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [toast, whatsappNumberId]);

  const save = async () => {
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', {
        body: { action: 'saveMetaConversionSettings', whatsappNumberId, settings: { datasetId: settings.datasetId || null, wabaId: settings.wabaId || null, graphApiVersion: settings.graphApiVersion, enabled: settings.enabled, accessToken } },
      });
      if (error) throw await functionError(error);
      if (!data?.success) throw new Error(data?.error || 'Não foi possível salvar.');
      setSettings({ ...EMPTY, ...data.settings });
      setAccessToken('');
      toast({ title: 'Pixel e conversões salvos', description: 'O token deste número ficou protegido no servidor.' });
      return true;
    } catch (error: any) {
      toast({ title: 'Não foi possível salvar', description: error?.message || String(error), variant: 'destructive' });
      return false;
    } finally { setSaving(false); }
  };

  const test = async () => {
    setTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', { body: { action: 'testMetaConversionConnection', whatsappNumberId } });
      if (error) throw await functionError(error);
      if (!data?.success) throw new Error(data?.error || 'A conexão falhou.');
      setSettings((previous: any) => ({ ...previous, ...(data.datasetId ? { datasetId: data.datasetId } : {}), lastTestStatus: 'connected', lastTestError: null, lastTestedAt: new Date().toISOString() }));
      toast({ title: 'Conexão confirmada', description: data.message });
    } catch (error: any) {
      setSettings((previous: any) => ({ ...previous, lastTestStatus: 'failed', lastTestError: error?.message || String(error) }));
      toast({ title: 'Teste de conexão falhou', description: error?.message || String(error), variant: 'destructive' });
    } finally { setTesting(false); }
  };

  const [linking, setLinking] = useState(false);
  const linkWaba = async () => {
    setLinking(true);
    try {
      const { data, error } = await supabase.functions.invoke('meta-whatsapp-crm', { body: { action: 'linkMetaDatasetToWaba', whatsappNumberId } });
      if (error) throw await functionError(error);
      if (!data?.success) throw new Error(data?.error || 'A Meta não devolveu o Pixel do WhatsApp.');
      setSettings((previous: any) => ({ ...previous, ...data.settings }));
      toast({ title: 'Pixel do WhatsApp configurado', description: `Pixel ${data.settings.datasetId} ligado à conta WhatsApp deste número. Use "Reenviar" na venda com falha.` });
    } catch (error: any) {
      setSettings((previous: any) => ({ ...previous, lastTestStatus: 'failed', lastTestError: error?.message || String(error) }));
      toast({ title: 'Não foi possível buscar o Pixel do WhatsApp', description: error?.message || String(error), variant: 'destructive' });
    } finally { setLinking(false); }
  };

  if (!whatsappNumberId) return <Alert>Selecione um número de WhatsApp para configurar sua própria integração.</Alert>;
  if (loading) return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando integração...</div>;

  return (
    <div className="space-y-5">
      <p className="rounded-lg border bg-muted/30 px-3 py-2 text-xs">Configuração exclusiva do número <strong>{numberLabel || 'selecionado'}</strong>. Ela não é usada pelos outros números deste cadastro.</p>
      <Alert>
        <ShieldCheck className="h-4 w-4" />
        <div className="space-y-2 text-xs leading-relaxed">
          <p><strong>Use o mesmo Pixel da sua página de vendas.</strong> Na Meta, Pixel e Dataset são a mesma coisa: o número do Pixel é o Dataset ID. A diferença é só por onde o evento chega — o site envia pelo navegador; aqui o CRM envia a compra pelo servidor ligada ao clique no anúncio do WhatsApp.</p>
          <ol className="list-decimal space-y-1 pl-4">
            <li>No Gerenciador de Eventos, abra o seu Pixel → <strong>Configurações</strong> e copie o <strong>ID do Pixel</strong>.</li>
            <li>Ainda nas configurações do Pixel, em <strong>Contas conectadas / Ativos conectados</strong>, conecte a conta do WhatsApp Business deste número.</li>
            <li>Token: o CRM tenta primeiro o token colado abaixo e, se ele não tiver permissão, usa o token do próprio número conectado. O token gerado em <strong>API de Conversões</strong> do Pixel só serve para o site; para o WhatsApp use um token de <strong>Usuário do sistema</strong> (Configurações do negócio) com a conta WhatsApp e o Pixel como ativos e as permissões <strong>whatsapp_business_management</strong> e <strong>whatsapp_business_manage_events</strong>.</li>
            <li>O ID da conta WhatsApp (WABA) é preenchido automaticamente pelo número conectado.</li>
          </ol>
          <a href="https://developers.facebook.com/docs/marketing-api/conversions-api/business-messaging/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary underline">Abrir orientações oficiais da Meta <ExternalLink className="h-3 w-3" /></a>
        </div>
      </Alert>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="meta-dataset-id">Pixel ID (Dataset ID)</Label><Input id="meta-dataset-id" inputMode="numeric" value={settings.datasetId} onChange={(event) => setSettings({ ...settings, datasetId: event.target.value.replace(/\D/g, '') })} placeholder="Ex.: 123456789012345" /></div>
        <div className="space-y-1.5"><Label htmlFor="meta-waba-id">WABA ID (automático)</Label>{settings.numberWabaId ? <Input id="meta-waba-id" value={settings.numberWabaId} readOnly disabled /> : <Input id="meta-waba-id" inputMode="numeric" value={settings.wabaId} onChange={(event) => setSettings({ ...settings, wabaId: event.target.value.replace(/\D/g, '') })} placeholder="Não identificado — informe manualmente" />}<p className="text-[11px] text-muted-foreground">{settings.numberWabaId ? 'Puxado do número conectado.' : 'Este número não tem a conta identificada; reconectar resolve.'}</p></div>
        <div className="space-y-1.5"><Label htmlFor="meta-graph-version">Versão da Graph API</Label><Input id="meta-graph-version" value={settings.graphApiVersion} onChange={(event) => setSettings({ ...settings, graphApiVersion: event.target.value.trim() })} placeholder="v25.0" /></div>
        <div className="space-y-1.5"><Label htmlFor="meta-conversion-token">Token de acesso</Label><Input id="meta-conversion-token" type="password" autoComplete="off" value={accessToken} onChange={(event) => setAccessToken(event.target.value)} placeholder={settings.hasAccessToken ? 'Token salvo — preencha só para substituir' : 'Cole o token da Meta'} /><p className="text-[11px] text-muted-foreground">O token salvo nunca é exibido ou devolvido ao navegador.</p></div>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-xl border p-3">
        <div><Label htmlFor="meta-conversion-enabled">Ativar envio de compras</Label><p className="mt-1 text-[11px] text-muted-foreground">Vendas sem anúncio válido continuam salvas, mas não geram evento.</p></div>
        <Switch id="meta-conversion-enabled" checked={settings.enabled} onCheckedChange={(enabled) => setSettings({ ...settings, enabled })} />
      </div>

      {settings.lastTestStatus && <p className={`text-xs ${settings.lastTestStatus === 'connected' ? 'text-primary' : 'text-destructive'}`}><strong>Status:</strong> {settings.lastTestStatus === 'connected' ? 'Conectado ao WhatsApp deste número' : 'Falha no último teste'}{settings.lastTestError ? ` — ${settings.lastTestError}` : ''}</p>}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" onClick={save} disabled={saving || testing} className="flex-1">{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Salvar integração</Button>
        <Button type="button" variant="outline" onClick={test} disabled={saving || testing || accessToken.length > 0} title={accessToken ? 'Salve o novo token antes de testar' : undefined} className="flex-1">{testing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : settings.lastTestStatus === 'connected' ? <CheckCircle2 className="mr-2 h-4 w-4" /> : <RefreshCcw className="mr-2 h-4 w-4" />}Testar conexão</Button>
      </div>
      <div className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
        <p className="text-xs leading-relaxed"><strong>Apareceu "o conjunto de dados não tem uma conta do WhatsApp Business associada"?</strong> Clique abaixo: o CRM pede à Meta o Pixel ligado à conta WhatsApp deste número (se não existir, a Meta cria um) e já salva ele aqui. Precisa do token salvo antes.</p>
        <Button type="button" variant="secondary" onClick={linkWaba} disabled={linking || saving || testing || accessToken.length > 0} className="w-full">{linking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCcw className="mr-2 h-4 w-4" />}Buscar Pixel ligado ao WhatsApp automaticamente</Button>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">O teste pede à Meta o Pixel ligado à conta WhatsApp deste número e, se for diferente, já salva o certo. Ele não cria uma compra de teste.</p>
    </div>
  );
}

export default MetaConversionSettings;
