import { useQuery } from "@tanstack/react-query";
import { Activity, AlertCircle, Bot, Clock3, ListChecks, Loader2, RefreshCw, Search, Send, Workflow } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { adminErrorMessage, adminRead, type AdminCreds } from "@/lib/adminCentralApi";

type QueueIdentity = {
  user_id: string;
  email: string | null;
  full_name: string | null;
  whatsapp_number_id: string | null;
  display_phone_number: string | null;
  number_label: string | null;
  verified_name: string | null;
};

type BroadcastActivity = QueueIdentity & {
  id: string;
  name: string;
  status: string;
  type: string;
  total_count: number;
  queued_count: number;
  processing_count: number;
  stale_processing_count: number;
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  next_run_at: string | null;
  last_heartbeat_at: string | null;
  last_activity_at: string | null;
  created_at: string;
  last_error: string | null;
};

type ScheduledActivity = QueueIdentity & {
  action: string;
  pending_count: number;
  processing_count: number;
  next_at: string | null;
  last_updated_at: string | null;
};

type AiReplyActivity = QueueIdentity & {
  pending_count: number;
  processing_count: number;
  next_at: string | null;
  last_updated_at: string | null;
};

type FlowWaitActivity = QueueIdentity & {
  flow_id: string;
  flow_name: string | null;
  wait_type: "delay" | "timeout";
  contact_count: number;
  next_at: string | null;
  last_updated_at: string | null;
};

type DispatchActivityResponse = {
  generated_at?: string;
  broadcasts?: BroadcastActivity[];
  scheduled_messages?: ScheduledActivity[];
  ai_replies?: AiReplyActivity[];
  flow_waits?: FlowWaitActivity[];
};

const numberValue = (value: number | undefined) => Number(value || 0);

function formatDate(value: string | null | undefined) {
  if (!value) return "Não informado";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Data inválida" : date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function accountName(row: QueueIdentity) {
  return row.full_name || row.email || "Cadastro removido";
}

function numberName(row: QueueIdentity) {
  return row.display_phone_number || row.number_label || row.verified_name || (row.whatsapp_number_id ? "Número removido ou sem identificação" : "WhatsApp principal (cadastro antigo)");
}

function broadcastStatus(status: string) {
  if (status === "running" || status === "sending") return { label: "Em andamento", className: "bg-[#25D366]/15 text-[#075E54] border-[#25D366]/40" };
  if (status === "pending") return { label: "Na fila", className: "bg-amber-50 text-amber-800 border-amber-200" };
  return { label: "Pausada", className: "bg-slate-100 text-slate-700 border-slate-200" };
}

function broadcastType(type: string) {
  return ({ template: "Template", flow: "Fluxo", message: "Mensagem" } as Record<string, string>)[type] || type;
}

function actionName(action: string) {
  return ({ sendTemplate: "Template agendado", sendMessage: "Mensagem agendada", startFlow: "Início de fluxo agendado" } as Record<string, string>)[action] || action;
}

function Identity({ row }: { row: QueueIdentity }) {
  return (
    <div className="text-xs text-[#128C7E] space-y-0.5">
      <p className="font-medium text-[#075E54]">{accountName(row)}</p>
      {row.full_name && row.email && <p className="break-all">{row.email}</p>}
      <p className="select-all">WhatsApp: {numberName(row)}</p>
    </div>
  );
}

function EmptySection({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-[#E8F5F1] bg-[#F0FDF4]/60 p-4 text-sm text-[#128C7E]">{children}</p>;
}

export default function DispatchActivityPanel({ creds }: { creds: AdminCreds }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get("dispatch_q") || "";
  const activityQuery = useQuery({
    queryKey: ["admin-dispatch-activity", creds.email],
    queryFn: () => adminRead<DispatchActivityResponse>("list_dispatch_activity", creds),
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const data = activityQuery.data;
  const broadcasts = data?.broadcasts || [];
  const scheduled = data?.scheduled_messages || [];
  const aiReplies = data?.ai_replies || [];
  const flowWaits = data?.flow_waits || [];
  const term = search.trim().toLowerCase();
  const matches = (row: QueueIdentity, extra: unknown[] = []) => {
    if (!term) return true;
    return [row.email, row.full_name, row.display_phone_number, row.number_label, row.verified_name, ...extra]
      .some((value) => String(value || "").toLowerCase().includes(term));
  };
  const visibleBroadcasts = broadcasts.filter((row) => matches(row, [row.name, row.status, broadcastType(row.type)]));
  const visibleScheduled = scheduled.filter((row) => matches(row, [actionName(row.action)]));
  const visibleAiReplies = aiReplies.filter((row) => matches(row));
  const visibleFlowWaits = flowWaits.filter((row) => matches(row, [row.flow_name, row.wait_type === "timeout" ? "timeout" : "espera"]));
  const activeBroadcasts = broadcasts.filter((row) => ["pending", "running", "sending"].includes(row.status));
  const waitingRecipients = activeBroadcasts.reduce((total, row) => total + numberValue(row.queued_count) + numberValue(row.processing_count), 0);
  const pendingScheduled = scheduled.reduce((total, row) => total + numberValue(row.pending_count) + numberValue(row.processing_count), 0);
  const automationPending = aiReplies.reduce((total, row) => total + numberValue(row.pending_count) + numberValue(row.processing_count), 0)
    + flowWaits.reduce((total, row) => total + numberValue(row.contact_count), 0);
  const noActivity = broadcasts.length + scheduled.length + aiReplies.length + flowWaits.length === 0;
  const noSearchResults = !noActivity && visibleBroadcasts.length + visibleScheduled.length + visibleAiReplies.length + visibleFlowWaits.length === 0;

  const updateSearch = (value: string) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set("dispatch_q", value);
      else next.delete("dispatch_q");
      return next;
    }, { replace: true });
  };

  return (
    <div className="space-y-4 text-[#075E54]">
      <Card className="p-4 bg-white border-[#E8F5F1] space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-[#25D366]" />
              <h2 className="text-lg font-semibold">Disparos e envios pendentes</h2>
            </div>
            <p className="text-sm text-[#128C7E]">Veja qual cadastro e qual WhatsApp ainda têm algo para enviar. A tela atualiza a cada 15 segundos.</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {data?.generated_at && <span className="text-xs text-slate-500">às {new Date(data.generated_at).toLocaleTimeString("pt-BR")}</span>}
            <Button variant="outline" size="sm" onClick={() => void activityQuery.refetch()} disabled={activityQuery.isFetching} className="bg-white border-[#E8F5F1] text-[#075E54] hover:bg-[#F0FDF4]">
              {activityQuery.isFetching ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
              Atualizar agora
            </Button>
          </div>
        </div>
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <p><strong>Importante:</strong> esta tela mostra somente filas registradas dentro do CRM. Envios feitos por fora, diretamente na Meta ou por outro sistema, não aparecem aqui. “Em andamento” também pode estar no intervalo entre um envio e outro.</p>
        </div>
        <div>
          <Label htmlFor="dispatch-search">Buscar por cadastro, e-mail, WhatsApp ou nome da lista</Label>
          <div className="relative mt-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#128C7E]/60" />
            <Input id="dispatch-search" value={search} onChange={(event) => updateSearch(event.target.value)} placeholder="Buscar atividade..." className="pl-9 bg-[#F0FDF4] border-[#E8F5F1]" />
          </div>
        </div>
      </Card>

      {activityQuery.isLoading ? (
        <Card role="status" className="p-8 bg-white border-[#E8F5F1] flex items-center justify-center gap-2 text-sm">
          <Loader2 className="h-5 w-5 animate-spin" /> Carregando filas de envio…
        </Card>
      ) : activityQuery.isError ? (
        <Card role="alert" className="p-5 bg-red-50 border-red-200 space-y-3">
          <p className="font-semibold text-red-800">Não foi possível ler as filas de envio.</p>
          <p className="text-sm text-red-700">{adminErrorMessage(activityQuery.error, "Atualize o servidor e tente novamente.")}</p>
          <Button variant="outline" size="sm" onClick={() => void activityQuery.refetch()} className="bg-white border-red-200 text-red-800">Tentar novamente</Button>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="p-4 bg-white border-[#E8F5F1]"><ListChecks className="h-4 w-4 mb-2 text-[#128C7E]" /><p className="text-2xl font-bold tabular-nums">{activeBroadcasts.length}</p><p className="text-xs text-[#128C7E]">listas ativas</p></Card>
            <Card className="p-4 bg-white border-[#E8F5F1]"><Send className="h-4 w-4 mb-2 text-[#128C7E]" /><p className="text-2xl font-bold tabular-nums">{waitingRecipients.toLocaleString("pt-BR")}</p><p className="text-xs text-[#128C7E]">pessoas ainda nas listas</p></Card>
            <Card className="p-4 bg-white border-[#E8F5F1]"><Clock3 className="h-4 w-4 mb-2 text-[#128C7E]" /><p className="text-2xl font-bold tabular-nums">{pendingScheduled.toLocaleString("pt-BR")}</p><p className="text-xs text-[#128C7E]">mensagens agendadas</p></Card>
            <Card className="p-4 bg-white border-[#E8F5F1]"><Bot className="h-4 w-4 mb-2 text-[#128C7E]" /><p className="text-2xl font-bold tabular-nums">{automationPending.toLocaleString("pt-BR")}</p><p className="text-xs text-[#128C7E]">I.A. e fluxos aguardando</p></Card>
          </div>

          {noActivity && <Card className="p-6 text-center bg-white border-[#25D366]/40"><CheckCircleMessage /></Card>}
          {noSearchResults && <Card className="p-5 text-center bg-white border-[#E8F5F1] text-sm">Nenhuma atividade encontrada para esta busca.</Card>}

          <section aria-labelledby="broadcast-activity-title" className="space-y-2">
            <h3 id="broadcast-activity-title" className="font-semibold flex items-center gap-2"><ListChecks className="h-4 w-4" /> Listas de disparo não concluídas <Badge variant="outline">{visibleBroadcasts.length}</Badge></h3>
            {visibleBroadcasts.length === 0 ? <EmptySection>Nenhuma lista de disparo nesta consulta.</EmptySection> : (
              <ul aria-label="Listas de disparo não concluídas" className="space-y-2">
                {visibleBroadcasts.map((row) => {
                  const status = broadcastStatus(row.status);
                  return (
                    <li key={row.id}>
                      <Card className="p-4 bg-white border-[#E8F5F1] space-y-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div><p className="font-semibold break-words">{row.name || "Lista sem nome"}</p><p className="text-xs text-[#128C7E]">{broadcastType(row.type)} · criada em {formatDate(row.created_at)}</p></div>
                          <Badge variant="outline" className={status.className}>{status.label}</Badge>
                        </div>
                        <Identity row={row} />
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          <p><span className="text-slate-500">Restam</span><br /><strong className="text-base">{numberValue(row.queued_count) + numberValue(row.processing_count)}</strong> de {numberValue(row.total_count)}</p>
                          <p><span className="text-slate-500">Enviadas</span><br /><strong className="text-base">{numberValue(row.sent_count)}</strong></p>
                          <p><span className="text-slate-500">Falhas</span><br /><strong className="text-base">{numberValue(row.failed_count)}</strong></p>
                          <p><span className="text-slate-500">Em processamento</span><br /><strong className="text-base">{numberValue(row.processing_count)}</strong></p>
                        </div>
                        {numberValue(row.stale_processing_count) > 0 && <p className="text-xs text-amber-800">{row.stale_processing_count} envio(s) sem confirmação há mais de 10 minutos; não são repetidos automaticamente.</p>}
                        <div className="text-xs text-slate-600 space-y-1">
                          {row.status !== "paused" && <p>Próximo envio previsto: {formatDate(row.next_run_at)}</p>}
                          <p>Última atividade: {formatDate(row.last_activity_at || row.last_heartbeat_at)}</p>
                        </div>
                        {row.last_error && <p className="rounded bg-red-50 p-2 text-xs text-red-800 break-words">Último erro: {row.last_error}</p>}
                      </Card>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="scheduled-activity-title" className="space-y-2">
            <h3 id="scheduled-activity-title" className="font-semibold flex items-center gap-2"><Clock3 className="h-4 w-4" /> Mensagens agendadas <Badge variant="outline">{visibleScheduled.length}</Badge></h3>
            {visibleScheduled.length === 0 ? <EmptySection>Nenhuma mensagem agendada nesta consulta.</EmptySection> : (
              <ul aria-label="Mensagens agendadas por número" className="space-y-2">
                {visibleScheduled.map((row) => (
                  <li key={`${row.user_id}-${row.whatsapp_number_id || "legacy"}-${row.action}`} className="rounded-lg border border-[#E8F5F1] bg-white p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-2"><p className="font-semibold">{actionName(row.action)}</p><Identity row={row} /></div>
                    <div className="text-xs sm:text-right"><p><strong>{numberValue(row.pending_count)}</strong> pendente(s) · <strong>{numberValue(row.processing_count)}</strong> em processamento</p><p className="mt-1 text-slate-600">Próximo: {formatDate(row.next_at)}</p></div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="ai-activity-title" className="space-y-2">
            <h3 id="ai-activity-title" className="font-semibold flex items-center gap-2"><Bot className="h-4 w-4" /> Respostas do Agente I.A. na fila <Badge variant="outline">{visibleAiReplies.length}</Badge></h3>
            {visibleAiReplies.length === 0 ? <EmptySection>Nenhuma resposta do Agente I.A. aguardando nesta consulta.</EmptySection> : (
              <ul aria-label="Respostas do Agente I.A. por número" className="space-y-2">
                {visibleAiReplies.map((row) => (
                  <li key={`${row.user_id}-${row.whatsapp_number_id || "legacy"}`} className="rounded-lg border border-[#E8F5F1] bg-white p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <Identity row={row} />
                    <div className="text-xs sm:text-right"><p><strong>{numberValue(row.pending_count)}</strong> pendente(s) · <strong>{numberValue(row.processing_count)}</strong> em processamento</p><p className="mt-1 text-slate-600">Próxima resposta: {formatDate(row.next_at)}</p></div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="flow-activity-title" className="space-y-2">
            <h3 id="flow-activity-title" className="font-semibold flex items-center gap-2"><Workflow className="h-4 w-4" /> Fluxos com próxima etapa automática <Badge variant="outline">{visibleFlowWaits.length}</Badge></h3>
            {visibleFlowWaits.length === 0 ? <EmptySection>Nenhuma espera de fluxo com envio automático nesta consulta.</EmptySection> : (
              <ul aria-label="Fluxos com próxima etapa por número" className="space-y-2">
                {visibleFlowWaits.map((row) => (
                  <li key={`${row.user_id}-${row.whatsapp_number_id || "legacy"}-${row.flow_id}-${row.wait_type}`} className="rounded-lg border border-[#E8F5F1] bg-white p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-2"><p className="font-semibold">{row.flow_name || "Fluxo removido ou sem nome"}</p><Identity row={row} /><p className="text-xs text-[#128C7E]">{row.wait_type === "timeout" ? "Continua se o contato não responder" : "Espera programada entre etapas"}</p></div>
                    <div className="text-xs sm:text-right"><p><strong>{numberValue(row.contact_count)}</strong> contato(s) aguardando</p><p className="mt-1 text-slate-600">Próxima etapa: {formatDate(row.next_at)}</p></div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function CheckCircleMessage() {
  return <p className="text-sm font-medium text-[#075E54]">Nenhum envio interno pendente ou em andamento no momento.</p>;
}
