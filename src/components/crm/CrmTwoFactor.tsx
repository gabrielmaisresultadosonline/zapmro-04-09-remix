import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { startCrmTwoFactor, useCrmTwoFactorPromptOpen, verifyCrmTwoFactor } from "@/lib/crmTwoFactor";
import { requestCrmTwoFactor, setCrmTwoFactorToken, settleCrmTwoFactorPrompt } from "@/lib/crmTwoFactorSession";

type View =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "code"; enroll: { secret: string; qr: string } | null };

/**
 * Janela do código do Google Authenticator. Montada uma vez no CRM; abre
 * sozinha quando alguma área ou envio pede a ativação.
 */
export function CrmTwoFactorDialog() {
  const open = useCrmTwoFactorPromptOpen();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setView({ kind: "loading" });
    setCode("");
    setError("");
    (async () => {
      try {
        const result = await startCrmTwoFactor();
        if (cancelled) return;
        if (result.step === "enroll") {
          const qr = await QRCode.toDataURL(result.otpauthUrl, { margin: 1, width: 220 });
          if (!cancelled) setView({ kind: "code", enroll: { secret: result.secret, qr } });
        } else {
          setView({ kind: "code", enroll: null });
        }
      } catch (err) {
        if (!cancelled) setView({ kind: "error", message: (err as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, attempt]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (checking || code.length !== 6) return;
    setChecking(true);
    setError("");
    try {
      const result = await verifyCrmTwoFactor(code);
      if (result.step !== "done") throw new Error("Não foi possível ativar. Tente novamente.");
      setCrmTwoFactorToken(result.token);
      settleCrmTwoFactorPrompt(true);
    } catch (err) {
      setCode("");
      setError((err as Error).message);
    } finally {
      setChecking(false);
    }
  }

  const enroll = view.kind === "code" ? view.enroll : null;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) settleCrmTwoFactorPrompt(false); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            {enroll ? "Configure o Google Authenticator" : "Código do Google Authenticator"}
          </DialogTitle>
          <DialogDescription>
            {enroll
              ? "Por segurança, enviar mensagens, criar templates, disparar e agendar só funcionam com o autenticador do seu cadastro."
              : "Digite o código de 6 números do aplicativo para ativar envios, templates, disparos e agendamentos nesta página."}
          </DialogDescription>
        </DialogHeader>

        {view.kind === "loading" && (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
          </div>
        )}

        {view.kind === "error" && (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-destructive">{view.message}</p>
            <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>Tentar de novo</Button>
          </div>
        )}

        {view.kind === "code" && (
          <form onSubmit={submit} className="space-y-4">
            {enroll && (
              <div className="space-y-3 text-sm">
                <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                  <li>Instale o aplicativo Google Authenticator no celular.</li>
                  <li>Toque em “+” e leia o QR Code abaixo.</li>
                  <li>Digite os 6 números que aparecerem.</li>
                </ol>
                <img src={enroll.qr} alt="QR Code para o Google Authenticator" className="mx-auto h-[220px] w-[220px] rounded-lg border bg-white p-2" />
                <p className="break-all text-center text-xs text-muted-foreground">
                  Não consegue ler? Digite esta chave no aplicativo: <span className="font-mono text-foreground">{enroll.secret}</span>
                </p>
              </div>
            )}
            <div className="space-y-2">
              <label htmlFor="crm-two-factor-code" className="text-sm font-medium">Código de 6 números</label>
              <Input
                id="crm-two-factor-code"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                placeholder="000000"
                className="text-center font-mono text-lg tracking-[0.4em]"
              />
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </div>
            <Button type="submit" className="w-full" disabled={checking || code.length !== 6}>
              {checking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
              {checking ? "Conferindo…" : "Ativar"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Ao atualizar a página, o código é pedido de novo. Perdeu o celular? Fale com o suporte para redefinir.
            </p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Mostrado no lugar de Templates, Disparo e Agendamentos enquanto a área não foi ativada. */
export function TwoFactorLockedPanel({ area }: { area: string }) {
  useEffect(() => {
    void requestCrmTwoFactor();
  }, []);

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-md space-y-4 rounded-2xl border bg-card p-6 text-center shadow-sm">
        <ShieldCheck className="mx-auto h-10 w-10 text-primary" />
        <h2 className="text-lg font-bold">{area}: área protegida</h2>
        <p className="text-sm text-muted-foreground">
          Para entrar aqui, ative com o código do Google Authenticator do seu cadastro. Ao atualizar a página, o código é pedido de novo.
        </p>
        <Button onClick={() => void requestCrmTwoFactor()}>
          <ShieldCheck className="mr-2 h-4 w-4" /> Ativar com Google Authenticator
        </Button>
      </div>
    </div>
  );
}
