import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { AlertCircle, CheckCircle2, Loader2, LogOut, Mail, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

const CHECK_INTERVAL_MS = 10000;
export const NEW_PASSWORD_PATH = "/crm/nova-senha";

type PasswordSecurityResponse = {
  success?: boolean;
  required?: boolean;
  emailHint?: string;
  error?: string;
};

/**
 * Aviso que bloqueia o CRM enquanto a troca de senha estiver pendente.
 * A senha nova só pode ser criada pelo link enviado ao e-mail do cadastro:
 * aqui não existe campo de senha, de propósito.
 */
export default function ForcedPasswordChangeOverlay() {
  const location = useLocation();
  const [required, setRequired] = useState(false);
  const [emailHint, setEmailHint] = useState("seu e-mail");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const check = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setRequired(false);
        return;
      }
      const { data, error: invokeError } = await supabase.functions.invoke<PasswordSecurityResponse>(
        "crm-password-security",
        { body: { action: "status" } },
      );
      if (invokeError) return;
      if (data?.success !== true) return;
      setRequired(data.required === true);
      if (data.emailHint) setEmailHint(data.emailHint);
    } catch {
      // Uma falha de rede não inventa uma troca nem derruba quem está usando.
    }
  }, []);

  useEffect(() => {
    void check();
    const timer = window.setInterval(() => { void check(); }, CHECK_INTERVAL_MS);
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      window.setTimeout(() => { void check(); }, 0);
    });
    return () => {
      window.clearInterval(timer);
      subscription.unsubscribe();
    };
  }, [check]);

  const visible = required && location.pathname !== NEW_PASSWORD_PATH;

  useEffect(() => {
    if (!visible) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [visible]);

  if (!visible) return null;

  async function resend() {
    setError("");
    setNotice("");
    setSending(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const email = session?.user?.email;
      if (!email) throw new Error("Não encontramos o e-mail do cadastro. Saia e peça o link na tela de entrada.");
      const { data, error: invokeError } = await supabase.functions.invoke<PasswordSecurityResponse>(
        "crm-password-security",
        { body: { action: "request_link", email } },
      );
      if (invokeError || !data?.success) throw new Error("Não foi possível reenviar agora. Tente novamente em alguns minutos.");
      setNotice("Link reenviado. Confira a caixa de entrada e o spam. Só é enviado um e-mail a cada 2 minutos.");
    } catch (resendError) {
      setError((resendError as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function logout() {
    await supabase.auth.signOut({ scope: "local" });
    window.location.assign("/crm/login");
  }

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="forced-password-title" className="fixed inset-0 z-[110000] flex items-center justify-center bg-black/85 p-4 backdrop-blur-md">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-red-200 bg-white shadow-2xl">
        <div className="bg-gradient-to-r from-red-600 to-orange-500 p-6 text-center text-white">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-white/20">
            <ShieldCheck className="h-8 w-8" />
          </div>
          <h1 id="forced-password-title" className="text-2xl font-black">Crie uma nova senha pelo e-mail</h1>
          <p className="mt-2 text-sm text-white/90">Por segurança, todas as senhas foram renovadas. A senha antiga não funciona mais.</p>
        </div>

        <div className="space-y-4 p-6">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <Mail className="mt-0.5 h-5 w-5 shrink-0" />
            <p>
              Enviamos um link para <strong>{emailHint}</strong>. Abra o e-mail e clique em <strong>Criar nova senha</strong>.
              O link vale por 24 horas.
            </p>
          </div>
          {notice && (
            <div role="status" className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {notice}
            </div>
          )}
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </div>
          )}
          <Button type="button" onClick={resend} disabled={sending} className="h-12 w-full bg-[#128C7E] text-white hover:bg-[#075E54]">
            {sending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Mail className="mr-2 h-5 w-5" />}
            {sending ? "Reenviando…" : "Reenviar link para meu e-mail"}
          </Button>
          <button type="button" onClick={logout} disabled={sending} className="flex w-full items-center justify-center gap-2 text-sm text-slate-500 hover:text-slate-800">
            <LogOut className="h-4 w-4" /> Sair da conta
          </button>
          <p className="text-center text-xs text-slate-500">Suas conversas, contatos e conexões não serão apagados.</p>
        </div>
      </div>
    </div>
  );
}
