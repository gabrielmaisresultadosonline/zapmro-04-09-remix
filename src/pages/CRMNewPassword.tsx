import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertCircle, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Reply = { success?: boolean; valid?: boolean; error?: string; passwordChanged?: boolean };

async function call(body: Record<string, unknown>): Promise<Reply> {
  const { data, error } = await supabase.functions.invoke<Reply>("crm-password-security", { body });
  if (!error) return data ?? {};
  const response = (error as any)?.context;
  if (response instanceof Response) {
    const payload = await response.clone().json().catch(() => null) as Reply | null;
    if (payload) return payload;
  }
  return { success: false, error: "Não foi possível falar com o servidor. Verifique a internet e tente novamente." };
}

/** Página aberta pelo link do e-mail: é o único lugar onde a senha nova é criada. */
const CRMNewPassword = () => {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [state, setState] = useState<"checking" | "ready" | "invalid">("checking");
  const [linkError, setLinkError] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!/^[a-f0-9]{64}$/.test(token)) {
        setLinkError("Este link não é válido. Peça um novo link na tela de entrada.");
        setState("invalid");
        return;
      }
      const reply = await call({ action: "check_token", token });
      if (!active) return;
      if (reply.success && reply.valid) setState("ready");
      else {
        setLinkError(reply.error || "Este link não é válido ou já foi usado.");
        setState("invalid");
      }
    })();
    return () => { active = false; };
  }, [token]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (newPassword.length < 8 || !/\p{L}/u.test(newPassword) || !/\p{N}/u.test(newPassword)) {
      return setError("Use pelo menos 8 caracteres, com uma letra e um número.");
    }
    if (newPassword !== confirmation) return setError("A confirmação não é igual à nova senha.");

    setSaving(true);
    try {
      const reply = await call({ action: "reset_with_token", token, newPassword });
      if (!reply.success && !reply.passwordChanged) {
        setError(reply.error || "Não foi possível salvar a nova senha.");
        return;
      }
      setNewPassword("");
      setConfirmation("");
      try { await supabase.auth.signOut({ scope: "local" }); } catch { /* sessão antiga já encerrada */ }
      window.location.assign("/crm/login?passwordChanged=1");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-green-50 to-emerald-100 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-green-100 bg-white shadow-2xl">
        <div className="bg-gradient-to-r from-[#128C7E] to-[#25D366] p-6 text-center text-white">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-white/20">
            <ShieldCheck className="h-8 w-8" />
          </div>
          <h1 className="text-2xl font-black">Crie sua nova senha</h1>
          <p className="mt-2 text-sm text-white/90">Você chegou aqui pelo link enviado ao seu e-mail.</p>
        </div>

        {state === "checking" && (
          <div className="flex items-center justify-center gap-2 p-8 text-slate-600" role="status">
            <Loader2 className="h-5 w-5 animate-spin" /> Conferindo o link…
          </div>
        )}

        {state === "invalid" && (
          <div className="space-y-4 p-6">
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {linkError}
            </div>
            <Button asChild className="h-12 w-full bg-[#128C7E] text-white hover:bg-[#075E54]">
              <a href="/crm/login">Ir para a tela de entrada</a>
            </Button>
          </div>
        )}

        {state === "ready" && (
          <form onSubmit={submit} className="space-y-4 p-6">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="new-password" className="text-slate-700">Nova senha</Label>
              <Input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} disabled={saving} placeholder="Mínimo 8 caracteres, com letra e número" autoFocus className="text-black" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password" className="text-slate-700">Repita a nova senha</Label>
              <Input id="confirm-password" type="password" autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} disabled={saving} className="text-black" />
            </div>
            <Button type="submit" disabled={saving} className="h-12 w-full bg-[#128C7E] text-white hover:bg-[#075E54]">
              {saving ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <KeyRound className="mr-2 h-5 w-5" />}
              {saving ? "Salvando nova senha…" : "Salvar nova senha"}
            </Button>
            <p className="text-center text-xs text-slate-500">Suas conversas, contatos e conexões não serão apagados.</p>
          </form>
        )}
      </div>
    </main>
  );
};

export default CRMNewPassword;
