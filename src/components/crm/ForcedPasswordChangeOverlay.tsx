import { useCallback, useEffect, useState } from "react";
import { AlertCircle, KeyRound, Loader2, LogOut, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const CHECK_INTERVAL_MS = 10000;

type PasswordSecurityResponse = {
  success?: boolean;
  required?: boolean;
  error?: string;
  passwordChanged?: boolean;
};

async function responseError(error: unknown): Promise<string> {
  const response = (error as any)?.context;
  if (response instanceof Response) {
    const payload = await response.clone().json().catch(() => null) as PasswordSecurityResponse | null;
    if (payload?.error) return payload.error;
  }
  return (error as Error)?.message || "Não foi possível concluir. Tente novamente.";
}

export default function ForcedPasswordChangeOverlay() {
  const [required, setRequired] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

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
      setRequired(data?.success === true && data.required === true);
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

  useEffect(() => {
    if (!required) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [required]);

  if (!required) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!currentPassword) return setError("Informe sua senha atual.");
    if (newPassword.length < 8 || !/\p{L}/u.test(newPassword) || !/\p{N}/u.test(newPassword)) {
      return setError("Use pelo menos 8 caracteres, com uma letra e um número.");
    }
    if (newPassword === currentPassword) return setError("A nova senha precisa ser diferente da senha atual.");
    if (newPassword !== confirmation) return setError("A confirmação não é igual à nova senha.");

    setSaving(true);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<PasswordSecurityResponse>(
        "crm-password-security",
        { body: { action: "change_password", currentPassword, newPassword } },
      );
      if (invokeError) throw invokeError;
      if (!data?.success) throw new Error(data?.error || "Não foi possível salvar a nova senha.");

      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setRequired(false);
      await supabase.auth.signOut({ scope: "local" });
      window.location.assign("/crm/login?passwordChanged=1");
    } catch (submitError) {
      setError(await responseError(submitError));
    } finally {
      setSaving(false);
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
          <h1 id="forced-password-title" className="text-2xl font-black">Crie uma nova senha</h1>
          <p className="mt-2 text-sm text-white/90">Por segurança, todos os usuários precisam trocar a senha antes de continuar.</p>
        </div>

        <form onSubmit={submit} className="space-y-4 p-6">
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="forced-current-password" className="text-slate-700">Senha atual</Label>
            <Input id="forced-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} disabled={saving} autoFocus />
          </div>
          <div className="space-y-2">
            <Label htmlFor="forced-new-password" className="text-slate-700">Nova senha</Label>
            <Input id="forced-new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} disabled={saving} placeholder="Mínimo 8 caracteres, com letra e número" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="forced-confirm-password" className="text-slate-700">Repita a nova senha</Label>
            <Input id="forced-confirm-password" type="password" autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} disabled={saving} />
          </div>
          <Button type="submit" disabled={saving} className="h-12 w-full bg-[#128C7E] text-white hover:bg-[#075E54]">
            {saving ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <KeyRound className="mr-2 h-5 w-5" />}
            {saving ? "Salvando nova senha…" : "Salvar nova senha"}
          </Button>
          <button type="button" onClick={logout} disabled={saving} className="flex w-full items-center justify-center gap-2 text-sm text-slate-500 hover:text-slate-800">
            <LogOut className="h-4 w-4" /> Sair da conta
          </button>
          <p className="text-center text-xs text-slate-500">Suas conversas, contatos e conexões não serão apagados.</p>
        </form>
      </div>
    </div>
  );
}
