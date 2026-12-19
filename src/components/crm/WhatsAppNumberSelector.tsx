import { useEffect, useState } from "react";
import { Copy, Clipboard, Eye, Loader2, Lock, MessageCircle, MessageSquare, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  activateNumber,
  deleteNumberPermanently,
  describeNumber,
  fetchUserNumbersStrict,
  getCachedUserNumbers,
  isNumberUnlocked,
  isNumberConnected,
  setNumberPin,
  setReconnectTarget,
  type WhatsAppNumberRecord,
} from "@/lib/whatsappNumbers";
import { DisconnectedNumbersHistory } from "@/components/crm/DisconnectedNumbersHistory";
import { NumberContentCopyDialog } from "@/components/crm/NumberContentCopyDialog";
import { OnboardingWelcome } from "@/components/crm/OnboardingWelcome";
import { OnboardingUpdateNotice } from "@/components/crm/OnboardingUpdateNotice";
import type { OnboardingSettings } from "@/lib/onboarding";

/** Contato do administrador para liberação de números extras. */
const SUPPORT_WHATSAPP_URL =
  "https://wa.me/5551992835863?text=" +
  encodeURIComponent(
    "Vim pelo site, estou precisando cadastrar mais um numero no ZAPMRO OFICIAL"
  );

export interface WhatsAppNumberSelectorProps {
  userId: string;
  maxNumbers: number;
  /** Chamado após aplicar as credenciais do número escolhido. */
  onSelected: (record: WhatsAppNumberRecord) => void;
  /** Inicia o Embedded Signup da Meta para conectar mais um número. */
  onConnectNew: () => void;
  userName?: string;
  onboardingSettings?: OnboardingSettings | null;
}

/**
 * Tela inicial dos cadastros com mais de um número liberado:
 * lista os WhatsApps conectados, pede a senha quando houver e
 * permite conectar mais um número dentro do mesmo cadastro.
 */
export function WhatsAppNumberSelector({
  userId,
  maxNumbers,
  onSelected,
  onConnectNew,
  userName = "",
  onboardingSettings = null,
}: WhatsAppNumberSelectorProps) {
  const [numbers, setNumbers] = useState<WhatsAppNumberRecord[]>(() => getCachedUserNumbers(userId) ?? []);
  const [loading, setLoading] = useState(() => getCachedUserNumbers(userId) === null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pinTarget, setPinTarget] = useState<WhatsAppNumberRecord | null>(null);
  const [pinValue, setPinValue] = useState("");
  const [newPinTarget, setNewPinTarget] = useState<WhatsAppNumberRecord | null>(null);
  const [newPinValue, setNewPinValue] = useState("");
  const [showLimit, setShowLimit] = useState(false);
  const [copySource, setCopySource] = useState<WhatsAppNumberRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WhatsAppNumberRecord | null>(null);
  const [reconnectConfirm, setReconnectConfirm] = useState<WhatsAppNumberRecord | null>(null);

  const startReconnect = () => {
    if (!reconnectConfirm) return;
    setReconnectTarget(userId, reconnectConfirm.id);
    setReconnectConfirm(null);
    // Reconectar não conta como número novo: a caixa já existe no cadastro.
    onConnectNew();
  };

  const load = async () => {
    const cached = getCachedUserNumbers(userId);
    if (cached) setNumbers(cached);
    setLoading(!cached);
    setLoadError(null);
    try {
      setNumbers(await fetchUserNumbersStrict(userId));
    } catch (err) {
      setLoadError((err as Error)?.message || "Servidor não respondeu");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const enter = async (record: WhatsAppNumberRecord) => {
    setBusyId(record.id);
    const result = await activateNumber(userId, record);
    setBusyId(null);
    if (!result.success) {
      toast.error(result.error || "Não foi possível abrir este WhatsApp");
      return;
    }
    onSelected(record);
  };

  const handleOpen = (record: WhatsAppNumberRecord) => {
    if (record.access_pin && !isNumberUnlocked(userId, record.id)) {
      setPinTarget(record);
      setPinValue("");
      return;
    }
    void enter(record);
  };

  const confirmPin = async () => {
    if (!pinTarget) return;
    if (pinValue.trim() !== (pinTarget.access_pin || "")) {
      toast.error("Senha incorreta para este WhatsApp");
      return;
    }
    const target = pinTarget;
    setPinTarget(null);
    await enter(target);
  };

  const savePin = async () => {
    if (!newPinTarget) return;
    const result = await setNumberPin(newPinTarget.id, newPinValue);
    if (!result.success) {
      toast.error(result.error || "Falha ao salvar a senha");
      return;
    }
    toast.success(newPinValue.trim() ? "Senha definida" : "Senha removida");
    setNewPinTarget(null);
    setNewPinValue("");
    void load();
  };

  const canConnectMore = numbers.length < maxNumbers;

  const removePermanently = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    const result = await deleteNumberPermanently(userId, deleteTarget.id);
    setBusyId(null);
    if (!result.success) {
      toast.error(result.error || "Não foi possível excluir este WhatsApp");
      return;
    }
    toast.success("WhatsApp excluído definitivamente");
    setDeleteTarget(null);
    await load();
  };


  return (
    <div className="onboarding-bg min-h-screen w-full">
      <OnboardingUpdateNotice settings={onboardingSettings} />
      <div className="onboarding-welcome-band w-full px-4 py-6 sm:px-6 lg:py-8">
        <OnboardingWelcome userId={userId} userName={userName} settings={onboardingSettings} />
      </div>
      <div className="onboarding-numbers-band w-full px-4 py-8 sm:px-6">
        <div className="mx-auto w-full max-w-xl">
        <div className="text-center mb-6">
          <div className="onboarding-icon-ring w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center">
            <MessageCircle className="w-8 h-8 text-onboarding-surface" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-onboarding-foreground">Qual <span className="onboarding-gradient-text">WhatsApp</span> você quer abrir?</h1>
          <p className="text-onboarding-muted text-sm mt-2">
            {maxNumbers > 1
              ? `Seu plano tem ${maxNumbers} números liberados. Escolha um para entrar nas conversas.`
              : "Seu cadastro tem 1 número liberado. Escolha-o para entrar nas conversas."}
          </p>
        </div>

        {loading ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-6 h-6 text-onboarding-accent animate-spin" />
          </div>
        ) : (
          <div className="space-y-3">
            {loadError && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-center">
                <p className="text-amber-700 text-sm">
                  O servidor está demorando para responder.{" "}
                  {numbers.length > 0 ? "Mostrando os últimos números salvos." : "Seus números não foram apagados."}
                </p>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-onboarding-accent hover:underline"
                >
                  <RefreshCw className="w-4 h-4" /> Tentar novamente
                </button>
              </div>
            )}
            {numbers.length === 0 && !loadError && (
              <p className="text-center text-onboarding-muted text-sm py-6">
                Nenhum WhatsApp conectado ainda. Conecte o primeiro abaixo.
              </p>
            )}

            {numbers.map((record) => (
              <div
                key={record.id}
                className="onboarding-row rounded-2xl p-4 flex flex-wrap sm:flex-nowrap items-center gap-3"
              >
                <div className="onboarding-btn-green w-10 h-10 rounded-full flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-onboarding-foreground font-semibold text-sm truncate">
                    {describeNumber(record)}
                  </p>
                  <p className="text-onboarding-muted text-xs truncate">
                    {record.label || record.meta_verified_name || "WhatsApp Business"}
                    {record.access_pin ? " • protegido por senha" : ""}
                  </p>
                  {!isNumberConnected(record) && (
                    <p className="mt-1 text-xs font-semibold text-amber-600">Desconectado • conteúdos preservados. Use o botão de copiar para levar fluxos, templates e contatos a outro WhatsApp.</p>
                  )}
                </div>
                <div className="flex w-full items-center justify-end gap-2 sm:w-auto sm:shrink-0">
                  <Button variant="ghost" size="icon" title="Copiar número" aria-label={`Copiar número ${describeNumber(record)}`} className="h-8 w-8 text-onboarding-muted hover:bg-onboarding-border/60" onClick={() => { void navigator.clipboard.writeText(record.meta_display_phone_number || describeNumber(record)).then(() => toast.success("Número copiado."), () => toast.error("Não foi possível copiar o número.")); }}>
                    <Clipboard className="h-4 w-4" />
                  </Button>
                  <button
                    type="button"
                    title="Copiar fluxos, templates e contatos"
                    aria-label={`Copiar conteúdos de ${describeNumber(record)}`}
                    onClick={() => setCopySource(record)}
                    className="p-2 rounded-lg text-onboarding-muted hover:text-onboarding-foreground hover:bg-onboarding-border/60 transition"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title={record.access_pin ? "Alterar senha" : "Definir senha"}
                    onClick={() => {
                      setNewPinTarget(record);
                      setNewPinValue(record.access_pin || "");
                    }}
                    className="p-2 rounded-lg text-onboarding-muted hover:text-onboarding-foreground hover:bg-onboarding-border/60 transition"
                  >
                    <Lock className="w-4 h-4" />
                  </button>
                  {isNumberConnected(record) ? (
                    <button
                      type="button"
                      onClick={() => handleOpen(record)}
                      disabled={busyId === record.id}
                      className="h-9 px-4 rounded-lg onboarding-btn-green text-sm font-semibold flex items-center gap-2 transition disabled:opacity-60"
                    >
                      {busyId === record.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />}
                      Abrir
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        title="Abrir para ver as conversas (somente leitura)"
                        aria-label={`Abrir ${describeNumber(record)} em modo leitura`}
                        onClick={() => handleOpen(record)}
                        disabled={busyId === record.id}
                        className="h-9 px-3 rounded-lg bg-onboarding-border/60 hover:bg-onboarding-border text-onboarding-foreground text-sm font-semibold flex items-center gap-2 transition disabled:opacity-60"
                      >
                        {busyId === record.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                        Ver
                      </button>
                      <button
                        type="button"
                        title="Reconectar mantendo conversas, contatos e fluxos"
                        aria-label={`Reconectar ${describeNumber(record)}`}
                        onClick={() => setReconnectConfirm(record)}
                        className="h-9 px-3 rounded-lg onboarding-btn-connect text-sm font-semibold flex items-center gap-2 transition"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Reconectar
                      </button>
                      <button
                        type="button"
                        title="Excluir definitivamente"
                        aria-label={`Excluir definitivamente ${describeNumber(record)}`}
                        onClick={() => setDeleteTarget(record)}
                        className="p-2 rounded-lg text-red-500 hover:text-red-600 hover:bg-red-500/10 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={() => {
                if (canConnectMore) {
                  onConnectNew();
                  return;
                }
                setShowLimit(true);
              }}
              className={cn(
                "w-full h-12 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 transition",
                canConnectMore
                  ? "onboarding-btn-connect"
                  : "bg-onboarding-border/50 text-onboarding-muted hover:bg-onboarding-border"
              )}
            >
              {canConnectMore ? <Plus className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              {canConnectMore
                ? "Conectar mais um WhatsApp"
                : "Cadastrar número (limite atingido)"}
            </button>

            <DisconnectedNumbersHistory userId={userId} numbers={numbers} />
          </div>
        )}
        </div>
      </div>

      {showLimit && (
        <div className="fixed inset-0 z-[200] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#202c33] rounded-2xl border border-white/10 p-6 text-center">
            <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-white/5 flex items-center justify-center">
              <Lock className="w-6 h-6 text-white/60" />
            </div>
            <h2 className="text-white font-bold text-lg mb-2">Limite do seu cadastro</h2>
            <p className="text-white/60 text-sm mb-5">
              Seu cadastro está disponível para {maxNumbers} número(s). Para liberar mais números,
              entre em contato com nosso administrador.
            </p>
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-11 rounded-xl bg-[#00a884] hover:bg-[#02916f] text-white text-sm font-semibold flex items-center justify-center gap-2 transition"
            >
              <MessageSquare className="w-4 h-4" />
              Falar no WhatsApp
            </a>
            <button
              type="button"
              onClick={() => setShowLimit(false)}
              className="w-full h-10 mt-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {copySource && (
        <NumberContentCopyDialog userId={userId} source={copySource} numbers={numbers} onClose={() => setCopySource(null)} />
      )}

      {reconnectConfirm && (
        <div className="fixed inset-0 z-[220] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#202c33] rounded-2xl border border-white/10 p-6">
            <div className="w-12 h-12 rounded-lg bg-[#1877F2]/15 text-[#1877F2] flex items-center justify-center mb-4"><RefreshCw className="w-6 h-6" /></div>
            <h2 className="text-white font-bold text-lg">Reconectar este WhatsApp?</h2>
            <p className="text-white/60 text-sm mt-2 leading-relaxed">
              A nova conexão da Meta entra no lugar de {describeNumber(reconnectConfirm)}. Conversas, contatos, fluxos e configurações continuam aqui, mesmo se você conectar outro número.
            </p>
            <p className="text-amber-400/90 text-xs mt-2 leading-relaxed">
              Templates ficam salvos, mas se a conta da Meta for outra eles precisam ser enviados de novo para aprovação.
            </p>
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => setReconnectConfirm(null)} className="flex-1 h-10 rounded-lg bg-white/10 hover:bg-white/15 text-white text-sm font-semibold">Cancelar</button>
              <button type="button" onClick={startReconnect} className="flex-1 h-10 rounded-lg bg-[#1877F2] hover:bg-[#1465c8] text-white text-sm font-semibold">Reconectar</button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-[220] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#202c33] rounded-2xl border border-white/10 p-6">
            <div className="w-12 h-12 rounded-lg bg-red-500/10 text-red-400 flex items-center justify-center mb-4"><Trash2 className="w-6 h-6" /></div>
            <h2 className="text-white font-bold text-lg">Excluir este WhatsApp?</h2>
            <p className="text-white/60 text-sm mt-2 leading-relaxed">
              {describeNumber(deleteTarget)} será removido definitivamente. Contatos, conversas e conteúdos que não foram copiados não poderão ser recuperados.
            </p>
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => setDeleteTarget(null)} className="flex-1 h-10 rounded-lg bg-white/10 hover:bg-white/15 text-white text-sm font-semibold">Cancelar</button>
              <button type="button" onClick={removePermanently} disabled={busyId === deleteTarget.id} className="flex-1 h-10 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
                {busyId === deleteTarget.id && <Loader2 className="w-4 h-4 animate-spin" />} Excluir
              </button>
            </div>
          </div>
        </div>
      )}


      {pinTarget && (
        <div className="fixed inset-0 z-[200] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#202c33] rounded-2xl border border-white/10 p-6">
            <h2 className="text-white font-bold text-lg mb-1">Senha do WhatsApp</h2>
            <p className="text-white/50 text-xs mb-4">{describeNumber(pinTarget)}</p>
            <input
              type="password"
              value={pinValue}
              autoFocus
              onChange={(e) => setPinValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && confirmPin()}
              className="w-full h-11 rounded-lg bg-[#111b21] border border-white/10 px-3 text-white text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#00a884]"
              placeholder="Digite a senha"
            />
            <div className="flex gap-2 mt-4">
              <button
                type="button"
                onClick={() => setPinTarget(null)}
                className="flex-1 h-10 rounded-lg bg-white/10 hover:bg-white/15 text-white text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmPin}
                className="flex-1 h-10 rounded-lg bg-[#00a884] hover:bg-[#02916f] text-white text-sm font-semibold"
              >
                Entrar
              </button>
            </div>
          </div>
        </div>
      )}

      {newPinTarget && (
        <div className="fixed inset-0 z-[200] bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#202c33] rounded-2xl border border-white/10 p-6">
            <h2 className="text-white font-bold text-lg mb-1">Senha deste WhatsApp</h2>
            <p className="text-white/50 text-xs mb-4">
              Deixe em branco para remover a senha. {describeNumber(newPinTarget)}
            </p>
            <input
              type="text"
              value={newPinValue}
              autoFocus
              onChange={(e) => setNewPinValue(e.target.value)}
              className="w-full h-11 rounded-lg bg-[#111b21] border border-white/10 px-3 text-white text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#00a884]"
              placeholder="Nova senha"
            />
            <div className="flex gap-2 mt-4">
              <button
                type="button"
                onClick={() => setNewPinTarget(null)}
                className="flex-1 h-10 rounded-lg bg-white/10 hover:bg-white/15 text-white text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={savePin}
                className="flex-1 h-10 rounded-lg bg-[#00a884] hover:bg-[#02916f] text-white text-sm font-semibold"
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default WhatsAppNumberSelector;
